---
name: aws-api-gateway-governance
description: Reviews API Gateway REST and HTTP API configurations for WAF association, throttling, logging, authorizer presence, VPC endpoint configuration, and mTLS enforcement.
when_to_use: api gateway, rest api, http api, apigw throttling, usage plan, cloudwatch logging, cognito authorizer, lambda authorizer, private api, mtls, vpc endpoint
applies_to: aws
---

<!-- Version index: AGW-001..AGW-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| AGW-001 | P1 | API Gateway stage has no WAF WebACL associated |
| AGW-002 | P1 | No default throttling or usage plan configured |
| AGW-003 | P2 | CloudWatch execution logging disabled on API Gateway stage |
| AGW-004 | P0 | REST API endpoint publicly accessible with no authorizer |
| AGW-005 | P2 | Private REST API not configured with a VPC endpoint |
| AGW-006 | P2 | Mutual TLS (mTLS) not enforced on internal service-to-service API |

---

## Check A — API Gateway stage missing WAF WebACL (AGW-001)

### Detection

Look for `RestApi` or `HttpApi` constructs whose `deployOptions` / stage does not reference a WAF WebACL ARN. Use `CfnWebACLAssociation` to wire the WebACL to the stage ARN.

### BAD — rest api with no waf

```ts
import { RestApi, EndpointType } from 'aws-cdk-lib/aws-apigateway';

const api = new RestApi(this, 'OrdersApi', {
  endpointTypes: [EndpointType.REGIONAL],
  // no webAclArn — open to SQL injection, bot traffic, DDoS
});
```

### GOOD — rest api with waf webacl association

```ts
import { RestApi, EndpointType } from 'aws-cdk-lib/aws-apigateway';
import { CfnWebACLAssociation } from 'aws-cdk-lib/aws-wafv2';

const api = new RestApi(this, 'OrdersApi', {
  endpointTypes: [EndpointType.REGIONAL],
  deployOptions: { stageName: 'prod' },
});

new CfnWebACLAssociation(this, 'ApiWafAssociation', {
  resourceArn: `arn:aws:apigateway:${this.region}::/restapis/${api.restApiId}/stages/${api.deploymentStage.stageName}`,
  webAclArn: webAcl.attrArn,
});
```

---

## Check B — No throttling or usage plan (AGW-002)

### Detection

Look for `RestApi` constructs without a `defaultMethodOptions.throttlingBurstLimit` / `throttlingRateLimit`, or without a `UsagePlan` attached. Unlimited throughput exposes the backend to request flooding.

### BAD — api with no throttling

```ts
const api = new RestApi(this, 'OrdersApi', {
  deployOptions: {
    stageName: 'prod',
    // no throttlingBurstLimit or throttlingRateLimit
  },
});
// No UsagePlan — consumers can flood the API without restriction
```

### GOOD — usage plan with throttling limits

```ts
import { RestApi, UsagePlan, Period } from 'aws-cdk-lib/aws-apigateway';

const api = new RestApi(this, 'OrdersApi', {
  deployOptions: {
    stageName: 'prod',
    throttlingBurstLimit: 500,
    throttlingRateLimit: 100,
  },
});

const usagePlan = api.addUsagePlan('DefaultPlan', {
  throttle: { burstLimit: 200, rateLimit: 50 },
  quota: { limit: 100_000, period: Period.DAY },
});
usagePlan.addApiStage({ stage: api.deploymentStage });
```

---

## Check C — CloudWatch execution logging disabled (AGW-003)

### Detection

Look for `RestApi` without `deployOptions.loggingLevel` set to `MethodLoggingLevel.INFO` or `ERROR`. Also check that `accessLogDestination` is configured — execution logs and access logs are separate.

### BAD — api with no cloudwatch logging

```ts
const api = new RestApi(this, 'OrdersApi', {
  deployOptions: {
    stageName: 'prod',
    // loggingLevel and accessLogDestination not set — requests are invisible
  },
});
```

### GOOD — execution and access logging enabled

```ts
import { RestApi, MethodLoggingLevel } from 'aws-cdk-lib/aws-apigateway';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';

const accessLog = new LogGroup(this, 'ApiAccessLog', { retention: RetentionDays.THREE_MONTHS });

const api = new RestApi(this, 'OrdersApi', {
  deployOptions: {
    stageName: 'prod',
    loggingLevel: MethodLoggingLevel.INFO,
    dataTraceEnabled: false,                           // avoid logging request bodies in prod
    accessLogDestination: new LogGroupLogDestination(accessLog),
  },
});
```

---

## Check D — Public REST API with no authorizer (AGW-004)

### Detection

Look for `RestApi` constructs with `endpointTypes: [EndpointType.REGIONAL]` or `EDGE` where `defaultMethodOptions.authorizer` is not set and individual method `authorizer` overrides are absent. This is a P0 finding — an open API endpoint exposes the backend without authentication.

### BAD — public api with no auth

```ts
const ordersResource = api.root.addResource('orders');
ordersResource.addMethod('GET', new LambdaIntegration(handler));
// No authorizer — the endpoint is publicly accessible to anyone with the URL
```

### GOOD — cognito user pool authorizer on all routes

```ts
import { CognitoUserPoolsAuthorizer, AuthorizationType } from 'aws-cdk-lib/aws-apigateway';
import { UserPool } from 'aws-cdk-lib/aws-cognito';

const authorizer = new CognitoUserPoolsAuthorizer(this, 'ApiAuthorizer', {
  cognitoUserPools: [userPool],
});

const ordersResource = api.root.addResource('orders');
ordersResource.addMethod('GET', new LambdaIntegration(handler), {
  authorizationType: AuthorizationType.COGNITO,
  authorizer,
});
```

---

## Check E — Private REST API without VPC endpoint (AGW-005)

### Detection

Look for `RestApi` with `endpointTypes: [EndpointType.PRIVATE]` that does not have a VPC endpoint associated via `policy` or via an `InterfaceVpcEndpoint` with `InterfaceVpcEndpointAwsService.APIGATEWAY`.

### BAD — private api with no vpc endpoint

```ts
import { EndpointType, RestApi } from 'aws-cdk-lib/aws-apigateway';

const api = new RestApi(this, 'InternalApi', {
  endpointTypes: [EndpointType.PRIVATE],
  // no vpc endpoint — private API still requires internet-facing DNS resolution
});
```

### GOOD — private api accessible only via vpc endpoint

```ts
import { InterfaceVpcEndpoint, InterfaceVpcEndpointAwsService } from 'aws-cdk-lib/aws-ec2';
import { EndpointType, RestApi } from 'aws-cdk-lib/aws-apigateway';

const vpcEndpoint = new InterfaceVpcEndpoint(this, 'ApiGwVpcEndpoint', {
  vpc,
  service: InterfaceVpcEndpointAwsService.APIGATEWAY,
  privateDnsEnabled: true,
});

const api = new RestApi(this, 'InternalApi', {
  endpointTypes: [EndpointType.PRIVATE],
  policy: new PolicyDocument({
    statements: [new PolicyStatement({
      principals: [new AnyPrincipal()],
      actions: ['execute-api:Invoke'],
      resources: ['execute-api:/*'],
      conditions: { StringEquals: { 'aws:sourceVpce': vpcEndpoint.vpcEndpointId } },
    })],
  }),
});
```

---

## Check F — mTLS not enforced on service-to-service API (AGW-006)

### Detection

Look for internal service APIs (non-user-facing routes, or APIs used by other microservices) where `HttpApi` or `RestApi` does not have `mutualTlsAuthentication` configured. mTLS ensures only trusted services with a valid client certificate can call the API.

### BAD — internal api without mtls

```ts
import { HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';

// API consumed only by internal services — no mTLS
new HttpApi(this, 'PaymentsInternalApi', {
  apiName: 'payments-internal',
});
```

### GOOD — http api with mtls

```ts
import { HttpApi } from 'aws-cdk-lib/aws-apigatewayv2';
import { CfnDomainName } from 'aws-cdk-lib/aws-apigateway';

// Upload CA cert bundle to S3, reference its S3 URI
new HttpApi(this, 'PaymentsInternalApi', {
  apiName: 'payments-internal',
  defaultDomainMapping: { domainName: internalDomain },
});

const cfnDomain = internalDomain.node.defaultChild as CfnDomainName;
cfnDomain.addPropertyOverride('MutualTlsAuthentication', {
  TruststoreUri: 's3://my-truststore-bucket/truststore.pem',
  TruststoreVersion: 'latest',
});
```

## Checklist

- [ ] Every public API Gateway stage has a WAF WebACL attached
- [ ] `throttlingBurstLimit`, `throttlingRateLimit`, and a `UsagePlan` are configured
- [ ] `loggingLevel: INFO` and `accessLogDestination` are set on all stages
- [ ] Every public REST API method has a Cognito, Lambda, or IAM authorizer (no AGW-004 open endpoints)
- [ ] Private REST APIs have a VPC endpoint with a resource policy limiting access to that endpoint
- [ ] Service-to-service APIs enforce mTLS with a CA truststore in S3
