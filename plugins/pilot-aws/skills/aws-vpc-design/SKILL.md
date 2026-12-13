---
name: aws-vpc-design
description: Reviews VPC architecture for Multi-AZ redundancy, correct subnet routing, CIDR sizing, DNS settings, Flow Log cost, and subnet segregation.
when_to_use: vpc design, subnet layout, multi-az, nat gateway, vpc cidr, dns resolution, flow logs, database subnet
applies_to: aws
---

<!-- Version index: VPC-001..VPC-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| VPC-001 | P1 | Single-AZ subnet layout — no Multi-AZ redundancy |
| VPC-002 | P1 | Private subnet routes directly to internet gateway (no NAT / VPC endpoint) |
| VPC-003 | P2 | VPC CIDR too small for planned growth |
| VPC-004 | P2 | DNS resolution or DNS hostnames not enabled |
| VPC-005 | P2 | Flow Logs sent only to CloudWatch — high cost for busy VPCs |
| VPC-006 | P2 | No dedicated database subnet group — DB instances co-located with app instances |

---

## Check A — Single-AZ subnet layout (VPC-001)

### Detection

Look for `SubnetConfiguration` arrays where every entry uses the same `availabilityZone` or where `maxAzs` is 1 on the `Vpc` construct.

### BAD — single-az vpc

```ts
import { Vpc, SubnetType } from 'aws-cdk-lib/aws-ec2';

new Vpc(this, 'AppVpc', {
  maxAzs: 1,                   // entire VPC in one AZ
  subnetConfiguration: [
    { name: 'public',  subnetType: SubnetType.PUBLIC,           cidrMask: 24 },
    { name: 'private', subnetType: SubnetType.PRIVATE_WITH_EGRESS, cidrMask: 24 },
  ],
});
```

### GOOD — multi-az vpc

```ts
import { Vpc, SubnetType } from 'aws-cdk-lib/aws-ec2';

new Vpc(this, 'AppVpc', {
  maxAzs: 3,                   // spread across 3 AZs for HA
  subnetConfiguration: [
    { name: 'public',    subnetType: SubnetType.PUBLIC,                cidrMask: 24 },
    { name: 'private',   subnetType: SubnetType.PRIVATE_WITH_EGRESS,   cidrMask: 22 },
    { name: 'isolated',  subnetType: SubnetType.PRIVATE_ISOLATED,      cidrMask: 24 },
  ],
});
```

---

## Check B — Private subnet routes to internet gateway (VPC-002)

### Detection

Check route tables for a `0.0.0.0/0 → igw-*` entry on a subnet that should be private. In CDK, look for custom `CfnRoute` with `gatewayId` pointing to an IGW on a `PRIVATE_*` subnet.

### BAD — private subnet bypasses nat

```ts
import { CfnRoute, Vpc, SubnetType } from 'aws-cdk-lib/aws-ec2';

const vpc = new Vpc(this, 'AppVpc', { maxAzs: 2 });

// Manually adding a route that bypasses the NAT Gateway
new CfnRoute(this, 'BadRoute', {
  routeTableId: vpc.privateSubnets[0].routeTable.routeTableId,
  destinationCidrBlock: '0.0.0.0/0',
  gatewayId: vpc.internetGatewayId,  // should be a NAT Gateway or VPC endpoint
});
```

### GOOD — egress through nat gateway

```ts
import { Vpc, SubnetType } from 'aws-cdk-lib/aws-ec2';

// CDK's PRIVATE_WITH_EGRESS automatically routes through the NAT Gateway
new Vpc(this, 'AppVpc', {
  maxAzs: 2,
  natGateways: 2,   // one per AZ for HA
  subnetConfiguration: [
    { name: 'public',  subnetType: SubnetType.PUBLIC,                cidrMask: 24 },
    { name: 'private', subnetType: SubnetType.PRIVATE_WITH_EGRESS,   cidrMask: 22 },
  ],
});
```

---

## Check C — VPC CIDR too small (VPC-003)

### Detection

Grep for `cidr:` in CDK stacks. A `/24` gives only 251 usable IPs; a `/28` gives 11. For VPCs expected to hold multiple subnets and AZs, a minimum of `/20` is recommended.

### BAD — cidr too small for growth

```ts
new Vpc(this, 'AppVpc', {
  ipAddresses: IpAddresses.cidr('10.0.0.0/24'),  // only 251 usable IPs total
  maxAzs: 3,
});
```

### GOOD — cidr sized for growth

```ts
import { IpAddresses, Vpc } from 'aws-cdk-lib/aws-ec2';

new Vpc(this, 'AppVpc', {
  ipAddresses: IpAddresses.cidr('10.0.0.0/20'),  // 4 096 IPs, room for many subnets and AZs
  maxAzs: 3,
});
```

---

## Check D — DNS resolution or DNS hostnames not enabled (VPC-004)

### Detection

Check for `enableDnsSupport: false` or `enableDnsHostnames: false` in CDK `Vpc` props. Both must be `true` for Route 53 Private Hosted Zones and VPC endpoints to work.

### BAD — dns disabled

```ts
new Vpc(this, 'AppVpc', {
  maxAzs: 2,
  enableDnsSupport: false,    // breaks VPC endpoints and Route 53 PHZ
  enableDnsHostnames: false,
});
```

### GOOD — dns explicitly enabled

```ts
new Vpc(this, 'AppVpc', {
  maxAzs: 2,
  enableDnsSupport: true,
  enableDnsHostnames: true,
});
```

---

## Check E — Flow Logs sent only to CloudWatch (VPC-005)

### Detection

Look for `FlowLog` constructs where `destination` is `FlowLogDestination.toCloudWatchLogs()` without an S3 archival path. For high-traffic VPCs, CloudWatch ingestion costs ~$0.50/GB vs S3 ~$0.023/GB.

### BAD — flow logs to cloudwatch only

```ts
import { FlowLog, FlowLogDestination, FlowLogTrafficType } from 'aws-cdk-lib/aws-ec2';

new FlowLog(this, 'VpcFlowLog', {
  resourceType: FlowLogResourceType.fromVpc(vpc),
  destination: FlowLogDestination.toCloudWatchLogs(),   // expensive for high-volume VPCs
  trafficType: FlowLogTrafficType.ALL,
});
```

### GOOD — flow logs to s3 with cloudwatch for alarms

```ts
import { Bucket } from 'aws-cdk-lib/aws-s3';
import { FlowLog, FlowLogDestination, FlowLogTrafficType, FlowLogResourceType } from 'aws-cdk-lib/aws-ec2';

const flowLogBucket = new Bucket(this, 'FlowLogBucket', {
  lifecycleRules: [{ expiration: Duration.days(90) }],
  enforceSSL: true,
});

new FlowLog(this, 'VpcFlowLog', {
  resourceType: FlowLogResourceType.fromVpc(vpc),
  destination: FlowLogDestination.toS3(flowLogBucket),
  trafficType: FlowLogTrafficType.ALL,
});
```

---

## Check F — No dedicated database subnet group (VPC-006)

### Detection

Look for RDS or ElastiCache instances placed in `PRIVATE_WITH_EGRESS` subnets rather than `PRIVATE_ISOLATED` subnets. Database subnets should have no outbound internet route.

### BAD — rds in app subnet tier

```ts
import { DatabaseInstance, DatabaseInstanceEngine } from 'aws-cdk-lib/aws-rds';

// vpc.privateSubnets = PRIVATE_WITH_EGRESS subnets (has NAT route — unnecessary for DB)
new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.POSTGRES,
  vpc,
  vpcSubnets: { subnets: vpc.privateSubnets },  // wrong tier
});
```

### GOOD — rds in isolated database subnet

```ts
import { SubnetType } from 'aws-cdk-lib/aws-ec2';
import { DatabaseInstance, DatabaseInstanceEngine } from 'aws-cdk-lib/aws-rds';

new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.POSTGRES,
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },  // isolated — no NAT route
  multiAz: true,
});
```

## Checklist

- [ ] VPC spans at least 2 AZs (3 preferred)
- [ ] `natGateways` ≥ `maxAzs` for HA egress
- [ ] VPC CIDR is `/20` or larger
- [ ] `enableDnsSupport` and `enableDnsHostnames` both `true`
- [ ] Flow Logs destination is S3 (optionally replicated to CloudWatch for alarming)
- [ ] Database/cache tiers use `PRIVATE_ISOLATED` subnets
