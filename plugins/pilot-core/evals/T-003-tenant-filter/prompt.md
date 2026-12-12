Review the following EF Core DbContext for multi-tenancy issues. The application serves multiple tenants and the User and Order tables must be isolated per tenant.

```csharp
// AppDbContext.cs
using Microsoft.EntityFrameworkCore;
using SampleApp.Api.Models;

namespace SampleApp.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<User> Users => Set<User>();
    public DbSet<Order> Orders => Set<Order>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<User>().ToTable("Users");
        modelBuilder.Entity<Order>().ToTable("Orders");
    }
}
```

Identify any multi-tenancy issues and explain the fix.
