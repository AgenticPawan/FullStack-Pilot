---
name: aws-network-security
description: Reviews AWS VPC security groups, NACLs, VPC endpoints, Flow Logs, PrivateLink, and network exposure for overly permissive inbound rules, missing endpoints, and disabled traffic logging.
when_to_use: Security Group, VPC endpoint, Flow Logs, PrivateLink, inbound, 0.0.0.0/0, NaCl, network ACL, SSH, RDP
applies_to: aws
---

<!-- Version index: VPN-001..VPN-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| VPN-001 | P0 | Security Group inbound rule allows 0.0.0.0/0 on sensitive ports |
| VPN-002 | P0 | SSH (22) or RDP (3389) open to the internet |
| VPN-003 | P1 | S3 / DynamoDB traffic traverses NAT Gateway (no VPC endpoint) |
| VPN-004 | P1 | VPC Flow Logs disabled |
| VPN-005 | P1 | Private subnets reachable from public subnets without SG isolation |
| VPN-006 | P2 | PrivateLink not used for cross-service calls within the same VPC |
| VPN-007 | P2 | Security Group description is empty or generic ("sg-xxxxxxxx") |

## Check A — 0.0.0.0/0 inbound on sensitive ports (VPN-001)

### Detection
Grep CDK for `.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(<port>))` where port is not 80 or 443. In CloudFormation, grep for `CidrIp: 0.0.0.0/0` with `FromPort` other than web traffic. Any port other than 80/443 open to the world is a vulnerability.

### BAD — entire internet can reach database port
```ts
import * as ec2 from 'aws-cdk-lib/aws-ec2';

dbSecurityGroup.addIngressRule(
  ec2.Peer.anyIpv4(),
  ec2.Port.tcp(5432),   // PostgreSQL accessible from anywhere
  'Allow Postgres',
);
```

### GOOD — scope inbound to the application security group only
```ts
dbSecurityGroup.addIngressRule(
  ec2.Peer.securityGroupId(appSecurityGroup.securityGroupId),
  ec2.Port.tcp(5432),
  'Allow Postgres from app tier',
);
```

## Check B — SSH / RDP open to internet (VPN-002)

### Detection
Grep CDK for `ec2.Port.tcp(22)` or `ec2.Port.tcp(3389)` paired with `ec2.Peer.anyIpv4()` or `ec2.Peer.anyIpv6()`. Direct SSH/RDP exposure is a primary attack vector; use AWS Systems Manager Session Manager instead.

### BAD — SSH port open to the world
```ts
bastionSg.addIngressRule(
  ec2.Peer.anyIpv4(),
  ec2.Port.tcp(22),
  'SSH',  // entire internet can attempt authentication
);
```

### GOOD — no SSH inbound; use SSM Session Manager
```ts
// No SSH inbound rule needed — access via SSM Session Manager
// Requires AmazonSSMManagedInstanceCore policy on the instance role
const bastionRole = new iam.Role(this, 'BastionRole', {
  assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
  managedPolicies: [
    iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
  ],
});
```

## Check C — no VPC gateway endpoint for S3 (VPN-003)

### Detection
Grep CDK for `new ec2.GatewayVpcEndpoint(` for S3 and DynamoDB. Without a gateway endpoint, all traffic to S3/DynamoDB exits the VPC through a NAT Gateway, incurring per-GB data transfer costs and routing through the public internet.

### BAD — no gateway endpoint (S3 traffic via NAT)
```ts
// Lambda / ECS tasks reading from S3 traverse NAT Gateway:
// $0.045/GB data processing charge + public internet routing
// No S3 gateway endpoint in VPC definition
```

### GOOD — gateway endpoints for S3 and DynamoDB
```ts
vpc.addGatewayEndpoint('S3Endpoint', {
  service: ec2.GatewayVpcEndpointAwsService.S3,
});
vpc.addGatewayEndpoint('DynamoDbEndpoint', {
  service: ec2.GatewayVpcEndpointAwsService.DYNAMODB,
});
```

## Check D — VPC Flow Logs disabled (VPN-004)

### Detection
Grep CDK / CloudFormation for `AWS::EC2::FlowLog` or `ec2.FlowLog`. Without Flow Logs, there is no audit trail of network connectivity, making post-incident forensics and compliance audits impossible.

### BAD — VPC created without Flow Logs
```ts
const vpc = new ec2.Vpc(this, 'AppVpc', {
  maxAzs: 2,
  natGateways: 1,
  // no flowLogs — no network traffic visibility
});
```

### GOOD — Flow Logs sent to CloudWatch Logs
```ts
const flowLogGroup = new logs.LogGroup(this, 'VpcFlowLogs', {
  retention: logs.RetentionDays.THREE_MONTHS,
});

const vpc = new ec2.Vpc(this, 'AppVpc', {
  maxAzs: 2,
  natGateways: 1,
  flowLogs: {
    'FlowLogsToCloudWatch': {
      destination: ec2.FlowLogDestination.toCloudWatchLogs(flowLogGroup),
      trafficType: ec2.FlowLogTrafficType.ALL,
    },
  },
});
```

## Check E — private subnet reachable from public without SG isolation (VPN-005)

### Detection
Grep CDK for Security Groups that allow inbound from a public subnet CIDR range (not from a specific SG). Private tier resources (databases, internal APIs) should only accept traffic from the application-tier security group, not from a CIDR that includes both public and private subnets.

### BAD — allows any traffic from VPC CIDR (includes public tier)
```ts
dbSecurityGroup.addIngressRule(
  ec2.Peer.ipv4(vpc.vpcCidrBlock),  // entire VPC — public subnets included
  ec2.Port.tcp(1433),
  'SQL Server from VPC',
);
```

### GOOD — reference the application-tier security group
```ts
dbSecurityGroup.addIngressRule(
  ec2.Peer.securityGroupId(appSecurityGroup.securityGroupId),
  ec2.Port.tcp(1433),
  'SQL Server from app tier SG only',
);
```

## Check F — no PrivateLink for cross-service calls (VPN-006)

### Detection
Grep CDK for interface VPC endpoints to services like Secrets Manager, KMS, ECR, or SQS when those services are called from resources in private subnets. Without interface endpoints, traffic routes via NAT Gateway through the public internet and incurs higher latency and cost.

### BAD — Secrets Manager calls traverse NAT Gateway
```ts
// Lambda in private subnet calls secretsmanager SDK — traffic via NAT
// No VPC interface endpoint for secretsmanager
```

### GOOD — Secrets Manager interface endpoint in the VPC
```ts
vpc.addInterfaceEndpoint('SecretsManagerEndpoint', {
  service: ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER,
  subnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
});
vpc.addInterfaceEndpoint('KmsEndpoint', {
  service: ec2.InterfaceVpcEndpointAwsService.KMS,
  subnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
});
```

## Check G — empty security group descriptions (VPN-007)

### Detection
Grep CDK for `new ec2.SecurityGroup(` without a `description` or with the auto-generated default. Meaningful descriptions are required for audit and incident response to understand the purpose of each SG without reading CDK source.

### BAD — no meaningful description
```ts
const dbSg = new ec2.SecurityGroup(this, 'DbSg', {
  vpc,
  // description omitted — defaults to 'sg-xxxxxxx'
});
```

### GOOD — descriptive name + description
```ts
const dbSg = new ec2.SecurityGroup(this, 'DbSg', {
  vpc,
  securityGroupName: 'prod-db-sg',
  description: 'Allows SQL Server access from app tier only',
  allowAllOutbound: false,
});
```

## Checklist

- [ ] No `Peer.anyIpv4()` / `Peer.anyIpv6()` inbound on ports other than 80/443
- [ ] No SSH (22) or RDP (3389) inbound rules; use SSM Session Manager instead
- [ ] Gateway VPC endpoints for S3 and DynamoDB in every VPC
- [ ] VPC Flow Logs enabled on all production VPCs (retention ≥ 90 days)
- [ ] DB / data-tier security groups scope inbound to app-tier SG only (not VPC CIDR)
- [ ] Interface VPC endpoints for Secrets Manager, KMS, ECR, SQS in private-subnet VPCs
- [ ] All Security Groups have a meaningful `description` and `securityGroupName`
