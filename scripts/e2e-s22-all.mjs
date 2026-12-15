// S22 final E2E chain (block N): runs every S22 stage suite in order and sums the exit codes.
// Usage: node scripts/e2e-s22-all.mjs   (or: pnpm run test:s22-all-e2e from ui/desktop)
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const SUITES = [
  { id: 'S22a (A-C: worktrees, AppShot, side tasks)', script: 'e2e-s22.mjs' },
  { id: 'S22b (D-F: canvas annotations, MCP Apps, office preview)', script: 'e2e-s22b.mjs' },
  { id: 'S22c (G-I: deep Computer Use, Record & Replay, MCP OAuth)', script: 'e2e-s22c.mjs' },
  { id: 'S22d (J-M2: Petdex, skill evolution, artifact +, Repo Wiki)', script: 'e2e-s22d.mjs' },
];

const results = [];
for (const suite of SUITES) {
  const started = Date.now();
  console.log(`\n[e2e-s22-all] >>> ${suite.id} (${suite.script})`);
  const res = spawnSync(process.execPath, [path.join(REPO, 'scripts', suite.script)], {
    cwd: REPO,
    stdio: 'inherit',
    env: process.env,
  });
  const seconds = Math.round((Date.now() - started) / 1000);
  results.push({ ...suite, status: res.status ?? 1, seconds });
}

console.log('\n[e2e-s22-all] ===== SUMMARY =====');
for (const r of results) {
  console.log(`[e2e-s22-all] ${r.status === 0 ? 'PASS' : 'FAIL'}  ${r.script}  (${r.seconds}s)  ${r.id}`);
}
const failed = results.filter((r) => r.status !== 0);
if (failed.length > 0) {
  console.error(`[e2e-s22-all] ${failed.length} suite(s) failed: ${failed.map((r) => r.script).join(', ')}`);
  process.exit(1);
}
console.log(`[e2e-s22-all] ALL ${results.length} S22 SUITES PASSED`);
