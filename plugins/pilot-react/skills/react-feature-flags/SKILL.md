---
name: react-feature-flags
description: Reviews React feature flag usage for hardcoded if-checks, missing SDK hooks, stale flag cleanup, and absent test coverage for both flag states.
when_to_use: feature flag, feature toggle, GrowthBook, LaunchDarkly, Flagsmith, flag SDK, gradual rollout, stale flag
applies_to: react>=18
---

<!-- Version index: RFF-001..RFF-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RFF-001 | P2 | Feature flag checked via hardcoded env var instead of a flag SDK |
| RFF-002 | P2 | Flag evaluation in JSX instead of a dedicated hook |
| RFF-003 | P2 | Stale flag never cleaned up after full rollout |
| RFF-004 | P2 | Flag rollout controlled by re-deploy instead of a flag platform |
| RFF-005 | P3 | No test coverage for both flag states (on/off) |

## Check A — hardcoded env var instead of flag SDK (RFF-001)

### Detection
Grep for `process.env.NEXT_PUBLIC_FEATURE_` or `import.meta.env.VITE_FEATURE_` used in JSX rendering logic. These require a re-deploy to change and cannot support gradual rollouts.

### BAD — flag controlled by build-time environment variable
```tsx
function CheckoutPage() {
  const showNewCheckout = process.env.NEXT_PUBLIC_FEATURE_NEW_CHECKOUT === 'true';
  return showNewCheckout ? <NewCheckout /> : <LegacyCheckout />;
  // changing the rollout percentage requires a full re-deploy
}
```

### GOOD — flag evaluated at runtime via GrowthBook SDK
```tsx
import { useFeatureIsOn } from '@growthbook/growthbook-react';

function CheckoutPage() {
  const showNewCheckout = useFeatureIsOn('new-checkout-flow');
  return showNewCheckout ? <NewCheckout /> : <LegacyCheckout />;
  // percentage can be changed in the GrowthBook UI with no re-deploy
}
```

## Check B — flag evaluation in JSX (RFF-002)

### Detection
Grep for `useFeatureIsOn(` or `useFlag(` called directly inside JSX expressions (e.g. in a `.map` callback or deeply nested in render). Flag evaluation should be at the component top level in a named hook.

### BAD — flag evaluated deep in render tree
```tsx
function ProductList({ products }: { products: Product[] }) {
  return (
    <ul>
      {products.map((p) => (
        <li key={p.id}>
          {useFeatureIsOn('show-price-badge') && <PriceBadge />}  // hook in map — rules violation
          <ProductCard product={p} />
        </li>
      ))}
    </ul>
  );
}
```

### GOOD — flag evaluated once at component top level
```tsx
function ProductList({ products }: { products: Product[] }) {
  const showPriceBadge = useFeatureIsOn('show-price-badge');
  return (
    <ul>
      {products.map((p) => (
        <li key={p.id}>
          {showPriceBadge && <PriceBadge />}
          <ProductCard product={p} />
        </li>
      ))}
    </ul>
  );
}
```

## Check C — stale flag after full rollout (RFF-003)

### Detection
Grep for `useFeatureIsOn(` / `useFlag(` calls and cross-reference with the flag platform for flags at 100% rollout. Flags fully rolled out should be removed from code within one sprint.

### BAD — 100% flag never removed
```tsx
// new-checkout-flow has been at 100% for 3 months
function CheckoutPage() {
  const show = useFeatureIsOn('new-checkout-flow'); // always true; dead branch accumulates
  return show ? <NewCheckout /> : <LegacyCheckout />; // LegacyCheckout never reached
}
```

### GOOD — flag removed after full rollout
```tsx
// After 100% rollout is stable for 2+ weeks, delete the flag and the branch:
function CheckoutPage() {
  return <NewCheckout />;
}
// Also delete the flag entry from GrowthBook / LaunchDarkly.
```

## Check D — rollout via re-deploy instead of flag platform (RFF-004)

### Detection
Grep for feature-level if-checks whose only mechanism for toggling is an environment variable or a code change. Without a flag platform, gradual rollouts and instant kill-switches are impossible.

### BAD — rollout requires a code change and re-deploy
```tsx
// To increase rollout from 10% to 50%: edit this constant and redeploy
const ROLLOUT_PERCENTAGE = 10;
const shouldShowFeature = Math.random() * 100 < ROLLOUT_PERCENTAGE;
```

### GOOD — rollout percentage managed in the flag platform UI
```tsx
// GrowthBook rule: "new-checkout-flow" → 50% of users (adjustable in real-time)
const enabled = useFeatureIsOn('new-checkout-flow');
```

## Check E — no test coverage for both flag states (RFF-005)

### Detection
Grep for tests of flagged components. Check whether both `useFeatureIsOn` returning `true` and `false` are tested. Missing the off-state test means regressions in the fallback branch go undetected.

### BAD — only the on-state is tested
```tsx
// CheckoutPage.test.tsx
it('renders new checkout', () => {
  vi.mocked(useFeatureIsOn).mockReturnValue(true);
  render(<CheckoutPage />);
  expect(screen.getByTestId('new-checkout')).toBeInTheDocument();
  // legacy checkout branch never verified
});
```

### GOOD — both flag states tested
```tsx
describe('CheckoutPage', () => {
  it('shows new checkout when flag is on', () => {
    vi.mocked(useFeatureIsOn).mockReturnValue(true);
    render(<CheckoutPage />);
    expect(screen.getByTestId('new-checkout')).toBeVisible();
  });

  it('shows legacy checkout when flag is off', () => {
    vi.mocked(useFeatureIsOn).mockReturnValue(false);
    render(<CheckoutPage />);
    expect(screen.getByTestId('legacy-checkout')).toBeVisible();
  });
});
```

## Checklist

- [ ] No `process.env.NEXT_PUBLIC_FEATURE_*` controlling rendering; use a flag SDK
- [ ] Flag evaluated once at component top level, not inside loops or nested JSX
- [ ] Flags at 100% rollout for >2 weeks are scheduled for removal
- [ ] Rollout percentages managed in the flag platform, not in code or env vars
- [ ] Every flagged component has tests for both on and off states
