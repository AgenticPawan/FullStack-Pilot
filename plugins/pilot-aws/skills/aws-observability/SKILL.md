---
name: aws-observability
description: Reviews AWS observability configuration for CloudTrail gaps, missing CloudWatch log retention, absent alarms on critical metrics, X-Ray tracing disabled, and unstructured logging patterns.
when_to_use: CloudWatch, CloudTrail, X-Ray, log retention, alarms, structured logging, observability, metrics, tracing, CloudWatch Logs, AWS observability
applies_to: aws
---

<!-- Version index: CWX-001..CWX-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| CWX-001 | P1 | CloudTrail not enabled or multi-region trail absent |
| CWX-002 | P2 | CloudWatch Log Group has no retention policy (logs kept forever or deleted immediately) |
| CWX-003 | P1 | No CloudWatch Alarm on critical metrics (Lambda errors, RDS CPU, ALB 5xx rate) |
| CWX-004 | P1 | X-Ray tracing not enabled on Lambda functions or API Gateway |
| CWX-005 | P2 | Application logs written as unstructured plain text (not JSON) |
| CWX-006 | P1 | CloudWatch Logs Insights query not set up for error investigation |

## Check A — CloudTrail absent (CWX-001)

### Detection
Grep CDK stacks for `new Trail(` or CloudFormation for `Type: AWS::CloudTrail::Trail`. Verify the trail has `isMultiRegionTrail: true`, `includeGlobalServiceEvents: true`, and `enableFileValidation: true`. Without a multi-region trail, API calls in secondary regions are unlogged.

### BAD — no CloudTrail configured
```ts
// No Trail resource in any CDK stack
// API calls to AWS are not logged — no audit trail
```

### GOOD — multi-region CloudTrail with log validation
```ts
import { Trail } from 'aws-cdk-lib/aws-cloudtrail';
import { Bucket } from 'aws-cdk-lib/aws-s3';

const trailBucket = new Bucket(this, 'TrailBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  encryption: BucketEncryption.S3_MANAGED,
  versioned: true,
  lifecycleRules: [{ expiration: Duration.days(365) }],
});

new Trail(this, 'OrgTrail', {
  bucket: trailBucket,
  isMultiRegionTrail: true,
  includeGlobalServiceEvents: true,
  enableFileValidation: true,
  sendToCloudWatchLogs: true,
});
```

## Check B — log group with no retention policy (CWX-002)

### Detection
Grep CDK stacks for `new LogGroup(` without `retention:` property or with `RetentionDays.INFINITE`. In CloudFormation, grep `AWS::Logs::LogGroup` without `RetentionInDays`. Logs kept indefinitely incur unbounded cost; logs with no retention set default to never-expire.

### BAD — log group retains logs forever
```ts
import { LogGroup } from 'aws-cdk-lib/aws-logs';

const appLogs = new LogGroup(this, 'AppLogGroup', {
  logGroupName: '/myapp/api',
  // No retention — infinite retention at CloudWatch log prices
});
```

### GOOD — retention aligned to compliance tier
```ts
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';

const appLogs = new LogGroup(this, 'AppLogGroup', {
  logGroupName: '/myapp/api',
  retention: RetentionDays.THREE_MONTHS, // 1 year for compliance workloads
  removalPolicy: RemovalPolicy.RETAIN,
});
```

## Check C — no alarms on critical metrics (CWX-003)

### Detection
Grep CDK stacks for `new Alarm(` or CloudFormation for `AWS::CloudWatch::Alarm`. Verify that at minimum the following are alarmed: Lambda `Errors` and `Throttles`; RDS `CPUUtilization` > 80%; ALB/API Gateway `5XXError`; SQS `ApproximateNumberOfMessagesNotVisible` for DLQs.

### BAD — no alarms configured
```ts
const lambda = new Function(this, 'ApiHandler', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
});
// No alarm on Lambda Errors — failures go unnoticed
```

### GOOD — P0 alarm on Lambda errors with SNS notification
```ts
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';

const errorAlarm = new Alarm(this, 'LambdaErrorAlarm', {
  metric: lambda.metricErrors({ period: Duration.minutes(1) }),
  threshold: 1,
  evaluationPeriods: 1,
  comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
  treatMissingData: TreatMissingData.NOT_BREACHING,
  alarmDescription: 'Lambda function is producing errors',
});

errorAlarm.addAlarmAction(new SnsAction(alertTopic));
```

## Check D — X-Ray tracing disabled (CWX-004)

### Detection
Grep CDK stacks for `new Function(` without `tracing: Tracing.ACTIVE` and `new RestApi(` or `new HttpApi(` without `deployOptions: { tracingEnabled: true }`. Without X-Ray, distributed tracing across Lambda-API Gateway-DynamoDB chains is impossible.

### BAD — Lambda and API Gateway without X-Ray
```ts
const handler = new Function(this, 'ApiHandler', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
  // tracing not set — defaults to Tracing.DISABLED
});

const api = new RestApi(this, 'MyApi', {
  restApiName: 'my-api',
  // deployOptions.tracingEnabled not set
});
```

### GOOD — active tracing on Lambda and API Gateway
```ts
import { Tracing } from 'aws-cdk-lib/aws-lambda';

const handler = new Function(this, 'ApiHandler', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
  tracing: Tracing.ACTIVE,
});

const api = new RestApi(this, 'MyApi', {
  restApiName: 'my-api',
  deployOptions: {
    tracingEnabled: true,
    dataTraceEnabled: false, // request/response data — enable only for debug
    loggingLevel: MethodLoggingLevel.ERROR,
  },
});
```

## Check E — unstructured plain-text logging (CWX-005)

### Detection
Grep Lambda function source code for `console.log(` calls with string concatenation rather than JSON objects. Unstructured logs cannot be queried with CloudWatch Logs Insights `filter` and `stats` operators, and cannot be indexed by third-party SIEM tools.

### BAD — plain-text log statements that can't be queried
```ts
// Lambda function
export const handler = async (event: APIGatewayProxyEvent) => {
  console.log('Processing request for user ' + event.pathParameters?.userId);
  // Cannot query or correlate across requests
};
```

### GOOD — structured JSON logs with consistent fields
```ts
export const handler = async (event: APIGatewayProxyEvent) => {
  const log = {
    level: 'INFO',
    requestId: event.requestContext.requestId,
    userId: event.pathParameters?.userId,
    action: 'process-request',
  };
  console.log(JSON.stringify(log));
};
```

## Check F — no Logs Insights query for error investigation (CWX-006)

### Detection
Grep CDK stacks for `new QueryDefinition(` from `aws-cdk-lib/aws-logs`. Without saved queries, incident responders must write CloudWatch Logs Insights queries from scratch under pressure, increasing MTTR.

### BAD — no saved Logs Insights queries
```ts
// No QueryDefinition resources — incident responders have no starting queries
```

### GOOD — saved queries for P0 scenarios prebuilt at deploy time
```ts
import { QueryDefinition, QueryString } from 'aws-cdk-lib/aws-logs';

new QueryDefinition(this, 'ErrorsByCorrelationId', {
  queryDefinitionName: 'MyApp/ErrorsByCorrelationId',
  logGroups: [appLogs],
  queryString: new QueryString({
    fields: ['@timestamp', 'level', 'requestId', 'message'],
    filter: 'level = "ERROR"',
    sort: '@timestamp desc',
    limit: 100,
  }),
});

new QueryDefinition(this, 'SlowRequests', {
  queryDefinitionName: 'MyApp/SlowRequestsOver1s',
  logGroups: [appLogs],
  queryString: new QueryString({
    fields: ['@timestamp', 'requestId', 'durationMs', 'userId'],
    filter: 'durationMs > 1000',
    sort: 'durationMs desc',
    limit: 50,
  }),
});
```

## Checklist

- [ ] Multi-region CloudTrail with `enableFileValidation: true` and log delivery to S3
- [ ] Every `LogGroup` has `retention` set (minimum 90 days; 1 year for compliance)
- [ ] CloudWatch Alarms on Lambda Errors/Throttles, RDS CPU, ALB/API 5XX, DLQ depth
- [ ] `tracing: Tracing.ACTIVE` on all Lambda functions; API Gateway `tracingEnabled: true`
- [ ] All Lambda/application log statements emit JSON objects (not string concatenation)
- [ ] Saved `QueryDefinition` resources for P0 error investigation scenarios
