---
name: react-testing
description: Reviews React component tests for accessible RTL queries, MSW usage, snapshot discipline, e2e coverage, act() handling, and behavior-focused assertions.
when_to_use: react testing, RTL query, MSW, snapshot test, e2e, act warning, test assertions, component test
applies_to: react>=18
---

<!-- Version index: RTT-001..RTT-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RTT-001 | P1 | Test queries DOM by CSS class or data-testid instead of accessible role/label |
| RTT-002 | P1 | HTTP call in test hits real network instead of MSW handler |
| RTT-003 | P2 | Snapshot test covers a frequently-changing component |
| RTT-004 | P2 | No documented e2e convention or zero e2e tests |
| RTT-005 | P1 | `act()` warning suppressed instead of properly handled |
| RTT-006 | P2 | Test asserts internal state/refs instead of user-visible behavior |

## Check A — non-accessible query (RTT-001)

### Detection
Grep for `getByClassName`, `querySelector`, `getByTestId` in test files. Flag when an accessible alternative exists.

### BAD — query by CSS class
```tsx
test('shows submit button', () => {
  render(<LoginForm />);
  const btn = document.querySelector('.submit-btn'); // ❌ implementation detail
  expect(btn).toBeInTheDocument();
});
```

### GOOD — query by accessible role
```tsx
import { render, screen } from '@testing-library/react';
test('shows submit button', () => {
  render(<LoginForm />);
  expect(screen.getByRole('button', { name: /submit/i })).toBeInTheDocument();
});
```

## Check B — real network in test (RTT-002)

### Detection
Grep for `fetch(`, `axios.`, or `useQuery` in test files without `msw` setup (`setupServer`, `server.use`).

### BAD — test hits real API
```tsx
test('loads user data', async () => {
  render(<UserProfile userId="1" />); // ❌ fires real HTTP request
  await screen.findByText('Alice');
});
```

### GOOD — MSW intercepts the request
```tsx
import { server } from '../mocks/server';
import { http, HttpResponse } from 'msw';
test('loads user data', async () => {
  server.use(
    http.get('/api/users/1', () => HttpResponse.json({ name: 'Alice' }))
  );
  render(<UserProfile userId="1" />);
  await screen.findByText('Alice');
});
```

## Check C — snapshot sprawl (RTT-003)

### Detection
Grep for `toMatchSnapshot()` or `toMatchInlineSnapshot()` in test files for components with frequent UI churn (forms, tables, layouts).

### BAD — snapshot on a high-churn component
```tsx
test('renders data table', () => {
  const { container } = render(<DataTable rows={mockRows} />);
  expect(container).toMatchSnapshot(); // ❌ breaks on every minor style tweak
});
```

### GOOD — assert meaningful content instead
```tsx
test('renders data table', async () => {
  render(<DataTable rows={mockRows} />);
  expect(screen.getByRole('table')).toBeInTheDocument();
  expect(screen.getAllByRole('row')).toHaveLength(mockRows.length + 1);
});
```

## Check D — missing e2e tests (RTT-004)

### Detection
Check for absence of `playwright.config.ts` / `cypress.config.ts` and zero `*.spec.ts` or `*.cy.ts` files at e2e path.

### BAD — no e2e configuration
```
// No playwright.config.ts, no cypress.config.ts
// No e2e/ or tests/ directory with integration flows
```

### GOOD — Playwright configured for critical flows
```tsx
// playwright.config.ts
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  use: { baseURL: 'http://localhost:3000' },
});
// e2e/login.spec.ts
test('user can log in', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('user@test.com');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/dashboard');
});
```

## Check E — suppressed act() warning (RTT-005)

### Detection
Grep for `jest.useFakeTimers()` combined with missing `await act()`, or `console.error.mockImplementation` suppressing act warnings.

### BAD — suppressing act warning instead of fixing it
```tsx
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {}); // ❌ hides act warning
});
test('loads async', () => {
  render(<AsyncWidget />); // state update outside act
});
```

### GOOD — await async rendering properly
```tsx
test('loads async', async () => {
  render(<AsyncWidget />);
  await screen.findByText('Loaded'); // findBy* waits; wraps in act internally
});
```

## Check F — asserting internal state (RTT-006)

### Detection
Grep for `instance()`, `.state(`, `wrapper.find(Component).prop(`, or direct `ref.current` assertions in test files.

### BAD — asserting internal state directly
```tsx
test('tracks input value', () => {
  const wrapper = mount(<SearchBox />);
  wrapper.find('input').simulate('change', { target: { value: 'react' } });
  expect(wrapper.state('query')).toBe('react'); // ❌ implementation detail
});
```

### GOOD — assert visible output
```tsx
test('tracks input value', async () => {
  render(<SearchBox />);
  await userEvent.type(screen.getByRole('searchbox'), 'react');
  expect(screen.getByDisplayValue('react')).toBeInTheDocument();
});
```

## Checklist

- [ ] All RTL queries use accessible roles, labels, or text — no CSS class queries
- [ ] All HTTP calls in tests intercepted with MSW handlers
- [ ] Snapshots limited to pure presentational components that rarely change
- [ ] Project has `playwright.config.ts` or `cypress.config.ts` with critical flow coverage
- [ ] No suppressed `act()` warnings — async rendering handled with `findBy*`
- [ ] Tests assert user-visible behavior, not internal component state
