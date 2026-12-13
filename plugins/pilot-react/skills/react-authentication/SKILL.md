---
name: react-authentication
description: Reviews React authentication for insecure token storage, missing PKCE flow, absent server-side session guards, and NextAuth.js configuration issues.
when_to_use: authentication, auth, token storage, localStorage, PKCE, OAuth, NextAuth, protected route, session, refresh token
applies_to: react>=18
---

<!-- Version index: RAU-001..RAU-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RAU-001 | P0 | Auth token stored in localStorage (accessible to XSS) |
| RAU-002 | P0 | OAuth implicit flow instead of PKCE (token exposed in URL fragment) |
| RAU-003 | P1 | Protected route checks client-side state only, not server session |
| RAU-004 | P1 | Refresh token rotation absent (long-lived access token) |
| RAU-005 | P1 | next-auth session uses a secret literal instead of an environment variable |
| RAU-006 | P2 | Auth redirect does not preserve the deep-link the user requested |

## Check A — token in localStorage (RAU-001)

### Detection
Grep for `localStorage.setItem` with values named `token`, `access_token`, `jwt`, or `auth`. Also grep for `localStorage.getItem` used in auth headers.

### BAD — JWT stored in localStorage (XSS-readable)
```tsx
// loginService.ts
function handleLoginSuccess(accessToken: string) {
  localStorage.setItem('access_token', accessToken); // any script on the page can read this
  axios.defaults.headers.common['Authorization'] = `Bearer ${accessToken}`;
}
```

### GOOD — httpOnly cookie set by the server; never touched by JS
```tsx
// Server sets: Set-Cookie: session=<token>; HttpOnly; Secure; SameSite=Strict; Path=/
// Client never stores the token — the browser sends the cookie automatically.
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [MicrosoftEntraID({ clientId: process.env.AUTH_CLIENT_ID! })],
  session: { strategy: 'database' }, // token never leaves the server
});
```

## Check B — OAuth implicit flow (RAU-002)

### Detection
Grep for `response_type=token` in OAuth config or any MSAL config using `ResponseType.Token`.

### BAD — implicit flow exposes token in URL fragment
```tsx
const request = { scopes: ['user.read'], responseType: 'token' }; // implicit — AVOID
await msalInstance.loginPopup(request);
```

### GOOD — PKCE flow keeps token exchange server-side
```tsx
// MSAL defaults to Auth Code + PKCE since v2 — ensure no responseType override
const request = { scopes: ['user.read'] }; // PKCE by default
await msalInstance.loginRedirect(request);
```

## Check C — client-side only route guard (RAU-003)

### Detection
Grep for `useEffect(() => { if (!user) router.push('/login') }`. Guards in `useEffect` fire after the SSR render, briefly exposing protected content.

### BAD — guard runs after render (SSR bypass)
```tsx
function DashboardPage() {
  const { user, loading } = useAuth();
  useEffect(() => {
    if (!loading && !user) router.push('/login');
  }, [user, loading]);
  return <Dashboard />; // visible briefly during SSR before redirect
}
```

### GOOD — server-side session check in Next.js middleware
```tsx
// middleware.ts
import { auth } from './auth';
export default auth((req) => {
  if (!req.auth) return NextResponse.redirect(new URL('/login', req.url));
});
export const config = { matcher: ['/dashboard/:path*', '/settings/:path*'] };
```

## Check D — no refresh token rotation (RAU-004)

### Detection
Check the auth library config for a `jwt` callback that checks token expiry and rotates the access token.

### BAD — access token used forever (no refresh)
```tsx
export const authOptions: NextAuthOptions = {
  session: { strategy: 'jwt', maxAge: 30 * 24 * 60 * 60 }, // 30-day JWT, never refreshed
  callbacks: {
    async jwt({ token }) { return token; }
  },
};
```

### GOOD — access token refreshed silently before expiry
```tsx
callbacks: {
  async jwt({ token, account }) {
    if (account) return { ...token, accessToken: account.access_token, expiresAt: account.expires_at! };
    if (Date.now() < token.expiresAt * 1000 - 60_000) return token;
    return refreshAccessToken(token); // rotate before expiry
  },
},
```

## Check E — NextAuth secret not from environment (RAU-005)

### Detection
Grep for `secret:` in `NextAuth()` / `Auth()` config where the value is a string literal (not `process.env.*`).

### BAD — secret literal in source code
```tsx
export const authOptions: NextAuthOptions = {
  secret: '<replace-with-env-var>', // any literal value here gets committed to git
};
```

### GOOD — secret from environment variable only
```tsx
export const { handlers, auth } = NextAuth({
  secret: process.env.AUTH_SECRET, // from .env.local — never committed
});
// Generate: openssl rand -base64 32
// Add AUTH_SECRET= to .env.local and to your CI secrets vault.
```

## Check F — auth redirect loses deep link (RAU-006)

### Detection
Grep for `router.push('/login')` without preserving `pathname` + `search` as a `callbackUrl`.

### BAD — user always lands on /dashboard after login
```tsx
if (!session) {
  router.push('/login'); // deep link to /reports?date=today is lost
}
```

### GOOD — callbackUrl preserved through the login flow
```tsx
if (!session) {
  const callbackUrl = encodeURIComponent(pathname + search);
  router.push(`/login?callbackUrl=${callbackUrl}`);
}
// After successful login:
const { callbackUrl } = router.query;
router.replace(typeof callbackUrl === 'string' ? callbackUrl : '/dashboard');
```

## Checklist

- [ ] Zero `localStorage.setItem` calls storing auth tokens
- [ ] OAuth configured as PKCE, never implicit flow
- [ ] Route protection enforced in `middleware.ts`, not client-side useEffect
- [ ] Access tokens are refreshed before expiry (silent renew / rotation)
- [ ] `AUTH_SECRET` from environment variable, never a string literal in source
- [ ] Auth redirects preserve the original deep-link via `callbackUrl`
