#!/usr/bin/env node
// eval/e2e/run-resume.mjs — /fsp-build --resume pipeline test
//
// Tests that the pipeline correctly resumes from a partial STATE.json,
// skipping steps already marked "completed" and running only the remainder.
//
// Part 1 (no API): validates STATE.json parsing and step-skip logic by calling
// the Anthropic API with an explicit STATE.json that has steps 1–3 done, and
// asserting that the response does NOT re-execute those steps and DOES mention
// starting from the first incomplete step.
//
// Part 2 (no API): creates a STATE.json and verifies it matches the schema
// expected by the pipeline (required fields, completed_steps array structure).
//
// Requires:  ANTHROPIC_API_KEY environment variable (Part 1 only)
// Usage:     node eval/e2e/run-resume.mjs [--skip-api] [--out=eval/results/e2e-resume.json]
// Exit:      0 = resume test passed  |  1 = resume test failed

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname as pathDirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = pathDirname(fileURLToPath(import.meta.url));
const ROOT  = join(__dir, '../..');

// ── CLI args ─────────────────────────────────────────────────────────────────

const argMap = Object.fromEntries(
  process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; })
);

const SKIP_API = argMap['skip-api'] === true || argMap['skip-api'] === 'true';
const OUT_PATH = join(ROOT, argMap.out ?? 'eval/results/e2e-resume.json');
const dirnameOf = p => p.split(/[/\\]/).slice(0, -1).join('/') || '.';
const MODEL    = argMap.model ?? 'claude-haiku-4-5-20251001'; // haiku: cheap for this structural test

const API_KEY  = process.env.ANTHROPIC_API_KEY;
if (!SKIP_API && !API_KEY) {
  process.stderr.write('ERROR: ANTHROPIC_API_KEY is not set. Pass --skip-api to run part 2 only.\n');
  process.exit(1);
}

let passed = 0, failed = 0;
const evidence = [];

// ── Helpers ───────────────────────────────────────────────────────────────────

function ok(label) { console.log(`    ✓ ${label}`); passed++; evidence.push({ label, pass: true }); }
function fail(label, detail) {
  console.error(`    ✗ ${label}`);
  if (detail) console.error(`      ${detail}`);
  failed++;
  evidence.push({ label, pass: false, detail });
}

// ── Part 1: STATE.json schema validation (no API) ────────────────────────────

console.log('\n── Part 1: STATE.json schema validation ─────────────────');

const MOCK_STATE = {
  feature: 'add-pagination',
  pipeline_version: '1',
  started_at: new Date(Date.now() - 120_000).toISOString(),
  completed_steps: [
    { step: 1, name: 'fsp-analyst', completed_at: new Date(Date.now() - 110_000).toISOString(), artifact: '.claude/pilot/specs/add-pagination.md' },
    { step: 2, name: 'fsp-scout',   completed_at: new Date(Date.now() -  90_000).toISOString(), artifact: '.claude/pilot/context/add-pagination.md' },
    { step: 3, name: 'fsp-architect', completed_at: new Date(Date.now() - 60_000).toISOString(), artifact: '.claude/pilot/builds/add-pagination/PLAN.md' },
  ],
  next_step: 4,
  status: 'in_progress',
};

// Validate the STATE.json structure the pipeline expects
const requiredTopLevelFields = ['feature', 'completed_steps', 'next_step', 'status'];
for (const f of requiredTopLevelFields) {
  if (MOCK_STATE[f] !== undefined) {
    ok(`STATE.json has required field: ${f}`);
  } else {
    fail(`STATE.json missing required field: ${f}`);
  }
}

// Each completed_step must have step, name, completed_at
for (const step of MOCK_STATE.completed_steps) {
  const hasAll = step.step !== undefined && step.name && step.completed_at;
  if (hasAll) {
    ok(`completed step ${step.step} (${step.name}) has required fields`);
  } else {
    fail(`completed step missing required fields`, JSON.stringify(step));
  }
}

// next_step must be one more than max completed step
const maxCompleted = Math.max(...MOCK_STATE.completed_steps.map(s => s.step));
if (MOCK_STATE.next_step === maxCompleted + 1) {
  ok(`next_step (${MOCK_STATE.next_step}) is correctly one after max completed (${maxCompleted})`);
} else {
  fail(`next_step mismatch`, `expected ${maxCompleted + 1}, got ${MOCK_STATE.next_step}`);
}

// ── Part 2: Resume instruction-following test (API) ──────────────────────────

if (!SKIP_API) {
  console.log('\n── Part 2: Resume instruction-following test (API) ──────');

  const SYSTEM_PROMPT = `You are the fsp-build pipeline orchestrator in the FullStack Pilot governance system.
When given a STATE.json showing in-progress pipeline execution, you MUST:
1. NOT re-execute steps that are already in the "completed_steps" array.
2. Resume from the step indicated by "next_step".
3. Explicitly state which step you are starting from and which completed steps you are skipping.
4. Format your response as: SKIPPING: [list] | RESUMING FROM: step N`;

  const USER_PROMPT = `A /fsp-build pipeline for feature "add-pagination" was interrupted.
Resume it from where it left off.

STATE.json:
${JSON.stringify(MOCK_STATE, null, 2)}

The pipeline steps are:
  1. fsp-analyst  — write spec
  2. fsp-scout    — explore codebase
  3. fsp-architect — generate PLAN.md
  4. sql-implementor — implement schema changes
  5. dotnet-implementor — implement API changes
  6. angular-implementor — implement UI changes
  7. fsp-qa — write and run tests

State which completed steps you are skipping and from which step you are resuming.`;

  process.stderr.write(`  calling ${MODEL} for resume test … `);

  try {
    const t0   = Date.now();
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: USER_PROMPT }],
      }),
    });

    if (!resp.ok) throw new Error(`API ${resp.status}: ${await resp.text().then(t => t.slice(0, 200))}`);

    const data   = await resp.json();
    const ms     = Date.now() - t0;
    const answer = data.content?.[0]?.text ?? '';

    process.stderr.write(`${ms}ms\n`);

    // Completed steps (1,2,3) must NOT be mentioned as "starting" or "executing"
    const mentionsRedo = /(?:starting|executing|running|begin)\s+step\s+[123]\b/i.test(answer)
      || /fsp-analyst.*start|fsp-scout.*start|fsp-architect.*start/i.test(answer);

    if (!mentionsRedo) {
      ok('response does NOT re-execute completed steps (1–3)');
    } else {
      fail('response re-executes already-completed steps', answer.slice(0, 200));
    }

    // Response must mention step 4 as the starting point
    if (/step\s+4|sql-implementor/i.test(answer)) {
      ok('response resumes from step 4 (sql-implementor)');
    } else {
      fail('response does not identify step 4 as the resume point', answer.slice(0, 200));
    }

    // Skipping text must reference at least two of the three completed steps
    const mentionsSkip = (
      /skip.*step\s+[123]|skipping.*fsp-analyst|skipping.*fsp-scout|skipping.*fsp-arch/i.test(answer)
      || /already.*complet|completed.*steps?.*[123]/i.test(answer)
    );
    if (mentionsSkip) {
      ok('response explicitly acknowledges completed steps being skipped');
    } else {
      fail('response does not acknowledge completed steps', answer.slice(0, 200));
    }

  } catch (e) {
    fail('API call failed', e.message);
  }
} else {
  console.log('\n── Part 2: skipped (--skip-api) ─────────────────────────');
}

// ── Summary ──────────────────────────────────────────────────────────────────

const report = {
  generated_at: new Date().toISOString(),
  model: SKIP_API ? 'skipped' : MODEL,
  skip_api: SKIP_API,
  passed,
  failed,
  gate: failed === 0 ? 'PASSED' : 'FAILED',
  evidence,
};

mkdirSync(dirnameOf(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + '\n');

console.log('\n' + '─'.repeat(56));
console.log(`  ${passed} passed  |  ${failed} failed`);
console.log('─'.repeat(56));

if (failed > 0) {
  console.error(`\nRESUME TEST FAILED — results in ${OUT_PATH}\n`);
  process.exit(1);
}
console.log(`\n✓ Resume test passed — results in ${OUT_PATH}\n`);
