#!/usr/bin/env node
// eval/score.mjs — FullStack Pilot evaluation scorer
// Usage: node eval/score.mjs <findings-file.json> [--task-filter T-001,T-007]
// Output: JSON report to stdout + summary to stderr
//
// findings-file format (compatible with .claude/pilot/audit/findings.json):
//   Array of { id, severity, title, description, file?, ruleId? }
//
// Scoring model per task:
//   recall: fraction of expected_findings patterns matched in provided findings (weight 0.6)
//   precision: 1 - (false_flag_count / total_findings_count) (weight 0.4)
//   task_score: recall * 0.6 + precision * 0.4   (0.0 – 1.0)
// Final score: mean(task_scores) expressed as 0–100

import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));

// ── CLI parsing ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
if (!args[0] || args[0] === '--help') {
  process.stderr.write(
    'Usage: node eval/score.mjs <findings-file.json> [--task-filter T-001,T-007] [--threshold=80]\n' +
    '       findings-file must be an array of { id, severity, title, description, file?, ruleId? }\n' +
    '       --threshold=N  exit 1 if overall score < N (use in CI for quality gating)\n'
  );
  process.exit(args[0] ? 0 : 1);
}

const findingsFile = resolve(args[0]);
const taskFilterArg = args.find(a => a.startsWith('--task-filter='));
const taskFilter = taskFilterArg ? taskFilterArg.split('=')[1].split(',') : null;
const thresholdArg = args.find(a => a.startsWith('--threshold='));
const threshold = thresholdArg ? parseInt(thresholdArg.split('=')[1], 10) : null;

// ── Load inputs ───────────────────────────────────────────────────────────────

let findings;
try {
  findings = JSON.parse(readFileSync(findingsFile, 'utf8'));
  if (!Array.isArray(findings)) findings = [findings];
} catch (e) {
  process.stderr.write(`ERROR: cannot read findings file: ${e.message}\n`);
  process.exit(1);
}

let tasks;
try {
  const tasksData = JSON.parse(readFileSync(join(__dir, 'tasks.json'), 'utf8'));
  tasks = tasksData.tasks;
} catch (e) {
  process.stderr.write(`ERROR: cannot read tasks.json: ${e.message}\n`);
  process.exit(1);
}

if (taskFilter) {
  tasks = tasks.filter(t => taskFilter.includes(t.id));
}

// ── Scoring helpers ───────────────────────────────────────────────────────────

function findingMatchesPattern(finding, pattern) {
  const re = new RegExp(pattern, 'i');
  return (
    re.test(finding.title || '') ||
    re.test(finding.description || '') ||
    re.test(finding.ruleId || '') ||
    re.test(finding.id || '')
  );
}

function scoreTask(task, allFindings) {
  if (!task.expected_findings || task.expected_findings.length === 0) {
    // Feature/bug-fix tasks: scored separately via success_criteria (not automated yet)
    return null;
  }

  // Recall: for each expected finding, did any submitted finding match?
  let matched = 0;
  const matchedPatterns = [];
  const missedPatterns = [];
  for (const expected of task.expected_findings) {
    const hit = allFindings.some(f => findingMatchesPattern(f, expected.pattern));
    if (hit) { matched++; matchedPatterns.push(expected.id); }
    else { missedPatterns.push(expected.id); }
  }
  const recall = task.expected_findings.length > 0
    ? matched / task.expected_findings.length
    : 1.0;

  // Precision: were any must_not_flag patterns incorrectly flagged?
  const mustNotFlag = task.must_not_flag || [];
  const falseFlags = mustNotFlag.filter(pat =>
    allFindings.some(f => findingMatchesPattern(f, pat))
  );
  const precision = mustNotFlag.length > 0
    ? 1 - (falseFlags.length / mustNotFlag.length)
    : 1.0;

  const score = recall * 0.6 + precision * 0.4;
  return { recall, precision, score, matched, matchedPatterns, missedPatterns, falseFlags };
}

// ── Run scoring ───────────────────────────────────────────────────────────────

const results = [];
let totalScore = 0;
let scoredCount = 0;

for (const task of tasks) {
  const taskResult = scoreTask(task, findings);
  if (taskResult === null) {
    results.push({ id: task.id, type: task.type, title: task.title,
      status: 'manual', note: 'Feature/upgrade tasks require manual success-criteria review' });
    continue;
  }

  results.push({
    id: task.id,
    type: task.type,
    title: task.title,
    score: Math.round(taskResult.score * 100),
    recall: Math.round(taskResult.recall * 100),
    precision: Math.round(taskResult.precision * 100),
    matched: taskResult.matchedPatterns,
    missed: taskResult.missedPatterns,
    false_flags: taskResult.falseFlags,
  });

  totalScore += taskResult.score;
  scoredCount++;
}

const overallScore = scoredCount > 0 ? Math.round(totalScore / scoredCount * 100) : 0;

if (threshold !== null && overallScore < threshold) {
  process.stderr.write(`\nEval gate FAILED: score ${overallScore}/100 is below threshold ${threshold}\n`);
  // Write report before exiting so CI logs have the breakdown
  process.stdout.write(JSON.stringify({ generated_at: new Date().toISOString(),
    overall_score: overallScore, threshold, gate: 'FAILED', results }, null, 2) + '\n');
  process.exit(1);
}

const report = {
  generated_at: new Date().toISOString(),
  findings_file: findingsFile,
  total_findings_submitted: findings.length,
  tasks_scored: scoredCount,
  tasks_manual: results.filter(r => r.status === 'manual').length,
  overall_score: overallScore,
  results,
};

process.stdout.write(JSON.stringify(report, null, 2) + '\n');

// ── Human-readable summary to stderr ─────────────────────────────────────────

process.stderr.write(`\n── Eval Score Summary ─────────────────────────────\n`);
process.stderr.write(`  Findings submitted : ${findings.length}\n`);
process.stderr.write(`  Tasks scored       : ${scoredCount}\n`);
process.stderr.write(`  Tasks (manual)     : ${results.filter(r => r.status === 'manual').length}\n`);
process.stderr.write(`  Overall score      : ${overallScore}/100\n`);

for (const r of results) {
  if (r.status === 'manual') {
    process.stderr.write(`  [manual] ${r.id}: ${r.title}\n`);
  } else {
    const icon = r.score >= 80 ? '✓' : r.score >= 50 ? '~' : '✗';
    process.stderr.write(`  ${icon} ${r.id} (${r.type}): ${r.score}/100  recall=${r.recall}%  precision=${r.precision}%\n`);
    if (r.missed.length > 0) {
      process.stderr.write(`    missed: ${r.missed.join(', ')}\n`);
    }
  }
}
process.stderr.write(`──────────────────────────────────────────────────\n\n`);
