---
name: aws-cdk-patterns
description: Reviews AWS CDK TypeScript stacks for anti-patterns including L1 constructs where L2 exist, missing Aspects, dangerous RemovalPolicy, absent cdk diff gates, and hardcoded account/region.
when_to_use: CDK, AWS CDK, cdk synth, cdk diff, L1 construct, CfnBucket, Aspect, RemovalPolicy, DESTROY, hardcoded account, hardcoded region, bootstrap, CDK patterns
applies_to: aws
---

<!-- Version index: CDK-001..CDK-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| CDK-001 | P1 | L1 (Cfn*) construct used where an L2 construct exists |
| CDK-002 | P1 | No CDK Aspect for security baseline enforcement |
| CDK-003 | P0 | `RemovalPolicy.DESTROY` on stateful resource in production stack |
| CDK-004 | P2 | `cdk diff` gate absent from deployment pipeline |
| CDK-005 | P1 | Hardcoded AWS account ID or region in stack code |
| CDK-006 | P2 | `nag` suppressions added without justification comment |
| CDK-007 | P1 | Environment not passed to `App` or `Stack` (account/region wildcards) |

## Check A — L1 constructs where L2 exists (CDK-001)

### Detection
Grep for `Cfn` prefix classes: `CfnBucket`, `CfnSecurityGroup`, `CfnFunction`, `CfnRole`, `CfnDistribution` in CDK stacks. L2 constructs provide secure defaults and simplify configuration; L1 constructs require manually setting every security property.

### BAD — L1 CfnBucket bypasses L2 defaults
```ts
import { CfnBucket } from 'aws-cdk-lib/aws-s3';

const rawBucket = new CfnBucket(this, 'DataBucket', {
  bucketEncryption: {
    serverSideEncryptionConfiguration: [{
      serverSideEncryptionByDefault: { sseAlgorithm: 'AES256' },
    }],
  },
  // Public access block must be set manually — easy to forget
});
```

### GOOD — L2 Bucket with secure defaults
```ts
import { Bucket, BlockPublicAccess, BucketEncryption } from 'aws-cdk-lib/aws-s3';

const bucket = new Bucket(this, 'DataBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  encryption: BucketEncryption.S3_MANAGED,
  versioned: true,
});
```

## Check B — no security Aspect (CDK-002)

### Detection
Grep `cdk.Aspects.of(app).add(` or `cdk.Aspects.of(stack).add(` calls in the CDK app entrypoint (`bin/*.ts`). No Aspects means no cross-cutting security enforcement at synth time (e.g., `cdk-nag` AwsSolutions or NIST 800-53 packs).

### BAD — app with no Aspects registered
```ts
// bin/app.ts
const app = new cdk.App();
new MyStack(app, 'MyStack', { env: { account: '123456789012', region: 'us-east-1' } });
app.synth();
// cdk-nag not applied — security rules not checked at synth
```

### GOOD — cdk-nag AwsSolutions pack applied to all stacks
```ts
import { App, Aspects } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';

const app = new App();
Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }));
new MyStack(app, 'MyStack', { env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' } });
app.synth();
```

## Check C — DESTROY policy on stateful resource (CDK-003)

### Detection
Grep for `removalPolicy: RemovalPolicy.DESTROY` on `Bucket`, `DatabaseInstance`, `DatabaseCluster`, `Table`, `FileSystem`, or `Key` constructs. In production stacks these must be `RETAIN` or `SNAPSHOT`.

### BAD — production database dropped on stack deletion
```ts
const prodDb = new DatabaseInstance(this, 'ProdDatabase', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  removalPolicy: RemovalPolicy.DESTROY, // deletes production data on cdk destroy
});
```

### GOOD — RETAIN in production; DESTROY gated to non-prod stacks
```ts
const isProd = this.node.tryGetContext('env') === 'prod';

const db = new DatabaseInstance(this, 'Database', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  removalPolicy: isProd ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
  deletionProtection: isProd,
});
```

## Check D — cdk diff absent from pipeline (CDK-004)

### Detection
Inspect CI/CD pipeline definition (GitHub Actions, CodePipeline, Buildkite) for a `cdk diff` or `cdk synth` step before `cdk deploy`. Without a diff gate, infrastructure changes are deployed without a human review step.

### BAD — pipeline deploys without a diff review gate
```yaml
# .github/workflows/deploy.yml
- name: Deploy infrastructure
  run: npx cdk deploy --all --require-approval never
```

### GOOD — diff output uploaded as artifact; deploy requires approval
```yaml
- name: CDK Diff
  run: npx cdk diff --all 2>&1 | tee cdk-diff.txt

- name: Upload diff
  uses: actions/upload-artifact@v4
  with:
    name: cdk-diff
    path: cdk-diff.txt

- name: Deploy infrastructure
  if: github.ref == 'refs/heads/main'
  run: npx cdk deploy --all --require-approval broadening
```

## Check E — hardcoded account or region (CDK-005)

### Detection
Grep CDK stack files for string literals matching AWS account ID patterns (`[0-9]{12}`) or region names (`us-east-1`, `eu-west-1`, etc.) outside of `cdk.json` or environment configs. Hardcoded values prevent multi-environment reuse and cause drift.

### BAD — account and region hardcoded in stack code
```ts
const myStack = new MyStack(app, 'MyStack', {
  env: {
    account: '123456789012', // breaks in every other account
    region: 'us-east-1',
  },
});
```

### GOOD — account and region resolved from CDK context or environment variables
```ts
const myStack = new MyStack(app, 'MyStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
});
```

## Check F — cdk-nag suppression without justification (CDK-006)

### Detection
Grep for `NagSuppressions.addResourceSuppressions(` or `NagSuppressions.addStackSuppressions(` without an inline `reason:` property that explains the business or technical justification. Blank or generic suppressions hide real security issues.

### BAD — suppression with no reason
```ts
NagSuppressions.addResourceSuppressions(myBucket, [
  { id: 'AwsSolutions-S1', reason: '' }, // meaningless suppression
]);
```

### GOOD — suppression with specific justification
```ts
NagSuppressions.addResourceSuppressions(myBucket, [
  {
    id: 'AwsSolutions-S1',
    reason: 'Server access logging disabled for the logging bucket itself to avoid circular log writes',
  },
]);
```

## Check G — environment not bound to stack (CDK-007)

### Detection
Grep `new MyStack(app, 'StackName', {` calls without an `env:` property. Without `env`, CDK synthesizes stack-agnostic templates that cannot use environment-specific features (e.g., AZ lookup, existing VPCs) and may deploy to the wrong account.

### BAD — stack with no environment binding
```ts
// No env — uses CDK token resolution; can't use AZ lookup or account-specific resources
new InfraStack(app, 'InfraStack');
```

### GOOD — environment explicitly bound via CDK context
```ts
const account = app.node.tryGetContext('account') ?? process.env.CDK_DEFAULT_ACCOUNT;
const region = app.node.tryGetContext('region') ?? process.env.CDK_DEFAULT_REGION ?? 'us-east-1';

new InfraStack(app, 'InfraStack', {
  env: { account, region },
  description: 'Application infrastructure stack',
});
```

## Checklist

- [ ] No `Cfn*` L1 constructs where an L2 equivalent exists
- [ ] `cdk-nag` AwsSolutions or NIST-800-53 Aspect applied in `bin/*.ts`
- [ ] No `RemovalPolicy.DESTROY` on stateful resources in production stacks
- [ ] CI/CD pipeline has `cdk diff` output step before `cdk deploy`
- [ ] No hardcoded account IDs or region strings in stack code
- [ ] All `NagSuppressions` have a non-empty `reason` explaining the justification
- [ ] Every stack has `env: { account, region }` bound from context or environment variables
