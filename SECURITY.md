# Security Policy

## Reporting a vulnerability

Open a [GitHub Security Advisory](https://github.com/AgenticPawan/FullStack-Pilot/security/advisories/new)
rather than a public issue. Include a description of the finding, reproduction steps,
and the affected plugin and version.

We aim to acknowledge reports within 48 hours and to publish a fix or advisory within 14 days.

## What hooks do not catch

FullStack Pilot ships hook scripts that run as Claude Code `PreToolUse` and `PostToolUse`
handlers. They are code-review and delivery aids, not a security boundary. Specifically:

- **Hooks run only on Claude-initiated tool calls.** A developer running commands directly
  in the terminal is unaffected.
- **Hooks do not cover network exfiltration.** A model that constructs an outbound HTTP call
  with sensitive data will not be caught by these scripts.
- **System-prompt injection can bypass hooks.** If an attacker controls content that Claude
  reads (a file, a URL), they may instruct Claude to rephrase a blocked command to avoid
  pattern matching.
- **Hooks are advisory on Write/Edit.** The `permissionDecision: "defer"` path surfaces a
  warning but does not hard-block the write. A sufficiently determined model re-attempt
  with a different phrasing can succeed.
- **Regex patterns have limits.** The bash-guard and secret-guard scripts catch known shapes.
  Novel command spellings or encoding tricks may not be detected.

## Supported stack enforcement outside hooks

For genuine enforcement, deploy these controls outside the model:

| Layer | Control |
|---|---|
| Git | Branch protection rules; require PR review for `main` |
| Secrets | GitHub Secret Scanning; Gitleaks in CI |
| Dependencies | Dependabot; `snyk test` in CI |
| Infrastructure | Azure Policy; Defender for Cloud |
| Code | Roslyn analyzers (`dotnet build` with analyzer packages); ESLint |
| Container | Image signing; `snyk container test` |

## Supported versions

| Plugin | Supported |
|---|---|
| pilot-core | latest on `master` |
| pilot-angular | latest on `master` |
| pilot-dotnet | latest on `master` |
| pilot-sql | latest on `master` |
| pilot-azure | latest on `master` |
| pilot-rag | experimental — no security SLA |
