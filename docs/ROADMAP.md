# FullStack Pilot — Roadmap

This roadmap reflects planned improvements to reach and maintain a score of 8+/10 across
all governance dimensions. Items marked `[seeking contributor]` are open for community
ownership — see [GOVERNANCE.md](GOVERNANCE.md) to claim one.

---

## In progress

| Item | Status | Owner | Notes |
|---|---|---|---|
| SQL depth — 6 new core skills | ✅ done (0.22.0) | @AgenticPawan | temporal-tables, query-store-governance, columnstore-partitioning, efcore-advanced-mappings, connection-resilience, change-tracking |
| Azure depth — 5 new core skills | ✅ done (0.21.0) | @AgenticPawan | private-endpoints, managed-identity-federation, policy-as-code, network-topology, defender-posture |
| Eval quality gate in CI | ✅ done | @AgenticPawan | eval/baseline-findings.json + --threshold=80 in validate.yml |
| CHANGELOG `### Breaking` sections | ✅ done | @AgenticPawan | Per-version breaking change callouts |
| MIGRATION.md | ✅ done | @AgenticPawan | 5 upgrade scenarios documented |
| QUICKSTART.md + SKILLS-MAP.md | ✅ done | @AgenticPawan | Onboarding and skill discovery |
| Governance docs | ✅ done | @AgenticPawan | GOVERNANCE.md, ROADMAP.md, PR template |

---

## Planned

| Item | Priority | Complexity | Notes |
|---|---|---|---|
| `@advanced-implementor` agent for `pilot-advanced` | High | Medium | 33 advanced skills currently have no orchestrating agent. Would load relevant skills based on scope and delegate to stack implementors. |
| Per-skill version pinning | Medium | High | Teams currently pin at the plugin level only (e.g., `pilot-dotnet@0.30.0`). A `skill-version` frontmatter field + userConfig override would let a team lock a single skill (e.g., `dotnet-clean-architecture`) at a known-good commit while the rest of the plugin updates. Requires a locking resolver in the plugin loader. `[seeking contributor]` |
| `pilot-react` / `pilot-aws` skill parity with core | Medium | High | Both plugins launched at 20 skills. Target is feature-parity depth with pilot-dotnet (48 skills). Priority areas: React advanced state, Next.js ISR/edge patterns; AWS Organizations, Control Tower, GuardDuty at account level. |
| Deeper SQL Server coverage (promote from advanced) | High | Low | Promote `sql-hadr-failover`, `sql-temporal-cdc`, `sql-tsql-testing` from pilot-advanced to pilot-sql core — currently gated behind opt-in. |
| Eval harness expansion (T-021 through T-030) | High | Medium | Extend eval/tasks.json with 10 more tasks covering multitenancy, Bicep, Angular signals, and feature tasks requiring build verification. |
| Playwright e2e eval runner | Medium | High | Automated browser-driven eval that runs Angular component tasks without manual review. See eval/e2e/README.md. |
| Azure depth Phase 2 | Medium | Medium | Azure SQL MI governance, Service Bus governance, Azure AD B2C/External ID, Azure Monitor Workbooks. |
| SQL Server in-memory OLTP (Hekaton) | Low | Medium | For high-throughput OLTP scenarios in SQL Server 2016+. `[seeking contributor]` |
| SQL Server Always On AG topology | Low | High | Declarative AG group governance via Bicep + SQL Server scripts. `[seeking contributor]` |
| Angular SSR (promote from advanced) | Medium | Low | `angular-ssr` is in pilot-advanced. Many Angular 17+ projects use SSR — consider promoting to core. |

---

## Seeking contributors

These items have clear scope but need someone with domain expertise:

| Item | Expertise needed | Contact |
|---|---|---|
| SQL Server DBA skills (HADR, in-memory OLTP, Query Store advanced) | SQL Server DBA or data engineer | Open an issue: `[Contributor] SQL DBA skills` |
| Azure DevOps pipeline governance (instead of GitHub Actions) | ADO admin, enterprise enterprise IT | Open an issue: `[Contributor] ADO pipeline governance` |
| Angular NgRx deep governance (selector memoization, entity adapter, effects anti-patterns) | Senior Angular / NgRx dev | Open an issue: `[Contributor] NgRx governance` |
| Eval Playwright runner | TypeScript + Playwright experience | See eval/e2e/README.md |

---

## Will not do

- React, Vue, Node.js, Postgres, AWS, GCP governance — out of scope; create a separate plugin
- IDE-specific integrations (VS Code extensions, JetBrains plugins) — these belong in the
  Claude Code IDE integration layer, not in this plugin
- Generated code from AI without expert review — every skill must be validated by a practitioner

---

## Version targets

| Milestone | Target | Contents |
|---|---|---|
| 0.22.0 | ✅ shipped | pilot-sql: 6 new skills |
| 0.21.0 | ✅ shipped | pilot-azure: 5 new skills |
| 0.23.0 | Q1 2027 | @advanced-implementor agent |
| 0.24.0 | Q1 2027 | Eval harness Phase 2 (10 more tasks) |
| 1.0.0 | TBD | Plugin schema stability, breaking-change freeze |
