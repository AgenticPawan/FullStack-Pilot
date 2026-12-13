---
name: aws-secrets-management
description: Reviews AWS Secrets Manager, KMS, and SSM Parameter Store usage for plaintext secrets in environment variables, disabled rotation, missing CMK encryption, and SSM plain-string tiers for sensitive values.
when_to_use: Secrets Manager, KMS, SSM Parameter Store, rotation, plaintext env var, CMK, envelope encryption, secret
applies_to: aws
---

<!-- Version index: KMS-001..KMS-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| KMS-001 | P0 | Plaintext secret passed as Lambda / ECS environment variable |
| KMS-002 | P1 | Secrets Manager secret has automatic rotation disabled |
| KMS-003 | P1 | Secret encrypted with AWS managed key instead of CMK |
| KMS-004 | P0 | SSM SecureString parameter stored as `String` (plain text) |
| KMS-005 | P1 | KMS key annual auto-rotation disabled |
| KMS-006 | P2 | No resource policy on KMS key (over-permissive by default) |

## Check A — plaintext secret in env var (KMS-001)

### Detection
Grep CDK stacks for `environment:` blocks inside Lambda, ECS task definitions, or Fargate containers that contain literal string values resembling credentials (DB passwords, API tokens, JWT secrets). These values survive in CloudFormation templates and CloudWatch Logs.

### BAD — secret value hard-coded in environment
```ts
import * as lambda from 'aws-cdk-lib/aws-lambda';

new lambda.Function(this, 'ApiFunction', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  environment: {
    DB_PASSWORD: 'hunter2',          // plaintext in CFN template
    STRIPE_KEY: 'sk_live_<replace>', // visible in console
  },
});
```

### GOOD — reference Secrets Manager ARN; application retrieves at runtime
```ts
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';

const dbSecret = secretsmanager.Secret.fromSecretNameV2(
  this, 'DbSecret', 'prod/myapp/db');

new lambda.Function(this, 'ApiFunction', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  environment: {
    DB_SECRET_ARN: dbSecret.secretArn,  // only the ARN, not the value
  },
});
dbSecret.grantRead(fn);
```

## Check B — rotation disabled (KMS-002)

### Detection
Grep CDK for `new secretsmanager.Secret(` without `generateSecretString` + a rotation schedule, or `enableRotation: false`. Unrotated secrets extend the blast radius of any credential leak indefinitely.

### BAD — secret created without rotation
```ts
const dbSecret = new secretsmanager.Secret(this, 'DbSecret', {
  description: 'RDS master credentials',
  generateSecretString: {
    secretStringTemplate: JSON.stringify({ username: 'admin' }),
    generateStringKey: 'password',
    excludePunctuation: true,
  },
  // no rotation — credential stays valid forever
});
```

### GOOD — automatic rotation every 30 days
```ts
const dbSecret = new secretsmanager.Secret(this, 'DbSecret', {
  description: 'RDS master credentials',
  generateSecretString: {
    secretStringTemplate: JSON.stringify({ username: 'admin' }),
    generateStringKey: 'password',
    excludePunctuation: true,
  },
});
dbSecret.addRotationSchedule('Rotation', {
  automaticallyAfter: cdk.Duration.days(30),
  hostedRotation: secretsmanager.HostedRotation.mysqlSingleUser(),
});
```

## Check C — secret encrypted with AWS managed key (KMS-003)

### Detection
Grep CDK for `new secretsmanager.Secret(` without an `encryptionKey` property. AWS managed keys (`aws/secretsmanager`) provide no audit trail of key usage by application and cannot be restricted via key policies.

### BAD — default AWS managed key
```ts
const apiKeySecret = new secretsmanager.Secret(this, 'ApiKey', {
  secretName: 'prod/myapp/api-key',
  // no encryptionKey → uses aws/secretsmanager (AWS managed)
});
```

### GOOD — customer-managed KMS key with least-privilege policy
```ts
import * as kms from 'aws-cdk-lib/aws-kms';

const secretKey = new kms.Key(this, 'SecretKey', {
  description: 'CMK for application secrets',
  enableKeyRotation: true,
});

const apiKeySecret = new secretsmanager.Secret(this, 'ApiKey', {
  secretName: 'prod/myapp/api-key',
  encryptionKey: secretKey,
});
```

## Check D — SSM SecureString stored as plain String (KMS-004)

### Detection
Grep CDK for `new ssm.StringParameter(` where the parameter name or description suggests sensitive content (password, key, token, cert). Plain `StringParameter` stores unencrypted; use `StringParameter` with `type: ssm.ParameterType.SECURE_STRING` or `ssm.Secret`.

### BAD — sensitive value in unencrypted SSM parameter
```ts
import * as ssm from 'aws-cdk-lib/aws-ssm';

new ssm.StringParameter(this, 'JwtSecret', {
  parameterName: '/myapp/jwt-signing-key',
  stringValue: 'super-secret-jwt-key',  // stored unencrypted
});
```

### GOOD — SecureString via Secrets Manager or SSM SecureString tier
```ts
// Option 1: use Secrets Manager (preferred)
new secretsmanager.Secret(this, 'JwtSigningKey', {
  secretName: '/myapp/jwt-signing-key',
  encryptionKey: secretKey,
});

// Option 2: SSM SecureString (CFN does not support SecureString natively;
// create via custom resource or CLI and reference by name in CDK)
// new ssm.StringParameter — parameterType SECURE_STRING not supported in CDK L2
// Use aws-cdk-lib/aws-secretsmanager for new parameters.
```

## Check E — KMS key rotation disabled (KMS-005)

### Detection
Grep CDK for `new kms.Key(` without `enableKeyRotation: true`. AWS recommends annual rotation for all CMKs. Stale keys increase the exposure window if the key material is ever compromised.

### BAD — custom KMS key without rotation
```ts
const encryptionKey = new kms.Key(this, 'EncKey', {
  description: 'Data encryption key',
  // enableKeyRotation omitted → defaults to false
});
```

### GOOD — annual rotation enabled
```ts
const encryptionKey = new kms.Key(this, 'EncKey', {
  description: 'Data encryption key',
  enableKeyRotation: true,       // rotates every 365 days
  removalPolicy: cdk.RemovalPolicy.RETAIN,
});
```

## Check F — no KMS key resource policy (KMS-006)

### Detection
Grep CDK for `new kms.Key(` without explicit `policy` or `addToResourcePolicy` calls. The default key policy grants the root account full access but does not restrict which IAM principals can use the key for encrypt/decrypt operations. Add a policy that allows only the services and roles that legitimately need it.

### BAD — default key policy (any IAM principal in the account can use it)
```ts
const key = new kms.Key(this, 'AppKey', {
  enableKeyRotation: true,
  // no addToResourcePolicy — any IAM entity with kms:Decrypt can use it
});
```

### GOOD — explicit policy scoped to consuming role
```ts
const key = new kms.Key(this, 'AppKey', {
  enableKeyRotation: true,
});
key.addToResourcePolicy(new iam.PolicyStatement({
  principals: [appRole],
  actions: ['kms:Decrypt', 'kms:GenerateDataKey'],
  resources: ['*'],
  conditions: {
    StringEquals: { 'kms:ViaService': `secretsmanager.${this.region}.amazonaws.com` },
  },
}));
```

## Checklist

- [ ] No literal secret values in Lambda/ECS environment variables or task definitions
- [ ] All Secrets Manager secrets have an automatic rotation schedule (≤30 days for credentials)
- [ ] All secrets use a customer-managed KMS key (`encryptionKey: secretKey`)
- [ ] No sensitive values stored in SSM plain `StringParameter`; use SecureString or Secrets Manager
- [ ] All `kms.Key` constructs have `enableKeyRotation: true`
- [ ] KMS key resource policies scope usage to specific IAM roles or ViaService conditions
