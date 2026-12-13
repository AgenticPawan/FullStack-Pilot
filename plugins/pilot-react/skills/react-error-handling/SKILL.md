---
name: react-error-handling
description: Reviews React error handling for missing error boundaries, unhandled rejections, silent mutation failures, and absent telemetry reporting.
when_to_use: error boundary, unhandled rejection, TanStack Query error, mutation error, ErrorBoundary, Sentry, error reporting
applies_to: react>=18
---

<!-- Version index: RER-001..RER-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RER-001 | P1 | No ErrorBoundary around route-level or feature-level subtrees |
| RER-002 | P1 | TanStack Query mutation error silently swallowed |
| RER-003 | P1 | window unhandledrejection listener absent (async errors invisible) |
| RER-004 | P2 | Error boundary fallback UI has no user-visible message or recovery action |
| RER-005 | P2 | Error not reported to telemetry in componentDidCatch or onError callback |

## Check A — missing error boundary (RER-001)

### Detection
Grep for `createBrowserRouter` or `<Routes>` route definitions. Check whether each route's `element` is wrapped in an `<ErrorBoundary>` or declares a `errorElement`. Check top-level `App.tsx` for a catch-all boundary.

### BAD — one crash takes down the whole page
```tsx
// App.tsx — no error boundaries
function App() {
  return (
    <Router>
      <Routes>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/settings" element={<Settings />} />
      </Routes>
    </Router>
  );
}
```

### GOOD — route-level error boundary or errorElement
```tsx
const router = createBrowserRouter([
  {
    path: '/dashboard',
    element: <Dashboard />,
    errorElement: <RouteErrorPage />,   // React Router v6 built-in
  },
  {
    path: '/settings',
    element: (
      <ErrorBoundary fallback={<FeatureErrorFallback feature="settings" />}>
        <Settings />
      </ErrorBoundary>
    ),
  },
]);
```

## Check B — silent mutation error (RER-002)

### Detection
Grep for `useMutation` calls. For each, check that either `onError` is provided or the `isError` state is consumed in the JSX.

### BAD — mutation error swallowed silently
```tsx
function DeleteButton({ itemId }: { itemId: string }) {
  const { mutate } = useMutation({ mutationFn: () => deleteItem(itemId) });
  return <button onClick={() => mutate()}>Delete</button>;
  // if the API call fails, the user has no feedback
}
```

### GOOD — error state surfaced to the user
```tsx
function DeleteButton({ itemId }: { itemId: string }) {
  const { mutate, isPending, isError } = useMutation({
    mutationFn: () => deleteItem(itemId),
    onError: (err) => toast.error(`Delete failed: ${err.message}`),
  });
  return (
    <>
      <button onClick={() => mutate()} disabled={isPending}>
        {isPending ? 'Deleting…' : 'Delete'}
      </button>
      {isError && <p role="alert">Failed to delete. Please try again.</p>}
    </>
  );
}
```

## Check C — no unhandledrejection listener (RER-003)

### Detection
Grep `main.tsx` / `index.tsx` for `addEventListener('unhandledrejection'`. If absent and no error monitoring SDK (Sentry, Datadog) is configured, async errors will be invisible.

### BAD — async errors never reach telemetry
```tsx
// main.tsx
ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
// no global error or rejection handler
```

### GOOD — global rejection handler feeding telemetry
```tsx
window.addEventListener('unhandledrejection', (event) => {
  telemetry.captureException(event.reason);
  console.error('Unhandled promise rejection', event.reason);
});

window.addEventListener('error', (event) => {
  telemetry.captureException(event.error);
});

ReactDOM.createRoot(document.getElementById('root')!).render(<App />);
```

## Check D — empty error boundary fallback (RER-004)

### Detection
Grep for `fallback=` or `renderFallback=` in ErrorBoundary usage. Check that the fallback component renders a user-readable message and at least one recovery action (retry button, navigate home).

### BAD — blank fallback gives user no guidance
```tsx
<ErrorBoundary fallback={<div />}>
  <FeatureWidget />
</ErrorBoundary>
```

### GOOD — actionable fallback with retry
```tsx
function FeatureErrorFallback({ error, resetErrorBoundary }: FallbackProps) {
  return (
    <div role="alert" className="error-panel">
      <h2>Something went wrong</h2>
      <p>{error.message}</p>
      <button onClick={resetErrorBoundary}>Try again</button>
    </div>
  );
}

<ErrorBoundary FallbackComponent={FeatureErrorFallback} onReset={() => queryClient.clear()}>
  <FeatureWidget />
</ErrorBoundary>
```

## Check E — error not reported to telemetry (RER-005)

### Detection
Grep for `componentDidCatch` and `onError` in ErrorBoundary class / hook. Check that the error is forwarded to Sentry / OTel / equivalent.

### BAD — error caught but not reported
```tsx
class ErrorBoundary extends React.Component<Props, State> {
  componentDidCatch(error: Error) {
    console.error(error); // visible in DevTools, invisible in production monitoring
  }
}
```

### GOOD — error forwarded to telemetry
```tsx
class ErrorBoundary extends React.Component<Props, State> {
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    Sentry.captureException(error, { extra: { componentStack: info.componentStack } });
  }
}
```

## Checklist

- [ ] Every route segment has an `errorElement` or `<ErrorBoundary>` wrapper
- [ ] Every `useMutation` call surfaces `isError` or has an `onError` handler
- [ ] `window.addEventListener('unhandledrejection')` registered in `main.tsx`
- [ ] Error boundary fallbacks include a user-readable message and recovery action
- [ ] `componentDidCatch` / `onError` forwards to production telemetry
