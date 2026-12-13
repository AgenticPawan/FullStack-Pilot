---
name: aws-s3-governance
description: Reviews AWS S3 bucket configuration for public access exposure, missing encryption, absent versioning, and disabled access logging.
when_to_use: S3, bucket, public access, block public access, encryption, versioning, access logging, MFA delete, bucket ACL, S3 governance
applies_to: aws
---

<!-- Version index: S3S-001..S3S-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| S3S-001 | P0 | Block Public Access not enabled at bucket level |
| S3S-002 | P0 | Bucket policy allows unauthenticated s3:GetObject (Principal: *) |
| S3S-003 | P1 | Server-side encryption not configured (SSE-S3 or SSE-KMS) |
| S3S-004 | P1 | Versioning disabled on state/artifact/data bucket |
| S3S-005 | P2 | Server access logging not enabled |
| S3S-006 | P2 | MFA Delete not enabled on critical data bucket |
| S3S-007 | P1 | Bucket ACL not set to BucketOwnerEnforced (legacy ACLs active) |

## Check A — block public access absent (S3S-001)

### Detection
Grep CDK stacks for `new Bucket(` without `blockPublicAccess: BlockPublicAccess.BLOCK_ALL`. In CloudFormation, grep for `PublicAccessBlockConfiguration` missing or `BlockPublicAcls: false`.

### BAD — bucket is publicly accessible
```ts
import { Bucket } from 'aws-cdk-lib/aws-s3';

const dataBucket = new Bucket(this, 'DataBucket', {
  bucketName: 'my-app-data',
  // No blockPublicAccess — defaults to no blocking
});
```

### GOOD — all public access blocked
```ts
import { Bucket, BlockPublicAccess } from 'aws-cdk-lib/aws-s3';

const dataBucket = new Bucket(this, 'DataBucket', {
  bucketName: 'my-app-data',
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
});
```

## Check B — unauthenticated bucket policy (S3S-002)

### Detection
Grep `addToResourcePolicy` or inline `BucketPolicy` resources for `Principal: '*'` or `Principal: { AWS: '*' }` paired with `s3:GetObject` without a `Condition` restricting access.

### BAD — anyone on the internet can read objects
```ts
dataBucket.addToResourcePolicy(new iam.PolicyStatement({
  effect: iam.Effect.ALLOW,
  principals: [new iam.AnyPrincipal()],
  actions: ['s3:GetObject'],
  resources: [dataBucket.arnForObjects('*')],
}));
```

### GOOD — access restricted to CloudFront OAC or specific IAM role
```ts
import { OriginAccessIdentity } from 'aws-cdk-lib/aws-cloudfront';

dataBucket.addToResourcePolicy(new iam.PolicyStatement({
  effect: iam.Effect.ALLOW,
  principals: [new iam.ServicePrincipal('cloudfront.amazonaws.com')],
  actions: ['s3:GetObject'],
  resources: [dataBucket.arnForObjects('*')],
  conditions: {
    StringEquals: { 'AWS:SourceArn': distribution.distributionArn },
  },
}));
```

## Check C — missing encryption (S3S-003)

### Detection
Grep for `new Bucket(` without an `encryption` property. The CDK default is `BucketEncryption.S3_MANAGED` only when explicitly set; the actual S3 default is SSE-S3 since 2023 but CDK does not enforce it in IaC without an explicit prop.

### BAD — encryption not declared in IaC (not auditable)
```ts
const artifactBucket = new Bucket(this, 'ArtifactBucket', {
  versioned: true,
  // encryption not specified — not auditable via IaC policy
});
```

### GOOD — SSE-KMS with dedicated CMK for audit and key rotation
```ts
import { Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { Key } from 'aws-cdk-lib/aws-kms';

const bucketKey = new Key(this, 'BucketKey', { enableKeyRotation: true });
const artifactBucket = new Bucket(this, 'ArtifactBucket', {
  versioned: true,
  encryption: BucketEncryption.KMS,
  encryptionKey: bucketKey,
  bucketKeyEnabled: true, // reduces KMS API call cost
});
```

## Check D — versioning disabled (S3S-004)

### Detection
Grep for `new Bucket(` on buckets used for Terraform state, CDK assets, build artifacts, or user-uploaded documents without `versioned: true`.

### BAD — no versioning on artifact store
```ts
const deployBucket = new Bucket(this, 'DeployBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  // versioned not set — overwritten objects are unrecoverable
});
```

### GOOD — versioning enabled with lifecycle rule for cost control
```ts
import { Bucket, BlockPublicAccess } from 'aws-cdk-lib/aws-s3';

const deployBucket = new Bucket(this, 'DeployBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  versioned: true,
  lifecycleRules: [{
    noncurrentVersionExpiration: Duration.days(30),
    noncurrentVersionTransitions: [{
      storageClass: s3.StorageClass.GLACIER,
      transitionAfter: Duration.days(7),
    }],
  }],
});
```

## Check E — access logging disabled (S3S-005)

### Detection
Grep for `new Bucket(` without `serverAccessLogsBucket` or `serverAccessLogsPrefix`. Without access logs, there is no audit trail of who accessed objects.

### BAD — no access logs
```ts
const dataBucket = new Bucket(this, 'DataBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  versioned: true,
});
```

### GOOD — access logs sent to a dedicated logging bucket
```ts
const logBucket = new Bucket(this, 'AccessLogBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  lifecycleRules: [{ expiration: Duration.days(90) }],
});

const dataBucket = new Bucket(this, 'DataBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  versioned: true,
  serverAccessLogsBucket: logBucket,
  serverAccessLogsPrefix: 'data-bucket/',
});
```

## Check F — MFA Delete absent (S3S-006)

### Detection
MFA Delete cannot be configured via CDK — it requires the AWS CLI with root credentials. Check whether the bucket is documented as MFA Delete enabled in a runbook or infrastructure README, and whether the bucket stores regulated or critical data (financial records, PII, backups).

### BAD — critical backup bucket without MFA Delete
```ts
// BackupBucket stores production database exports — no MFA Delete protection
const backupBucket = new Bucket(this, 'BackupBucket', {
  versioned: true,
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
});
// MFA Delete must be enabled via CLI: aws s3api put-bucket-versioning --mfa "arn:... TOTP"
```

### GOOD — MFA Delete enabled and documented
```ts
// BackupBucket — MFA Delete enabled via CLI post-deploy (see docs/runbooks/mfa-delete.md)
const backupBucket = new Bucket(this, 'BackupBucket', {
  versioned: true,
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  removalPolicy: RemovalPolicy.RETAIN,
});
// IaC tagging signals required post-deploy step:
Tags.of(backupBucket).add('MfaDeleteRequired', 'true');
```

## Check G — legacy ACLs active (S3S-007)

### Detection
Grep for `accessControl:` in CDK Bucket props or `AccessControl` in CloudFormation that is not `BucketOwnerEnforced`. S3 ACLs were the legacy access model; bucket policies are the preferred replacement.

### BAD — legacy bucket ACL enables per-object ownership ambiguity
```ts
import { BucketAccessControl } from 'aws-cdk-lib/aws-s3';

const sharedBucket = new Bucket(this, 'SharedBucket', {
  accessControl: BucketAccessControl.PUBLIC_READ, // legacy ACL
});
```

### GOOD — ACLs disabled; bucket policy controls all access
```ts
import { ObjectOwnership } from 'aws-cdk-lib/aws-s3';

const sharedBucket = new Bucket(this, 'SharedBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED, // disables ACLs
  encryption: BucketEncryption.S3_MANAGED,
  versioned: true,
});
```

## Checklist

- [ ] `blockPublicAccess: BlockPublicAccess.BLOCK_ALL` on every bucket
- [ ] No bucket policy with `Principal: '*'` without a restrictive `Condition`
- [ ] `encryption: BucketEncryption.KMS` with key rotation enabled
- [ ] `versioned: true` on all state, artifact, and data buckets
- [ ] `serverAccessLogsBucket` configured on all buckets
- [ ] MFA Delete enabled (via CLI) on critical/regulated data buckets and documented
- [ ] `objectOwnership: ObjectOwnership.BUCKET_OWNER_ENFORCED` on all buckets
