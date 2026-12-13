---
name: aws-cloudformation-patterns
description: Reviews AWS CloudFormation templates for missing DeletionPolicy, absent change set gates, stack drift, hardcoded secrets, and SSM parameter reference patterns.
when_to_use: CloudFormation, CFN, stack, DeletionPolicy, change set, stack drift, SSM parameter, Retain, hardcoded secret, CloudFormation template, SAM
applies_to: aws
---

<!-- Version index: CFN-001..CFN-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| CFN-001 | P0 | Stateful resource missing `DeletionPolicy: Retain` |
| CFN-002 | P1 | Stack deployed without a change set review gate |
| CFN-003 | P1 | Stack drift not detected before deployment |
| CFN-004 | P0 | Plaintext secret or password hardcoded in template |
| CFN-005 | P2 | SSM Parameter used as `String` type (not `AWS::SSM::Parameter::Value<String>`) |
| CFN-006 | P2 | No `Description` field on the CloudFormation stack |

## Check A — missing DeletionPolicy on stateful resource (CFN-001)

### Detection
Grep CloudFormation YAML/JSON for `Type: AWS::S3::Bucket`, `Type: AWS::RDS::DBInstance`, `Type: AWS::DynamoDB::Table`, `Type: AWS::KMS::Key` without an adjacent `DeletionPolicy: Retain`. Without this, stack deletion permanently destroys the resource.

### BAD — S3 bucket deleted when stack is removed
```yaml
Resources:
  DataBucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketEncryption:
        ServerSideEncryptionConfiguration:
          - ServerSideEncryptionByDefault:
              SSEAlgorithm: AES256
    # No DeletionPolicy — stack delete removes the bucket
```

### GOOD — bucket retained on stack deletion with UpdateReplacePolicy
```yaml
Resources:
  DataBucket:
    Type: AWS::S3::Bucket
    DeletionPolicy: Retain
    UpdateReplacePolicy: Retain
    Properties:
      BucketEncryption:
        ServerSideEncryptionConfiguration:
          - ServerSideEncryptionByDefault:
              SSEAlgorithm: AES256
      VersioningConfiguration:
        Status: Enabled
```

## Check B — no change set gate (CFN-002)

### Detection
Inspect CI/CD pipeline definitions for CloudFormation deployments that use `aws cloudformation deploy` or `aws cloudformation execute-change-set` without a preceding `aws cloudformation create-change-set` and human review/approval step.

### BAD — direct deploy without change set review
```yaml
# .github/workflows/deploy.yml
- name: Deploy stack
  run: |
    aws cloudformation deploy \
      --stack-name my-app \
      --template-file template.yaml \
      --capabilities CAPABILITY_IAM
```

### GOOD — change set created, diff reviewed, then executed
```yaml
- name: Create change set
  run: |
    aws cloudformation create-change-set \
      --stack-name my-app \
      --template-body file://template.yaml \
      --change-set-name deploy-$(date +%Y%m%d%H%M) \
      --capabilities CAPABILITY_IAM

- name: Describe change set
  run: |
    aws cloudformation describe-change-set \
      --stack-name my-app \
      --change-set-name deploy-$(date +%Y%m%d%H%M) | tee change-set.json

- name: Execute change set (manual approval in prod)
  run: |
    aws cloudformation execute-change-set \
      --stack-name my-app \
      --change-set-name deploy-$(date +%Y%m%d%H%M)
```

## Check C — stack drift not detected (CFN-003)

### Detection
Check whether the deployment pipeline runs `aws cloudformation detect-stack-drift` before applying changes. Drift means someone has manually mutated resources outside CloudFormation; deploying over drift can overwrite or lose those changes silently.

### BAD — no drift detection before deploy
```yaml
- name: Deploy stack
  run: aws cloudformation deploy --stack-name my-app --template-file template.yaml
  # Drifted resources will be silently overwritten
```

### GOOD — detect drift before each production deploy
```yaml
- name: Detect drift
  run: |
    DRIFT_ID=$(aws cloudformation detect-stack-drift --stack-name my-app \
      --query 'StackDriftDetectionId' --output text)
    # Poll until detection completes
    aws cloudformation wait stack-drift-detection-complete \
      --stack-drift-detection-id "$DRIFT_ID"
    STATUS=$(aws cloudformation describe-stack-drift-detection-status \
      --stack-drift-detection-id "$DRIFT_ID" \
      --query 'StackDriftStatus' --output text)
    if [ "$STATUS" = "DRIFTED" ]; then
      echo "::error::Stack has drifted — investigate before deploying"
      exit 1
    fi
```

## Check D — hardcoded secret in template (CFN-004)

### Detection
Grep CloudFormation YAML/JSON for `Password:`, `SecretAccessKey:`, `APIKey:`, or `Token:` properties with literal string values (not `!Ref`, `!Sub`, or `{{resolve:secretsmanager:...}}`). Secrets in template files are committed to source control.

### BAD — database password hardcoded in template
```yaml
Resources:
  AppDatabase:
    Type: AWS::RDS::DBInstance
    Properties:
      MasterUsername: admin
      MasterUserPassword: 'SuperSecret123!'  # hardcoded — in git history
      DBInstanceClass: db.t3.medium
      Engine: postgres
```

### GOOD — password resolved from Secrets Manager via dynamic reference
```yaml
Resources:
  DbSecret:
    Type: AWS::SecretsManager::Secret
    Properties:
      Name: !Sub '${AWS::StackName}/rds/master-password'
      GenerateSecretString:
        ExcludeCharacters: '"@/\'

  AppDatabase:
    Type: AWS::RDS::DBInstance
    Properties:
      MasterUsername: admin
      MasterUserPassword: !Sub '{{resolve:secretsmanager:${DbSecret}:SecretString:password}}'
      DBInstanceClass: db.t3.medium
      Engine: postgres
```

## Check E — SSM Parameter as plain String (CFN-005)

### Detection
Grep for `Type: String` in `Parameters:` blocks that have names containing `Ssm`, `Param`, or comments referencing SSM paths. Using `String` type means the SSM path is passed literally; `AWS::SSM::Parameter::Value<String>` resolves the value at deploy time, ensuring the latest value is used.

### BAD — SSM path passed as plain string; value not resolved
```yaml
Parameters:
  DatabaseEndpoint:
    Type: String    # receives '/myapp/db/endpoint' as a literal, not resolved
    Description: SSM path to the database endpoint
```

### GOOD — SSM parameter value resolved automatically at deploy time
```yaml
Parameters:
  DatabaseEndpoint:
    Type: AWS::SSM::Parameter::Value<String>
    Default: /myapp/db/endpoint
    Description: Resolved from SSM at deploy time
```

## Check F — no stack Description (CFN-006)

### Detection
Grep top-level CloudFormation templates for the absence of a `Description:` field. Without a description, stacks are indistinguishable in the AWS Console and CloudFormation stack listings, making it harder to audit which template manages which workload.

### BAD — template with no description
```yaml
AWSTemplateFormatVersion: '2010-09-09'
# No Description — console shows the stack name only

Resources:
  AppBucket:
    Type: AWS::S3::Bucket
```

### GOOD — description identifies the workload and owner
```yaml
AWSTemplateFormatVersion: '2010-09-09'
Description: >
  MyApp — application data layer: S3 bucket, RDS instance, and KMS key.
  Owner: platform-team. Last updated: 2026-01.

Resources:
  AppBucket:
    Type: AWS::S3::Bucket
    DeletionPolicy: Retain
    UpdateReplacePolicy: Retain
```

## Checklist

- [ ] `DeletionPolicy: Retain` on every S3 bucket, RDS instance, DynamoDB table, and KMS key
- [ ] `UpdateReplacePolicy: Retain` alongside `DeletionPolicy: Retain` on stateful resources
- [ ] CI/CD pipeline uses change sets (create → review → execute) for all production deployments
- [ ] Stack drift detection runs before each production deployment
- [ ] No literal secret values in `Properties` — use `{{resolve:secretsmanager:...}}` or `{{resolve:ssm-secure:...}}`
- [ ] SSM parameters use `AWS::SSM::Parameter::Value<String>` type (not plain `String`)
- [ ] Every template has a `Description:` identifying the workload and owner team
