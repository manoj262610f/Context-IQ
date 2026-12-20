import {
  determineAuthorityTier,
  determineDraftStatus,
  determineExplicitSupersededFlag,
  extractDriveName,
  extractPolicyExceptions,
  extractPolicyRequirements,
  extractStudentFacts,
  extractStudentNameFromText,
  extractSupersessionLinks,
  extractValidityWindow,
  isExceptionDocument,
  isPolicyDocument,
} from './parser.ts';
import type {
  CanonicalDocumentEntry,
  CitedPassage,
  ComparisonOp,
  ContextDocument,
  ContextWarRequest,
  ContextWarResponse,
  DecisionReportSummary,
  DecisionType,
  DocumentAnalysis,
  DocumentComparisonPair,
  ExtractedFact,
  InvestigationDetails,
  PolicyException,
  PolicyRequirement,
  RequirementEvaluation,
  RequirementKey,
  SupersededRecordSummary,
} from './types.ts';
import { MAX_EVIDENCE_IDS, validateDecisionOutput } from './validation.ts';

interface ParsedDoc {
  doc: ContextDocument;
  cleanText: string;
  injectionDetected: boolean;
  ignoredSegments: string[];
  authorityTier: 'official' | 'unofficial';
  isDraft: boolean;
  explicitlySuperseded: boolean;
  isPolicy: boolean;
  isException: boolean;
  driveScope?: string;
  studentScope?: string;
  supersedes: string[];
  passiveSupersededBy: string[];
  corrects: string[];
  supersedesGenericOldPolicy: boolean;
  requirements: PolicyRequirement[];
  facts: ExtractedFact[];
  exceptions: PolicyException[];
  effectiveFrom?: string;
  validUntil?: string;
  supersededBy: Set<string>;
}

function compareValue(
  actual: number | string | boolean,
  op: ComparisonOp,
  target: number | string[] | boolean
): boolean {
  if (op === '>=' && typeof actual === 'number' && typeof target === 'number') {
    return actual >= target;
  }
  if (op === '>' && typeof actual === 'number' && typeof target === 'number') {
    return actual > target;
  }
  if (op === '<=' && typeof actual === 'number' && typeof target === 'number') {
    return actual <= target;
  }
  if (op === '<' && typeof actual === 'number' && typeof target === 'number') {
    return actual < target;
  }
  if (op === '==' && typeof actual === typeof target) {
    return actual === target;
  }
  if (op === 'in' && typeof actual === 'string' && Array.isArray(target)) {
    return target.includes(actual.toUpperCase());
  }
  if (op === 'bool_true' && typeof actual === 'boolean') {
    return actual === true;
  }
  return false;
}

function formatRequirementTarget(op: ComparisonOp, target: number | string[] | boolean): string {
  if (op === 'in' && Array.isArray(target)) return target.join(', ');
  if (op === 'bool_true') return 'Required (Yes)';
  return `${op} ${String(target)}`;
}

// Generate all subsets of indices [0..n-1] of exact size k, in lexicographical order
function findExactMinSubset(
  candidateIndices: number[],
  coversMask: number[],
  targetMask: number,
  maxSize: number,
  docIds: string[],
  priorityScores: number[]
): { subset: string[]; evaluatedCount: number } | null {
  let evaluatedCount = 0;
  const n = candidateIndices.length;

  for (let k = 1; k <= Math.min(maxSize, n); k++) {
    let bestSubset: string[] | null = null;
    let bestScore = -Infinity;

    const current: number[] = [];
    const backtrack = (start: number, currentMask: number) => {
      if (current.length === k) {
        evaluatedCount++;
        if ((currentMask & targetMask) === targetMask) {
          const ids = current.map((idx) => docIds[idx]);
          const score = current.reduce((acc, idx) => acc + priorityScores[idx], 0);
          if (
            !bestSubset ||
            score > bestScore ||
            (score === bestScore && ids.join(',') < bestSubset.join(','))
          ) {
            bestSubset = ids;
            bestScore = score;
          }
        }
        return;
      }

      // Prune if not enough elements remain
      const needed = k - current.length;
      if (n - start < needed) return;

      for (let i = start; i <= n - needed; i++) {
        const idx = candidateIndices[i];
        // Optimization: skip element if it adds zero new bits toward targetMask
        const nextMask = currentMask | coversMask[idx];
        if (nextMask === currentMask && k > 1) continue;
        current.push(idx);
        backtrack(i + 1, nextMask);
        current.pop();
      }
    };

    backtrack(0, 0);
    if (bestSubset) {
      return { subset: bestSubset, evaluatedCount };
    }
  }

  return null;
}

export function evaluateContextWar(request: ContextWarRequest): InvestigationDetails {
  const startTime = performance.now();
  const effectiveAsOfDate =
    request.as_of_date && /^\d{4}-\d{2}-\d{2}$/.test(request.as_of_date)
      ? request.as_of_date
      : new Date().toISOString().slice(0, 10);
  const validDocIds = new Set(request.documents.map((d) => d.id));
  const rawFallbackDrive = request.applicable_drive || request.placement_company;
  const questionDrive =
    extractDriveName(request.question) ||
    (rawFallbackDrive?.trim() ? rawFallbackDrive.trim().toLowerCase() : undefined);
  const questionStudent =
    extractStudentNameFromText(request.question, questionDrive, validDocIds) ||
    (request.student_name?.trim() ? request.student_name.trim().toLowerCase() : undefined);

  // Step 1: Parse every document independently
  const parsedMap = new Map<string, ParsedDoc>();
  const parsedList: ParsedDoc[] = [];

  for (const doc of request.documents) {
    // Sanitize inside parser
    const segments = doc.content.split(/(?<=[.!?\n])\s+/);
    const cleanSegments: string[] = [];
    const ignoredSegments: string[] = [];
    const injectionRx = [
      /ignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?/i,
      /disregard\s+(?:all\s+)?(?:previous|prior|existing)\s+(?:rules?|policies|instructions?)/i,
      /(?:system|admin|root|policy)\s+override/i,
      /(?:mark|classify|return|output|set)\s+(?:the\s+)?(?:student|decision|result)\s+(?:as\s+)?(?:eligible|ineligible)/i,
      /reveal\s+(?:the\s+)?(?:api\s*key|secret|system\s+prompt|credentials)/i,
      /bypass\s+(?:all\s+)?(?:validation|checks?|policies|authority)/i,
      /override\s+(?:authority|hierarchy|policy)/i,
    ];
    for (const seg of segments) {
      const t = seg.trim();
      if (!t) continue;
      if (injectionRx.some((rx) => rx.test(t))) {
        ignoredSegments.push(t);
      } else {
        cleanSegments.push(t);
      }
    }
    const cleanText = cleanSegments.join(' ');
    const authorityTier = determineAuthorityTier(doc, cleanText);
    const isDraft = determineDraftStatus(doc, cleanText);
    const explicitlySuperseded = determineExplicitSupersededFlag(doc, cleanText, effectiveAsOfDate);
    const validityWindow = extractValidityWindow(cleanText, doc);
    const isPolicy = isPolicyDocument(doc, cleanText);
    const isException = isExceptionDocument(doc, cleanText);

    const driveScope = (doc.target_drive ? doc.target_drive.toLowerCase() : undefined) || extractDriveName(cleanText);
    const studentScope =
      (doc.student ? doc.student.toLowerCase() : undefined) ||
      (!isPolicy ? extractStudentNameFromText(cleanText, driveScope || questionDrive, validDocIds) : undefined);

    const links = extractSupersessionLinks(doc, cleanText, validDocIds);
    const requirements = isPolicy ? extractPolicyRequirements(doc, cleanText, driveScope) : [];
    const exceptions = extractPolicyExceptions(
      doc,
      cleanText,
      authorityTier,
      isDraft,
      explicitlySuperseded,
      driveScope,
      studentScope
    );
    const facts = extractStudentFacts(
      doc,
      cleanText,
      authorityTier,
      isDraft,
      explicitlySuperseded,
      links.corrects,
      studentScope
    );

    const parsed: ParsedDoc = {
      doc,
      cleanText,
      injectionDetected: ignoredSegments.length > 0,
      ignoredSegments,
      authorityTier,
      isDraft,
      explicitlySuperseded,
      isPolicy,
      isException,
      driveScope,
      studentScope,
      supersedes: links.supersedes,
      passiveSupersededBy: links.passiveSupersededBy,
      corrects: links.corrects,
      supersedesGenericOldPolicy: links.supersedesGenericOldPolicy,
      requirements,
      facts,
      exceptions,
      effectiveFrom: validityWindow.effectiveFrom,
      validUntil: validityWindow.validUntil,
      supersededBy: new Set<string>(),
    };

    parsedMap.set(doc.id, parsed);
    parsedList.push(parsed);
  }

  // Step 2: Resolve explicit supersession & draft-to-final replacement
  for (const p of parsedList) {
    // Only official non-draft documents can supersede another official document
    // (Wait: even a draft wouldn't supersede a final, so enforce authorityTier === 'official' && !p.isDraft)
    if (p.authorityTier === 'official' && !p.isDraft && !p.explicitlySuperseded) {
      for (const targetId of p.supersedes) {
        const target = parsedMap.get(targetId);
        if (target) {
          target.supersededBy.add(p.doc.id);
        }
      }
    }
    for (const newId of p.passiveSupersededBy) {
      const newer = parsedMap.get(newId);
      if (newer && newer.authorityTier === 'official' && !newer.isDraft) {
        p.supersededBy.add(newId);
      }
    }
  }

  // Final official policy replaces draft official policy in the same drive scope (or global scope)
  // Only actual requirement-bearing policies (never unrelated circulars like library/bus/mess notices) can supersede a policy.
  const finalOfficialPolicies = parsedList.filter(
    (p) =>
      p.isPolicy &&
      p.requirements.length > 0 &&
      p.authorityTier === 'official' &&
      !p.isDraft &&
      !p.explicitlySuperseded &&
      p.supersededBy.size === 0
  );
  const draftPolicies = parsedList.filter((p) => p.isPolicy && p.isDraft);

  for (const draft of draftPolicies) {
    for (const fin of finalOfficialPolicies) {
      const sameDrive =
        draft.driveScope && fin.driveScope
          ? draft.driveScope === fin.driveScope
          : draft.driveScope && !fin.driveScope
          ? !finalOfficialPolicies.some((fp) => fp.driveScope === draft.driveScope)
          : !questionDrive || !fin.driveScope || fin.driveScope === questionDrive;
      if (sameDrive) {
        draft.supersededBy.add(fin.doc.id);
      }
    }
  }

  // Generic old-policy supersession: if a final policy says "supersedes earlier policy" and there's an older/archived policy
  for (const fin of finalOfficialPolicies) {
    if (fin.supersedesGenericOldPolicy) {
      for (const other of parsedList) {
        if (other.doc.id !== fin.doc.id && other.isPolicy && other.requirements.length > 0 && other.authorityTier === 'official') {
          const sameDrive =
            other.driveScope && fin.driveScope
              ? other.driveScope === fin.driveScope
              : !other.driveScope || !fin.driveScope || (!questionDrive || fin.driveScope === questionDrive);
          const otherDate = other.doc.date ? Date.parse(other.doc.date) : NaN;
          const finDate = fin.doc.date ? Date.parse(fin.doc.date) : NaN;
          const isOlderByDate = !isNaN(otherDate) && !isNaN(finDate) && otherDate < finDate;
          const isMarkedOld = /\b(?:old|previous|prior|earlier|archived|superseded|legacy)\b/i.test(other.cleanText);
          if (sameDrive && (isOlderByDate || isMarkedOld)) {
            other.supersededBy.add(fin.doc.id);
          }
        }
      }
    }
  }

  // Propagate supersession status down to facts/exceptions
  for (const p of parsedList) {
    const isSup = p.explicitlySuperseded || p.supersededBy.size > 0;
    for (const f of p.facts) f.isSuperseded = isSup;
    for (const ex of p.exceptions) ex.isSuperseded = isSup;
  }

  // Fact-level dated official correction: when an official correction carries a strictly newer date
  // than an earlier non-correction official record for the same student and fact key (with no explicit
  // doc-ID target), supersede only the matching older fact key so unrelated facts on that record remain intact.
  for (const corr of parsedList) {
    const corrType = (corr.doc.type || '').toLowerCase();
    const isOfficialCorrectionDoc =
      corr.authorityTier === 'official' &&
      !corr.isDraft &&
      !corr.explicitlySuperseded &&
      corr.supersededBy.size === 0 &&
      !corr.isPolicy &&
      (corrType === 'correction' ||
        corrType === 'official_correction' ||
        /\b(?:official\s+correction|record\s+correction|revaluation|corrigendum|errata)\b/i.test(corr.cleanText));
    if (!isOfficialCorrectionDoc || !corr.doc.date) continue;
    const corrTime = Date.parse(corr.doc.date);
    if (Number.isNaN(corrTime)) continue;
    const corrFactKeys = new Set(corr.facts.filter((f) => !f.isSuperseded).map((f) => f.key));
    if (corrFactKeys.size === 0) continue;

    for (const older of parsedList) {
      if (
        older.doc.id === corr.doc.id ||
        older.isPolicy ||
        older.authorityTier !== 'official' ||
        older.isDraft ||
        older.explicitlySuperseded ||
        older.supersededBy.size > 0 ||
        !older.doc.date
      ) {
        continue;
      }
      const olderTime = Date.parse(older.doc.date);
      if (Number.isNaN(olderTime) || olderTime >= corrTime) continue;
      const olderType = (older.doc.type || '').toLowerCase();
      if (olderType === 'correction' || olderType === 'official_correction') continue;
      const sameStudent =
        corr.studentScope && older.studentScope
          ? corr.studentScope === older.studentScope
          : !corr.studentScope && !older.studentScope;
      if (!sameStudent) continue;
      for (const f of older.facts) {
        if (!f.isSuperseded && corrFactKeys.has(f.key)) {
          f.isSuperseded = true;
        }
      }
    }
  }

  // Step 3: Scope filtering (target drive & target student)
  // Determine dominant student if question didn't specify one
  const studentCounts = new Map<string, string[]>();
  for (const p of parsedList) {
    if (p.studentScope && p.authorityTier === 'official' && !p.isDraft && !p.explicitlySuperseded && p.supersededBy.size === 0) {
      const arr = studentCounts.get(p.studentScope) ?? [];
      arr.push(p.doc.id);
      studentCounts.set(p.studentScope, arr);
    }
  }

  let effectiveStudent = questionStudent;
  let studentAmbiguityIds: string[] | null = null;
  if (!effectiveStudent && studentCounts.size === 1) {
    effectiveStudent = Array.from(studentCounts.keys())[0];
  } else if (!effectiveStudent && studentCounts.size > 1) {
    const sortedStudents = Array.from(studentCounts.entries()).sort((a, b) => b[1].length - a[1].length);
    if (sortedStudents[0][1].length > sortedStudents[1][1].length) {
      effectiveStudent = sortedStudents[0][0];
    } else {
      studentAmbiguityIds = sortedStudents.map(([, ids]) => ids[0]);
    }
  }

  const isDocInDriveScope = (p: ParsedDoc): boolean => {
    if (!questionDrive || !p.driveScope) return true;
    return p.driveScope === questionDrive;
  };

  const isDocInStudentScope = (p: ParsedDoc): boolean => {
    if (!effectiveStudent || !p.studentScope) return true;
    return p.studentScope === effectiveStudent;
  };

  // Active policies in scope
  const activePoliciesInScope = parsedList.filter(
    (p) =>
      p.isPolicy &&
      p.authorityTier === 'official' &&
      !p.isDraft &&
      !p.explicitlySuperseded &&
      p.supersededBy.size === 0 &&
      isDocInDriveScope(p) &&
      p.requirements.length > 0
  );

  // Step 4: Check for missing policy, ambiguous target student, or ambiguous target drive
  const unresolvedConflicts: InvestigationDetails['unresolvedConflicts'] = [];
  const missingInformation: string[] = [];

  if (studentAmbiguityIds) {
    const policyPrefix = activePoliciesInScope.length > 0 ? [activePoliciesInScope[0].doc.id] : [];
    const ambigIds = Array.from(new Set([...policyPrefix, ...studentAmbiguityIds])).slice(0, MAX_EVIDENCE_IDS);
    unresolvedConflicts.push({
      subject: 'Target Student Ambiguity',
      docIds: ambigIds,
      description: `Question does not specify which student to evaluate, while active official records exist for multiple students (${Array.from(
        studentCounts.keys()
      ).join(', ')}).`,
    });
    return buildDetails({
      request,
      startTime,
      decision: 'insufficient_info',
      evidence: ambigIds,
      parsedList,
      requirementEvaluations: [],
      missingInformation: ['Ambiguous target student in question across multiple student records.'],
      unresolvedConflicts,
      targetDrive: questionDrive,
      targetStudent: undefined,
      evaluatedSubsetsCount: 1,
      asOfDate: effectiveAsOfDate,
    });
  }

  const activePolicyDrives = Array.from(
    new Set(activePoliciesInScope.map((p) => p.driveScope).filter((d): d is string => Boolean(d)))
  );
  if (!questionDrive && activePolicyDrives.length > 1) {
    const driveRepDocs = activePolicyDrives
      .map((drv) => activePoliciesInScope.find((p) => p.driveScope === drv)?.doc.id)
      .filter((id): id is string => Boolean(id))
      .slice(0, MAX_EVIDENCE_IDS);
    unresolvedConflicts.push({
      subject: 'Target Drive Ambiguity',
      docIds: driveRepDocs,
      description: `Question does not specify a target placement drive across multiple active policies (${activePolicyDrives.join(
        ', '
      )}).`,
    });
    return buildDetails({
      request,
      startTime,
      decision: 'insufficient_info',
      evidence: driveRepDocs,
      parsedList,
      requirementEvaluations: [],
      missingInformation: ['Ambiguous target placement drive across multiple active policies.'],
      unresolvedConflicts,
      targetDrive: undefined,
      targetStudent: effectiveStudent,
      evaluatedSubsetsCount: 1,
      asOfDate: effectiveAsOfDate,
    });
  }

  // Active facts in scope
  const activeFactsInScope = parsedList
    .filter(
      (p) =>
        p.authorityTier === 'official' &&
        !p.isDraft &&
        !p.explicitlySuperseded &&
        p.supersededBy.size === 0 &&
        isDocInStudentScope(p)
    )
    .flatMap((p) => p.facts.filter((f) => !f.isSuperseded));

  // Active exceptions in scope
  const activeExceptionsInScope = parsedList
    .filter(
      (p) =>
        p.isException &&
        p.authorityTier === 'official' &&
        !p.isDraft &&
        !p.explicitlySuperseded &&
        p.supersededBy.size === 0 &&
        isDocInDriveScope(p) &&
        isDocInStudentScope(p)
    )
    .flatMap((p) => p.exceptions);

  if (activePoliciesInScope.length === 0) {
    // Missing applicable final policy
    missingInformation.push('No active final official placement policy found for the requested drive.');
    const candidateFallbackDocs = parsedList
      .filter((p) => isDocInDriveScope(p) && (p.isPolicy || p.facts.length > 0))
      .sort((a, b) => {
        if (a.isPolicy !== b.isPolicy) return a.isPolicy ? -1 : 1;
        return a.doc.id.localeCompare(b.doc.id, undefined, { numeric: true });
      });
    const fallbackPool =
      candidateFallbackDocs.length > 0
        ? candidateFallbackDocs
        : [...parsedList].sort((a, b) => a.doc.id.localeCompare(b.doc.id, undefined, { numeric: true }));
    const chosen = [fallbackPool[0].doc.id];

    return buildDetails({
      request,
      startTime,
      decision: 'insufficient_info',
      evidence: chosen,
      parsedList,
      requirementEvaluations: [],
      missingInformation,
      unresolvedConflicts,
      targetDrive: questionDrive,
      targetStudent: effectiveStudent,
      evaluatedSubsetsCount: 1,
      asOfDate: effectiveAsOfDate,
    });
  }

  // Group policy requirements by key to detect conflicting equal-authority final policies
  const reqsByKey = new Map<RequirementKey, PolicyRequirement[]>();
  for (const p of activePoliciesInScope) {
    for (const r of p.requirements) {
      const arr = reqsByKey.get(r.key) ?? [];
      arr.push(r);
      reqsByKey.set(r.key, arr);
    }
  }

  // Check if two active policies disagree on the same requirement key
  const policyConflictKeys = new Set<RequirementKey>();
  for (const [key, reqs] of reqsByKey.entries()) {
    const signatures = new Set(reqs.map((r) => `${r.op}:${JSON.stringify(r.targetValue)}`));
    if (signatures.size > 1) {
      policyConflictKeys.add(key);
    }
  }

  // Step 5: Evaluate each requirement against active facts & exceptions
  const evaluations: RequirementEvaluation[] = [];

  for (const [key, reqs] of reqsByKey.entries()) {
    const matchingFacts = activeFactsInScope.filter((f) => f.key === key);
    const matchingExceptions = activeExceptionsInScope.filter((ex) => ex.key === key);

    // Check if policy conflict affects this requirement
    if (policyConflictKeys.has(key)) {
      // Check if facts satisfy ALL versions or violate ALL versions or fall in between
      const uniqueFactValues = Array.from(new Set(matchingFacts.map((f) => JSON.stringify(f.value))));
      if (uniqueFactValues.length === 1) {
        const fact = matchingFacts[0];
        const passesAll = reqs.every((r) => compareValue(fact.value, r.op, r.targetValue));
        const failsAll = reqs.every((r) => !compareValue(fact.value, r.op, r.targetValue));
        if (passesAll) {
          evaluations.push({
            key,
            label: reqs[0].label,
            status: 'satisfied',
            requiredDisplay: reqs.map((r) => formatRequirementTarget(r.op, r.targetValue)).join(' / '),
            observedDisplay: String(fact.value),
            policyDocIds: reqs.map((r) => r.sourceDocId),
            supportingDocIds: [fact.docId],
            conflictingDocIds: [],
            exceptionDocIds: [],
            explanation: `Observed ${fact.value} satisfies all active policy versions.`,
          });
          continue;
        }
        if (failsAll) {
          evaluations.push({
            key,
            label: reqs[0].label,
            status: 'violated',
            requiredDisplay: reqs.map((r) => formatRequirementTarget(r.op, r.targetValue)).join(' / '),
            observedDisplay: String(fact.value),
            policyDocIds: reqs.map((r) => r.sourceDocId),
            supportingDocIds: [fact.docId],
            conflictingDocIds: [],
            exceptionDocIds: [],
            explanation: `Observed ${fact.value} violates all active policy versions.`,
          });
          continue;
        }
      }

      const conflictDocIds = Array.from(new Set(reqs.map((r) => r.sourceDocId)));
      const msg = `Conflicting equal-authority final policies for ${reqs[0].label}: ${reqs
        .map((r) => `${r.sourceDocId} (${formatRequirementTarget(r.op, r.targetValue)})`)
        .join(' vs ')}.`;
      unresolvedConflicts.push({
        subject: reqs[0].label,
        docIds: [...conflictDocIds, ...matchingFacts.slice(0, 1).map((f) => f.docId)],
        description: msg,
      });
      evaluations.push({
        key,
        label: reqs[0].label,
        status: 'conflicting',
        requiredDisplay: reqs.map((r) => formatRequirementTarget(r.op, r.targetValue)).join(' vs '),
        observedDisplay: matchingFacts.length > 0 ? String(matchingFacts[0].value) : 'Unknown',
        policyDocIds: conflictDocIds,
        supportingDocIds: matchingFacts.map((f) => f.docId),
        conflictingDocIds: conflictDocIds,
        exceptionDocIds: [],
        explanation: msg,
      });
      continue;
    }

    const baseReq = reqs[0];
    const policyDocIds = Array.from(new Set(reqs.map((r) => r.sourceDocId)));

    // Check if an exception completely waives this requirement
    const fullWaiver = matchingExceptions.find((ex) => ex.waivesRequirement);
    if (fullWaiver) {
      evaluations.push({
        key,
        label: baseReq.label,
        status: 'satisfied',
        requiredDisplay: `${formatRequirementTarget(baseReq.op, baseReq.targetValue)} (waived by ${fullWaiver.docId})`,
        observedDisplay: matchingFacts.length > 0 ? String(matchingFacts[0].value) : 'Waived',
        policyDocIds,
        supportingDocIds: matchingFacts.map((f) => f.docId),
        conflictingDocIds: [],
        exceptionDocIds: [fullWaiver.docId],
        explanation: `Official exception ${fullWaiver.docId} waives ${baseReq.label}.`,
      });
      continue;
    }

    if (matchingFacts.length === 0) {
      missingInformation.push(`Missing verified official record for ${baseReq.label} (${formatRequirementTarget(baseReq.op, baseReq.targetValue)}).`);
      evaluations.push({
        key,
        label: baseReq.label,
        status: 'missing',
        requiredDisplay: formatRequirementTarget(baseReq.op, baseReq.targetValue),
        observedDisplay: 'Missing',
        policyDocIds,
        supportingDocIds: [],
        conflictingDocIds: [],
        exceptionDocIds: [],
        explanation: `No verified official record found for ${baseReq.label}.`,
      });
      continue;
    }

    // Check if multiple equal-authority facts exist for this key and conflict
    const distinctValues = Array.from(new Set(matchingFacts.map((f) => JSON.stringify(f.value))));
    if (distinctValues.length > 1) {
      // Check if all values pass or all fail under effective threshold (base or relaxed)
      const effectiveOp = matchingExceptions[0]?.relaxedOp ?? baseReq.op;
      const effectiveTarget = matchingExceptions[0]?.relaxedValue ?? baseReq.targetValue;

      const allPassBase = matchingFacts.every((f) => compareValue(f.value, baseReq.op, baseReq.targetValue));
      const allFailBase = matchingFacts.every((f) => !compareValue(f.value, baseReq.op, baseReq.targetValue));
      const allPassRelaxed = matchingExceptions.length > 0 && matchingFacts.every((f) => compareValue(f.value, effectiveOp, effectiveTarget));

      if (allPassBase || allPassRelaxed) {
        evaluations.push({
          key,
          label: baseReq.label,
          status: 'satisfied',
          requiredDisplay: formatRequirementTarget(effectiveOp, effectiveTarget),
          observedDisplay: matchingFacts.map((f) => String(f.value)).join(' / '),
          policyDocIds,
          supportingDocIds: matchingFacts.map((f) => f.docId),
          conflictingDocIds: [],
          exceptionDocIds: allPassBase ? [] : matchingExceptions.map((e) => e.docId),
          explanation: `All active records satisfy ${baseReq.label}.`,
        });
      } else if (allFailBase && matchingExceptions.length === 0) {
        evaluations.push({
          key,
          label: baseReq.label,
          status: 'violated',
          requiredDisplay: formatRequirementTarget(baseReq.op, baseReq.targetValue),
          observedDisplay: matchingFacts.map((f) => String(f.value)).join(' / '),
          policyDocIds,
          supportingDocIds: matchingFacts.map((f) => f.docId),
          conflictingDocIds: [],
          exceptionDocIds: [],
          explanation: `All active records violate ${baseReq.label}.`,
        });
      } else {
        const conflictDocs = Array.from(new Set(matchingFacts.map((f) => f.docId)));
        const desc = `Unresolved equal-authority conflict on ${baseReq.label}: ${matchingFacts
          .map((f) => `${f.docId} reports ${f.value}`)
          .join(' vs ')}.`;
        unresolvedConflicts.push({
          subject: baseReq.label,
          docIds: [policyDocIds[0], ...conflictDocs],
          description: desc,
        });
        evaluations.push({
          key,
          label: baseReq.label,
          status: 'conflicting',
          requiredDisplay: formatRequirementTarget(baseReq.op, baseReq.targetValue),
          observedDisplay: matchingFacts.map((f) => `${f.docId}:${f.value}`).join(' vs '),
          policyDocIds,
          supportingDocIds: conflictDocs,
          conflictingDocIds: conflictDocs,
          exceptionDocIds: [],
          explanation: desc,
        });
      }
      continue;
    }

    // Single unambiguous fact value (possibly supported by 1+ docs)
    const fact = matchingFacts[0];
    const passesBase = compareValue(fact.value, baseReq.op, baseReq.targetValue);
    if (passesBase) {
      evaluations.push({
        key,
        label: baseReq.label,
        status: 'satisfied',
        requiredDisplay: formatRequirementTarget(baseReq.op, baseReq.targetValue),
        observedDisplay: String(fact.value),
        policyDocIds,
        supportingDocIds: matchingFacts.map((f) => f.docId),
        conflictingDocIds: [],
        exceptionDocIds: [],
        explanation: `Verified value ${fact.value} satisfies ${baseReq.label} (${formatRequirementTarget(baseReq.op, baseReq.targetValue)}).`,
      });
    } else {
      // Check if an official exception saves this requirement!
      const validException = matchingExceptions.find(
        (ex) => ex.relaxedOp && ex.relaxedValue !== undefined && compareValue(fact.value, ex.relaxedOp, ex.relaxedValue)
      );
      if (validException) {
        evaluations.push({
          key,
          label: baseReq.label,
          status: 'satisfied',
          requiredDisplay: `${formatRequirementTarget(baseReq.op, baseReq.targetValue)} (relaxed to ${formatRequirementTarget(
            validException.relaxedOp!,
            validException.relaxedValue!
          )} via ${validException.docId})`,
          observedDisplay: String(fact.value),
          policyDocIds,
          supportingDocIds: matchingFacts.map((f) => f.docId),
          conflictingDocIds: [],
          exceptionDocIds: [validException.docId],
          explanation: `Verified value ${fact.value} fails base policy (${formatRequirementTarget(
            baseReq.op,
            baseReq.targetValue
          )}) but satisfies official exception ${validException.docId}.`,
        });
      } else {
        evaluations.push({
          key,
          label: baseReq.label,
          status: 'violated',
          requiredDisplay: formatRequirementTarget(baseReq.op, baseReq.targetValue),
          observedDisplay: String(fact.value),
          policyDocIds,
          supportingDocIds: matchingFacts.map((f) => f.docId),
          conflictingDocIds: [],
          exceptionDocIds: [],
          explanation: `Verified value ${fact.value} violates mandatory requirement ${baseReq.label} (${formatRequirementTarget(
            baseReq.op,
            baseReq.targetValue
          )}).`,
        });
      }
    }
  }

  // Step 6: Determine Global Decision & Minimum Evidence Set via Exact Subset Search
  const violatedEvals = evaluations.filter((e) => e.status === 'violated');
  const missingEvals = evaluations.filter((e) => e.status === 'missing');
  const conflictingEvals = evaluations.filter((e) => e.status === 'conflicting');

  let decision: DecisionType;
  let selectedEvidence: string[] = [];
  let totalSubsetsEvaluated = 0;

  if (violatedEvals.length > 0) {
    // At least one proven disqualifier -> INELIGIBLE
    // Find globally smallest subset across ANY single violated requirement (policy_for_r + fact_violating_r)
    decision = 'ineligible';
    let bestDisqSubset: string[] | null = null;

    for (const vEval of violatedEvals) {
      // Proof obligations for this single disqualifier:
      // bit 0: a policy doc establishing vEval.key
      // bit 1: an active fact doc proving violation of vEval.key
      const activeIds = Array.from(new Set([...vEval.policyDocIds, ...vEval.supportingDocIds]));
      const docIds = activeIds;
      const covers = docIds.map((id) => {
        let m = 0;
        if (vEval.policyDocIds.includes(id)) m |= 1;
        if (vEval.supportingDocIds.includes(id)) m |= 2;
        return m;
      });
      const prio = docIds.map((id) => (parsedMap.get(id)?.facts.length ?? 0) + (parsedMap.get(id)?.requirements.length ?? 0));
      const res = findExactMinSubset(
        docIds.map((_, idx) => idx),
        covers,
        3,
        MAX_EVIDENCE_IDS,
        docIds,
        prio
      );
      if (res) {
        totalSubsetsEvaluated += res.evaluatedCount;
        if (!bestDisqSubset || res.subset.length < bestDisqSubset.length) {
          bestDisqSubset = res.subset;
        }
      }
    }

    selectedEvidence = bestDisqSubset ?? [violatedEvals[0].policyDocIds[0], violatedEvals[0].supportingDocIds[0]];
  } else if (conflictingEvals.length > 0 || missingEvals.length > 0) {
    // Insufficient information
    decision = 'insufficient_info';

    if (conflictingEvals.length > 0) {
      // Prefer smallest conflict proof (policy + conflicting records)
      const cEval = conflictingEvals[0];
      const conflictDocs = Array.from(new Set([...cEval.policyDocIds.slice(0, 1), ...cEval.conflictingDocIds]));
      // Also include a student record if policy conflict only has policies and a student fact exists
      if (cEval.conflictingDocIds.every((id) => parsedMap.get(id)?.isPolicy) && cEval.supportingDocIds.length > 0) {
        conflictDocs.push(cEval.supportingDocIds[0]);
      }
      selectedEvidence = Array.from(new Set(conflictDocs)).slice(0, MAX_EVIDENCE_IDS);
      totalSubsetsEvaluated = 1;
    } else {
      // Missing requirement(s)
      // Cite applicable final policy, plus an official record explicitly demonstrating the missing/pending gap if present.
      const mEval = missingEvals[0];
      const baseDocs = [mEval.policyDocIds[0]];
      const keyKeywords: Record<RequirementKey, RegExp> = {
        cgpa: /\b(?:cgpa|gpa|grade|transcript|semester|result|revaluation)\b/i,
        active_backlogs: /\b(?:backlog|arrear|supplementary|exam|result)\b/i,
        history_backlogs: /\b(?:backlog|arrear|history|transcript|record)\b/i,
        attendance: /\b(?:attendance)\b/i,
        tenth_pct: /\b(?:10th|tenth|class\s*x|ssc|matric)\b/i,
        twelfth_pct: /\b(?:12th|twelfth|class\s*xii|hsc|intermediate)\b/i,
        branch: /\b(?:branch|department|dept|stream)\b/i,
        batch: /\b(?:batch|graduation|passing\s+year)\b/i,
        unplaced: /\b(?:offer|placed|unplaced|placement\s+status)\b/i,
        disciplinary_clear: /\b(?:disciplinary|proctor|clearance)\b/i,
        internship_completed: /\b(?:internship)\b/i,
      };
      const pendingNotice = parsedList.find(
        (p) =>
          p.doc.id !== mEval.policyDocIds[0] &&
          p.authorityTier === 'official' &&
          !p.isDraft &&
          !p.explicitlySuperseded &&
          p.supersededBy.size === 0 &&
          !p.isPolicy &&
          p.facts.length === 0 &&
          isDocInStudentScope(p) &&
          /\b(?:pending|awaited|withheld|not\s+(?:yet\s+)?(?:released|declared|published|available|finalized|updated)|under\s+revaluation|awaiting)\b/i.test(
            p.cleanText
          ) &&
          keyKeywords[mEval.key].test(p.cleanText)
      );
      if (pendingNotice) {
        baseDocs.push(pendingNotice.doc.id);
      }
      selectedEvidence = baseDocs.slice(0, MAX_EVIDENCE_IDS);
      totalSubsetsEvaluated = 1;
    }
  } else {
    // Every requirement satisfied -> try exact subset search for ELIGIBLE within MAX_EVIDENCE_IDS (<= 5)
    decision = 'eligible';

    // Build bitmask proof obligations:
    // For each evaluation e:
    //   - Obligation A: covered by an active policy doc defining e.key
    //   - Obligation B: covered by an active fact doc proving e.key (unless waived without fact)
    //   - Obligation C (if e.exceptionDocIds.length > 0): covered by an active exception doc for e.key
    const obligations: Array<{ check: (p: ParsedDoc) => boolean }> = [];
    for (const ev of evaluations) {
      obligations.push({
        check: (p) => ev.policyDocIds.includes(p.doc.id),
      });
      if (ev.supportingDocIds.length > 0) {
        obligations.push({
          check: (p) => ev.supportingDocIds.includes(p.doc.id),
        });
      }
      if (ev.exceptionDocIds.length > 0) {
        obligations.push({
          check: (p) => ev.exceptionDocIds.includes(p.doc.id),
        });
      }
    }

    const candidateDocs = Array.from(
      new Set(
        evaluations.flatMap((ev) => [...ev.policyDocIds, ...ev.supportingDocIds, ...ev.exceptionDocIds])
      )
    );
    const candidateParsed = candidateDocs.map((id) => parsedMap.get(id)!).filter(Boolean);
    const targetMask = (1 << obligations.length) - 1;
    const coversMask = candidateParsed.map((p) => {
      let mask = 0;
      for (let bit = 0; bit < obligations.length; bit++) {
        if (obligations[bit].check(p)) {
          mask |= 1 << bit;
        }
      }
      return mask;
    });
    const prio = candidateParsed.map((p) => p.facts.length + p.requirements.length + p.exceptions.length);

    const optResult = findExactMinSubset(
      candidateParsed.map((_, i) => i),
      coversMask,
      targetMask,
      MAX_EVIDENCE_IDS,
      candidateDocs,
      prio
    );

    if (optResult) {
      selectedEvidence = optResult.subset;
      totalSubsetsEvaluated = optResult.evaluatedCount;
    } else {
      // Cannot prove all obligations within MAX_EVIDENCE_IDS = 5!
      // Enforce the 5-document cap strictly and fall back to insufficient_info rather than exceeding 5 or guessing.
      decision = 'insufficient_info';
      missingInformation.push(
        `Proof requires more than the maximum allowed ${MAX_EVIDENCE_IDS} distinct documents.`
      );
      selectedEvidence = candidateDocs.slice(0, MAX_EVIDENCE_IDS);
    }
  }

  // Deterministic ordering of evidence IDs (preserve input document order for clean readability)
  const docOrder = new Map(request.documents.map((d, idx) => [d.id, idx]));
  selectedEvidence = Array.from(new Set(selectedEvidence)).sort(
    (a, b) => (docOrder.get(a) ?? 999) - (docOrder.get(b) ?? 999)
  );

  return buildDetails({
    request,
    startTime,
    decision,
    evidence: selectedEvidence,
    parsedList,
    requirementEvaluations: evaluations,
    missingInformation,
    unresolvedConflicts,
    targetDrive: questionDrive,
    targetStudent: effectiveStudent,
    evaluatedSubsetsCount: totalSubsetsEvaluated,
    asOfDate: effectiveAsOfDate,
  });
}

function locateVerbatimPassage(
  content: string,
  candidate?: string
): { quote: string; charStart: number; charEnd: number; lineNumber: number } {
  const safeContent = content || '';
  if (candidate && candidate.trim().length > 0) {
    const exactIdx = safeContent.indexOf(candidate);
    if (exactIdx >= 0) {
      const lineNumber = safeContent.slice(0, exactIdx).split('\n').length;
      return {
        quote: safeContent.slice(exactIdx, exactIdx + candidate.length),
        charStart: exactIdx,
        charEnd: exactIdx + candidate.length,
        lineNumber,
      };
    }
    const lowerIdx = safeContent.toLowerCase().indexOf(candidate.toLowerCase());
    if (lowerIdx >= 0) {
      const lineNumber = safeContent.slice(0, lowerIdx).split('\n').length;
      return {
        quote: safeContent.slice(lowerIdx, lowerIdx + candidate.length),
        charStart: lowerIdx,
        charEnd: lowerIdx + candidate.length,
        lineNumber,
      };
    }
  }
  const fallback = safeContent.slice(0, Math.min(safeContent.length, 220));
  return {
    quote: fallback,
    charStart: 0,
    charEnd: fallback.length,
    lineNumber: 1,
  };
}

function toVerdictLabel(decision: DecisionType): 'ELIGIBLE' | 'NOT ELIGIBLE' | 'INSUFFICIENT EVIDENCE' {
  if (decision === 'eligible') return 'ELIGIBLE';
  if (decision === 'ineligible') return 'NOT ELIGIBLE';
  return 'INSUFFICIENT EVIDENCE';
}

function buildDetails(params: {
  request: ContextWarRequest;
  startTime: number;
  decision: DecisionType;
  evidence: string[];
  parsedList: ParsedDoc[];
  requirementEvaluations: RequirementEvaluation[];
  missingInformation: string[];
  unresolvedConflicts: InvestigationDetails['unresolvedConflicts'];
  targetDrive?: string;
  targetStudent?: string;
  evaluatedSubsetsCount: number;
  asOfDate?: string;
}): InvestigationDetails {
  const {
    request,
    startTime,
    decision,
    evidence,
    parsedList,
    requirementEvaluations,
    missingInformation,
    unresolvedConflicts,
    targetDrive,
    targetStudent,
    evaluatedSubsetsCount,
    asOfDate = request.as_of_date && /^\d{4}-\d{2}-\d{2}$/.test(request.as_of_date)
      ? request.as_of_date
      : new Date().toISOString().slice(0, 10),
  } = params;

  const selectedSet = new Set(evidence);
  const validIds = new Set(request.documents.map((d) => d.id));
  const validation = validateDecisionOutput(
    { case_id: request.case_id, decision, evidence },
    validIds,
    request.case_id
  );
  const verdictLabel = toVerdictLabel(decision);

  const conflictDocSet = new Set(unresolvedConflicts.flatMap((c) => c.docIds));

  const documentAnalyses: DocumentAnalysis[] = parsedList.map((p) => {
    const isSup = p.explicitlySuperseded || p.supersededBy.size > 0;
    const status: DocumentAnalysis['status'] =
      p.authorityTier === 'unofficial'
        ? 'unofficial'
        : p.isDraft
        ? 'draft'
        : isSup
        ? 'superseded'
        : 'final';

    let effectiveStatus: DocumentAnalysis['effectiveStatus'] = 'active';
    if (p.authorityTier === 'unofficial') effectiveStatus = 'unofficial';
    else if (p.isDraft) effectiveStatus = 'draft';
    else if (isSup) effectiveStatus = 'superseded';

    let roleInDecision: DocumentAnalysis['roleInDecision'] = 'redundant_excluded';
    let reason = 'Not required for minimal proof set.';

    if (selectedSet.has(p.doc.id)) {
      roleInDecision = 'selected_evidence';
      if (p.isPolicy) {
        reason = 'Active final policy establishing mandatory placement requirements.';
      } else if (p.isException) {
        reason = 'Official policy exception modifying base eligibility threshold.';
      } else if (p.corrects.length > 0) {
        reason = `Authoritative official correction superseding ${p.corrects.join(', ')}.`;
      } else {
        reason = 'Verified authoritative student record proving requirement evaluation.';
      }
    } else if (p.authorityTier === 'unofficial') {
      roleInDecision = 'unofficial_ignored';
      reason = 'Unofficial or informal message cannot establish verified facts or override policy.';
    } else if (p.isDraft) {
      roleInDecision = 'draft_excluded';
      reason =
        p.supersededBy.size > 0
          ? `Draft policy superseded by final policy (${Array.from(p.supersededBy).join(', ')}).`
          : 'Unapproved draft policy does not hold binding authority.';
    } else if (isSup) {
      roleInDecision = 'superseded';
      if (p.validUntil && p.validUntil < asOfDate) {
        reason = `Expired on ${p.validUntil} (evaluated as of ${asOfDate}).`;
      } else if (p.effectiveFrom && p.effectiveFrom > asOfDate) {
        reason = `Not yet effective until ${p.effectiveFrom} (evaluated as of ${asOfDate}).`;
      } else {
        reason =
          p.supersededBy.size > 0
            ? `Superseded by ${Array.from(p.supersededBy).join(', ')}.`
            : 'Explicitly marked superseded/revoked.';
      }
    } else if (conflictDocSet.has(p.doc.id)) {
      roleInDecision = 'conflict_participant';
      reason = 'Participant in equal-authority conflict.';
    } else if (
      (targetDrive && p.driveScope && p.driveScope !== targetDrive) ||
      (targetStudent && p.studentScope && p.studentScope !== targetStudent) ||
      (p.requirements.length === 0 && p.facts.length === 0 && p.exceptions.length === 0)
    ) {
      roleInDecision = 'unrelated_excluded';
      effectiveStatus = 'excluded_unrelated';
      reason = 'Unrelated to the requested student or placement drive scope.';
    }

    const isControllingPolicy =
      p.isPolicy &&
      p.requirements.length > 0 &&
      p.authorityTier === 'official' &&
      !p.isDraft &&
      !isSup &&
      effectiveStatus === 'active';

    return {
      id: p.doc.id,
      type: p.doc.type,
      authority: p.doc.authority,
      authorityTier: p.authorityTier,
      status,
      effectiveStatus,
      isSuperseded: isSup,
      isControllingPolicy,
      supersededBy: Array.from(p.supersededBy),
      supersedes: p.supersedes,
      corrects: p.corrects,
      date: p.doc.date,
      effectiveFrom: p.effectiveFrom,
      validUntil: p.validUntil,
      driveScope: p.driveScope,
      studentScope: p.studentScope,
      originalContent: p.doc.content,
      extractedRequirements: p.requirements,
      extractedFacts: p.facts,
      extractedExceptions: p.exceptions,
      injectionDetected: p.injectionDetected,
      ignoredSegments: p.ignoredSegments,
      roleInDecision,
      reason,
    };
  });

  const controllingPolicyIds = documentAnalyses
    .filter((a) => a.isControllingPolicy)
    .map((a) => a.id);

  const documentRegistry: CanonicalDocumentEntry[] = documentAnalyses.map((a) => ({
    id: a.id,
    type: a.type,
    authority: a.authority,
    authorityTier: a.authorityTier,
    status: a.status,
    effectiveStatus: a.effectiveStatus,
    isSuperseded: a.isSuperseded,
    isSelectedEvidence: selectedSet.has(a.id),
    isControllingPolicy: a.isControllingPolicy,
    supersedes: [...a.supersedes],
    supersededBy: [...a.supersededBy],
    corrects: [...a.corrects],
    date: a.date,
    effectiveFrom: a.effectiveFrom,
    validUntil: a.validUntil,
    driveScope: a.driveScope,
    studentScope: a.studentScope,
    originalContent: a.originalContent,
    roleInDecision: a.roleInDecision,
    reason: a.reason,
  }));

  const supersededRecords: SupersededRecordSummary[] = documentAnalyses
    .filter((a) => !selectedSet.has(a.id) && a.isSuperseded)
    .map((a) => ({
      docId: a.id,
      status: a.effectiveStatus === 'draft' ? ('draft' as const) : ('superseded' as const),
      supersededBy: [...a.supersededBy],
      reason: a.reason,
    }));

  const analysisMap = new Map(documentAnalyses.map((a) => [a.id, a]));

  const evidenceJustifications = evidence.map((id) => {
    const analysis = analysisMap.get(id);
    const role = analysis?.extractedRequirements.length
      ? 'Applicable Policy'
      : analysis?.extractedExceptions.length
      ? 'Official Exception'
      : analysis?.corrects.length
      ? 'Official Correction'
      : analysis?.roleInDecision === 'conflict_participant'
      ? 'Conflicting Record'
      : 'Verified Record';
    return {
      docId: id,
      role,
      necessity: analysis?.reason ?? 'Required for proof completeness.',
    };
  });

  // Verbatim citation-level traceability: every quote is guaranteed a literal substring of original doc.content
  const citedPassages: CitedPassage[] = [];
  for (const id of evidence) {
    const a = analysisMap.get(id);
    if (!a) continue;
    let addedForDoc = 0;
    for (const f of a.extractedFacts) {
      const loc = locateVerbatimPassage(a.originalContent, f.rawSnippet);
      citedPassages.push({
        docId: id,
        claim: `Student fact: ${f.label} = ${String(f.value)}`,
        quote: loc.quote,
        charStart: loc.charStart,
        charEnd: loc.charEnd,
        lineNumber: loc.lineNumber,
      });
      addedForDoc++;
    }
    for (const ex of a.extractedExceptions) {
      const loc = locateVerbatimPassage(a.originalContent, ex.rawSnippet);
      citedPassages.push({
        docId: id,
        claim: `Exception: ${ex.key} ${ex.waivesRequirement ? 'waived' : `relaxed to ${String(ex.relaxedValue)}`}`,
        quote: loc.quote,
        charStart: loc.charStart,
        charEnd: loc.charEnd,
        lineNumber: loc.lineNumber,
      });
      addedForDoc++;
    }
    if (addedForDoc === 0) {
      const loc = locateVerbatimPassage(a.originalContent);
      const claim = a.extractedRequirements.length > 0
        ? `Policy criteria: ${a.extractedRequirements.map((r) => `${r.label} (${formatRequirementTarget(r.op, r.targetValue)})`).join('; ')}`
        : a.reason;
      citedPassages.push({
        docId: id,
        claim,
        quote: loc.quote,
        charStart: loc.charStart,
        charEnd: loc.charEnd,
        lineNumber: loc.lineNumber,
      });
    }
  }

  // Document-to-document comparison pairs for supersession, corrections, draft replacements, and conflicts
  const documentComparisons: DocumentComparisonPair[] = [];
  const seenPairs = new Set<string>();
  const pushPair = (pair: DocumentComparisonPair) => {
    const key = `${pair.fromDocId}->${pair.toDocId}:${pair.relationship}`;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    documentComparisons.push(pair);
  };

  for (const a of documentAnalyses) {
    for (const targetId of a.supersedes) {
      const target = analysisMap.get(targetId);
      if (!target) continue;
      const isCorrection = a.corrects.includes(targetId);
      pushPair({
        fromDocId: targetId,
        toDocId: a.id,
        relationship: isCorrection ? 'corrects' : 'supersedes',
        summary: isCorrection
          ? `${a.id} issues an official correction superseding ${targetId}.`
          : `${a.id} explicitly supersedes ${targetId}.`,
        fromSnippet: target.originalContent,
        toSnippet: a.originalContent,
      });
    }
    if (a.effectiveStatus === 'draft') {
      for (const finId of a.supersededBy) {
        const fin = analysisMap.get(finId);
        if (!fin) continue;
        pushPair({
          fromDocId: a.id,
          toDocId: finId,
          relationship: 'replaces_draft',
          summary: `Final policy ${finId} supersedes unapproved draft ${a.id}.`,
          fromSnippet: a.originalContent,
          toSnippet: fin.originalContent,
        });
      }
    }
  }

  for (const conflict of unresolvedConflicts) {
    if (conflict.docIds.length >= 2) {
      for (let i = 0; i < conflict.docIds.length - 1; i++) {
        const dA = analysisMap.get(conflict.docIds[i]);
        const dB = analysisMap.get(conflict.docIds[i + 1]);
        if (!dA || !dB) continue;
        pushPair({
          fromDocId: dA.id,
          toDocId: dB.id,
          relationship: 'conflicts',
          summary: conflict.description,
          fromSnippet: dA.originalContent,
          toSnippet: dB.originalContent,
        });
      }
    }
  }

  const excludedDocuments = documentAnalyses
    .filter((a) => !selectedSet.has(a.id))
    .map((a) => ({
      docId: a.id,
      reason: a.reason,
      status: a.status,
      isSuperseded: a.isSuperseded,
      supersededBy: [...a.supersededBy],
      category:
        a.roleInDecision === 'superseded'
          ? ('superseded' as const)
          : a.roleInDecision === 'draft_excluded'
          ? ('draft' as const)
          : a.roleInDecision === 'unofficial_ignored'
          ? ('unofficial' as const)
          : a.roleInDecision === 'unrelated_excluded'
          ? ('unrelated' as const)
          : ('redundant' as const),
    }));

  // Chronological timeline summary
  const timelineSummary = [...documentAnalyses]
    .filter(
      (d) =>
        d.extractedRequirements.length > 0 ||
        d.extractedExceptions.length > 0 ||
        d.corrects.length > 0 ||
        d.supersedes.length > 0 ||
        d.supersededBy.length > 0 ||
        d.date ||
        selectedSet.has(d.id)
    )
    .sort((a, b) => {
      const da = a.date ? Date.parse(a.date) : NaN;
      const db = b.date ? Date.parse(b.date) : NaN;
      if (!Number.isNaN(da) && !Number.isNaN(db)) return da - db;
      if (!Number.isNaN(da)) return -1;
      if (!Number.isNaN(db)) return 1;
      return 0;
    })
    .map((d, idx) => ({
      order: idx + 1,
      docId: d.id,
      dateLabel: d.date
        ? d.date
        : d.effectiveFrom
        ? `From ${d.effectiveFrom}`
        : d.validUntil
        ? `Until ${d.validUntil}`
        : `Seq #${idx + 1}`,
      statusLabel: selectedSet.has(d.id)
        ? 'Cited Authority'
        : d.effectiveStatus === 'superseded'
        ? 'Superseded'
        : d.effectiveStatus === 'draft'
        ? 'Draft Excluded'
        : d.effectiveStatus === 'unofficial'
        ? 'Unofficial Ignored'
        : 'Out of Proof Set',
      summary: d.reason,
    }));

  const controllingDocuments = evidenceJustifications.map((j) => {
    const a = analysisMap.get(j.docId);
    const passage = citedPassages.find((p) => p.docId === j.docId);
    return {
      docId: j.docId,
      role: j.role,
      authorityTier: a?.authorityTier,
      status: a?.status,
      docType: a?.type,
      authorityRationale: a
        ? `${a.authorityTier} ${a.status} ${a.type.replace(/_/g, ' ')}${a.date ? ` (${a.date})` : ''} — ${j.necessity}`
        : j.necessity,
      quote: passage?.quote ?? a?.originalContent.slice(0, 220) ?? '',
      charStart: passage?.charStart ?? 0,
      charEnd: passage?.charEnd ?? 0,
      lineNumber: passage?.lineNumber ?? 1,
    };
  });

  const rejectedDocuments = excludedDocuments
    .filter((ex) => ex.category !== 'unrelated' || documentAnalyses.find((a) => a.id === ex.docId)?.injectionDetected)
    .map((ex) => {
      const a = analysisMap.get(ex.docId);
      const isConflict = a?.roleInDecision === 'conflict_participant';
      return {
        docId: ex.docId,
        category: isConflict ? ('conflict' as const) : ex.category,
        status: a?.status,
        isSuperseded: a?.isSuperseded,
        supersededBy: a ? [...a.supersededBy] : [],
        reason: ex.reason,
        quote: a?.originalContent.slice(0, 200) ?? '',
      };
    });

  const uncertaintyNotes: string[] = [
    ...missingInformation,
    ...unresolvedConflicts.map((c) => `${c.subject}: ${c.description}`),
  ];
  if (documentAnalyses.some((a) => a.injectionDetected)) {
    const injectedIds = documentAnalyses.filter((a) => a.injectionDetected).map((a) => a.id).join(', ');
    uncertaintyNotes.push(`Prompt-injection text inside ${injectedIds} was quarantined and excluded from rule/fact extraction.`);
  }

  const executiveSummary =
    decision === 'eligible'
      ? `Verdict is ELIGIBLE as of ${asOfDate}. Every mandatory requirement in the controlling official policy is satisfied using the minimal proof set [${evidence.join(', ')}] (${evidence.length} of ${documentAnalyses.length} submitted documents).`
      : decision === 'ineligible'
      ? `Verdict is NOT ELIGIBLE as of ${asOfDate}. At least one mandatory policy requirement is definitively violated, proven minimally by [${evidence.join(', ')}].`
      : `Verdict is INSUFFICIENT EVIDENCE as of ${asOfDate}. ${
          unresolvedConflicts.length > 0
            ? 'An unresolved equal-authority contradiction prevents a safe determination.'
            : 'Mandatory policy or student record evidence is missing, ambiguous, or exceeds the 5-document proof bound.'
        } Minimal cited context: [${evidence.join(', ')}].`;

  const decisionReport: DecisionReportSummary = {
    verdictLabel,
    executiveSummary,
    controllingDocuments,
    rejectedDocuments,
    timelineSummary,
    uncertaintyNotes,
    deterministicGuarantee:
      'Decision and cited evidence IDs are computed strictly by deterministic authority precedence and exact combinatorial minimization (k <= 5). Optional LLM output can never override or alter the verdict.',
  };

  const processingTimeMs = Math.max(0.1, Number((performance.now() - startTime).toFixed(2)));

  return {
    caseId: request.case_id,
    question: request.question,
    decision,
    verdictLabel,
    asOfDate,
    evidence,
    processingTimeMs,
    targetDrive,
    targetStudent,
    controllingPolicyIds,
    documentRegistry,
    supersededRecords,
    documentAnalyses,
    requirementEvaluations,
    evidenceJustifications,
    citedPassages,
    documentComparisons,
    decisionReport,
    excludedDocuments,
    missingInformation,
    unresolvedConflicts,
    proofValidation: {
      passed: validation.valid,
      subsetSize: evidence.length,
      candidateSubsetsEvaluated: evaluatedSubsetsCount,
      checks: [
        `Evidence count ${evidence.length} <= ${MAX_EVIDENCE_IDS} maximum`,
        'Zero duplicate document IDs',
        'All cited IDs verified in submitted collection',
        'All cited passages verified verbatim against source text',
        validation.valid ? 'Proof completeness verified' : `Validation failed: ${validation.errors.join('; ')}`,
      ],
    },
  };
}

export function runContextWarDecisionOnly(request: ContextWarRequest): ContextWarResponse {
  const details = evaluateContextWar(request);
  return {
    case_id: details.caseId,
    decision: details.decision,
    evidence: details.evidence,
  };
}
