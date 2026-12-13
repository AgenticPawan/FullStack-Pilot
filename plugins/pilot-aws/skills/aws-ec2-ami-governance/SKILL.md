---
name: aws-ec2-ami-governance
description: Reviews EC2 instance configurations and AMI lifecycle for IMDSv2 enforcement, public IP assignment, SSH exposure, stale AMI ages, and absent instance profiles.
when_to_use: EC2, IMDSv2, instance metadata, public IP, SSH, AMI, instance profile, patch, metadata service
applies_to: aws
---

<!-- Version index: AMI-001..AMI-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| AMI-001 | P0 | IMDSv1 allowed (IMDSv2 not enforced) on EC2 instances |
| AMI-002 | P1 | EC2 instance launched in public subnet with a public IP |
| AMI-003 | P0 | SSH port (22) or RDP (3389) open to the internet |
| AMI-004 | P1 | AMI older than 90 days in use (unpatched OS baseline) |
| AMI-005 | P1 | EC2 instance launched without an IAM instance profile |

## Check A — IMDSv1 allowed (AMI-001)

### Detection
Grep CDK for `new ec2.Instance(` or `new ec2.LaunchTemplate(` without `requireImdsv2: true`. IMDSv1 allows any process (including SSRF-vulnerable web apps) to query `http://169.254.169.254/latest/meta-data/iam/security-credentials/` without an extra PUT token step, exposing temporary instance credentials.

### BAD — IMDSv1 enabled (default; SSRF exploitable)
```ts
import * as ec2 from 'aws-cdk-lib/aws-ec2';

new ec2.Instance(this, 'AppServer', {
  vpc,
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
  machineImage: ec2.MachineImage.latestAmazonLinux2(),
  // requireImdsv2 not set — IMDSv1 reachable via simple GET
});
```

### GOOD — IMDSv2 required; PUT token mandatory
```ts
new ec2.Instance(this, 'AppServer', {
  vpc,
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
  machineImage: ec2.MachineImage.latestAmazonLinux2023(),
  requireImdsv2: true,
});
```

For Launch Templates (ECS / EKS node groups):
```ts
new ec2.LaunchTemplate(this, 'NodeLt', {
  requireImdsv2: true,
  httpPutResponseHopLimit: 1,  // prevent forwarded metadata requests from pods
});
```

## Check B — EC2 in public subnet with public IP (AMI-002)

### Detection
Grep CDK for `new ec2.Instance(` with `vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC }` or `associatePublicIpAddress: true`. Application servers, databases, and internal services should not have public IPs; expose them through a load balancer or PrivateLink.

### BAD — instance with public IP in public subnet
```ts
new ec2.Instance(this, 'ApiServer', {
  vpc,
  vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
  associatePublicIpAddress: true,   // directly reachable from internet
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
  machineImage: ec2.MachineImage.latestAmazonLinux2023(),
});
```

### GOOD — instance in private subnet; ALB in public subnet handles ingress
```ts
new ec2.Instance(this, 'ApiServer', {
  vpc,
  vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
  // no associatePublicIpAddress — no direct internet access
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
  machineImage: ec2.MachineImage.latestAmazonLinux2023(),
  requireImdsv2: true,
});
```

## Check C — SSH / RDP open to internet (AMI-003)

### Detection
Grep CDK for `sg.addIngressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(22))` or port 3389. This duplicates VPN-002 at the EC2/AMI layer with AMI-specific remediation (SSM Session Manager, EC2 Instance Connect). Refer also to aws-network-security VPN-002.

### BAD — SSH open to 0.0.0.0/0
```ts
const instanceSg = new ec2.SecurityGroup(this, 'InstanceSg', { vpc });
instanceSg.addIngressRule(
  ec2.Peer.anyIpv4(),
  ec2.Port.tcp(22),
  'SSH',  // brute-force and credential stuffing target
);
```

### GOOD — no SSH; use SSM Session Manager
```ts
// No SSH inbound rule
// Instance role gets AmazonSSMManagedInstanceCore managed policy
instance.role.addManagedPolicy(
  iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
);
// SSM Agent contacts SSM over HTTPS — no inbound port needed
```

## Check D — stale AMI older than 90 days (AMI-004)

### Detection
Grep CDK for `ec2.MachineImage.genericLinux({ 'us-east-1': 'ami-xxxxxxxx' })` with hardcoded AMI IDs, or `machineImage: ec2.MachineImage.lookup(...)` where the looked-up AMI has not been refreshed. AMIs older than 90 days likely miss OS security patches; use `latestAmazonLinux2023()` or a pipeline-managed golden AMI with a maximum-age policy.

### BAD — hardcoded AMI ID (may be months or years old)
```ts
new ec2.Instance(this, 'Server', {
  machineImage: ec2.MachineImage.genericLinux({
    'us-east-1': 'ami-0c55b159cbfafe1f0',  // frozen in time
  }),
});
```

### GOOD — SSM parameter resolves latest Amazon Linux 2023 AMI at deploy time
```ts
new ec2.Instance(this, 'Server', {
  machineImage: ec2.MachineImage.latestAmazonLinux2023(),
  // resolves /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64
  // at cdk synth time — always current
});
```

For golden AMIs managed by EC2 Image Builder, store the latest AMI ID in an SSM parameter and resolve it:
```ts
new ec2.Instance(this, 'Server', {
  machineImage: ec2.MachineImage.fromSsmParameter(
    '/myorg/golden-ami/al2023/latest',
    { os: ec2.OperatingSystemType.LINUX }),
});
```

## Check E — instance without IAM instance profile (AMI-005)

### Detection
Grep CDK for `new ec2.Instance(` without a `role` property. Without an instance profile, the instance cannot authenticate to AWS APIs using temporary credentials and is likely to use long-lived IAM user keys stored on disk — a common persistence technique for attackers who gain instance access.

### BAD — instance without a role (no instance profile)
```ts
new ec2.Instance(this, 'Server', {
  vpc,
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
  machineImage: ec2.MachineImage.latestAmazonLinux2023(),
  // no role — application code uses hardcoded credentials or env vars
});
```

### GOOD — instance role with least-privilege policy
```ts
const instanceRole = new iam.Role(this, 'ServerRole', {
  assumedBy: new iam.ServicePrincipal('ec2.amazonaws.com'),
  managedPolicies: [
    iam.ManagedPolicy.fromAwsManagedPolicyName('AmazonSSMManagedInstanceCore'),
  ],
});
// grant only what the application needs
appBucket.grantRead(instanceRole);

new ec2.Instance(this, 'Server', {
  vpc,
  instanceType: ec2.InstanceType.of(ec2.InstanceClass.T3, ec2.InstanceSize.MEDIUM),
  machineImage: ec2.MachineImage.latestAmazonLinux2023(),
  role: instanceRole,
  requireImdsv2: true,
});
```

## Checklist

- [ ] All `ec2.Instance` and `ec2.LaunchTemplate` constructs have `requireImdsv2: true`
- [ ] Launch templates for EKS/ECS node groups have `httpPutResponseHopLimit: 1`
- [ ] No instances in public subnets with `associatePublicIpAddress: true`
- [ ] No SSH (22) or RDP (3389) inbound rules; use SSM Session Manager
- [ ] AMIs use `latestAmazonLinux2023()` or SSM-parameter-resolved golden AMIs (no hardcoded IDs)
- [ ] All EC2 instances have an IAM `role` with `AmazonSSMManagedInstanceCore` at minimum
