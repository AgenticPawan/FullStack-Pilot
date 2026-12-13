---
name: react-routing-architecture
description: Reviews React routing for missing code splitting, unguarded routes, broken deep-link preservation, and incorrect navigation guard placement.
when_to_use: react routing, React Router, Next.js router, code split, protected route, navigation guard, deep link, search params
applies_to: react>=18
---

<!-- Version index: RRA-001..RRA-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RRA-001 | P1 | Route-level code splitting absent (all routes in one bundle) |
| RRA-002 | P1 | Protected route implemented by redirecting in useEffect |
| RRA-003 | P2 | Navigation guard accesses auth state in component body instead of loader / middleware |
| RRA-004 | P2 | URL search params mutated directly instead of via router navigate/replace |
| RRA-005 | P3 | No NotFound / error boundary at route level |

## Check A — missing route code splitting (RRA-001)

### Detection
Grep `App.tsx` or the router config for direct `import { PageComponent }` (non-lazy) statements used as route elements. Check if `React.lazy` or `next/dynamic` is used for heavy page components.

### BAD — all routes eagerly bundled
```tsx
import DashboardPage from './pages/DashboardPage';
import ReportsPage   from './pages/ReportsPage';
import AdminPage     from './pages/AdminPage';

const router = createBrowserRouter([
  { path: '/dashboard', element: <DashboardPage /> },
  { path: '/reports',   element: <ReportsPage /> },
  { path: '/admin',     element: <AdminPage /> },
]);
// Every page ships in the initial JS bundle
```

### GOOD — lazy route with Suspense
```tsx
const DashboardPage = React.lazy(() => import('./pages/DashboardPage'));
const ReportsPage   = React.lazy(() => import('./pages/ReportsPage'));
const AdminPage     = React.lazy(() => import('./pages/AdminPage'));

const router = createBrowserRouter([
  { path: '/dashboard', element: <Suspense fallback={<PageSkeleton />}><DashboardPage /></Suspense> },
  { path: '/reports',   element: <Suspense fallback={<PageSkeleton />}><ReportsPage /></Suspense> },
  { path: '/admin',     element: <Suspense fallback={<PageSkeleton />}><AdminPage /></Suspense> },
]);
```

## Check B — useEffect redirect for protected route (RRA-002)

### Detection
Grep for `useEffect` blocks containing `router.push('/login')` or `navigate('/login')`. These fire after the initial render, briefly showing protected UI.

### BAD — renders protected content before redirecting
```tsx
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  useEffect(() => {
    if (!loading && !user) navigate('/login');
  }, [user, loading, navigate]);
  if (loading) return <Spinner />;
  return <>{children}</>; // renders briefly before redirect completes
}
```

### GOOD — render-time guard prevents any flash
```tsx
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  return <>{children}</>;
}
// Even better: use Next.js middleware.ts to block before the page renders at all
```

## Check C — auth guard in component body (RRA-003)

### Detection
Grep for auth checks inside React Router `loader` functions or component bodies. The preferred pattern is middleware (Next.js) or the router's `loader` function.

### BAD — auth check scattered in every component body
```tsx
// Every page duplicates this check
function ReportsPage() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" />;
  return <ReportsView />;
}
```

### GOOD — centralized guard in loader (React Router v6)
```tsx
function requireAuth(loader: LoaderFunction): LoaderFunction {
  return async (args) => {
    const session = await getSession();
    if (!session) throw redirect('/login');
    return loader(args);
  };
}

const router = createBrowserRouter([
  { path: '/reports', loader: requireAuth(reportsLoader), element: <ReportsPage /> },
  { path: '/admin',   loader: requireAuth(adminLoader),   element: <AdminPage /> },
]);
```

## Check D — direct URL search param mutation (RRA-004)

### Detection
Grep for `window.location.search =` or manual `URLSearchParams` construction followed by `window.history.pushState` instead of the router's `navigate` or `useSearchParams` setter.

### BAD — bypasses router, breaks back-button history
```tsx
function FilterBar({ onFilter }: { onFilter: (f: string) => void }) {
  const updateFilter = (value: string) => {
    const params = new URLSearchParams(window.location.search);
    params.set('filter', value);
    window.history.pushState({}, '', `?${params}`); // router is unaware
  };
}
```

### GOOD — use the router's search-params API
```tsx
import { useSearchParams } from 'react-router-dom';

function FilterBar() {
  const [searchParams, setSearchParams] = useSearchParams();
  const updateFilter = (value: string) =>
    setSearchParams((prev) => { prev.set('filter', value); return prev; });
  return <input value={searchParams.get('filter') ?? ''} onChange={(e) => updateFilter(e.target.value)} />;
}
```

## Check E — no NotFound / error boundary at route level (RRA-005)

### Detection
Check the router config for a catch-all `path="*"` route. Check whether routes declare an `errorElement`. A missing catch-all means unmatched paths render blank.

### BAD — no catch-all; unmatched route is blank
```tsx
const router = createBrowserRouter([
  { path: '/', element: <HomePage /> },
  { path: '/dashboard', element: <DashboardPage /> },
  // No catch-all — /typo renders nothing
]);
```

### GOOD — catch-all NotFound + errorElement on each route
```tsx
const router = createBrowserRouter([
  {
    path: '/',
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      { path: 'dashboard', element: <Suspense fallback={<Skeleton />}><DashboardPage /></Suspense> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
```

## Checklist

- [ ] Every route component uses `React.lazy` / `next/dynamic`
- [ ] Protected routes use render-time `<Navigate>` or `loader` redirect, not `useEffect`
- [ ] Auth guard centralized in a loader wrapper or Next.js `middleware.ts`
- [ ] URL search params updated via `useSearchParams` setter, not `window.history`
- [ ] Router config has a catch-all `path="*"` route and `errorElement` on each segment
