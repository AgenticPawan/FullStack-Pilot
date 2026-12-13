---
name: nextjs-app-router
description: Reviews Next.js App Router file conventions, metadata API usage, Server Action CSRF protection, middleware auth, and missing error or loading segments.
when_to_use: app router, next.js, layout, page, loading, error, metadata, server action, middleware, route group, intercepting route
applies_to: nextjs>=13
---

<!-- Version index: NXR-001..NXR-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| NXR-001 | P1 | Route segment missing error.tsx (unhandled error crashes entire layout) |
| NXR-002 | P1 | Auth check not enforced in middleware.ts (client-side guard only) |
| NXR-003 | P1 | Server Action lacks origin / CSRF check |
| NXR-004 | P2 | Head from next/head used in App Router instead of metadata export |
| NXR-005 | P2 | Route group naming inconsistent or undocumented |
| NXR-006 | P2 | loading.tsx absent on data-heavy routes |
| NXR-007 | P3 | Parallel / intercepting routes used without documented UX intent |

## Check A — missing error.tsx (NXR-001)

### Detection
Walk `app/` for directories that contain a `page.tsx` but no `error.tsx`. An unhandled async error in a Server Component will crash the nearest `error.tsx` boundary, or the entire app if none exists.

### BAD — route has no error boundary
```
app/
  dashboard/
    page.tsx       # no error.tsx — a throw here crashes the full page
    layout.tsx
```

### GOOD — each significant route segment has error.tsx
```tsx
// app/dashboard/error.tsx
'use client';
export default function DashboardError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert">
      <h2>Dashboard unavailable</h2>
      <p>{error.message}</p>
      <button onClick={reset}>Retry</button>
    </div>
  );
}
```

## Check B — auth guard missing from middleware.ts (NXR-002)

### Detection
Check if `middleware.ts` exists at the project root. Grep for session / auth checks inside it. If auth is only enforced in component bodies (via `useEffect` or render-time checks), SSR can serve protected pages before the redirect fires.

### BAD — middleware missing; only component guard present
```tsx
// No middleware.ts exists
// DashboardPage checks session in useEffect — too late for SSR
```

### GOOD — middleware enforces auth before the route handler runs
```ts
// middleware.ts
import { auth } from './auth';

export default auth((req) => {
  const isProtected = req.nextUrl.pathname.startsWith('/dashboard') ||
                      req.nextUrl.pathname.startsWith('/settings');
  if (isProtected && !req.auth) {
    return NextResponse.redirect(new URL('/login', req.url));
  }
});

export const config = { matcher: ['/((?!api|_next|.*\\..*).*)'] };
```

## Check C — Server Action without CSRF protection (NXR-003)

### Detection
Grep for `'use server'` functions called from Client Components. Check if the calling code or middleware validates that the `Origin` header matches the expected host. Next.js does not add CSRF headers to Server Actions automatically.

### BAD — Server Action callable from any domain
```ts
// app/actions.ts
'use server';
export async function deleteAccount(userId: string) {
  await db.users.delete({ where: { id: userId } });
  // no origin check — a cross-origin form can invoke this
}
```

### GOOD — origin validated in middleware before Server Actions are reached
```ts
// middleware.ts — added CSRF gate
export function middleware(request: NextRequest) {
  if (request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (origin && origin !== process.env.NEXT_PUBLIC_APP_URL) {
      return new NextResponse('Forbidden', { status: 403 });
    }
  }
  return NextResponse.next();
}
```

## Check D — next/head used in App Router (NXR-004)

### Detection
Grep for `import Head from 'next/head'` in `app/` directory files. The App Router uses the `metadata` export or `generateMetadata` function instead; `next/head` is for the Pages Router.

### BAD — next/head in App Router
```tsx
// app/dashboard/page.tsx
import Head from 'next/head';

export default function DashboardPage() {
  return (
    <>
      <Head><title>Dashboard</title><meta name="description" content="Your dashboard" /></Head>
      <Dashboard />
    </>
  );
}
```

### GOOD — metadata export in App Router
```tsx
// app/dashboard/page.tsx
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Dashboard',
  description: 'Your personal dashboard',
};

export default function DashboardPage() {
  return <Dashboard />;
}
```

## Check E — route group naming undocumented (NXR-005)

### Detection
Check `app/` for route group directories like `(marketing)`, `(app)`, `(auth)`. If their purpose is not explained in a co-located `README.md` or in `CLAUDE.md`, future contributors cannot predict URL structure.

### BAD — cryptic route group names
```
app/
  (a)/page.tsx
  (b)/dashboard/page.tsx
  (c)/auth/login/page.tsx
```

### GOOD — descriptive group names with documented intent
```
app/
  (marketing)/           # public marketing pages — no auth required
    page.tsx
    about/page.tsx
  (authenticated)/       # all routes under here require a valid session
    dashboard/page.tsx
    settings/page.tsx
  (auth)/                # login/register flows — redirects to /dashboard if already authed
    login/page.tsx
    register/page.tsx
```

## Check F — missing loading.tsx on data-heavy route (NXR-006)

### Detection
Walk `app/` for route segments containing a `page.tsx` with `async` Server Components that query a database or external API. If `loading.tsx` is absent, the user sees nothing until all data resolves.

### BAD — data-heavy page has no loading state
```
app/reports/
  page.tsx  # async Server Component — may take 2s; user sees blank screen
  # no loading.tsx
```

### GOOD — loading.tsx provides instant skeleton
```tsx
// app/reports/loading.tsx
export default function ReportsLoading() {
  return (
    <div aria-label="Loading reports">
      <Skeleton className="h-8 w-48 mb-4" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
```

## Check G — parallel / intercepting routes without documented intent (NXR-007)

### Detection
Grep for `@` folders (parallel routes) or `(.)`, `(..)` segments (intercepting routes) in the `app/` directory. Verify each has a comment or `README.md` explaining the intended UX (e.g. "shows photo in a modal when navigating from the feed, full page on direct URL").

### BAD — intercepting route with no explanation
```
app/
  @modal/
    (.)photos/[id]/page.tsx  # why does this exist? what does it intercept?
```

### GOOD — intent documented alongside the route
```
app/
  @modal/
    (.)photos/[id]/
      page.tsx
      README.md   # "Intercepts /photos/:id when navigating within /feed.
                  #  Renders photo in a modal overlay. Direct URL shows full page."
```

## Checklist

- [ ] Every route segment with async data has an `error.tsx` boundary
- [ ] `middleware.ts` enforces authentication before protected routes are reached
- [ ] Server Actions protected against cross-origin calls via origin check in middleware
- [ ] No `import Head from 'next/head'` in `app/` — use `metadata` export instead
- [ ] Route group directories have descriptive names documented in README or CLAUDE.md
- [ ] Data-heavy route segments have a `loading.tsx` for instant feedback
- [ ] Parallel / intercepting routes include a comment explaining the UX intent
