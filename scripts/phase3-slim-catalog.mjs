#!/usr/bin/env node
// scripts/phase3-slim-catalog.mjs
// Phase 3 helper: moves specialised skills to pilot-advanced and trims all descriptions.
// Run once: node scripts/phase3-slim-catalog.mjs
// Add --dry-run to preview changes without writing.

import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dir, '..');
const DRY = process.argv.includes('--dry-run');

// ── Skills to move to pilot-advanced (specialised / rare-use) ─────────────────
const MOVE_TO_ADVANCED = new Set([
  // pilot-dotnet: specialised patterns not in every shop
  'dotnet-chaos-engineering',
  'dotnet-grpc',
  'dotnet-graphql',
  'dotnet-saga-orchestration',
  'dotnet-reporting-etl',
  'dotnet-webhooks',
  'dotnet-document-io',
  'dotnet-email-service',
  'dotnet-aspire-governance',
  'dotnet-yarp-gateway',
  'dotnet-financial-precision',
  'dotnet-audit-trail',
  // pilot-angular: specialised frontend patterns
  'angular-visual-regression-testing',
  'angular-motion-accessibility',
  'angular-ngrx-state',
  'angular-pwa-offline',
  'angular-ssr',
  'angular-realtime',
  // pilot-azure: specialised infrastructure patterns
  'azure-edge-waf',
  'azure-landing-zone',
  'azure-aks-governance',
  'azure-dr-multiregion',
  'azure-signalr-scaleout',
  // pilot-core: standalone reference topics not tied to any pipeline command
  'fsp-security-scanning-dast',
  'load-performance-testing',
  'data-residency-compliance',
  'distributed-tracing-correlation',
  'fullstack-e2e-testing',
  'local-dev-onboarding',
  'incident-response-runbook',
  // pilot-sql: specialised SQL patterns
  'sql-temporal-cdc',
  'sql-hadr-failover',
  'sql-tsql-testing',
]);

// ── SKILL.md frontmatter edit helpers ─────────────────────────────────────────

function parseFrontmatter(content) {
  if (!content.startsWith('---')) return { fm: {}, body: content, fmEnd: -1 };
  const end = content.indexOf('\n---', 4);
  if (end === -1) return { fm: {}, body: content, fmEnd: -1 };
  const fmBlock = content.slice(4, end);
  const after = content.slice(end + 4); // body after closing ---
  const fm = {};
  const lines = fmBlock.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const colon = line.indexOf(':');
    if (colon === -1) { i++; continue; }
    const key = line.slice(0, colon).trim();
    let val = line.slice(colon + 1).trim();
    // Multi-line value: gather indented continuation lines
    while (i + 1 < lines.length && /^\s+/.test(lines[i + 1]) && lines[i + 1].trim() !== '') {
      val += ' ' + lines[i + 1].trim();
      i++;
    }
    fm[key] = val;
    i++;
  }
  return { fm, fmBlock, after };
}

function trimToLastBoundary(str, maxLen) {
  if (str.length <= maxLen) return str;
  const truncated = str.slice(0, maxLen);
  // Try last sentence end (. or !)
  const lastDot = Math.max(truncated.lastIndexOf('.'), truncated.lastIndexOf('!'));
  if (lastDot > maxLen * 0.5) return truncated.slice(0, lastDot + 1);
  // Try last comma (keyword separator)
  const lastComma = truncated.lastIndexOf(',');
  if (lastComma > maxLen * 0.4) return truncated.slice(0, lastComma);
  // Fallback: last space
  const lastSpace = truncated.lastIndexOf(' ');
  if (lastSpace > 0) return truncated.slice(0, lastSpace);
  return truncated;
}

function rebuildContent(fm, after) {
  const keys = ['name', 'description', 'when_to_use', 'user-invocable', 'disable-model-invocation', 'model', 'effort'];
  const lines = ['---'];
  for (const key of keys) {
    if (fm[key] !== undefined) lines.push(`${key}: ${fm[key]}`);
  }
  // Remaining keys not in canonical list
  for (const [k, v] of Object.entries(fm)) {
    if (!keys.includes(k)) lines.push(`${k}: ${v}`);
  }
  lines.push('---');
  return lines.join('\n') + after;
}

// ── Walk skills ───────────────────────────────────────────────────────────────

import { readdirSync } from 'node:fs';

function* walkSkillFiles(dir, pluginDir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory() && !['node_modules', '.git', 'obj', 'bin', 'dist', 'eval', 'pilot-advanced'].includes(e.name)) {
      yield* walkSkillFiles(full, pluginDir);
    } else if (e.isFile() && e.name === 'SKILL.md') {
      yield full;
    }
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

let moved = 0, trimmed = 0, skipped = 0;
const advancedDir = join(ROOT, 'plugins', 'pilot-advanced', 'skills');

for (const filePath of walkSkillFiles(join(ROOT, 'plugins'), ROOT)) {
  let content;
  try { content = readFileSync(filePath, 'utf8'); } catch (_) { continue; }
  const { fm, after } = parseFrontmatter(content);
  const name = fm['name'] || '';
  if (!name) { skipped++; continue; }

  if (MOVE_TO_ADVANCED.has(name)) {
    // Move to pilot-advanced/skills/<name>/SKILL.md
    const destDir = join(advancedDir, name);
    const destFile = join(destDir, 'SKILL.md');
    if (DRY) {
      console.log(`MOVE  ${name}  →  plugins/pilot-advanced/skills/${name}/SKILL.md`);
    } else {
      mkdirSync(destDir, { recursive: true });
      renameSync(filePath, destFile);
    }
    moved++;
    continue;
  }

  // Trim description + when_to_use to ≤190 chars combined
  const descOrig = fm['description'] || '';
  const wtuOrig = fm['when_to_use'] || '';
  const combined = (descOrig + ' ' + wtuOrig).trim();
  if (combined.length <= 220) { skipped++; continue; }

  // Target: description ≤ 110 chars, when_to_use ≤ 110 chars
  const newDesc = trimToLastBoundary(descOrig, 110);
  const newWtu = trimToLastBoundary(wtuOrig, 110);
  const newFm = { ...fm, description: newDesc, when_to_use: newWtu };
  const newContent = rebuildContent(newFm, after);

  if (DRY) {
    const saving = combined.length - (newDesc + ' ' + newWtu).length;
    console.log(`TRIM  ${name}  combined ${combined.length}→${(newDesc+' '+newWtu).length}  saved ${saving}`);
  } else {
    writeFileSync(filePath, newContent, 'utf8');
  }
  trimmed++;
}

console.log(`\nPhase 3 slim-catalog ${DRY ? '(DRY RUN) ' : ''}complete:`);
console.log(`  Moved to pilot-advanced: ${moved}`);
console.log(`  Descriptions trimmed:    ${trimmed}`);
console.log(`  Already lean (skipped):  ${skipped}`);
