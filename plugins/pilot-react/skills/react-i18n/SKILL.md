---
name: react-i18n
description: Reviews React internationalization for hardcoded English strings, missing ICU pluralization, locale-unaware number/date formatting, and absent RTL support.
when_to_use: i18n, internationalization, localization, next-intl, i18next, useTranslation, hardcoded string, plural, RTL, locale
applies_to: react>=18
---

<!-- Version index: RIN-001..RIN-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RIN-001 | P1 | Hardcoded English strings in JSX instead of translation keys |
| RIN-002 | P1 | Pluralization implemented with a ternary instead of ICU plural syntax |
| RIN-003 | P2 | Number / date formatted without an explicit locale argument |
| RIN-004 | P2 | RTL layout not supported (no dir="rtl" switch or logical CSS) |
| RIN-005 | P2 | Translation key namespace collisions (all keys in one flat namespace) |

## Check A — hardcoded English strings (RIN-001)

### Detection
Grep for string literals in JSX that are user-visible text: `>Welcome`, `>Save`, `>Cancel`, or similar text between angle brackets. All user-visible text must go through the i18n library.

### BAD — English strings hardcoded in JSX
```tsx
function WelcomeBanner({ name }: { name: string }) {
  return (
    <div>
      <h1>Welcome back, {name}!</h1>
      <p>You have new notifications.</p>
      <button>View notifications</button>
    </div>
  );
}
```

### GOOD — all strings via translation keys (next-intl)
```tsx
import { useTranslations } from 'next-intl';

function WelcomeBanner({ name }: { name: string }) {
  const t = useTranslations('dashboard');
  return (
    <div>
      <h1>{t('welcomeBack', { name })}</h1>
      <p>{t('newNotifications')}</p>
      <button>{t('viewNotifications')}</button>
    </div>
  );
}
// messages/en.json: { "dashboard": { "welcomeBack": "Welcome back, {name}!", ... } }
```

## Check B — ternary pluralization (RIN-002)

### Detection
Grep for `count === 1 ? '...' : '...'` or `count > 1 ?` patterns in JSX string interpolations. ICU plural syntax handles all plural forms including zero, one, few, many, and other categories.

### BAD — ternary does not cover all plural forms (Arabic has 6)
```tsx
<p>{count} {count === 1 ? 'item' : 'items'} selected</p>
```

### GOOD — ICU plural syntax via next-intl
```tsx
// messages/en.json:
// { "selection": { "itemCount": "{count, plural, =0 {No items} one {# item} other {# items}} selected" } }
const t = useTranslations('selection');
<p>{t('itemCount', { count })}</p>
```

## Check C — locale-unaware number / date formatting (RIN-003)

### Detection
Grep for `.toLocaleString()` without an explicit locale argument, `new Date().toLocaleDateString()` without a locale, or `Intl.NumberFormat()` without a locale.

### BAD — formatting depends on the browser's locale setting
```tsx
<td>{price.toLocaleString()}</td>          // differs between browsers
<td>{new Date(order.date).toLocaleDateString()}</td>  // locale-dependent
```

### GOOD — explicit locale via next-intl useFormatter
```tsx
import { useFormatter } from 'next-intl';

function OrderRow({ order }: { order: Order }) {
  const format = useFormatter();
  return (
    <tr>
      <td>{format.number(order.price, { style: 'currency', currency: 'USD' })}</td>
      <td>{format.dateTime(new Date(order.date), { dateStyle: 'medium' })}</td>
    </tr>
  );
}
```

## Check D — no RTL layout support (RIN-004)

### Detection
Check the root layout for a `dir` prop on `<html>`. Check CSS for `margin-left`/`margin-right` or `padding-left`/`padding-right` where logical properties (`margin-inline-start`, `padding-inline-end`) should be used instead.

### BAD — layout hard-wired for LTR
```tsx
// app/layout.tsx
<html lang={locale}>   {/* no dir attribute */}
```
```css
.sidebar { margin-left: 16px; } /* flips wrong in RTL */
```

### GOOD — dir attribute set from locale; logical CSS properties
```tsx
// app/layout.tsx
import { getLangDir } from 'rtl-detect';

export default async function RootLayout({ children, params: { locale } }: Props) {
  return (
    <html lang={locale} dir={getLangDir(locale)}>
      <body>{children}</body>
    </html>
  );
}
```
```css
.sidebar { margin-inline-start: 16px; } /* correct in both LTR and RTL */
```

## Check E — flat translation namespace (RIN-005)

### Detection
Check `messages/en.json` (or equivalent). If all keys are top-level (no nesting), collisions are inevitable as the app grows. Each feature / page should own its own namespace.

### BAD — all keys in one flat object
```json
// messages/en.json
{
  "save": "Save",
  "cancel": "Cancel",
  "welcomeBack": "Welcome back",
  "viewOrder": "View order",
  "deleteOrder": "Delete order"
}
```

### GOOD — namespaced by feature
```json
// messages/en.json
{
  "common": { "save": "Save", "cancel": "Cancel" },
  "dashboard": { "welcomeBack": "Welcome back, {name}!" },
  "orders": { "view": "View order", "delete": "Delete order" }
}
```
```tsx
// Use the namespace in the component:
const t = useTranslations('orders');
<button>{t('delete')}</button>
```

## Checklist

- [ ] Zero user-visible string literals in JSX — all go through the i18n library
- [ ] Pluralization uses ICU `{count, plural, one{...} other{...}}` syntax
- [ ] Numbers and dates formatted via `useFormatter` or `Intl.*` with explicit locale
- [ ] Root layout sets `dir={getLangDir(locale)}` on `<html>`; CSS uses logical properties
- [ ] Translation keys organized by feature namespace, not a single flat object
