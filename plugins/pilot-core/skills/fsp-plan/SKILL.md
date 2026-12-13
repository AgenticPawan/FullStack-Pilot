---
name: fsp-plan
description: Ingest an Azure DevOps work item or problem statement, run analyst+scout+architect,
  write a gitignored plan document named WI-<id>-<slug>.md, and stop for human review — no code is written.
when_to_use: /fsp-plan, plan feature, planning, devops work item, ingest ticket, create plan,
  spec and plan only, plan before implement
---

# /fsp-plan — Plan a Feature Without Writing Code

Produce a reviewable implementation plan for a feature described by an Azure DevOps work
item, a free-text problem statement, or an existing spec file. No product code is written.
The plan is recorded as a gitignored document for team review; `/fsp-implement` picks it
up when the team is ready to build.

## Arguments

- `<devops-url | work-item-id | "free text" | spec-path>` — required
- `--scope <area>` — optional; narrows the scout step to a specific feature area

## Pipeline

| Step | Actor | Output |
|------|-------|--------|
| 0 Ingest | /fsp-plan | work-item structured block (DevOps path only) |
| 1 Specify | fsp-analyst | `.claude/pilot/specs/<feature>.md` |
| 2 Scout | fsp-scout | `.claude/pilot/context/*.md` briefs |
| 3 Plan | fsp-architect | `.claude/pilot/builds/<feature>/PLAN.md` |
| 4 Gate | user | plan confirmed; STATE.json written |
| — Write plan doc | /fsp-plan | `.claude/pilot/plans/WI-<id>-<feature>.md` (gitignored) |

## Execution

### Step 0 — DevOps ingestion

**Run only when the input looks like a DevOps work item URL or bare integer ID.**

Detect a DevOps URL by matching `dev.azure.com` in the string, or by the input being
a bare integer. If matched:

1. Extract `<id>` from the URL path (`_workitems/edit/<id>`) or treat the bare integer
   as the ID. Record it as `workItemId`.
2. Check whether an `mcp__azure_devops` or compatible MCP tool is listed and available.
   If `devops_org` and `devops_project` userConfig values are set
   (`CLAUDE_PLUGIN_OPTION_DEVOPS_ORG` and `CLAUDE_PLUGIN_OPTION_DEVOPS_PROJECT`), use
   them to construct the full URL for a bare ID: `https://dev.azure.com/<org>/<project>/_workitems/edit/<id>`.
3. **MCP path**: call the MCP tool with the work-item ID/URL. Extract: title,
   description (HTML or plain text), acceptance criteria (if present as a field or
   embedded section), story points, and area path. Format as a structured block.
4. **Paste fallback** (MCP unavailable): print exactly:
   ```
   No Azure DevOps MCP server detected. Please paste the work item body below
   (title, description, acceptance criteria — plain text or HTML accepted).
   Type END on a new line when done.
   ```
   Wait for the user's paste. Parse title, description, and acceptance criteria from
   the pasted content.
5. Verify at minimum: a non-empty title and at least one description sentence are
   present. If not, ask one focused follow-up question.

**Free-text or spec-path input**: skip Step 0. Set `workItemId = 0`.

### Steps 1-4 — Spec, Scout, Plan, Gate

Run the `fsp-build-orchestration` skill now, following **Step 0 through Step 4 only**.

- For Step 1 (fsp-analyst): pass the ingested work-item block (or the user's free text)
  as the feature ask. If a spec path was given as input, skip Step 1 as the orchestrator
  would (mark `specify: skipped`).
- For Step 2 (fsp-scout): pass `--scope` if the argument was supplied.
- For Step 3 (fsp-architect Plan mode): proceed as normal.
- For Step 4 (gate): present the plan summary and ask for confirmation.
- **After the user confirms (or exits with a declined gate), STOP. Do not proceed to
  Steps 5–8.** Record the confirmed steps in STATE.json.

### After Step 4 — Write the plan document

Write `.claude/pilot/plans/WI-<workItemId>-<feature-slug>.md`:

```markdown
# Plan: <feature name>  (WI-<workItemId>)
Date: <iso> | Spec: .claude/pilot/specs/<slug>.md | Branch: (pending — created at /fsp-implement)

## Work item
<title, description, and acceptance criteria extracted from DevOps or entered by user>

## Implementation plan
<work-item table copied from PLAN.md: ID | Title | Owner | Complexity | Gate>

## Next step
/fsp-implement <feature-slug>
```

For free-text inputs, the "Work item" section contains the user's original text.

### After writing the plan — Git-ignore step

Read the project's `.gitignore` (at `PROJECT_ROOT/.gitignore`).

- If neither `.claude/` nor `.claude/pilot/` appears as a line, **append** the
  following block (never overwrite existing content):
  ```
  # FullStack Pilot pipeline artifacts (local only)
  .claude/pilot/
  ```
- If `.gitignore` does not exist, create it with only the block above.

### Final chat output

```
Plan ready. Branch will be created at implementation time.
Work item plan → .claude/pilot/plans/WI-<id>-<feature-slug>.md  (gitignored)
Spec           → .claude/pilot/specs/<feature>.md
State          → .claude/pilot/builds/<feature>/STATE.json

To implement: /fsp-implement <feature-slug>
```

## Prerequisites

- `.claude/pilot/stack-profile.json` must exist — run `/fsp-init` first if absent.
- Working tree must be clean (the orchestrator checks in Step 0 of fsp-build-orchestration).

## Output files

| File | Purpose |
|------|---------|
| `.claude/pilot/plans/WI-<id>-<slug>.md` | Human-readable plan document (gitignored) |
| `.claude/pilot/specs/<slug>.md` | BA spec — input to architect and QA |
| `.claude/pilot/builds/<slug>/PLAN.md` | Architect's ordered work-item plan |
| `.claude/pilot/builds/<slug>/STATE.json` | Pipeline state for `/fsp-implement --resume` |
