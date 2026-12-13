---
name: aws-slo-monitoring
description: Reviews SLO instrumentation for CloudWatch Synthetics canaries, Application Signals SLI coverage, error-budget burn-rate alarms, on-call routing, and SLO-as-code documentation.
when_to_use: slo, sli, error budget, burn rate, cloudwatch synthetics, canary, application signals, composite alarm, on-call, pagerduty, slo documentation
applies_to: aws
---

<!-- Version index: SLM-001..SLM-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| SLM-001 | P2 | No CloudWatch Synthetics canary monitoring critical user journeys |
| SLM-002 | P2 | AWS Application Signals not enabled for latency/error-rate SLI |
| SLM-003 | P1 | No error-budget burn-rate alarm (gradual degradation goes undetected) |
| SLM-004 | P2 | PagerDuty / SNS on-call routing not wired to composite alarm |
| SLM-005 | P3 | SLO targets not documented as code alongside the service IaC |

---

## Check A — No CloudWatch Synthetics canary (SLM-001)

### Detection

Look for absence of `Canary` constructs in CDK stacks. Canaries are the external proof that critical user journeys are reachable and responsive; pure metric alarms cannot replace them.

### BAD — service without an external canary

```ts
import { RestApi } from 'aws-cdk-lib/aws-apigateway';

const api = new RestApi(this, 'OrdersApi', { /* ... */ });
// No Canary — if the ALB is healthy but the /checkout path is broken,
// no alarm fires until a customer reports it
```

### GOOD — synthetics canary on the checkout journey

```ts
import { Canary, Schedule, Test, Code, Runtime } from '@aws-cdk/aws-synthetics-alpha';
// or aws-cdk-lib/aws-synthetics when stable

new Canary(this, 'CheckoutCanary', {
  schedule: Schedule.rate(Duration.minutes(5)),
  test: Test.custom({
    code: Code.fromAsset('canaries/checkout.js'),
    handler: 'checkout.handler',
  }),
  runtime: Runtime.SYNTHETICS_NODEJS_PUPPETEER_6_2,
  environmentVariables: { API_URL: api.url },
});
```

---

## Check B — Application Signals not enabled (SLM-002)

### Detection

Check whether the ECS task definition or Lambda function has the CloudWatch Application Signals agent layer attached (`arn:aws:lambda:*:580247275435:layer:LambdaInsightsExtension*`). For ECS/EKS, look for the CloudWatch agent sidecar with `APPLICATION_SIGNALS_ENABLED=true`.

### BAD — service with no application signals

```ts
import { Function, Runtime, Code } from 'aws-cdk-lib/aws-lambda';

new Function(this, 'OrderProcessor', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
  // no Application Signals layer — no p50/p99/error-rate SLI data
});
```

### GOOD — lambda with application signals layer

```ts
import { Function, Runtime, Code, LayerVersion } from 'aws-cdk-lib/aws-lambda';

const appSignalsLayer = LayerVersion.fromLayerVersionArn(this, 'AppSignalsLayer',
  `arn:aws:lambda:${this.region}:580247275435:layer:LambdaInsightsExtension:38`
);

new Function(this, 'OrderProcessor', {
  runtime: Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: Code.fromAsset('src'),
  layers: [appSignalsLayer],
  environment: { AWS_LAMBDA_EXEC_WRAPPER: '/opt/otel-handler' },
});
```

---

## Check C — No error-budget burn-rate alarm (SLM-003)

### Detection

Look for CloudWatch alarms with `MathExpression` using error rate. A burn-rate alarm fires when the error rate is high enough to exhaust the monthly error budget faster than expected (e.g., 14× burn rate triggers in 1 hour).

### BAD — simple threshold alarm misses slow burn

```ts
import { Alarm } from 'aws-cdk-lib/aws-cloudwatch';

// Fires only when errors exceed a fixed count — misses gradual budget depletion
new Alarm(this, 'ErrorAlarm', {
  metric: fn.metricErrors(),
  threshold: 50,
  evaluationPeriods: 1,
});
```

### GOOD — burn-rate alarm based on error budget

```ts
import { MathExpression, Alarm, ComparisonOperator } from 'aws-cdk-lib/aws-cloudwatch';

// SLO: 99.9% availability → 0.1% error budget
// 14× burn rate alarm: exhausts monthly budget in ~52 minutes → page immediately
const burnRateExpr = new MathExpression({
  expression: 'errors / requests * 100',
  usingMetrics: {
    errors: fn.metricErrors({ period: Duration.minutes(60) }),
    requests: fn.metricInvocations({ period: Duration.minutes(60) }),
  },
});

new Alarm(this, 'BurnRateAlarm', {
  metric: burnRateExpr,
  threshold: 1.4,       // 14× burn rate = 14 × 0.1% = 1.4% error rate
  evaluationPeriods: 1,
  comparisonOperator: ComparisonOperator.GREATER_THAN_THRESHOLD,
});
```

---

## Check D — On-call routing not wired to composite alarm (SLM-004)

### Detection

Look for `CompositeAlarm` or critical `Alarm` constructs with no SNS `AlarmAction`. Alarms that fire without routing to an SNS topic connected to PagerDuty or on-call rotation are silent.

### BAD — alarm with no sns action

```ts
import { Alarm } from 'aws-cdk-lib/aws-cloudwatch';

const burnRateAlarm = new Alarm(this, 'BurnRateAlarm', { /* ... */ });
// No alarm action — alarm fires in CloudWatch but nobody is paged
```

### GOOD — composite alarm routed to on-call sns topic

```ts
import { CompositeAlarm, AlarmRule } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { Topic, Subscription, SubscriptionProtocol } from 'aws-cdk-lib/aws-sns';

const onCallTopic = new Topic(this, 'OnCallTopic');
new Subscription(this, 'PagerDutySub', {
  topic: onCallTopic,
  protocol: SubscriptionProtocol.HTTPS,
  endpoint: 'https://events.pagerduty.com/integration/<key>/enqueue',
});

const composite = new CompositeAlarm(this, 'SloCompositeAlarm', {
  alarmRule: AlarmRule.anyOf(burnRateAlarm, canaryFailureAlarm),
  actionsEnabled: true,
});
composite.addAlarmAction(new SnsAction(onCallTopic));
```

---

## Check E — SLO targets not documented as code (SLM-005)

### Detection

Look for absence of a `slo.json` or `slo.yaml` file or CDK construct comments declaring the SLO target, error budget, measurement window, and alerting thresholds. Without code-collocated SLO definitions, targets drift from implementation.

### BAD — slo target only in a wiki

```ts
// SLO is in Confluence — no machine-readable reference in the codebase.
// When the alarm threshold changes, there is no source of truth to validate against.
new Alarm(this, 'LatencyAlarm', {
  metric: api.metricLatency(),
  threshold: 500,  // is this the p99 SLO? nobody knows
  evaluationPeriods: 3,
});
```

### GOOD — slo as code in the iac directory

```ts
// slo.ts — colocated with the CDK stack
export const SLO = {
  service: 'orders-api',
  availability: { target: 99.9, window: '30d', errorBudgetMinutes: 43 },
  latency: { p99Ms: 500, window: '30d' },
  burnRateAlertThreshold: 14,
};

// alarm.ts
import { SLO } from './slo';
new Alarm(this, 'LatencyAlarm', {
  threshold: SLO.latency.p99Ms,
  evaluationPeriods: 3,
});
```

## Checklist

- [ ] At least one CloudWatch Synthetics canary covers the critical user journey
- [ ] Lambda / ECS services have Application Signals enabled for p50/p99 SLI data
- [ ] A burn-rate alarm (14× short window + 6× long window) exists per SLO
- [ ] Composite alarm routes to an SNS topic wired to PagerDuty or equivalent
- [ ] SLO target, error budget, and alert thresholds are declared as code in the IaC directory
