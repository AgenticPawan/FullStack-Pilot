---
name: react-http-resilience
description: Reviews React HTTP layer for missing staleTime, absent loading state on mutations, raw fetch without AbortController, and optimistic updates lacking rollback.
when_to_use: TanStack Query, http resilience, staleTime, mutation loading, AbortController, optimistic update, rollback, fetch cleanup
applies_to: react>=18
---

<!-- Version index: RHR-001..RHR-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RHR-001 | P1 | useQuery has no staleTime (refetches on every window focus) |
| RHR-002 | P1 | useMutation loading state not surfaced (double-submit possible) |
| RHR-003 | P2 | Raw fetch in useEffect with no AbortController cleanup |
| RHR-004 | P2 | Optimistic update has no rollback onError |
| RHR-005 | P2 | Duplicate inflight requests not deduplicated |
| RHR-006 | P3 | No global QueryClient default retry/backoff configuration |

## Check A — missing staleTime (RHR-001)

### Detection
Grep for `useQuery\(` or `useSuspenseQuery\(` calls without `staleTime`. Without it the default is `0` — every window focus triggers a background refetch.

### BAD — query refetches on every tab focus
```tsx
const { data: profile } = useQuery({
  queryKey: ['profile', userId],
  queryFn: () => fetchProfile(userId),
  // no staleTime — refetches every time the user switches tabs
});
```

### GOOD — appropriate staleTime stops unnecessary network calls
```tsx
const { data: profile } = useQuery({
  queryKey: ['profile', userId],
  queryFn: () => fetchProfile(userId),
  staleTime: 5 * 60 * 1000,  // fresh for 5 minutes
  gcTime: 10 * 60 * 1000,    // kept in cache for 10 minutes
});
```

## Check B — no loading state on mutation (RHR-002)

### Detection
Grep for `useMutation` where the trigger button does not use `isPending` / `isLoading`. A missing disabled state allows users to submit the same mutation twice.

### BAD — button stays active during inflight request
```tsx
function SubmitOrderButton({ cartId }: { cartId: string }) {
  const { mutate } = useMutation({ mutationFn: () => submitOrder(cartId) });
  return <button onClick={() => mutate()}>Place Order</button>;
}
```

### GOOD — button disabled while mutation is in flight
```tsx
function SubmitOrderButton({ cartId }: { cartId: string }) {
  const { mutate, isPending } = useMutation({
    mutationFn: () => submitOrder(cartId),
    onError: (err) => toast.error(`Order failed: ${err.message}`),
    onSuccess: () => toast.success('Order placed!'),
  });
  return (
    <button onClick={() => mutate()} disabled={isPending} aria-busy={isPending}>
      {isPending ? 'Placing order…' : 'Place Order'}
    </button>
  );
}
```

## Check C — fetch without AbortController (RHR-003)

### Detection
Grep for `fetch(` inside `useEffect` callbacks without a `controller.abort()` in the cleanup return. State updates on unmounted components cause React warnings and potential memory leaks.

### BAD — stale response can update unmounted component
```tsx
useEffect(() => {
  fetch(`/api/users/${userId}`)
    .then((r) => r.json())
    .then(setUser);
  // no cleanup — if component unmounts before fetch resolves, setUser throws warning
}, [userId]);
```

### GOOD — AbortController cancels the request on cleanup
```tsx
useEffect(() => {
  const controller = new AbortController();
  fetch(`/api/users/${userId}`, { signal: controller.signal })
    .then((r) => r.json())
    .then(setUser)
    .catch((err) => { if (err.name !== 'AbortError') setError(err); });
  return () => controller.abort();
}, [userId]);
```

## Check D — optimistic update without rollback (RHR-004)

### Detection
Grep for `onMutate` in `useMutation` options. If present, verify there is an `onError` with a rollback call (typically `queryClient.setQueryData` to the snapshot saved in `onMutate`).

### BAD — optimistic update with no rollback
```tsx
const { mutate } = useMutation({
  mutationFn: toggleLike,
  onMutate: async (postId) => {
    queryClient.setQueryData(['post', postId], (old: Post) => ({ ...old, liked: !old.liked }));
    // no onError rollback — UI diverges from server if the request fails
  },
});
```

### GOOD — snapshot saved and restored on error
```tsx
const { mutate } = useMutation({
  mutationFn: toggleLike,
  onMutate: async (postId) => {
    await queryClient.cancelQueries({ queryKey: ['post', postId] });
    const snapshot = queryClient.getQueryData<Post>(['post', postId]);
    queryClient.setQueryData(['post', postId], (old: Post) => ({ ...old, liked: !old.liked }));
    return { snapshot };
  },
  onError: (_err, postId, context) => {
    if (context?.snapshot) queryClient.setQueryData(['post', postId], context.snapshot);
  },
  onSettled: (_, __, postId) => queryClient.invalidateQueries({ queryKey: ['post', postId] }),
});
```

## Check E — duplicate inflight requests (RHR-005)

### Detection
Check if two sibling components subscribe to the same `queryKey`. TanStack Query deduplicates by default — the finding is when the developer manually fetches the same data in multiple components with raw `fetch`/axios instead of sharing a query key.

### BAD — two components independently fetch the same resource
```tsx
function Header() {
  const [user, setUser] = useState<User>();
  useEffect(() => { fetch('/api/me').then(r => r.json()).then(setUser); }, []);
  return <Avatar user={user} />;
}

function Sidebar() {
  const [user, setUser] = useState<User>();
  useEffect(() => { fetch('/api/me').then(r => r.json()).then(setUser); }, []);
  return <UserMenu user={user} />;
}
// Two network calls for the same resource
```

### GOOD — shared TanStack Query key deduplicates automatically
```tsx
function useCurrentUser() {
  return useQuery({ queryKey: ['me'], queryFn: () => fetchMe(), staleTime: 60_000 });
}

function Header() { const { data: user } = useCurrentUser(); return <Avatar user={user} />; }
function Sidebar() { const { data: user } = useCurrentUser(); return <UserMenu user={user} />; }
// Single network call regardless of how many components subscribe
```

## Check F — no global QueryClient defaults (RHR-006)

### Detection
Check where `new QueryClient()` is instantiated. Verify it has `defaultOptions` with at least `retry` and `staleTime` / `gcTime`.

### BAD — every query has different retry behaviour
```tsx
const queryClient = new QueryClient(); // all defaults — 3 retries, staleTime 0
```

### GOOD — project-wide defaults in one place
```tsx
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 5 * 60_000,
      retry: 2,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 30_000),
    },
    mutations: {
      retry: 0,  // mutations should not auto-retry by default
    },
  },
});
```

## Checklist

- [ ] Every `useQuery` has an explicit `staleTime`
- [ ] Every `useMutation` trigger button uses `isPending` to disable double-submit
- [ ] Raw `fetch` inside `useEffect` uses `AbortController`
- [ ] Optimistic `onMutate` always has a matching `onError` rollback
- [ ] Shared server data uses a common query key (no duplicate raw fetches)
- [ ] `QueryClient` configured with project-wide `staleTime`, `gcTime`, and `retry`
