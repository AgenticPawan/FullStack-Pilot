---
name: pg-data-protection
description: Reviews PostgreSQL data protection: pgcrypto column encryption, SSL/TLS sslmode=verify-full, pg_audit access logging, Row Level Security as an access-control layer, and secrets management via Vault or Key Vault.
when_to_use: data protection, pgcrypto, column encryption, SSL, TLS, sslmode, pg_audit, audit logging, secrets management, Vault, Key Vault, sensitive column, PII, GDPR
---

## Standard IDs

| ID | Severity | What it checks |
|----|----------|----------------|
| PGDP-001 | P1 | PII or highly sensitive column (SSN, payment data, health data) with no encryption at column or application level |
| PGDP-002 | P1 | PostgreSQL connection string without `sslmode=require` or `sslmode=verify-full` |
| PGDP-003 | P2 | No `pg_audit` or equivalent audit extension configured for sensitive table access |
| PGDP-004 | P2 | Encryption key stored in the same database or plaintext in the application config |
| PGDP-005 | P3 | Row Level Security not used as a defence-in-depth access-control layer for sensitive tables |

---

## Check A — Column-level encryption (PGDP-001)

PostgreSQL does not have a native Always Encrypted equivalent (SQL Server feature).
Options for column-level encryption:

### Option 1 — Application-layer encryption (recommended)

```csharp
// Encrypt before writing, decrypt after reading — key managed in Azure Key Vault / AWS KMS
public class EncryptedConverter : ValueConverter<string, string>
{
    public EncryptedConverter(IEncryptionService enc) : base(
        v => enc.Encrypt(v),
        v => enc.Decrypt(v)) { }
}

// In entity configuration
builder.Property(c => c.SocialSecurityNumber)
    .HasConversion(new EncryptedConverter(_encryptionService));
```

### Option 2 — pgcrypto extension

```sql
-- Enable extension (run once, in a migration)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Store encrypted
INSERT INTO customers (ssn)
VALUES (pgp_sym_encrypt('123-45-6789', current_setting('app.encryption_key')));

-- Read decrypted
SELECT pgp_sym_decrypt(ssn::bytea, current_setting('app.encryption_key'))
FROM customers WHERE id = $1;
```

> **Key management**: never store the encryption key in `postgresql.conf` as a plain GUC
> in production. Use `current_setting('app.encryption_key')` set per-session from a secret
> injected at connection time (e.g., via Vault or Azure Key Vault), or use application-layer
> encryption with the key stored in the secret manager.

---

## Check B — SSL/TLS connection (PGDP-002)

**BAD** — plaintext connection (credentials and data in transit unencrypted):
```
Host=pg.prod.example.com;Database=appdb;Username=app;SSL Mode=Disable
```

**GOOD** — enforce TLS with certificate verification:
```
Host=pg.prod.example.com;Database=appdb;Username=app;SSL Mode=VerifyFull;Root Certificate=/etc/ssl/certs/pg-ca.crt
```

Credentials must come from a secrets manager — never hardcoded in connection strings.

Npgsql connection string SSL modes:

| Mode | Server cert verified | Use when |
|---|---|---|
| `Disable` | No | Local dev only |
| `Allow` / `Prefer` | No | Opportunistic — not secure |
| `Require` | No | Encrypts traffic but no MITM protection |
| **`VerifyCA`** | CA only | Good; verifies CA but not hostname |
| **`VerifyFull`** | CA + hostname | Required for production |

---

## Check C — pg_audit access logging (PGDP-003)

```sql
-- Enable extension
CREATE EXTENSION IF NOT EXISTS pgaudit;

-- postgresql.conf settings for session-level audit
-- pgaudit.log = 'read,write,ddl'  -- log SELECT, DML, DDL
-- pgaudit.log_relation = on       -- log each relation (table) separately
-- pgaudit.log_catalog = off       -- skip system-catalog queries (noise)
```

For compliance (GDPR, HIPAA) configure object-level logging per sensitive table:
```sql
SELECT pgaudit.set_config('object', false, false);
SECURITY LABEL FOR pgaudit ON TABLE customers IS 'OBJECT';
```

---

## Check D — Key storage risk (PGDP-004)

**BAD** — encryption key in appsettings.json (committed to source control):
```json
{ "EncryptionKey": "<plaintext-key-here>" }
```

**GOOD** — key resolved from Azure Key Vault / AWS Secrets Manager at startup:
```csharp
// Key loaded at startup via DefaultAzureCredential and injected as IEncryptionService
builder.Services.AddSingleton<IEncryptionService>(sp =>
    new AzureKeyVaultEncryptionService(keyVaultUri, keyName));
```

Never store encryption keys in:
- Database rows or columns
- Plaintext config files committed to source control
- Environment variables visible in CI pipeline logs
- Container registry image layers

---

## Check E — RLS as defence-in-depth (PGDP-005)

Row Level Security should be applied to sensitive tables as a defence-in-depth layer, even
when application-layer `HasQueryFilter` is already in place. Database roles should not be
able to bypass the filter by executing ad hoc queries.

See `pg-multitenancy-rls` for the full RLS policy pattern.
