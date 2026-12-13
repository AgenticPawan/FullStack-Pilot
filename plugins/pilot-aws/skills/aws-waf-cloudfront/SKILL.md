---
name: aws-waf-cloudfront
description: Reviews CloudFront distributions and WAF WebACLs for rate-limiting, Origin Access Control, security response headers, WAF logging, and geo-restriction compliance.
when_to_use: waf, cloudfront, webacl, rate limiting, origin access control, oac, security headers, hsts, csp, waf logging, geo restriction
applies_to: aws
---

<!-- Version index: AWF-001..AWF-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| AWF-001 | P1 | CloudFront distribution has no WAF WebACL associated |
| AWF-002 | P1 | WAF WebACL has no rate-limiting rule |
| AWF-003 | P1 | CloudFront OAC not used — S3 origin bucket is public |
| AWF-004 | P1 | Security response headers (HSTS, CSP, X-Frame-Options) not set |
| AWF-005 | P2 | WAF logging not enabled |
| AWF-006 | P2 | WAF geo-restriction not configured where compliance requires it |

---

## Check A — CloudFront distribution missing WAF WebACL (AWF-001)

### Detection

Look for `Distribution` CDK constructs without a `webAclId` property. Any internet-facing distribution must have an associated WAF WebACL in `us-east-1`.

### BAD — distribution with no waf

```ts
import { Distribution, ViewerProtocolPolicy } from 'aws-cdk-lib/aws-cloudfront';
import { S3Origin } from 'aws-cdk-lib/aws-cloudfront-origins';

new Distribution(this, 'WebDistribution', {
  defaultBehavior: {
    origin: new S3Origin(siteBucket),
    viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
  },
  // webAclId not set — open to scraping, DDoS, SQL injection
});
```

### GOOD — distribution with waf webacl

```ts
import { CfnWebACL } from 'aws-cdk-lib/aws-wafv2';
import { Distribution } from 'aws-cdk-lib/aws-cloudfront';

// WAF WebACLs for CloudFront must be in us-east-1
const webAcl = new CfnWebACL(this, 'SiteWebAcl', {
  scope: 'CLOUDFRONT',
  defaultAction: { allow: {} },
  visibilityConfig: { sampledRequestsEnabled: true, cloudWatchMetricsEnabled: true, metricName: 'SiteWebAcl' },
  rules: [/* rate-limit and AWS managed rules */],
});

new Distribution(this, 'WebDistribution', {
  defaultBehavior: { origin: new S3Origin(siteBucket) },
  webAclId: webAcl.attrArn,
});
```

---

## Check B — WAF WebACL missing rate-limiting rule (AWF-002)

### Detection

Inspect `CfnWebACL` `rules` arrays for a rule with `statement.rateBasedStatement`. Absence means the WAF provides no protection against brute-force or DDoS floods.

### BAD — webacl with no rate limit rule

```ts
new CfnWebACL(this, 'SiteWebAcl', {
  scope: 'CLOUDFRONT',
  defaultAction: { allow: {} },
  visibilityConfig: { sampledRequestsEnabled: true, cloudWatchMetricsEnabled: true, metricName: 'SiteWebAcl' },
  rules: [],  // no rate-based rule — unlimited requests per IP
});
```

### GOOD — webacl with rate-based rule

```ts
new CfnWebACL(this, 'SiteWebAcl', {
  scope: 'CLOUDFRONT',
  defaultAction: { allow: {} },
  visibilityConfig: { sampledRequestsEnabled: true, cloudWatchMetricsEnabled: true, metricName: 'SiteWebAcl' },
  rules: [
    {
      name: 'RateLimitPerIp',
      priority: 1,
      action: { block: {} },
      statement: {
        rateBasedStatement: {
          limit: 2000,          // requests per 5-minute window per IP
          aggregateKeyType: 'IP',
        },
      },
      visibilityConfig: { sampledRequestsEnabled: true, cloudWatchMetricsEnabled: true, metricName: 'RateLimit' },
    },
  ],
});
```

---

## Check C — CloudFront OAC not used — S3 bucket directly public (AWF-003)

### Detection

Look for `S3Origin` without an `originAccessControlId`, or for S3 bucket policies that allow `s3:GetObject` for `Principal: *`. Origin Access Control restricts bucket reads to CloudFront only.

### BAD — public s3 bucket bypasses cloudfront

```ts
import { BlockPublicAccess, Bucket } from 'aws-cdk-lib/aws-s3';

const siteBucket = new Bucket(this, 'SiteBucket', {
  publicReadAccess: true,  // anyone can bypass CloudFront and hit S3 directly
});
```

### GOOD — private bucket with origin access control

```ts
import { Bucket, BlockPublicAccess } from 'aws-cdk-lib/aws-s3';
import { Distribution } from 'aws-cdk-lib/aws-cloudfront';
import { S3BucketOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';

const siteBucket = new Bucket(this, 'SiteBucket', {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,  // bucket is private
});

new Distribution(this, 'WebDistribution', {
  defaultBehavior: {
    origin: S3BucketOrigin.withOriginAccessControl(siteBucket),  // OAC — CloudFront only
  },
});
```

---

## Check D — Security response headers not configured (AWF-004)

### Detection

Look for `Distribution` constructs whose behaviors have no `responseHeadersPolicy`. Check for absence of HSTS, CSP, `X-Frame-Options`, and `X-Content-Type-Options` headers.

### BAD — no security headers policy

```ts
new Distribution(this, 'WebDistribution', {
  defaultBehavior: {
    origin: S3BucketOrigin.withOriginAccessControl(siteBucket),
    // no responseHeadersPolicy — browsers receive no security directives
  },
});
```

### GOOD — managed security headers policy

```ts
import { ResponseHeadersPolicy, HeadersFrameOption, HeadersReferrerPolicy } from 'aws-cdk-lib/aws-cloudfront';

const securityHeaders = new ResponseHeadersPolicy(this, 'SecurityHeaders', {
  securityHeadersBehavior: {
    strictTransportSecurity: { accessControlMaxAge: Duration.days(365), includeSubdomains: true, override: true },
    contentTypeOptions: { override: true },
    frameOptions: { frameOption: HeadersFrameOption.DENY, override: true },
    referrerPolicy: { referrerPolicy: HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true },
    xssProtection: { protection: true, modeBlock: true, override: true },
  },
});

new Distribution(this, 'WebDistribution', {
  defaultBehavior: {
    origin: S3BucketOrigin.withOriginAccessControl(siteBucket),
    responseHeadersPolicy: securityHeaders,
  },
});
```

---

## Check E — WAF logging not enabled (AWF-005)

### Detection

Look for `CfnWebACL` constructs that have no corresponding `CfnLoggingConfiguration`. Without logging, blocked/sampled requests are invisible and security forensics is impossible.

### BAD — waf with no logging

```ts
const webAcl = new CfnWebACL(this, 'SiteWebAcl', {
  scope: 'CLOUDFRONT',
  defaultAction: { allow: {} },
  visibilityConfig: { sampledRequestsEnabled: true, cloudWatchMetricsEnabled: true, metricName: 'SiteWebAcl' },
  rules: [],
  // no logging configuration — blocked requests leave no trail
});
```

### GOOD — waf logging to kinesis firehose

```ts
import { CfnLoggingConfiguration } from 'aws-cdk-lib/aws-wafv2';

const logBucket = new Bucket(this, 'WafLogBucket', { enforceSSL: true });
const firehose = /* Kinesis Firehose delivery stream to logBucket */;

new CfnLoggingConfiguration(this, 'WafLogging', {
  resourceArn: webAcl.attrArn,
  logDestinationConfigs: [firehose.attrArn],
});
```

---

## Check F — WAF geo-restriction not configured for compliance (AWF-006)

### Detection

When the application handles regulated data (healthcare, finance, government) or is subject to export controls, check that a `GeoMatchStatement` or CloudFront `geoRestriction` is configured. Flag if neither exists.

### BAD — no geo restriction on regulated service

```ts
new Distribution(this, 'WebDistribution', {
  defaultBehavior: { origin: S3BucketOrigin.withOriginAccessControl(siteBucket) },
  // no geoRestriction — OFAC-sanctioned countries can access the service
});
```

### GOOD — cloudfront geo restriction for allowed countries

```ts
import { GeoRestriction } from 'aws-cdk-lib/aws-cloudfront';

new Distribution(this, 'WebDistribution', {
  defaultBehavior: { origin: S3BucketOrigin.withOriginAccessControl(siteBucket) },
  geoRestriction: GeoRestriction.allowlist('US', 'CA', 'GB', 'AU', 'DE'),
});
```

## Checklist

- [ ] Every internet-facing CloudFront distribution has a WAF WebACL
- [ ] WAF WebACL has a rate-based rule (limit ≤ 2 000 req / 5 min per IP)
- [ ] S3 origins use Origin Access Control — `publicReadAccess: false`
- [ ] A `ResponseHeadersPolicy` with HSTS, CSP, X-Frame-Options is attached to all behaviors
- [ ] WAF logging configured to Kinesis Firehose → S3
- [ ] Geo-restriction configured for regulated or export-controlled workloads
