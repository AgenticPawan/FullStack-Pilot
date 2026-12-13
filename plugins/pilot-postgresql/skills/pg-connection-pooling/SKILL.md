---
name: pg-connection-pooling
description: Reviews PostgreSQL connection pooling configuration: PgBouncer modes, Npgsql built-in pool settings, max_connections sizing, Multiplexing, and connection string hygiene for .NET applications.
when_to_use: connection pooling, PgBouncer, Npgsql pool, max_connections, Multiplexing, connection string, pool exhaustion, session mode, transaction mode, pgpool
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGCONN-001 | P1 | `NpgsqlConnection` opened with `new NpgsqlConnection(connStr)` bypassing Npgsql's built-in pool |
| PGCONN-002 | P2 | PgBouncer configured in session mode with EF Core (session mode negates pooling benefit for ORMs) |
| PGCONN-003 | P2 | `max_connections` not explicitly configured; PostgreSQL default (100) used in production |
| PGCONN-004 | P2 | Connection string contains `Pooling=false` in a web application |
| PGCONN-005 | P3 | Npgsql `Multiplexing` not enabled when high concurrency with short queries is expected |

---

## Npgsql connection pool (built-in)

Npgsql maintains a built-in connection pool per unique connection string. Use
`NpgsqlDataSource` (Npgsql 7+) which is the recommended entry point for DI-managed apps:

```csharp
// GOOD: register NpgsqlDataSource once, reuse across DbContexts
var dataSourceBuilder = new NpgsqlDataSourceBuilder(connStr);
var dataSource = dataSourceBuilder.Build();

builder.Services.AddSingleton(dataSource);
builder.Services.AddDbContext<AppDbContext>(opt =>
    opt.UseNpgsql(dataSource));
```

Key connection string parameters:

| Parameter | Default | Recommended |
|---|---|---|
| `Maximum Pool Size` | 100 | Match `max_connections / num_app_instances` |
| `Minimum Pool Size` | 0 | 2–5 for warm connections |
| `Connection Idle Lifetime` | 300 | 60–120 to release idle connections |
| `Connection Lifetime` | 0 (unlimited) | 1800–3600 to rotate connections |

---

## Check A — new NpgsqlConnection bypassing the pool (PGCONN-001)

```csharp
// BAD: creates a physical connection; Npgsql pool is bypassed if Pooling=false
using var conn = new NpgsqlConnection(connStr);
await conn.OpenAsync();

// GOOD: resolve from NpgsqlDataSource — pool-managed
await using var conn = await _dataSource.OpenConnectionAsync();
```

For Dapper, inject `NpgsqlDataSource` and open connections from it:
```csharp
public class OrderRepository(NpgsqlDataSource dataSource)
{
    public async Task<IEnumerable<Order>> GetAsync(int tenantId)
    {
        await using var conn = await dataSource.OpenConnectionAsync();
        return await conn.QueryAsync<Order>(
            "SELECT * FROM orders WHERE tenant_id = @tenantId",
            new { tenantId });
    }
}
```

---

## Check B — PgBouncer session mode with EF Core (PGCONN-002)

| PgBouncer mode | How it works | Use with EF Core |
|---|---|---|
| **Transaction** (recommended) | Pool connection per transaction; connection returned after `COMMIT`/`ROLLBACK` | Yes — EF Core uses transactions per `SaveChangesAsync` |
| **Session** | Pool connection for the life of the client session | No benefit — same as direct connection; don't use |
| **Statement** | Pool per SQL statement | Incompatible with multi-statement transactions |

Configure PgBouncer `pool_mode = transaction` for EF Core applications.

> **Note**: session-level `SET` commands and prepared statements are not safe in transaction mode.
> Use `NpgsqlConnection.UnpooledCreate()` for administrative connections that need session state.
> Npgsql's `Multiplexing` mode is an alternative to PgBouncer for ASP.NET Core apps.

---

## Check C — max_connections sizing (PGCONN-003)

PostgreSQL's default `max_connections = 100` is too low for typical multi-instance deployments.

Formula:
```
max_connections ≥ (app_instances × max_pool_size_per_instance) + (DBA connections: 5)
```

For 3 app instances × 20 connections each = 65 connections needed.

Recommended approach: use PgBouncer as a connection pooler and keep PostgreSQL
`max_connections` at a reasonable number (200–500). Avoid > 500 — PostgreSQL maintains
per-process memory for each connection slot regardless of whether it is used.

---

## Check D — Npgsql Multiplexing (PGCONN-005)

Npgsql Multiplexing allows multiple independent commands to share a single physical
PostgreSQL connection, dramatically reducing physical connections under high concurrency:

```csharp
var dataSourceBuilder = new NpgsqlDataSourceBuilder(connStr);
dataSourceBuilder.EnableTransportSecurity();  // TLS required for multiplexing
dataSourceBuilder.EnableMultiplexing();
var dataSource = dataSourceBuilder.Build();
```

**When to enable**: high-concurrency APIs with many short queries and few long-running
transactions. Multiplexing is incompatible with COPY operations and certain streaming APIs.
Benchmark before enabling in existing applications.
