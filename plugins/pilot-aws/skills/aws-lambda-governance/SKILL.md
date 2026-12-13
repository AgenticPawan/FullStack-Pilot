---
name: aws-lambda-governance
description: Reviews AWS Lambda functions for missing dead-letter queues, over-permissive execution roles, absent reserved concurrency limits, X-Ray tracing disabled, and Graviton2/arm64 cost savings.
when_to_use: Lambda, dead-letter queue, DLQ, execution role, reserved concurrency, X-Ray, Graviton, arm64, timeout, memory
applies_to: aws
---

<!-- Version index: LAM-001..LAM-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| LAM-001 | P1 | Lambda function has no dead-letter queue (DLQ) for async invocations |
| LAM-002 | P0 | Lambda execution role has wildcard `*` actions or `AdministratorAccess` |
| LAM-003 | P1 | No reserved concurrency — function can exhaust account limit |
| LAM-004 | P2 | Active X-Ray tracing disabled |
| LAM-005 | P0 | Plaintext secret in function environment variable |
| LAM-006 | P2 | Function not using Graviton2/arm64 (cost/performance suboptimal) |
| LAM-007 | P1 | Function timeout set to default 3 s without review |

## Check A — no dead-letter queue (LAM-001)

### Detection
Grep CDK for `new lambda.Function(` without a `deadLetterQueue` or `deadLetterTopic` property. For asynchronously invoked functions (SNS, S3 events, EventBridge), failed invocations after two retries are silently discarded without a DLQ.

### BAD — async Lambda with no DLQ
```ts
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as events from 'aws-cdk-lib/aws-events';

new lambda.Function(this, 'ProcessOrderFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src/order-processor'),
  // triggered by EventBridge — failed events silently dropped
});
```

### GOOD — DLQ captures failed async invocations
```ts
import * as sqs from 'aws-cdk-lib/aws-sqs';

const dlq = new sqs.Queue(this, 'ProcessOrderDlq', {
  retentionPeriod: cdk.Duration.days(14),
});

new lambda.Function(this, 'ProcessOrderFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src/order-processor'),
  deadLetterQueue: dlq,
  retryAttempts: 2,
});
```

## Check B — over-permissive execution role (LAM-002)

### Detection
Grep CDK for Lambda `role` property or auto-created execution roles where `AdministratorAccess` or wildcard actions are attached. Lambda execution roles should follow least-privilege — only the services the function actually calls.

### BAD — AdministratorAccess on Lambda execution role
```ts
const fn = new lambda.Function(this, 'DataFn', {
  runtime: lambda.Runtime.PYTHON_3_12,
  handler: 'handler.main',
  code: lambda.Code.fromAsset('src'),
});
fn.role!.addManagedPolicy(
  iam.ManagedPolicy.fromAwsManagedPolicyName('AdministratorAccess'), // entire AWS API
);
```

### GOOD — grant only required permissions via CDK grant methods
```ts
const fn = new lambda.Function(this, 'DataFn', {
  runtime: lambda.Runtime.PYTHON_3_12,
  handler: 'handler.main',
  code: lambda.Code.fromAsset('src'),
});
// Use CDK high-level grant methods — they generate minimal policy statements
inputBucket.grantRead(fn);
outputTable.grantWriteData(fn);
secret.grantRead(fn);
```

## Check C — no reserved concurrency (LAM-003)

### Detection
Grep CDK for `new lambda.Function(` without `reservedConcurrentExecutions`. Functions without limits can exhaust the account's concurrency pool (default 1000) under traffic spikes, starving other functions and triggering throttling-induced errors across the account.

### BAD — no concurrency limit (can starve account)
```ts
new lambda.Function(this, 'HighTrafficFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  // no reservedConcurrentExecutions — unbounded scaling
});
```

### GOOD — reserved concurrency set based on expected peak + headroom
```ts
new lambda.Function(this, 'HighTrafficFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  reservedConcurrentExecutions: 200,  // reserve 200; others get remaining 800
});
```

## Check D — X-Ray tracing disabled (LAM-004)

### Detection
Grep CDK for `new lambda.Function(` without `tracing: lambda.Tracing.ACTIVE`. Without X-Ray, there is no distributed trace of a function's downstream calls (DynamoDB, SQS, HTTP), making latency debugging and cold start profiling very difficult.

### BAD — no X-Ray tracing
```ts
new lambda.Function(this, 'ApiFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  // no tracing — cold starts and downstream latencies invisible
});
```

### GOOD — active X-Ray tracing
```ts
new lambda.Function(this, 'ApiFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  tracing: lambda.Tracing.ACTIVE,
  environment: {
    AWS_XRAY_SDK_ENABLED: 'true',
  },
});
```

## Check E — plaintext secret in env var (LAM-005)

### Detection
Grep CDK `environment:` blocks inside Lambda definitions for values that look like secrets (long random strings, keys containing "secret", "password", "key", "token"). This duplicates IAM-001 at the Lambda layer with Lambda-specific fix guidance.

### BAD — API key hard-coded in environment
```ts
new lambda.Function(this, 'ThirdPartyFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  environment: {
    THIRD_PARTY_KEY: 'tpk_live_<replace>',  // visible in console + CFN
  },
});
```

### GOOD — pass the Secrets Manager ARN; retrieve at runtime
```ts
const apiKeySecret = secretsmanager.Secret.fromSecretNameV2(
  this, 'ThirdPartyKey', 'prod/myapp/third-party-key');

const fn = new lambda.Function(this, 'ThirdPartyFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  environment: {
    API_KEY_SECRET_ARN: apiKeySecret.secretArn,
  },
});
apiKeySecret.grantRead(fn);
```

## Check F — x86_64 architecture (LAM-006)

### Detection
Grep CDK for `new lambda.Function(` without `architecture: lambda.Architecture.ARM_64`. Graviton2 (arm64) Lambda is 20% cheaper and up to 34% faster for most Node.js, Python, and Java workloads.

### BAD — default x86_64 architecture
```ts
new lambda.Function(this, 'ProcessFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  // architecture defaults to X86_64 — higher cost
});
```

### GOOD — Graviton2 arm64
```ts
new lambda.Function(this, 'ProcessFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  architecture: lambda.Architecture.ARM_64,
});
```

## Check G — default 3 s timeout (LAM-007)

### Detection
Grep CDK for `new lambda.Function(` without a `timeout` property. The CDK default is 3 seconds, which is acceptable only for trivial synchronous handlers. Any function that calls a database, external API, or S3 needs a timeout reviewed explicitly.

### BAD — no timeout set (silent default of 3 s)
```ts
new lambda.Function(this, 'DbQueryFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  // default 3 s — DB calls during cold start will time out
});
```

### GOOD — explicit timeout with justification comment
```ts
new lambda.Function(this, 'DbQueryFn', {
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset('src'),
  timeout: cdk.Duration.seconds(30), // p99 DB query ~8 s; cold start ~12 s; headroom 30 s
  memorySize: 512,
});
```

## Checklist

- [ ] All async-invoked Lambda functions have a `deadLetterQueue` with ≥14-day retention
- [ ] No Lambda execution role has `AdministratorAccess` or wildcard actions; use CDK `grant*` methods
- [ ] All functions have `reservedConcurrentExecutions` set (even if high)
- [ ] All functions have `tracing: lambda.Tracing.ACTIVE`
- [ ] No literal secret values in `environment:` blocks; use Secrets Manager ARN
- [ ] All new functions set `architecture: lambda.Architecture.ARM_64`
- [ ] All functions have an explicit `timeout` reviewed against p99 downstream call latency
