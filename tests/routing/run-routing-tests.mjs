#!/usr/bin/env node
// tests/routing/run-routing-tests.mjs
// Skill-routing assertion tests: given a natural-language prompt, assert that
// the expected skill name appears in the top-3 when_to_use matches.
//
// Matching algorithm: score = count of when_to_use keywords found in prompt (case-insensitive).
// A skill "wins" if its score is highest or tied-first. This mirrors the Skill-tool's routing.
//
// Usage: node tests/routing/run-routing-tests.mjs
// Exit code: 0 = all pass; 1 = at least one assertion failed.

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dir, '../..');

let passed = 0;
let failed = 0;

// ── Load all SKILL.md routing metadata ───────────────────────────────────────

function extractFrontmatter(content) {
  if (!content.startsWith('---')) return {};
  const end = content.indexOf('\n---', 4);
  if (end === -1) return {};
  const block = content.slice(4, end);
  const result = {};
  for (const line of block.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    result[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  const wtMatch = block.match(/when_to_use:\s*([\s\S]*?)(?:\n\w+:|$)/);
  if (wtMatch) result['when_to_use'] = wtMatch[1].replace(/\n\s+/g, ' ').trim();
  return result;
}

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

const skills = [];
for (const filePath of walkSkillFiles(join(ROOT, 'plugins'))) {
  let content;
  try { content = readFileSync(filePath, 'utf8'); } catch (_) { continue; }
  const fm = extractFrontmatter(content);
  if (!fm['name']) continue;
  skills.push({
    name: fm['name'],
    description: fm['description'] || '',
    when_to_use: fm['when_to_use'] || '',
    file: filePath,
  });
}

// ── Scoring ───────────────────────────────────────────────────────────────────

function scoreSkill(skill, prompt) {
  const p = prompt.toLowerCase();
  const keywords = skill.when_to_use.toLowerCase().split(/[\s,]+/).filter(k => k.length > 3);
  let score = 0;
  for (const kw of keywords) {
    if (p.includes(kw)) score++;
  }
  return score;
}

function topSkills(prompt, n = 3) {
  return skills
    .map(s => ({ ...s, score: scoreSkill(s, prompt) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, n);
}

// ── Assertion helpers ─────────────────────────────────────────────────────────

function assertTopN(label, prompt, expectedName, n = 3) {
  const top = topSkills(prompt, n);
  const found = top.some(s => s.name === expectedName);
  if (found) {
    console.log(`    ✓ "${label}" → routes to ${expectedName}`);
    passed++;
  } else {
    const actual = topSkills(prompt, n).map(s => `${s.name}(${s.score})`).join(', ');
    console.error(`    ✗ "${label}" → expected ${expectedName} in top-${n}, got: ${actual}`);
    failed++;
  }
}

function assertExact(label, prompt, expectedName) {
  const top = topSkills(prompt, 1);
  const found = top[0]?.name === expectedName;
  if (found) {
    console.log(`    ✓ "${label}" → routes exactly to ${expectedName}`);
    passed++;
  } else {
    console.error(`    ✗ "${label}" → expected exact ${expectedName}, got: ${top[0]?.name}(${top[0]?.score})`);
    failed++;
  }
}

// ── Routing tests ─────────────────────────────────────────────────────────────

console.log('\n  skill routing — command skills');

assertTopN('fsp-audit prompt', 'run fsp-audit findings severity audit results', 'fsp-audit');
assertTopN('fsp-build prompt', 'fsp-build feature pipeline orchestration', 'fsp-build');
assertTopN('fsp-fix prompt', 'apply fixes findings remediate audit results batch', 'fsp-fix');
assertTopN('fsp-init prompt', 'fsp-init stack detection profile bootstrap', 'fsp-init');
assertTopN('fsp-learn prompt', 'fsp-learn conventions learning codebase', 'fsp-learn');
assertTopN('fsp-checkpoint prompt', 'fsp-checkpoint commit handoff session', 'fsp-checkpoint');
assertTopN('fsp-verify prompt', 'fsp-verify quality gate pre-commit', 'fsp-verify');
assertTopN('fsp-health prompt', 'fsp-health health report score', 'fsp-health');

console.log('\n  skill routing — dotnet governance');

assertTopN('SQL injection review', 'FromSqlRaw EXEC sp_executesql stored procedure injection', 'sql-injection-defense', 3);
assertTopN('dotnet coding standards', 'nullable reference types NRT sync over async GetAwaiter dotnet', 'dotnet-coding-standards', 3);
assertTopN('dotnet testing', 'WebApplicationFactory Testcontainers integration test EF Core', 'dotnet-testing', 3);
assertTopN('dotnet auth', 'review authorization permissions claims policy dotnet', 'dotnet-authorization', 3);
assertTopN('EF Core multitenancy', 'tenant resolution ITenantContext tenant middleware DI multi-tenancy', 'dotnet-multitenancy', 3);

console.log('\n  skill routing — angular governance');

assertTopN('angular signals state', 'angular signals state management component store', 'angular-signals-and-state', 3);
assertTopN('angular security', 'DomSanitizer innerHTML CSP Content Security Policy CSRF', 'angular-security', 3);
assertTopN('angular performance', 'angular performance change detection lazy loading bundle', 'angular-performance', 3);
assertTopN('angular memory leaks', 'subscription leak takeUntilDestroyed unsubscribe destroy', 'angular-memory-leaks', 3);
assertTopN('angular testing', 'TestBed HttpTestingController Component Test Harness TestBed', 'angular-testing', 3);

console.log('\n  skill routing — sql governance');

assertTopN('sql migration safety', 'DropColumn destructive migration expand contract deploy', 'sql-migration-safety', 3);
assertTopN('sql multitenancy', 'sql multitenancy tenant row-level security isolation filter', 'sql-multitenancy', 3);
assertTopN('sql injection', 'FromSqlRaw EXEC sp_executesql stored procedure injection parameterized', 'sql-injection-defense', 3);
assertTopN('sql schema', 'surrogate key naming convention natural key schema table', 'sql-schema-design', 3);

console.log('\n  skill routing — azure governance');

assertTopN('azure security baseline', 'managed identity RBAC private endpoint least privilege public storage', 'azure-security-baseline', 3);
assertTopN('azure keyvault', 'azure key vault appconfig managed identity secret rotation', 'azure-keyvault-appconfig', 3);
assertTopN('azure container apps', 'deploy azure container apps aca bicep scaling', 'azure-container-apps', 3);
assertTopN('azure cicd security', 'github actions cicd azure/login OIDC federated credential service principal secret security', 'azure-cicd-security', 3);

console.log('\n  skill routing — advanced (opt-in) skills');

assertTopN('dotnet grpc', 'review gRPC protobuf dotnet service contract', 'dotnet-grpc', 3);
assertTopN('dotnet chaos', 'chaos engineering resilience fault injection simmy', 'dotnet-chaos-engineering', 3);
assertTopN('angular ngrx', 'ngrx state management store actions effects', 'angular-ngrx-state', 3);
assertTopN('sql hadr', 'SQL Server HADR failover availability group replication', 'sql-hadr-failover', 3);

// ── Summary ───────────────────────────────────────────────────────────────────

console.log(`\n  ${'─'.repeat(50)}`);
const total = passed + failed;
console.log(`  ${passed}/${total} routing tests passed${failed ? ` — ${failed} FAILED` : ''}`);
if (failed > 0) process.exit(1);
