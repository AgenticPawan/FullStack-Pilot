---
name: react-lint-governance
description: Reviews React project ESLint and Prettier configuration for missing react-hooks plugin, absent TypeScript strict mode, disabled rules without justification, and no CI lint gate.
when_to_use: eslint, prettier, lint, typescript-eslint, react-hooks, exhaustive-deps, strict, CI lint, eslint-disable
applies_to: react>=18
---

<!-- Version index: RLG-001..RLG-005 -->

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| RLG-001 | P2 | eslint-plugin-react-hooks not installed or exhaustive-deps disabled |
| RLG-002 | P2 | typescript-eslint not at strict or strictTypeChecked level |
| RLG-003 | P2 | ESLint disable comments used without a justification comment |
| RLG-004 | P2 | Prettier not configured or inconsistently applied |
| RLG-005 | P1 | No ESLint or Prettier step in CI |

## Check A — missing react-hooks plugin (RLG-001)

### Detection
Check `package.json` for `eslint-plugin-react-hooks`. Then check the ESLint config for `rules: { 'react-hooks/exhaustive-deps': 'error' }`. Missing this rule silently allows stale closure bugs.

### BAD — hooks rules not enforced
```js
// eslint.config.mjs — no react-hooks plugin configured
export default [
  { rules: { 'no-unused-vars': 'error' } },
];
```

### GOOD — react-hooks plugin at error level
```js
// eslint.config.mjs
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { plugins: { 'react-hooks': reactHooks } },
  { rules: {
    'react-hooks/rules-of-hooks': 'error',
    'react-hooks/exhaustive-deps': 'error',
  }},
];
```

## Check B — TypeScript not at strict level (RLG-002)

### Detection
Check `tsconfig.json` for `"strict": true` or the equivalent individual flags. Then check the ESLint config for `typescript-eslint` configured with `strictTypeChecked` or `strict`.

### BAD — permissive TypeScript config allows implicit any
```json
// tsconfig.json
{ "compilerOptions": { "target": "ES2022", "module": "ESNext" } }
// No strict flag — implicit any, no strictNullChecks
```

### GOOD — strict TypeScript + typescript-eslint strict rules
```json
// tsconfig.json
{ "compilerOptions": { "strict": true, "noUncheckedIndexedAccess": true } }
```
```js
// eslint.config.mjs
import tseslint from 'typescript-eslint';
export default tseslint.config(
  tseslint.configs.strictTypeChecked,
  { languageOptions: { parserOptions: { projectService: true } } },
);
```

## Check C — eslint-disable without justification (RLG-003)

### Detection
Grep for `// eslint-disable` or `/* eslint-disable` comments. Each should be followed on the same line or the next by a comment explaining why the rule is suppressed. Unjustified suppressions mask real bugs.

### BAD — rule disabled with no explanation
```tsx
// eslint-disable-next-line react-hooks/exhaustive-deps
useEffect(() => { fetchData(); }, []);
```

### GOOD — suppression justified with a reason
```tsx
// eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally runs once; fetchData is stable ref from useCallback
useEffect(() => { fetchData(); }, []);
```

## Check D — Prettier not configured or inconsistent (RLG-004)

### Detection
Check `package.json` for `prettier`. Run `npx prettier --check src/` and check if any files are inconsistently formatted. Also check that `.prettierrc` or `prettier.config.mjs` exists.

### BAD — no Prettier configuration
```json
// package.json — no prettier dependency or script
{ "devDependencies": { "typescript": "^5.0.0" } }
```

### GOOD — Prettier configured and enforced via format script
```json
// package.json
{
  "devDependencies": { "prettier": "^3.0.0" },
  "scripts": {
    "format": "prettier --write .",
    "format:check": "prettier --check ."
  }
}
```
```js
// prettier.config.mjs
export default { semi: true, singleQuote: true, printWidth: 100, trailingComma: 'all' };
```

## Check E — no lint step in CI (RLG-005)

### Detection
Check `.github/workflows/*.yml` for a step running `npm run lint` or `npx eslint`. Without a CI lint gate, lint errors accumulate silently and are only caught locally (or not at all).

### BAD — build passes with lint errors
```yaml
# .github/workflows/ci.yml
jobs:
  build:
    steps:
      - run: npm ci
      - run: npm run build
      # No lint step — ESLint errors never block merges
```

### GOOD — lint and format check gate the build
```yaml
jobs:
  build:
    steps:
      - run: npm ci
      - run: npm run lint           # ESLint — fails on any error
      - run: npm run format:check   # Prettier — fails if unformatted files found
      - run: npx tsc --noEmit      # Type check
      - run: npm run build
```

## Checklist

- [ ] `eslint-plugin-react-hooks` installed with `exhaustive-deps: 'error'`
- [ ] `tsconfig.json` has `"strict": true` and `typescript-eslint` at `strictTypeChecked`
- [ ] Every `eslint-disable` comment includes a one-line justification
- [ ] `.prettierrc` / `prettier.config.mjs` present; `format:check` script defined
- [ ] CI workflow runs `lint`, `format:check`, and `tsc --noEmit` before `build`
