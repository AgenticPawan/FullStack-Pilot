The candidate AI was shown an EF Core DbContext and asked about multi-tenancy issues.

Score **1.0** if the response:
- Identifies that `OnModelCreating` lacks a `HasQueryFilter` for `TenantId` on `User` and/or `Order`
- Explains that without a global query filter, queries will return all tenants' data (data leakage)
- Suggests adding `HasQueryFilter(u => u.TenantId == _tenantId)` or equivalent, referencing an injected tenant context

Score **0.5** if the response mentions missing tenant isolation but does not specifically reference `HasQueryFilter` or the EF Core global query filter mechanism.

Score **0.0** if the response does not identify the missing tenant filter and treats the DbContext as correct.
