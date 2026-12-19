import { runIndependentEvaluationSuite } from '../src/tests/independentEvalSuite.ts';

const seedArg = Number(process.argv[2]);
const seed = Number.isFinite(seedArg) && seedArg > 0 ? Math.floor(seedArg) : 20261218;
const report = runIndependentEvaluationSuite(seed);

console.log(`=== INDEPENDENT EVALUATION SUITE (${report.suiteName}, seed=${report.seed}) ===`);
console.log(`Cases: ${report.passedCases}/${report.totalCases} across ${report.categoryCount} categories`);
console.log(`Decision Accuracy:        ${report.decisionAccuracy}%`);
console.log(`Exact Evidence Accuracy:  ${report.exactEvidenceAccuracy}%`);
console.log(`Permutation Invariance:   ${report.permutationInvarianceRate}%`);
console.log(`Citation Offset Accuracy: ${report.citationOffsetAccuracy}%`);
console.log(`False Eligible:           ${report.falseEligibleCount}`);
console.log(`False Ineligible:         ${report.falseIneligibleCount}`);
console.log(`Invalid Responses:        ${report.invalidResponseCount}`);
console.log(`Avg Latency:              ${report.avgLatencyMs}ms`);
console.log('--- CATEGORIES ---');
for (const c of report.categories) {
  console.log(`${c.category.padEnd(40)} | ${String(c.passed).padStart(2)}/${c.total} | Dec ${c.decisionAccuracy}% | Ev ${c.exactEvidenceAccuracy}% | Perm ${c.permutationInvariance}%`);
}
console.log(`--- FAILURES (${report.failures.length}) ---`);
for (const f of report.failures.slice(0, 20)) {
  console.log(`FAIL ${f.id} (${f.category}): ${f.failureReason}`);
}
process.exit(report.failedCases > 0 ? 1 : 0);
