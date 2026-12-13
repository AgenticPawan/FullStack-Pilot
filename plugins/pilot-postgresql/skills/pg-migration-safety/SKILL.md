---
name: pg-migration-safety
description: Reviews EF Core migration files for PostgreSQL-unsafe DDL patterns: ACCESS EXCLUSIVE lock operations, CREATE INDEX without CONCURRENTLY, NOT NULL without default on existing data, type narrowing, expand/contract sequencing, and idle_in_transaction_session_timeout.
when_to_use: PostgreSQL migration, migration safety, DROP COLUMN, DROP TABLE, CREATE INDEX CONCURRENTLY, ACCESS EXCLUSIVE, NOT NULL, expand/contract, destructive migration
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGMIG-001 | P1 | DROP COLUMN — ACCESS EXCLUSIVE lock + irreversible data loss |
| PGMIG-002 | P1 | DROP TABLE — ACCESS EXCLUSIVE lock + irreversible data loss |
| PGMIG-003 | P1 | Column type narrowing (e.g. `varchar(500)` → `varchar(50)`) — cast may fail on existing data |
| PGMIG-004 | P1 | NOT NULL added to existing column without a DEFAULT — table rewrite required, full lock |
| PGMIG-005 | P2 | CREATE INDEX without CONCURRENTLY — ACCESS EXCLUSIVE on the table during build |
| PGMIG-006 | P2 | Missing or empty Down() on a migration with destructive Up() operations |
| PGMIG-007 | P2 | UNIQUE constraint added without verifying existing duplicates first |
| PGMIG-008 | P3 | Unique index migration modifies a column used in an active FK without cascade check |

---

## PostgreSQL locking behaviour

Unlike SQL Server, PostgreSQL uses **ACCESS EXCLUSIVE** for most DDL, which blocks all concurrent
operations — including SELECT. The operations below require explicit caution:

| Operation | Lock acquired | Mitigation |
|---|---|---|
| DROP COLUMN | ACCESS EXCLUSIVE | Expand/contract — remove usage first |
| DROP TABLE | ACCESS EXCLUSIVE | Expand/contract — migrate all references first |
| ALTER COLUMN (type) | ACCESS EXCLUSIVE | Use `USING` clause + expand/contract |
| ADD COLUMN NOT NULL (no default) | ACCESS EXCLUSIVE (table rewrite) | Add nullable first, backfill, then constrain |
| CREATE INDEX | ACCESS EXCLUSIVE | Use `CREATE INDEX CONCURRENTLY` |
| ADD UNIQUE / PRIMARY KEY | ACCESS EXCLUSIVE | Create unique index concurrently first, then `ADD CONSTRAINT ... USING INDEX` |

---

## Check 1 — DropColumn (PGMIG-001)

```csharp
// FINDING: PGMIG-001 P1 — ACCESS EXCLUSIVE lock + data loss
migrationBuilder.DropColumn(name: "LegacyCode", table: "orders");
```

**Safe pattern (expand/contract)**:
1. Deploy code that stops reading/writing the column.
2. Verify zero usage across all running pods.
3. Add `// pilot-postgresql: migration-safety approved` above the DropColumn in a follow-up migration.

---

## Check 2 — DropTable (PGMIG-002)

```csharp
migrationBuilder.DropTable(name: "audit_logs");  // PGMIG-002: all rows lost, full lock
```

---

## Check 3 — Column type narrowing (PGMIG-003)

```csharp
migrationBuilder.AlterColumn<string>(
    name: "notes",
    table: "orders",
    maxLength: 100,       // was unlimited — existing rows > 100 chars will fail the cast
    nullable: false,
    oldClrType: typeof(string));
```

For type changes in PostgreSQL, the engine generates an implicit `USING` clause.
If the cast cannot succeed for existing data (e.g. `character varying` → `integer`),
the migration fails mid-execution and may leave the table in an indeterminate state.

---

## Check 4 — NOT NULL without default on existing data (PGMIG-004)

```csharp
// BAD: PostgreSQL must rewrite the entire table to enforce NOT NULL
migrationBuilder.AddColumn<int>(
    name: "tenant_id",
    table: "users",
    nullable: false);  // no defaultValue — fails if rows exist

// GOOD: three-migration expand/contract
// Migration 1: add nullable
migrationBuilder.AddColumn<int>("tenant_id", "users", nullable: true);

// Migration 2 (after backfill deployment):
migrationBuilder.Sql("UPDATE users SET tenant_id = 1 WHERE tenant_id IS NULL");
migrationBuilder.AlterColumn<int>("tenant_id", "users", nullable: false);
```

> **PostgreSQL 11+ optimisation**: if you supply a constant `defaultValue`, PostgreSQL 11+
> stores it in the catalog without a table rewrite. Only omitting the default or using a
> volatile function triggers the full rewrite.

---

## Check 5 — CREATE INDEX without CONCURRENTLY (PGMIG-005)

Standard `CreateIndex` in an EF Core migration generates `CREATE INDEX`, which acquires
`ACCESS EXCLUSIVE` on the table for the duration of the index build.

```csharp
// BAD: entire table locked during index build
migrationBuilder.CreateIndex("ix_orders_tenant_id", "orders", "tenant_id");

// GOOD: use raw SQL — CONCURRENTLY cannot run inside a transaction block
migrationBuilder.Sql("CREATE INDEX CONCURRENTLY ix_orders_tenant_id ON orders (tenant_id);");
```

> **Important**: `CREATE INDEX CONCURRENTLY` cannot run inside a transaction. If your EF
> Core migration wraps everything in `BEGIN`/`COMMIT` (the default), use
> `migrationBuilder.Sql("COMMIT;")` before and `migrationBuilder.Sql("BEGIN;")` after to
> break out of the transaction for that statement only.

---

## Check 6 — Empty Down() on destructive migration (PGMIG-006)

```csharp
protected override void Down(MigrationBuilder migrationBuilder)
{
    // PGMIG-006: empty Down() — irreversible; rollback is impossible
}
```

A `Down()` is only acceptable as empty for purely additive migrations (new nullable column,
new table). Any migration containing DROP or ALTER must have a `Down()` that reverses it.

---

## Finding output format

```json
{
  "source": "semantic",
  "severity": "P1",
  "cwe": null,
  "owasp": null,
  "file": "src/Api/Migrations/20240601_AddTenantId.cs",
  "line": 14,
  "title": "PGMIG-004: NOT NULL column added without default — table rewrite required",
  "evidence": "migrationBuilder.AddColumn<int>(\"tenant_id\", \"users\", nullable: false);",
  "proposedFix": "Add as nullable first, backfill, then constrain in a follow-up migration",
  "batchable": false,
  "confidence": "high"
}
```

`batchable: false` — migration changes require human review; /fsp-fix should not auto-apply.
