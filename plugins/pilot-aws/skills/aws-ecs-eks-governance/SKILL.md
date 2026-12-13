---
name: aws-ecs-eks-governance
description: Reviews ECS task definitions and EKS cluster configurations for privileged containers, overly broad task/node roles, absent IRSA, missing Pod Security Standards, and cluster-admin RBAC bindings.
when_to_use: ECS, EKS, Fargate, privileged container, IRSA, Pod Security Standard, RBAC, cluster-admin, task role, node role
applies_to: aws
---

<!-- Version index: EKS-001..EKS-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| EKS-001 | P0 | ECS task definition runs a container with `privileged: true` |
| EKS-002 | P0 | EKS workload uses cluster-admin ClusterRoleBinding |
| EKS-003 | P1 | EKS pod does not use IRSA (IAM Roles for Service Accounts) |
| EKS-004 | P1 | ECS task role has wildcard `*` actions |
| EKS-005 | P1 | EKS Kubernetes API endpoint publicly accessible with no IP allow-list |
| EKS-006 | P1 | Pod Security Standards `Restricted` profile not enforced on production namespaces |
| EKS-007 | P2 | ECS Exec enabled in production without audit logging |

## Check A — privileged ECS container (EKS-001)

### Detection
Grep CDK for `privileged: true` inside `linuxParameters` or `containerDefinitions` in ECS task definitions. Privileged containers escape container isolation and can access the host kernel, devices, and all host namespaces — equivalent to root on the EC2 host.

### BAD — privileged flag set on application container
```ts
import * as ecs from 'aws-cdk-lib/aws-ecs';

const taskDef = new ecs.FargateTaskDefinition(this, 'AppTask');
taskDef.addContainer('AppContainer', {
  image: ecs.ContainerImage.fromEcrRepository(repo),
  privileged: true,  // container can access host kernel
  memoryLimitMiB: 512,
  cpu: 256,
});
```

### GOOD — no privileged flag; run read-only root filesystem
```ts
taskDef.addContainer('AppContainer', {
  image: ecs.ContainerImage.fromEcrRepository(repo),
  memoryLimitMiB: 512,
  cpu: 256,
  readonlyRootFilesystem: true,
  user: '1000',  // non-root user
});
```

## Check B — cluster-admin RBAC binding (EKS-002)

### Detection
Grep CDK / Kubernetes manifests for `ClusterRoleBinding` where `roleRef.name` is `cluster-admin`. Developer service accounts should never be bound to `cluster-admin`; use a namespace-scoped Role with the minimum necessary verbs.

### BAD — service account bound to cluster-admin
```ts
import * as eks from 'aws-cdk-lib/aws-eks';

cluster.addManifest('AdminBinding', {
  apiVersion: 'rbac.authorization.k8s.io/v1',
  kind: 'ClusterRoleBinding',
  metadata: { name: 'app-cluster-admin' },
  roleRef: {
    apiGroup: 'rbac.authorization.k8s.io',
    kind: 'ClusterRole',
    name: 'cluster-admin',  // full cluster control
  },
  subjects: [{ kind: 'ServiceAccount', name: 'app-sa', namespace: 'default' }],
});
```

### GOOD — namespace-scoped Role with minimum verbs
```ts
cluster.addManifest('AppRole', {
  apiVersion: 'rbac.authorization.k8s.io/v1',
  kind: 'Role',
  metadata: { name: 'app-role', namespace: 'production' },
  rules: [{
    apiGroups: [''],
    resources: ['pods', 'configmaps'],
    verbs: ['get', 'list', 'watch'],
  }],
});
cluster.addManifest('AppRoleBinding', {
  apiVersion: 'rbac.authorization.k8s.io/v1',
  kind: 'RoleBinding',
  metadata: { name: 'app-role-binding', namespace: 'production' },
  roleRef: { apiGroup: 'rbac.authorization.k8s.io', kind: 'Role', name: 'app-role' },
  subjects: [{ kind: 'ServiceAccount', name: 'app-sa', namespace: 'production' }],
});
```

## Check C — no IRSA for EKS workloads (EKS-003)

### Detection
Grep CDK for EKS `ServiceAccount` without `annotations['eks.amazonaws.com/role-arn']`. Without IRSA, pods either share the node instance profile (over-privileged) or use long-lived credentials mounted as secrets. IRSA binds an IAM role to a Kubernetes service account with OIDC attestation.

### BAD — pod uses node instance profile (shared permissions)
```ts
// No IRSA configured — pod accesses AWS APIs via EC2 node's instance profile
// All pods on the node share the node's IAM permissions
const pod = {
  spec: {
    serviceAccountName: 'default',  // no IRSA annotation
    containers: [{ name: 'app', image: 'myapp:latest' }],
  },
};
```

### GOOD — IRSA: Kubernetes SA bound to dedicated IAM role
```ts
const appRole = new iam.Role(this, 'AppPodRole', {
  assumedBy: new iam.WebIdentityPrincipal(
    cluster.openIdConnectProvider.openIdConnectProviderArn,
    {
      StringEquals: {
        [`${cluster.clusterOpenIdConnectIssuer}:sub`]: 'system:serviceaccount:production:app-sa',
        [`${cluster.clusterOpenIdConnectIssuer}:aud`]: 'sts.amazonaws.com',
      },
    },
  ),
});
appBucket.grantRead(appRole);

const appSa = cluster.addServiceAccount('AppSa', {
  name: 'app-sa',
  namespace: 'production',
});
appRole.grantAssumeRole(appSa.role);  // CDK wires the annotation automatically
```

## Check D — ECS task role with wildcard actions (EKS-004)

### Detection
Grep CDK for ECS `taskRole` or the auto-generated role for a `FargateTaskDefinition`. Check for `AdministratorAccess` or wildcard resource `*` in policy statements. The task role is used by application code inside the container — it must be least-privilege.

### BAD — task role with wildcard S3 access
```ts
const taskDef = new ecs.FargateTaskDefinition(this, 'AppTask');
taskDef.taskRole.addToPrincipalPolicy(new iam.PolicyStatement({
  actions: ['s3:*'],      // GetObject, DeleteBucket, PutBucketPolicy, ...
  resources: ['*'],
}));
```

### GOOD — task role scoped to the application's bucket
```ts
const taskDef = new ecs.FargateTaskDefinition(this, 'AppTask');
uploadsBucket.grantReadWrite(taskDef.taskRole);
secret.grantRead(taskDef.taskRole);
```

## Check E — EKS API endpoint publicly accessible (EKS-005)

### Detection
Grep CDK for `new eks.Cluster(` without `endpointAccess` restricted to private or to known CIDRs. Public endpoint with no CIDR restriction means the Kubernetes API is accessible from anywhere on the internet (brute-force, CVE exploitation).

### BAD — public endpoint with no IP restriction
```ts
const cluster = new eks.Cluster(this, 'AppCluster', {
  version: eks.KubernetesVersion.V1_30,
  // endpointAccess defaults to PUBLIC_AND_PRIVATE with no CIDR restriction
});
```

### GOOD — private endpoint or public endpoint with CIDR allow-list
```ts
const cluster = new eks.Cluster(this, 'AppCluster', {
  version: eks.KubernetesVersion.V1_30,
  endpointAccess: eks.EndpointAccess.PRIVATE,
  // OR: eks.EndpointAccess.PUBLIC_AND_PRIVATE.onlyFrom('10.0.0.0/8', 'x.x.x.x/32')
});
```

## Check F — no Pod Security Standards (EKS-006)

### Detection
Grep Kubernetes namespace manifests in CDK for label `pod-security.kubernetes.io/enforce: restricted`. Without PSS, pods can run privileged, mount host paths, and run as root — even if RBAC is correct. PSS Restricted blocks all of these.

### BAD — no PSS label on production namespace
```ts
cluster.addManifest('ProductionNs', {
  apiVersion: 'v1',
  kind: 'Namespace',
  metadata: {
    name: 'production',
    // no pod-security labels — privileged pods allowed
  },
});
```

### GOOD — Restricted PSS enforced on the namespace
```ts
cluster.addManifest('ProductionNs', {
  apiVersion: 'v1',
  kind: 'Namespace',
  metadata: {
    name: 'production',
    labels: {
      'pod-security.kubernetes.io/enforce': 'restricted',
      'pod-security.kubernetes.io/enforce-version': 'v1.30',
      'pod-security.kubernetes.io/warn': 'restricted',
    },
  },
});
```

## Check G — ECS Exec enabled without audit log (EKS-007)

### Detection
Grep CDK for `enableExecuteCommand: true` on ECS services or task definitions. ECS Exec opens a privileged shell into running containers — when enabled in production, all sessions must be logged to CloudWatch or S3 for audit.

### BAD — ECS Exec enabled, no session logging
```ts
new ecs.FargateService(this, 'AppService', {
  cluster,
  taskDefinition: taskDef,
  enableExecuteCommand: true,  // shell access with no session audit trail
});
```

### GOOD — ECS Exec enabled with logging enabled on the cluster
```ts
const cluster = new ecs.Cluster(this, 'AppCluster', {
  vpc,
  executeCommandConfiguration: {
    logging: ecs.ExecuteCommandLogging.OVERRIDE,
    logConfiguration: {
      cloudWatchLogGroup: execLogGroup,
      cloudWatchEncryptionEnabled: true,
    },
  },
});
new ecs.FargateService(this, 'AppService', {
  cluster,
  taskDefinition: taskDef,
  enableExecuteCommand: true,
});
```

## Checklist

- [ ] No ECS container definitions with `privileged: true`; use `readonlyRootFilesystem: true`
- [ ] No `ClusterRoleBinding` to `cluster-admin` for application service accounts
- [ ] All EKS pods use IRSA (`ServiceAccount` with OIDC-bound IAM role)
- [ ] ECS task roles use CDK `grant*` methods — no wildcard actions
- [ ] EKS API endpoint is `PRIVATE` or public with explicit CIDR allow-list
- [ ] All production Kubernetes namespaces carry `pod-security.kubernetes.io/enforce: restricted`
- [ ] `enableExecuteCommand: true` only with cluster-level `executeCommandConfiguration` logging
