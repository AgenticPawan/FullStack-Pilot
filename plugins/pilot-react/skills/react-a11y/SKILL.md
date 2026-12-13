---
name: react-a11y
description: Reviews React components for accessibility issues including semantic HTML, ARIA misuse, focus management, keyboard navigation, and reduced-motion support.
when_to_use: accessibility, a11y, aria, keyboard, focus, semantic html, wcag, screen reader, reduced motion, skip link
applies_to: react>=18
---

<!-- Version index: RA11-001..RA11-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RA11-001 | P1 | Interactive element implemented as div onClick instead of button |
| RA11-002 | P1 | Modal / dialog does not trap focus or restore focus on close |
| RA11-003 | P1 | Image has empty or missing alt text |
| RA11-004 | P2 | ARIA role used where semantic HTML element exists |
| RA11-005 | P2 | Form input not associated with its label |
| RA11-006 | P2 | Animated content has no prefers-reduced-motion media query |
| RA11-007 | P2 | Page has no skip-to-main-content link |

## Check A — div as interactive element (RA11-001)

### Detection
Grep for `<div onClick=` or `<span onClick=`. WCAG 1.3.1 and 4.1.2 require interactive controls to be focusable and operable by keyboard.

### BAD — div with click handler is not keyboard-accessible
```tsx
function ActionCard({ onSelect, label }: { onSelect: () => void; label: string }) {
  return (
    <div onClick={onSelect} className="card">  {/* no tab stop, no Enter key */}
      {label}
    </div>
  );
}
```

### GOOD — button is focusable, keyboard-operable, and announced by screen readers
```tsx
function ActionCard({ onSelect, label }: { onSelect: () => void; label: string }) {
  return (
    <button onClick={onSelect} className="card">
      {label}
    </button>
  );
}
```

## Check B — modal without focus trap (RA11-002)

### Detection
Grep for modal / dialog components. Check for `focus-trap-react`, `@radix-ui/react-dialog`, or a custom `useEffect` that calls `.focus()` on the modal container. WCAG 2.1.2 requires that keyboard focus does not leave a modal.

### BAD — focus escapes modal; screen reader users can interact with background
```tsx
function Modal({ onClose, children }: ModalProps) {
  return (
    <div role="dialog" aria-modal="true">
      {children}
      <button onClick={onClose}>Close</button>
      {/* focus not trapped — Tab reaches background content */}
    </div>
  );
}
```

### GOOD — Radix Dialog traps focus and restores it on close
```tsx
import * as Dialog from '@radix-ui/react-dialog';

function ConfirmDialog({ onConfirm, trigger }: ConfirmDialogProps) {
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content aria-describedby="confirm-desc">
          <Dialog.Title>Confirm action</Dialog.Title>
          <p id="confirm-desc">This cannot be undone.</p>
          <Dialog.Close asChild>
            <button onClick={onConfirm}>Confirm</button>
          </Dialog.Close>
          <Dialog.Close asChild>
            <button>Cancel</button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
```

## Check C — missing or empty alt text (RA11-003)

### Detection
Grep for `<img` without an `alt` prop, or `alt=""` on non-decorative images. WCAG 1.1.1 requires a text alternative for non-decorative images. Decorative images must use `alt=""`.

### BAD — image with no alt text
```tsx
function ProductCard({ product }: { product: Product }) {
  return (
    <div>
      <img src={product.imageUrl} />  {/* missing alt — screen reader reads the filename */}
      <span>{product.name}</span>
    </div>
  );
}
```

### GOOD — descriptive alt for meaningful images; empty alt for decorative ones
```tsx
function ProductCard({ product }: { product: Product }) {
  return (
    <div>
      <img src={product.imageUrl} alt={`Photo of ${product.name}`} />
      <img src="/decorative-wave.svg" alt="" role="presentation" />
    </div>
  );
}
```

## Check D — ARIA role masking semantic element (RA11-004)

### Detection
Grep for `role="button"` on `<div>` or `<span>`, `role="heading"` on `<div>`, or `role="list"` on `<div>` where a native element would work. Per WCAG 1.3.1, prefer semantic HTML.

### BAD — custom role on a div
```tsx
<div role="button" tabIndex={0} onClick={handleClick}>
  Save
</div>
```

### GOOD — native button with correct semantics
```tsx
<button type="button" onClick={handleClick}>Save</button>
```

## Check E — input not associated with label (RA11-005)

### Detection
Grep for `<input` without a matching `<label htmlFor=` or `aria-labelledby`. WCAG 1.3.1 and 4.1.2 require every input to have a programmatic label.

### BAD — placeholder used as the only label
```tsx
<input type="email" placeholder="Email address" />
{/* placeholder disappears on focus and is not announced by some screen readers */}
```

### GOOD — visible label associated via htmlFor
```tsx
<div>
  <label htmlFor="email">Email address</label>
  <input id="email" type="email" placeholder="you@company.com" aria-required="true" />
</div>
```

## Check F — no prefers-reduced-motion support (RA11-006)

### Detection
Grep for `animation`, `transition`, or `@keyframes` in CSS / `animate()` in JS. Check if there is a `@media (prefers-reduced-motion: reduce)` block disabling them. WCAG 2.3.3 (AAA) and many design systems require this.

### BAD — animation with no motion preference check
```tsx
// styles.module.css
.spinner {
  animation: spin 1s linear infinite;
}
```

### GOOD — animation disabled when user opts out
```tsx
// styles.module.css
.spinner {
  animation: spin 1s linear infinite;
}
@media (prefers-reduced-motion: reduce) {
  .spinner { animation: none; }
}
```

## Check G — no skip-to-main link (RA11-007)

### Detection
Grep `RootLayout.tsx` / `app/layout.tsx` for a `<a href="#main">` skip link. WCAG 2.4.1 (Level A) requires a mechanism to skip repeated navigation.

### BAD — keyboard users must tab through the entire nav on every page
```tsx
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />        {/* 20+ focusable links */}
        <main>{children}</main>
      </body>
    </html>
  );
}
```

### GOOD — skip link targets the main content region
```tsx
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main-content" className="skip-link">Skip to main content</a>
        <Nav />
        <main id="main-content" tabIndex={-1}>{children}</main>
      </body>
    </html>
  );
}
// .skip-link { position: absolute; transform: translateY(-100%); }
// .skip-link:focus { transform: translateY(0); }
```

## Checklist

- [ ] No `<div onClick>` or `<span onClick>` — use `<button>` or `<a>`
- [ ] All modals / dialogs trap focus and restore it on close
- [ ] Every `<img>` has an `alt` prop (descriptive or empty for decorative)
- [ ] ARIA roles only used when no semantic HTML equivalent exists
- [ ] Every `<input>` associated with a visible `<label>` or `aria-labelledby`
- [ ] All animations wrapped in `@media (prefers-reduced-motion: reduce)`
- [ ] Root layout includes a skip-to-main-content link
