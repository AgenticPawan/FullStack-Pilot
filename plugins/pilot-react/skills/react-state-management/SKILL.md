---
name: react-state-management
description: Reviews React state management patterns for server/client state boundary, store design, selector memoization, and TanStack Query key stability.
when_to_use: state management, useState, useReducer, Zustand, Redux, TanStack Query, SWR, context, server state, client state
applies_to: react>=18
---

<!-- Version index: RST-001..RST-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RST-001 | P1 | Server state managed with useState + useEffect instead of TanStack Query / SWR |
| RST-002 | P2 | Complex multi-step form state uses many useState calls instead of useReducer |
| RST-003 | P2 | Zustand / Redux selector returns a new object reference on every call |
| RST-004 | P1 | Global store holds data that is local to a single component subtree |
| RST-005 | P2 | TanStack Query queryKey is not stable (array literal inline creates infinite refetch) |
| RST-006 | P3 | No documented state-management strategy (mixing Zustand + Context + raw useState) |

## Check A — server state in useState + useEffect (RST-001)

### Detection
Grep for `useEffect` blocks that call `fetch` or an API client and pipe the result into `useState`. Any pattern matching `const [data, setData] = useState` paired with `useEffect(() => { fetch...then(setData)` is a candidate.

### BAD — manual fetch-and-store cycle
```tsx
function ProductList() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchProducts()
      .then(setProducts)
      .catch(setError)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <Spinner />;
  if (error) return <ErrorMessage error={error} />;
  return <ul>{products.map((p) => <ProductRow key={p.id} product={p} />)}</ul>;
}
```

### GOOD — TanStack Query handles loading / error / caching
```tsx
import { useQuery } from '@tanstack/react-query';

function ProductList() {
  const { data: products = [], isLoading, error } = useQuery({
    queryKey: ['products'],
    queryFn: fetchProducts,
    staleTime: 60_000,
  });

  if (isLoading) return <Spinner />;
  if (error) return <ErrorMessage error={error} />;
  return <ul>{products.map((p) => <ProductRow key={p.id} product={p} />)}</ul>;
}
```

## Check B — many useState calls for related state (RST-002)

### Detection
Grep for components with 4+ `useState` declarations where the values change together (form wizard, multi-step checkout). If state transitions follow a pattern, `useReducer` is clearer.

### BAD — 5 useState for a checkout wizard
```tsx
function CheckoutWizard() {
  const [step, setStep] = useState(1);
  const [address, setAddress] = useState<Address | null>(null);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  // event handlers scattered across the component
}
```

### GOOD — useReducer with explicit action types
```tsx
type State = { step: number; address: Address | null; payment: PaymentMethod | null; status: 'idle' | 'submitting' | 'done' };
type Action = { type: 'NEXT' } | { type: 'SET_ADDRESS'; address: Address } | { type: 'SET_PAYMENT'; payment: PaymentMethod } | { type: 'SUBMIT' } | { type: 'DONE' };

function checkoutReducer(state: State, action: Action): State {
  switch (action.type) {
    case 'NEXT': return { ...state, step: state.step + 1 };
    case 'SET_ADDRESS': return { ...state, address: action.address };
    case 'SUBMIT': return { ...state, status: 'submitting' };
    case 'DONE': return { ...state, status: 'done' };
    default: return state;
  }
}

function CheckoutWizard() {
  const [state, dispatch] = useReducer(checkoutReducer, { step: 1, address: null, payment: null, status: 'idle' });
}
```

## Check C — selector returns new object reference (RST-003)

### Detection
Grep for Zustand `useStore((s) => ({ ... }))` — object literals inside selectors create a new reference on every render, bypassing Zustand's shallow equality check.

### BAD — object literal in Zustand selector
```tsx
const { userId, role } = useAuthStore((s) => ({
  userId: s.userId,
  role: s.role,
})); // new object every render → component always re-renders
```

### GOOD — use `useShallow` or select primitives
```tsx
import { useShallow } from 'zustand/react/shallow';

const { userId, role } = useAuthStore(useShallow((s) => ({ userId: s.userId, role: s.role })));
// OR select primitives individually:
const userId = useAuthStore((s) => s.userId);
const role   = useAuthStore((s) => s.role);
```

## Check D — global store for local state (RST-004)

### Detection
Review the Zustand / Redux store slices. If a slice holds data that is only ever read by a single page component (e.g., `wizardStep`, `localFilter`), it belongs in component state.

### BAD — ephemeral UI state pollutes the global store
```tsx
// store/dashboardSlice.ts
const useDashboardStore = create<DashboardState>((set) => ({
  selectedRowId: null,         // only used by one table component
  expandedAccordionId: null,   // only used by one accordion
  setSelectedRow: (id) => set({ selectedRowId: id }),
}));
```

### GOOD — local UI state stays in the component
```tsx
function DataTable() {
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  // selectedRowId never needs to be shared — keep it local
}
```

## Check E — unstable TanStack Query key (RST-005)

### Detection
Grep for `useQuery\(\{` or `useInfiniteQuery\(\{` where the `queryKey` array contains an object literal or is constructed inline from multiple calls.

### BAD — inline object in queryKey causes perpetual refetch
```tsx
const { data } = useQuery({
  queryKey: ['orders', { status: 'open', page }], // object literal is a new ref each render
  queryFn: () => fetchOrders({ status: 'open', page }),
});
```

### GOOD — stable primitive key parts
```tsx
const { data } = useQuery({
  queryKey: ['orders', 'open', page],  // primitives are stable
  queryFn: () => fetchOrders({ status: 'open', page }),
  staleTime: 30_000,
});
```

## Check F — no documented state strategy (RST-006)

### Detection
Check whether the project README / ADR / CLAUDE.md defines which state tool is used for which concern. Look for concurrent usage of Zustand + Redux Toolkit + React Context for the same kind of data.

### BAD — three patterns for the same concern
```tsx
// UserContext.tsx — global auth in Context
// authStore.ts    — auth also in Zustand
// useAuth.ts      — third hook reading from Redux
```

### GOOD — documented and consistent strategy
```tsx
// ARCHITECTURE.md:
// Server state   → TanStack Query (caching, dedup, background refresh)
// Global UI state → Zustand (theme, sidebar open/closed, notifications)
// Form state     → React Hook Form (field values, validation)
// Local state    → useState / useReducer (component-only ephemeral state)
```

## Checklist

- [ ] Server data (API responses) managed by TanStack Query or SWR, not useState+useEffect
- [ ] Related multi-field state uses useReducer when transitions are complex
- [ ] Zustand / Redux selectors use `useShallow` or select primitives
- [ ] No global store slices for data local to one component
- [ ] All TanStack Query keys use stable primitive arrays
- [ ] One state-management strategy documented per concern
