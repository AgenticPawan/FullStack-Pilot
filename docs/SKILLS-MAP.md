# FullStack Pilot — Skills Map

> "What skill do I load for X?" — a topic-to-skill lookup across all 180+ skills.

For each concern, the skill name is the trigger phrase you use in Claude Code.
You can invoke any skill with `@claude /skill <name>` or by describing the problem —
Claude Code routes to the right skill automatically based on `when_to_use` keywords.

---

## Authentication & Authorization

| Concern | Skill | Plugin |
|---|---|---|
| Angular OIDC/PKCE login flow | `angular-authentication` | pilot-angular |
| .NET JWT / OpenID Connect | `dotnet-authentication` | pilot-dotnet |
| .NET permission-based policies (not roles) | `dotnet-authorization` | pilot-dotnet |
| Auth token contract between Angular and .NET | `auth-token-contract` | pilot-core |
| Azure Managed Identity / OIDC federation | `azure-managed-identity-federation` | pilot-azure |

---

## API Design

| Concern | Skill | Plugin |
|---|---|---|
| REST API conventions (versioning, naming, status codes) | `api-design-standards` | pilot-core |
| API versioning (.NET) | `dotnet-api-versioning` | pilot-dotnet |
| API pagination and filtering | `dotnet-api-pagination` | pilot-dotnet |
| API idempotency keys | `dotnet-idempotency` | pilot-dotnet |
| Angular OpenAPI client generation (NSwag) | `angular-api-client-codegen` | pilot-angular |
| Backend-for-Frontend aggregation layer | `dotnet-backend-for-frontend` | pilot-dotnet |
| Cross-stack API contract drift | `cross-stack-review` | pilot-core |

---

## SQL Server & EF Core

| Concern | Skill | Plugin |
|---|---|---|
| Schema design conventions | `sql-schema-design` | pilot-sql |
| SQL injection defense | `sql-injection-defense` | pilot-sql |
| EF Core migration safety | `sql-migration-safety` | pilot-sql |
| Multitenancy tenant isolation | `sql-multitenancy` | pilot-sql |
| Query performance review | `sql-performance-review` | pilot-sql |
| Index and statistics maintenance | `sql-index-maintenance` | pilot-sql |
| PII / Always Encrypted / TDE | `sql-data-protection` | pilot-sql |
| Backup and restore drills | `sql-backup-recovery` | pilot-sql |
| Data retention and purge | `sql-data-retention-purge` | pilot-sql |
| Temporal tables (system-versioned) | `sql-temporal-tables` | pilot-sql |
| Query Store plan forcing and regression | `sql-query-store-governance` | pilot-sql |
| Columnstore indexes and table partitioning | `sql-columnstore-partitioning` | pilot-sql |
| EF Core owned entities / value converters | `sql-efcore-advanced-mappings` | pilot-sql |
| Connection pool tuning and deadlock retry | `sql-connection-resilience` | pilot-sql |
| Change Tracking for incremental sync | `sql-change-tracking` | pilot-sql |

---

## Security

| Concern | Skill | Plugin |
|---|---|---|
| Angular XSS / CSP / DOM security | `angular-security` | pilot-angular |
| .NET security headers (HSTS, CSP, etc.) | `dotnet-security-headers` | pilot-dotnet |
| .NET data protection (DPAPI, AES-256) | `dotnet-data-protection` | pilot-dotnet |
| .NET secrets rotation | `dotnet-secrets-rotation` | pilot-dotnet |
| SQL injection defense | `sql-injection-defense` | pilot-sql |
| Azure security baseline | `azure-security-baseline` | pilot-azure |
| Azure Private Endpoints | `azure-private-endpoints` | pilot-azure |
| Azure Defender for Cloud posture | `azure-defender-posture` | pilot-azure |
| Azure Policy as Code | `azure-policy-as-code` | pilot-azure |
| CI secret scanning | `ci-secret-scanning` | pilot-core |
| Dependency supply chain | `dependency-supply-chain` | pilot-core |

---

## Multi-tenancy

| Concern | Skill | Plugin |
|---|---|---|
| Angular tenant routing and context | `angular-routing-architecture` | pilot-angular |
| .NET multitenant middleware / TenantId | `dotnet-multitenancy` | pilot-dotnet |
| SQL Server tenant row isolation | `sql-multitenancy` | pilot-sql |

---

## Observability

| Concern | Skill | Plugin |
|---|---|---|
| .NET structured logging (Serilog) | `dotnet-logging` | pilot-dotnet |
| .NET OpenTelemetry / metrics / traces | `dotnet-observability` | pilot-dotnet |
| Angular telemetry and error tracking | `angular-telemetry` | pilot-dotnet |
| Azure Monitor / App Insights | `azure-observability` | pilot-azure |
| SLO, error budget, alerting | `azure-slo-error-budget` | pilot-azure |

---

## Resilience & Messaging

| Concern | Skill | Plugin |
|---|---|---|
| .NET Polly retry / circuit breaker | `dotnet-resilience` | pilot-dotnet |
| Angular HTTP retry / timeout | `angular-http-resilience` | pilot-angular |
| SQL connection resilience | `sql-connection-resilience` | pilot-sql |
| Transactional outbox pattern | `dotnet-outbox-pattern` | pilot-dotnet |
| Service Bus / Event Grid messaging | `dotnet-messaging` | pilot-dotnet |

---

## Azure Infrastructure

| Concern | Skill | Plugin |
|---|---|---|
| Bicep authoring patterns | `azure-bicep-patterns` | pilot-azure |
| CAF naming and tagging | `azure-caf-naming` | pilot-azure |
| Container Apps governance | `azure-container-apps` | pilot-azure |
| Container image security | `azure-container-image-security` | pilot-azure |
| Key Vault and App Configuration | `azure-keyvault-appconfig` | pilot-azure |
| FinOps / cost governance | `azure-cost-finops` | pilot-azure |
| WAF five-pillar review | `azure-waf-review` | pilot-azure |
| CI/CD deployment security | `azure-cicd-security` | pilot-azure |
| Hub-spoke VNET / NSG / UDR | `azure-network-topology` | pilot-azure |
| Managed Identity / OIDC federation | `azure-managed-identity-federation` | pilot-azure |
| Azure Policy as Code | `azure-policy-as-code` | pilot-azure |
| Defender for Cloud posture | `azure-defender-posture` | pilot-azure |
| APIM gateway policies | `azure-api-management` | pilot-azure |
| Storage data-plane governance | `azure-storage-dataplane` | pilot-azure |

---

## Angular Frontend

| Concern | Skill | Plugin |
|---|---|---|
| Signals and state management | `angular-signals-and-state` | pilot-angular |
| Performance (lazy loading, deferrable views) | `angular-performance` | pilot-angular |
| Accessibility WCAG 2.2 AA | `angular-a11y` | pilot-angular |
| Testing (unit, component, integration) | `angular-testing` | pilot-angular |
| Error handling (global, HTTP, component) | `angular-error-handling` | pilot-angular |
| Feature flags | `angular-feature-flags` | pilot-angular |
| i18n / localization | `angular-i18n` | pilot-angular |
| Shared UI kit / design system | `angular-shared-ui-kit` | pilot-angular |
| Memory leaks / subscription cleanup | `angular-memory-leaks` | pilot-angular |
| Routing architecture | `angular-routing-architecture` | pilot-angular |

---

## Pipeline & Delivery

| Concern | Skill | Plugin |
|---|---|---|
| Full vertical feature build | `fsp-build` | pilot-core |
| Quality gate before PR | `fsp-verify` | pilot-core |
| Health report (A–F) | `fsp-health` | pilot-core |
| Session handoff on context limit | `session-handoff` | pilot-core |
| Git workflow governance | `git-workflow-governance` | pilot-core |
| Zero-downtime deployment | `zero-downtime-deployment` | pilot-core |
| DORA metrics | `fullstack-dora-metrics` | pilot-core |
