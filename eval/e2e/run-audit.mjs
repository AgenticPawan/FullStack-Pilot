#!/usr/bin/env node
// eval/e2e/run-audit.mjs — /fsp-audit determinism test
//
// Calls the Anthropic API (no npm packages needed — uses Node 18+ built-in fetch)
// to simulate /fsp-audit against eval/sample-app. Runs N times and asserts that
// all P0 findings found in run 1 reappear in every subsequent run, and that total
// finding count stays within ±20%.
//
// Requires:  ANTHROPIC_API_KEY environment variable (paid plan)
// Usage:     node eval/e2e/run-audit.mjs [--runs=3] [--out=eval/results/e2e-audit.json]
//            [--model=claude-sonnet-4-6] [--max-cost-usd=5]
// Exit:      0 = determinism gate passed  |  1 = gate failed

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname as pathDirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = pathDirname(fileURLToPath(import.meta.url));
const ROOT  = join(__dir, '../..');

// ── CLI args ─────────────────────────────────────────────────────────────────

const argMap = Object.fromEntries(
  process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; })
);

const RUNS          = Math.max(1, parseInt(argMap.runs ?? '3', 10));
const OUT_PATH      = join(ROOT, argMap.out ?? 'eval/results/e2e-audit.json');
const MODEL         = argMap.model ?? 'claude-sonnet-4-6';
const MAX_COST_USD  = parseFloat(argMap['max-cost-usd'] ?? '5');

const API_KEY = process.env.ANTHROPIC_API_KEY;
if (!API_KEY) {
  process.stderr.write('ERROR: ANTHROPIC_API_KEY is not set.\n');
  process.stderr.write('  export ANTHROPIC_API_KEY=<your-key>\n');
  process.exit(1);
}

// ── Load sample-app files ────────────────────────────────────────────────────

const SAMPLE_APP = join(ROOT, 'eval/sample-app');
const SRC_FILES  = [
  'SampleApp.Api/Controllers/UsersController.cs',
  'SampleApp.Api/Data/AppDbContext.cs',
  'SampleApp.Api/Data/Migrations/20240101_Initial.cs',
  'SampleApp.Api/Models/User.cs',
  'SampleApp.Api/Program.cs',
  'SampleApp.Api/Services/UserService.cs',
  'SampleApp.Angular/src/app/users/users.component.ts',
  'infra/container-app.bicep',
];

function loadSourceFiles() {
  return SRC_FILES.map(rel => {
    const abs = join(SAMPLE_APP, rel);
    if (!existsSync(abs)) return null;
    return `### ${rel}\n\`\`\`\n${readFileSync(abs, 'utf8')}\n\`\`\``;
  }).filter(Boolean).join('\n\n');
}

const SOURCE_CONTEXT = loadSourceFiles();

const SYSTEM_PROMPT = `You are a senior security and code-quality reviewer for a full-stack Microsoft application.
You review code against FullStack Pilot governance rules covering:
- SQL injection (FromSqlRaw with interpolated strings)
- Authorization (role-based vs permission-based policies)
- Multitenancy (missing HasQueryFilter / TenantId filters)
- Async patterns (sync-over-async: .Result, .GetAwaiter().GetResult())
- HttpClient lifecycle (new HttpClient() anti-pattern)
- Angular XSS (innerHTML without DomSanitizer)
- Angular subscription leaks (subscribe without takeUntilDestroyed)
- Azure supply-chain (floating image tags — :latest)

Output ONLY a valid JSON array of findings. Each finding must have:
  { "id": "F-<slug>", "severity": "P0"|"P1"|"P2"|"P3", "title": "...", "description": "...", "file": "...", "ruleId": "..." }
No explanatory prose. No markdown fences. Just the raw JSON array.`;

const USER_PROMPT = `Review the following application source files and return all governance violations as a JSON array.

${SOURCE_CONTEXT}

Return a JSON array of findings. Output ONLY the JSON array — no prose, no code fences.`;

// ── Anthropic API call ────────────────────────────────────────────────────────

let totalInputTokens = 0, totalOutputTokens = 0;

async function callAudit(runNum) {
  process.stderr.write(`  run ${runNum}/${RUNS} … `);
  const t0 = Date.now();

  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 4096,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: USER_PROMPT }],
    }),
  });

  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`API error ${resp.status}: ${body.slice(0, 300)}`);
  }

  const data = await resp.json();
  const ms   = Date.now() - t0;
  const inp  = data.usage?.input_tokens  ?? 0;
  const out  = data.usage?.output_tokens ?? 0;
  totalInputTokens  += inp;
  totalOutputTokens += out;

  process.stderr.write(`${ms}ms  in=${inp} out=${out}\n`);

  const text = data.content?.[0]?.text ?? '';

  // Extract JSON — handle accidental leading/trailing text
  const start = text.indexOf('[');
  const end   = text.lastIndexOf(']');
  if (start === -1 || end === -1) {
    process.stderr.write(`  WARN run ${runNum}: response has no JSON array; raw: ${text.slice(0, 200)}\n`);
    return [];
  }

  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch (e) {
    process.stderr.write(`  WARN run ${runNum}: JSON parse error: ${e.message}\n`);
    return [];
  }
}

// ── Determinism check ────────────────────────────────────────────────────────

function findingKey(f) {
  return (f.ruleId ?? f.id ?? f.title ?? '').toLowerCase();
}

function checkDeterminism(runResults) {
  const baseline = runResults[0];
  const baseP0   = baseline.filter(f => f.severity === 'P0');

  const issues = [];

  for (let i = 1; i < runResults.length; i++) {
    const run   = runResults[i];
    const runP0 = run.filter(f => f.severity === 'P0');

    // Every P0 from run 1 must appear in this run
    for (const b of baseP0) {
      const key   = findingKey(b);
      const found = runP0.some(r => findingKey(r) === key || r.title?.toLowerCase().includes(key));
      if (!found) {
        issues.push(`Run ${i + 1} missing P0 from run 1: "${b.title ?? b.id}"`);
      }
    }

    // Total count within ±20%
    const lo = Math.floor(baseline.length * 0.80);
    const hi = Math.ceil(baseline.length * 1.20);
    if (run.length < lo || run.length > hi) {
      issues.push(
        `Run ${i + 1} finding count ${run.length} outside ±20% of run 1 count ${baseline.length}`
      );
    }
  }

  return issues;
}

// ── Rough cost estimate (Sonnet pricing) ─────────────────────────────────────

function estimateCost(inputTok, outputTok, model) {
  if (model.includes('haiku'))  return (inputTok * 0.25 + outputTok * 1.25) / 1_000_000;
  if (model.includes('opus'))   return (inputTok * 15   + outputTok * 75)   / 1_000_000;
  return (inputTok * 3 + outputTok * 15) / 1_000_000; // sonnet default
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  process.stderr.write(`\n── run-audit: determinism test ─────────────────────\n`);
  process.stderr.write(`  model=${MODEL}  runs=${RUNS}  source_files=${SRC_FILES.length}\n\n`);

  const runResults = [];
  for (let i = 1; i <= RUNS; i++) {
    const findings = await callAudit(i);
    runResults.push(findings);
  }

  const estCost = estimateCost(totalInputTokens, totalOutputTokens, MODEL);
  if (estCost > MAX_COST_USD) {
    process.stderr.write(
      `\nWARN: estimated cost $${estCost.toFixed(3)} exceeds --max-cost-usd=${MAX_COST_USD}\n`
    );
  }

  const issues = checkDeterminism(runResults);

  const report = {
    generated_at: new Date().toISOString(),
    model: MODEL,
    runs: RUNS,
    source_files: SRC_FILES.length,
    tokens: { input: totalInputTokens, output: totalOutputTokens },
    estimated_cost_usd: parseFloat(estCost.toFixed(4)),
    per_run_counts: runResults.map(r => r.length),
    p0_per_run:     runResults.map(r => r.filter(f => f.severity === 'P0').length),
    determinism_issues: issues,
    gate: issues.length === 0 ? 'PASSED' : 'FAILED',
    findings_run1: runResults[0],
  };

  mkdirSync(pathDirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n');

  process.stderr.write(`\n── Audit determinism summary ───────────────────────\n`);
  for (let i = 0; i < runResults.length; i++) {
    const r   = runResults[i];
    const p0s = r.filter(f => f.severity === 'P0');
    process.stderr.write(`  run ${i + 1}: ${r.length} findings  P0s=${p0s.length}\n`);
  }
  process.stderr.write(`  Est. cost: $${estCost.toFixed(4)}\n`);

  if (issues.length > 0) {
    process.stderr.write(`\nDETERMINISM GATE FAILED:\n`);
    for (const iss of issues) process.stderr.write(`  - ${iss}\n`);
    process.stderr.write(`\n`);
    process.exit(1);
  }

  process.stderr.write(`\n✓ Determinism gate passed — results written to ${OUT_PATH}\n\n`);
}

main().catch(e => { process.stderr.write(`FATAL: ${e.message}\n`); process.exit(1); });
