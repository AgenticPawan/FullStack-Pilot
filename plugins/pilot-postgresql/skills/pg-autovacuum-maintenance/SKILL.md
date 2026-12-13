---
name: pg-autovacuum-maintenance
description: Reviews PostgreSQL autovacuum configuration and maintenance: autovacuum tuning for high-churn tables, bloat monitoring via pg_stat_user_tables, manual VACUUM ANALYZE schedules, and TOAST table awareness.
when_to_use: autovacuum, VACUUM, ANALYZE, table bloat, pg_stat_user_tables, TOAST, dead tuples, autovacuum tuning, vacuum cost delay, maintenance, bloat monitoring
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGVAC-001 | P2 | High-churn table (heavy UPDATE/DELETE rate) with default autovacuum settings — may accumulate dead tuples |
| PGVAC-002 | P2 | No `pg_stat_user_tables` bloat monitoring job in place |
| PGVAC-003 | P2 | Manual `VACUUM FULL` used in production without a maintenance window (ACCESS EXCLUSIVE lock) |
| PGVAC-004 | P3 | TOAST table for a large-object column without a vacuum schedule or size monitoring |

---

## Why autovacuum matters

PostgreSQL uses MVCC — `UPDATE` and `DELETE` operations write new row versions; the old
versions become "dead tuples" visible only to in-progress transactions. Autovacuum reclaims
this space. If autovacuum lags behind the write rate:

- Table size grows (bloat) even if the logical data size is constant
- Query performance degrades (more pages to scan)
- Transaction ID wraparound risk (worst case: cluster must be stopped for `VACUUM FREEZE`)

---

## Check A — High-churn table with default autovacuum (PGVAC-001)

Default autovacuum triggers when: `dead_tuples > autovacuum_vacuum_threshold (50) + autovacuum_vacuum_scale_factor (0.2) × table_rows`

For a 10M-row table that's 20% default scale factor = 2M dead tuples before vacuum fires.
For a high-churn table, lower the per-table thresholds:

```sql
-- Tune autovacuum per table (overrides global settings)
ALTER TABLE orders SET (
    autovacuum_vacuum_scale_factor = 0.01,     -- vacuum when 1% of rows are dead
    autovacuum_vacuum_threshold    = 1000,     -- minimum 1000 dead tuples to trigger
    autovacuum_analyze_scale_factor = 0.005,  -- analyze when 0.5% of rows changed
    autovacuum_vacuum_cost_delay   = 2         -- reduce I/O throttling (ms)
);
```

---

## Check B — Bloat monitoring (PGVAC-002)

```sql
-- Simple bloat query using pg_stat_user_tables
SELECT
    schemaname,
    relname AS table_name,
    n_dead_tup AS dead_tuples,
    n_live_tup AS live_tuples,
    ROUND(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS dead_pct,
    last_autovacuum,
    last_autoanalyze
FROM pg_stat_user_tables
WHERE n_dead_tup > 10000
ORDER BY dead_pct DESC;
```

Alert when `dead_pct > 10%` for large tables (> 1M rows) or when
`last_autovacuum` is NULL and the table has been written to.

For index bloat, use `pgstattuple` or the community `check_postgres` script:
```sql
CREATE EXTENSION IF NOT EXISTS pgstattuple;
SELECT * FROM pgstatindex('ix_orders_tenant_id');
-- Look for: avg_leaf_density < 50% → significant index bloat
```

---

## Check C — VACUUM FULL in production (PGVAC-003)

`VACUUM FULL` rewrites the entire table to reclaim bloat, but acquires `ACCESS EXCLUSIVE`,
blocking all concurrent operations. Avoid in production outside a maintenance window.

```sql
-- BAD: locks the table for minutes/hours on large tables
VACUUM FULL orders;

-- GOOD: use pg_repack (no long lock) for online bloat removal
-- Install pg_repack extension, then:
-- pg_repack --table orders --no-kill-backend appdb
```

Standard `VACUUM` (without `FULL`) runs concurrently with reads/writes and is always safe.

---

## Check D — TOAST table awareness (PGVAC-004)

TOAST (The Oversized-Attribute Storage Technique) stores large column values (> 2 KB) in
a separate table. TOAST tables have their own autovacuum settings:

```sql
-- Check TOAST table bloat
SELECT
    c.relname AS main_table,
    t.relname AS toast_table,
    pg_size_pretty(pg_total_relation_size(t.oid)) AS toast_size
FROM pg_class c
JOIN pg_class t ON c.reltoastrelid = t.oid
WHERE c.relkind = 'r'
ORDER BY pg_total_relation_size(t.oid) DESC
LIMIT 10;
```

If a TOAST table is large (> 1 GB), tune its autovacuum independently:
```sql
ALTER TABLE pg_toast.<toast_table_name> SET (
    autovacuum_vacuum_scale_factor = 0.01
);
```

---

## Autovacuum global settings reference

Key settings to review in `postgresql.conf`:

| Parameter | Default | High-churn recommendation |
|---|---|---|
| `autovacuum_vacuum_scale_factor` | 0.2 | 0.01–0.05 |
| `autovacuum_vacuum_threshold` | 50 | 1000 |
| `autovacuum_analyze_scale_factor` | 0.1 | 0.005–0.01 |
| `autovacuum_max_workers` | 3 | 5–8 for busy databases |
| `autovacuum_vacuum_cost_delay` | 2ms | 0–2ms (reduce throttling) |
