# FullStack Pilot — Quickstart

This guide takes you from zero to a governed project in under 15 minutes.

---

## Prerequisites

- Claude Code installed (`npm install -g @anthropic-ai/claude-code`)
- An existing Angular / .NET / SQL Server / Azure project (or a new empty directory)
- Claude account with a Claude Code subscription

---

## Step 1 — Register the marketplace and install plugins

```shell
# Register the marketplace once per machine
/plugin marketplace add AgenticPawan/FullStack-Pilot

# Install pilot-core (always required) plus the plugins that match your stack
/plugin install pilot-core@fullstack-pilot
/plugin install pilot-angular@fullstack-pilot    # Angular 17–20
/plugin install pilot-dotnet@fullstack-pilot     # C# / ASP.NET Core 8–11
/plugin install pilot-sql@fullstack-pilot        # SQL Server / EF Core
/plugin install pilot-azure@fullstack-pilot      # Azure / Bicep

# Reload Claude Code to pick up the new plugins
exit   # then: claude
```

---

## Step 2 — Initialise governance in your project

Open Claude Code in your project directory and run:

```
/fsp-init
```

**What happens:** the stack-detection skill reads your `package.json`, `.csproj`, EF Core
migration history, and Bicep files, then writes `.claude/pilot/stack-profile.json` with
your detected stack versions. Every subsequent agent and skill reads this file — do not
skip this step.

**Expected output:**
```
✓ Angular 19.1 detected
✓ .NET 9 / ASP.NET Core 9 detected
✓ EF Core 9 detected (SQL Server provider)
✓ Azure Bicep files detected
Stack profile written to .claude/pilot/stack-profile.json
```

---

## Step 3 — Run your first audit

```
/fsp-audit
```

**What happens:** a reviewer agent (backed by the appropriate stack reviewer for each
layer) reads your code against the loaded skills and writes two files:

- `.claude/pilot/audit/AUDIT-REPORT.md` — human-readable findings with P0–P3 severity
- `.claude/pilot/audit/findings.json` — machine-readable format for `/fsp-fix`

**Reading findings severity:**

| Severity | Meaning | Typical examples |
|---|---|---|
| P0 | Security/correctness — fix before merge | SQL injection, hardcoded secrets, XSS, missing tenant filter |
| P1 | Standards violation — fix this sprint | Role-based auth, sync-over-async, missing Polly resilience |
| P2 | Quality improvement — fix in backlog | SELECT *, missing index, columnstore opportunity |
| P3 | Advisory — optional improvement | Naming conventions, comment coverage |

---

## Step 4 — Apply the most critical findings

```
/fsp-fix --batch P0
```

**What happens:** the fix skill reads `findings.json`, groups P0 findings by stack layer,
and delegates each group to the appropriate implementor agent (`@dotnet-implementor`,
`@angular-implementor`, etc.) running on a new git branch. Each implementor verifies
the fix compiles and tests pass before reporting done.

**Review the branch before merging.** Agents produce reviewable branches — you are always
the final reviewer.

---

## Step 5 — Use agents on PRs

Once governance is running, add agent mentions to your PR workflow:

```
# In Claude Code, on a PR branch:
@dotnet-reviewer — reviews all .NET changes against pilot-dotnet rules
@angular-reviewer — reviews all Angular changes against pilot-angular rules
@sql-reviewer — reviews EF Core migrations and raw SQL
@infra-reviewer — reviews Bicep and GitHub Actions changes
@fullstack-reviewer — orchestrates all four reviewers on a cross-stack PR
```

**Expected output:** a structured findings report with standard IDs (e.g., `DOTNET-AUTH-001`,
`SQL-MT-002`), severity (P0–P3), file/line, and a concrete fix suggestion.

---

## Common first-day mistakes

**Skipping `/fsp-init`:** agent responses will be generic without `stack-profile.json`.
Every agent reads the profile to know which Angular/NET/SQL/Azure versions you're running.

**Installing without reading the stack scope:** the core plugins govern Angular + ASP.NET
Core + SQL Server + Azure. `pilot-react` and `pilot-aws` are available for those stacks
but are at `0.1.0` maturity — fewer skills than the core. Vue, Node, Postgres, GCP, and
other stacks have no coverage yet.

**Running `/fsp-build` without reading the plan:** the pipeline stops at Step 3 and shows
the architect's plan for your sign-off. Read it before confirming — auth changes,
destructive migrations, and public API contract changes have additional human gates.

**Expecting agents to push/merge:** agents work on local branches only. You review the
diff and merge.

---

## Next steps

- `/fsp-architect` — assess the full solution against target state; get a gap register
- `/fsp-bootstrap` — scaffold missing baseline modules (auth, error-handling, health checks)
- `/fsp-build <feature>` — spec → plan → implement → QA on a reviewable branch
- `/fsp-verify` — 7-phase quality gate before opening a PR
- `/fsp-health` — graded A–F health report across build, security, tests, deps, architecture

See [SKILLS-MAP.md](SKILLS-MAP.md) for a topic-to-skill lookup.
