---
name: sql-efcore-advanced-mappings
description: Governs EF Core 8+ advanced mapping patterns: owned entities, shadow properties, table splitting, value converters, complex types, and IEntityTypeConfiguration. Standard IDs: EFA-001..EFA-007.
when_to_use: owned entity, OwnsOne, OwnsMany, shadow property, table splitting, value converter, complex type, IEntityTypeConfiguration, EF Core mapping, owned type, value object EF Core
---

# EF Core Advanced Mappings Governance

EF Core's advanced mapping features enable clean domain models without polluting entities
with infrastructure concerns. This skill covers owned types, shadow properties, table
splitting, value converters, and complex types (EF8+).

## Standard IDs

| ID | Severity | Rule |
|---|---|---|
| EFA-001 | P1 | Value objects must map as owned entities (`OwnsOne`/`OwnsMany`) — not as separate tables unless shared |
| EFA-002 | P2 | Shadow properties must have a documented purpose comment in `OnModelCreating` |
| EFA-003 | P1 | Table splitting must only be used when both entities always load together |
| EFA-004 | P1 | Value converters must handle `null` explicitly — unconverted nulls cause runtime exceptions |
| EFA-005 | P2 | Use `IEntityTypeConfiguration<T>` classes — do not inline mappings in `OnModelCreating` |
| EFA-006 | P1 | Complex types (EF8+ `[ComplexType]`) must not contain navigation properties |
| EFA-007 | P2 | Owned entity table names must be explicit via `ToTable()` — implicit names change with refactoring |

---

## Check EFA-001 — Owned entities for value objects

### BAD — value object as a separate entity with its own key
```csharp
public class Address
{
    public int Id { get; set; }   // unnecessary key — Address has no identity
    public string Street { get; set; }
    public string City { get; set; }
}
public class Customer
{
    public int Id { get; set; }
    public int AddressId { get; set; }   // foreign key pollution
    public Address Address { get; set; }
}
```

### GOOD — owned entity (no Id, stored in same table or owned table)
```csharp
// Domain model — no Id on value object
public record Address(string Street, string City, string PostalCode);

// EF mapping via IEntityTypeConfiguration
public class CustomerConfiguration : IEntityTypeConfiguration<Customer>
{
    public void Configure(EntityTypeBuilder<Customer> b)
    {
        b.OwnsOne(c => c.BillingAddress,  addr => {
            addr.Property(a => a.Street).HasColumnName("BillingStreet").HasMaxLength(200);
            addr.Property(a => a.City).HasColumnName("BillingCity").HasMaxLength(100);
            addr.Property(a => a.PostalCode).HasColumnName("BillingPostalCode").HasMaxLength(20);
        });
        b.OwnsOne(c => c.ShippingAddress, addr => {
            addr.ToTable("CustomerShippingAddress");   // EFA-007: explicit table name
        });
    }
}
```

---

## Check EFA-002 — Shadow properties with documented purpose

```csharp
public class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    public void Configure(EntityTypeBuilder<Order> b)
    {
        // Shadow property: stores legacy ERP sync timestamp — not in domain model
        // because the domain should not know about ERP coupling (see ADR-003)
        b.Property<DateTime?>("ErpSyncedAt").HasColumnName("erp_synced_at");

        // Shadow foreign key for the audit-fields pattern (CreatedBy, ModifiedBy)
        // — set by AuditInterceptor, not by application code
        b.Property<string>("CreatedBy").HasMaxLength(256).IsRequired();
    }
}
```

---

## Check EFA-004 — Null-safe value converters

### BAD — converter crashes on null input
```csharp
b.Property(o => o.Currency)
    .HasConversion(
        v => v.Code,           // NullReferenceException if Currency is null
        v => new Currency(v)
    );
```

### GOOD — handle null in both directions
```csharp
b.Property(o => o.Currency)
    .HasConversion(
        v => v == null ? null : v.Code,
        v => v == null ? null : new Currency(v)
    )
    .IsRequired(false);
```

---

## Check EFA-005 — IEntityTypeConfiguration classes

### BAD — large OnModelCreating method
```csharp
protected override void OnModelCreating(ModelBuilder mb)
{
    mb.Entity<Order>(b => {
        b.HasKey(o => o.Id);
        b.Property(o => o.Total)...
        // 50 more lines for Order, then 50 for Customer, etc.
    });
}
```

### GOOD — one configuration class per entity
```csharp
// OrderConfiguration.cs
public class OrderConfiguration : IEntityTypeConfiguration<Order>
{
    public void Configure(EntityTypeBuilder<Order> b)
    {
        b.HasKey(o => o.Id);
        b.Property(o => o.Total).HasPrecision(18, 4).IsRequired();
        b.OwnsOne(o => o.ShippingAddress);
        b.HasMany(o => o.Lines).WithOne(l => l.Order).HasForeignKey(l => l.OrderId);
    }
}

// In DbContext:
protected override void OnModelCreating(ModelBuilder mb)
    => mb.ApplyConfigurationsFromAssembly(typeof(AppDbContext).Assembly);
```

---

## Check EFA-006 — Complex types (EF Core 8+)

```csharp
// Complex types are value types mapped inline — no key, no navigation properties
[ComplexType]
public record Money(decimal Amount, string Currency);

public class Order
{
    public Guid Id { get; set; }
    public Money Price { get; set; }   // mapped as (Price_Amount, Price_Currency) columns
}

// BAD for ComplexType — navigation properties are not supported
[ComplexType]
public class OrderLine
{
    public Product Product { get; set; }   // ❌ navigation not allowed in complex types
}
```

Use `OwnsOne` for owned types that need navigation properties; use `[ComplexType]` for
pure value types with scalar properties only.

---

## References

- EF Core owned entity types: https://learn.microsoft.com/ef/core/modeling/owned-entities
- EF Core shadow properties: https://learn.microsoft.com/ef/core/modeling/shadow-properties
- EF Core value converters: https://learn.microsoft.com/ef/core/modeling/value-conversions
- EF Core complex types (EF8): https://learn.microsoft.com/ef/core/what-is-new/ef-core-8.0/whatsnew#value-objects-using-complex-types
