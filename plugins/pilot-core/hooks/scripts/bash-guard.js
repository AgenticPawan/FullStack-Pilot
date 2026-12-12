#!/usr/bin/env node
'use strict';
// PreToolUse hook — bash destructive command guard
// Uses tokenized argument parsing so flag/remote reordering cannot bypass the guard.
// Splits compound commands (&&, ||, ;, |) and resolves sudo/env prefixes so each
// segment is checked independently.
// Always exits 0 (fail open) — a crash must never block the developer.

const fs = require('node:fs');

// Tokenize a shell command into an array of tokens (single- and double-quote aware).
function tokenize(cmd) {
  const tokens = [];
  let cur = '';
  let inSingle = false, inDouble = false;
  for (const c of cmd) {
    if (c === "'" && !inDouble) { inSingle = !inSingle; }
    else if (c === '"' && !inSingle) { inDouble = !inDouble; }
    else if ((c === ' ' || c === '\t') && !inSingle && !inDouble) {
      if (cur) { tokens.push(cur); cur = ''; }
    } else cur += c;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

// Split on unquoted &&, ||, ;, | separators.
function splitSegments(cmd) {
  const segs = [];
  let cur = '';
  let inS = false, inD = false;
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (c === "'" && !inD) { inS = !inS; cur += c; continue; }
    if (c === '"' && !inS) { inD = !inD; cur += c; continue; }
    if (!inS && !inD) {
      if ((c === '&' && cmd[i + 1] === '&') || (c === '|' && cmd[i + 1] === '|')) {
        if (cur.trim()) segs.push(cur.trim());
        cur = ''; i++; continue;
      }
      if (c === ';' || c === '|') {
        if (cur.trim()) segs.push(cur.trim());
        cur = ''; continue;
      }
    }
    cur += c;
  }
  if (cur.trim()) segs.push(cur.trim());
  return segs.length ? segs : [cmd];
}

// Prefix wrappers that precede the actual executable.
const CMD_PREFIXES = new Set(['sudo', 'env', 'time', 'nice', 'nohup', 'doas']);

// Given tokens for one segment, skip prefix wrappers (sudo, env VAR=val…)
// and return { prog, args }.
function resolveProgAndArgs(tokens) {
  let off = 0;
  while (off < tokens.length) {
    const t = tokens[off].toLowerCase().replace(/^.*[/\\]/, '');
    if (!CMD_PREFIXES.has(t)) break;
    off++;
    // Skip env VAR=value tokens after 'env'
    while (off < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[off])) off++;
  }
  const prog = (tokens[off] || '').toLowerCase().replace(/^.*[/\\]/, '');
  const args = tokens.slice(off + 1);
  return { prog, args };
}

// Return true if any token in the array matches one of the given flag names.
// Handles compound short flags (e.g. -rf contains both -r and -f)
// but only for typical short forms (1-5 chars after the dash).
function hasFlag(tokens, ...names) {
  for (const t of tokens) {
    if (!t.startsWith('-')) continue;
    for (const name of names) {
      if (t === name) return true;
      // Compound short flags: -rf has both -r and -f; only matches short single-char names.
      if (name.length === 2 && name.startsWith('-') && !t.startsWith('--') &&
          /^-[a-zA-Z]{2,5}$/.test(t) && t.includes(name[1])) {
        return true;
      }
    }
  }
  return false;
}

// SQL-executing programs — only scope SQL destructive-command checks to these.
const SQL_PROGRAMS = new Set([
  'sqlcmd', 'sqlplus', 'mysql', 'psql', 'sqlite3', 'isql', 'osql', 'bcp', 'sqlcmd.exe',
]);

// rm targets that should be hard-denied (root, home, common system dirs).
const RM_DENY_PATHS = new Set([
  '/', '~', '$HOME', '${HOME}', '/home', '/usr', '/etc',
  '/bin', '/lib', '/lib64', '/sbin', '/boot',
  'C:\\', 'C:/', 'D:\\', 'D:/',
]);

// Check one segment (already tokenized). Returns { denyReason, warnings }.
function checkSegment(tokens) {
  const { prog, args } = resolveProgAndArgs(tokens);
  let denyReason = null;
  const warnings = [];
  const segText = tokens.join(' ');

  // ── git ─────────────────────────────────────────────────────────────────────

  if (prog === 'git' || prog === 'git.exe') {
    const sub = (args[0] || '').toLowerCase();
    const afterSub = args.slice(1);

    if (sub === 'push') {
      // Block --force or -f flag in any position after 'push'
      if (hasFlag(afterSub, '--force', '-f')) {
        denyReason = 'git push --force is blocked. Create a PR or ask for explicit confirmation.';
      // Block +<refspec> force-push notation (single '+' prefix, not '++')
      } else if (afterSub.some(t => t.startsWith('+') && t.length > 1 && !t.startsWith('++'))) {
        denyReason = 'git push +<refspec> (force-push notation) is blocked. Use a PR instead.';
      } else if (afterSub.some(t => t === 'main' || t === 'master')) {
        warnings.push('Pushing directly to main/master. Consider a feature branch and PR.');
      }
    }

    if (sub === 'reset' && hasFlag(afterSub, '--hard')) {
      denyReason = 'git reset --hard discards uncommitted work. Stash changes first if they matter.';
    }

    if (sub === 'checkout') {
      const sepIdx = afterSub.indexOf('--');
      if (sepIdx >= 0 && afterSub.slice(sepIdx + 1).some(t => t === '.' || t === '*')) {
        denyReason = 'git checkout -- . discards all unstaged changes. Use git stash if work should be saved.';
      }
    }

    if (sub === 'clean' && hasFlag(afterSub, '-f', '-F')) {
      denyReason = 'git clean -f permanently removes untracked files. Run git status first.';
    }
  }

  // ── rm ───────────────────────────────────────────────────────────────────────

  if (!denyReason && prog === 'rm') {
    const isRecursive = hasFlag(args, '-r', '-R', '--recursive');
    const isForce = hasFlag(args, '-f', '-F', '--force');

    if (isRecursive && isForce) {
      const pathArgs = args.filter(t => !t.startsWith('-'));
      if (pathArgs.some(p => RM_DENY_PATHS.has(p) || /^[A-Za-z]:[/\\]$/.test(p))) {
        denyReason = `rm -rf on a system root path (${pathArgs.join(', ')}) is blocked.`;
      } else {
        warnings.push('rm -rf targeting a directory. Verify this is intentional.');
      }
    }
  }

  // ── Remove-Item (PowerShell equivalent) ──────────────────────────────────────

  if (!denyReason && prog === 'remove-item') {
    const isRecursive = args.some(t => /^-recurse$/i.test(t));
    const isForce = args.some(t => /^-force$/i.test(t));

    if (isRecursive && isForce) {
      const pathArgs = args.filter(t => !t.startsWith('-'));
      if (pathArgs.some(p => RM_DENY_PATHS.has(p) || /^[A-Za-z]:[/\\]$/.test(p))) {
        denyReason = `Remove-Item -Recurse -Force on a system root path is blocked.`;
      } else {
        warnings.push('Remove-Item -Recurse -Force targeting a directory. Verify this is intentional.');
      }
    }
  }

  // ── SQL destructive commands (scoped to SQL executors only) ───────────────────

  if (!denyReason && SQL_PROGRAMS.has(prog)) {
    if (/\bDROP\s+(?:TABLE|DATABASE|SCHEMA)\b/i.test(segText)) {
      denyReason = 'DROP TABLE/DATABASE detected in SQL execution command. Use EF Core migrations.';
    } else if (/\bTRUNCATE\s+TABLE\b/i.test(segText)) {
      denyReason = 'TRUNCATE TABLE in SQL execution command. Confirm this is intentional.';
    } else if (/\bDELETE\s+FROM\s+\w+\s*(?:;|$)/i.test(segText)) {
      denyReason = 'DELETE without WHERE in SQL execution command. Add a WHERE clause.';
    }
  }

  // dotnet ef database drop (regardless of SQL_PROGRAMS set)
  if (!denyReason && prog === 'dotnet') {
    if (/\bef\s+database\s+drop\b/i.test(args.join(' '))) {
      denyReason = 'dotnet ef database drop will destroy the database. Use migrations for controlled schema changes.';
    }
  }

  // ── Azure CLI ─────────────────────────────────────────────────────────────────

  if (!denyReason && (prog === 'az' || prog === 'az.cmd')) {
    // Block any az command that includes 'delete' as a positional subcommand verb.
    if (args.some(t => t.toLowerCase() === 'delete')) {
      denyReason = 'Azure CLI delete command detected. Verify you are targeting the correct environment and resource.';
    }
  }

  // ── kubectl ───────────────────────────────────────────────────────────────────

  if (!denyReason && (prog === 'kubectl' || prog === 'kubectl.exe')) {
    if ((args[0] || '') === 'delete' && hasFlag(args.slice(1), '--all', '-A')) {
      denyReason = 'kubectl delete --all is blocked. Scope the delete to specific resources.';
    }
  }

  // ── Advisory warnings ─────────────────────────────────────────────────────────

  if (!denyReason) {
    if (/ng\s+build\s+(?:--configuration\s+production|--prod)/.test(segText)) {
      warnings.push('Production Angular build detected. Confirm the correct environment configuration is active.');
    }
    if (/npm\s+(?:install|ci)\s+--legacy-peer-deps/.test(segText)) {
      warnings.push('--legacy-peer-deps bypasses peer dependency validation. Ensure this is intentional.');
    }
  }

  return { denyReason, warnings };
}

function main() {
  let raw;
  try { raw = fs.readFileSync(0, 'utf8'); } catch (_) { process.exit(0); }

  let payload;
  try { payload = JSON.parse(raw); } catch (_) { process.exit(0); }

  if ((payload.tool_name || '') !== 'Bash') process.exit(0);

  const command = String((payload.tool_input || {}).command || '');
  if (!command.trim()) process.exit(0);

  const segments = splitSegments(command);
  let denyReason = null;
  const warnings = [];

  for (const seg of segments) {
    const tokens = tokenize(seg);
    if (!tokens.length) continue;
    const result = checkSegment(tokens);
    if (result.denyReason) {
      denyReason = result.denyReason;
      break;
    }
    for (const w of result.warnings) {
      if (!warnings.includes(w)) warnings.push(w);
    }
  }

  // ── Emit result ────────────────────────────────────────────────────────────────

  if (denyReason) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: `[pilot-core/bash-guard] Blocked: ${denyReason}`,
      },
    }));
    process.exit(0);
  }

  if (warnings.length > 0) {
    process.stdout.write(JSON.stringify({
      systemMessage:
        `[pilot-core/bash-guard] ${warnings.length} advisory warning(s):\n  - ` +
        warnings.join('\n  - '),
    }));
    process.exit(0);
  }

  process.exit(0);
}

try {
  main();
} catch (e) {
  try {
    process.stderr.write(`[pilot-core/bash-guard] internal error, failing open: ${e && e.message}\n`);
  } catch (_) { /* ignore */ }
  process.exit(0);
}
