---
name: fsp-implement
description: Implement the plan produced by /fsp-plan — runs implement, review, test,
  and report (Steps 5-8 of the build pipeline) on the approved PLAN.md.
when_to_use: /fsp-implement, implement plan, run plan, execute plan, start implementation,
  implement approved plan, build from plan
---

# /fsp-implement — Implement an Approved Plan

Execute the implementation pipeline (Steps 5-8) for a plan that was created and approved
by `/fsp-plan`. No spec or planning steps are re-run — the STATE.json produced by
`/fsp-plan` is the starting point.

## Arguments

- `<feature-slug>` — required; must match a directory under `.claude/pilot/builds/`
  with a `STATE.json` where `steps.plan` and `steps.gate` are both `done`
- `--max-files <n>` — optional, default 25; abort if the branch would touch more distinct
  files (passed through to the orchestrator)

## Pipeline

| Step | Actor | Output |
|------|-------|--------|
| 5 Implement | stack implementors | edits on `pilot/build-<feature>` branch, per-item verified |
| 6 Review | paired stack reviewers | findings; max 2 fix loops |
| 7 Test | fsp-qa | `.claude/pilot/builds/<feature>/QA-REPORT.md` |
| 8 Report | orchestrator | `.claude/pilot/builds/<feature>/SUMMARY.md` |

## Execution

### Step 0 — Guard checks

1. Resolve `.claude/pilot/builds/<feature-slug>/STATE.json`.
   - File absent → stop: "No plan found for `<feature-slug>`. Run `/fsp-plan <feature>` first."
2. Read `steps` from STATE.json:
   - `steps.plan !== "done"` → stop: "Plan not complete for `<feature-slug>`. Run `/fsp-plan <feature>` first."
   - `steps.gate !== "done"` → stop: "Plan not confirmed for `<feature-slug>`. Run `/fsp-plan <feature>` and approve the plan."
   - `steps.implement !== "pending"` → print the current status of all steps and stop:
     "Implementation is already `<status>` for `<feature-slug>`. Use `/fsp-build --resume <feature-slug>` to continue a failed run."

### Step 1 — Resume the pipeline

Call the `fsp-build-orchestration` skill with `--resume <feature-slug>`.

The orchestrator reads STATE.json, identifies the first `pending` step (Step 5 —
Implement), and runs Steps 5-8 in full:

- implement (stack implementors, sonnet/opus per complexity)
- review (paired stack reviewers, max 2 loops)
- test (fsp-qa + write-scope enforcement)
- report (SUMMARY.md)

Pass `--max-files <n>` through to the orchestrator when the argument is supplied.

### Step 2 — Update the plan document

After the orchestrator writes `SUMMARY.md` (or stops with a failure), locate the plan
document by globbing `.claude/pilot/plans/WI-*-<feature-slug>.md` (the WI id prefix
is unknown at this point).

If the file is found, append a "Build result" section:

```markdown
## Build result
Branch: pilot/build-<feature-slug>
QA verdict: <n>/<total> ACs — <PASS|FAIL>
Summary: .claude/pilot/builds/<feature-slug>/SUMMARY.md
```

If the file is not found (plan was created outside `/fsp-plan`), skip this step silently.

## Prerequisites

- `/fsp-plan <feature>` must have been run and the plan confirmed.
- `.claude/pilot/stack-profile.json` must exist.
- The `pilot-<stack>` plugin for each detected stack must be installed (same requirement
  as `/fsp-build`).

## Output files

| File | Purpose |
|------|---------|
| `pilot/build-<slug>` branch | Implementation branch (not auto-merged) |
| `.claude/pilot/builds/<slug>/QA-REPORT.md` | AC-id → test → pass/fail traceability |
| `.claude/pilot/builds/<slug>/SUMMARY.md` | Build summary with merge instructions |
| `.claude/pilot/plans/WI-*-<slug>.md` | Plan document updated with branch + verdict |
