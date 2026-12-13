---
name: fsp-playwright
description: Generate a Playwright E2E test suite from a spec or work item — one describe
  per user story, one test per AC, shared auth fixture, page-object per feature page.
when_to_use: /fsp-playwright, playwright tests, e2e tests, end-to-end tests, acceptance
  tests, playwright spec, generate e2e, create playwright suite
---

# /fsp-playwright — Generate a Playwright E2E Test Suite

Create a Playwright end-to-end test suite from the acceptance criteria in a spec produced
by `/fsp-plan`. Tests are written to the project's configured `testDir` and are committed
to source control (they are product assets, not pipeline artifacts). The suite traces every
`AC-n` to a named test so coverage is auditable.

## Arguments

- `<feature-slug | WI-id | spec-path>` — required
  - feature-slug: matches `.claude/pilot/specs/<slug>.md`
  - WI-id: glob `.claude/pilot/specs/` for a spec whose filename contains `WI-<id>` or whose content references the ID
  - spec-path: explicit path to any spec `.md` file
- `--base-url <url>` — optional, default `http://localhost:4200` (Angular dev server)
- `--api-url <url>` — optional, default `http://localhost:5001` (ASP.NET Core dev server)

## Prerequisites

- A spec at `.claude/pilot/specs/<slug>.md` (produced by `/fsp-plan` or `/fsp-build`).
- `playwright.config.ts` or `playwright.config.js` somewhere in the project. If absent,
  ask the user to run `npx playwright init` first (do not silently scaffold it — the
  config choice affects the whole project, not just this feature).

## Execution

### Step 1 — Resolve the spec and work-item ID

1. Locate the spec using the input (feature-slug / WI-id / path).
2. Extract from the spec: feature name, `workItemId` (`WI-<id>` from title or filename,
   default `0`), every `US-n` user story, every `AC-n` acceptance criterion, and the
   "Affected layers" section.
3. If `.claude/pilot/builds/<slug>/PLAN.md` exists, read it to get the list of product
   files that were changed — these inform which pages/endpoints to target.
4. If `.claude/pilot/builds/<slug>/QA-REPORT.md` exists, read it to skip ACs that are
   already covered by unit/integration tests (note them as "covered at unit level" rather
   than duplicating).

### Step 2 — Discover Playwright config

Read `playwright.config.ts` (or `.js`). Extract:
- `testDir` — where to write the new spec file
- `use.baseURL` — override `--base-url` if set in config (command argument wins)
- `use.storageState` or `globalSetup` — indicates whether a shared auth fixture already
  exists

### Step 3 — Write the auth fixture (once per project)

If no shared auth fixture exists (no `<testDir>/fixtures/auth.ts` or `<testDir>/global-setup.ts`
with a login flow):

Create `<testDir>/fixtures/auth.ts`:

```typescript
import { test as base, expect } from '@playwright/test';

type AuthFixtures = { authenticatedPage: Page };

export const test = base.extend<AuthFixtures>({
  authenticatedPage: async ({ page }, use) => {
    await page.goto(process.env.BASE_URL ?? 'http://localhost:4200');
    await page.getByLabel(/email/i).fill(process.env.E2E_USERNAME ?? 'test@example.com');
    await page.getByLabel(/password/i).fill(process.env.E2E_PASSWORD ?? 'Test1234!');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/login/);
    await use(page);
  },
});
export { expect } from '@playwright/test';
```

If the project uses MSAL/Azure AD, replace the form-fill with a bearer-token injection
(`page.addInitScript`) and document the `E2E_ACCESS_TOKEN` env var instead.

### Step 4 — Write the feature spec file

Write `<testDir>/WI-<workItemId>-<feature-slug>.spec.ts`:

```typescript
import { test, expect } from './fixtures/auth';  // or '@playwright/test' if no auth needed

/**
 * E2E suite for: <feature name>  (WI-<workItemId>)
 * Spec: .claude/pilot/specs/<slug>.md
 */

// US-1: <user story title>
test.describe('<US-1 title>', () => {

  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.goto('<route derived from spec>');
  });

  // AC-1: <criterion text (abbreviated)>
  test('AC-1: <criterion text>', async ({ authenticatedPage: page }) => {
    // Arrange
    // <set up initial state from AC Given clause>

    // Act
    // <trigger the When clause>
    await page.getByRole('<role>', { name: /<label>/i }).<action>();

    // Assert
    // <verify the Then clause>
    await expect(page.getByRole('<role>', { name: /<expected>/i })).toBeVisible();
  });

  // ... one test per AC in this user story ...
});

// US-2: <user story title>
test.describe('<US-2 title>', () => {
  // ...
});
```

**Rules for test generation:**
- Queries MUST use accessible roles (`getByRole`, `getByLabel`, `getByPlaceholder`)
  — never CSS selectors or test-IDs unless the app doesn't have accessible markup.
  Cite `angular-testing` ATS-001 if selectors would have been needed as a warning.
- Each test name must be `AC-<n>: <criterion summary>` so grep/CI output is traceable.
- For ACs covering an HTTP API (non-UI flows), use `request` fixture for API-level
  assertions; do not drive the UI for pure backend ACs.
- Edge-case ACs (error states, empty states, permission denials) get separate tests,
  not nested inside the happy-path test.

### Step 5 — Print a summary

```
Playwright suite written.
File   → <testDir>/WI-<id>-<slug>.spec.ts
Tests  → <N> (1 per AC; <M> skipped — already covered at unit level)
Auth   → <testDir>/fixtures/auth.ts (created | already existed)

Run:  npx playwright test WI-<id>-<slug>.spec.ts --headed
```

If any ACs were left as `test.todo()` because the spec was ambiguous (no clear
Given/When/Then), list them explicitly so the engineer can fill them in.

## Output files

| File | Purpose |
|------|---------|
| `<testDir>/WI-<id>-<slug>.spec.ts` | Playwright spec (committed to source control) |
| `<testDir>/fixtures/auth.ts` | Shared auth fixture (created once, reused per suite) |
