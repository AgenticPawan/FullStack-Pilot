# FullStack Pilot — Project Governance

## Project scope

FullStack Pilot governs **Angular + ASP.NET Core + SQL Server + Azure** projects using
Claude Code. This is the core scope and the area where the governance skills are deepest.

**Core scope:** Angular (v15–20+), C# / .NET 8+, SQL Server / Azure SQL, EF Core, Azure /
Bicep, GitHub Actions for Azure deployments.

**Stack expansions (pilot-react, pilot-aws):** React / Next.js and AWS governance are
provided as optional plugins at `0.1.0` maturity. They follow the same skill, agent, and
hook conventions as the core plugins but have fewer skills and less battle-testing. Treat
them as a solid starting point, not a complete governance set.

**Outside the roadmap:** Vue, Svelte, Node.js (server), Postgres, MySQL, GCP, and other
stacks. Governance for these belongs in separate marketplace entries.

---

## Decision model

The project is currently **BDFL** (Benevolent Dictator For Life): @AgenticPawan makes
final decisions on plugin schema changes, skill ID namespaces, CI requirements, and
breaking changes. This is honest — it reflects the current maintenance reality.

**Path to multi-maintainer:** any contributor who ships 3+ merged PRs across different
areas of the codebase and responds reliably to review comments can request maintainer
status. Criteria:

1. At least 3 merged PRs with no major post-merge regressions
2. Demonstrates familiarity with the CI contract (`validate.mjs`, hook test patterns)
3. Can review a skill SKILL.md against the content standards (BAD/GOOD pairs, standard IDs,
   ≤1024 char frontmatter, ≤400 line body)
4. Availability to review PRs within 7 business days

Maintainer request: open an issue with title `[Maintainer request] <your GitHub handle>`.

---

## RFC process (breaking changes)

A change is **breaking** if it:
- Renames or removes a skill `name:` frontmatter value
- Changes the hook output format (`permissionDecision`, `systemMessage` fields)
- Adds a required field to `plugin.json`
- Renames or removes a command (`/fsp-*` route)
- Changes the `findings.json` schema

**Process:**
1. Open a GitHub issue with label `type: RFC` and prefix `[RFC]` in the title
2. Describe the change, the reason, the migration path, and which installed plugins/projects
   would be affected
3. 2-week comment window; comments from active users carry weight
4. Decision logged in a new ADR under `plugins/pilot-core/knowledge/decisions/ADR-NNN.md`
5. Breaking change section added to `CHANGELOG.md` for the release that ships it

Minor improvements (new skills, new standard IDs within an existing skill, hook bug fixes)
do not require an RFC — a standard PR is sufficient.

---

## Co-maintainers welcome

FullStack Pilot has a single maintainer. This is the top risk for enterprise adoption.
If you work on Microsoft full-stack projects and have opinions about Angular/NET/SQL/Azure
governance, contributions are welcome.

**What needs the most help:**

- SQL Server skills: temporal tables, Query Store, columnstore, HADR — DBA expertise wanted
- Azure skills: advanced networking (hub-spoke, NSG/UDR), Azure Policy, Defender posture
- Eval harness: expanding the eval/sample-app seeded defects and writing a Playwright e2e runner
- Documentation: translating complex governance rules into clear BAD/GOOD examples

Open an issue or start a discussion to claim a work item before writing code.

---

## Code of conduct

This project follows the [Contributor Covenant v2.1](https://www.contributor-covenant.org/version/2/1/code_of_conduct/).
Report conduct issues to the maintainer via GitHub private message.
