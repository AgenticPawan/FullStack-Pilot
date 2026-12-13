---
name: aws-iam-governance
description: Reviews AWS IAM policies, roles, and trust relationships for wildcard actions, over-broad trust, missing SCPs, long-lived keys, and absent permission boundaries.
when_to_use: IAM, least privilege, wildcard action, trust policy, SCP, access keys, permission boundary, cross-account, Access Analyzer
applies_to: aws
---

<!-- Version index: IAM-001..IAM-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| IAM-001 | P0 | Wildcard `*` actions in inline or managed policy |
| IAM-002 | P0 | Role trust policy allows `*` principal without condition key |
| IAM-003 | P1 | No Service Control Policies defined at OU level |
| IAM-004 | P0 | IAM user with long-lived access keys instead of OIDC/role |
| IAM-005 | P1 | Permission boundary absent on developer or deploy roles |
| IAM-006 | P1 | Cross-account trust too broad (no ExternalId or condition) |
| IAM-007 | P2 | IAM Access Analyzer findings not remediated within 30 days |

## Check A — wildcard actions in policy (IAM-001)

### Detection
Grep CDK stacks for `actions: ['*']` or `actions: ['s3:*']`, `actions: ['dynamodb:*']`. In CloudFormation, search for `Action: '*'`. Wildcard actions violate least-privilege and may expose destructive operations.

### BAD — wildcard grants full service access
```ts
import * as iam from 'aws-cdk-lib/aws-iam';

const role = new iam.Role(this, 'AppRole', {
  assumedBy: new iam.ServicePrincipal('lambda.amazonaws.com'),
});
role.addToPolicy(new iam.PolicyStatement({
  actions: ['s3:*'],          // any S3 action — including DeleteBucket
  resources: ['*'],
}));
```

### GOOD — enumerate only required actions
```ts
role.addToPolicy(new iam.PolicyStatement({
  actions: ['s3:GetObject', 's3:PutObject'],
  resources: [`arn:aws:s3:::${bucket.bucketName}/*`],
}));
```

## Check B — overly broad trust principal (IAM-002)

### Detection
Grep CDK for `new iam.AnyPrincipal()` or CloudFormation for `Principal: '*'` without a `Condition` block. Any AWS account can assume such a role if credentials are obtained.

### BAD — any principal can assume the role
```ts
const role = new iam.Role(this, 'DataRole', {
  assumedBy: new iam.AnyPrincipal(),  // any AWS entity
});
```

### GOOD — scope trust to a specific account with condition
```ts
const role = new iam.Role(this, 'DataRole', {
  assumedBy: new iam.AccountPrincipal('123456789012').withConditions({
    StringEquals: { 'sts:ExternalId': 'my-external-id' },
  }),
});
```

## Check C — no SCPs at OU level (IAM-003)

### Detection
Check AWS Organizations CDK constructs or CloudFormation for `AWS::Organizations::Policy` with `Type: SERVICE_CONTROL_POLICY`. Absence means no org-wide guard-rails exist.

### BAD — no SCP protecting the OU
```ts
// No CfnPolicy of type SERVICE_CONTROL_POLICY in any stack
// Individual accounts can create unrestricted IAM permissions
```

### GOOD — SCP denies dangerous actions org-wide
```ts
import * as organizations from 'aws-cdk-lib/aws-organizations';

new organizations.CfnPolicy(this, 'DenyLeaveSCP', {
  type: 'SERVICE_CONTROL_POLICY',
  name: 'DenyLeaveOrganization',
  content: JSON.stringify({
    Version: '2012-10-17',
    Statement: [{
      Effect: 'Deny',
      Action: ['organizations:LeaveOrganization'],
      Resource: '*',
    }],
  }),
  targetIds: [ouId],
});
```

## Check D — IAM user with long-lived access keys (IAM-004)

### Detection
Grep CDK for `new iam.User(` or `new iam.CfnAccessKey(`. Long-lived static credentials cannot be rotated automatically and are a primary vector for account compromise.

### BAD — IAM user with programmatic access key
```ts
const ciUser = new iam.User(this, 'CiUser');
const key = new iam.CfnAccessKey(this, 'CiKey', {
  userName: ciUser.userName,  // static credentials in CI pipeline
});
```

### GOOD — OIDC identity provider for GitHub Actions; no static keys
```ts
const provider = new iam.OpenIdConnectProvider(this, 'GitHubOIDC', {
  url: 'https://token.actions.githubusercontent.com',
  clientIds: ['sts.amazonaws.com'],
});
const deployRole = new iam.Role(this, 'CiDeployRole', {
  assumedBy: new iam.WebIdentityPrincipal(provider.openIdConnectProviderArn, {
    StringLike: { 'token.actions.githubusercontent.com:sub': 'repo:myorg/myrepo:*' },
  }),
});
```

## Check E — no permission boundary on deploy role (IAM-005)

### Detection
Grep CDK for `new iam.Role(` in developer or CI/CD stacks. Check if `permissionsBoundary` is set. Without a boundary, a compromised deploy role can create a new role with higher privileges (privilege escalation).

### BAD — deploy role without boundary (privilege escalation path)
```ts
const deployRole = new iam.Role(this, 'DeployRole', {
  assumedBy: new iam.ServicePrincipal('codebuild.amazonaws.com'),
  managedPolicies: [iam.ManagedPolicy.fromAwsManagedPolicyName('AdministratorAccess')],
  // no permissionsBoundary — can create arbitrary roles
});
```

### GOOD — permission boundary caps the maximum permissions
```ts
const boundary = iam.ManagedPolicy.fromManagedPolicyArn(this, 'Boundary',
  `arn:aws:iam::${this.account}:policy/DevPermissionBoundary`);

const deployRole = new iam.Role(this, 'DeployRole', {
  assumedBy: new iam.ServicePrincipal('codebuild.amazonaws.com'),
  permissionsBoundary: boundary,
});
```

## Check F — cross-account trust without ExternalId (IAM-006)

### Detection
Grep CDK for `new iam.AccountPrincipal(` or `new iam.ArnPrincipal(` in role trust relationships that span accounts. Without `ExternalId`, a confused-deputy attack is possible (any role in that account can assume it).

### BAD — cross-account trust without ExternalId
```ts
const role = new iam.Role(this, 'PartnerRole', {
  assumedBy: new iam.AccountPrincipal('999999999999'),
  // no ExternalId — any IAM entity in that account can assume this role
});
```

### GOOD — ExternalId condition prevents confused-deputy
```ts
const role = new iam.Role(this, 'PartnerRole', {
  assumedBy: new iam.AccountPrincipal('999999999999').withConditions({
    StringEquals: { 'sts:ExternalId': 'partner-ext-id-abc123' },
  }),
});
```

## Check G — Access Analyzer findings not remediated (IAM-007)

### Detection
Check CloudFormation / CDK for `AWS::AccessAnalyzer::Analyzer` creation. Then verify the team has a process (EventBridge rule → SNS or ticketing) to alert on `ACTIVE` findings. Unreviewed findings indicate unknown external access paths.

### BAD — Access Analyzer not wired to alerting
```ts
// No CfnAnalyzer in stacks; Access Analyzer console findings go unnoticed
```

### GOOD — analyzer created and findings routed to SNS
```ts
import * as accessanalyzer from 'aws-cdk-lib/aws-accessanalyzer';
import * as events from 'aws-cdk-lib/aws-events';
import * as targets from 'aws-cdk-lib/aws-events-targets';

new accessanalyzer.CfnAnalyzer(this, 'OrgAnalyzer', {
  type: 'ORGANIZATION',
  analyzerName: 'org-external-access',
});

new events.Rule(this, 'AnalyzerFindingRule', {
  eventPattern: {
    source: ['aws.access-analyzer'],
    detailType: ['Access Analyzer Finding'],
    detail: { status: ['ACTIVE'] },
  },
  targets: [new targets.SnsTopic(findingsTopic)],
});
```

## Checklist

- [ ] No `actions: ['*']` or `actions: ['<service>:*']` in any policy statement
- [ ] No `AnyPrincipal()` trust without an `ExternalId` or `aws:PrincipalOrgID` condition
- [ ] At least one SCP applied to production OU denying dangerous account-level actions
- [ ] No IAM users with programmatic access keys; CI/CD uses OIDC roles
- [ ] All deploy/developer roles have a `permissionsBoundary`
- [ ] Cross-account roles require `ExternalId` condition
- [ ] `AWS::AccessAnalyzer::Analyzer` deployed; findings routed to alerts within 30 days
