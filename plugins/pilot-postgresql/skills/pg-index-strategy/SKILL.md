---
name: pg-index-strategy
description: Reviews PostgreSQL index type selection and creation patterns: B-tree, GIN, GiST, BRIN, partial, expression, covering indexes with INCLUDE, CREATE INDEX CONCURRENTLY, and REINDEX CONCURRENTLY.
when_to_use: PostgreSQL index, B-tree, GIN index, GiST index, BRIN index, partial index, expression index, covering index, INCLUDE, CREATE INDEX CONCURRENTLY, REINDEX CONCURRENTLY, index strategy
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGIDX-001 | P2 | Full-text search using ILIKE instead of tsvector/tsquery with a GIN index |
| PGIDX-002 | P2 | JSONB/array column queried without a GIN index (also PGJSON-001/002) |
| PGIDX-003 | P2 | Time-series table (> 10M rows) missing BRIN index on the timestamp column |
| PGIDX-004 | P2 | Composite index with low-cardinality leading column before high-cardinality column |
| PGIDX-005 | P2 | `CREATE INDEX` migration without `CONCURRENTLY` (ACCESS EXCLUSIVE lock) |
| PGIDX-006 | P2 | `REINDEX` without `CONCURRENTLY` on a production table (ACCESS EXCLUSIVE lock) |
| PGIDX-007 | P3 | Covering index opportunity missed — adding `INCLUDE` columns could enable an Index Only Scan |

---

## Index type selection guide

| Index type | Best for | Notes |
|---|---|---|
| **B-tree** | Equality, range, sorting, most queries | Default; supports `<`, `>`, `=`, `BETWEEN`, `ORDER BY` |
| **GIN** | Full-text search (`tsvector`), JSONB containment, array `@>` | Slower writes; faster containment lookups |
| **GiST** | Geometric data, range types, nearest-neighbour search | Used by PostGIS; also for `&&` range overlap |
| **BRIN** | Very large append-only tables ordered by a natural key (time-series) | Very small index; fast range scans on naturally ordered data |
| **Hash** | Equality only; rarely preferable to B-tree | Only useful when equality is the sole operation |
| **Partial** | Subset of rows matching a fixed predicate | Smaller; queries must include the predicate |
| **Expression** | Computed value from one or more columns | Required when you query `LOWER(email)` |

---

## Check A — Full-text search without tsvector/GIN (PGIDX-001)

```sql
-- BAD: forces Seq Scan; case-insensitive but no indexing
SELECT * FROM articles WHERE body ILIKE '%postgresql%';

-- GOOD: tsvector with GIN — Index Scan for full-text queries
ALTER TABLE articles ADD COLUMN body_tsv tsvector
    GENERATED ALWAYS AS (to_tsvector('english', body)) STORED;

CREATE INDEX CONCURRENTLY ix_articles_body_tsv ON articles USING GIN (body_tsv);

SELECT * FROM articles WHERE body_tsv @@ to_tsquery('english', 'postgresql');
```

In EF Core + Npgsql:
```csharp
modelBuilder.Entity<Article>()
    .HasGeneratedTsVectorColumn(a => a.SearchVector, "english", a => new { a.Title, a.Body })
    .HasIndex(a => a.SearchVector)
    .HasMethod("GIN");
```

---

## Check B — BRIN index for time-series (PGIDX-003)

```sql
-- For an append-only events table sorted by created_at, a BRIN index is tiny
-- (a few MB vs hundreds of MB for B-tree) and equally effective for range queries.
CREATE INDEX CONCURRENTLY ix_events_created_at_brin
ON events USING BRIN (created_at);

-- B-tree is still needed if you query by specific timestamps or use ORDER BY with LIMIT.
```

BRIN works only when rows are physically ordered by the indexed column. For append-only
tables this is natural. For tables with heavy updates use B-tree.

---

## Check C — Composite index leading column order (PGIDX-004)

A composite index `(a, b)` can satisfy queries on `a` alone or `(a, b)` together,
but NOT on `b` alone. Put the most selective (highest cardinality) column first.

```sql
-- BAD: tenant_id has only a few distinct values — leads to many rows per bucket
CREATE INDEX ix_orders_tenant_status ON orders (tenant_id, status);

-- If queries always filter on status (high cardinality) + tenant_id:
CREATE INDEX CONCURRENTLY ix_orders_status_tenant ON orders (status, tenant_id);
```

---

## Check D — CREATE INDEX CONCURRENTLY (PGIDX-005)

```sql
-- BAD: table locked for entire index build
CREATE INDEX ix_orders_customer_id ON orders (customer_id);

-- GOOD: no table lock; two full-table scans instead
CREATE INDEX CONCURRENTLY ix_orders_customer_id ON orders (customer_id);
```

In EF Core migrations, use raw SQL because `migrationBuilder.CreateIndex` generates
the non-concurrent form:

```csharp
migrationBuilder.Sql(
    "CREATE INDEX CONCURRENTLY ix_orders_customer_id ON orders (customer_id);");
```

---

## Check E — Covering indexes with INCLUDE (PGIDX-007)

```sql
-- Without INCLUDE: Index Scan + heap fetch for status and total
CREATE INDEX ix_orders_tenant ON orders (tenant_id);

-- With INCLUDE: Index Only Scan — no heap fetch
CREATE INDEX CONCURRENTLY ix_orders_tenant_covering
ON orders (tenant_id)
INCLUDE (id, status, total, created_at);
```

Add `INCLUDE` columns that appear in `SELECT` lists for the indexed queries. Only
non-key columns should be in `INCLUDE` — they are not searchable but are stored with
each index leaf page, eliminating the heap fetch.
