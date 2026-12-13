# FullStack Pilot

> 246 governance skills and 37 agents for [Claude Code](https://claude.ai/code) — Angular · React/Next.js · .NET · SQL Server · Azure · AWS

<p align="center">
  <img src="docs/architecture.svg" alt="FullStack Pilot architecture diagram" width="900">
</p>

## Quickstart

```shell
# 1. Register and install
/plugin marketplace add AgenticPawan/FullStack-Pilot
/plugin install pilot-core@fullstack-pilot
/plugin install pilot-dotnet@fullstack-pilot   # add others for your stack
exit   # then: claude

# 2. Detect your stack
/fsp-init                       # writes .claude/pilot/stack-profile.json

# 3. First audit
/fsp-audit                      # writes AUDIT-REPORT.md + findings.json

# 4. Fix P0 findings on a reviewable branch
/fsp-fix --batch P0

# 5. Add reviewer agents to your PR workflow
@dotnet-reviewer / @angular-reviewer / @sql-reviewer / @infra-reviewer
```

See [docs/QUICKSTART.md](docs/QUICKSTART.md) for the full walkthrough and
[docs/SKILLS-MAP.md](docs/SKILLS-MAP.md) for a topic-to-skill lookup.

[The comprehensive developer playbook as a published artifact](https://claude.ai/artifact/23AVG4RfbbKXX8mj2iWoGJ)

## The problem

Teams using Claude Code for full-stack Microsoft apps keep re-inventing the same rules: every `CLAUDE.md` hand-rolls the same auth pattern, the same "parameterized queries only" SQL convention, the same "no role checks — permissions only" guard. When those rules drift between projects or a new developer skips one, production gets a bug or a compliance finding.

FullStack Pilot ships those rules as 246 versioned, stack-specific skills and 37 agents. Every new project starts from a consistent governance baseline rather than a blank slate.

## Install

```shell
# 1. Register once per machine
/plugin marketplace add AgenticPawan/FullStack-Pilot

# 2. Install the plugins that match your stack (pilot-core is always required)
/plugin install pilot-core@fullstack-pilot
/plugin install pilot-angular@fullstack-pilot    # Angular 17–20
/plugin install pilot-dotnet@fullstack-pilot     # C# / ASP.NET Core 8–11
/plugin install pilot-sql@fullstack-pilot        # SQL Server / EF Core
/plugin install pilot-azure@fullstack-pilot      # Azure / Bicep
/plugin install pilot-react@fullstack-pilot      # React 18-19 / Next.js 13+
/plugin install pilot-aws@fullstack-pilot        # AWS CDK / CloudFormation / Terraform
/plugin install pilot-rag@fullstack-pilot        # optional: self-hosted RAG over your own codebase

# 3. Reload
exit   # then: claude
```

**Local / development install** — if you've cloned this repo and want to test changes locally:

```shell
/plugin marketplace add ./
/plugin install pilot-core@fullstack-pilot
# or load a single plugin directly:
# claude --plugin-dir ./plugins/pilot-core
```

## Versioning

Plugins are on **0.x** during the initial public phase. Minor versions (`0.x → 0.x+1`) may
include breaking changes — check the `### Breaking` section in [CHANGELOG.md](CHANGELOG.md)
before upgrading. Patch versions are always backward-compatible. See [docs/MIGRATION.md](docs/MIGRATION.md)
for upgrade steps per scenario.

## The governance pipeline

Run these commands once in any project to bootstrap governance, then just keep coding:

| Command | What it does |
|---|---|
| `/fsp-init` | Detects your Angular/.NET/SQL/Azure versions; writes `CLAUDE.md` and version-gated rules |
| `/fsp-bootstrap` | Scaffolds missing baseline modules — auth, authz, logging, error-handling, health-checks, CORS |
| `/fsp-audit` | Runs your tools + a Claude-driven review; writes `AUDIT-REPORT.md` and `findings.json` |
| `/fsp-fix --batch P0` | Applies the most-critical findings on a safe git branch for you to review and merge |
| `/fsp-architect` | Assesses the whole solution against the target state; writes a ranked gap register with ready-to-run `/fsp-build` lines |
| `/fsp-build <feature>` | Spec → scout → plan → **your confirmation** → implement → paired review → QA traceability, on a reviewable branch |

`/fsp-build` uses a four-role delivery team — `@fsp-analyst` (spec), `@fsp-scout` (context), `@fsp-architect` (plan), `@fsp-qa` (test traceability) — with each role running on the cheapest model tier that can do its job. A stopped run resumes with `--resume`. Auth changes, destructive migrations, and public-API contract changes always stop for your sign-off even with `--yes`.

## Agents — reviewer, implementor, support

Each stack plugin ships a specialist trio you invoke by @-mentioning in any Claude Code prompt:

| Stack | Reviewer (read-only) | Implementor (writes files) | Support (diagnoses) |
|---|---|---|---|
| Angular | `@angular-reviewer` | `@angular-implementor` | `@angular-support` |
| .NET / ASP.NET Core | `@dotnet-reviewer` | `@dotnet-implementor` | `@dotnet-support` |
| SQL Server / EF Core | `@sql-reviewer` | `@sql-implementor` | `@sql-support` |
| Azure / Bicep | `@infra-reviewer` | `@infra-implementor` | `@infra-support` |
| AWS / CDK / Terraform | `@aws-infra-reviewer` | `@aws-infra-implementor` | `@aws-infra-support` |
| All layers at once | `@fullstack-reviewer` | `@fullstack-implementor` | `@fullstack-support` |

**Reviewers** find problems and output structured findings with standard IDs, severity, and fix guidance — they never modify files.  
**Implementors** apply those findings (or build features), verify with your build, and leave the diff for your review. They never commit.  
**Support** agents diagnose symptoms ("this endpoint returns 500") to a specific `file:line` cause, then hand off to the implementor.

If you don't know which layer owns a problem, start with `@fullstack-support` — it triages the symptom and routes to the right specialist.

Two support agents go beyond source: `@infra-support` can query live Azure diagnostics (resource health, metrics, App Lens), and `@angular-support` can inspect the running browser console and network traffic via Playwright — both strictly read-only.

## Persona agents

Three agents are optimised for specific enterprise roles rather than stack layers. Each has a different permission scope and output format — a shared "do everything" agent produces mediocre results for all three.

| Agent | Persona | What it produces |
|---|---|---|
| `@fsp-feature-builder` | Fullstack Developer | Scaffolds a complete vertical slice (Angular + .NET + EF Core + SQL + Azure) in dependency order, delegates to stack implementors, runs a cross-stack seam check, and verifies the build is clean before reporting done |
| `@fsp-incident-responder` | Production Support Engineer | Receives error artifacts (stack trace, SQL timeout, Azure alert), correlates them into a request-chain timeline, produces a ranked root-cause list with confidence levels, a proposed fix branch, a rollback plan, and a shift-handoff note |
| `@fsp-tpo-intake` | Technical Product Owner | Asks four mandatory clarifying questions before writing anything, then produces an 8-section developer-ready spec at `.claude/specs/<feature>.md` and validates a PR against the spec when given a diff |

**Permission boundaries:**
- `@fsp-feature-builder` — writes to all layers; never claims done if the build fails
- `@fsp-incident-responder` — writes `.claude/pilot/` and one local fix branch **only**; hardcoded `BOUNDARY VIOLATION` protocol stops it on any `kubectl apply`, `az deploy`, `docker run`, or `git push`
- `@fsp-tpo-intake` — writes `.claude/specs/` only; never touches code files

## Plugins

| Plugin | Skills | Agents | Highlights |
|---|---|---|---|
| `pilot-core` | 42 | 13 | `/fsp-init`→`/fsp-build` pipeline skills, `/fsp-plan` · `/fsp-implement` · `/fsp-playwright` · `/fsp-postman` · `/fsp-pr-review`, `/fsp-checkpoint` · `/fsp-verify` · `/fsp-health`, delivery-team agents, `@fsp-upgrade-planner` · `@fsp-threat-modeler` · `@fsp-debugger`, persona agents (`@fsp-feature-builder` · `@fsp-incident-responder` · `@fsp-tpo-intake`), cross-stack seam review, incident correlation, spec validation, DORA metrics, MCP discovery, CI secret scanning, REST API standards, git governance, supply-chain policy |
| `pilot-angular` | 27 | 3 | Signals & state, a11y (WCAG 2.2 AA), performance budgets, security (XSS/CSP/permissions-only guards), HTTP resilience, i18n, testing, zoneless migration, v15→v20 upgrade path |
| `pilot-dotnet` | 48 | 3 | Clean Architecture, permissions-only auth, multitenancy, soft delete, audit fields, transactional outbox, BFF, CQRS, OpenAPI governance, NuGet Central Package Management |
| `pilot-sql` | 9 | 4 | Migration safety, injection defense, schema design, data retention & GDPR purge, data protection (TDE / DDM / Always Encrypted), index maintenance, backup/restore drills; `@db-migration-planner` for expand/contract sequencing |
| `pilot-azure` | 13 | 3 | CAF naming, security baseline, WAF review, Container Apps, Key Vault + App Config, FinOps guardrails, container image security, SLO/error-budget policy |
| `pilot-rag` | 8 | 2 | `/fsp-rag-init` scaffolds a local self-hosted RAG system into `./pilot-rag/` — Microsoft.Extensions.AI abstraction (swap Ollama↔Azure OpenAI by appsettings only), Qdrant, five chunkers with idempotent ingestion, SSE `/ask` with score floor and source citation, Angular Signals chat UI, 80% retrieval hit-rate gate |
| `pilot-react` | 20 | 3 | React 18-19 / Next.js 13+ governance: hooks, state, server components, App Router, a11y, authentication, routing, forms, API codegen, feature flags, telemetry, i18n, lint governance |
| `pilot-aws` | 20 | 3 | AWS CDK / CloudFormation / Terraform governance: IAM least-privilege, S3, VPC design, Lambda, ECS/EKS, RDS, Secrets Manager/KMS, Security Hub posture, CloudWatch/X-Ray observability, cost/FinOps guardrails, CI/CD OIDC, WAF/CloudFront, API Gateway, resilience, SLO monitoring |
| `pilot-react` | 20 | 3 | Security, testing, performance, state management, server components, Next.js App Router, authentication, routing, a11y, forms (React Hook Form + Zod), API codegen (orval), feature flags, telemetry, i18n, lint governance |
| `pilot-aws` | 20 | 3 | IAM least-privilege, S3 security, VPC design, Lambda, ECS/EKS, RDS hardening, CDK / CloudFormation / Terraform patterns, Secrets Manager / KMS, Security Hub posture, CloudWatch / X-Ray observability, cost / FinOps guardrails, CI/CD OIDC, WAF / CloudFront, API Gateway, resilience, SLO monitoring |
| `pilot-advanced` _(opt-in)_ | 33 | 0 | Specialised skills: gRPC, GraphQL, chaos engineering, Saga orchestration, YARP gateway, .NET Aspire, DAST security scanning, SignalR scale-out, AKS governance, SQL HADR/failover, temporal tables/CDC, Angular SSR, PWA, visual regression, NgRx, landing-zone topology, multi-region DR. Install alongside your stack plugins when needed. |

## Hooks — always-on enforcement

The repo ships 19 hooks across pilot-core, pilot-sql, pilot-postgresql, and pilot-rag; pilot-sql adds a migration safety verifier:

**pilot-core** — session lifecycle

| Event | Script | What it enforces |
|---|---|---|
| `SessionStart` | `session-refresh.js` | Warns when `stack-profile.json` is >7 days stale; kill-switch: `enable_governance_hooks=false` |
| `Setup` | `ci-setup.js` | Runs `scripts/validate.mjs` and surfaces the result via `additionalContext`; skips outside FSP repo |
| `PostToolUseFailure` | `triage-hint.js` | Pattern-matched hints for Bash/Write/Edit/MultiEdit failures (PATH, old_string, permission errors) |
| `PreCompact` | `precompact-snapshot.js` | Summarises open audit findings by severity before context compaction |

**pilot-core** — file write / shell guards (PreToolUse / PostToolUse)

| Event | Matcher | Script | What it enforces |
|---|---|---|---|
| PreToolUse | `Write\|Edit\|MultiEdit` | `secret-guard.js` | Blocks API keys, passwords, JWT literals, PEM keys, Azure Storage / Service Bus / SAS keys, AWS, GitHub, Google, and Stripe tokens |
| PreToolUse | `Write\|Edit\|MultiEdit` | `dangerous-patterns.js` | Blocks XSS-prone `innerHTML` assignment and SQL string concatenation; warns on advisory style patterns (suppressible via `strict_style_hooks=false`) |
| PreToolUse | `Write\|Edit\|MultiEdit` | `antipattern-guard.js` | Advisory warnings for Angular `subscribe()` leaks and `: any`; .NET `new HttpClient()`, `async void`, `.Result`; SQL `SELECT *` |
| PreToolUse | `Write\|Edit\|MultiEdit` | `pre-spec-write.js` | Blocks writes to `.claude/specs/` if any of the 8 required spec template sections are absent |
| PreToolUse | `Bash` | `bash-guard.js` | Blocks `git push --force`, `git reset --hard`, `DROP TABLE` without WHERE, Azure deployments on the wrong branch; warns on wide `rm -rf` and prod builds |
| PreToolUse | `Bash` | `build-validator.js` | Validates `.sln` / `angular.json` / lock file presence before any build command fires |
| PreToolUse | `Bash` | `pre-scaffold-validate.js` | Blocks `ng generate` / `dotnet new` when the feature slug already exists as a route, controller, or table name |
| PreToolUse | `Bash` | `pre-action-boundary-check.js` | Blocks `kubectl apply`, Azure live-resource mutations, and prod `docker run`; warns on push to `main`/`master` |
| PostToolUse | `Write\|Edit\|MultiEdit` | `formatter.js` | Runs Prettier on changed files when a config is present (uses `npx.cmd` on Windows) |
| PostToolUse | `Bash` | `test-analyzer.js` | Parses `dotnet test` and `ng test` output; writes a structured summary to `.claude/last-test-run.md` |
| PostToolUse | `Bash` | `post-scaffold-build.js` | On `dotnet build` / `ng build` failure, lists newly scaffolded files and suggests a revert path |
| PostToolUse | `Bash` | `post-branch-test.js` | After `git checkout -b` / `git switch -c`, records the branch name and reminds the agent to run the test suite |

**pilot-sql** (PreToolUse)

| Event | Matcher | Script | What it enforces |
|---|---|---|---|
| PreToolUse | `Write\|Edit\|MultiEdit` | `migration-verifier.js` | Blocks destructive EF Core ops (DropColumn/DropTable/AlterColumn/DropIndex) without a `// pilot-sql: migration-safety approved` annotation; warns on new tables missing a tenant identifier. Kill-switch: `enable_migration_verifier=false` |

**pilot-rag** (SessionStart)

| Event | Script | What it enforces |
|---|---|---|
| `SessionStart` | `manifest-freshness.js` | SHA-256 diffs `pilot-rag/INGESTION_MANIFEST.md` against the hash stored in `${CLAUDE_PLUGIN_DATA}`; emits an advisory if the manifest changed since the last ingest run |

Security hooks (`secret-guard`, `dangerous-patterns`) live only in pilot-core. Every stack plugin declares `"dependencies": [{"name": "pilot-core"}]`, so this code-review and delivery-aid layer is always present regardless of which plugins are installed.

## MCP servers

| Server | Loaded | Used by | What it gives agents |
|---|---|---|---|
| `microsoft-learn` | Auto (pilot-core) | All agents | Docs search, code-sample search, and full-page fetch from learn.microsoft.com — always available, no credentials |
| `playwright` | Opt-in | `@angular-support` | Live browser console and network inspection — enable via `.mcp.json.example` |
| `github` | Opt-in | All agents | PR, issue, code-search, and repo API access — enable via `.mcp.json.example` |
| `azure-mcp` | Opt-in | `@infra-support`, `@infra-reviewer` | Resource health, Monitor metrics, App Lens diagnostics, Kusto queries — enable via `.mcp.json.example` |
| `sql-mcp` | Opt-in | `@sql-support`, `@sql-implementor` | Live database introspection (schema, query plans) — enable via `.mcp.json.example` |

Opt-in servers are version-pinned in `plugins/pilot-core/.mcp.json.example`. Copy the entries you need into your project's `.mcp.json` and run `/reload-plugins`.

## Prerequisites

- **[Claude Code](https://claude.ai/code)** — CLI (`npm i -g @anthropic-ai/claude-code`), desktop app, or VS Code extension
- **Git** — `git --version` should print something, not an error
- A project directory — any subset of Angular, .NET, SQL Server, Azure works; an empty folder is fine for new projects

## Validate locally

```shell
# Full suite (lint + hook tests + routing tests + hook-gate E2E)
npm test

# Individual steps
npm run lint          # schema + frontmatter + CI checks only
npm run test:hooks    # 118 hook unit tests
npm run test:routing  # 30 skill-routing assertion tests
npm run test:gate     # 13 hook-gate E2E tests (no API key required)
npm run eval          # recall scorer against baseline (requires eval/baseline-findings.json)
```

`npm run lint` checks `marketplace.json`, every `plugin.json`, every `SKILL.md` frontmatter (description ≤ 1024 chars), and every `hooks.json` for schema correctness and script existence. Exits non-zero on any failure.

## Limits

FullStack Pilot is a code-review and delivery aid, not a security enforcement layer. Know what it does not cover before using it in a security-sensitive context.

| Limit | Detail |
|---|---|
| **Hooks are advisory** | Write/Edit hooks can suggest or block individual tool calls, but a determined model can rephrase around them. Use Git branch protection, GitHub Secret Scanning, and Azure Policy for hard enforcement. |
| **No network exfiltration coverage** | Hooks fire on Claude tool calls only. They cannot detect or block data sent over HTTP, to external services, or via the clipboard. |
| **System-prompt injection risk** | An attacker who controls file content Claude reads could instruct it to bypass hooks or ignore conventions. |
| **Hooks don't run on direct commands** | If you run `git push --force` in your terminal, bash-guard never fires. The guards only protect Claude's own tool calls. |
| **Reviewers miss context-dependent bugs** | Reviewers read individual files or diffs. Cross-file logic bugs (e.g., a permission guard that is correct in isolation but bypassed by a middleware ordering issue) may not surface without a full end-to-end test. |
| **eval/ harness needs live API access** | The scoring baseline in `eval/` requires a paid Claude API session. The seeded-defect recall target (≥15 points above baseline) is a goal, not a shipped measurement. |

## Relationship to dotnet/skills

FullStack Pilot builds on, not replaces, Microsoft's official [`dotnet/skills`](https://github.com/dotnet/skills). `/fsp-init` prints the exact install commands for it when it detects .NET. Routing: EF Core performance/query optimization, test running, framework upgrades, and minimal-API endpoint work route to `dotnet/skills`. `pilot-dotnet` covers the conventions Microsoft's skills deliberately leave to each team — Clean Architecture layering, permission-based auth, multitenancy, audit fields, API versioning, modular DI.

## Supported versions

| Stack | Active rules | Upgrade-path only (EOL, no new rules) |
|---|---|---|
| Angular | 17, 18, 19, 20 | 15, 16 — `angular-upgrade-path` skill covers migration only |
| .NET | 8, 9, 10, 11 | 6, 7 — covered by `dotnet/skills` `dotnet-upgrade` |
| SQL Server | Current + prior LTS | — |
| Azure | Current Bicep API versions | — |

If `/fsp-init` detects Angular 15/16 or .NET 6/7 it prints an EOL advisory rather than silently applying rules meant for supported versions.

## Documentation

| Doc | What's in it |
|---|---|
| [docs/pilot-core.md](docs/pilot-core.md) | Pipeline reference — `/fsp-init` through `/fsp-build`, delivery team, cross-stack agents |
| [docs/pilot-angular.md](docs/pilot-angular.md) · [pilot-dotnet.md](docs/pilot-dotnet.md) · [pilot-sql.md](docs/pilot-sql.md) · [pilot-azure.md](docs/pilot-azure.md) · [pilot-rag.md](docs/pilot-rag.md) | Per-plugin skill index and standard-ID catalog |
| [CLAUDE.md](CLAUDE.md) | Plugin layout conventions, skill authoring, hooks, commit format |
| [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) | PR process, skill authoring guide |
| [SECURITY.md](SECURITY.md) | Vulnerability reporting |
| [CHANGELOG.md](CHANGELOG.md) | Release history |

## Contributing & community

Contributions welcome — especially SQL Server DBA expertise, Azure networking depth, and
eval harness improvements. See [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) for the PR
process and [docs/GOVERNANCE.md](docs/GOVERNANCE.md) for decision-making and the path to
co-maintainer. Open items are in [docs/ROADMAP.md](docs/ROADMAP.md).

| Doc | What's in it |
|---|---|
| [docs/GOVERNANCE.md](docs/GOVERNANCE.md) | Project scope, decision model, RFC process, co-maintainer path |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Planned items, `[seeking contributor]` open items |
| [docs/MIGRATION.md](docs/MIGRATION.md) | Upgrade steps for each breaking change scenario |
| [docs/QUICKSTART.md](docs/QUICKSTART.md) | Full getting-started walkthrough |
| [docs/SKILLS-MAP.md](docs/SKILLS-MAP.md) | Topic-to-skill lookup across all 180+ skills |

## License

[MIT](LICENSE) © FullStack Pilot Contributors
