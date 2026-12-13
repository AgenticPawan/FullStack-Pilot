---
name: pg-efcore-npgsql
description: Reviews EF Core + Npgsql provider configuration: UseNpgsql, UseSnakeCaseNamingConvention, HasPostgresEnum, NodaTime mapping, JSONB/array owned entities, computed columns, and connection string best practices.
when_to_use: EF Core, Npgsql, UseNpgsql, UseSnakeCaseNamingConvention, HasPostgresEnum, NodaTime, JSONB mapping, computed column, owned entity, Npgsql provider
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGEF-001 | P2 | `UseNpgsql` present but `UseSnakeCaseNamingConvention` absent — EF Core defaults to PascalCase causing column-name drift |
| PGEF-002 | P1 | PostgreSQL enum type mapped via `HasPostgresEnum` but `MapEnum` not called in `NpgsqlDataSourceBuilder` |
| PGEF-003 | P2 | `DateTime`/`DateTimeOffset` used instead of NodaTime types when `UseNodaTime()` is configured |
| PGEF-004 | P2 | JSONB column mapped as `string` without a `JsonSerializerOptions` or `JsonValueConverter` configuration |
| PGEF-005 | P2 | Owned entity using `OwnsOne` mapped to a JSONB column without `.ToJson()` (EF Core 8+) |
| PGEF-006 | P3 | Computed column using `HasComputedColumnSql` without the `stored: true` flag when persistence is intended |

---

## Check A — UseSnakeCaseNamingConvention (PGEF-001)

PostgreSQL conventions use `snake_case` for all identifiers. Without the naming convention,
EF Core generates PascalCase column names which must be quoted and become a maintenance burden.

```csharp
// BAD: PascalCase table/column names
builder.Services.AddDbContext<AppDbContext>(opt =>
    opt.UseNpgsql(connStr));

// GOOD: snake_case applied globally
builder.Services.AddDbContext<AppDbContext>(opt =>
    opt.UseNpgsql(connStr)
       .UseSnakeCaseNamingConvention());
```

Install: `dotnet add package EFCore.NamingConventions`

---

## Check B — HasPostgresEnum without MapEnum (PGEF-002)

```csharp
// In OnModelCreating — registers the type mapping
modelBuilder.HasPostgresEnum<OrderStatus>();

// ALSO required at startup — without this Npgsql cannot serialize/deserialize the enum
var dataSourceBuilder = new NpgsqlDataSourceBuilder(connStr);
dataSourceBuilder.MapEnum<OrderStatus>();  // PGEF-002 if missing
var dataSource = dataSourceBuilder.Build();

builder.Services.AddDbContext<AppDbContext>(opt =>
    opt.UseNpgsql(dataSource));
```

---

## Check C — DateTime vs NodaTime (PGEF-003)

When `UseNodaTime()` is configured, use NodaTime types throughout to avoid timezone
ambiguity. `DateTime` stores no timezone info; NodaTime's `Instant` maps to `timestamptz`.

```csharp
// BAD: DateTime without timezone info
public DateTime CreatedAt { get; set; }

// GOOD: NodaTime Instant — always UTC, maps to timestamptz
public NodaTime.Instant CreatedAt { get; set; }
```

Enable:
```csharp
opt.UseNpgsql(connStr, npgsql => npgsql.UseNodaTime());
```

---

## Check D — JSONB column as string without converter (PGEF-004)

```csharp
// BAD: mapped as string — no automatic serialization
public string Metadata { get; set; }  // column is jsonb

// GOOD: use a typed value converter
public OrderMetadata Metadata { get; set; }

// In entity configuration:
builder.Property(o => o.Metadata)
    .HasColumnType("jsonb")
    .HasConversion(
        v => JsonSerializer.Serialize(v, _opts),
        v => JsonSerializer.Deserialize<OrderMetadata>(v, _opts));
```

---

## Check E — Owned entity without ToJson (PGEF-005)

EF Core 8+ supports mapping owned entities directly to a JSONB column via `.ToJson()`.
Without it, EF Core generates separate normalized columns.

```csharp
// GOOD (EF Core 8+): owned entity maps to a single JSONB column
modelBuilder.Entity<Order>()
    .OwnsOne(o => o.ShippingAddress, sa =>
    {
        sa.ToJson();  // maps to a "shipping_address" jsonb column
    });
```

---

## Check F — Computed column without stored flag (PGEF-006)

```csharp
// BAD: virtual computed column — computed on every read, not persisted
builder.Property(o => o.FullName)
    .HasComputedColumnSql("first_name || ' ' || last_name");

// GOOD: stored computed column — persisted and indexable
builder.Property(o => o.FullName)
    .HasComputedColumnSql("first_name || ' ' || last_name", stored: true);
```

PostgreSQL only supports `STORED` generated columns (computed at write time).
Npgsql maps EF Core's `stored: true` to `GENERATED ALWAYS AS (...) STORED`.
