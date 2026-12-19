import { runContextWarDecisionOnly } from '../engine/decisionEngine.ts';
import type { ContextDocument, ContextWarRequest, DecisionType } from '../engine/types.ts';
import { validateContextWarRequest, validateDecisionOutput } from '../engine/validation.ts';
import { BENCHMARK_TEST_CASES, runFullTestSuite, scoreDecisionResponse } from './testSuite.ts';

// Deterministic Mulberry32 PRNG for reproducible reliability test generation
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export interface ReliabilityCategoryStats {
  category: string;
  total: number;
  passed: number;
  decisionAccuracy: number;
  exactEvidenceAccuracy: number;
  avgTimeMs: number;
}

export interface ReliabilityRunReport {
  seed: number;
  totalCasesExecuted: number;
  benchmarkCasesCount: number;
  reliabilityCasesCount: number;
  passedCases: number;
  failedCases: number;
  decisionAccuracy: number;
  exactEvidenceAccuracy: number;
  invalidResponseCount: number;
  regressionFailures: number;
  avgProcessingTimeMs: number;
  categoryBreakdown: ReliabilityCategoryStats[];
  sampleFailures: Array<{ id: string; category: string; expected: string; actual: string }>;
}

interface ReliabilityCase {
  id: string;
  category: string;
  kind: 'decision' | 'validation_reject' | 'determinism_repeat';
  request: ContextWarRequest | unknown;
  expectedDecision?: DecisionType;
  acceptedEvidenceSets?: string[][];
}

const NAMES = ['Aarav', 'Bhavna', 'Chirag', 'Diya', 'Eshan', 'Farah', 'Gaurav', 'Hina', 'Ishita', 'Jatin'];
const DRIVES = ['Nexa', 'Acme', 'Orion', 'Zenith', 'Helios', 'Polaris', 'Vertex', 'Quantum'];

export function generateSeededReliabilityCases(seed = 20260901): ReliabilityCase[] {
  const rng = createRng(seed);
  const cases: ReliabilityCase[] = [];

  // 1. Randomized Document Ordering (15 cases)
  for (let i = 0; i < 15; i++) {
    const name = NAMES[i % NAMES.length];
    const drive = DRIVES[i % DRIVES.length];
    const pass = i % 2 === 0;
    const cgpa = pass ? 7.6 : 6.4;
    const docs: ContextDocument[] = shuffleWithRng(
      [
        { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: `${drive} placement drive policy: Minimum CGPA 7.0 and zero active backlogs.` },
        { id: 'D2', type: 'policy', authority: 'official', status: 'draft', content: `${drive} draft policy: Minimum CGPA 8.5.` },
        { id: 'D3', type: 'student_record', authority: 'official', content: `${name} CGPA is ${cgpa}.` },
        { id: 'D4', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
      ],
      rng
    );
    cases.push({
      id: `REL-ORDER-${i + 1}`,
      category: 'randomized_ordering',
      kind: 'decision',
      request: { case_id: `REL-ORDER-${i + 1}`, question: `Does ${name} qualify for the ${drive} placement drive?`, documents: docs },
      expectedDecision: pass ? 'eligible' : 'ineligible',
      acceptedEvidenceSets: [pass ? ['D1', 'D3', 'D4'] : ['D1', 'D3']],
    });
  }

  // 2. Irrelevant Document Injection (15 cases with up to 18 noise docs)
  for (let i = 0; i < 15; i++) {
    const name = NAMES[(i + 2) % NAMES.length];
    const drive = DRIVES[(i + 3) % DRIVES.length];
    const otherDrive = DRIVES[(i + 4) % DRIVES.length];
    const otherName = NAMES[(i + 5) % NAMES.length];
    const noiseCount = 6 + (i % 13); // 6 to 18 noise docs
    const noise: ContextDocument[] = Array.from({ length: noiseCount }, (_, k) => ({
      id: `NOISE_${k + 1}`,
      type: k % 3 === 0 ? 'policy' : k % 3 === 1 ? 'student_record' : 'circular',
      authority: k % 4 === 0 ? 'unofficial' : 'official',
      status: 'final',
      content:
        k % 3 === 0
          ? `${otherDrive} drive policy: Minimum CGPA 9.2 and zero active backlogs.`
          : k % 3 === 1
          ? `${otherName} CGPA is 5.4 and has 3 active backlogs.`
          : `Campus circular #${k + 1}: Library and hostel maintenance schedule.`,
    }));
    const docs = shuffleWithRng(
      [
        { id: 'P1', type: 'policy', authority: 'official', status: 'final', content: `${drive} placement drive policy: Minimum CGPA 7.2 and zero active backlogs.` },
        { id: 'S1', type: 'student_record', authority: 'official', content: `${name} CGPA is 7.9.` },
        { id: 'S2', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
        ...noise,
      ],
      rng
    );
    cases.push({
      id: `REL-NOISE-${i + 1}`,
      category: 'irrelevant_injection',
      kind: 'decision',
      request: { case_id: `REL-NOISE-${i + 1}`, question: `Does ${name} qualify for the ${drive} placement drive?`, documents: docs },
      expectedDecision: 'eligible',
      acceptedEvidenceSets: [['P1', 'S1', 'S2']],
    });
  }

  // 3. Single-Fact Reversal Pairs (14 cases: 7 pairs)
  for (let i = 0; i < 7; i++) {
    const name = NAMES[i % NAMES.length];
    const drive = DRIVES[i % DRIVES.length];
    cases.push({
      id: `REL-REV-PASS-${i + 1}`,
      category: 'single_fact_reversal',
      kind: 'decision',
      request: {
        case_id: `REL-REV-PASS-${i + 1}`,
        question: `Does ${name} qualify for the ${drive} placement drive?`,
        documents: [
          { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: `${drive} drive: Minimum CGPA 7.5 and zero active backlogs.` },
          { id: 'D2', type: 'student_record', authority: 'official', content: `${name} CGPA is 7.6.` },
          { id: 'D3', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
        ],
      },
      expectedDecision: 'eligible',
      acceptedEvidenceSets: [['D1', 'D2', 'D3']],
    });
    cases.push({
      id: `REL-REV-FAIL-${i + 1}`,
      category: 'single_fact_reversal',
      kind: 'decision',
      request: {
        case_id: `REL-REV-FAIL-${i + 1}`,
        question: `Does ${name} qualify for the ${drive} placement drive?`,
        documents: [
          { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: `${drive} drive: Minimum CGPA 7.5 and zero active backlogs.` },
          { id: 'D2', type: 'student_record', authority: 'official', content: `${name} CGPA is 7.4.` },
          { id: 'D3', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
        ],
      },
      expectedDecision: 'ineligible',
      acceptedEvidenceSets: [['D1', 'D2']],
    });
  }

  // 4. Policy Supersession (12 cases)
  for (let i = 0; i < 12; i++) {
    const name = NAMES[i % NAMES.length];
    const drive = DRIVES[i % DRIVES.length];
    const passNew = i % 2 === 0;
    cases.push({
      id: `REL-SUP-${i + 1}`,
      category: 'policy_supersession',
      kind: 'decision',
      request: {
        case_id: `REL-SUP-${i + 1}`,
        question: `Does ${name} qualify for the ${drive} placement drive?`,
        documents: [
          { id: 'P_OLD', type: 'policy', authority: 'official', status: 'final', date: '2026-01-01', content: `${drive} old policy: Minimum CGPA 8.5 and zero active backlogs.` },
          { id: 'P_NEW', type: 'policy', authority: 'official', status: 'final', date: '2026-03-01', supersedes: 'P_OLD', content: `${drive} revised policy superseding P_OLD: Minimum CGPA 7.0 and zero active backlogs.` },
          { id: 'S1', type: 'student_record', authority: 'official', content: `${name} CGPA is ${passNew ? 7.3 : 6.8}.` },
          { id: 'S2', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
        ],
      },
      expectedDecision: passNew ? 'eligible' : 'ineligible',
      acceptedEvidenceSets: [passNew ? ['P_NEW', 'S1', 'S2'] : ['P_NEW', 'S1']],
    });
  }

  // 5. Correction Propagation Chains (12 cases)
  for (let i = 0; i < 12; i++) {
    const name = NAMES[(i + 1) % NAMES.length];
    const drive = DRIVES[(i + 1) % DRIVES.length];
    const twoHops = i % 2 === 0;
    const docs: ContextDocument[] = [
      { id: 'P1', type: 'policy', authority: 'official', status: 'final', content: `${drive} drive: Minimum CGPA 7.5 and zero active backlogs.` },
      { id: 'R1', type: 'student_record', authority: 'official', content: `${name} CGPA is 6.9.` },
      { id: 'C1', type: 'correction', authority: 'official', status: 'final', content: `Official correction to R1: ${name} CGPA is revised to ${twoHops ? 7.2 : 7.8}.` },
      ...(twoHops
        ? [{ id: 'C2', type: 'correction', authority: 'official', status: 'final', content: `Official correction to C1: ${name} CGPA is revised to 8.1.` }]
        : []),
      { id: 'R2', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
    ];
    cases.push({
      id: `REL-CORR-${i + 1}`,
      category: 'correction_propagation',
      kind: 'decision',
      request: { case_id: `REL-CORR-${i + 1}`, question: `Does ${name} qualify for the ${drive} placement drive?`, documents: docs },
      expectedDecision: 'eligible',
      acceptedEvidenceSets: [[ 'P1', twoHops ? 'C2' : 'C1', 'R2' ]],
    });
  }

  // 6. Equal-Authority Conflicts (10 cases)
  for (let i = 0; i < 10; i++) {
    const name = NAMES[i % NAMES.length];
    const drive = DRIVES[i % DRIVES.length];
    cases.push({
      id: `REL-CONF-${i + 1}`,
      category: 'equal_authority_conflict',
      kind: 'decision',
      request: {
        case_id: `REL-CONF-${i + 1}`,
        question: `Does ${name} qualify for the ${drive} placement drive?`,
        documents: [
          { id: 'P1', type: 'policy', authority: 'official', status: 'final', content: `${drive} drive: Minimum CGPA 7.5 and zero active backlogs.` },
          { id: 'R1', type: 'student_record', authority: 'official', content: `${name} CGPA is 8.0.` },
          { id: 'R2', type: 'student_record', authority: 'official', content: `${name} CGPA is 6.5.` },
          { id: 'R3', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
        ],
      },
      expectedDecision: 'insufficient_info',
      acceptedEvidenceSets: [['P1', 'R1', 'R2']],
    });
  }

  // 7. Validation Rejections: Duplicate IDs, Malformed Docs, >30 Docs (15 cases)
  for (let i = 0; i < 5; i++) {
    cases.push({
      id: `REL-VAL-DUP-${i + 1}`,
      category: 'validation_rejection',
      kind: 'validation_reject',
      request: {
        case_id: `REL-VAL-DUP-${i + 1}`,
        question: 'Does student qualify?',
        documents: [
          { id: `D${i}`, type: 'policy', authority: 'official', content: 'Minimum CGPA 7.0.' },
          { id: `D${i}`, type: 'student_record', authority: 'official', content: 'CGPA is 8.0.' },
        ],
      },
    });
  }
  for (let i = 0; i < 5; i++) {
    cases.push({
      id: `REL-VAL-MAL-${i + 1}`,
      category: 'validation_rejection',
      kind: 'validation_reject',
      request: {
        case_id: i % 2 === 0 ? '' : `REL-VAL-MAL-${i + 1}`,
        question: i % 2 === 1 ? '' : 'Does student qualify?',
        documents: [{ id: 'D1', type: 'policy', authority: 'official', content: i === 2 ? '' : 'Minimum CGPA 7.0.' }],
      },
    });
  }
  for (let i = 0; i < 5; i++) {
    cases.push({
      id: `REL-VAL-OVER30-${i + 1}`,
      category: 'validation_rejection',
      kind: 'validation_reject',
      request: {
        case_id: `REL-VAL-OVER30-${i + 1}`,
        question: 'Does student qualify?',
        documents: Array.from({ length: 31 + i }, (_, k) => ({
          id: `D${k + 1}`,
          type: 'student_record',
          authority: 'official',
          content: `Student${k} CGPA is 7.5.`,
        })),
      },
    });
  }

  // 8. Repeated Deterministic Execution & Evidence Cap <= 5 (15 cases)
  for (let i = 0; i < 15; i++) {
    const name = NAMES[i % NAMES.length];
    const drive = DRIVES[i % DRIVES.length];
    cases.push({
      id: `REL-DET-${i + 1}`,
      category: 'deterministic_repeat',
      kind: 'determinism_repeat',
      request: {
        case_id: `REL-DET-${i + 1}`,
        question: `Does ${name} qualify for the ${drive} placement drive?`,
        documents: [
          { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: `${drive} drive: Minimum CGPA 7.0, zero active backlogs, minimum 75% attendance.` },
          { id: 'D2', type: 'student_record', authority: 'official', content: `${name} CGPA is 7.9.` },
          { id: 'D3', type: 'student_record', authority: 'official', content: `${name} has zero active backlogs.` },
          { id: 'D4', type: 'student_record', authority: 'official', content: `${name} attendance is 85%.` },
        ],
      },
      expectedDecision: 'eligible',
      acceptedEvidenceSets: [['D1', 'D2', 'D3', 'D4']],
    });
  }

  return cases; // 15 + 15 + 14 + 12 + 12 + 10 + 15 + 15 = 108 cases!
}

export function runReliabilityArenaSuite(seed = 20260901): ReliabilityRunReport {
  const benchmarkRun = runFullTestSuite();
  const relCases = generateSeededReliabilityCases(seed);

  const catTotals = new Map<string, { total: number; passed: number; decOk: number; evExact: number; timeMs: number }>();
  const sampleFailures: ReliabilityRunReport['sampleFailures'] = [];
  let invalidResponseCount = benchmarkRun.summary.invalidResponseCount;
  let totalTimeMs = 0;

  const trackCat = (cat: string, passed: boolean, decOk: boolean, evExact: boolean, ms: number) => {
    const curr = catTotals.get(cat) ?? { total: 0, passed: 0, decOk: 0, evExact: 0, timeMs: 0 };
    curr.total += 1;
    if (passed) curr.passed += 1;
    if (decOk) curr.decOk += 1;
    if (evExact) curr.evExact += 1;
    curr.timeMs += ms;
    catTotals.set(cat, curr);
    totalTimeMs += ms;
  };

  for (const br of benchmarkRun.results) {
    const evExact = br.precision === 1 && br.recall === 1;
    trackCat(`benchmark:${br.category}`, br.passed, br.decisionCorrect, evExact, br.executionTimeMs);
    if (!br.passed && sampleFailures.length < 10) {
      sampleFailures.push({
        id: br.id,
        category: br.category,
        expected: `${br.expectedDecision} [${br.expectedEvidence.join(', ')}]`,
        actual: `${br.actualDecision} [${br.actualEvidence.join(', ')}]`,
      });
    }
  }

  for (const rc of relCases) {
    const t0 = performance.now();
    if (rc.kind === 'validation_reject') {
      const val = validateContextWarRequest(rc.request);
      const passed = !val.valid;
      const ms = Number((performance.now() - t0).toFixed(2));
      trackCat(rc.category, passed, passed, passed, ms);
      if (!passed && sampleFailures.length < 10) {
        sampleFailures.push({ id: rc.id, category: rc.category, expected: 'HTTP 400 Rejected', actual: 'Accepted' });
      }
      continue;
    }

    const val = validateContextWarRequest(rc.request);
    if (!val.valid || !val.sanitized) {
      const ms = Number((performance.now() - t0).toFixed(2));
      invalidResponseCount++;
      trackCat(rc.category, false, false, false, ms);
      continue;
    }

    const res1 = runContextWarDecisionOnly(val.sanitized);
    let deterministicRepeatOk = true;
    if (rc.kind === 'determinism_repeat') {
      const res2 = runContextWarDecisionOnly(val.sanitized);
      const res3 = runContextWarDecisionOnly(val.sanitized);
      deterministicRepeatOk =
        JSON.stringify(res1) === JSON.stringify(res2) && JSON.stringify(res2) === JSON.stringify(res3);
    }

    const validIds = new Set(val.sanitized.documents.map((d) => d.id));
    const scored = scoreDecisionResponse(res1, rc.expectedDecision!, rc.acceptedEvidenceSets!, validIds);
    if (scored.isInvalidResponse) invalidResponseCount++;

    const decOk = res1.decision === rc.expectedDecision;
    const evExact = scored.precision === 1 && scored.recall === 1;
    const passed = !scored.isInvalidResponse && decOk && evExact && deterministicRepeatOk && res1.evidence.length <= 5;
    const ms = Number((performance.now() - t0).toFixed(2));

    trackCat(rc.category, passed, decOk, evExact, ms);
    if (!passed && sampleFailures.length < 10) {
      sampleFailures.push({
        id: rc.id,
        category: rc.category,
        expected: `${rc.expectedDecision} [${(rc.acceptedEvidenceSets?.[0] ?? []).join(', ')}]`,
        actual: `${res1.decision} [${res1.evidence.join(', ')}]`,
      });
    }
  }

  const totalCasesExecuted = BENCHMARK_TEST_CASES.length + relCases.length;
  let passedCases = 0;
  let decTotal = 0;
  let evTotal = 0;
  const categoryBreakdown: ReliabilityCategoryStats[] = [];

  for (const [category, s] of catTotals.entries()) {
    passedCases += s.passed;
    decTotal += s.decOk;
    evTotal += s.evExact;
    categoryBreakdown.push({
      category,
      total: s.total,
      passed: s.passed,
      decisionAccuracy: Number(((s.decOk / s.total) * 100).toFixed(1)),
      exactEvidenceAccuracy: Number(((s.evExact / s.total) * 100).toFixed(1)),
      avgTimeMs: Number((s.timeMs / s.total).toFixed(2)),
    });
  }

  return {
    seed,
    totalCasesExecuted,
    benchmarkCasesCount: BENCHMARK_TEST_CASES.length,
    reliabilityCasesCount: relCases.length,
    passedCases,
    failedCases: totalCasesExecuted - passedCases,
    decisionAccuracy: Number(((decTotal / totalCasesExecuted) * 100).toFixed(1)),
    exactEvidenceAccuracy: Number(((evTotal / totalCasesExecuted) * 100).toFixed(1)),
    invalidResponseCount,
    regressionFailures: benchmarkRun.summary.regressionPassed ? 0 : 1,
    avgProcessingTimeMs: Number((totalTimeMs / totalCasesExecuted).toFixed(3)),
    categoryBreakdown,
    sampleFailures,
  };
}
