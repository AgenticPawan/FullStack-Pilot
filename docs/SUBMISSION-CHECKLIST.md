# FullStack Pilot — Marketplace Submission Checklist

This document tracks the 1.0 exit criteria for the Phase 6 marketplace submission.
Human tasks are marked `[human]`; automated tasks are marked `[auto]`.

## Pre-submission technical gates

| # | Gate | Status | Evidence |
|---|---|---|---|
| T1 | 100% known bypass cases have passing regression tests | ✅ done | 96/96 hook tests; 20 bash-guard bypass cases |
| T2 | All CI checks pass on `remediation/critical-review-2026-07` | ✅ done | `node scripts/validate.mjs` exits 0 |
| T3 | Token budget: default-on skills < 32,000 chars | ✅ done | 26,283 chars (≈6,571 tokens) |
| T4 | findings.json has a JSON Schema and validate.mjs enforces it | ✅ done | `schemas/findings.v1.json` |
| T5 | Artifact counts in README match file tree | ✅ done | `scripts/count-artifacts.mjs --check` |
| T6 | GitHub Actions pinned to commit SHAs | ✅ done | `validate.yml` uses SHA refs |
| T7 | SECURITY.md documents threat model | ✅ done | "What hooks do not catch" section |
| T8 | README has explicit Limits section | ✅ done | Phase 6 addition |

## Eval gates (require live API access — human tasks)

| # | Gate | Status | Notes |
|---|---|---|---|
| E1 | Baseline (no plugins) established against `eval/sample-app/` | `[human]` | Run `/fsp-audit` or manual review, save as `eval/results/baseline.json` |
| E2 | With-plugins score established | `[human]` | Run `/fsp-audit eval/sample-app`, score with `node eval/score.mjs` |
| E3 | ≥15-point recall gain confirmed | `[human]` | Compare E2 − E1 overall_score; must be ≥ 15 |

## Beta testing gates (human tasks)

| # | Gate | Status | Notes |
|---|---|---|---|
| B1 | 5 external beta testers recruited | `[human]` | Post in relevant Slack/Discord communities |
| B2 | Feedback logged in `docs/beta-feedback.md` | `[human]` | Log disabled hooks and false-blocks per tester |
| B3 | 3 of 5 testers still active after 2 weeks | `[human]` | Confirm before submission |

## Submission steps (human tasks)

| # | Step | Status | Notes |
|---|---|---|---|
| S1 | Merge `remediation/critical-review-2026-07` → `master` | `[human]` | PR after all gates pass |
| S2 | Tag the release `v1.0.0` on master | `[human]` | `git tag v1.0.0 && git push origin v1.0.0` |
| S3 | Submit `pilot-core` via Claude Code plugin submission | `[human]` | Follow https://code.claude.com/docs/en/plugin-marketplaces.md |
| S4 | Submit `pilot-dotnet` (second submission, after pilot-core approved) | `[human]` | Stack plugins depend on pilot-core being available |
| S5 | Respond to reviewer holds on pinned `npx` launchers | `[human]` | Expected; have pinned SHA ready |

## Known risks and mitigations

- **Reviewer holds on floating npm install**: The `plugin validate --strict` step in CI flags this.
  Response: pin to a specific `@anthropic-ai/claude-code@X.Y.Z` once the CLI has stable release tags.
- **pilot-rag defaultEnabled=false**: Intentional; `/fsp-rag-init` is the activation path. Confirm
  with reviewers that opt-in plugins are supported.
- **eval/ requires paid API**: Document clearly in submission that the eval gate is a goal measured
  by the maintainer, not a CI check that runs on every PR.
