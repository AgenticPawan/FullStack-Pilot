---
name: sql-change-tracking
description: Governs SQL Server Change Tracking for incremental data sync — enablement, EF Core integration, sync token management, and trade-offs vs CDC. Standard IDs: CHT-001..CHT-006.
when_to_use: change tracking, incremental sync, CHANGETABLE, SQL sync, CT_CURRENT_VERSION, change data capture vs change tracking, CDC vs CT, data synchronisation, EF Core change tracking, offline sync
---

# SQL Server Change Tracking Governance

Change Tracking (CT) is the lightweight mechanism for detecting _which rows changed_ since
a known version. Use it for offline sync, incremental ETL, and cache invalidation. Use CDC
when you need the full before/after values or the change order matters.

## CT vs CDC decision table

| Need | Change Tracking | CDC |
|---|---|---|
| Which rows changed (insert/update/delete) | ✓ | ✓ |
| What the old/new column values were | ✗ | ✓ |
| Exact sequence of multiple changes to same row | ✗ | ✓ |
| Low overhead, synchronous commit path | ✓ | ✗ (async log reader) |
| Offline client sync (OData delta, mobile sync) | ✓ | ✗ |
| Event streaming / audit log | ✗ | ✓ |

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| CHT-001 | P1 | Change Tracking must be enabled at both database and table level |
| CHT-002 | P1 | Sync version must be persisted by the client — lost version = full reload |
| CHT-003 | P1 | `CHANGE_TRACKING_MIN_VALID_VERSION` must be checked before using a stored version |
| CHT-004 | P2 | Retention must be set to cover the slowest sync client's offline window |
| CHT-005 | P2 | CHANGETABLE queries must join back to the base table to get current column values |
| CHT-006 | P2 | Do not use Change Tracking on tables with frequent full-table updates — overhead is per-row |

---

## Check CHT-001 — Enable CT

```sql
-- Step 1: enable at database level
ALTER DATABASE [MyDatabase]
    SET CHANGE_TRACKING = ON
    (CHANGE_RETENTION = 7 DAYS, AUTO_CLEANUP = ON);

-- Step 2: enable per table
ALTER TABLE dbo.Orders
    ENABLE CHANGE_TRACKING WITH (TRACK_COLUMNS_UPDATED = OFF);
-- TRACK_COLUMNS_UPDATED = ON only when you need to know WHICH columns changed
-- (adds overhead for every DML)
```

---

## Check CHT-002 / CHT-003 — Sync version management

### BAD — version not stored; full reload on reconnect
```csharp
// Client re-syncs from version 0 on every session start
var changes = GetChanges(0);
```

### GOOD — persist last-sync version and validate it
```csharp
public async Task<SyncResult> SyncAsync(long? clientVersion, CancellationToken ct)
{
    // Check the client's version is still within the retention window
    var minValidVersion = await context.Database
        .SqlQueryRaw<long>("SELECT CHANGE_TRACKING_MIN_VALID_VERSION(OBJECT_ID('dbo.Orders'))")
        .FirstAsync(ct);

    if (clientVersion.HasValue && clientVersion.Value < minValidVersion)
    {
        // Client is too far behind — must do a full reload
        return new SyncResult { RequiresFullReload = true };
    }

    var currentVersion = await context.Database
        .SqlQueryRaw<long>("SELECT CHANGE_TRACKING_CURRENT_VERSION()")
        .FirstAsync(ct);

    // CHT-005: join back to base table for current column values
    var changes = await context.Orders
        .FromSqlInterpolated($"""
            SELECT o.*, ct.SYS_CHANGE_OPERATION AS ChangeOperation
            FROM CHANGETABLE(CHANGES dbo.Orders, {clientVersion ?? 0}) AS ct
            LEFT JOIN dbo.Orders o ON ct.Id = o.Id
            """)
        .AsNoTracking()
        .ToListAsync(ct);

    return new SyncResult
    {
        Changes = changes,
        NewVersion = currentVersion,
        RequiresFullReload = false
    };
}
```

---

## Check CHT-004 — Retention covers slowest client

```sql
-- If mobile clients can be offline for 30 days, set at least 30 days
-- Auto-cleanup removes older change metadata
ALTER DATABASE [MyDatabase]
    SET CHANGE_TRACKING = ON
    (CHANGE_RETENTION = 30 DAYS, AUTO_CLEANUP = ON);

-- Monitor cleanup lag
SELECT min_valid_version, cleanup_version
FROM sys.change_tracking_databases
WHERE database_id = DB_ID();
-- If min_valid_version advances faster than clients sync, increase CHANGE_RETENTION
```

---

## Check CHT-006 — Avoid CT on bulk-update tables

Change Tracking writes one entry per changed row to `sys.syscommittab`. On tables where
batch jobs UPDATE 10M rows at once, this produces 10M CT entries per batch — defeating
the cleanup cadence and bloating `tempdb`.

For bulk-update tables, consider:
- CDC with filtered capture (only specific columns)
- Application-level timestamps (`ModifiedAt`) with indexed queries
- SQL Server Ledger tables (append-only immutable history)

---

## EF Core integration note

EF Core's `context.ChangeTracker` is **unrelated** to SQL Server Change Tracking. EF Core
change tracking is an in-memory mechanism for tracking entity state between reads and
`SaveChanges`. SQL Server Change Tracking is a database-level feature for cross-session
incremental sync. The two are independent.

---

## References

- Change Tracking overview: https://learn.microsoft.com/sql/relational-databases/track-changes/about-change-tracking-sql-server
- CHANGETABLE function: https://learn.microsoft.com/sql/relational-databases/system-functions/changetable-transact-sql
- CT vs CDC: https://learn.microsoft.com/sql/relational-databases/track-changes/track-data-changes-sql-server
