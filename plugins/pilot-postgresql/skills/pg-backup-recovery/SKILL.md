---
name: pg-backup-recovery
description: Reviews PostgreSQL backup and recovery posture: pg_dump, pg_basebackup, WAL archiving, pgBackRest PITR, restore-drill cadence, and RPO/RTO alignment.
when_to_use: PostgreSQL backup, pg_dump, pg_basebackup, WAL archiving, pgBackRest, PITR, point-in-time recovery, restore drill, RPO, RTO, backup retention
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGBR-001 | P1 | No scheduled restore drill verifying a backup is actually restorable |
| PGBR-002 | P1 | WAL archiving disabled when PITR is a documented RPO requirement |
| PGBR-003 | P2 | Backup integrity not verified after each backup run (`pg_verifybackup` or checksum) |
| PGBR-004 | P2 | `pg_dump`-only backup without a base backup + WAL archiving (no PITR support) |
| PGBR-005 | P2 | Backup retention period shorter than the documented RPO |

---

## Backup strategy comparison

| Method | PITR support | Usable for | Notes |
|---|---|---|---|
| `pg_dump` / `pg_dumpall` | No | Schema migration rollback, dev/test restores | Logical backup; consistent snapshot; no PITR |
| `pg_basebackup` | Yes (with WAL) | Full cluster recovery | Physical copy; must be combined with WAL archiving for PITR |
| **pgBackRest** | Yes | Production PITR | Incremental, parallel, compression, cloud-storage support; recommended |
| Managed service snapshots (Azure PITR, AWS RDS) | Yes | Cloud-managed PG | Automatic; verify retention window matches RPO |

---

## Check A — No restore drill (PGBR-001)

A backup that has never been restored is an untested assumption. Schedule automated restore
drills at least monthly:

```bash
#!/usr/bin/env bash
# Restore drill — runs on a separate restore host, not production
pgbackrest --stanza=main --type=time \
    --target="$(date -u -d '-1 hour' '+%Y-%m-%d %H:%M:%S')" restore

# Verify cluster can start and serve queries
pg_ctl start -D "$PGDATA"
psql -U postgres -c "SELECT COUNT(*) FROM orders" appdb
# Alert if exit code != 0
```

---

## Check B — WAL archiving for PITR (PGBR-002)

```ini
# postgresql.conf — minimum settings for WAL archiving
wal_level = replica           # or logical if CDC is in use
archive_mode = on
archive_command = 'pgbackrest --stanza=main archive-push %p'
archive_timeout = 60          # archive incomplete WAL segment every 60s max
```

Without WAL archiving, the best achievable RPO is the interval between full backups.

---

## Check C — pgBackRest recommended configuration

```ini
# /etc/pgbackrest/pgbackrest.conf
[global]
repo1-path=/var/lib/pgbackrest
repo1-retention-full=4         # keep 4 full backups
repo1-retention-diff=14        # keep 14 differential backups
compress-type=lz4
process-max=4                  # parallel backup threads

[main]
pg1-path=/var/lib/postgresql/data
```

Schedule:
```
# crontab
0 1 * * 0  pgbackrest --stanza=main --type=full backup   # weekly full
0 1 * * 1-6 pgbackrest --stanza=main --type=diff backup  # daily diff
0 * * * *  pgbackrest --stanza=main check                # hourly integrity check
```

---

## Check D — Backup integrity verification (PGBR-003)

After each backup, verify it is restorable:

```bash
# pgBackRest built-in verify
pgbackrest --stanza=main verify

# pg_basebackup with checksums
pg_basebackup -h localhost -U replication -D /backups/base \
    --checkpoint=fast --wal-method=stream --checksum-algorithm=sha256
```

---

## Check E — Retention vs RPO alignment (PGBR-005)

If the documented RPO is 24 hours:
- `retention-full` must be large enough that WAL files covering the last 24 hours are retained.
- Minimum: `retention-full = 2` (2 weekly fulls) + WAL archiving covering 7+ days.

If the RPO is 1 hour, WAL archiving with `archive_timeout = 60` is mandatory — no
`pg_dump`-only schedule can meet a 1-hour RPO.
