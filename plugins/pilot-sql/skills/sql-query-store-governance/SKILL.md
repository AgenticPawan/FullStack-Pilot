---
name: sql-query-store-governance
description: Governs SQL Server Query Store enablement, automatic plan policies, regression detection, and plan forcing. Extends sql-performance-review's QS-001..QS-004 with operational governance. Standard IDs: QSG-001..QSG-007.
when_to_use: query store, plan regression, force plan, automatic plan correction, sys.query_store, sp_query_store_force_plan, query plan, execution plan regression, performance regression detection
---

# SQL Server Query Store Governance

Query Store is the first line of defence against query plan regressions after index changes,
statistics updates, or SQL Server upgrades. This skill covers enablement, policy configuration,
regression triage, and plan forcing.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| QSG-001 | P0 | Query Store must be enabled on every production database |
| QSG-002 | P1 | `OPERATION_MODE` must be `READ_WRITE`; `READ_ONLY` stops capturing new data |
| QSG-003 | P1 | Stale query threshold and flush interval must match workload volatility |
| QSG-004 | P2 | `QUERY_CAPTURE_MODE` must be `AUTO` or `CUSTOM` — `ALL` over-captures and fills disk |
| QSG-005 | P1 | Automatic plan correction must be enabled in production (`FORCE_LAST_GOOD_PLAN`) |
| QSG-006 | P2 | Query Store `MAX_STORAGE_SIZE_MB` must be sized to hold at least 7 days of history |
| QSG-007 | P2 | Plan forcing must be tracked in source control — forced plans silently unforce after index rebuilds |

---

## Check QSG-001 — Enable Query Store

### BAD — Query Store disabled (default for new databases before SQL 2022)
```sql
SELECT name, is_query_store_on FROM sys.databases WHERE name = DB_NAME();
-- is_query_store_on = 0
```

### GOOD — Enable with production-safe settings
```sql
ALTER DATABASE [MyDatabase] SET QUERY_STORE = ON
(
    OPERATION_MODE            = READ_WRITE,
    CLEANUP_POLICY            = (STALE_QUERY_THRESHOLD_DAYS = 30),
    DATA_FLUSH_INTERVAL_SECONDS = 900,          -- flush every 15 min (default: 900)
    INTERVAL_LENGTH_MINUTES   = 60,             -- aggregation bucket size
    MAX_STORAGE_SIZE_MB       = 2048,           -- 2 GB; size for your workload
    QUERY_CAPTURE_MODE        = AUTO,           -- skip trivial one-off queries
    SIZE_BASED_CLEANUP_MODE   = AUTO
);
```

**Note:** SQL Server 2022 enables Query Store by default for new databases.

---

## Check QSG-005 — Automatic plan correction

```sql
-- Enable automatic plan correction at the database level
ALTER DATABASE [MyDatabase]
    SET AUTOMATIC_TUNING (FORCE_LAST_GOOD_PLAN = ON);

-- Verify the setting
SELECT name, desired_state_desc, actual_state_desc, reason_desc
FROM sys.database_automatic_tuning_options
WHERE name = 'FORCE_LAST_GOOD_PLAN';
```

When a plan regression is detected (CPU increased by 10× with same logic), SQL Server
automatically forces the last good plan and raises an alert in the automatic tuning log.

---

## Regression detection workflow

```sql
-- Find regressed queries: plans that degraded in the last 24 hours
SELECT
    q.query_id,
    qt.query_sql_text,
    SUM(rs.avg_duration)      AS avg_duration_us,
    SUM(rs.avg_cpu_time)      AS avg_cpu_us,
    SUM(rs.avg_logical_io_reads) AS avg_reads,
    SUM(rs.count_executions)  AS executions,
    rp.plan_id,
    p.last_force_failure_reason_desc
FROM sys.query_store_query_text qt
JOIN sys.query_store_query       q  ON q.query_text_id = qt.query_text_id
JOIN sys.query_store_plan        p  ON p.query_id = q.query_id
JOIN sys.query_store_runtime_stats rs ON rs.plan_id = p.plan_id
JOIN sys.query_store_runtime_stats_interval rsi
    ON rsi.runtime_stats_interval_id = rs.runtime_stats_interval_id
LEFT JOIN sys.query_store_plan rp ON rp.query_id = q.query_id AND rp.is_forced_plan = 1
WHERE rsi.start_time > DATEADD(HOUR, -24, GETUTCDATE())
  AND rs.avg_duration > 100000  -- > 100 ms average
GROUP BY q.query_id, qt.query_sql_text, rp.plan_id, p.last_force_failure_reason_desc
ORDER BY avg_duration_us DESC;
```

---

## Check QSG-007 — Track forced plans in source control

### BAD — forced plan lives only in Query Store; lost after index rebuild
```sql
EXEC sp_query_store_force_plan @query_id = 42, @plan_id = 7;
-- No record outside Query Store; plan silently unforces after the index is rebuilt
```

### GOOD — document forced plans in a governance table
```sql
-- Tracking table (run once)
CREATE TABLE dbo.QueryStoreForcedPlans (
    Id         int IDENTITY PRIMARY KEY,
    QueryId    bigint NOT NULL,
    PlanId     bigint NOT NULL,
    Reason     nvarchar(500) NOT NULL,
    ForcedBy   nvarchar(100) NOT NULL DEFAULT SUSER_SNAME(),
    ForcedAt   datetime2(0) NOT NULL DEFAULT SYSUTCDATETIME(),
    ReviewedAt datetime2(0) NULL
);

-- Document before forcing
INSERT INTO dbo.QueryStoreForcedPlans (QueryId, PlanId, Reason)
VALUES (42, 7, 'Plan 7 regressed after stats update on Orders.TenantId — CPU 10× higher');

EXEC sp_query_store_force_plan @query_id = 42, @plan_id = 7;
```

Commit the INSERT statement to your migrations/runbooks repository so the force is
reconstructable after a database restore.

---

## References

- Query Store overview: https://learn.microsoft.com/sql/relational-databases/performance/monitoring-performance-by-using-the-query-store
- Automatic plan correction: https://learn.microsoft.com/sql/relational-databases/automatic-tuning/automatic-tuning
- sp_query_store_force_plan: https://learn.microsoft.com/sql/relational-databases/system-stored-procedures/sp-query-store-force-plan-transact-sql
