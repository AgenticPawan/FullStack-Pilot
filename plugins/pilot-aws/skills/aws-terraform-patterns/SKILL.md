---
name: aws-terraform-patterns
description: Reviews Terraform AWS configurations for unpinned provider versions, local or unencrypted remote state, missing prevent_destroy lifecycle rules, and hardcoded account IDs or region strings.
when_to_use: Terraform, Terraform AWS, provider version, remote state, S3 backend, prevent_destroy, hardcoded account, hardcoded region, Terraform patterns, tfstate
applies_to: aws
---

<!-- Version index: TAP-001..TAP-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| TAP-001 | P1 | Terraform provider version not pinned (floating `~>` without patch constraint) |
| TAP-002 | P0 | Terraform state stored locally or in unencrypted S3 bucket |
| TAP-003 | P1 | `prevent_destroy = true` absent on stateful resources in production |
| TAP-004 | P1 | Hardcoded AWS account ID or region in resource configuration |
| TAP-005 | P2 | No `required_version` constraint for Terraform itself |

## Check A — provider version not pinned (TAP-001)

### Detection
Grep `required_providers` blocks in `versions.tf` or `main.tf` for `hashicorp/aws` with version constraints that use `>=` without an upper bound, or `~>` with only a major version (e.g., `~> 5`). Without a patch-level pin or tight range, `terraform init -upgrade` can pull a breaking patch.

### BAD — version floating, any 5.x allowed
```hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5"  # any 5.x — breaking change possible on next upgrade
    }
  }
}
```

### GOOD — pinned to minor version range, explicit review before upgrade
```hcl
terraform {
  required_version = ">= 1.6.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.40"  # only 5.40.x — upgrade is a conscious PR change
    }
  }
}
```

## Check B — local or unencrypted remote state (TAP-002)

### Detection
Check `terraform { backend }` blocks. Absent `backend` block means local state. Grep `backend "s3"` for `encrypt = false` or absence of `encrypt`. Local state must never exist for shared environments; remote state without encryption exposes infrastructure secrets.

### BAD — no backend configured (local state)
```hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.40"
    }
  }
  # No backend block — state lives in terraform.tfstate on disk
}
```

### GOOD — remote state in encrypted S3 with DynamoDB locking
```hcl
terraform {
  backend "s3" {
    bucket         = "my-org-terraform-state"
    key            = "envs/prod/app/terraform.tfstate"
    region         = "us-east-1"
    encrypt        = true
    kms_key_id     = "arn:aws:kms:us-east-1:123456789012:key/mrk-example"
    dynamodb_table = "my-org-terraform-locks"
  }
}
```

## Check C — no prevent_destroy on stateful resource (TAP-003)

### Detection
Grep production Terraform modules for `aws_s3_bucket`, `aws_db_instance`, `aws_dynamodb_table`, `aws_kms_key`, and `aws_efs_file_system` resources without a `lifecycle { prevent_destroy = true }` block. Without it, `terraform destroy` or a plan that replaces the resource will delete production data.

### BAD — production database can be destroyed with no guard
```hcl
resource "aws_db_instance" "prod_db" {
  identifier           = "prod-app-db"
  engine               = "postgres"
  engine_version       = "15.3"
  instance_class       = "db.t3.medium"
  storage_encrypted    = true
  # No lifecycle — terraform destroy deletes production data
}
```

### GOOD — prevent_destroy blocks accidental deletion
```hcl
resource "aws_db_instance" "prod_db" {
  identifier           = "prod-app-db"
  engine               = "postgres"
  engine_version       = "15.3"
  instance_class       = "db.t3.medium"
  storage_encrypted    = true
  deletion_protection  = true

  lifecycle {
    prevent_destroy = true
  }
}
```

## Check D — hardcoded account ID or region (TAP-004)

### Detection
Grep Terraform files for 12-digit numeric literals (AWS account IDs), or literal region strings like `us-east-1` or `eu-west-1` in `resource`, `data`, and `locals` blocks (not in `backend` or `provider` blocks, which must be static). These should come from variables or the `data.aws_caller_identity` / `data.aws_region` data sources.

### BAD — account ID and region hardcoded in resource ARN
```hcl
resource "aws_iam_role_policy" "lambda_policy" {
  role = aws_iam_role.lambda_exec.id

  policy = jsonencode({
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = "arn:aws:secretsmanager:us-east-1:123456789012:secret:app/*"
    }]
  })
}
```

### GOOD — account ID and region resolved dynamically
```hcl
data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

resource "aws_iam_role_policy" "lambda_policy" {
  role = aws_iam_role.lambda_exec.id

  policy = jsonencode({
    Statement = [{
      Effect   = "Allow"
      Action   = ["secretsmanager:GetSecretValue"]
      Resource = "arn:aws:secretsmanager:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:secret:app/*"
    }]
  })
}
```

## Check E — missing Terraform version constraint (TAP-005)

### Detection
Grep `terraform { }` blocks for absence of `required_version`. Without a version constraint, different team members or CI runners may use incompatible Terraform versions that produce different plans or fail to parse HCL features used in the codebase.

### BAD — no Terraform version constraint
```hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.40"
    }
  }
  # No required_version — any Terraform version may be used
}
```

### GOOD — Terraform version pinned to compatible range
```hcl
terraform {
  required_version = ">= 1.6.0, < 2.0.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.40"
    }
  }
}
```

## Checklist

- [ ] `hashicorp/aws` provider pinned to `~> X.Y` (minor-locked) in every module
- [ ] `required_version` present and pinned to a compatible range in every root module
- [ ] `backend "s3"` configured with `encrypt = true` and `dynamodb_table` for state locking
- [ ] `lifecycle { prevent_destroy = true }` on all stateful production resources (RDS, S3, DynamoDB, KMS, EFS)
- [ ] No hardcoded 12-digit account IDs — use `data.aws_caller_identity.current.account_id`
- [ ] No hardcoded region strings in resource blocks — use `data.aws_region.current.name`
