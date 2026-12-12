# FullStack Pilot — Migration Guide

This guide covers breaking changes per version and how to upgrade your projects when
they affect your installed plugins.

---

## Versioning policy

Plugins are on **0.x** versioning during the initial public phase. The contract is:

- **Patch** (`0.x.y → 0.x.y+1`): always backward-compatible — bug fixes and additive
  content only. Safe to auto-update.
- **Minor** (`0.x.0 → 0.x+1.0`): may include breaking changes. Read the `### Breaking`
  section in `CHANGELOG.md` before updating. When the note is "None", the update is safe.
- **Major** (`1.0.0+`): reserved for when the plugin schema reaches stability. The
  community will commit to a compatibility window at that point.

---

## Upgrade checklist (any version)

1. Read the `### Breaking` section of every CHANGELOG entry between your current version
   and the target version.
2. Run `/fsp-init` after upgrading pilot-core — it refreshes `stack-profile.json` and
   picks up new stack-detection rules.
3. Re-run `node scripts/validate.mjs` locally if you have any customised hook scripts.
4. Spot-check that existing `/fsp-audit` findings still resolve — skill ID renames can
   cause old `findings.json` entries to reference stale IDs.

---

## Scenario 1 — Skill ID was renamed

**When this happens:** a skill is renamed (e.g., `fsp-build-orch` → `fsp-build-orchestration`)
to meet the ≤40-char name limit or for clarity.

**How to find renames:** search the relevant CHANGELOG entry for "Renamed" or "Breaking".

**What to update:**

```bash
# Find any references to the old skill name in your project's .claude/ directory
grep -r "old-skill-name" .claude/

# Update settings.json if you have explicit skill enable/disable entries
# Example: .claude/settings.json
{
  "skills": {
    "fsp-build-orchestration": true  # was: "fsp-build-orch": true
  }
}
```

No action is needed if you invoke skills via `/fsp-*` commands or agent triggers — those
routes resolve through the `name:` frontmatter field which is what gets renamed.

---

## Scenario 2 — Command removed in favour of a skill

**What happened (pilot-core 0.30.0):** The 10 `commands/fsp-*.md` files were removed.
They were replaced by equivalent `skills/fsp-*/SKILL.md` files with `name: fsp-<verb>`
frontmatter. The `/fsp-*` invocation routes are preserved — the Skill tool resolves
both forms.

**Impact:** None for most users. If you had hardcoded a path like `commands/fsp-build.md`
in a custom hook or script, update it to `skills/fsp-build/SKILL.md`.

---

## Scenario 3 — Hook output format changed

**When this happens:** a hook script changes its `systemMessage` structure or adds/removes
JSON fields (e.g., `dangerous-patterns.js` added an `action` field).

**How to tell:** look for "hook output" or "permissionDecision" in a CHANGELOG `### Breaking`
entry.

**What to update:** if you have custom scripts that parse hook output (e.g., a CI step
that reads `.claude/last-test-run.md`), update them to the new field names. The hook
scripts themselves are updated in-place when you upgrade the plugin.

---

## Scenario 4 — `plugin.json` gained a required field

**When this happens:** a new required field is added to the `plugin.json` schema (e.g.,
`dependencies` became required for all stack plugins in 0.21.0).

**Impact:** custom plugins or forks that don't declare the field will fail `validate.mjs`.

**What to update:**
```json
// Add to your plugin's plugin.json:
{
  "dependencies": [{ "name": "pilot-core" }]
}
```

---

## Scenario 5 — stack-profile.json schema changed

**When this happens:** `/fsp-init` (stack-detection skill) writes new fields or removes
old ones.

**How to tell:** look for "stack-profile" in a CHANGELOG `### Breaking` entry.

**What to update:** re-run `/fsp-init` in every project. The file is regenerated from scratch
on each run — there is no manual merge required.

---

## Version history quick-ref

| Pilot-core version | Key breaking change |
|---|---|
| 0.30.0 | Removed `commands/fsp-*.md` — replaced by `skills/fsp-*/SKILL.md` |
| 0.21.0 | `dependencies` field became required in all stack `plugin.json` files |
| 0.16.0 | `dangerous-patterns.json` entries require explicit `action` field (absent defaults to `deny`) |
| 0.12.0 | `hooks.json` matcher changed from `*` to explicit tool name — hook groups with `"matcher": "*"` are now rejected by CI |

For full details see the `### Breaking` section in each `CHANGELOG.md` entry.
