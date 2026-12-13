---
name: pg-schema-design
description: Reviews PostgreSQL schema design conventions: snake_case naming, key strategy (IDENTITY/SERIAL/gen_random_uuid()), FK constraints, CHECK/NOT NULL on bounded domains, TEXT vs VARCHAR(n), and stored function source control.
when_to_use: schema design, table naming, snake_case, primary key, IDENTITY, SERIAL, gen_random_uuid, UUID, foreign key, CHECK constraint, TEXT, VARCHAR
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGSCH-001 | P2 | Inconsistent table/column naming convention (mix of snake_case and camelCase/PascalCase) |
| PGSCH-002 | P1 | Undocumented/inconsistent key strategy (SERIAL vs IDENTITY vs UUID) across tables |
| PGSCH-003 | P1 | Relationship column (`*_id`) with no FOREIGN KEY constraint |
| PGSCH-004 | P2 | Column with a bounded business domain has no NOT NULL or CHECK constraint |
| PGSCH-005 | P2 | PostgreSQL function/trigger/view exists only as a live object — not in source-controlled migration |
| PGSCH-006 | P3 | `TEXT` or unbounded `VARCHAR` on a column with a well-known bounded domain |

---

## Check A — Inconsistent naming convention (PGSCH-001)

PostgreSQL and the Npgsql `UseSnakeCaseNamingConvention()` extension expect `snake_case`.
Mixing PascalCase table names (from EF Core defaults) with snake_case creates a mismatch
that requires constant `[Column("snake_case_name")]` overrides.

**BAD** — mixed conventions in the same schema:
```sql
CREATE TABLE "Orders" (      -- PascalCase, quoted
    "OrderId" INT PRIMARY KEY
);
CREATE TABLE products (      -- snake_case, unquoted
    product_id INT PRIMARY KEY
);
```

**GOOD** — `UseSnakeCaseNamingConvention()` applied, all names consistent:
```sql
CREATE TABLE orders (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY
);
CREATE TABLE order_line_items (
    id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id INT NOT NULL REFERENCES orders(id)
);
```

---

## Check B — Undocumented key strategy (PGSCH-002)

| Strategy | Use when | Pitfall |
|---|---|---|
| `GENERATED ALWAYS AS IDENTITY` (preferred) | Internal high-write tables | Sequential, not guessable externally — good default |
| `BIGSERIAL` / `SERIAL` | Legacy/compatibility | Server-assigned, not standard; prefer IDENTITY |
| `gen_random_uuid()` / `uuid_generate_v4()` | Public-facing IDs, multi-writer sync | Random UUID fragments B-tree index — use `uuid_generate_v7()` or a ULID for sequential keys |
| Composite natural key | Junction tables only | Only when both sides are stable and bounded |

**BAD** — no documented rule, every table picks differently:
```sql
CREATE TABLE orders   (id SERIAL PRIMARY KEY);
CREATE TABLE payments (id UUID PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE events   (tenant_id INT, event_time TIMESTAMPTZ, PRIMARY KEY (tenant_id, event_time));
```

**GOOD** — rule documented and applied:
```sql
-- Convention (docs/DATABASE-CONVENTIONS.md):
--   Internal: IDENTITY BIGINT. External/public-API: gen_random_uuid() (v4).
--   Sequential IDs preferred for time-series (consider ulid extension).
CREATE TABLE orders (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY
);
CREATE TABLE payments (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY
);
```

---

## Check C — Missing FOREIGN KEY constraint (PGSCH-003)

```sql
-- BAD: orphaned rows possible — no DB-level enforcement
CREATE TABLE order_line_items (
    id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL   -- looks like a reference, nothing enforces it
);

-- GOOD: FK constraint prevents orphaned rows
CREATE TABLE order_line_items (
    id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE
);
```

---

## Check D — Missing NOT NULL / CHECK on bounded domain (PGSCH-004)

```sql
-- BAD: status accepts any string including NULL
CREATE TABLE orders (
    id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    status TEXT NULL
);

-- GOOD: CHECK constraint enforces bounded domain
CREATE TABLE orders (
    id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    status TEXT NOT NULL
        CONSTRAINT chk_orders_status
        CHECK (status IN ('pending', 'approved', 'shipped', 'cancelled'))
);
```

PostgreSQL also supports `CREATE TYPE order_status AS ENUM (...)` for bounded domains with
EF Core mapping via `HasPostgresEnum`.

---

## Check E — Functions/views not in source control (PGSCH-005)

All PostgreSQL functions, stored procedures, triggers, and views MUST be defined in
versioned migration scripts — either as `migrationBuilder.Sql(...)` calls or as separate
`.sql` files applied by the migration runner.

```csharp
// GOOD: function defined in a versioned migration
migrationBuilder.Sql(@"
    CREATE OR REPLACE FUNCTION approve_order(p_order_id BIGINT) RETURNS VOID AS $$
    BEGIN
        UPDATE orders SET status = 'approved' WHERE id = p_order_id;
    END;
    $$ LANGUAGE plpgsql;
");
```

---

## Check F — Unbounded TEXT on a bounded domain (PGSCH-006)

```sql
-- BAD: TEXT/VARCHAR with no length bound on well-known bounded columns
CREATE TABLE customers (
    email         TEXT NOT NULL,          -- emails are ≤ 254 chars (RFC 5321)
    currency_code TEXT NOT NULL           -- ISO 4217: always 3 chars
);

-- GOOD: bounded
CREATE TABLE customers (
    email         VARCHAR(254) NOT NULL,
    currency_code CHAR(3) NOT NULL
        CONSTRAINT chk_customers_currency_code
        CHECK (currency_code ~ '^[A-Z]{3}$')
);
```
