---
name: aws-cost-governance
description: Reviews AWS infrastructure for cost governance gaps including missing resource tags, absent Budget alarms, unnecessary NAT Gateway traffic, idle resources, and missed Savings Plans opportunities.
when_to_use: cost, FinOps, AWS budget, resource tags, NAT Gateway, Savings Plans, Reserved Instances, idle resources, cost governance, cost optimization
applies_to: aws
---

<!-- Version index: CST-001..CST-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| CST-001 | P2 | Required cost-allocation tags missing on resources |
| CST-002 | P1 | No AWS Budgets alarm configured for the account or project |
| CST-003 | P2 | VPC NAT Gateway used for traffic that could use a VPC endpoint |
| CST-004 | P2 | Idle or underutilized resources (over-provisioned instance types, idle RDS) |
| CST-005 | P3 | No Savings Plans or Reserved Instances commitment for steady-state workloads |
| CST-006 | P2 | CloudWatch Logs retention policy absent (unbounded log storage cost) |

## Check A — missing cost-allocation tags (CST-001)

### Detection
Grep CDK stacks for `Tags.of(` calls and verify required tags are applied at the `App` or `Stack` level: `Environment`, `Team`, `CostCenter`, and `Project`. Without these, AWS Cost Explorer cannot break down costs by team or workload.

### BAD — no cost-allocation tags applied
```ts
// bin/app.ts — no Tags.of(app) call
const app = new App();
new InfraStack(app, 'InfraStack', { env });
app.synth();
// All resources appear as untagged in Cost Explorer
```

### GOOD — mandatory tags applied to entire app at the root level
```ts
import { App, Tags } from 'aws-cdk-lib';

const app = new App();

Tags.of(app).add('Environment', app.node.tryGetContext('env') ?? 'dev');
Tags.of(app).add('Team', 'platform');
Tags.of(app).add('CostCenter', 'CC-1234');
Tags.of(app).add('Project', 'my-app');
Tags.of(app).add('ManagedBy', 'cdk');

new InfraStack(app, 'InfraStack', { env });
app.synth();
```

## Check B — no Budgets alarm (CST-002)

### Detection
Grep CDK stacks for `new CfnBudget(` from `aws-cdk-lib/aws-budgets` or CloudFormation for `AWS::Budgets::Budget`. Without a budget, cost spikes (runaway Lambda invocations, undeleted NAT Gateways, data-transfer surprises) go unnoticed until the monthly invoice.

### BAD — no budget or cost alert configured
```ts
// No CfnBudget resource in any stack
// First sign of overspend is the monthly bill
```

### GOOD — monthly budget with 80% and 100% threshold alerts
```ts
import { CfnBudget } from 'aws-cdk-lib/aws-budgets';

new CfnBudget(this, 'MonthlyBudget', {
  budget: {
    budgetType: 'COST',
    timeUnit: 'MONTHLY',
    budgetLimit: { amount: 500, unit: 'USD' },
    budgetName: 'my-app-monthly-budget',
    costFilters: {
      TagKeyValue: ['user:Project$my-app'],
    },
  },
  notificationsWithSubscribers: [
    {
      notification: {
        comparisonOperator: 'GREATER_THAN',
        notificationType: 'ACTUAL',
        threshold: 80,
        thresholdType: 'PERCENTAGE',
      },
      subscribers: [{ address: 'platform@example.com', subscriptionType: 'EMAIL' }],
    },
    {
      notification: {
        comparisonOperator: 'GREATER_THAN',
        notificationType: 'FORECASTED',
        threshold: 100,
        thresholdType: 'PERCENTAGE',
      },
      subscribers: [{ address: 'platform@example.com', subscriptionType: 'EMAIL' }],
    },
  ],
});
```

## Check C — NAT Gateway used for AWS-service traffic (CST-003)

### Detection
Review which AWS services are accessed from private subnets. If Lambda, ECS tasks, or EC2 instances access S3, DynamoDB, ECR, Secrets Manager, SSM, KMS, CloudWatch, or STS through a NAT Gateway, VPC Interface or Gateway Endpoints should be used instead to avoid per-GB data-transfer charges.

### BAD — S3 and DynamoDB accessed through NAT Gateway
```ts
const vpc = new Vpc(this, 'AppVpc', {
  natGateways: 1,
  // No VPC endpoints for S3 or DynamoDB
  // Every S3 PutObject from Lambda costs NAT Gateway data charges
});
```

### GOOD — Gateway endpoints for S3/DynamoDB; interface endpoints for other services
```ts
import { GatewayVpcEndpointAwsService, InterfaceVpcEndpointAwsService } from 'aws-cdk-lib/aws-ec2';

const vpc = new Vpc(this, 'AppVpc', {
  natGateways: 1,
  gatewayEndpoints: {
    S3: { service: GatewayVpcEndpointAwsService.S3 },
    DynamoDB: { service: GatewayVpcEndpointAwsService.DYNAMODB },
  },
});

// Interface endpoints for services without Gateway endpoint support
vpc.addInterfaceEndpoint('SecretsManagerEndpoint', {
  service: InterfaceVpcEndpointAwsService.SECRETS_MANAGER,
});
vpc.addInterfaceEndpoint('EcrEndpoint', {
  service: InterfaceVpcEndpointAwsService.ECR,
});
```

## Check D — over-provisioned or idle resources (CST-004)

### Detection
Review instance types against workload metrics. Flag: (1) `db.r6g.4xlarge` or larger RDS instances without documented throughput justification; (2) Lambda functions with memory set to 3008 MB without profiling evidence; (3) ECS tasks with CPU > 2048 for a web API; (4) `m5.4xlarge` or larger EC2 instances without utilization data.

### BAD — Lambda with maximum memory regardless of actual usage
```ts
const handler = new Function(this, 'DataProcessor', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
  memorySize: 3008, // maximum — set without profiling, likely 10x actual need
  timeout: Duration.seconds(900),
});
```

### GOOD — right-sized based on Lambda Power Tuning; documented
```ts
// Memory right-sized at 512 MB via AWS Lambda Power Tuning tool (see docs/perf/lambda-tuning.md)
const handler = new Function(this, 'DataProcessor', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
  memorySize: 512,
  timeout: Duration.seconds(30),
});
```

## Check E — no Savings Plans for steady-state workloads (CST-005)

### Detection
This check is advisory — it cannot be enforced in IaC. Flag when CDK/CloudFormation stacks provision production ECS Fargate tasks, Lambda functions with consistent invocation patterns, or EC2 instances without any reference to a Compute Savings Plan or Reserved Instance commitment. Add a tag or comment referencing the Savings Plan ARN once purchased.

### BAD — steady-state ECS service with no Savings Plan reference
```ts
const service = new FargateService(this, 'ApiService', {
  cluster,
  taskDefinition,
  desiredCount: 3,
  // No Savings Plan coverage — paying on-demand for steady baseline
});
```

### GOOD — Savings Plan coverage documented as a stack tag
```ts
const service = new FargateService(this, 'ApiService', {
  cluster,
  taskDefinition,
  desiredCount: 3,
});
// Covered by Compute Savings Plan — see FinOps/savings-plan-arn.txt
Tags.of(service).add('SavingsPlanCoverage', 'compute-savings-plan');
```

## Check F — CloudWatch Logs retention absent (CST-006)

### Detection
See `CWX-002` for the observability angle; this check flags the same issue from a cost perspective. Log groups without a retention policy accumulate logs indefinitely at $0.03/GB/month. Identify high-volume log groups (Lambda, API Gateway access logs, VPC Flow Logs) without retention set.

### BAD — VPC Flow Logs retained forever
```ts
const flowLog = new FlowLog(this, 'VpcFlowLog', {
  resourceType: FlowLogResourceType.fromVpc(vpc),
  destination: FlowLogDestination.toCloudWatchLogs(new LogGroup(this, 'FlowLogGroup', {
    logGroupName: '/myapp/vpc-flow-logs',
    // No retention — VPC flow logs accumulate indefinitely
  })),
});
```

### GOOD — flow log group with 30-day retention for cost containment
```ts
import { RetentionDays } from 'aws-cdk-lib/aws-logs';

const flowLogGroup = new LogGroup(this, 'FlowLogGroup', {
  logGroupName: '/myapp/vpc-flow-logs',
  retention: RetentionDays.ONE_MONTH,
  removalPolicy: RemovalPolicy.RETAIN,
});
```

## Checklist

- [ ] `Tags.of(app).add(...)` applies `Environment`, `Team`, `CostCenter`, and `Project` to all resources
- [ ] `CfnBudget` configured with 80% actual and 100% forecast alerts via email/SNS
- [ ] S3 and DynamoDB accessed via Gateway VPC Endpoints, not NAT Gateway
- [ ] Interface VPC Endpoints for Secrets Manager, ECR, SSM, and KMS used by private workloads
- [ ] Lambda memory and ECS CPU/memory right-sized via profiling data; documented in comments
- [ ] Steady-state compute workloads covered by Compute Savings Plan (documented as tag)
- [ ] All CloudWatch Log Groups have `retention` set; high-volume groups ≤ 30 days
