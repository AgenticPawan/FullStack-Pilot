---
name: fsp-pr-review
description: Review a GitHub PR with the full-stack reviewer team, validate spec coverage,
  and post structured findings as a GitHub PR comment or review.
when_to_use: /fsp-pr-review, review PR, review pull request, PR feedback, code review,
  pull request review, review github pr, review changes
---

# /fsp-pr-review — Review a GitHub PR

Fetch a GitHub pull request, run the full-stack reviewer team across its diff, optionally
validate AC coverage against the linked spec, and post findings back to the PR. The review
is also saved locally as a gitignored document.

## Arguments

- `<PR-number | PR-URL>` — required; a GitHub PR number (integer) or full URL
- `--spec <path>` — optional; path to a `.claude/pilot/specs/*.md` file to validate AC
  coverage. If omitted, `/fsp-pr-review` auto-detects by scanning the PR title/body for
  `WI-<id>` or a DevOps URL and looking up the matching spec
- `--post` — optional; post findings to GitHub as a PR review comment. Requires `gh` CLI
  authenticated. Without this flag findings are shown in chat only
- `--post-inline` — optional; post individual findings as inline PR comments (`gh pr
  review --comment`) in addition to the summary review. Implies `--post`

## Prerequisites

- `gh` CLI installed and authenticated (`gh auth status`).
- For `--post`/`--post-inline`: the user must have write access to the repository.

## Execution

### Step 1 — Fetch the PR

```bash
gh pr view <number> --json number,title,body,baseRefName,headRefName,author,additions,deletions,changedFiles,state
gh pr diff <number>
```

Extract from the PR body:
- Any `WI-<id>` reference or Azure DevOps work-item URL → `linkedWorkItemId`
- The PR description for context

If the diff is larger than ~300 changed lines, note it in the review header as
"large diff — review depth may be limited by budget".

### Step 2 — Auto-detect the spec

If `--spec` was not passed:

1. If `linkedWorkItemId` was found, glob `.claude/pilot/specs/` for a file containing
   `WI-<linkedWorkItemId>` in its name or content. Use the first match.
2. If no work-item reference is found, check for a spec whose `feature-slug` appears in
   the PR's branch name (`pilot/build-<slug>` → slug match). Use the first match.
3. If no spec is found, skip spec validation and note "No linked spec found — AC
   coverage check skipped" in the review.

### Step 3 — Full-stack review

Invoke `@fullstack-reviewer` with:
- The diff output from Step 1
- The PLAN.md path if `.claude/pilot/builds/<slug>/PLAN.md` exists (so findings map to
  work items)

The reviewer classifies the diff by layer, delegates to specialists, checks the
cross-layer seam, and returns a structured report (see `fullstack-reviewer` agent for
the report format).

### Step 4 — Spec validation (when a spec was found)

Load the `spec-validation` skill with the spec path and the PR diff. It returns an
AC-coverage table (Implemented / Partial / Missing / Scope Creep per AC-n).

### Step 5 — Write the local review document

Write `.claude/pilot/reviews/PR-<number>-review.md`:

```markdown
# PR Review: #<number> — <PR title>
Date: <iso> | Branch: <head> → <base> | Author: <author>
Linked work item: WI-<id> (or "none detected")
Spec: <path> (or "none")

## Full-Stack Review
<fullstack-reviewer report verbatim>

## Spec Coverage
<spec-validation report (or "No linked spec — skipped")>

## Verdict
Blocking findings: <N critical> | Advisory: <N warnings> | AC coverage: <N>/<total> (<PASS|PARTIAL|MISSING>)
Recommendation: <Approve | Request changes | Needs spec update>
```

Ensure `.claude/pilot/` is in `.gitignore` (same check as `/fsp-plan`).

### Step 6 — Post to GitHub (only when `--post` or `--post-inline` is passed)

**Summary review comment** (`--post`):

```bash
gh pr review <number> --comment --body "$(cat .claude/pilot/reviews/PR-<number>-review.md)"
```

The body is the full review document. Truncate to 65 000 chars if the diff was large
(GitHub comment limit); append "Full review → `.claude/pilot/reviews/PR-<number>-review.md`".

**Inline comments** (`--post-inline`):

For each finding that cites a specific `file:line`, post an individual inline review
comment:

```bash
gh api repos/:owner/:repo/pulls/<number>/comments \
  --method POST \
  --field body="<finding text>" \
  --field commit_id="<head SHA from gh pr view>" \
  --field path="<file>" \
  --field line=<line>
```

Retrieve `commit_id` from:
```bash
gh pr view <number> --json headRefOid --jq '.headRefOid'
```

Post at most **10 inline comments** per run to avoid flooding the PR; if more findings
exist, include the remainder in the summary comment and note the cap.

**Never** approve or request-changes (`gh pr review --approve` / `--request-changes`)
automatically — that is a human decision. Only post informational comments.

### Step 7 — Print a summary in chat

```
PR #<number> reviewed.
Review doc    → .claude/pilot/reviews/PR-<number>-review.md  (gitignored)
Findings      → <N> critical, <N> warnings, <N> advisory
AC coverage   → <N>/<total> (spec: <path> | none)
GitHub        → <posted as comment #<id> | not posted (run with --post to post)>

Recommendation: <Approve | Request changes | Needs spec update>
```

## Output files

| File | Purpose |
|------|---------|
| `.claude/pilot/reviews/PR-<number>-review.md` | Local review document (gitignored) |
| GitHub PR comment | Posted only with `--post` / `--post-inline` |
