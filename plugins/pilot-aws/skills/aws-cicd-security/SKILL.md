---
name: aws-cicd-security
description: Reviews CI/CD pipelines for OIDC vs long-lived IAM keys, ECR image scanning, SBOM generation, CodeBuild role scope, and production approval gates.
when_to_use: cicd security, oidc, github actions, ecr scan, sbom, codeartifact, codebuild iam, change set approval, production gate
applies_to: aws
---

<!-- Version index: ACI-001..ACI-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| ACI-001 | P0 | Long-lived IAM user access keys stored as CI secrets instead of OIDC |
| ACI-002 | P1 | ECR repository has `ScanOnPush` disabled |
| ACI-003 | P2 | No SBOM generated for container images in CI |
| ACI-004 | P1 | CodeBuild project service role is over-privileged |
| ACI-005 | P1 | CloudFormation change set executed without an approval gate |
| ACI-006 | P1 | No manual approval gate before production deployments |

---

## Check A — Long-lived IAM keys in CI secrets (ACI-001)

### Detection

Grep GitHub Actions workflows for `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` in `env:` or `with:` blocks. These indicate static key usage. Look for `aws-actions/configure-aws-credentials` with `aws-access-key-id` input.

### BAD — static iam keys in github secrets

```yaml
# .github/workflows/deploy.yml
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          aws-access-key-id: ${{ secrets.AWS_ACCESS_KEY_ID }}       # long-lived key
          aws-secret-access-key: ${{ secrets.AWS_SECRET_ACCESS_KEY }}
          aws-region: us-east-1
```

### GOOD — oidc federation — no long-lived keys

```yaml
# .github/workflows/deploy.yml
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      id-token: write   # required for OIDC
      contents: read
    steps:
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: arn:aws:iam::123456789012:role/GitHubActionsRole
          aws-region: us-east-1
          # no access keys — credentials are short-lived STS tokens via OIDC
```

---

## Check B — ECR `ScanOnPush` disabled (ACI-002)

### Detection

Look for `Repository` CDK constructs without `imageScanOnPush: true`. Check CloudFormation templates for `ImageScanningConfiguration` with `ScanOnPush: false`.

### BAD — scan on push not enabled

```ts
import { Repository } from 'aws-cdk-lib/aws-ecr';

new Repository(this, 'AppRepo', {
  repositoryName: 'my-app',
  // imageScanOnPush not set — defaults to false
});
```

### GOOD — vulnerability scan on every push

```ts
import { Repository, TagMutability } from 'aws-cdk-lib/aws-ecr';

new Repository(this, 'AppRepo', {
  repositoryName: 'my-app',
  imageScanOnPush: true,          // Inspector V2 scans each pushed image
  imageTagMutability: TagMutability.IMMUTABLE,  // prevents tag overwriting
});
```

---

## Check C — No SBOM generated in CI (ACI-003)

### Detection

Look for absence of Syft, Trivy `--format cyclonedx`, or `docker sbom` commands in CI workflow YAML. SBOM artifacts should be attached to the GitHub Release or stored in S3.

### BAD — image pushed with no sbom

```yaml
jobs:
  build-push:
    steps:
      - run: docker build -t $IMAGE_URI .
      - run: docker push $IMAGE_URI
      # no SBOM generated or archived
```

### GOOD — sbom generated and stored alongside image

```yaml
jobs:
  build-push:
    steps:
      - run: docker build -t $IMAGE_URI .
      - run: docker push $IMAGE_URI

      - name: Generate SBOM
        uses: anchore/sbom-action@v0
        with:
          image: ${{ env.IMAGE_URI }}
          artifact-name: sbom.cyclonedx.json
          format: cyclonedx-json

      - name: Upload SBOM to S3
        run: aws s3 cp sbom.cyclonedx.json s3://my-sbom-bucket/${{ github.sha }}/sbom.json
```

---

## Check D — CodeBuild service role over-privileged (ACI-004)

### Detection

Look for `PolicyStatement` with `actions: ['*']` or `resources: ['*']` on a CodeBuild project role. Check for managed policies like `AdministratorAccess` or `PowerUserAccess` attached to build roles.

### BAD — codebuild role with wildcard permissions

```ts
import { Project, BuildSpec } from 'aws-cdk-lib/aws-codebuild';
import { ManagedPolicy } from 'aws-cdk-lib/aws-iam';

const buildProject = new Project(this, 'AppBuild', {
  buildSpec: BuildSpec.fromSourceFilename('buildspec.yml'),
});

// Granting admin to a build project is a severe over-privilege
buildProject.role!.addManagedPolicy(
  ManagedPolicy.fromAwsManagedPolicyName('AdministratorAccess'),
);
```

### GOOD — least-privilege codebuild role

```ts
import { Project, BuildSpec } from 'aws-cdk-lib/aws-codebuild';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';

const buildProject = new Project(this, 'AppBuild', {
  buildSpec: BuildSpec.fromSourceFilename('buildspec.yml'),
});

buildProject.addToRolePolicy(new PolicyStatement({
  actions: ['ecr:GetAuthorizationToken', 'ecr:BatchCheckLayerAvailability',
            'ecr:GetDownloadUrlForLayer', 'ecr:PutImage',
            'ecr:InitiateLayerUpload', 'ecr:UploadLayerPart', 'ecr:CompleteLayerUpload'],
  resources: ['arn:aws:ecr:us-east-1:123456789012:repository/my-app'],
}));
```

---

## Check E — Change set executed without approval gate (ACI-005)

### Detection

Look for CodePipeline `CloudFormationCreateReplaceChangeSetAction` immediately followed by `CloudFormationExecuteChangeSetAction` with no `ManualApprovalAction` between them.

### BAD — change set auto-executed

```ts
import { CloudFormationCreateReplaceChangeSetAction, CloudFormationExecuteChangeSetAction } from 'aws-cdk-lib/aws-codepipeline-actions';

pipeline.addStage({
  stageName: 'Deploy',
  actions: [
    new CloudFormationCreateReplaceChangeSetAction({ /* ... */ }),
    new CloudFormationExecuteChangeSetAction({ /* ... */ }),  // executes immediately
  ],
});
```

### GOOD — manual approval between change set create and execute

```ts
import { ManualApprovalAction, CloudFormationCreateReplaceChangeSetAction,
         CloudFormationExecuteChangeSetAction } from 'aws-cdk-lib/aws-codepipeline-actions';

pipeline.addStage({ stageName: 'CreateChangeSet', actions: [new CloudFormationCreateReplaceChangeSetAction({ /* ... */ })] });
pipeline.addStage({ stageName: 'ApproveChangeSet', actions: [new ManualApprovalAction({ actionName: 'ReviewChangeSet' })] });
pipeline.addStage({ stageName: 'ExecuteChangeSet', actions: [new CloudFormationExecuteChangeSetAction({ /* ... */ })] });
```

---

## Check F — No manual approval gate before production (ACI-006)

### Detection

Examine CodePipeline stage sequences. Any path from Source → Build → ProdDeploy that lacks a `ManualApprovalAction` or an OIDC environment protection rule is a gap.

### BAD — direct auto-deploy to production

```yaml
jobs:
  deploy-prod:
    needs: deploy-staging
    runs-on: ubuntu-latest
    steps:
      - run: aws cloudformation deploy --stack-name prod-stack ...
      # no environment protection rule or manual approval
```

### GOOD — environment protection with required reviewers

```yaml
jobs:
  deploy-prod:
    needs: deploy-staging
    runs-on: ubuntu-latest
    environment:
      name: production       # GitHub environment with required reviewers configured
    steps:
      - run: aws cloudformation deploy --stack-name prod-stack ...
```

## Checklist

- [ ] All CI AWS authentication uses OIDC, not access keys
- [ ] ECR repositories have `imageScanOnPush: true`
- [ ] SBOM generated for every container image and stored in S3 or as a release artifact
- [ ] CodeBuild roles follow least privilege (no `*` actions or admin policies)
- [ ] CloudFormation change set has a manual review stage before execute
- [ ] Production deployments require an environment approval gate
