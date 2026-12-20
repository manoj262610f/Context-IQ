import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { DemoCaseRecord, DemoCategory, DemoLibraryManifest } from '../src/data/demoLibrary/types.ts';
import { evaluateContextWar } from '../src/engine/decisionEngine.ts';
import { validateContextWarRequest, validateDecisionOutput } from '../src/engine/validation.ts';

const DIR = path.resolve(process.cwd(), 'src/data/demoLibrary');
const CASES_PATH = path.join(DIR, 'cases.json');
const MANIFEST_PATH = path.join(DIR, 'manifest.json');

interface CheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];
function check(name: string, passed: boolean, detail: string) {
  results.push({ name, passed, detail });
}

function detectCycle(edges: Map<string, string[]>): string | null {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const dfs = (n: string): string | null => {
    if (visiting.has(n)) return n;
    if (visited.has(n)) return null;
    visiting.add(n);
    for (const m of edges.get(n) ?? []) {
      const hit = dfs(m);
      if (hit) return hit;
    }
    visiting.delete(n);
    visited.add(n);
    return null;
  };
  for (const k of edges.keys()) {
    const hit = dfs(k);
    if (hit) return hit;
  }
  return null;
}

function main() {
  const casesRaw = fs.readFileSync(CASES_PATH, 'utf8');
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8')) as DemoLibraryManifest;
  const cases = JSON.parse(casesRaw) as DemoCaseRecord[];

  const actualSha = crypto.createHash('sha256').update(casesRaw).digest('hex');
  check('Manifest SHA-256 checksum matches cases.json', actualSha === manifest.checksumSha256, `${actualSha.slice(0, 16)}...`);
  check('Exactly 50 demonstration investigations', cases.length === 50 && manifest.totalCases === 50, `count=${cases.length}`);

  const totalDocs = cases.reduce((acc, c) => acc + c.documents.length, 0);
  check(
    'Total documents within 400–600 and 8–12 per case',
    totalDocs >= 400 && totalDocs <= 600 && cases.every((c) => c.documents.length >= 8 && c.documents.length <= 12),
    `total=${totalDocs}, min=${Math.min(...cases.map((c) => c.documents.length))}, max=${Math.max(...cases.map((c) => c.documents.length))}`
  );

  const caseIds = new Set<string>();
  const globalDocIds = new Set<string>();
  let duplicateIds = 0;
  let brokenRefs = 0;
  let cycles = 0;
  let invalidDates = 0;
  let invalidRequests = 0;
  let invalidOutputs = 0;
  let verdictMismatches = 0;
  let offsetMismatches = 0;
  let briefDisagreements = 0;
  let judgeCollision = false;

  const expectedCategories: Record<DemoCategory, number> = {
    'Student placement eligibility': 15,
    'Scholarship eligibility': 8,
    'Admission and academic eligibility': 7,
    'Institutional policy conflicts': 7,
    'Procurement and vendor compliance': 5,
    'HR and organizational policy': 4,
    'Regulatory and administrative compliance': 4,
  };
  const actualCategories: Record<string, number> = {};
  const outcomeCounts: Record<string, number> = {};
  let challengingCount = 0;
  let nonAcademicNoteCount = 0;
  let nonAcademicTotal = 0;

  for (const c of cases) {
    if (c.caseId === 'JUDGE-30-DOC' || c.caseId === 'CW-001') judgeCollision = true;
    if (caseIds.has(c.caseId)) duplicateIds++;
    caseIds.add(c.caseId);

    actualCategories[c.category] = (actualCategories[c.category] ?? 0) + 1;
    outcomeCounts[c.outcomeGroup] = (outcomeCounts[c.outcomeGroup] ?? 0) + 1;
    if (c.complexity === 'challenging') challengingCount++;
    if (
      c.category === 'Procurement and vendor compliance' ||
      c.category === 'HR and organizational policy' ||
      c.category === 'Regulatory and administrative compliance'
    ) {
      nonAcademicTotal++;
      if (c.modelingNote && c.modelingNote.length > 20) nonAcademicNoteCount++;
    }

    const localIds = new Set<string>();
    const contentById = new Map<string, string>();
    const edgeMap = new Map<string, string[]>();

    for (const d of c.documents) {
      if (localIds.has(d.id) || globalDocIds.has(d.id)) duplicateIds++;
      localIds.add(d.id);
      globalDocIds.add(d.id);
      contentById.set(d.id, d.content);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d.issueDate) || Number.isNaN(Date.parse(d.issueDate))) invalidDates++;
      if (d.effectiveDate && (!/^\d{4}-\d{2}-\d{2}$/.test(d.effectiveDate) || Number.isNaN(Date.parse(d.effectiveDate)))) invalidDates++;
      if (d.validUntil && (!/^\d{4}-\d{2}-\d{2}$/.test(d.validUntil) || Number.isNaN(Date.parse(d.validUntil)))) invalidDates++;
    }

    for (const d of c.documents) {
      const sup = Array.isArray(d.supersedes) ? d.supersedes : d.supersedes ? [d.supersedes] : [];
      const cor = Array.isArray(d.corrects) ? d.corrects : d.corrects ? [d.corrects] : [];
      for (const t of [...sup, ...cor]) {
        if (!localIds.has(t)) brokenRefs++;
      }
      edgeMap.set(d.id, [...sup, ...cor]);
    }
    if (detectCycle(edgeMap)) cycles++;

    const reqCheck = validateContextWarRequest(c.request);
    if (!reqCheck.valid || !reqCheck.sanitized) {
      invalidRequests++;
      continue;
    }

    const details = evaluateContextWar(reqCheck.sanitized);
    const outCheck = validateDecisionOutput({ decision: details.decision, evidence: details.evidence }, localIds);
    if (!outCheck.valid) invalidOutputs++;

    if (details.decision !== c.expectedDecision || details.decision !== c.verifiedDecision) verdictMismatches++;

    // Ensure Decision Brief verdictLabel agrees with engine decision
    const expectedBriefLabel =
      details.decision === 'eligible'
        ? 'ELIGIBLE'
        : details.decision === 'ineligible'
          ? 'NOT ELIGIBLE'
          : 'INSUFFICIENT EVIDENCE';
    if (details.decisionReport.verdictLabel !== expectedBriefLabel) briefDisagreements++;

    for (const p of details.citedPassages) {
      const txt = contentById.get(p.docId);
      if (!txt || txt.slice(p.charStart, p.charEnd) !== p.quote) offsetMismatches++;
    }
  }

  check('All case and document IDs globally unique', duplicateIds === 0 && globalDocIds.size === totalDocs, `uniqueDocs=${globalDocIds.size}, duplicates=${duplicateIds}`);
  check('All supersession/correction references resolve', brokenRefs === 0, `broken=${brokenRefs}`);
  check('Zero circular supersession chains', cycles === 0, `cycles=${cycles}`);
  check('All issue/effective/expiry dates valid ISO', invalidDates === 0, `invalid=${invalidDates}`);
  check('All 50 requests pass engine schema validation', invalidRequests === 0, `invalid=${invalidRequests}`);
  check('All 50 outputs pass minimal-evidence validation (<=5 cited)', invalidOutputs === 0, `invalid=${invalidOutputs}`);
  check('All 50 verified verdicts match expected outcomes', verdictMismatches === 0, `mismatches=${verdictMismatches}`);
  check('All cited quote character offsets match source verbatim', offsetMismatches === 0, `mismatches=${offsetMismatches}`);
  check('Decision Brief verdict labels match engine output on all 50 cases', briefDisagreements === 0, `disagreements=${briefDisagreements}`);
  check('JUDGE-30-DOC and CW-001 untouched (no ID collision)', !judgeCollision, `collision=${judgeCollision}`);

  const catOk = Object.entries(expectedCategories).every(([k, v]) => actualCategories[k] === v);
  check('Exact 7-category distribution (15/8/7/7/5/4/4)', catOk, JSON.stringify(actualCategories));

  const outcomeOk =
    outcomeCounts.eligible === 18 &&
    outcomeCounts.ineligible === 16 &&
    outcomeCounts.insufficient_info === 10 &&
    outcomeCounts.exception_or_conflict === 6;
  check('Exact outcome-group distribution (18/16/10/6)', outcomeOk, JSON.stringify(outcomeCounts));
  check('At least 10 challenging cases', challengingCount >= 10, `challenging=${challengingCount}`);
  check('All non-academic cases include transparent structured-criteria note', nonAcademicNoteCount === nonAcademicTotal, `${nonAcademicNoteCount}/${nonAcademicTotal}`);
  check('Isolated read-only flags & simulated markers set', manifest.isolatedFromUserHistory && manifest.judgeDemoUnchanged && cases.every((c) => c.simulated === true), `storageMode=${manifest.storageMode}, firestoreSeeded=${manifest.firestoreSeeded}`);

  let passed = 0;
  for (const r of results) {
    if (r.passed) passed++;
    console.log(`${r.passed ? 'PASS' : 'FAIL'} — ${r.name} (${r.detail})`);
  }
  console.log(`\nDemo Library Verification Summary: ${passed}/${results.length} checks passed.`);
  if (passed !== results.length) process.exit(1);
}

main();
