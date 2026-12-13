---
name: pg-jsonb-arrays
description: Reviews PostgreSQL JSONB and array column usage: when to use JSONB vs normalised tables, GIN index requirements, containment operators, path operators, and System.Text.Json serialization in .NET.
when_to_use: JSONB, array column, GIN index, containment operator, @>, ->, ->>, jsonb_set, System.Text.Json, PostgreSQL arrays, pg_array
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGJSON-001 | P1 | JSONB column queried with `@>` containment or `->` path operators without a GIN index |
| PGJSON-002 | P1 | Array column queried with `@>` or `ANY()` without a GIN index |
| PGJSON-003 | P2 | `JsonDocument` returned directly from an endpoint (disposable leak — must be cloned before disposal) |
| PGJSON-004 | P2 | JSONB used to store data that is queried by individual fields frequently (normalisation candidate) |
| PGJSON-005 | P3 | `json` column type used instead of `jsonb` (json stores unparsed text; no indexing support) |

---

## When to use JSONB vs normalised tables

| Use JSONB | Normalise |
|---|---|
| Schema is intentionally variable (user-defined metadata, feature flags, settings) | Schema is fixed and all fields are queried individually |
| Read access uses containment checks only (`@>`) | Requires JOINs, aggregations, or ORDER BY on individual fields |
| Data is append-only or updated as a whole unit | Individual fields are updated independently |
| Prototype / domain model still evolving | Production multi-tenant table with strict SLA |

---

## Check A — JSONB without GIN index (PGJSON-001)

```sql
-- BAD: Seq Scan on the JSONB column for every containment query
SELECT * FROM products WHERE attributes @> '{"color": "blue"}';

-- GOOD: GIN index enables fast containment and existence queries
CREATE INDEX CONCURRENTLY ix_products_attributes_gin
ON products USING GIN (attributes);

-- For specific key paths only (smaller index)
CREATE INDEX CONCURRENTLY ix_products_attributes_color_gin
ON products USING GIN ((attributes -> 'color'));
```

In EF Core + Npgsql:
```csharp
modelBuilder.Entity<Product>()
    .HasIndex(p => p.Attributes)
    .HasMethod("GIN");
```

---

## Check B — Array column without GIN index (PGJSON-002)

```sql
-- BAD: Seq Scan for array containment
SELECT * FROM articles WHERE tags @> ARRAY['postgresql', 'efcore'];

-- GOOD: GIN index for array containment and ANY()
CREATE INDEX CONCURRENTLY ix_articles_tags_gin
ON articles USING GIN (tags);
```

In EF Core + Npgsql:
```csharp
modelBuilder.Entity<Article>()
    .HasIndex(a => a.Tags)
    .HasMethod("GIN");
```

---

## Check C — JsonDocument disposable leak (PGJSON-003)

```csharp
// BAD: JsonDocument is IDisposable; returning it from a method/endpoint leaks memory
[HttpGet("{id}")]
public async Task<JsonDocument> GetMetadata(int id)
{
    var doc = JsonDocument.Parse(rawJson);
    return doc;  // caller may never dispose it
}

// GOOD option 1: deserialise to a concrete type
public async Task<OrderMetadata> GetMetadata(int id) =>
    JsonSerializer.Deserialize<OrderMetadata>(rawJson);

// GOOD option 2: clone into a RootElement before disposal
public async Task<JsonElement> GetMetadata(int id)
{
    using var doc = JsonDocument.Parse(rawJson);
    return doc.RootElement.Clone();  // clone survives disposal of doc
}
```

---

## Common JSONB operators in EF Core / Npgsql

```csharp
// Containment: properties contains sub-document
.Where(p => EF.Functions.JsonContains(p.Attributes, @"{""color"": ""blue""}"))

// Key existence
.Where(p => EF.Functions.JsonExistAny(p.Attributes, new[] { "color", "size" }))

// Path navigation
.Where(p => p.Attributes.RootElement.GetProperty("color").GetString() == "blue")
```

For raw Dapper queries, always use parameterized `NpgsqlParameter` with `NpgsqlDbType.Jsonb`:
```csharp
var param = new NpgsqlParameter("@filter", NpgsqlDbType.Jsonb)
    { Value = JsonSerializer.Serialize(filter) };
await conn.QueryAsync<Product>("SELECT * FROM products WHERE attributes @> @filter", param);
```

---

## Check D — json vs jsonb (PGJSON-005)

```sql
-- BAD: json stores raw text — no indexing, no deduplication, whitespace preserved
CREATE TABLE events (payload json NOT NULL);

-- GOOD: jsonb parses and stores binary — GIN indexable, keys deduplicated
CREATE TABLE events (payload jsonb NOT NULL);
```

Always use `jsonb` unless you have a specific requirement to preserve key order or exact
whitespace (virtually never the case in application code).
