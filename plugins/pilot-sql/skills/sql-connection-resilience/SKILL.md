---
name: sql-connection-resilience
description: Governs SQL Server connection resilience: EF Core EnableRetryOnFailure, connection pool sizing, deadlock retry, and transient fault handling. Standard IDs: CRS-001..CRS-006.
when_to_use: connection resilience, EnableRetryOnFailure, transient fault, connection pool, Max Pool Size, Min Pool Size, deadlock retry, SQL transient error, EF Core retry, connection string tuning
---

# SQL Connection Resilience Governance

Transient SQL faults (error 1205 deadlock, 40613 database unavailable, 49920 too many
requests in Azure SQL) require deterministic retry at the connection layer. This skill covers
EF Core retry configuration, connection pool tuning, and deadlock handling.

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| CRS-001 | P1 | EF Core must enable `EnableRetryOnFailure` with explicit `MaxRetryCount` and `MaxRetryDelay` |
| CRS-002 | P2 | Retry policy must not retry non-transient errors (e.g., constraint violations, auth failures) |
| CRS-003 | P1 | `Max Pool Size` must be tuned — default 100 is too low for multi-core APIs under load |
| CRS-004 | P2 | `Min Pool Size` should be set to avoid cold-start latency in production |
| CRS-005 | P1 | Long-running queries must pass a `CancellationToken` — no retry policy rescues a cancelled token |
| CRS-006 | P2 | Deadlock victims (error 1205) must be retried by application logic, not silently surfaced as 500 |

---

## Check CRS-001 / CRS-002 — EF Core retry policy

### BAD — no retry; first transient fault → exception
```csharp
services.AddDbContext<AppDbContext>(o =>
    o.UseSqlServer(connectionString));
```

### GOOD — retry with bounded delay and transient-only scope
```csharp
services.AddDbContext<AppDbContext>(o =>
    o.UseSqlServer(connectionString, sql => sql.EnableRetryOnFailure(
        maxRetryCount:  5,
        maxRetryDelay:  TimeSpan.FromSeconds(30),
        // null = use the default transient error list (1205, 40197, 40501, 40613, 49920, etc.)
        // Add custom codes only when you know they are transient in your environment
        errorNumbersToAdd: null
    )));
```

**Warning:** `EnableRetryOnFailure` retries the entire `SaveChangesAsync` transaction.
Do not use it with manually managed `BeginTransaction` — combine with the execution strategy:

```csharp
await context.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
{
    using var tx = await context.Database.BeginTransactionAsync();
    // ... operations ...
    await context.SaveChangesAsync();
    await tx.CommitAsync();
});
```

---

## Check CRS-003 / CRS-004 — Connection pool sizing

### BAD — default pool size insufficient for production
```
// Connection string with no pool settings
Server=...;Database=MyDb;User Id=app;Password=...;
// Default: Max Pool Size=100, Min Pool Size=0
```

### GOOD — tuned for a 4-core API instance
```
// Rule of thumb for OLTP: (CPU_count × 4) ≤ Max Pool Size ≤ (CPU_count × 10)
// 4-core instance: 16–40 connections is typically sufficient
Server=...;Database=MyDb;User Id=app;Password=...;
Max Pool Size=40;Min Pool Size=4;Connect Timeout=30;
```

For Azure SQL, also set `Application Name` for Query Store correlation:
```
Application Name=MyApi-Prod;Max Pool Size=40;Min Pool Size=4;
```

Monitor pool exhaustion via:
```sql
SELECT SUM(active_requests) AS ActiveRequests, SUM(idle_count) AS IdleConnections
FROM sys.dm_exec_requests er
JOIN sys.dm_os_waiting_tasks wt ON er.session_id = wt.session_id;
-- If IdleConnections ≈ 0 and pool is exhausted, increase Max Pool Size or add read replicas
```

---

## Check CRS-005 — CancellationToken propagation

```csharp
// BAD — no cancellation token; query runs until completion even if client disconnects
var orders = await context.Orders.Where(o => o.TenantId == tenantId).ToListAsync();

// GOOD — pass the request token through
[HttpGet]
public async Task<IActionResult> GetOrders(CancellationToken ct)
{
    var orders = await context.Orders
        .Where(o => o.TenantId == _tenantId)
        .ToListAsync(ct);
    return Ok(orders);
}
```

---

## Check CRS-006 — Deadlock retry at application layer

### BAD — 1205 deadlock becomes a 500 to the caller
```csharp
await context.SaveChangesAsync();  // throws SqlException 1205 on deadlock victim
```

### GOOD — catch and retry deadlocks once at the handler level
```csharp
// Using Polly v8 ResiliencePipeline (or EF Core execution strategy)
var pipeline = new ResiliencePipelineBuilder()
    .AddRetry(new RetryStrategyOptions {
        ShouldHandle = new PredicateBuilder().Handle<SqlException>(e => e.Number == 1205),
        MaxRetryAttempts = 2,
        Delay = TimeSpan.FromMilliseconds(200),
        BackoffType = DelayBackoffType.Exponential
    })
    .Build();

await pipeline.ExecuteAsync(async ct =>
    await context.SaveChangesAsync(ct), cancellationToken);
```

---

## References

- EF Core connection resiliency: https://learn.microsoft.com/ef/core/miscellaneous/connection-resiliency
- SQL Server transient errors: https://learn.microsoft.com/azure/azure-sql/database/troubleshoot-common-errors-tasks
- Connection pool sizing guidance: https://learn.microsoft.com/sql/relational-databases/native-client/features/using-connection-pooling
