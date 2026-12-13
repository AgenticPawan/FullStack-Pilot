---
name: react-memory-leaks
description: Reviews React components for memory leaks caused by missing useEffect cleanup including event listeners, subscriptions, timers, and fetch requests.
when_to_use: memory leak, useEffect cleanup, event listener, subscription, AbortController, setTimeout, setInterval, observable
applies_to: react>=18
---

<!-- Version index: RML-001..RML-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RML-001 | P1 | useEffect starts async operation with no cleanup return |
| RML-002 | P1 | addEventListener in useEffect with no removeEventListener in cleanup |
| RML-003 | P1 | Observable / EventEmitter subscription with no unsubscribe in cleanup |
| RML-004 | P2 | fetch / axios request in useEffect with no AbortController |
| RML-005 | P2 | setInterval / setTimeout in useEffect with no clear in cleanup |

## Check A — async effect without cleanup (RML-001)

### Detection
Grep for `useEffect` with an `async` callback body or `then(setState)` chain that does not `return () => { ... }`. State updates on unmounted components cause React warnings and may mask true leaks.

### BAD — state updated after component unmounts
```tsx
function ProfilePage({ userId }: { userId: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    getProfile(userId).then(setProfile); // no cleanup — warns if component unmounts first
  }, [userId]);
  return profile ? <ProfileView profile={profile} /> : <Spinner />;
}
```

### GOOD — guard with active flag prevents stale update
```tsx
function ProfilePage({ userId }: { userId: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    let active = true;
    getProfile(userId).then((data) => { if (active) setProfile(data); });
    return () => { active = false; };
  }, [userId]);
  return profile ? <ProfileView profile={profile} /> : <Spinner />;
}
```

## Check B — event listener without removal (RML-002)

### Detection
Grep for `addEventListener` inside `useEffect` without a corresponding `removeEventListener` in the cleanup return. Each re-render of the component adds another listener.

### BAD — listener added but never removed
```tsx
function ScrollTracker() {
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    window.addEventListener('scroll', () => setScrollY(window.scrollY));
    // no cleanup — a new listener is added every render cycle
  });
  return <div>Scroll position: {scrollY}px</div>;
}
```

### GOOD — listener registered once and removed on cleanup
```tsx
function ScrollTracker() {
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    const handleScroll = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []); // empty deps — register once
  return <div>Scroll position: {scrollY}px</div>;
}
```

## Check C — observable / EventEmitter without unsubscribe (RML-003)

### Detection
Grep for `.subscribe(` or `.on(` or `.addListener(` inside `useEffect` without a corresponding `.unsubscribe()` / `.off()` / `.removeListener()` in the cleanup return.

### BAD — RxJS subscription never closed
```tsx
function PriceDisplay({ symbol }: { symbol: string }) {
  const [price, setPrice] = useState(0);
  useEffect(() => {
    const sub = priceService.prices$(symbol).subscribe(setPrice);
    // no cleanup — subscription lives after component unmounts
  }, [symbol]);
  return <span>{price}</span>;
}
```

### GOOD — subscription closed in cleanup
```tsx
function PriceDisplay({ symbol }: { symbol: string }) {
  const [price, setPrice] = useState(0);
  useEffect(() => {
    const sub = priceService.prices$(symbol).subscribe(setPrice);
    return () => sub.unsubscribe();
  }, [symbol]);
  return <span>{price}</span>;
}
```

## Check D — fetch without AbortController (RML-004)

### Detection
Grep for `fetch(` inside `useEffect` without `const controller = new AbortController()` and `signal: controller.signal` passed to the request. Without abort, stale responses can update unmounted components.

### BAD — stale response may update unmounted component
```tsx
useEffect(() => {
  fetch(`/api/orders/${orderId}`)
    .then((r) => r.json())
    .then(setOrder);
  // if userId changes quickly, old response arrives after new component mounts
}, [orderId]);
```

### GOOD — inflight request cancelled on dep change or unmount
```tsx
useEffect(() => {
  const controller = new AbortController();
  fetch(`/api/orders/${orderId}`, { signal: controller.signal })
    .then((r) => r.json())
    .then(setOrder)
    .catch((err) => { if (err.name !== 'AbortError') setError(err); });
  return () => controller.abort();
}, [orderId]);
```

## Check E — timer without clear (RML-005)

### Detection
Grep for `setTimeout(` or `setInterval(` inside `useEffect` without `clearTimeout` / `clearInterval` in the cleanup return.

### BAD — interval keeps firing after component unmounts
```tsx
function CountdownTimer({ seconds }: { seconds: number }) {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    const id = setInterval(() => setRemaining((r) => r - 1), 1000);
    // no cleanup — interval fires indefinitely even after unmount
  }, []);
  return <span>{remaining}s</span>;
}
```

### GOOD — interval cleared on cleanup
```tsx
function CountdownTimer({ seconds }: { seconds: number }) {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    const id = setInterval(() => setRemaining((r) => r - 1), 1000);
    return () => clearInterval(id);
  }, []);
  return <span>{remaining}s</span>;
}
```

## Checklist

- [ ] Every `useEffect` with async work returns a cleanup function or uses an `active` flag
- [ ] Every `addEventListener` has a matching `removeEventListener` in the cleanup
- [ ] Every `.subscribe()` / `.on()` has a matching `.unsubscribe()` / `.off()` in the cleanup
- [ ] Every `fetch` inside `useEffect` uses `AbortController` with `signal`
- [ ] Every `setInterval` / `setTimeout` inside `useEffect` is cleared in the cleanup
