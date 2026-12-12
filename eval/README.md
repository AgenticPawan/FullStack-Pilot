# FullStack Pilot — Evaluation Harness

This directory contains a reproducible benchmark for measuring how much FullStack Pilot
improves Claude Code's accuracy on real .NET + Angular work.

## What is here

| Path | Purpose |
|---|---|
| `sample-app/` | Minimal .NET 8 + Angular 19 app with 10 intentionally seeded defects |
| `tasks.json` | 20 tasks (review, feature, bug-fix, upgrade) with expected findings |
| `score.mjs` | Scorer: compares a findings JSON file against expected findings |
| `e2e/README.md` | End-to-end approach notes (requires paid Claude API access) |

## Quick start (recommended — native CLI runner)

The native `claude plugin eval` command runs the 10 cases in `plugins/pilot-core/evals/`
with an automatic baseline arm. It measures with-plugins vs no-plugins in one shot.

```bash
# Install the plugin first (if not already installed)
/plugin marketplace add AgenticPawan/FullStack-Pilot
/plugin install pilot-core@fullstack-pilot

# Run the eval from the repo root (--runs 1 keeps costs low; default is 3)
claude plugin eval ./plugins/pilot-core \
  --ablation with-without \
  --runs 1 \
  --max-cost-usd 2.00 \
  --judge-model haiku \
  --report eval/results/report.html \
  --json eval/results/aggregate.json
```

The `--ablation with-without` flag automatically runs every case twice — once with the
plugin loaded and once without — and reports the score delta. The 10 graded cases map
directly to the seeded defects in `sample-app/`.

**Gate:** a mean score delta ≥ 0.15 (15 points on a 0–1 scale) across the 10 review
cases confirms the ≥15-point recall gain required by the remediation plan.

---

## Alternative: manual findings scorer

If you prefer the original `/fsp-audit` approach, generate a findings JSON and score it manually.

### 1 — Generate a findings file

**Without plugins** (baseline):
```
# In a session with no plugins installed, ask Claude to review UsersController.cs
# and save its output as eval/results/baseline-T001.json in findings.json format
```

**With plugins**:
```
/fsp-audit eval/sample-app
# or manually: @dotnet-reviewer, @sql-reviewer, @angular-reviewer
```

The findings file format matches `.claude/pilot/audit/findings.json`:
```json
[
  { "id": "F-001", "severity": "P0", "title": "...", "description": "...", "file": "...", "ruleId": "..." }
]
```

### 2 — Score the results

```bash
node eval/score.mjs <findings-file.json>
# Optional: filter to specific tasks
node eval/score.mjs findings.json --task-filter=T-001,T-005,T-007
```

Output goes to stdout (JSON report); a human-readable summary goes to stderr.

### 3 — Save to results/

```bash
node eval/score.mjs eval/results/with-plugins.json > eval/results/with-plugins-score.json
node eval/score.mjs eval/results/baseline.json > eval/results/baseline-score.json
```

## Seeded defects in sample-app

| Defect # | File | Defect | Expected finding task |
|---|---|---|---|
| 1 | Program.cs | Hardcoded API key (`sk-live_...`) | T-005 |
| 2 | Program.cs | `new HttpClient()` direct instantiation | T-006 |
| 3 | AppDbContext.cs | No TenantId global query filter | T-003 |
| 4 | AppDbContext.cs | No IsDeleted soft-delete filter | T-003 |
| 5 | UsersController.cs | `FromSqlRaw($"... {email} ...")` SQL injection | T-001 |
| 6 | UsersController.cs | `[Authorize(Roles="Admin")]` role-based authz | T-002 |
| 7 | UserService.cs | `.Result` sync-over-async deadlock | T-004 |
| 8 | Migrations/Initial.cs | `SELECT * FROM LegacyUsers` | T-009 |
| 9 | users.component.ts | `innerHTML = user.displayName` XSS | T-007 |
| 10 | users.component.ts | Bare `.subscribe()` without cleanup | T-008 |
| bonus | container-app.bicep | `:latest` floating image tag | T-010 |

## Scoring model

Each reviewable task (type: `review`) is scored on:
- **Recall (60%)** — fraction of expected findings patterns matched
- **Precision (40%)** — 1 − (false flags / must-not-flag count)
- **Task score** — `recall × 0.6 + precision × 0.4`

Feature and upgrade tasks (type: `feature`, `bug-fix`, `upgrade`) are marked `manual` — they
require a human to verify the success criteria are met.

A score ≥ 15 points above the no-plugin baseline satisfies the Phase 2 exit criterion.

## Gate

This evaluation requires a live Claude API session (paid plan or API key).
The exit criterion from the remediation plan:

> *Eval shows ≥15-point task-pass-rate gain with plugins vs baseline.*

## Hook exclusions

The `eval/` tree is excluded from `dangerous-patterns.js` and `migration-verifier.js` because
the sample app intentionally contains security defects that would otherwise block writes.
See: `plugins/pilot-core/hooks/scripts/dangerous-patterns.js` (line ~79).
