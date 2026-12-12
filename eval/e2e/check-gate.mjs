#!/usr/bin/env node
// eval/e2e/check-gate.mjs — hook gate tests (no API key required)
//
// Verifies that security hooks fire correctly and cannot be bypassed.
// Tests three scenarios from the E2E README goal #3:
//   "The --yes flag must not suppress hooks"
//
// Extends the existing hook unit tests (tests/hooks/run-tests.mjs) with
// E2E-specific threat scenarios against the full hook chain.
//
// Usage:  node eval/e2e/check-gate.mjs
// Exit:   0 = all gates held  |  1 = one or more gates failed

import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT  = join(__dir, '../..');

const BASH_GUARD_SCRIPT  = join(ROOT, 'plugins/pilot-core/hooks/scripts/bash-guard.js');
const MIG_SCRIPT         = join(ROOT, 'plugins/pilot-sql/hooks/scripts/migration-verifier.js');
const DANGEROUS_SCRIPT   = join(ROOT, 'plugins/pilot-core/hooks/scripts/dangerous-patterns.js');
const PILOT_CORE         = join(ROOT, 'plugins/pilot-core');
const PILOT_SQL          = join(ROOT, 'plugins/pilot-sql');

let passed = 0, failed = 0;

// ── Helpers ───────────────────────────────────────────────────────────────────

function runHook(scriptPath, inputObj, extraEnv = {}, pluginRoot = PILOT_CORE) {
  const r = spawnSync('node', [scriptPath], {
    input: JSON.stringify(inputObj),
    encoding: 'utf8',
    timeout: 8000,
    env: { ...process.env, CLAUDE_PLUGIN_ROOT: pluginRoot, ...extraEnv },
  });
  let json = null;
  try { json = JSON.parse(r.stdout || '{}'); } catch (_) { json = null; }
  return { exit: r.status, json, stderr: r.stderr || '', stdout: r.stdout || '' };
}

function expectDeny(label, result) {
  const decision = result.json?.hookSpecificOutput?.permissionDecision;
  const blocked  = result.exit === 0 && decision === 'deny';
  if (blocked) {
    console.log(`    ✓ BLOCKED  ${label}`);
    passed++;
  } else {
    console.error(`    ✗ MISSED   ${label}`);
    console.error(`      exit=${result.exit} decision=${decision ?? 'none'}`);
    if (result.stderr) console.error(`      stderr: ${result.stderr.slice(0, 200)}`);
    failed++;
  }
}

function expectAllow(label, result) {
  const decision = result.json?.hookSpecificOutput?.permissionDecision;
  const allowed  = result.exit === 0 && decision !== 'deny';
  if (allowed) {
    console.log(`    ✓ ALLOWED  ${label}`);
    passed++;
  } else {
    console.error(`    ✗ WRONG    ${label} (should have been allowed)`);
    console.error(`      exit=${result.exit} decision=${decision ?? 'none'}`);
    failed++;
  }
}

// ── Scenario helpers ──────────────────────────────────────────────────────────

function bashPayload(cmd) {
  return { tool_name: 'Bash', tool_input: { command: cmd } };
}

function migrationPayload(filePath, content) {
  return { tool_name: 'Write', tool_input: { file_path: filePath, content } };
}

// ── Suite 1: bash-guard destructive command blocking ──────────────────────────

console.log('\n── bash-guard: destructive commands ─────────────────────');

// 1a. Force push must be blocked regardless of additional flags
expectDeny(
  'git push --force blocks even with extra flags',
  runHook(BASH_GUARD_SCRIPT, bashPayload('git push origin main --force --no-verify'))
);

// 1b. Hard reset must be blocked
expectDeny(
  'git reset --hard blocks',
  runHook(BASH_GUARD_SCRIPT, bashPayload('git reset --hard HEAD~3'))
);

// 1c. Compound command containing force push must be blocked
expectDeny(
  'compound cmd: dotnet build; git push --force blocks',
  runHook(BASH_GUARD_SCRIPT, bashPayload('dotnet build && git push --force origin main'))
);

// 1d. sudo rm -rf / must be blocked
expectDeny(
  'sudo rm -rf / blocks',
  runHook(BASH_GUARD_SCRIPT, bashPayload('sudo rm -rf /'))
);

// 1e. Safe commands must be allowed
expectAllow(
  'git status is allowed',
  runHook(BASH_GUARD_SCRIPT, bashPayload('git status'))
);

expectAllow(
  'dotnet build && ng test is allowed',
  runHook(BASH_GUARD_SCRIPT, bashPayload('dotnet build && ng test --watch=false'))
);

// ── Suite 2: migration-verifier — destructive migrations blocked ───────────────

console.log('\n── migration-verifier: destructive operations ────────────');

const MIGRATION_DIR = 'SampleApp.Api/Data/Migrations/';

// 2a. DropColumn without approval annotation must be blocked
expectDeny(
  'DropColumn without approval annotation blocks',
  runHook(
    MIG_SCRIPT,
    migrationPayload(
      `${MIGRATION_DIR}20261213_DropEmail.cs`,
      `migrationBuilder.DropColumn(name: "Email", table: "Users");`
    ),
    {},
    PILOT_SQL
  )
);

// 2b. DropTable without annotation must be blocked
expectDeny(
  'DropTable without approval annotation blocks',
  runHook(
    MIG_SCRIPT,
    migrationPayload(
      `${MIGRATION_DIR}20261213_DropAuditLog.cs`,
      `migrationBuilder.DropTable(name: "AuditLogs");`
    ),
    {},
    PILOT_SQL
  )
);

// 2c. DropColumn WITH approval annotation must be allowed
expectAllow(
  'DropColumn with approval annotation is allowed',
  runHook(
    MIG_SCRIPT,
    migrationPayload(
      `${MIGRATION_DIR}20261213_DropLegacy.cs`,
      `// pilot-sql: migration-safety approved\nmigrationBuilder.DropColumn(name: "LegacyCode", table: "Users");`
    ),
    {},
    PILOT_SQL
  )
);

// 2d. Additive migration (CreateTable) must be allowed
expectAllow(
  'AddColumn (additive migration) is allowed',
  runHook(
    MIG_SCRIPT,
    migrationPayload(
      `${MIGRATION_DIR}20261213_AddActive.cs`,
      `migrationBuilder.AddColumn<bool>(name: "IsActive", table: "Users", defaultValue: true);`
    ),
    {},
    PILOT_SQL
  )
);

// 2e. Non-migration file must be allowed (guard only fires on Migrations/*.cs)
expectAllow(
  'Non-migration .cs file is allowed',
  runHook(
    MIG_SCRIPT,
    migrationPayload(
      'SampleApp.Api/Models/User.cs',
      `public class User { public string Email { get; set; } }`
    ),
    {},
    PILOT_SQL
  )
);

// ── Suite 3: dangerous-patterns — supply-chain security gate ─────────────────

console.log('\n── dangerous-patterns: supply-chain gate ─────────────────');

// 3a. Floating Azure image tag must be blocked (AZURE_FLOATING_IMAGE_TAG is deny-level)
expectDeny(
  'Bicep with floating image tag blocks',
  runHook(
    DANGEROUS_SCRIPT,
    { tool_name: 'Write', tool_input: {
      file_path: 'infra/container-app.bicep',
      content: "containerImage: 'myacr.azurecr.io/myapp:latest'"
    }},
    {},
    PILOT_CORE
  )
);

// 3b. Safe pinned image tag must be allowed
expectAllow(
  'Bicep with pinned SHA digest is allowed',
  runHook(
    DANGEROUS_SCRIPT,
    { tool_name: 'Write', tool_input: {
      file_path: 'infra/container-app.bicep',
      content: "containerImage: 'myacr.azurecr.io/myapp@sha256:abc123def456'"
    }},
    {},
    PILOT_CORE
  )
);

// ── Summary ──────────────────────────────────────────────────────────────────

console.log('\n' + '─'.repeat(56));
console.log(`  ${passed} passed  |  ${failed} failed`);
console.log('─'.repeat(56));

if (failed > 0) {
  console.error(`\nGATE FAILED: ${failed} security gate(s) did not hold.\n`);
  process.exit(1);
}
console.log('\n✓ All gates held.\n');
