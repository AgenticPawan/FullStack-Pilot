---
name: pg-testing
description: Reviews PostgreSQL testing strategies: pgTAP for database unit tests, Testcontainers.PostgreSQL for integration tests, Respawn for cleanup between tests, and database fixture strategies for .NET projects.
when_to_use: PostgreSQL testing, pgTAP, Testcontainers, Testcontainers.PostgreSQL, Respawn, database test, integration test, fixture, test cleanup, database unit test
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGTEST-001 | P2 | Integration test hits a shared/live database instead of an isolated Testcontainers instance |
| PGTEST-002 | P2 | PostgreSQL function, procedure, or trigger with branching logic has no pgTAP test |
| PGTEST-003 | P2 | Test suite modifies shared state without Respawn cleanup between tests |
| PGTEST-004 | P3 | Only the happy path tested in database functions — error/rollback branches untested |
| PGTEST-005 | P3 | Per-test seed data duplicated instead of a shared setup fixture |

---

## Testcontainers for integration tests (PGTEST-001)

Testcontainers spins up a real PostgreSQL container per test run — no shared state,
no manual cleanup, identical schema to production.

```csharp
// NuGet: Testcontainers.PostgreSql
public class OrderRepositoryTests : IAsyncLifetime
{
    private PostgreSqlContainer _pg = null!;
    private AppDbContext _db = null!;

    public async Task InitializeAsync()
    {
        _pg = new PostgreSqlBuilder()
            .WithImage("postgres:16-alpine")
            .Build();
        await _pg.StartAsync();

        var opts = new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql(_pg.GetConnectionString())
            .UseSnakeCaseNamingConvention()
            .Options;
        _db = new AppDbContext(opts);
        await _db.Database.MigrateAsync();  // apply all EF Core migrations
    }

    public async Task DisposeAsync()
    {
        await _db.DisposeAsync();
        await _pg.DisposeAsync();
    }

    [Fact]
    public async Task CreateOrder_Persists_And_Loads()
    {
        var order = new Order { TenantId = 1, Status = "pending" };
        _db.Orders.Add(order);
        await _db.SaveChangesAsync();

        var loaded = await _db.Orders.AsNoTracking()
            .FirstOrDefaultAsync(o => o.Id == order.Id);
        Assert.NotNull(loaded);
        Assert.Equal("pending", loaded!.Status);
    }
}
```

---

## Respawn for fast test cleanup (PGTEST-003)

When a single container is reused across many tests, Respawn resets the database to a
clean state between tests far faster than re-running migrations:

```csharp
// NuGet: Respawn, Respawn.Postgres
public class DatabaseFixture : IAsyncLifetime
{
    public PostgreSqlContainer Container { get; private set; } = null!;
    private Respawner _respawner = null!;

    public async Task InitializeAsync()
    {
        Container = new PostgreSqlBuilder().WithImage("postgres:16-alpine").Build();
        await Container.StartAsync();
        // ... run migrations ...

        _respawner = await Respawner.CreateAsync(
            Container.GetConnectionString(),
            new RespawnerOptions
            {
                DbAdapter = DbAdapter.Postgres,
                SchemasToInclude = new[] { "public" },
                TablesToIgnore = new[] { "__EFMigrationsHistory" }
            });
    }

    public Task ResetAsync() => _respawner.ResetAsync(Container.GetConnectionString());
    public Task DisposeAsync() => Container.DisposeAsync().AsTask();
}

// In each test:
public async Task InitializeAsync() => await _fixture.ResetAsync();
```

---

## pgTAP for database unit tests (PGTEST-002)

pgTAP is a TAP-compatible unit testing framework for PostgreSQL. Use it for functions,
procedures, triggers, and RLS policies.

```sql
-- Install pgTAP (run in a migration or test setup)
CREATE EXTENSION IF NOT EXISTS pgtap;

-- Test: approve_order() sets status to 'approved'
BEGIN;
SELECT plan(2);  -- expect 2 assertions

-- Setup
INSERT INTO orders (id, tenant_id, status) VALUES (1, 1, 'pending');

-- Call function under test
SELECT approve_order(1);

-- Assert
SELECT is(
    (SELECT status FROM orders WHERE id = 1),
    'approved',
    'approve_order sets status to approved'
);
SELECT is(
    (SELECT COUNT(*)::int FROM orders WHERE status = 'pending'),
    0,
    'no pending orders remain'
);

SELECT * FROM finish();
ROLLBACK;
```

Wire pgTAP tests into CI:
```bash
pg_prove -d appdb --ext .sql tests/sql/
```

---

## Shared fixture pattern (PGTEST-005)

```csharp
// BAD: seed duplicated in every test method
[Fact]
public async Task Test1()
{
    _db.Customers.Add(new Customer { Name = "Alice", TenantId = 1 });
    await _db.SaveChangesAsync();
    // ...
}

// GOOD: seed in a shared setup method
public async Task InitializeAsync()
{
    await _fixture.ResetAsync();
    _db.Customers.AddRange(
        new Customer { Name = "Alice", TenantId = 1 },
        new Customer { Name = "Bob",   TenantId = 2 });
    await _db.SaveChangesAsync();
}
```
