---
name: aws-security-hub-posture
description: Reviews AWS Security Hub, GuardDuty, Inspector, and Macie enablement, finding routing, suppression policies, and cross-account aggregation for enterprise security posture.
when_to_use: Security Hub, GuardDuty, Inspector, Macie, finding, suppression, posture, CSPM, threat detection, vulnerability
applies_to: aws
---

<!-- Version index: SGH-001..SGH-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| SGH-001 | P1 | Security Hub not enabled or CIS / AWS Foundational standard not subscribed |
| SGH-002 | P1 | GuardDuty detector disabled in production account |
| SGH-003 | P1 | Amazon Inspector not enabled for EC2 / ECR image scanning |
| SGH-004 | P1 | Amazon Macie not enabled when S3 buckets hold PII data |
| SGH-005 | P2 | Security Hub findings not routed to ticketing or SNS |
| SGH-006 | P2 | No cross-account Security Hub aggregator (multi-account deployment) |

## Check A — Security Hub not enabled (SGH-001)

### Detection
Grep CDK stacks and CloudFormation templates for `AWS::SecurityHub::Hub` or `new securityhub.CfnHub(`. Absence means findings from GuardDuty, Inspector, Macie, and native controls are not aggregated, and CIS Benchmark / AWS Foundational Security Best Practices standards are not evaluated.

### BAD — no Security Hub resource in any stack
```ts
// No CfnHub, no SecurityHub::Hub, no securityhub.CfnHub in the account stacks
// Security posture blind spot: CIS findings go unevaluated
```

### GOOD — Security Hub enabled with Foundational Security Best Practices
```ts
import * as securityhub from 'aws-cdk-lib/aws-securityhub';

const hub = new securityhub.CfnHub(this, 'SecurityHub', {
  enableDefaultStandards: true,  // subscribes FSBP automatically
  autoEnableControls: true,
  tags: { Environment: 'prod' },
});

// Subscribe to CIS v1.4 as well
new securityhub.CfnStandard(this, 'CISStandard', {
  standardsArn: `arn:aws:securityhub:::ruleset/cis-aws-foundations-benchmark/v/1.4.0`,
});
```

## Check B — GuardDuty detector disabled (SGH-002)

### Detection
Grep CDK / CloudFormation for `AWS::GuardDuty::Detector` or `new guardduty.CfnDetector(`. Check `enable: true` is set. GuardDuty provides ML-based threat detection (credential abuse, C2 traffic, crypto mining, S3 exfiltration). Disabling it eliminates the primary runtime threat signal.

### BAD — no GuardDuty detector (or detector disabled)
```ts
// No CfnDetector in any stack; threats go undetected at runtime
```

### GOOD — GuardDuty enabled with S3 and EKS protection
```ts
import * as guardduty from 'aws-cdk-lib/aws-guardduty';

new guardduty.CfnDetector(this, 'GuardDutyDetector', {
  enable: true,
  dataSources: {
    s3Logs: { enable: true },
    kubernetes: { auditLogs: { enable: true } },
    malwareProtection: { scanEc2InstanceWithFindings: { ebsVolumes: true } },
  },
});
```

## Check C — Inspector not enabled for ECR scanning (SGH-003)

### Detection
Grep CDK / CloudFormation for `AWS::Inspector2::Enabler` or `new inspector2.CfnEnabler(`. Without Inspector, ECR image vulnerabilities and Lambda code vulnerabilities are not surfaced automatically in the security posture view.

### BAD — no Inspector2 enabler (ECR images not scanned)
```ts
// No CfnEnabler in stacks; pushed ECR images have no CVE scanning
```

### GOOD — Inspector2 enabled for EC2, ECR, and Lambda
```ts
import * as inspector2 from 'aws-cdk-lib/aws-inspectorv2';

new inspector2.CfnEnabler(this, 'Inspector', {
  resourceTypes: ['EC2', 'ECR', 'LAMBDA'],
  accountIds: [this.account],
});
```

## Check D — Macie not enabled for PII buckets (SGH-004)

### Detection
Grep CDK / CloudFormation for `AWS::Macie::Session` or `new macie.CfnSession(`. If any S3 buckets hold customer data (names, emails, SSNs, payment data), Macie is required to detect accidental public exposure or policy drift. Absence is a compliance gap (GDPR, PCI DSS, HIPAA).

### BAD — no Macie session when S3 stores PII
```ts
// S3 bucket for customer uploads; no Macie to detect sensitive data
new s3.Bucket(this, 'CustomerDocs', {
  bucketName: 'customer-uploads-prod',
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  // Macie not enabled — PII classification invisible
});
```

### GOOD — Macie enabled and scheduled to scan PII buckets
```ts
import * as macie from 'aws-cdk-lib/aws-macie';

new macie.CfnSession(this, 'MacieSession', {
  status: 'ENABLED',
  findingPublishingFrequency: 'SIX_HOURS',
});
```

## Check E — findings not routed to alerts (SGH-005)

### Detection
Grep CDK for EventBridge rules targeting Security Hub finding events (`detail-type: Security Hub Findings - Imported`). Without routing, findings pile up in the console and are never actioned.

### BAD — no EventBridge rule for Security Hub findings
```ts
// Security Hub is enabled but no EventBridge → SNS / ticketing rule exists
// P0 findings never page anyone
```

### GOOD — high-severity findings routed to SNS → PagerDuty
```ts
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';

const alertTopic = new sns.Topic(this, 'SecurityAlerts');

new events.Rule(this, 'HighSeverityFindings', {
  eventPattern: {
    source: ['aws.securityhub'],
    detailType: ['Security Hub Findings - Imported'],
    detail: {
      findings: {
        Severity: { Label: ['CRITICAL', 'HIGH'] },
        RecordState: ['ACTIVE'],
        Workflow: { Status: ['NEW'] },
      },
    },
  },
  targets: [new targets.SnsTopic(alertTopic)],
});
```

## Check F — no cross-account aggregator (SGH-006)

### Detection
In multi-account AWS Organizations setups, grep for `AWS::SecurityHub::FindingAggregator` or `new securityhub.CfnFindingAggregator(` in the security/governance account. Without aggregation, the security team must switch between accounts to see the full picture.

### BAD — no aggregator (each account is a silo)
```ts
// Security Hub enabled per account but no CfnFindingAggregator in security account
// No consolidated view of cross-account posture
```

### GOOD — aggregator in security account covering all org regions
```ts
new securityhub.CfnFindingAggregator(this, 'OrgAggregator', {
  regionLinkingMode: 'ALL_REGIONS',
  // links all regions to the security account's Security Hub home region
});
```

## Checklist

- [ ] `AWS::SecurityHub::Hub` present with `enableDefaultStandards: true`
- [ ] CIS AWS Foundations Benchmark standard subscribed
- [ ] `AWS::GuardDuty::Detector` enabled with S3 Logs and EKS Audit Log data sources
- [ ] `AWS::Inspector2::Enabler` covers EC2, ECR, and Lambda
- [ ] `AWS::Macie::Session` enabled in accounts with PII S3 data
- [ ] EventBridge rule routes CRITICAL/HIGH Security Hub findings to SNS or ticketing
- [ ] `AWS::SecurityHub::FindingAggregator` present in security/governance account for multi-account
