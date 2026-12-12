# Remediation Baseline — 2026-12-12

Recorded at the start of branch `remediation/critical-review-2026-07`.
Commit: pre-remediation-2026-12 (see git tag).

## Artifact counts

| Plugin | Skills | Agents |
|---|---|---|
| pilot-core | 44 | 13 |
| pilot-angular | 33 | 3 |
| pilot-dotnet | 60 | 3 |
| pilot-sql | 12 | 4 |
| pilot-azure | 18 | 3 |
| pilot-rag | 8 | 2 |
| **Total** | **175** | **28** |

## Hook tests

68/68 passed on `node tests/hooks/run-tests.mjs` before any remediation changes.

## Known failing tests (Phase 1 — added to this run after baseline)

The following test cases were added as *failing* tests that Phase 1 fixes must turn green:

| Test | Expected | Status at baseline |
|---|---|---|
| `git push origin main --force` (flags after remote) | DENY | PASS (bypasses current guard) |
| `git push -f origin main` (short flag) | DENY | PASS |
| `git push origin +main` (+refspec) | DENY | PASS |
| `git reset --hard HEAD~3` (with arg after) | DENY | DENY (already caught) |
| `az group delete --name rg --yes` | DENY | PASS |
| `DROP DATABASE mydb` via sqlcmd | DENY | DENY (caught by DROP TABLE rule, partial) |
| `DELETE FROM dbo.Users` (unfiltered) | DENY | DENY (caught) |
| `rm -rf /` | DENY | PASS (only warned) |
| `grep -r "DROP TABLE" .` | ALLOW | DENY (false positive) |
| JSON `"password": "hunter2"` in .env write | DENY | PASS |
| `.env` `CLIENT_SECRET=abc123def456` | DENY | PASS |

## Token estimate

Approx 4 chars/token. Descriptions + when_to_use across 175 SKILL.md files:
Run `node scripts/count-tokens.mjs` (added in Phase 3) for the precise figure.
Review estimate: ~19k tokens at current description lengths.

## Remediation scope

See: `C:\Users\pawan\.claude\plans\precious-hugging-falcon.md`
Source review: https://claude.ai/artifact/Jx9U7yMq29qKxcQ5xJo6em#95ab27e8-26e3
