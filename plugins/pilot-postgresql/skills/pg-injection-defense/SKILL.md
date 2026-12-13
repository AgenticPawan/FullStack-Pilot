---
name: pg-injection-defense
description: Reviews SQL injection defense for PostgreSQL: Dapper parameterized queries, FromSqlInterpolated vs FromSqlRaw, NpgsqlCommand parameter objects, and dynamic SQL hygiene for both EF Core and raw ADO.NET paths.
when_to_use: SQL injection, parameterized query, Dapper, FromSqlRaw, FromSqlInterpolated, NpgsqlCommand, dynamic SQL, CWE-89, OWASP A03, injection defense
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGINJ-001 | P1 | `FromSqlRaw` with string concatenation or interpolation — SQL injection vector |
| PGINJ-002 | P1 | Dapper `Query<T>` or `Execute` with a dynamically built SQL string |
| PGINJ-003 | P1 | `NpgsqlCommand.CommandText` built by concatenation with untrusted input |
| PGINJ-004 | P2 | `ExecuteSqlRaw` with a non-literal string argument |

---

## EF Core — FromSqlRaw vs FromSqlInterpolated

```csharp
// BAD: PGINJ-001 — string interpolation into FromSqlRaw is SQL injection
var status = "active";
var orders = await _db.Orders
    .FromSqlRaw($"SELECT * FROM orders WHERE status = '{status}'")
    .ToListAsync();

// GOOD: FromSqlInterpolated — Npgsql automatically creates parameters
var orders = await _db.Orders
    .FromSqlInterpolated($"SELECT * FROM orders WHERE status = {status}")
    .ToListAsync();

// GOOD: FromSqlRaw with explicit parameters (NpgsqlParameter)
var orders = await _db.Orders
    .FromSqlRaw("SELECT * FROM orders WHERE status = {0}", status)
    .ToListAsync();
```

---

## EF Core — ExecuteSqlRaw

```csharp
// BAD: PGINJ-004 — user input concatenated into the SQL string
await _db.Database.ExecuteSqlRawAsync(
    $"UPDATE orders SET status = '{newStatus}' WHERE id = {id}");

// GOOD: parameters
await _db.Database.ExecuteSqlRawAsync(
    "UPDATE orders SET status = {0} WHERE id = {1}", newStatus, id);

// GOOD: ExecuteSqlInterpolated (EF Core 7+)
await _db.Database.ExecuteSqlAsync(
    $"UPDATE orders SET status = {newStatus} WHERE id = {id}");
```

---

## Dapper — parameterized queries (PGINJ-002)

```csharp
// BAD: SQL built by concatenation
var sql = $"SELECT * FROM orders WHERE tenant_id = {tenantId} AND status = '{status}'";
var orders = await conn.QueryAsync<Order>(sql);

// GOOD: anonymous-type parameter object
var orders = await conn.QueryAsync<Order>(
    "SELECT * FROM orders WHERE tenant_id = @tenantId AND status = @status",
    new { tenantId, status });

// GOOD: DynamicParameters for conditional queries
var p = new DynamicParameters();
p.Add("@tenantId", tenantId);
if (status != null)
{
    sql += " AND status = @status";
    p.Add("@status", status);
}
var orders = await conn.QueryAsync<Order>(sql, p);
```

---

## Raw ADO.NET — NpgsqlCommand (PGINJ-003)

```csharp
// BAD: concatenation into CommandText
cmd.CommandText = "SELECT * FROM users WHERE email = '" + email + "'";

// GOOD: NpgsqlParameter
cmd.CommandText = "SELECT * FROM users WHERE email = @email";
cmd.Parameters.AddWithValue("@email", email);

// GOOD: positional parameters (PostgreSQL native style)
cmd.CommandText = "SELECT * FROM users WHERE email = $1";
cmd.Parameters.Add(new NpgsqlParameter { Value = email });
```

---

## Dynamic SQL safety rules

When dynamic SQL cannot be avoided (e.g. dynamic ORDER BY column):

```csharp
// GOOD: allowlist validation before interpolating identifiers
private static readonly HashSet<string> AllowedOrderColumns =
    new() { "created_at", "total", "status" };

public async Task<List<Order>> GetOrders(string orderBy)
{
    if (!AllowedOrderColumns.Contains(orderBy))
        throw new ArgumentException("Invalid sort column");

    // Safe: validated against an allowlist; not user-controlled
    var sql = $"SELECT * FROM orders ORDER BY {orderBy} DESC";
    return await conn.QueryAsync<Order>(sql).AsList();
}
```

Never trust user input to build column names, table names, or SQL keywords — only
parameterize literal values. Identifiers must come from a server-side allowlist.
