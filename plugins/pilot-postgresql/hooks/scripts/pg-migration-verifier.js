#!/usr/bin/env node
'use strict';
// PreToolUse hook — PostgreSQL EF Core migration safety verifier.
// Fires on Write/Edit/MultiEdit; only acts on files matching **/Migrations/*.cs.
// Three checks:
//   1. BLOCK  — destructive operations (DropColumn/DropTable/DropIndex/AlterColumn)
//               without the explicit "// pilot-postgresql: migration-safety approved" annotation.
//   2. WARN   — CreateIndex in Up() without a CONCURRENTLY comment.
//               PostgreSQL acquires an ACCESS EXCLUSIVE lock during non-concurrent
//               index builds, blocking all reads and writes on the table.
//   3. WARN   — new CreateTable without TenantId/OrgId and no RLS annotation
//               (advisory for multi-tenant projects; non-blocking).
// Kill-switch: set enable_pg_migration_verifier=false in pilot-postgresql userConfig.
// Always exits 0 — deny/warn are communicated via hookSpecificOutput, not exit code.

const fs   = require('node:fs');
const path = require('node:path');

function isMigrationFile(filePath) {
  return /[/\\]Migrations[/\\][^/\\]+\.cs$/i.test(filePath);
}

// Extract the Up() method body by brace-matching. Falls back to the full content
// so we never produce a false negative (missing a destructive op in Up()).
function extractUpBody(content) {
  const upRe = /\bvoid\s+Up\s*\(\s*MigrationBuilder/;
  const startM = upRe.exec(content);
  if (!startM) return content;
  const braceIdx = content.indexOf('{', startM.index + startM[0].length);
  if (braceIdx === -1) return content;
  let depth = 1;
  let i = braceIdx + 1;
  while (i < content.length && depth > 0) {
    if (content[i] === '{') depth++;
    else if (content[i] === '}') depth--;
    i++;
  }
  return content.slice(braceIdx + 1, depth === 0 ? i - 1 : i);
}

function main() {
  if (process.env.CLAUDE_PLUGIN_OPTION_ENABLE_PG_MIGRATION_VERIFIER === 'false') {
    process.exit(0);
  }

  let raw;
  try { raw = fs.readFileSync(0, 'utf8'); } catch (_) { process.exit(0); }

  let payload;
  try { payload = JSON.parse(raw); } catch (_) { process.exit(0); }

  const toolName = String(payload.tool_name || '');
  const input    = payload.tool_input || {};
  const filePath = String(input.file_path || '');

  if (!isMigrationFile(filePath)) process.exit(0);

  // Skip the eval/ tree — intentionally contains seeded defects for the evaluation harness.
  const normPath = filePath.replace(/\\/g, '/');
  if (/\/eval\//.test(normPath) || normPath.startsWith('eval/')) {
    process.exit(0);
  }

  // Gather the content being written/edited
  let content;
  if (toolName === 'Write') {
    content = String(input.content ?? '');
  } else if (toolName === 'Edit') {
    content = String(input.new_string ?? '');
  } else if (toolName === 'MultiEdit') {
    content = Array.isArray(input.edits)
      ? input.edits.map(e => String((e && e.new_string) ?? '')).join('\n')
      : '';
  } else {
    process.exit(0);
  }

  // ── Rule 1 (BLOCK): destructive DDL without approval annotation ───────────────
  // Covers DropColumn, DropTable, DropIndex, AlterColumn — these acquire an
  // ACCESS EXCLUSIVE lock in PostgreSQL, blocking all concurrent sessions.
  // Also catch raw Sql("DROP TABLE ...") / Sql("TRUNCATE ...") in Up().
  const DESTRUCTIVE_RE    = /\.(DropColumn|DropTable|DropIndex|AlterColumn)\s*\(/;
  const RAW_SQL_DROP_RE   = /migrationBuilder\.Sql\s*\(\s*(?:@\s*)?["'][^"']*(?:DROP\s+TABLE|DROP\s+INDEX|TRUNCATE\s+TABLE)/i;
  const APPROVED_RE       = /\/\/\s*pilot-postgresql:\s*migration-safety\s*approved/i;

  const upBody = extractUpBody(content);

  if ((DESTRUCTIVE_RE.test(upBody) || RAW_SQL_DROP_RE.test(upBody)) && !APPROVED_RE.test(content)) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          '[pilot-postgresql/migration-verifier] Destructive PostgreSQL migration detected ' +
          '(DropColumn / DropTable / DropIndex / AlterColumn / raw Sql DROP). ' +
          'PostgreSQL acquires an ACCESS EXCLUSIVE lock for these operations, blocking all ' +
          'reads and writes. Before proceeding, verify: (1) an expand/contract deploy window ' +
          'is planned so running pods drain before the DDL executes; (2) no deployed code ' +
          'still references the dropped column/table; (3) a backup point exists. ' +
          'When verified, add "// pilot-postgresql: migration-safety approved" above the ' +
          'operation to unblock. See the pg-migration-safety skill (PGMIG-001, PGMIG-002) ' +
          'for the expand/contract pattern.',
      },
    }));
    process.exit(0);
  }

  // ── Rule 2 (WARN): CreateIndex without CONCURRENTLY ─────────────────────────
  // PostgreSQL locks the target table with ACCESS EXCLUSIVE during a standard
  // CREATE INDEX, blocking all reads/writes. CREATE INDEX CONCURRENTLY avoids the
  // lock at the cost of two full-table scans. For EF Core migrations, the safe
  // pattern is migrationBuilder.Sql("CREATE INDEX CONCURRENTLY ...").
  const CREATE_INDEX_RE       = /\.CreateIndex\s*\(/;
  const CONCURRENTLY_HINT_RE  = /CONCURRENTLY/i;

  if (CREATE_INDEX_RE.test(upBody) && !CONCURRENTLY_HINT_RE.test(content)) {
    process.stdout.write(JSON.stringify({
      systemMessage:
        '[pilot-postgresql/migration-verifier] CreateIndex detected without a CONCURRENTLY hint. ' +
        'Standard CREATE INDEX acquires ACCESS EXCLUSIVE on the table, blocking all reads and writes. ' +
        'For production tables, replace with: ' +
        'migrationBuilder.Sql("CREATE INDEX CONCURRENTLY ix_name ON table_name (col);"). ' +
        'Note: CONCURRENTLY cannot run inside a transaction block — wrap the migration in ' +
        'migrationBuilder.Sql("COMMIT;") / "BEGIN;" if needed, or disable transactions for ' +
        'this migration. See the pg-index-strategy skill (PGIDX-006). Advisory — not blocked. ' +
        'Set enable_pg_migration_verifier=false in pilot-postgresql userConfig to suppress.',
    }));
    process.exit(0);
  }

  // ── Rule 3 (WARN): new table without tenant identifier or RLS annotation ─────
  // Only advisory — single-tenant or non-domain tables do not need RLS.
  const CREATE_TABLE_RE   = /\.CreateTable\s*\(/;
  const TENANT_SIGNAL_RE  = /TenantId|OrganisationId|OrganizationId|tenant_id/i;
  const RLS_SIGNAL_RE     = /ENABLE\s+ROW\s+LEVEL\s+SECURITY|ROW\s+LEVEL\s+SECURITY|RLS/i;

  if (
    CREATE_TABLE_RE.test(content) &&
    !TENANT_SIGNAL_RE.test(content) &&
    !RLS_SIGNAL_RE.test(content) &&
    process.env.CLAUDE_PLUGIN_OPTION_ENABLE_RLS_CHECK !== 'false'
  ) {
    process.stdout.write(JSON.stringify({
      systemMessage:
        '[pilot-postgresql/migration-verifier] New table migration has no TenantId / ' +
        'OrganisationId column and no Row Level Security annotation. For multi-tenant ' +
        'entities, either add a TenantId FK with a covering index, or add ' +
        '"-- ENABLE ROW LEVEL SECURITY" as a comment and use migrationBuilder.Sql() to ' +
        'enable RLS on the table. See the pg-multitenancy-rls skill (PGRLS-003). ' +
        'Advisory — proceed if this is a single-tenant or infrastructure/lookup table. ' +
        'Set enable_rls_check=false in pilot-postgresql userConfig to suppress.',
    }));
    process.exit(0);
  }

  process.exit(0);
}

try {
  main();
} catch (e) {
  try {
    process.stderr.write(
      `[pilot-postgresql/migration-verifier] internal error, failing open: ${e && e.message}\n`);
  } catch (_) { /* ignore */ }
}
process.exit(0);
