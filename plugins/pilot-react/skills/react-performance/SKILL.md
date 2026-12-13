---
name: react-performance
description: Reviews React components for performance issues including unnecessary re-renders, missing code splitting, context instability, and absent virtualization.
when_to_use: react performance, re-render, memo, useMemo, useCallback, lazy, Suspense, virtualization, context value, code split
applies_to: react>=18
---

<!-- Version index: RPF-001..RPF-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RPF-001 | P2 | Inline object/array/function literal passed as prop causes every-render re-mount |
| RPF-002 | P2 | Large list rendered without virtualization (>100 items) |
| RPF-003 | P2 | Route-level code splitting absent (no React.lazy / Next.js dynamic import) |
| RPF-004 | P2 | Context value is a new object on every render (no useMemo on context value) |
| RPF-005 | P2 | useEffect has missing or stale dependency array |
| RPF-006 | P3 | Expensive computation inside render body not wrapped in useMemo |
| RPF-007 | P3 | No React Profiler or Core Web Vitals instrumentation |

## Check A — inline prop literal (RPF-001)

### Detection
Grep for `style=\{\{` or `onClick=\{()` or prop assignments with `[` or `{` as the first character in JSX prop values.

### BAD — new object reference on every render
```tsx
function UserList({ users }: { users: User[] }) {
  return (
    <VirtualList
      config={{ itemHeight: 48, overscan: 3 }}  // new object each render
      onItemClick={(id) => console.log(id)}       // new function each render
      items={users}
    />
  );
}
```

### GOOD — stable references with useMemo / useCallback
```tsx
const LIST_CONFIG = { itemHeight: 48, overscan: 3 };

function UserList({ users }: { users: User[] }) {
  const handleItemClick = useCallback((id: string) => console.log(id), []);
  return <VirtualList config={LIST_CONFIG} onItemClick={handleItemClick} items={users} />;
}
```

## Check B — missing virtualization (RPF-002)

### Detection
Grep for `.map(` returning JSX in a component that may render large datasets. Check if `react-virtual`, `react-window`, or `@tanstack/react-virtual` is in `package.json`.

### BAD — rendering 1000 rows directly in the DOM
```tsx
function OrderHistory({ orders }: { orders: Order[] }) {
  return (
    <ul>
      {orders.map((o) => <OrderRow key={o.id} order={o} />)}
    </ul>
  );
}
```

### GOOD — virtualized list with @tanstack/react-virtual
```tsx
import { useVirtualizer } from '@tanstack/react-virtual';

function OrderHistory({ orders }: { orders: Order[] }) {
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: orders.length, getScrollElement: () => parentRef.current, estimateSize: () => 56 });
  return (
    <div ref={parentRef} style={{ height: 600, overflow: 'auto' }}>
      <div style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => (
          <OrderRow key={orders[item.index].id} order={orders[item.index]} style={{ transform: `translateY(${item.start}px)` }} />
        ))}
      </div>
    </div>
  );
}
```

## Check C — missing route-level code splitting (RPF-003)

### Detection
Grep for route definitions in `App.tsx` or the router config. Check if every route component is imported with `React.lazy()` or `next/dynamic`.

### BAD — all routes eagerly bundled
```tsx
import { DashboardPage } from './pages/DashboardPage';
import { ReportsPage } from './pages/ReportsPage';

const router = createBrowserRouter([
  { path: '/dashboard', element: <DashboardPage /> },
  { path: '/reports', element: <ReportsPage /> },
]);
```

### GOOD — lazy route with Suspense boundary
```tsx
const DashboardPage = React.lazy(() => import('./pages/DashboardPage'));
const ReportsPage = React.lazy(() => import('./pages/ReportsPage'));

const router = createBrowserRouter([
  { path: '/dashboard', element: <Suspense fallback={<PageSkeleton />}><DashboardPage /></Suspense> },
  { path: '/reports', element: <Suspense fallback={<PageSkeleton />}><ReportsPage /></Suspense> },
]);
```

## Check D — unstable context value (RPF-004)

### Detection
Grep for `<Context.Provider value=\{\{` — a literal object in JSX is a new reference every render.

### BAD — new context object on every render
```tsx
function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
```

### GOOD — memoized context value
```tsx
function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const value = useMemo(() => ({ theme, setTheme }), [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
```

## Check E — stale or missing useEffect deps (RPF-005)

### Detection
Run `eslint-plugin-react-hooks` with `exhaustive-deps: error`. Grep for `useEffect\(\s*\(\)\s*=>` with an empty array `[]` where the effect references props or state.

### BAD — effect references prop but dep array is empty
```tsx
function SearchResults({ query }: { query: string }) {
  const [results, setResults] = useState<Result[]>([]);
  useEffect(() => {
    fetchResults(query).then(setResults);
  }, []); // query never refreshes results
  return <ResultList items={results} />;
}
```

### GOOD — query in dependency array
```tsx
function SearchResults({ query }: { query: string }) {
  const [results, setResults] = useState<Result[]>([]);
  useEffect(() => {
    let active = true;
    fetchResults(query).then((data) => { if (active) setResults(data); });
    return () => { active = false; };
  }, [query]);
  return <ResultList items={results} />;
}
```

## Check F — expensive computation in render (RPF-006)

### Detection
Grep for array `.sort(`, `.filter(`, `.reduce(`, or complex derivations directly inside a function component body (not inside a `useMemo`).

### BAD — sorting on every render
```tsx
function SortedUserList({ users }: { users: User[] }) {
  const sorted = [...users].sort((a, b) => a.name.localeCompare(b.name)); // runs every render
  return <ul>{sorted.map((u) => <li key={u.id}>{u.name}</li>)}</ul>;
}
```

### GOOD — memoized derivation
```tsx
function SortedUserList({ users }: { users: User[] }) {
  const sorted = useMemo(
    () => [...users].sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );
  return <ul>{sorted.map((u) => <li key={u.id}>{u.name}</li>)}</ul>;
}
```

## Check G — no performance instrumentation (RPF-007)

### Detection
Check `package.json` for `web-vitals`. Grep for `onCLS`, `onFCP`, `onLCP` or `<Profiler` usage.

### BAD — no Web Vitals reporting
```tsx
// main.tsx — no instrumentation
ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
```

### GOOD — Core Web Vitals reported to analytics
```tsx
import { onCLS, onFCP, onLCP, onTTFB, onINP } from 'web-vitals';

function sendToAnalytics({ name, value, id }: Metric) {
  analytics.track('web_vital', { name, value, id });
}

onCLS(sendToAnalytics); onFCP(sendToAnalytics); onLCP(sendToAnalytics);
onTTFB(sendToAnalytics); onINP(sendToAnalytics);
```

## Checklist

- [ ] No inline object/array/function literals in frequently-rendered JSX props
- [ ] Lists over 100 items use a virtualizer
- [ ] Every route uses `React.lazy` or `next/dynamic`
- [ ] Context providers memoize their value object
- [ ] `eslint-plugin-react-hooks` `exhaustive-deps` rule is enabled at error level
- [ ] Expensive derivations wrapped in `useMemo`
- [ ] `web-vitals` package installed and CWV reported to analytics
