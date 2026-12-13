---
name: pg-performance-review
description: Reviews PostgreSQL query patterns for performance: EXPLAIN (ANALYZE, BUFFERS) interpretation, pg_stat_statements analysis, non-SARGable predicates, N+1, missing AsNoTracking, covering indexes. Covers both EF Core/Npgsql and raw Dapper queries.
when_to_use: PostgreSQL performance, slow query, EXPLAIN ANALYZE, pg_stat_statements, N+1, SARGable, implicit cast, AsNoTracking, missing index, covering index, Seq Scan
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGPERF-001 | P1 | Non-SARGable predicate on an indexed column (function call, implicit cast, leading LIKE wildcard) |
| PGPERF-002 | P1 | N+1 query pattern — per-row queries inside a loop over a loaded collection |
| PGPERF-003 | P2 | Read-only query missing `.AsNoTracking()` (EF Core tracking overhead) |
| PGPERF-004 | P2 | `.ToList()` before `.Where()` or `.Select()` (client-side evaluation) |
| PGPERF-005 | P2 | pg_stat_statements shows query with high total_time but low calls (expensive single query) |
| PGPERF-006 | P2 | Covering index opportunity missed — query filters on indexed column but selects non-indexed columns causing heap fetch |

---

## Check A — SARGability (PGPERF-001)

A predicate is SARGable when PostgreSQL can use an index seek (Index Scan) rather than a
sequential scan. The most common SARGability violations:

```csharp
// BAD: function on the indexed column forces a Seq Scan
.Where(u => u.Email.ToLower() == email.ToLower())
// FIX: set citext column type or use EF.Functions.ILike for case-insensitive match

// BAD: implicit type cast defeats the index (int4 column vs text parameter)
.Where(o => o.Status.ToString() == statusParam)
// FIX: parse statusParam to the correct type before the clause

// BAD: leading wildcard — cannot use B-tree index
.Where(p => EF.Functions.Like(p.Name, $"%{term}%"))
// FIX: use pg_trgm GIN trigram index + ILIKE, or full-text tsvector/tsquery
```

**Detection rule**: scan `.Where(` for `.ToLower()`, `.ToUpper()`, `.ToString()`, date part
calls (`.Year`, `.Month`), `EF.Functions.Like` with a leading `%`, and `EF.Functions.ILike`
on a non-citext column.

---

## Check B — N+1 query patterns (PGPERF-002)

```csharp
// BAD: one query per order
foreach (var order in orders)
{
    var items = await _db.OrderLineItems
        .Where(i => i.OrderId == order.Id)
        .ToListAsync();
}

// GOOD: single JOIN via Include
var orders = await _db.Orders
    .Include(o => o.LineItems)
    .AsNoTracking()
    .ToListAsync();

// GOOD (projection): only the columns you need
var result = await _db.Orders
    .Select(o => new { o.Id, ItemCount = o.LineItems.Count })
    .ToListAsync();
```

---

## Check C — Missing AsNoTracking (PGPERF-003)

EF Core tracks every entity by default. For read-only endpoints this overhead (snapshot
allocation, identity map lookup) is pure waste.

```csharp
// BAD: tracked — allocates change-tracking snapshots
var orders = await _db.Orders
    .Where(o => o.Status == "active")
    .ToListAsync();

// GOOD: no tracking
var orders = await _db.Orders
    .AsNoTracking()
    .Where(o => o.Status == "active")
    .ToListAsync();
```

**Detection rule**: `ToListAsync()` / `FirstOrDefaultAsync()` / `SingleOrDefaultAsync()` not
preceded by `.AsNoTracking()` and not in a method that also calls `.Add()`, `.Update()`,
`.Remove()`, or `SaveChangesAsync()`.

---

## Check D — pg_stat_statements analysis (PGPERF-005)

When a user supplies `pg_stat_statements` output, analyse:

```sql
-- Top 5 queries by total execution time
SELECT query, calls, total_exec_time, mean_exec_time, rows
FROM pg_stat_statements
ORDER BY total_exec_time DESC
LIMIT 5;
```

Flag as PGPERF-005 when:
- A single query call takes > 1 second mean execution time
- `stddev_exec_time` is high relative to `mean_exec_time` (plan instability — suggest
  `ANALYZE <table>` and check for plan regression with `pg_stat_plans`)
- `rows` is 0 for a query that should return results (possible plan or filter issue)

---

## Check E — Covering index opportunity (PGPERF-006)

PostgreSQL must do a "heap fetch" (extra I/O) when an index satisfies the WHERE clause but
the SELECT list references non-indexed columns. A covering index with `INCLUDE` avoids the
heap fetch entirely.

```sql
-- Query: SELECT id, created_at, total FROM orders WHERE tenant_id = $1 ORDER BY created_at DESC

-- Without covering index: Index Scan on tenant_id, then heap fetch for created_at + total
CREATE INDEX ix_orders_tenant_id ON orders (tenant_id);

-- With covering index: Index Only Scan — no heap fetch
CREATE INDEX CONCURRENTLY ix_orders_tenant_id_covering
ON orders (tenant_id, created_at DESC)
INCLUDE (id, total);
```

---

## EXPLAIN (ANALYZE, BUFFERS) interpretation

When a user provides EXPLAIN output, look for:

| Node type | Concern |
|---|---|
| `Seq Scan` on a large table | Missing index — suggest B-tree or GIN |
| `Nested Loop` with high `rows` estimate | Join cardinality mismatch — run `ANALYZE` |
| `Sort` without `Index Scan` | Missing index on the ORDER BY column |
| `Hash Join` with `Batches > 1` | `work_mem` too low or oversized join |
| `Bitmap Heap Scan` with many `Recheck Cond` | High rows + lossy bitmap — covering index helps |
| High `Buffers: shared read` vs `hit` | Low cache hit rate — table needs `CLUSTER` or partitioning |
