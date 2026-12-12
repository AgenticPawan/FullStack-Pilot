---
name: sql-temporal-tables
description: Governs system-versioned temporal table design in SQL Server and EF Core 8+. Reviews FOR SYSTEM_TIME queries, retention policies, history table indexing, and common pitfalls. Standard IDs: TMP-001..TMP-006.
when_to_use: temporal table, system versioning, history table, FOR SYSTEM_TIME, audit trail SQL, point-in-time query, row version, EF Core temporal, WithTemporalFilter
---

# SQL Temporal Tables Governance

Temporal (system-versioned) tables provide built-in row history without custom audit columns.
This skill covers correct design, EF Core integration, query patterns, and retention.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| TMP-001 | P1 | Table must declare `PERIOD FOR SYSTEM_TIME` and `SYSTEM_VERSIONING = ON` |
| TMP-002 | P1 | History table must have a clustered index on `(PrimaryKey, ValidTo, ValidFrom)` |
| TMP-003 | P2 | Retention policy must be set — unbounded history grows without limit |
| TMP-004 | P1 | Never UPDATE or DELETE from the history table directly |
| TMP-005 | P2 | Use `TemporalAsOf` / `TemporalFromTo` EF Core APIs — raw `FOR SYSTEM_TIME` bypasses query filters |
| TMP-006 | P2 | Columns `ValidFrom` / `ValidTo` must be `datetime2(7)` with `GENERATED ALWAYS` |

---

## Check T1 — Table definition (TMP-001, TMP-006)

### BAD — missing period or system versioning
```sql
CREATE TABLE Orders (
    Id uniqueidentifier NOT NULL PRIMARY KEY,
    Total decimal(18,2) NOT NULL,
    ValidFrom datetime2(7) NOT NULL,
    ValidTo   datetime2(7) NOT NULL
    -- Missing PERIOD FOR SYSTEM_TIME and WITH SYSTEM_VERSIONING
);
```

### GOOD
```sql
CREATE TABLE Orders (
    Id        uniqueidentifier NOT NULL PRIMARY KEY,
    Total     decimal(18,2) NOT NULL,
    ValidFrom datetime2(7) GENERATED ALWAYS AS ROW START NOT NULL,
    ValidTo   datetime2(7) GENERATED ALWAYS AS ROW END   NOT NULL,
    PERIOD FOR SYSTEM_TIME (ValidFrom, ValidTo)
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = dbo.OrdersHistory,
      DATA_CONSISTENCY_CHECK = ON));
```

---

## Check T2 — History table index (TMP-002)

The history table needs a clustered index on `(Id, ValidTo, ValidFrom)` to make
`FOR SYSTEM_TIME AS OF` efficient. Without it, every point-in-time query is a full scan.

```sql
CREATE CLUSTERED INDEX CIX_OrdersHistory_Id_ValidTo_ValidFrom
    ON dbo.OrdersHistory (Id, ValidTo, ValidFrom);
```

**EF Core 8+ creates this automatically** via `modelBuilder.Entity<Order>().ToTable(t => t.IsTemporal())`.
If you use Fluent API, verify the migration includes the index.

---

## Check T3 — Retention (TMP-003)

Unbounded temporal history can grow to 100GB+ on high-churn tables.

```sql
-- Set 2-year retention on the database (SQL Server 2016+)
ALTER DATABASE CURRENT SET TEMPORAL_HISTORY_RETENTION ON;

-- Set per-table retention
ALTER TABLE dbo.Orders
    SET (SYSTEM_VERSIONING = ON (HISTORY_RETENTION_PERIOD = 2 YEARS));
```

For compliance requirements (GDPR 7-year retention vs PCI 1-year), set the retention
period to the **longer** legally required window; a separate purge process can anonymize
older rows within the live table.

---

## Check T4 — EF Core query API (TMP-005)

### BAD — raw SYSTEM_TIME bypasses global query filters
```csharp
// Global tenant filter is NOT applied to temporal raw SQL
var old = context.Orders
    .FromSqlRaw("SELECT * FROM Orders FOR SYSTEM_TIME AS OF '2024-01-01'")
    .ToList();
```

### GOOD — use EF Core temporal API
```csharp
// TemporalAsOf preserves global query filters (tenant, soft-delete)
var old = context.Orders
    .TemporalAsOf(new DateTime(2024, 1, 1, 0, 0, 0, DateTimeKind.Utc))
    .Where(o => o.CustomerId == customerId)
    .ToList();

// Range queries
var changes = context.Orders
    .TemporalFromTo(from, to)
    .OrderBy(o => EF.Property<DateTime>(o, "ValidFrom"))
    .ToList();
```

---

## Check T5 — Never mutate history (TMP-004)

```sql
-- BAD: direct manipulation voids the audit trail
UPDATE dbo.OrdersHistory SET Total = 0 WHERE Id = @id;

-- CORRECT: amend the live row; SQL Server writes to history automatically
UPDATE dbo.Orders SET Total = 0 WHERE Id = @id;
```

---

## EF Core setup (migration pattern)

```csharp
// In OnModelCreating:
modelBuilder.Entity<Order>().ToTable(t =>
    t.IsTemporal(h => {
        h.HasPeriodStart("ValidFrom");
        h.HasPeriodEnd("ValidTo");
        h.UseHistoryTable("OrdersHistory", "dbo");
    }));
```

The generated migration adds `PERIOD FOR SYSTEM_TIME`, `WITH SYSTEM_VERSIONING = ON`,
and the history table clustered index automatically.

---

## References

- SQL Server temporal tables: https://learn.microsoft.com/sql/relational-databases/tables/temporal-tables
- EF Core temporal tables: https://learn.microsoft.com/ef/core/querying/sql-queries#temporal-tables
- Temporal history retention: https://learn.microsoft.com/sql/relational-databases/tables/manage-retention-of-historical-data-in-system-versioned-temporal-tables
