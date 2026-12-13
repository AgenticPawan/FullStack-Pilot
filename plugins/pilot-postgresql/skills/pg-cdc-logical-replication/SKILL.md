---
name: pg-cdc-logical-replication
description: Reviews PostgreSQL CDC and logical replication patterns: logical replication slots, pgoutput/wal2json decoders, Debezium PostgreSQL connector, LISTEN/NOTIFY for lightweight events, and replication slot lag monitoring.
when_to_use: CDC, change data capture, logical replication, logical replication slot, pgoutput, wal2json, Debezium, LISTEN NOTIFY, replication lag, slot lag, WAL accumulation
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGCDC-001 | P1 | Audit history built with app-side triggers or shadow tables instead of logical replication or temporal alternatives |
| PGCDC-002 | P2 | Logical replication slot with no retention/cleanup policy — inactive slot accumulates WAL indefinitely |
| PGCDC-003 | P2 | Downstream sync polls a `updated_at` timestamp column instead of logical replication — misses deletes |
| PGCDC-004 | P2 | `LISTEN`/`NOTIFY` used for critical event delivery without fallback for missed notifications |
| PGCDC-005 | P2 | No monitoring for replication slot lag (`pg_replication_slots.confirmed_flush_lsn`) |

---

## Logical replication architecture

```
PostgreSQL (publisher)                    Consumer (subscriber)
   WAL (write-ahead log)
       │
       └─► logical replication slot
               │  pgoutput decoder
               │  (or wal2json for JSON format)
               └──► Debezium / custom consumer
                         │
                         └──► Kafka / Azure Event Hub / outbox processor
```

---

## Check A — App-side triggers for audit (PGCDC-001)

```sql
-- BAD: hand-rolled audit trigger — maintainability and performance burden
CREATE OR REPLACE FUNCTION audit_orders() RETURNS trigger AS $$
BEGIN
    INSERT INTO orders_audit SELECT NOW(), TG_OP, OLD.*;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER orders_audit_trigger
AFTER INSERT OR UPDATE OR DELETE ON orders
FOR EACH ROW EXECUTE FUNCTION audit_orders();
```

**GOOD** — use logical replication with `pgoutput` and a Debezium connector:
1. Enable `wal_level = logical` in `postgresql.conf`.
2. Create a publication: `CREATE PUBLICATION orders_pub FOR TABLE orders;`
3. Connect Debezium PostgreSQL connector to consume the slot.

For simple audit trails, consider `temporal_tables` extension or application-layer event sourcing.

---

## Check B — Inactive replication slot (PGCDC-002)

An inactive logical replication slot prevents WAL cleanup — the server accumulates WAL
files indefinitely, risking disk exhaustion.

```sql
-- Monitor slot lag
SELECT slot_name, active, pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn) AS lag_bytes
FROM pg_replication_slots
WHERE slot_type = 'logical';
```

Alert when `lag_bytes > 1 GB`. Drop inactive slots that have been idle for > 24 hours.

Safe maximum slot retention (configure in `postgresql.conf`):
```ini
max_slot_wal_keep_size = 10GB  # auto-drop slot if WAL accumulation exceeds this
```

---

## Check C — Logical replication slot setup (Debezium)

```sql
-- postgresql.conf
wal_level = logical
max_replication_slots = 10
max_wal_senders = 10

-- Create a replication role (never use superuser)
CREATE ROLE debezium_user LOGIN REPLICATION;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO debezium_user;

-- Create publication for the tables you want to track
CREATE PUBLICATION app_publication FOR TABLE orders, customers, payments;
```

Debezium connector configuration (Kafka Connect):
```json
{
  "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
  "database.hostname": "pg.prod.example.com",
  "database.dbname": "appdb",
  "database.user": "debezium_user",
  "plugin.name": "pgoutput",
  "publication.name": "app_publication",
  "slot.name": "debezium_slot"
}
```

---

## Check D — LISTEN/NOTIFY limitations (PGCDC-004)

`LISTEN`/`NOTIFY` delivers events only to actively listening connections. Missed
notifications (connection dropped, listener not running) are silently lost.

```csharp
// GOOD: use LISTEN/NOTIFY for low-criticality signals only (e.g., cache invalidation)
// Always pair with a polling fallback or idempotent re-sync
await using var conn = await _dataSource.OpenConnectionAsync();
await conn.ExecuteNonQueryAsync("LISTEN order_updated");
conn.Notification += (_, args) => _cacheInvalidator.InvalidateOrder(args.AdditionalInformation);
```

For critical event delivery (financial transactions, compliance events), use the
transactional outbox pattern with logical replication instead — see `pilot-dotnet:dotnet-outbox-pattern`.

---

## Check E — Slot lag monitoring (PGCDC-005)

```sql
-- Query to track all logical slot lags
SELECT
    slot_name,
    plugin,
    active,
    pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), confirmed_flush_lsn)) AS lag_size,
    confirmed_flush_lsn
FROM pg_replication_slots
ORDER BY lag_size DESC;
```

Alert thresholds (adjust to your disk capacity):
- Warning: > 500 MB lag
- Critical: > 2 GB lag or slot inactive > 1 hour
