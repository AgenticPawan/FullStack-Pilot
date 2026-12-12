# pilot-advanced — Advisory Checklist Tier

**This plugin is a checklist tier, not an enforcement tier.**

`pilot-advanced` ships 33 deep-specialisation skills for areas that exist in some but not all Microsoft shops: AKS, chaos engineering, YARP gateway, SignalR scale-out, Aspire, Angular SSR/PWA, SQL HADR, temporal tables, DAST scanning, and more. It is opt-in (`defaultEnabled: false`).

## What it provides

- **33 skills** covering specialised topics — each skill documents standard IDs (e.g. DFP-*, YARP-*, DAST-*), BAD/GOOD examples, and enforcement guidance.
- **0 agents** — there is no `chaos-reviewer`, `aks-reviewer`, or similar agent in this plugin. The standard stack agents (`@dotnet-reviewer`, `@infra-reviewer`, etc.) know these skill IDs and will reference them when reviewing code that falls into those areas.
- **0 hooks** — no real-time write-time enforcement. Use the core stack plugins for that.

## Why advisory-only?

These topics are narrow and conditional — not every shop runs AKS, Aspire, or gRPC. Shipping enforcement hooks for them would add noise for the 90% of teams where the topic doesn't apply. The skills are designed to be invoked on-demand (`/chaos-engineering`, `@dotnet-reviewer`, etc.) rather than running on every file edit.

If a topic has grown important enough in your project to warrant enforcement, the right path is:
1. Promote the skill to its owning stack plugin (`pilot-dotnet`, `pilot-azure`, etc.)
2. Add a reviewer agent section to the owning reviewer (e.g. `@dotnet-reviewer`)
3. Add a `dangerous-patterns.json` entry if there's a detectable anti-pattern

Open an issue to propose that promotion — see [docs/CONTRIBUTING.md](../../docs/CONTRIBUTING.md).

## Install

```
/plugin install pilot-advanced@fullstack-pilot
```

Requires `pilot-core` ≥ 0.35.0 (installed automatically as a dependency).

## Skills index

| Plugin | Skill | Standard IDs | Topic |
|--------|-------|-------------|-------|
| pilot-dotnet | `dotnet-aspire-governance` | ASP-* | .NET Aspire vs ACA decision |
| pilot-dotnet | `dotnet-chaos-engineering` | CE-* | Fault-injection verification |
| pilot-dotnet | `dotnet-document-io` | DOC-* | File upload/malware/signature checks |
| pilot-dotnet | `dotnet-email-service` | EML-* | Email delivery and templating |
| pilot-dotnet | `dotnet-financial-precision` | FIN-* | Decimal/Money value objects |
| pilot-dotnet | `dotnet-graphql` | GQL-* | HotChocolate/GraphQL governance |
| pilot-dotnet | `dotnet-grpc` | GRP-* | gRPC contracts and versioning |
| pilot-dotnet | `dotnet-reporting-etl` | ETL-* | Scheduled reporting and data pipelines |
| pilot-dotnet | `dotnet-saga-orchestration` | SGO-* | Saga pattern with compensating transactions |
| pilot-dotnet | `dotnet-webhooks` | WHK-* | Outbound webhook delivery |
| pilot-dotnet | `dotnet-yarp-gateway` | YARP-* | YARP reverse proxy governance |
| pilot-azure | `azure-aks-governance` | AKS-* | Pod security, NetworkPolicy, Workload Identity |
| pilot-azure | `azure-dr-multiregion` | DRC-* | Multi-region DR and failover |
| pilot-azure | `azure-edge-waf` | AFW-* | Front Door/App Gateway WAF |
| pilot-azure | `azure-landing-zone` | LZ-* | Enterprise-scale topology |
| pilot-azure | `azure-signalr-scaleout` | SRS-* | Azure SignalR Service scale-out |
| pilot-sql | `sql-hadr-failover` | HA-* | Always On AGs and failover groups |
| pilot-sql | `sql-temporal-cdc` | CDC-* | Temporal tables and change tracking |
| pilot-sql | `sql-tsql-testing` | TST-* | tSQLt unit testing for stored procedures |
| pilot-angular | `angular-motion-accessibility` | MOT-* | Reduced-motion and animation governance |
| pilot-angular | `angular-ngrx-state` | NGX-* | NgRx store patterns and selectors |
| pilot-angular | `angular-pwa-offline` | PWA-* | Service worker and offline strategy |
| pilot-angular | `angular-realtime` | ART-* | SignalR client, reconnect, typed hub |
| pilot-angular | `angular-ssr` | SSR-* | Angular Universal / SSR hydration |
| pilot-angular | `angular-visual-regression-testing` | VRT-* | Percy/Chromatic visual regression |
| cross-stack | `data-residency-compliance` | DRC-* | GDPR/data-sovereignty region pinning |
| cross-stack | `distributed-tracing-correlation` | DTC-* | End-to-end W3C traceparent propagation |
| cross-stack | `dotnet-audit-trail` | AUT-* | Append-only access-audit log |
| cross-stack | `fsp-security-scanning-dast` | DAST-* | ZAP baseline DAST in CI |
| cross-stack | `fullstack-e2e-testing` | E2E-* | Real-browser critical-journey suite |
| cross-stack | `incident-response-runbook` | IRR-* | Runbook-per-alert, postmortem template |
| cross-stack | `load-performance-testing` | LPT-* | k6/Playwright load tests, SLO gate |
| cross-stack | `local-dev-onboarding` | LDO-* | Reproducible dev environment setup |
