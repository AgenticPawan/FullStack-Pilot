---
name: pg-multitenancy-rls
description: Reviews PostgreSQL Row Level Security (RLS) for multitenancy: ENABLE ROW LEVEL SECURITY, CREATE POLICY, BYPASSRLS risk, HasQueryFilter vs RLS interplay, and cross-tenant isolation test scaffold.
when_to_use: postgresql multitenancy, postgres Row Level Security, RLS, CREATE POLICY, BYPASSRLS, HasQueryFilter, postgres tenant isolation, cross-tenant
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGRLS-001 | P1 | Multi-tenant table has no RLS enabled and no HasQueryFilter covering TenantId |
| PGRLS-002 | P1 | BYPASSRLS granted to the application database role |
| PGRLS-003 | P2 | Table has RLS enabled but no permissive SELECT policy (all rows blocked silently) |
| PGRLS-004 | P2 | HasQueryFilter uses a hard-coded constant rather than a scoped service |
| PGRLS-005 | P3 | Cross-tenant isolation integration test absent for each RLS/filter-protected entity |

---

## Two approaches to PostgreSQL multitenancy

### Option A — Application-layer filter (HasQueryFilter)

```csharp
// DbContext: inject ITenantContext, apply global filter
protected override void OnModelCreating(ModelBuilder modelBuilder)
{
    modelBuilder.Entity<Order>()
        .HasQueryFilter(o => o.TenantId == _tenantContext.TenantId);
}
```

**Pros**: works with any EF Core provider, familiar C# mental model.
**Cons**: bypassed by `IgnoreQueryFilters()`, bypassed when using raw SQL or Dapper.

### Option B — PostgreSQL Row Level Security

```sql
-- Enable RLS on the table
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;  -- also applies to table owner

-- Application role (never uses BYPASSRLS)
CREATE ROLE app_user NOLOGIN;
GRANT SELECT, INSERT, UPDATE, DELETE ON orders TO app_user;

-- Policy: row visible/writeable only when current_setting matches tenant_id
CREATE POLICY tenant_isolation ON orders
    AS PERMISSIVE
    FOR ALL
    TO app_user
    USING (tenant_id = current_setting('app.tenant_id')::bigint)
    WITH CHECK (tenant_id = current_setting('app.tenant_id')::bigint);
```

Set the tenant context per connection:
```csharp
// In a DbCommandInterceptor or connection factory
await cmd.ExecuteNonQueryAsync();  // after opening
await using var setCtx = conn.CreateCommand();
setCtx.CommandText = $"SET app.tenant_id = '{tenantId}'";
await setCtx.ExecuteNonQueryAsync();
```

**Pros**: enforced at the database engine level — raw SQL, Dapper, and pg_dump all respect it.
**Cons**: requires a connection interceptor to set the GUC per request; PgBouncer in transaction
mode resets session state between requests (use `SET LOCAL` inside a transaction, or use
Npgsql's connection-reuse with `NpgsqlDataSource`).

---

## Check A — No tenant isolation on a multi-tenant entity (PGRLS-001)

**Detection**: entity class has a `TenantId`/`OrgId` property AND:
- No `HasQueryFilter` in `OnModelCreating` referencing `TenantId`, AND
- No `ENABLE ROW LEVEL SECURITY` migration SQL for the table.

---

## Check B — BYPASSRLS on the application role (PGRLS-002)

```sql
-- BAD: application role can bypass every RLS policy
ALTER ROLE app_user BYPASSRLS;

-- GOOD: BYPASSRLS is reserved for DBA/migration roles only
-- app_user: no BYPASSRLS; dbmigrator: BYPASSRLS for running migrations
```

**Detection**: grep migrations/SQL for `BYPASSRLS` or `ALTER ROLE ... BYPASSRLS`.
Any occurrence on the runtime application role is PGRLS-002 P1.

---

## Check C — RLS enabled but no SELECT policy (PGRLS-003)

When `ENABLE ROW LEVEL SECURITY` is set without a permissive SELECT policy, all rows are
silently hidden from non-owner roles. This causes "missing rows" support incidents that are
hard to diagnose.

```sql
-- BAD: RLS enabled, no policy — all rows returned as 0 rows to app_user
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;

-- GOOD: permissive SELECT policy explicitly grants filtered visibility
CREATE POLICY tenant_isolation ON orders AS PERMISSIVE FOR ALL TO app_user
    USING (tenant_id = current_setting('app.tenant_id')::bigint);
```

---

## Check D — Hard-coded constant in HasQueryFilter (PGRLS-004)

```csharp
// BAD: TenantId 1 hard-coded — all tenants see the same filtered view
modelBuilder.Entity<Order>().HasQueryFilter(o => o.TenantId == 1);

// GOOD: resolve TenantId from a scoped service
modelBuilder.Entity<Order>()
    .HasQueryFilter(o => o.TenantId == _tenantContext.TenantId);
```

---

## Check E — Missing cross-tenant isolation test (PGRLS-005)

Every entity with `HasQueryFilter` or RLS must have at least one integration test that:
1. Seeds rows for Tenant A and Tenant B.
2. Queries as Tenant A and asserts Tenant B rows are absent.
3. Queries as Tenant B and asserts Tenant A rows are absent.

```csharp
[Fact]
public async Task Orders_QueryFilter_Prevents_CrossTenant_Reads()
{
    // Seed data for two tenants
    _db.Orders.AddRange(
        new Order { TenantId = 1, Status = "pending" },
        new Order { TenantId = 2, Status = "pending" });
    await _db.SaveChangesAsync();

    // Query as Tenant 1
    _tenantContext.TenantId = 1;
    var result = await _db.Orders.AsNoTracking().ToListAsync();

    Assert.All(result, o => Assert.Equal(1, o.TenantId));
    Assert.DoesNotContain(result, o => o.TenantId == 2);
}
```
