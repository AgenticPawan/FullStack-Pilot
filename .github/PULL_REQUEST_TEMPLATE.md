## Summary

<!-- One paragraph: what does this PR add/fix/change and why? -->

## Type of change

- [ ] New skill (`plugins/<stack>/skills/<name>/SKILL.md`)
- [ ] New agent (`plugins/<stack>/agents/<name>.md`)
- [ ] Hook script change (`plugins/<stack>/hooks/scripts/`)
- [ ] CI / validator change (`scripts/`, `.github/workflows/`)
- [ ] Documentation only (`docs/`, `README.md`, `CHANGELOG.md`)
- [ ] Bug fix
- [ ] Breaking change (adds `### Breaking` section to `CHANGELOG.md`)

## Checklist

### Every PR
- [ ] `node scripts/validate.mjs` exits 0 locally
- [ ] `node scripts/count-tokens.mjs --budget-check --default-only` passes (if adding skills to default-on plugins)
- [ ] `node scripts/count-artifacts.mjs --check` passes (if adding skills/agents)
- [ ] `CHANGELOG.md` updated with an entry under the correct plugin version

### Skill PRs
- [ ] SKILL.md frontmatter: `name`, `description`, `when_to_use` present
- [ ] Combined `description` + `when_to_use` ≤ 1024 chars
- [ ] Body ≤ 400 lines
- [ ] At least one BAD/GOOD code pair present
- [ ] Every rule cites a standard ID (e.g., `DOTNET-AUTH-001`, `SQL-MT-002`)

### Hook script PRs
- [ ] New or changed behaviour has a test fixture in `tests/hooks/run-tests.mjs`
- [ ] Hook passes the existing 118+ tests (run `node tests/hooks/run-tests.mjs`)
- [ ] Script does not use `"matcher": "*"` — explicit tool name required
- [ ] New deny patterns are security-grade; style opinions use `warn`

### Agent PRs
- [ ] Reviewer/support agents declare `disallowedTools: Write, Edit` in frontmatter
- [ ] Implementor agents include the four-step verification contract and "pre-existing red" language
- [ ] Model tier correct: haiku=scout, sonnet=reviewer/support/analyst/qa, opus=architect

### Breaking change PRs
- [ ] `### Breaking` section added to the relevant `CHANGELOG.md` version block
- [ ] Migration step documented in `docs/MIGRATION.md`
- [ ] RFC issue linked (if the change required the RFC process per `docs/GOVERNANCE.md`)

## Related issues

<!-- Closes #NNN -->
