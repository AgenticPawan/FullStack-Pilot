---
name: react-security
description: Reviews React / Next.js code for XSS via dangerouslySetInnerHTML, insecure token storage, missing CSP nonce, eval injection, CSRF on Server Actions, open redirects, and unvalidated JSON.parse.
when_to_use: react security, XSS, dangerouslySetInnerHTML, localStorage token, CSP nonce, eval injection, CSRF server action, open redirect, JSON parse
applies_to: react>=18
---

<!-- Version index: RSE-001..RSE-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RSE-001 | P0 | `dangerouslySetInnerHTML` without DOMPurify sanitization |
| RSE-002 | P0 | Auth token stored in localStorage |
| RSE-003 | P1 | CSP nonce missing on Next.js `<Script>` or inline scripts |
| RSE-004 | P0 | `eval()` or `new Function()` called with user input |
| RSE-005 | P1 | CSRF protection absent on Next.js Server Actions |
| RSE-006 | P1 | `href` or `src` set to user-controlled URL without validation |
| RSE-007 | P1 | `JSON.parse` result spread into state without schema validation |

## Check A — dangerouslySetInnerHTML without sanitization (RSE-001)

### Detection
Grep for `dangerouslySetInnerHTML` and confirm absence of `DOMPurify.sanitize` call wrapping the value.

### BAD — raw HTML from user/API injected directly
```tsx
function RichText({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: html }} />; // ❌ XSS
}
```

### GOOD — sanitize before setting
```tsx
import DOMPurify from 'dompurify';
function RichText({ html }: { html: string }) {
  return <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html) }} />;
}
```

## Check B — auth token in localStorage (RSE-002)

### Detection
Grep for `localStorage.setItem` with token-related keys (`token`, `access_token`, `jwt`, `auth`).

### BAD — token stored in localStorage
```tsx
function handleLogin(token: string) {
  localStorage.setItem('access_token', token); // ❌ accessible to XSS
}
```

### GOOD — use httpOnly cookie via server or memory
```tsx
// Server sets httpOnly cookie; client never sees the token raw.
// If in-memory is required, store in a module-scoped variable, not localStorage.
let accessToken: string | null = null;
export function setToken(t: string) { accessToken = t; }
export function getToken() { return accessToken; }
```

## Check C — missing CSP nonce on Next.js Script (RSE-003)

### Detection
Grep for `<Script` without a `nonce` prop in App Router layouts; check `next.config` for `headers()` CSP directive.

### BAD — inline Script without nonce
```tsx
// app/layout.tsx
import Script from 'next/script';
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html><body>{children}<Script src="/analytics.js" /></body></html>; // ❌
}
```

### GOOD — pass nonce from middleware header
```tsx
import { headers } from 'next/headers';
import Script from 'next/script';
export default function Layout({ children }: { children: React.ReactNode }) {
  const nonce = headers().get('x-nonce') ?? '';
  return <html><body>{children}<Script src="/analytics.js" nonce={nonce} /></body></html>;
}
```

## Check D — eval with user input (RSE-004)

### Detection
Grep for `eval(` or `new Function(` where the argument is derived from props, state, URL params, or API data.

### BAD — eval on user-supplied formula
```tsx
function Calculator({ formula }: { formula: string }) {
  const result = eval(formula); // ❌ arbitrary code execution
  return <span>{result}</span>;
}
```

### GOOD — use a safe expression parser
```tsx
import { evaluate } from 'mathjs';
function Calculator({ formula }: { formula: string }) {
  const result = evaluate(formula); // safe sandboxed evaluator
  return <span>{result}</span>;
}
```

## Check E — missing CSRF check on Server Actions (RSE-005)

### Detection
Grep `'use server'` files for the absence of an origin / host header check at the top of each exported action.

### BAD — Server Action without origin check
```tsx
'use server';
export async function deleteAccount(userId: string) {
  await db.users.delete(userId); // ❌ no CSRF protection
}
```

### GOOD — verify origin header in middleware or action
```tsx
'use server';
import { headers } from 'next/headers';
export async function deleteAccount(userId: string) {
  const origin = headers().get('origin');
  if (origin !== process.env.NEXT_PUBLIC_APP_URL) throw new Error('Forbidden');
  await db.users.delete(userId);
}
```

## Check F — user-controlled href / src (RSE-006)

### Detection
Grep for `href={` or `src={` where the value comes from props, state, or URL params without a URL allowlist check.

### BAD — open redirect via user-supplied href
```tsx
function NavLink({ url }: { url: string }) {
  return <a href={url}>Go</a>; // ❌ could be javascript: or external site
}
```

### GOOD — validate URL is a relative path or allowed domain
```tsx
function NavLink({ url }: { url: string }) {
  const safe = url.startsWith('/') ? url : '/';
  return <a href={safe}>Go</a>;
}
```

## Check G — JSON.parse without schema validation (RSE-007)

### Detection
Grep for `JSON.parse(` followed by a spread `...` or direct assignment into state without a Zod/Yup parse call.

### BAD — parsed JSON spread into state blindly
```tsx
const raw = localStorage.getItem('prefs');
const prefs = { ...JSON.parse(raw ?? '{}') }; // ❌ unvalidated shape
setPrefs(prefs);
```

### GOOD — parse through a schema
```tsx
import { z } from 'zod';
const PrefsSchema = z.object({ theme: z.enum(['light', 'dark']), lang: z.string() });
const raw = localStorage.getItem('prefs');
const prefs = PrefsSchema.parse(JSON.parse(raw ?? '{}'));
setPrefs(prefs);
```

## Checklist

- [ ] No `dangerouslySetInnerHTML` without DOMPurify wrapping
- [ ] Auth tokens stored in httpOnly cookies or memory, never localStorage
- [ ] Next.js layouts pass CSP nonce to `<Script>` components
- [ ] No `eval()` or `new Function()` with user-controlled input
- [ ] Server Actions validate `origin` header before mutating data
- [ ] All user-supplied URLs validated against allowlist before use in `href`/`src`
- [ ] `JSON.parse` results validated through Zod/Yup before state assignment
