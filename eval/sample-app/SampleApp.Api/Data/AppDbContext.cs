// EVAL SAMPLE APP — AppDbContext.cs
// SEEDED DEFECT #3: missing global query filter for TenantId (multi-tenancy leak)
// SEEDED DEFECT #4: missing soft-delete filter (IsDeleted not filtered)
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
        // DEFECT #3: no HasQueryFilter for TenantId — all tenants' data visible
        // DEFECT #4: no HasQueryFilter for IsDeleted — soft-deleted records leak
        // Correct approach:
        // modelBuilder.Entity<User>().HasQueryFilter(u => !u.IsDeleted && u.TenantId == _tenantId);
        // modelBuilder.Entity<Order>().HasQueryFilter(o => !o.IsDeleted && o.TenantId == _tenantId);

        modelBuilder.Entity<User>().ToTable("Users");
        modelBuilder.Entity<Order>().ToTable("Orders");
    }
}
