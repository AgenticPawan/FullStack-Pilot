---
name: sql-columnstore-partitioning
description: Governs columnstore index design for analytics workloads and table partitioning for large OLTP tables in SQL Server. Standard IDs: CSP-001..CSP-007.
when_to_use: columnstore index, clustered columnstore, non-clustered columnstore, table partitioning, partition function, partition scheme, analytics query, large table, OLTP partition, row group, delta store
---

# Columnstore and Partitioning Governance

Columnstore indexes accelerate analytics queries 10–100× on large tables. Table partitioning
enables partition elimination, rolling-window data management, and online partition switching.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| CSP-001 | P1 | Clustered columnstore index (CCI) is appropriate only for insert/bulk-load tables — avoid on high-update OLTP rows |
| CSP-002 | P1 | Non-clustered columnstore index (NCCI) must exclude high-cardinality columns that are never aggregated |
| CSP-003 | P2 | Row groups should be batch-compressed to 1,048,576 rows — load in batches ≥102,400 rows or use bulk insert |
| CSP-004 | P1 | Partition function must use `RANGE RIGHT` for date ranges (LEFT excludes the right boundary) |
| CSP-005 | P1 | Partition scheme must map all partitions to filegroups — orphaned partitions block ALTER TABLE SPLIT |
| CSP-006 | P2 | Rolling-window partitions must use partition switching — do not DELETE from large partitions |
| CSP-007 | P2 | EF Core queries against partitioned tables must include the partition key in WHERE to enable elimination |

---

## Check CSP-001 / CSP-002 — Index type selection

| Scenario | Recommended index |
|---|---|
| Data warehouse / reporting / aggregation over millions of rows | Clustered columnstore (CCI) |
| Mixed OLTP + analytics on the same table | Non-clustered columnstore (NCCI) on the analytics columns |
| Frequent single-row UPDATE/DELETE | Avoid CCI; use NCCI with filtered predicate if analytics needed |
| Fact table in star schema | CCI — column compression ideal for wide, append-only fact rows |

### GOOD — NCCI on a mixed OLTP/analytics table
```sql
-- Orders is OLTP but finance needs monthly aggregates
CREATE NONCLUSTERED COLUMNSTORE INDEX NCCI_Orders_Analytics
ON dbo.Orders (OrderDate, Total, TenantId, CustomerId, Status)
WHERE Status IN ('Completed', 'Cancelled');  -- filtered: skip open orders
```

---

## Check CSP-003 — Row group sizing

### BAD — loading 1 row at a time creates delta-store pressure
```csharp
// Inserts one row per roundtrip → rows stay in delta store, never compressed
foreach (var order in orders)
    context.Orders.Add(order);
await context.SaveChangesAsync();
```

### GOOD — bulk load for compressed row groups
```csharp
// EF Core bulk extension or SqlBulkCopy for ≥102,400 rows
await context.BulkInsertAsync(orders, options =>
    options.BatchSize = 500_000);
```

---

## Check CSP-004 / CSP-005 — Partition function and scheme

### BAD — RANGE LEFT excludes the boundary value from the right partition
```sql
CREATE PARTITION FUNCTION PF_OrdersByMonth (date)
AS RANGE LEFT FOR VALUES ('2024-01-01', '2024-02-01', '2024-03-01');
-- January boundary '2024-01-01' goes to partition 1, not partition 2
```

### GOOD — RANGE RIGHT (industry convention for date ranges)
```sql
CREATE PARTITION FUNCTION PF_OrdersByMonth (date)
AS RANGE RIGHT FOR VALUES ('2024-02-01', '2024-03-01', '2024-04-01');
-- rows with OrderDate < 2024-02-01 → partition 1 (Jan)
-- rows with OrderDate < 2024-03-01 → partition 2 (Feb), etc.

CREATE PARTITION SCHEME PS_OrdersByMonth
AS PARTITION PF_OrdersByMonth
ALL TO ([PRIMARY]);  -- map all partitions; use separate FGs in large environments

CREATE TABLE dbo.Orders (
    Id        uniqueidentifier NOT NULL,
    OrderDate date NOT NULL,
    Total     decimal(18,2) NOT NULL,
    TenantId  uniqueidentifier NOT NULL
) ON PS_OrdersByMonth (OrderDate);
```

---

## Check CSP-006 — Rolling window via partition switch

### BAD — slow DELETE from a 500M-row partition
```sql
-- Locks the table for minutes; generates massive log
DELETE FROM dbo.Orders WHERE OrderDate < '2022-01-01';
```

### GOOD — partition switch (metadata-only, milliseconds)
```sql
-- 1. Create a staging table with the same schema and partition function
CREATE TABLE dbo.Orders_Archive (
    Id        uniqueidentifier NOT NULL,
    OrderDate date NOT NULL,
    Total     decimal(18,2) NOT NULL,
    TenantId  uniqueidentifier NOT NULL
) ON [PRIMARY];

-- 2. Switch the old partition out
ALTER TABLE dbo.Orders SWITCH PARTITION 1 TO dbo.Orders_Archive;

-- 3. Truncate or archive the staging table
TRUNCATE TABLE dbo.Orders_Archive;

-- 4. Add a new partition for the next period
ALTER PARTITION FUNCTION PF_OrdersByMonth() SPLIT RANGE ('2025-01-01');
ALTER PARTITION SCHEME PS_OrdersByMonth NEXT USED [PRIMARY];
```

---

## Check CSP-007 — EF Core partition elimination

```csharp
// BAD — no partition key: SQL Server scans all partitions
var orders = await context.Orders
    .Where(o => o.CustomerId == customerId)
    .ToListAsync();

// GOOD — include partition key (OrderDate) so elimination kicks in
var orders = await context.Orders
    .Where(o => o.OrderDate >= startDate && o.OrderDate < endDate
             && o.CustomerId == customerId)
    .ToListAsync();
```

Always verify elimination with `SET STATISTICS IO ON` and check `Partitions accessed`
in the execution plan.

---

## References

- Columnstore indexes guide: https://learn.microsoft.com/sql/relational-databases/indexes/columnstore-indexes-overview
- Table partitioning: https://learn.microsoft.com/sql/relational-databases/partitions/partitioned-tables-and-indexes
- Partition switching: https://learn.microsoft.com/sql/t-sql/statements/alter-table-transact-sql
