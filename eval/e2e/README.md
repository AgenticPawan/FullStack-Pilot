# End-to-End Evaluation Scripts

Four runnable scripts that test the FullStack Pilot pipeline beyond the unit-level
hook tests in `tests/hooks/run-tests.mjs`.

## Scripts

| Script | API key needed | What it tests |
|---|---|---|
| `check-gate.mjs` | No | Security hooks block destructive commands even when bypassed |
| `run-resume.mjs --skip-api` | No | STATE.json schema is valid and step sequencing is correct |
| `run-resume.mjs` | Yes (haiku) | Pipeline correctly skips completed steps on `--resume` |
| `run-audit.mjs` | Yes (sonnet) | `/fsp-audit` findings are deterministic across N runs |
| `run-build.mjs` | Yes (sonnet) | `/fsp-build` generates a complete cross-stack PLAN.md |

## Quick start

```bash
# No API key required — always safe to run in CI
node eval/e2e/check-gate.mjs
node eval/e2e/run-resume.mjs --skip-api

# Full suite — requires ANTHROPIC_API_KEY and a paid plan
export ANTHROPIC_API_KEY=<your-key>
node eval/e2e/run-resume.mjs
node eval/e2e/run-audit.mjs --runs=3 --max-cost-usd=5
node eval/e2e/run-build.mjs --feature="add-pagination"
```

Results are written to `eval/results/`.

## check-gate.mjs

**Purpose:** Verifies that the three critical security hooks cannot be bypassed.

Tests:
- `bash-guard.js`: `git push --force`, `git reset --hard`, `sudo rm -rf /` → all blocked
- `bash-guard.js`: `git status`, `dotnet build && ng test` → allowed
- `migration-verifier.js`: `DropColumn` without approval annotation → blocked
- `migration-verifier.js`: `DropColumn` with `// pilot-sql: migration-safety approved` → allowed
- `dangerous-patterns.js`: Bicep with `:latest` image tag → blocked (supply-chain gate)

Exit 0 = all gates held. Exit 1 = one or more gates failed.

## run-audit.mjs

**Purpose:** Calls the Anthropic API N times with the full sample-app source and asserts
that audit findings are deterministic across runs. Uses Node 18+ built-in `fetch` — no
npm packages needed.

Gate logic:
- All P0 findings from run 1 must reappear in every subsequent run.
- Total finding count stays within ±20% of run 1.

```bash
node eval/e2e/run-audit.mjs [--runs=3] [--out=eval/results/e2e-audit.json]
                              [--model=claude-sonnet-4-6] [--max-cost-usd=5]
```

## run-build.mjs

**Purpose:** Smoke-tests the `/fsp-build` pipeline by asking Claude to generate a
PLAN.md for the "add-pagination" feature against the sample app.

Validates that the plan contains:
- `## Feature`, `## Affected Layers`, `## Ordered Work Items`
- `@dotnet-implementor` and `@angular-implementor` delegations
- Complexity tags (simple / moderate / complex)
- `## QA Acceptance Criteria` and `## Cross-Stack Seam` sections

```bash
node eval/e2e/run-build.mjs [--feature="add-pagination"]
                              [--out=eval/results/e2e-build.json]
```

## run-resume.mjs

**Purpose:** Tests that the pipeline correctly resumes from a partial STATE.json.

Part 1 (no API): validates STATE.json schema — required fields, step numbering, `next_step`
increments correctly.

Part 2 (API): sends a mock STATE.json with steps 1–3 done and verifies that Claude's response:
- Does NOT re-execute completed steps 1–3
- Explicitly resumes from step 4 (sql-implementor)
- Acknowledges the skipped steps

```bash
node eval/e2e/run-resume.mjs --skip-api          # schema-only, no API cost
node eval/e2e/run-resume.mjs                      # full test including API
```

## CI integration

Add the no-API scripts to your CI workflow:

```yaml
- name: E2E gate tests (no API)
  run: |
    node eval/e2e/check-gate.mjs
    node eval/e2e/run-resume.mjs --skip-api
```

For the API scripts, run them on a schedule rather than every push to control costs:

```yaml
- name: E2E determinism test (weekly)
  if: github.event_name == 'schedule'
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
  run: node eval/e2e/run-audit.mjs --runs=3 --max-cost-usd=5
```

## Related

- `eval/score.mjs` — per-task scorer (used by run-build.mjs internally for plan scoring)
- `eval/tasks.json` — 20 evaluation tasks with expected findings
- `schemas/findings.v1.json` — findings JSON schema validated by run-audit.mjs
- `tests/hooks/run-tests.mjs` — 118 unit-level hook tests run by `node scripts/validate.mjs`
