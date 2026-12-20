import { runCrossModuleConsistencySuite } from '../src/tests/consistencySuite.ts';

const report = runCrossModuleConsistencySuite();

console.log(`\nCONTEXT IQ — Cross-Module Consistency Audit`);
console.log(`Passed: ${report.passedChecks} / ${report.totalChecks} (Failed: ${report.failedChecks})\n`);

for (const r of report.results) {
  const badge = r.passed ? 'PASS' : 'FAIL';
  console.log(`[${badge}] ${r.id} — ${r.title}`);
  console.log(`       ${r.details}`);
}

if (report.failedChecks > 0) {
  process.exit(1);
}
