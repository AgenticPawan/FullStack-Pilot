---
name: aws-resilience-patterns
description: Reviews AWS workloads for SQS dead-letter queues, EventBridge retry policy, Auto Scaling minimums, cross-region replication, and point-in-time recovery settings.
when_to_use: resilience, dead letter queue, dlq, eventbridge retry, auto scaling min, s3 replication, rds pitr, dynamodb pitr, chaos engineering
applies_to: aws
---

<!-- Version index: ARP-001..ARP-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| ARP-001 | P1 | SQS queue missing a Dead-Letter Queue |
| ARP-002 | P1 | EventBridge rule target has no retry policy |
| ARP-003 | P1 | Auto Scaling group minimum capacity set to 0 in production |
| ARP-004 | P2 | No S3 Cross-Region Replication on critical data bucket |
| ARP-005 | P1 | RDS or DynamoDB Point-in-Time Recovery (PITR) not enabled |
| ARP-006 | P3 | No chaos engineering / fault injection tests defined |

---

## Check A — SQS queue missing a Dead-Letter Queue (ARP-001)

### Detection

Look for `Queue` CDK constructs without a `deadLetterQueue` property. Any queue that is a Lambda event source or EventBridge target must have a DLQ to avoid silent message loss.

### BAD — queue with no dlq

```ts
import { Queue } from 'aws-cdk-lib/aws-sqs';

const ordersQueue = new Queue(this, 'OrdersQueue', {
  queueName: 'orders',
  // no deadLetterQueue — failed messages are silently dropped after maxReceiveCount
});
```

### GOOD — queue with dlq and alarm

```ts
import { Queue } from 'aws-cdk-lib/aws-sqs';
import { Alarm } from 'aws-cdk-lib/aws-cloudwatch';

const dlq = new Queue(this, 'OrdersDLQ', { queueName: 'orders-dlq', retentionPeriod: Duration.days(14) });

const ordersQueue = new Queue(this, 'OrdersQueue', {
  queueName: 'orders',
  deadLetterQueue: { queue: dlq, maxReceiveCount: 3 },
});

new Alarm(this, 'DlqAlarm', {
  metric: dlq.metricApproximateNumberOfMessagesVisible(),
  threshold: 1,
  evaluationPeriods: 1,
});
```

---

## Check B — EventBridge rule target has no retry policy (ARP-002)

### Detection

Look for `Rule.addTarget()` calls where `retryAttempts` and `maximumEventAge` are not configured on the target. Check CloudFormation `AWS::Events::Rule` `Targets` for missing `RetryPolicy` entries.

### BAD — eventbridge target without retry policy

```ts
import { Rule, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';

const rule = new Rule(this, 'OrderProcessor', {
  schedule: Schedule.rate(Duration.minutes(5)),
});
rule.addTarget(new LambdaFunction(processorFn));
// no retryAttempts — failed invocations lost after 2 built-in retries
```

### GOOD — eventbridge target with retry and dlq

```ts
import { Rule, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';

rule.addTarget(new LambdaFunction(processorFn, {
  retryAttempts: 2,
  maxEventAge: Duration.hours(2),
  deadLetterQueue: dlq,
}));
```

---

## Check C — Auto Scaling group minimum capacity 0 in production (ARP-003)

### Detection

Grep CDK stacks for `minCapacity: 0` or `minSize: 0` on `AutoScalingGroup` or `ApplicationAutoScaling` constructs. Zero minimum means a scale-in event can terminate all instances.

### BAD — asg min capacity zero

```ts
import { AutoScalingGroup } from 'aws-cdk-lib/aws-autoscaling';

new AutoScalingGroup(this, 'AppAsg', {
  vpc,
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM),
  machineImage: MachineImage.latestAmazonLinux2(),
  minCapacity: 0,   // production service can scale to zero
  maxCapacity: 10,
});
```

### GOOD — asg minimum matches per-az baseline

```ts
new AutoScalingGroup(this, 'AppAsg', {
  vpc,
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM),
  machineImage: MachineImage.latestAmazonLinux2(),
  minCapacity: 2,   // at least one instance per active AZ
  maxCapacity: 10,
});
```

---

## Check D — No S3 Cross-Region Replication on critical bucket (ARP-004)

### Detection

Look for critical data buckets (names containing `backup`, `archive`, `datalake`, `audit`) that have no `ReplicationConfiguration` in CloudFormation or no `CfnBucket.replicationConfigurationProperty` in CDK.

### BAD — single-region data bucket

```ts
import { Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';

new Bucket(this, 'DataLake', {
  bucketName: 'my-data-lake',
  encryption: BucketEncryption.S3_MANAGED,
  versioned: true,
  // no cross-region replication — single-region data loss risk
});
```

### GOOD — crr to a secondary region

```ts
import { CfnBucket } from 'aws-cdk-lib/aws-s3';

// In CDK, CRR requires a CfnBucket escape hatch with a replication configuration
const cfnBucket = bucket.node.defaultChild as CfnBucket;
cfnBucket.replicationConfiguration = {
  role: replicationRole.roleArn,
  rules: [{
    status: 'Enabled',
    destination: { bucket: destinationBucketArn, storageClass: 'STANDARD' },
  }],
};
```

---

## Check E — PITR not enabled on RDS or DynamoDB (ARP-005)

### Detection

For RDS: look for `DatabaseInstance` without `backupRetention`. For DynamoDB: look for `Table` constructs without `pointInTimeRecovery: true`. Both default to disabled in CDK.

### BAD — rds and dynamodb with no pitr

```ts
import { DatabaseInstance, DatabaseInstanceEngine } from 'aws-cdk-lib/aws-rds';
import { Table, AttributeType } from 'aws-cdk-lib/aws-dynamodb';

new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.POSTGRES,
  vpc,
  // backupRetention not set — defaults to 1 day, no cross-region PITR
});

new Table(this, 'SessionTable', {
  partitionKey: { name: 'pk', type: AttributeType.STRING },
  // pointInTimeRecovery not set — defaults to false
});
```

### GOOD — pitr enabled on both rds and dynamodb

```ts
import { Duration } from 'aws-cdk-lib';

new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.POSTGRES,
  vpc,
  backupRetention: Duration.days(14),
  deletionProtection: true,
  multiAz: true,
});

new Table(this, 'SessionTable', {
  partitionKey: { name: 'pk', type: AttributeType.STRING },
  pointInTimeRecovery: true,
});
```

---

## Check F — No chaos / fault injection tests (ARP-006)

### Detection

Look for absence of AWS FIS `ExperimentTemplate` resources or any structured fault injection in test automation. This is an advisory finding; flag when resiliency policies (Polly, retry, DLQ) have no corresponding failure tests.

### BAD — polly retry policy with no fis test

```ts
// Policy configured but never exercised
new Queue(this, 'OrdersQueue', { deadLetterQueue: { queue: dlq, maxReceiveCount: 3 } });
// No AWS FIS template or chaos test validates the DLQ actually receives messages
```

### GOOD — fis experiment template validates dlq

```ts
import { CfnExperimentTemplate } from 'aws-cdk-lib/aws-fis';

new CfnExperimentTemplate(this, 'LambdaFailureExperiment', {
  description: 'Throttle Lambda to validate DLQ receives messages',
  roleArn: fisRole.roleArn,
  stopConditions: [{ source: 'none' }],
  targets: { lambda: { resourceType: 'aws:lambda:function', selectionMode: 'ALL',
      resourceArns: [processorFn.functionArn] } },
  actions: { throttle: { actionId: 'aws:lambda:invoke-api-internal-error',
      parameters: { duration: 'PT2M' }, targets: { Functions: 'lambda' } } },
});
```

## Checklist

- [ ] Every SQS queue used by Lambda or EventBridge has a DLQ with a monitoring alarm
- [ ] EventBridge targets specify `retryAttempts` and `maxEventAge`
- [ ] All production ASGs/ECS services have `minCapacity` ≥ 1 (preferably ≥ 2 for Multi-AZ)
- [ ] Critical S3 buckets have versioning and Cross-Region Replication enabled
- [ ] All RDS instances have `backupRetention` ≥ 7 days and all DynamoDB tables have PITR
- [ ] At least one AWS FIS template exists per resilience policy
