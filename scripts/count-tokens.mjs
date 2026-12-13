#!/usr/bin/env node
// scripts/count-tokens.mjs — per-skill description+when_to_use char count and token estimate.
// Usage: node scripts/count-tokens.mjs [--json] [--over N] [--default-only]
//
// --default-only: exclude skills from opt-in plugins (defaultEnabled: false in plugin.json)
// Token estimate: chars ÷ 4 (GPT-family rough average; accurate within ~20% for English prose).
// CI use: node scripts/count-tokens.mjs --budget-check --default-only → exits 1 if over BUDGET.

import { readFileSync, readdirSync } from 'node:fs';
import { join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dir, '..');
const BUDGET_CHARS = 56_000; // ≈ 14,000 tokens — updated for 200+ default-on skills

const args = process.argv.slice(2);
const jsonMode = args.includes('--json');
const totalOnly = args.includes('--total-only');
const budgetCheck = args.includes('--budget-check');
const defaultOnly = args.includes('--default-only');
const overArg = args.find(a => a.startsWith('--over='));
const minChars = overArg ? parseInt(overArg.split('=')[1], 10) : 0;

// ── Opt-in plugin detection ───────────────────────────────────────────────────

function isDefaultEnabled(pluginDir) {
  try {
    const pj = JSON.parse(readFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), 'utf8'));
    return pj.defaultEnabled !== false;
  } catch (_) {
    return true; // fail open — unknown plugins are counted
  }
}

// ── SKILL.md frontmatter extractor ────────────────────────────────────────────

function extractFrontmatter(content) {
  if (!content.startsWith('---')) return {};
  const end = content.indexOf('\n---', 4);
  if (end === -1) return {};
  const block = content.slice(4, end);
  const result = {};
  for (const line of block.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const val = line.slice(colon + 1).trim();
    if (val) result[key] = val;
  }
  // Multi-line when_to_use: grab everything after the key to the next key or end
  const wtMatch = block.match(/when_to_use:\s*([\s\S]*?)(?:\n\w+:|$)/);
  if (wtMatch) result['when_to_use'] = wtMatch[1].replace(/\n\s+/g, ' ').trim();
  return result;
}

// ── File tree walker ──────────────────────────────────────────────────────────

function* walkSkillFiles(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory() && !['node_modules', '.git', 'obj', 'bin', 'dist', 'eval'].includes(e.name)) {
      yield* walkSkillFiles(full);
    } else if (e.isFile() && e.name === 'SKILL.md') {
      yield full;
    }
  }
}

// ── Collect metrics ───────────────────────────────────────────────────────────

// When --default-only: build set of opt-in plugin dirs to skip
const optInPluginDirs = new Set();
if (defaultOnly) {
  try {
    const pluginsRoot = join(ROOT, 'plugins');
    for (const e of readdirSync(pluginsRoot, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const pd = join(pluginsRoot, e.name);
      if (!isDefaultEnabled(pd)) optInPluginDirs.add(pd);
    }
  } catch (_) {}
}

const rows = [];
for (const filePath of walkSkillFiles(join(ROOT, 'plugins'))) {
  if (defaultOnly) {
    const isOptIn = [...optInPluginDirs].some(pd => filePath.startsWith(pd));
    if (isOptIn) continue;
  }
  let content;
  try { content = readFileSync(filePath, 'utf8'); } catch (_) { continue; }
  const fm = extractFrontmatter(content);
  const desc = fm['description'] || '';
  const wtu = fm['when_to_use'] || '';
  const combined = (desc + ' ' + wtu).trim();
  const chars = combined.length;
  const tokensEst = Math.round(chars / 4);
  const relPath = filePath.replace(ROOT + '\\', '').replace(ROOT + '/', '').replace(/\\/g, '/');
  const plugin = relPath.split('/')[0] + '/' + relPath.split('/')[1];
  rows.push({ file: relPath, plugin, name: fm['name'] || basename(dirname(filePath)), chars, tokensEst });
}

rows.sort((a, b) => b.chars - a.chars);

const totalChars = rows.reduce((s, r) => s + r.chars, 0);
const totalTokens = Math.round(totalChars / 4);
const overBudget = totalChars > BUDGET_CHARS;

// ── Output ────────────────────────────────────────────────────────────────────

if (budgetCheck || totalOnly) {
  if (budgetCheck && overBudget) {
    process.stderr.write(
      `[count-tokens] FAIL — total listing text ${totalChars.toLocaleString()} chars ` +
      `exceeds budget of ${BUDGET_CHARS.toLocaleString()} chars ` +
      `(≈${totalTokens.toLocaleString()} tokens vs ≈${Math.round(BUDGET_CHARS/4).toLocaleString()} token target).\n` +
      `  Largest skills: ${rows.slice(0, 5).map(r => `${r.name}(${r.chars})`).join(', ')}\n`
    );
    process.exit(1);
  }
  process.stdout.write(
    `${totalChars} chars (≈${totalTokens} tokens) across ${rows.length} skills — ` +
    `${overBudget ? 'OVER' : 'under'} ${BUDGET_CHARS}-char budget\n`
  );
  process.exit(overBudget && budgetCheck ? 1 : 0);
}

if (jsonMode) {
  process.stdout.write(JSON.stringify({ budget: BUDGET_CHARS, totalChars, totalTokens,
    skillCount: rows.length, overBudget, rows }, null, 2) + '\n');
  process.exit(0);
}

// Human-readable table
const filtered = minChars > 0 ? rows.filter(r => r.chars >= minChars) : rows;

process.stdout.write(`\n  FullStack Pilot — skill listing token budget\n`);
process.stdout.write(`  ${'─'.repeat(72)}\n`);
process.stdout.write(`  ${'skill'.padEnd(42)} ${'chars'.padStart(6)} ${'~tokens'.padStart(8)}\n`);
process.stdout.write(`  ${'─'.repeat(72)}\n`);

for (const r of filtered) {
  const name = r.name.length > 40 ? r.name.slice(0, 37) + '...' : r.name;
  process.stdout.write(
    `  ${name.padEnd(42)} ${String(r.chars).padStart(6)} ${String(r.tokensEst).padStart(8)}\n`);
}

process.stdout.write(`  ${'─'.repeat(72)}\n`);
process.stdout.write(`  ${String(rows.length).padStart(3)} skills shown`);
if (minChars > 0) process.stdout.write(` (--over=${minChars} filter applied; total: ${rows.length} skills)`);
process.stdout.write(`\n`);
process.stdout.write(`  Total: ${totalChars.toLocaleString()} chars  ≈${totalTokens.toLocaleString()} tokens\n`);
process.stdout.write(`  Budget: ${BUDGET_CHARS.toLocaleString()} chars  ≈${Math.round(BUDGET_CHARS/4).toLocaleString()} tokens\n`);
process.stdout.write(`  Status: ${overBudget ? '⚠ OVER BUDGET' : '✓ within budget'}\n\n`);
process.exit(0);
