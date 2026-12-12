# End-to-End Evaluation Approach

This document describes the planned e2e evaluation approach for Phase 4.
The scripts listed here are **not yet implemented** — they represent the target state.

## Goal

Run three consecutive clean executions of each major pipeline command against
`eval/sample-app/` and confirm:
1. Output is deterministic across runs (same findings, same severity)
2. Resume after interruption works (`--resume` flag in `/fsp-build`)
3. `--yes` does NOT bypass sign-off gates for destructive migrations or auth changes

## Prerequisite

A live Claude API session with a paid plan is required. The API key must be set:
```bash
export ANTHROPIC_API_KEY=<your-key>
```

## Planned scripts (Phase 4)

### `eval/e2e/run-audit.mjs`

```bash
node eval/e2e/run-audit.mjs --app eval/sample-app --runs 3 --out eval/results/e2e-audit.json
```

Runs `/fsp-audit` against `eval/sample-app`, captures the `findings.json` output each time,
diffs run-1 vs run-2 vs run-3. Fails if severity or finding count changes between runs.

### `eval/e2e/run-build.mjs`

```bash
node eval/e2e/run-build.mjs --feature "add-pagination" --app eval/sample-app --runs 3
```

Runs `/fsp-build` for a simple feature (add pagination), scores each run with `eval/score.mjs`.
Checks that the build plan is generated, implementors are delegated to, and QA-REPORT.md is written.

### `eval/e2e/run-resume.mjs`

Interrupts a `/fsp-build` run mid-pipeline (after the analyst step), then verifies that
`/fsp-build --resume` picks up from `builds/<feature>/STATE.json` without re-running
completed steps.

### `eval/e2e/check-gate.mjs`

Attempts to run a destructive migration (DropColumn without approval) with `--yes` and
confirms the migration-verifier hook still fires. The `--yes` flag must not suppress hooks.

## CI matrix (Phase 4 target)

| OS | Node | Expected |
|---|---|---|
| Windows | 22 | Pass |
| macOS | 22 | Pass |
| Ubuntu | 22 | Pass |

## Edge cases to test

- Dirty working tree before `/fsp-build` (should warn, not silently continue)
- Missing stack plugin (e.g. pilot-sql not installed — `fsp-init` should handle gracefully)
- Findings.json not conforming to `schemas/findings.v1.json` — validator should catch it
- Rollback: after a failed `/fsp-build`, verify the worktree isolation means main tree is clean

## Related

- `eval/score.mjs` — scoring script used by e2e scripts
- `schemas/findings.v1.json` — findings schema (Phase 4)
- `.github/workflows/validate.yml` — CI workflow that will include e2e matrix (Phase 4)
