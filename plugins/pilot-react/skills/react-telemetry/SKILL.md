---
name: react-telemetry
description: Reviews React / Next.js apps for OpenTelemetry browser instrumentation, PII-free event payloads, trace-context propagation to the backend, hook encapsulation of telemetry calls, and test-time SDK mocking.
when_to_use: telemetry, opentelemetry, otel, tracing, APM, monitoring, instrumentation, PII events, traceparent, useTelemetry
applies_to: react>=18
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RTL-001 | P1 | No OTel browser SDK or equivalent instrumentation wired |
| RTL-002 | P1 | Telemetry events contain PII (email, name, userId in plain text) |
| RTL-003 | P1 | `traceparent` header absent on outbound API calls |
| RTL-004 | P2 | Telemetry calls scattered in component bodies instead of a shared hook |
| RTL-005 | P3 | Tests call real telemetry SDK (slow, noisy, requires network) |

---

## Check A — missing OTel browser SDK (RTL-001)

### Detection

Grep `package.json` for `@opentelemetry/sdk-trace-web`; absence signals no browser instrumentation.

### BAD — no instrumentation wired

```tsx
// main.tsx — no OTel bootstrap
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode><App /></StrictMode>
);
```

### GOOD — OTel web SDK initialised before React mounts

```tsx
// instrumentation.ts (loaded first in index.html / next.config.ts instrumentation hook)
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web';
import { ZoneContextManager } from '@opentelemetry/context-zone';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch';

const provider = new WebTracerProvider();
provider.addSpanProcessor(
  new BatchSpanProcessor(new OTLPTraceExporter({ url: '/v1/traces' }))
);
provider.register({ contextManager: new ZoneContextManager() });
registerInstrumentations({ instrumentations: [new FetchInstrumentation()] });
```

---

## Check B — PII in telemetry payloads (RTL-002)

### Detection

Grep for `track(` or `span.setAttribute(` with `email|userId|name|phone` as literal string values.

### BAD — PII leaked into event attributes

```tsx
function LoginButton({ user }: { user: User }) {
  const handleClick = () => {
    analytics.track('login_clicked', {
      email: user.email,      // RTL-002: PII
      name: user.displayName, // RTL-002: PII
    });
  };
  return <button onClick={handleClick}>Log in</button>;
}
```

### GOOD — opaque identifiers only

```tsx
function LoginButton({ user }: { user: User }) {
  const { track } = useTelemetry();
  const handleClick = () => {
    track('login_clicked', {
      userId: user.id,          // opaque surrogate key
      tenantId: user.tenantId,  // structural, not personal
    });
  };
  return <button onClick={handleClick}>Log in</button>;
}
```

---

## Check C — missing traceparent header (RTL-003)

### Detection

Grep fetch/axios call sites for `traceparent`; also check OTel FetchInstrumentation registration.

### BAD — no trace context propagated

```tsx
async function fetchOrders(userId: string) {
  const res = await fetch(`/api/orders?userId=${userId}`);
  return res.json();
}
```

### GOOD — FetchInstrumentation injects traceparent automatically

```tsx
// instrumentation.ts (already registered in Check A)
registerInstrumentations({
  instrumentations: [
    new FetchInstrumentation({
      propagateTraceHeaderCorsUrls: [/\/api\//],
    }),
  ],
});

// component — just fetch normally; header injected automatically
async function fetchOrders(userId: string) {
  const res = await fetch(`/api/orders?userId=${userId}`);
  return res.json();
}
```

---

## Check D — telemetry calls scattered in component bodies (RTL-004)

### Detection

Grep for direct `trace.getTracer(` or `analytics.track(` calls outside a `use*` hook file.

### BAD — telemetry inline in component

```tsx
import { trace } from '@opentelemetry/api';

export function ProductCard({ id }: { id: string }) {
  const tracer = trace.getTracer('product-card');
  const handleView = () => {
    const span = tracer.startSpan('product.viewed');
    span.setAttribute('product.id', id);
    span.end();
  };
  return <div onMouseEnter={handleView}>...</div>;
}
```

### GOOD — shared useTelemetry hook

```tsx
// hooks/useTelemetry.ts
import { trace } from '@opentelemetry/api';

const tracer = trace.getTracer('pilot-react-app');

export function useTelemetry() {
  const track = (name: string, attrs: Record<string, string | number>) => {
    const span = tracer.startSpan(name);
    Object.entries(attrs).forEach(([k, v]) => span.setAttribute(k, v));
    span.end();
  };
  return { track };
}

// component
export function ProductCard({ id }: { id: string }) {
  const { track } = useTelemetry();
  return <div onMouseEnter={() => track('product.viewed', { 'product.id': id })}>...</div>;
}
```

---

## Check E — real SDK called in tests (RTL-005)

### Detection

Grep test files for `@opentelemetry/api` import without a corresponding `vi.mock` / `jest.mock`.

### BAD — real OTel in unit test

```tsx
// ProductCard.test.tsx
import { render } from '@testing-library/react';
import { ProductCard } from './ProductCard';
// No mock — real SDK initialised, may try to export spans over the network
test('renders product', () => {
  render(<ProductCard id="p1" />);
});
```

### GOOD — SDK mocked at module level

```tsx
// ProductCard.test.tsx
import { vi } from 'vitest';
vi.mock('../hooks/useTelemetry', () => ({ useTelemetry: () => ({ track: vi.fn() }) }));

import { render, screen } from '@testing-library/react';
import { ProductCard } from './ProductCard';

test('renders product', () => {
  render(<ProductCard id="p1" />);
  expect(screen.getByRole('article')).toBeInTheDocument();
});
```

---

## Checklist

- [ ] `@opentelemetry/sdk-trace-web` and `@opentelemetry/instrumentation-fetch` in `package.json`
- [ ] Provider initialised before React mounts (instrumentation file or Next.js hook)
- [ ] No PII (email, name, phone) in span attributes or analytics events
- [ ] `FetchInstrumentation` configured with `propagateTraceHeaderCorsUrls`
- [ ] All telemetry access via a shared `useTelemetry` hook
- [ ] Test files mock `useTelemetry` or `@opentelemetry/api`
