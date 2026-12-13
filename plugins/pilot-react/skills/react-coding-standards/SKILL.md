---
name: react-coding-standards
description: Reviews React components for coding standards including function components, hook rules, key props, TypeScript types, and fragment usage.
when_to_use: react component, class component, hook rules, key prop, PropTypes, anonymous export, fragment, coding standards
applies_to: react>=18
---

<!-- Version index: RCS-001..RCS-007 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RCS-001 | P1 | Class component used instead of function component |
| RCS-002 | P1 | React hook called conditionally or inside loop |
| RCS-003 | P2 | Component file exports multiple unrelated components |
| RCS-004 | P1 | Array render missing stable key prop or uses index as key |
| RCS-005 | P2 | Props typed with PropTypes instead of TypeScript interface |
| RCS-006 | P2 | Default export is an anonymous arrow function |
| RCS-007 | P2 | Unnecessary fragment wrapping when single child exists |

## Check A — class component (RCS-001)

### Detection
Grep for `extends React.Component` or `extends Component` in `.tsx`/`.jsx` files.

### BAD — class component in modern codebase
```tsx
class UserCard extends React.Component<{ userId: string }> {
  render() {
    return <div>{this.props.userId}</div>;
  }
}
```

### GOOD — function component
```tsx
function UserCard({ userId }: { userId: string }) {
  return <div>{userId}</div>;
}
```

## Check B — conditional hook call (RCS-002)

### Detection
Grep for `if (` or `for (` / `while (` before `use[A-Z]` calls within a component body.

### BAD — hook inside conditional
```tsx
function ProductList({ isAdmin }: { isAdmin: boolean }) {
  if (isAdmin) {
    const [items, setItems] = useState<string[]>([]); // ❌ violates Rules of Hooks
  }
  return <div />;
}
```

### GOOD — hook at top level, conditional logic inside
```tsx
function ProductList({ isAdmin }: { isAdmin: boolean }) {
  const [items, setItems] = useState<string[]>([]);
  if (!isAdmin) return null;
  return <ul>{items.map(i => <li key={i}>{i}</li>)}</ul>;
}
```

## Check C — multiple unrelated exports (RCS-003)

### Detection
Count `export function` / `export const` declarations per file; flag when >1 unrelated component is exported.

### BAD — two unrelated components in one file
```tsx
// UserCard.tsx
export function UserCard() { return <div />; }
export function ProductBadge() { return <span />; } // ❌ unrelated
```

### GOOD — one primary export per file
```tsx
// UserCard.tsx
export function UserCard() { return <div />; }
// ProductBadge.tsx — separate file
export function ProductBadge() { return <span />; }
```

## Check D — missing or index-based key prop (RCS-004)

### Detection
Grep for `.map(` without a following `key=` prop, or `key={index}` / `key={i}` in JSX.

### BAD — index used as key in sorted list
```tsx
function OrderList({ orders }: { orders: Order[] }) {
  return (
    <ul>
      {orders.map((order, index) => (
        <li key={index}>{order.name}</li> // ❌ breaks on sort/filter
      ))}
    </ul>
  );
}
```

### GOOD — stable entity ID as key
```tsx
function OrderList({ orders }: { orders: Order[] }) {
  return (
    <ul>
      {orders.map(order => (
        <li key={order.id}>{order.name}</li>
      ))}
    </ul>
  );
}
```

## Check E — PropTypes instead of TypeScript (RCS-005)

### Detection
Grep for `import PropTypes` or `.propTypes =` in `.tsx` files.

### BAD — PropTypes in a TypeScript file
```tsx
import PropTypes from 'prop-types';
function Badge({ label }: any) { return <span>{label}</span>; }
Badge.propTypes = { label: PropTypes.string.isRequired }; // ❌
```

### GOOD — TypeScript interface
```tsx
interface BadgeProps { label: string; }
function Badge({ label }: BadgeProps) { return <span>{label}</span>; }
```

## Check F — anonymous default export (RCS-006)

### Detection
Grep for `export default (` or `export default function(` (unnamed) in component files.

### BAD — anonymous arrow function default export
```tsx
export default ({ title }: { title: string }) => (
  <h1>{title}</h1> // ❌ shows as "Component" in React DevTools
);
```

### GOOD — named function default export
```tsx
function PageHeader({ title }: { title: string }) {
  return <h1>{title}</h1>;
}
export default PageHeader;
```

## Check G — unnecessary fragment (RCS-007)

### Detection
Grep for `<>` or `<React.Fragment>` wrapping a single child element.

### BAD — fragment with single child
```tsx
function Avatar({ src }: { src: string }) {
  return (
    <>
      <img src={src} alt="avatar" /> {/* ❌ fragment unnecessary */}
    </>
  );
}
```

### GOOD — return single element directly
```tsx
function Avatar({ src }: { src: string }) {
  return <img src={src} alt="avatar" />;
}
```

## Checklist

- [ ] No class components (`extends Component`) in the codebase
- [ ] All hooks called unconditionally at component top level
- [ ] Each file exports one primary component
- [ ] All `.map()` renders use stable entity IDs as `key`
- [ ] No `PropTypes` imports in `.tsx` files
- [ ] All default-exported components are named functions
- [ ] No fragments wrapping a single child
