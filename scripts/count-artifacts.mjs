#!/usr/bin/env node
// scripts/count-artifacts.mjs — counts skills, agents, and hooks per plugin from the file tree.
// Writes docs/COUNTS.json and prints a summary table.
// CI use: runs after count-artifacts.mjs and fails if README counts differ from COUNTS.json.
// Usage: node scripts/count-artifacts.mjs [--check] [--json]
//   --check: compare COUNTS.json totals against README.md; exits 1 if they diverge
//   --json:  print JSON to stdout (still writes docs/COUNTS.json)

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dir, '..');
const COUNTS_PATH = join(ROOT, 'docs', 'COUNTS.json');
const README_PATH = join(ROOT, 'README.md');

const args = process.argv.slice(2);
const checkMode = args.includes('--check');
const jsonMode = args.includes('--json');

// ── File tree walker ──────────────────────────────────────────────────────────

const SKIP_DIRS = new Set(['node_modules', '.git', 'obj', 'bin', 'dist', 'build']);

function* walk(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory() && !SKIP_DIRS.has(e.name)) yield* walk(full);
    else if (e.isFile()) yield full;
  }
}

// ── Per-plugin counting ───────────────────────────────────────────────────────

function countPlugin(pluginDir) {
  let skills = 0, agents = 0, hooksTotal = 0;
  for (const filePath of walk(pluginDir)) {
    const rel = filePath.slice(pluginDir.length).replace(/\\/g, '/');
    if (rel.includes('/skills/') && filePath.endsWith('SKILL.md')) skills++;
    else if (rel.includes('/agents/') && filePath.endsWith('.md')) agents++;
    else if (filePath.endsWith('hooks.json') &&
             (rel.includes('/hooks/') || rel.includes('\\hooks\\'))) {
      try {
        const hj = JSON.parse(readFileSync(filePath, 'utf8'));
        // hooks is an object keyed by event name, each value is an array of groups
        // each group has a "hooks" array of individual hook entries
        const hooksObj = hj.hooks || {};
        for (const groups of Object.values(hooksObj)) {
          if (Array.isArray(groups)) {
            for (const group of groups) hooksTotal += (group.hooks || []).length;
          }
        }
      } catch (_) {}
    }
  }
  return { skills, agents, hooks: hooksTotal };
}

// ── Collect counts ────────────────────────────────────────────────────────────

const pluginsDir = join(ROOT, 'plugins');
const pluginCounts = {};
let totalSkills = 0, totalAgents = 0, totalHooks = 0;

let pluginNames;
try { pluginNames = readdirSync(pluginsDir); } catch (_) { pluginNames = []; }

for (const name of pluginNames) {
  const pluginDir = join(pluginsDir, name);
  if (!readdirSync(pluginsDir, { withFileTypes: true }).find(e => e.name === name && e.isDirectory())) continue;
  const c = countPlugin(pluginDir);
  pluginCounts[name] = c;
  totalSkills += c.skills;
  totalAgents += c.agents;
  totalHooks += c.hooks;
}

const counts = {
  generated_at: new Date().toISOString(),
  totals: { skills: totalSkills, agents: totalAgents, hooks: totalHooks },
  plugins: pluginCounts,
};

// ── Write COUNTS.json ─────────────────────────────────────────────────────────

if (!checkMode) {
  try { mkdirSync(join(ROOT, 'docs'), { recursive: true }); } catch (_) {}
  writeFileSync(COUNTS_PATH, JSON.stringify(counts, null, 2) + '\n', 'utf8');
}

// ── Print summary ─────────────────────────────────────────────────────────────

if (jsonMode) {
  process.stdout.write(JSON.stringify(counts, null, 2) + '\n');
} else {
  console.log('\n  FullStack Pilot — artifact counts');
  console.log('  ' + '─'.repeat(56));
  console.log('  ' + 'plugin'.padEnd(28) + 'skills'.padStart(8) + 'agents'.padStart(8) + 'hooks'.padStart(8));
  console.log('  ' + '─'.repeat(56));
  for (const [name, c] of Object.entries(pluginCounts)) {
    console.log('  ' + name.padEnd(28) + String(c.skills).padStart(8) + String(c.agents).padStart(8) + String(c.hooks).padStart(8));
  }
  console.log('  ' + '─'.repeat(56));
  console.log('  ' + 'TOTAL'.padEnd(28) + String(totalSkills).padStart(8) + String(totalAgents).padStart(8) + String(totalHooks).padStart(8));
  console.log();
}

// ── Check mode: compare against README.md ─────────────────────────────────────

if (checkMode) {
  let readme;
  try { readme = readFileSync(README_PATH, 'utf8'); } catch (_) { readme = ''; }

  // Extract numbers from README.md. Patterns:
  //   "175 governance skills"  or  "governance skills: 175"
  //   "28 agents"
  //   "18 hooks"
  function extractCount(pattern) {
    const m = readme.match(pattern);
    return m ? parseInt(m[1] || m[2], 10) : null;
  }

  const readmeSkills = extractCount(/(\d+)\s+governance\s+skills?/i) ||
                       extractCount(/governance\s+skills?[:\s]+(\d+)/i);
  const readmeAgents = extractCount(/(\d+)\s+agents?/i);
  const readmeHooks  = extractCount(/(\d+)\s+hooks?/i);

  let mismatches = 0;

  if (readmeSkills !== null && readmeSkills !== totalSkills) {
    console.error(`  ✗ README says ${readmeSkills} skills but file tree has ${totalSkills}`);
    mismatches++;
  } else if (readmeSkills !== null) {
    console.log(`  ✓ README skill count matches: ${totalSkills}`);
  }

  if (readmeAgents !== null && readmeAgents !== totalAgents) {
    console.error(`  ✗ README says ${readmeAgents} agents but file tree has ${totalAgents}`);
    mismatches++;
  } else if (readmeAgents !== null) {
    console.log(`  ✓ README agent count matches: ${totalAgents}`);
  }

  if (readmeHooks !== null && readmeHooks !== totalHooks) {
    console.error(`  ✗ README says ${readmeHooks} hooks but file tree has ${totalHooks}`);
    mismatches++;
  } else if (readmeHooks !== null) {
    console.log(`  ✓ README hook count matches: ${totalHooks}`);
  }

  if (mismatches > 0) {
    console.error(`\n  ${mismatches} count mismatch(es). Update README.md to match COUNTS.json (${totalSkills} skills, ${totalAgents} agents, ${totalHooks} hooks).\n`);
    process.exit(1);
  }
  console.log(`\n  Counts: ${totalSkills} skills, ${totalAgents} agents, ${totalHooks} hooks\n`);
  process.exit(0);
}
