---
name: pg-partitioning
description: Reviews PostgreSQL declarative table partitioning: RANGE, LIST, HASH strategies, pg_partman maintenance, partition pruning, ATTACH/DETACH PARTITION without locks, and partition-local indexes.
when_to_use: PostgreSQL partitioning, declarative partitioning, RANGE partition, LIST partition, HASH partition, pg_partman, partition pruning, ATTACH PARTITION, DETACH PARTITION, time-series partitioning
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGPART-001 | P2 | Very large table (> 50M rows projected) without declarative partitioning when range/list patterns are present |
| PGPART-002 | P2 | Partitioned table with no `pg_partman` maintenance job (new partition pre-creation) |
| PGPART-003 | P2 | Query against a partitioned table with no partition-pruning predicate (full scan across all partitions) |
| PGPART-004 | P2 | `ATTACH PARTITION` or `DETACH PARTITION` done without understanding lock implications |
| PGPART-005 | P3 | Partitioned table missing partition-local indexes (index defined on parent only, not on child partitions) |

---

## Partitioning strategy selection

| Strategy | Use when | Example |
|---|---|---|
| **RANGE** | Data has a natural ordered dimension (time, sequence ID) | `events` by month: `PARTITION BY RANGE (created_at)` |
| **LIST** | Data has a small number of discrete values | `orders` by region: `PARTITION BY LIST (region)` |
| **HASH** | No natural ordering; uniform distribution needed | `sessions` by user hash: `PARTITION BY HASH (user_id)` |

---

## Check A — Large table without partitioning (PGPART-001)

```sql
-- BAD: single 500M-row events table — full Seq Scan every query, VACUUM on entire table
CREATE TABLE events (
    id          BIGINT GENERATED ALWAYS AS IDENTITY,
    tenant_id   BIGINT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload     JSONB NOT NULL
);

-- GOOD: RANGE partition by month
CREATE TABLE events (
    id          BIGINT NOT NULL,
    tenant_id   BIGINT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    payload     JSONB NOT NULL
) PARTITION BY RANGE (created_at);

-- Create monthly partitions (or automate with pg_partman)
CREATE TABLE events_2024_01
    PARTITION OF events
    FOR VALUES FROM ('2024-01-01') TO ('2024-02-01');
```

---

## Check B — pg_partman for partition maintenance (PGPART-002)

Manually creating future partitions is error-prone. `pg_partman` automates pre-creation
and retention-based cleanup:

```sql
-- Install (requires pg_partman extension and background worker)
CREATE EXTENSION IF NOT EXISTS pg_partman;

-- Register the partitioned table with pg_partman
SELECT partman.create_parent(
    p_parent_table  => 'public.events',
    p_control       => 'created_at',
    p_type          => 'native',
    p_interval      => 'monthly',
    p_premake       => 3  -- pre-create 3 months ahead
);

-- Retention: auto-detach partitions older than 12 months
UPDATE partman.part_config
SET retention = '12 months', retention_keep_table = false
WHERE parent_table = 'public.events';
```

Schedule the maintenance function (cron or pg_cron):
```sql
SELECT cron.schedule('partman-maintenance', '0 1 * * *',
    $$SELECT partman.run_maintenance_proc()$$);
```

---

## Check C — Partition pruning (PGPART-003)

PostgreSQL prunes partitions at query time when the WHERE clause matches the partition key.
Without a pruning predicate, all partitions are scanned:

```sql
-- BAD: no created_at filter — Seq Scan on all 24 monthly partitions
SELECT * FROM events WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100;

-- GOOD: partition pruning on created_at — scans only the matching partition(s)
SELECT * FROM events
WHERE tenant_id = $1
  AND created_at >= NOW() - INTERVAL '30 days'
ORDER BY created_at DESC
LIMIT 100;
```

Verify pruning is active with `EXPLAIN`:
```sql
EXPLAIN SELECT ... ;
-- Look for: "Partitions selected: 1 out of 24" in the plan
```

---

## Check D — ATTACH / DETACH PARTITION locking (PGPART-004)

`ATTACH PARTITION` acquires `ACCESS EXCLUSIVE` on the parent — blocking all queries:

```sql
-- BAD: locks the parent table during the operation
ALTER TABLE events ATTACH PARTITION events_2024_01
    FOR VALUES FROM ('2024-01-01') TO ('2024-02-01');

-- GOOD (PostgreSQL 12+): detach concurrently — no long lock
ALTER TABLE events DETACH PARTITION events_2023_01 CONCURRENTLY;
```

For `ATTACH`: use a separate constraint-creation window, or pre-add the check constraint
before attaching to reduce the validation scan time.

---

## Check E — Partition-local indexes (PGPART-005)

Indexes defined on the parent table in PostgreSQL 11+ automatically propagate to new child
partitions. Verify via:

```sql
SELECT schemaname, tablename, indexname
FROM pg_indexes
WHERE tablename LIKE 'events_%'
ORDER BY tablename;
-- Each child partition should list the same index names as the parent
```

For `CREATE INDEX CONCURRENTLY` on a partitioned table, run it on each partition
individually — `CONCURRENTLY` cannot be used on the parent table directly.
