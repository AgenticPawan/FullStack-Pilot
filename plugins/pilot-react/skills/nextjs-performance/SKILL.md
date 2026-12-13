---
name: nextjs-performance
description: Reviews Next.js performance for missing next/image and next/font usage, absent static generation, unmonitored bundle size, and misconfigured ISR revalidation.
when_to_use: next.js performance, next/image, next/font, generateStaticParams, bundle analyzer, ISR, revalidate, edge runtime
applies_to: nextjs>=13
---

<!-- Version index: NXP-001..NXP-006 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| NXP-001 | P1 | img tag used instead of next/image (no optimization, layout shift) |
| NXP-002 | P1 | Google Font loaded via CSS @import instead of next/font (extra round-trip, FOUT) |
| NXP-003 | P2 | Dynamic route that could be statically generated lacks generateStaticParams |
| NXP-004 | P2 | No next/bundle-analyzer or equivalent; bundle size unmonitored |
| NXP-005 | P2 | ISR pages revalidate set to 0 or absent (every request server-renders) |
| NXP-006 | P3 | Route Handler used for latency-sensitive logic that fits Edge Middleware |

## Check A — raw img instead of next/image (NXP-001)

### Detection
Grep `app/**/*.tsx` and `components/**/*.tsx` for `<img ` (lowercase, not in a code block). The native `<img>` bypasses Next.js WebP conversion, responsive sizing, and lazy loading, causing Cumulative Layout Shift.

### BAD — raw img causes layout shift and no optimization
```tsx
function ProductCard({ product }: { product: Product }) {
  return (
    <div>
      <img src={product.imageUrl} className="product-image" />  {/* no width/height → CLS */}
      <h3>{product.name}</h3>
    </div>
  );
}
```

### GOOD — next/image with explicit dimensions
```tsx
import Image from 'next/image';

function ProductCard({ product }: { product: Product }) {
  return (
    <div>
      <Image
        src={product.imageUrl}
        alt={`Photo of ${product.name}`}
        width={400}
        height={300}
        className="product-image"
        sizes="(max-width: 768px) 100vw, 400px"
      />
      <h3>{product.name}</h3>
    </div>
  );
}
```

## Check B — Google Font via CSS @import (NXP-002)

### Detection
Grep `app/globals.css` and `styles/` for `@import url(` referencing `fonts.googleapis.com`. CSS `@import` is a render-blocking extra round-trip and causes FOUT (flash of unstyled text).

### BAD — @import blocks first paint
```css
/* app/globals.css */
/* Loading font from Google CDN via @import — render-blocking */
@import url('https://fonts.googleapis.com/css2?family=Inter&display=swap');
```

### GOOD — next/font inlines at build time with zero layout shift
```tsx
// app/layout.tsx
import { Inter } from 'next/font/google';

const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body>{children}</body>
    </html>
  );
}
```

## Check C — dynamic route without generateStaticParams (NXP-003)

### Detection
Grep `app/` for `[param]/page.tsx` files that do not export `generateStaticParams`. If the number of params is bounded and known at build time (product slugs, blog posts), static generation removes per-request server work.

### BAD — every request dynamically renders a known product page
```tsx
// app/products/[slug]/page.tsx — no generateStaticParams
export default async function ProductPage({ params }: { params: { slug: string } }) {
  const product = await fetchProduct(params.slug);
  return <ProductDetail product={product} />;
}
```

### GOOD — popular pages pre-rendered at build time
```tsx
// app/products/[slug]/page.tsx
export async function generateStaticParams() {
  const products = await fetchTopProducts(200); // pre-render top 200 at build
  return products.map((p) => ({ slug: p.slug }));
}

export default async function ProductPage({ params }: { params: { slug: string } }) {
  const product = await fetchProduct(params.slug, { next: { revalidate: 3600 } });
  return <ProductDetail product={product} />;
}
```

## Check D — no bundle analyzer (NXP-004)

### Detection
Check `package.json` for `@next/bundle-analyzer`. Without bundle monitoring, large dependency additions go undetected and Core Web Vitals degrade silently.

### BAD — no visibility into bundle size growth
```js
// next.config.ts — no bundle analysis configured
export default { reactStrictMode: true };
```

### GOOD — bundle analyzer available via ANALYZE env var
```js
// next.config.ts
import bundleAnalyzer from '@next/bundle-analyzer';

const withBundleAnalyzer = bundleAnalyzer({ enabled: process.env.ANALYZE === 'true' });

export default withBundleAnalyzer({ reactStrictMode: true });
```
```json
// package.json
{ "scripts": { "analyze": "ANALYZE=true next build" } }
```

## Check E — ISR revalidate misconfigured (NXP-005)

### Detection
Grep `app/` for `export const revalidate = 0` or `fetch` calls with `cache: 'no-store'` on pages that could benefit from caching. `revalidate: 0` forces a server-render on every request.

### BAD — revalidate 0 means every request is server-rendered
```tsx
// app/blog/[slug]/page.tsx
export const revalidate = 0; // equivalent to force-dynamic — no ISR benefit
```

### GOOD — appropriate ISR interval per content freshness requirement
```tsx
// app/blog/[slug]/page.tsx
export const revalidate = 3600; // regenerate at most once per hour

// For highly dynamic content, use on-demand revalidation triggered by webhooks:
// import { revalidatePath } from 'next/cache';
// await revalidatePath('/blog/[slug]', 'page');
```

## Check F — Route Handler instead of Edge Middleware (NXP-006)

### Detection
Grep `app/api/*/route.ts` for handlers that only do header inspection, auth redirection, or simple request transformation. These patterns are better handled in `middleware.ts` at the edge.

### BAD — Route Handler runs in full Node.js runtime for simple redirect logic
```ts
// app/api/check-auth/route.ts
export async function GET(req: Request) {
  const session = await getSession(req);
  if (!session) return Response.redirect('/login');
  return Response.json({ ok: true });
}
// Called by every protected page — adds Node.js cold-start latency
```

### GOOD — equivalent logic in Edge Middleware runs at the CDN edge
```ts
// middleware.ts — runs at edge, near-zero latency
import { auth } from './auth';
export default auth((req) => {
  if (!req.auth) return NextResponse.redirect(new URL('/login', req.url));
});
export const config = { matcher: ['/dashboard/:path*'] };
```

## Checklist

- [ ] Zero raw `<img>` tags in JSX — all images use `next/image` with width and height
- [ ] No CSS `@import url('fonts.googleapis.com/...')` — use `next/font/google` instead
- [ ] Dynamic routes with bounded params export `generateStaticParams`
- [ ] `@next/bundle-analyzer` installed; `npm run analyze` script available
- [ ] No `revalidate = 0` on routes that could use ISR; on-demand revalidation for webhooks
- [ ] Request inspection / redirect logic in `middleware.ts`, not Route Handlers
