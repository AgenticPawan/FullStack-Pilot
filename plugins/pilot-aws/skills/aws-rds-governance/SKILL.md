---
name: aws-rds-governance
description: Reviews AWS RDS and Aurora database instances for public accessibility, missing encryption, single-AZ deployment, SSL/TLS enforcement, automated backups, and enhanced monitoring.
when_to_use: RDS, Aurora, database, public accessibility, encryption at rest, Multi-AZ, SSL, TLS, backup retention, enhanced monitoring, RDS governance
applies_to: aws
---

<!-- Version index: RDS-001..RDS-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RDS-001 | P0 | RDS instance or cluster publicly accessible |
| RDS-002 | P0 | Storage encryption not enabled |
| RDS-003 | P1 | Single-AZ deployment for production database |
| RDS-004 | P1 | SSL/TLS not enforced via parameter group |
| RDS-005 | P2 | Automated backup retention period too short (< 7 days) |
| RDS-006 | P2 | Enhanced monitoring not enabled |

## Check A — publicly accessible RDS (RDS-001)

### Detection
Grep CDK stacks for `new DatabaseInstance(` or `new DatabaseCluster(` with `publiclyAccessible: true`. In CloudFormation, grep for `PubliclyAccessible: true`.

### BAD — database exposed to the public internet
```ts
import { DatabaseInstance, DatabaseInstanceEngine } from 'aws-cdk-lib/aws-rds';

const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  publiclyAccessible: true, // exposes port 5432 to internet
});
```

### GOOD — database placed in isolated subnets, not publicly accessible
```ts
import { DatabaseInstance, DatabaseInstanceEngine, SubnetGroup } from 'aws-cdk-lib/aws-rds';
import { SubnetType } from 'aws-cdk-lib/aws-ec2';

const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  publiclyAccessible: false,
});
```

## Check B — storage encryption absent (RDS-002)

### Detection
Grep for `new DatabaseInstance(` or `new DatabaseCluster(` without `storageEncrypted: true` or without a `storageEncryptionKey`. Note: CDK defaults `storageEncrypted: false` for DatabaseInstance.

### BAD — database storage unencrypted
```ts
const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  // storageEncrypted not set — defaults to false
});
```

### GOOD — SSE-KMS with dedicated CMK and rotation
```ts
import { Key } from 'aws-cdk-lib/aws-kms';

const dbKey = new Key(this, 'DbKey', { enableKeyRotation: true });

const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  storageEncryptionKey: dbKey,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  publiclyAccessible: false,
});
```

## Check C — single-AZ in production (RDS-003)

### Detection
Grep for `new DatabaseInstance(` without `multiAz: true` in environments tagged as `prod` or `production`. For Aurora, check that `new DatabaseCluster(` has at least two writer/reader instances across different AZs.

### BAD — single-AZ database in production
```ts
const prodDb = new DatabaseInstance(this, 'ProdDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  // multiAz not set — single point of failure
});
```

### GOOD — Multi-AZ for production RDS, Aurora cluster for Aurora
```ts
// RDS Multi-AZ
const prodDb = new DatabaseInstance(this, 'ProdDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  multiAz: true,
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM),
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
});

// Aurora — multi-AZ via cluster instances
const auroraCluster = new DatabaseCluster(this, 'AuroraCluster', {
  engine: DatabaseClusterEngine.auroraPostgres({ version: AuroraPostgresEngineVersion.VER_15_2 }),
  vpc,
  writer: ClusterInstance.provisioned('Writer', { instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM) }),
  readers: [ClusterInstance.provisioned('Reader', { instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM) })],
});
```

## Check D — SSL/TLS not enforced (RDS-004)

### Detection
Grep for `new ParameterGroup(` or inline parameter group definitions. For PostgreSQL, look for `rds.force_ssl=1`; for MySQL, `require_secure_transport=ON`. Missing the parameter group or absent SSL params violates this check.

### BAD — no SSL enforcement in parameter group
```ts
const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  // No parameterGroup — SSL not enforced at the DB level
});
```

### GOOD — SSL enforced via RDS parameter group
```ts
import { ParameterGroup } from 'aws-cdk-lib/aws-rds';

const pgSslParams = new ParameterGroup(this, 'PgSslParams', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  parameters: {
    'rds.force_ssl': '1',
    'ssl': '1',
  },
});

const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  parameterGroup: pgSslParams,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
});
```

## Check E — backup retention too short (RDS-005)

### Detection
Grep for `backupRetention:` values less than `Duration.days(7)`, or for absence of `backupRetention`. CDK defaults to 1 day, which is insufficient for most production workloads and fails many compliance frameworks.

### BAD — backup retention at CDK default (1 day)
```ts
const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  // backupRetention defaults to 1 day — inadequate for PITR
});
```

### GOOD — 7-day retention minimum; 35-day for regulated workloads
```ts
const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  backupRetention: Duration.days(7),  // 35 for PCI/HIPAA
  preferredBackupWindow: '03:00-04:00',
  preferredMaintenanceWindow: 'Mon:04:00-Mon:05:00',
  deletionProtection: true,
});
```

## Check F — enhanced monitoring absent (RDS-006)

### Detection
Grep for `new DatabaseInstance(` without `monitoringInterval` or with `monitoringInterval: Duration.seconds(0)`. Enhanced monitoring provides OS-level metrics at 1–60 second granularity, essential for diagnosing memory and I/O issues.

### BAD — enhanced monitoring disabled
```ts
const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  // monitoringInterval not set — only basic CloudWatch metrics available
});
```

### GOOD — enhanced monitoring at 60-second intervals
```ts
import { Role, ServicePrincipal, ManagedPolicy } from 'aws-cdk-lib/aws-iam';

const monitoringRole = new Role(this, 'RdsMonitoringRole', {
  assumedBy: new ServicePrincipal('monitoring.rds.amazonaws.com'),
  managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName('service-role/AmazonRDSEnhancedMonitoringRole')],
});

const db = new DatabaseInstance(this, 'AppDb', {
  engine: DatabaseInstanceEngine.postgres({ version: PostgresEngineVersion.VER_15 }),
  vpc,
  storageEncrypted: true,
  monitoringInterval: Duration.seconds(60),
  monitoringRole,
  enablePerformanceInsights: true,
  performanceInsightRetention: RetentionPeriod.DEFAULT, // 7 days free
});
```

## Checklist

- [ ] `publiclyAccessible: false` on all RDS instances and clusters
- [ ] `storageEncrypted: true` with a CMK and key rotation on all instances
- [ ] `multiAz: true` on all production RDS instances; Aurora clusters have readers
- [ ] ParameterGroup enforces `rds.force_ssl=1` (PostgreSQL) or `require_secure_transport=ON` (MySQL)
- [ ] `backupRetention: Duration.days(7)` minimum; 35 days for regulated workloads
- [ ] `monitoringInterval: Duration.seconds(60)` and `enablePerformanceInsights: true`
- [ ] `deletionProtection: true` on production databases
