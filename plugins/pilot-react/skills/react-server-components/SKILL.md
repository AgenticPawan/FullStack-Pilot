---
name: react-server-components
description: Reviews Next.js React Server Components for missing use-client directives, data fetching in Client Components, non-serialisable props, and absent caching strategy.
when_to_use: server components, RSC, use client, client component, data fetching, Next.js, serialisable props, Suspense, server action, cache
applies_to: nextjs>=13
---

<!-- Version index: SRC-001..SRC-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| SRC-001 | P1 | useState or useEffect used in a Server Component (missing use client) |
| SRC-002 | P1 | Data fetching done in useEffect in a Client Component that could be a Server Component |
| SRC-003 | P1 | Non-serialisable prop passed from Server to Client Component |
| SRC-004 | P2 | use client directive placed too high in the tree |
| SRC-005 | P2 | fetch in Server Component without cache/revalidate options |
| SRC-006 | P2 | Suspense boundary too coarse (entire page suspends for one async segment) |
| SRC-007 | P3 | Server Action called without optimistic UI update |

## Check A — hooks in Server Component (SRC-001)

### Detection
Grep `app/**/*.tsx` for files that do not start with `'use client'` but contain `useState`, `useEffect`, `useRef`, or other client-only hooks. Next.js will throw at build time, but the error message can be cryptic.

### BAD — hook in Server Component causes build error
```tsx
// app/dashboard/page.tsx  (Server Component — no 'use client')
export default function DashboardPage() {
  const [open, setOpen] = useState(false); // ERROR: hooks not allowed in Server Components
  return <div>{open && <Sidebar />}</div>;
}
```

### GOOD — interactive state lives in a Client Component leaf
```tsx
// app/dashboard/page.tsx  (Server Component)
import { SidebarToggle } from './SidebarToggle';

export default function DashboardPage() {
  const data = await fetchDashboardData(); // async Server Component fetch
  return (
    <div>
      <SidebarToggle />   {/* Client Component handles its own state */}
      <DashboardContent data={data} />
    </div>
  );
}

// app/dashboard/SidebarToggle.tsx
'use client';
export function SidebarToggle() {
  const [open, setOpen] = useState(false);
  return <button onClick={() => setOpen(!open)}>Toggle</button>;
}
```

## Check B — data fetching in Client Component (SRC-002)

### Detection
Grep for `useEffect(() => { fetch(` or TanStack Query hooks in components that do not use interactive browser APIs. If the component only displays data, it should be a Server Component.

### BAD — Client Component fetches data that could be server-side
```tsx
'use client';
function OrderSummary({ orderId }: { orderId: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  useEffect(() => {
    fetch(`/api/orders/${orderId}`).then(r => r.json()).then(setOrder);
  }, [orderId]);
  if (!order) return <Spinner />;
  return <OrderCard order={order} />;
}
```

### GOOD — Server Component fetches directly; no useEffect needed
```tsx
// app/orders/[id]/page.tsx  (Server Component)
async function OrderSummary({ params }: { params: { id: string } }) {
  const order = await fetchOrder(params.id); // runs on server; no network waterfall
  return <OrderCard order={order} />;
}
```

## Check C — non-serialisable prop to Client Component (SRC-003)

### Detection
Grep for Server Components that pass class instances, functions (other than Server Actions), Symbols, or Dates as props to Client Components (marked with `'use client'`). Only plain JSON-serialisable values, React elements, and Server Actions can cross the boundary.

### BAD — function prop from Server to Client Component
```tsx
// Server Component
import { ClientButton } from './ClientButton';

export default function Page() {
  const handleClick = () => console.log('clicked'); // function — not serialisable
  return <ClientButton onClick={handleClick} />;   // ERROR at runtime
}
```

### GOOD — Server Action (serialisable) or lift the handler into the client
```tsx
// Server Component
import { deleteAction } from './actions';
import { ClientButton } from './ClientButton';

export default function Page({ id }: { id: string }) {
  return <ClientButton action={deleteAction.bind(null, id)} />;  // Server Action — OK
}
```

## Check D — use client too high in the tree (SRC-004)

### Detection
Grep for `'use client'` at the top of large layout files or component trees that contain static UI. Each `'use client'` boundary forces its entire subtree to be client-side JavaScript.

### BAD — layout marked as client due to one interactive child
```tsx
'use client'; // forces the entire layout (nav, footer, all pages) to be client JS
export default function RootLayout({ children }: { children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <html>
      <body>
        <nav><button onClick={() => setMenuOpen(!menuOpen)}>Menu</button></nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
```

### GOOD — extract the interactive part into a narrow client leaf
```tsx
// app/layout.tsx  (Server Component)
import { MobileMenuButton } from '@/components/MobileMenuButton'; // 'use client' inside

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html>
      <body>
        <nav><MobileMenuButton /></nav>
        <main>{children}</main>
      </body>
    </html>
  );
}
```

## Check E — fetch without caching in Server Component (SRC-005)

### Detection
Grep for `fetch(` calls in Server Components (files without `'use client'`) that don't include a `cache` or `next.revalidate` option.

### BAD — every request triggers a network call
```tsx
async function ProductPage({ id }: { id: string }) {
  const product = await fetch(`/api/products/${id}`).then(r => r.json());
  return <ProductDetail product={product} />;
}
```

### GOOD — cached fetch with ISR revalidation
```tsx
async function ProductPage({ id }: { id: string }) {
  const product = await fetch(`${process.env.API_URL}/products/${id}`, {
    next: { revalidate: 300 }, // ISR: revalidate every 5 minutes
  }).then(r => r.json());
  return <ProductDetail product={product} />;
}
```

## Check F — coarse Suspense boundary (SRC-006)

### Detection
Check whether `<Suspense>` is placed at the page level wrapping all async segments. Finer-grained boundaries allow faster Streaming HTML and prevent one slow query from blocking the entire page.

### BAD — entire page suspends for one slow query
```tsx
export default function DashboardPage() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <QuickStats />      {/* fast */}
      <RecentOrders />    {/* fast */}
      <RevenueChart />    {/* slow — blocks all three */}
    </Suspense>
  );
}
```

### GOOD — each async segment has its own Suspense boundary
```tsx
export default function DashboardPage() {
  return (
    <>
      <Suspense fallback={<StatsSkeleton />}><QuickStats /></Suspense>
      <Suspense fallback={<OrdersSkeleton />}><RecentOrders /></Suspense>
      <Suspense fallback={<ChartSkeleton />}><RevenueChart /></Suspense>
    </>
  );
}
```

## Check G — Server Action without optimistic update (SRC-007)

### Detection
Grep for Server Actions (`'use server'` functions) invoked from Client Components without `useOptimistic` or an equivalent optimistic pattern. Users see no feedback until the server round-trip completes.

### BAD — no feedback during server round-trip
```tsx
'use client';
import { likePost } from './actions';

function LikeButton({ postId, initialCount }: { postId: string; initialCount: number }) {
  return <button formAction={() => likePost(postId)}>Like ({initialCount})</button>;
}
```

### GOOD — optimistic update with useOptimistic
```tsx
'use client';
import { useOptimistic } from 'react';
import { likePost } from './actions';

function LikeButton({ postId, initialCount }: { postId: string; initialCount: number }) {
  const [optimisticCount, addOptimistic] = useOptimistic(initialCount, (c) => c + 1);
  return (
    <form action={async () => { addOptimistic(undefined); await likePost(postId); }}>
      <button type="submit">Like ({optimisticCount})</button>
    </form>
  );
}
```

## Checklist

- [ ] No `useState` / `useEffect` in Server Components; add `'use client'` or extract to leaf
- [ ] Data fetching happens in Server Components or TanStack Query hooks, not `useEffect`
- [ ] No non-serialisable values (functions, class instances) passed across the RSC boundary
- [ ] `'use client'` applied only to narrow interactive leaf components
- [ ] All `fetch` in Server Components include `next: { revalidate }` or `cache: 'force-cache'`
- [ ] Each slow async segment has its own `<Suspense>` boundary
- [ ] Server Actions paired with `useOptimistic` for perceived performance
