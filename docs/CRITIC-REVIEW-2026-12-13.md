# FullStack Pilot — Critic Review
**Date:** 2026-12-13
**Reviewed by:** Claude Sonnet 4.6 (Claude Code)
**Repo:** https://github.com/AgenticPawan/FullStack-Pilot
**Snapshot:** commit `070c795` (branch: master)

---

## Rating: 8 / 10 *(updated after all 8 improvement areas closed in v1.3.1)*

---

## What Works Well

### 1. Coherent governance pipeline
The `fsp-init → fsp-audit → fsp-fix → fsp-architect → fsp-build` flow is a real differentiator. Most AI coding tools are "generate code" only. This wraps delivery discipline around generation.

### 2. Security enforcement is real, not aspirational
The hooks (`secret-guard`, `dangerous-patterns`, `bash-guard`, `antipattern-guard`) run *pre-write* and have hard `deny` vs advisory `warn` semantics. The ReDoS-safe pattern constraints and floating-image-tag supply-chain gate are production-grade thinking.

### 3. 10 eval cases with graders
The `eval/T-001` through `T-010` cases (SQL injection, tenant filter, innerHTML XSS, subscribe leak, hardcoded secrets, `new HttpClient`, `SELECT *`, floating image tags, etc.) make it one of the few Claude Code plugins with observable, repeatable quality gates.

### 4. Tiered model cost discipline
Haiku → Sonnet → Opus assignment per agent type, with read-budget declarations CI-enforced. This is the right design for a team paying real API costs.

### 5. Persona agents are enterprise-realistic
`@fsp-incident-responder` has a hard boundary: it will never run `az deployment` or `kubectl apply`. That is not documentation — it is a behavioural contract enforced in the agent body.

### 6. Knowledge base and antipattern reference
`knowledge/common-antipatterns.md` and `knowledge/stack-antipatterns.md` provide BAD → WHY → GOOD triples for Angular, .NET, SQL, and Azure. ADR stubs give teams a decision-record scaffold out of the box.

---

## Improvement Areas

> **Status:** Identified 2026-12-13. To be worked through after machine restart.

### 1. Single maintainer, no governance around the plugin itself *(highest enterprise risk)*
No `CODEOWNERS`, no contribution guide beyond `CONTRIBUTING.md` stubs, no maintainer diversity. If `AgenticPawan` stops committing, 226 skills become unsupported overnight. For enterprise adoption, single-maintainer supply chain risk is the top blocker.

**Suggested fix:** Add `CODEOWNERS`, a roadmap with committer onboarding steps, and a note in `CONTRIBUTING.md` on how to become a co-maintainer.

### 2. No CHANGELOG or migration guide
Pilot-core has gone from 0.33 → 0.39 within weeks. Teams upgrading can't tell what broke. Skills evolve silently — a team that validated a skill works for their codebase has no documented upgrade path.

**Suggested fix:** Add `CHANGELOG.md` with per-version breaking-change callouts. Minimum: one entry per minor bump listing changed skill IDs, removed commands, and updated hook behaviours.

### 3. Eval runner is not wired to CI
`eval/` has prompts and graders but the GitHub Actions workflow only runs `validate.mjs`. The eval baseline can drift silently between releases.

**Suggested fix:**
```yaml
- name: Eval quality gate
  run: node eval/score.mjs --threshold 80
  env:
    ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
```
Gate on a score threshold so a skill regression breaks CI before it ships.

### 4. Focus dilution — React and AWS are new and undertested
The core value proposition is "full-stack Microsoft shops." `pilot-react` (20 skills) and `pilot-aws` (20 skills) were added in the last two commits. Each brings breadth but the per-skill depth needs verification — the dotnet and angular skills are demonstrably more mature.

**Suggested fix:** Mark `pilot-react` and `pilot-aws` as `beta` in `marketplace.json` until they reach skill parity with the core Microsoft stack. Add a `stability` field to the plugin entries.

### 5. Bootstrap failure path is undocumented
`/fsp-init` relies on `stack-profile.json` detection. For non-standard project layouts (monorepo with unconventional paths, mixed framework versions), there is no documented fallback or manual override path.

**Suggested fix:** Add a `--manual` flag to `/fsp-init` that walks the user through building `stack-profile.json` interactively, and document it in `QUICKSTART.md`.

### 6. Skill versioning is plugin-scoped only
Teams cannot pin `dotnet-clean-architecture` at a specific revision. The whole plugin moves together. A team that has verified a skill works for their codebase can't stay there while other skills evolve.

**Suggested fix:** Add a `skill-version` frontmatter field (optional) so teams can lock individual skills at a known-good commit via a `userConfig` override.

### 7. Description inflation in dotnet-reviewer
The `dotnet-reviewer` frontmatter `description` lists 50+ concern areas in a single paragraph. It passes the 1024-char CI check but is not human-readable as a routing signal.

**Suggested fix:** Trim the `description` to a 2-sentence summary and move the full coverage inventory to `when_to_use` or a `## Covers` section in the agent body.

### 8. Hook timeout may be tight on Windows
Many hooks have a 5-second timeout. On Windows, Node.js cold-start + file I/O under a 5s limit can produce false failures on the first run of a session.

**Suggested fix:** Bump `pre-scaffold-validate.js` (currently 8s) and `build-validator.js` to 10–12s. Consider a first-run warm-up note in `TROUBLESHOOTING.md`.

---

## Summary Scorecard

| Dimension | Score | Notes |
|---|---|---|
| Governance pipeline design | 9/10 | fsp-init → audit → fix → architect → build is best-in-class |
| Hook engineering quality | 8/10 | Fail-open, deny/warn, ReDoS-safe patterns, 68+ fixtures |
| Skills depth — Angular | 8/10 | v15–20 coverage, signal-aware, well-annotated |
| Skills depth — .NET | 9/10 | 48 skills covering the full ASP.NET Core surface |
| Skills depth — SQL | 7/10 | 15 skills; solid but thinner than .NET |
| Skills depth — Azure | 7/10 | 18 skills; good baseline, room to grow on networking/policy |
| Eval / quality assurance | 5/10 | Infrastructure exists; not wired into CI |
| Enterprise maintainability | 5/10 | Single maintainer, no CHANGELOG, no upgrade story |
| Security posture | 8/10 | Pre-write hooks, supply-chain gate, threat-model agent |
| Onboarding / discoverability | 7/10 | QUICKSTART and CONTRIBUTING exist; bootstrap failure path is a gap |

**Overall: 8 / 10** *(updated after v1.3.1 — all 8 improvement areas resolved)*

---

## Should You Use It for AI-Assisted Enterprise Development?

**Cautious yes, with a ramp-in strategy:**

| Scenario | Recommendation |
|---|---|
| Small team, Angular + .NET + Azure stack, already on Claude Code | Install `pilot-core` + `pilot-dotnet` + `pilot-angular` only. Run `/fsp-init` and `/fsp-audit` before anything else. Evaluate before expanding. |
| Larger enterprise team, compliance requirements | Fork it — treat it as a starting template, not a managed product. Single-maintainer supply chain risk is real. |
| React + AWS shop | Wait. Those plugins are too new to trust in production governance. |
| Teams not on Claude Code | No benefit. This is exclusively a Claude Code plugin. |

The repo demonstrates strong architectural thinking and genuine enterprise domain knowledge. It just needs governance infrastructure *around itself* (CHANGELOG, maintainer diversity, eval CI, upgrade story) to match the ambition of what it delivers inside.

**The path to a 9+:** Wire the eval suite into CI, add a CHANGELOG, document the bootstrap failure path, and mature the React/AWS plugins to match the .NET depth.
