#!/usr/bin/env node
// eval/e2e/run-build.mjs — /fsp-build pipeline smoke test
//
// Calls the Anthropic API to simulate one /fsp-build run for a simple
// "add-pagination" feature against eval/sample-app. Verifies that the
// generated PLAN.md contains the required sections for a full-stack change:
// Angular layer, .NET layer, SQL/EF layer, QA section, and ordered steps.
//
// This is a smoke test — it checks structure and cross-stack completeness,
// not code correctness. For coding quality, use /fsp-audit + run-audit.mjs.
//
// Requires:  ANTHROPIC_API_KEY environment variable (paid plan)
// Usage:     node eval/e2e/run-build.mjs [--feature="add-pagination"]
//            [--out=eval/results/e2e-build.json] [--model=claude-sonnet-4-6]
// Exit:      0 = smoke passed  |  1 = smoke failed

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname as pathDirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = pathDirname(fileURLToPath(import.meta.url));
const ROOT  = join(__dir, '../..');

// ── CLI args ─────────────────────────────────────────────────────────────────

const argMap = Object.fromEntries(
  process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; })
);

const FEATURE  = argMap.feature ?? 'add-pagination';
const OUT_PATH = join(ROOT, argMap.out ?? 'eval/results/e2e-build.json');
const MODEL    = argMap.model ?? 'claude-sonnet-4-6';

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
  'SampleApp.Api/Models/User.cs',
  'SampleApp.Angular/src/app/users/users.component.ts',
];

function loadSourceFiles() {
  return SRC_FILES.map(rel => {
    const abs = join(SAMPLE_APP, rel);
    if (!existsSync(abs)) return null;
    return `### ${rel}\n\`\`\`\n${readFileSync(abs, 'utf8')}\n\`\`\``;
  }).filter(Boolean).join('\n\n');
}

// ── Build plan prompt ────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are the fsp-architect agent in the FullStack Pilot governance system.
Your job is to decompose a feature request into an ordered, complexity-tagged build plan
that delegates to the right stack implementors in dependency order: SQL → .NET → Angular → Infra.

Output a build plan in markdown. The plan MUST contain:
1. A "## Feature" section stating the feature title and one-sentence description.
2. A "## Affected Layers" section listing which layers (SQL/EF, .NET API, Angular, Azure).
3. A "## Ordered Work Items" section with numbered steps, each tagged with the owning agent:
   @sql-implementor, @dotnet-implementor, @angular-implementor, or @infra-implementor.
   Each step must have an estimated complexity: simple | moderate | complex.
4. A "## QA Acceptance Criteria" section with at least 2 testable conditions.
5. A "## Cross-Stack Seam" section noting any API contract or DTO alignment concerns.

Be specific about the sample app — reference actual file names and class names from context.`;

const USER_PROMPT = `Feature request: **${FEATURE}**

Add cursor-based pagination to the Users API endpoint and update the Angular users component
to support paginated loading with a "Load more" button.

Here is the existing application code:

${loadSourceFiles()}

Generate the full PLAN.md for this feature following the FullStack Pilot /fsp-build pipeline.`;

// ── PLAN.md validation ───────────────────────────────────────────────────────

const REQUIRED_SECTIONS = [
  { key: 'feature',          pattern: /##\s+feature/i,              label: '## Feature section' },
  { key: 'layers',           pattern: /##\s+affected.?layers/i,     label: '## Affected Layers' },
  { key: 'work_items',       pattern: /##\s+ordered.?work/i,        label: '## Ordered Work Items' },
  { key: 'qa',               pattern: /##\s+qa/i,                   label: '## QA section' },
  { key: 'seam',             pattern: /##\s+cross.?stack/i,         label: '## Cross-Stack Seam' },
];

const REQUIRED_AGENTS = [
  { key: 'dotnet',   pattern: /@dotnet-implementor/i,   label: '@dotnet-implementor delegation' },
  { key: 'angular',  pattern: /@angular-implementor/i,  label: '@angular-implementor delegation' },
];

const REQUIRED_CONTENT = [
  { key: 'steps',       pattern: /\d+\./,                        label: 'numbered steps' },
  { key: 'complexity',  pattern: /simple|moderate|complex/i,     label: 'complexity tags' },
  { key: 'ac',          pattern: /accept|criteria|given|when/i,  label: 'acceptance criteria' },
];

function validatePlan(plan) {
  const failures = [];

  for (const { key, pattern, label } of [...REQUIRED_SECTIONS, ...REQUIRED_AGENTS, ...REQUIRED_CONTENT]) {
    if (!pattern.test(plan)) failures.push(`Missing: ${label}`);
  }

  return failures;
}

// ── Anthropic API call ────────────────────────────────────────────────────────

async function callBuild() {
  process.stderr.write(`  calling ${MODEL} for feature "${FEATURE}" … `);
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
  process.stderr.write(`${ms}ms  in=${data.usage?.input_tokens} out=${data.usage?.output_tokens}\n`);
  return { text: data.content?.[0]?.text ?? '', usage: data.usage };
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  process.stderr.write(`\n── run-build: pipeline smoke test ──────────────────\n`);
  process.stderr.write(`  feature="${FEATURE}"  model=${MODEL}\n\n`);

  const { text: plan, usage } = await callBuild();

  const failures = validatePlan(plan);

  const sonnetCost = ((usage?.input_tokens ?? 0) * 3 + (usage?.output_tokens ?? 0) * 15) / 1_000_000;

  const report = {
    generated_at: new Date().toISOString(),
    model: MODEL,
    feature: FEATURE,
    tokens: { input: usage?.input_tokens ?? 0, output: usage?.output_tokens ?? 0 },
    estimated_cost_usd: parseFloat(sonnetCost.toFixed(4)),
    plan_length_chars: plan.length,
    validation_failures: failures,
    gate: failures.length === 0 ? 'PASSED' : 'FAILED',
    plan_md: plan,
  };

  mkdirSync(pathDirname(OUT_PATH), { recursive: true });
  writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n');

  process.stderr.write(`\n── Build plan smoke test ───────────────────────────\n`);
  process.stderr.write(`  plan length: ${plan.length} chars\n`);
  process.stderr.write(`  est. cost:   $${sonnetCost.toFixed(4)}\n`);

  if (failures.length > 0) {
    process.stderr.write(`\nSMOKE TEST FAILED:\n`);
    for (const f of failures) process.stderr.write(`  - ${f}\n`);
    process.stderr.write('\n');
    process.exit(1);
  }

  process.stderr.write(`\n✓ Smoke test passed — plan written to ${OUT_PATH}\n\n`);
}

main().catch(e => { process.stderr.write(`FATAL: ${e.message}\n`); process.exit(1); });
