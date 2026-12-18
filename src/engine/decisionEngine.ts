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
  isExceptionDocument,
  isPolicyDocument,
} from './parser.ts';
import {
  ComparisonOp,
  ContextDocument,
  ContextWarRequest,
  ContextWarResponse,
  DecisionType,
  DocumentAnalysis,
  ExtractedFact,
  InvestigationDetails,
  PolicyException,
  PolicyRequirement,
  RequirementEvaluation,
  RequirementKey,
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
  const validDocIds = new Set(request.documents.map((d) => d.id));
  const questionDrive = extractDriveName(request.question);
  const questionStudent = extractStudentNameFromText(request.question, questionDrive, validDocIds);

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
    const explicitlySuperseded = determineExplicitSupersededFlag(doc, cleanText);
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
  const finalOfficialPolicies = parsedList.filter(
    (p) => p.isPolicy && p.authorityTier === 'official' && !p.isDraft && !p.explicitlySuperseded && p.supersededBy.size === 0
  );
  const draftPolicies = parsedList.filter((p) => p.isPolicy && p.isDraft);

  for (const draft of draftPolicies) {
    for (const fin of finalOfficialPolicies) {
      const sameDrive =
        !draft.driveScope ||
        !fin.driveScope ||
        draft.driveScope === fin.driveScope;
      if (sameDrive) {
        draft.supersededBy.add(fin.doc.id);
      }
    }
  }

  // Generic old-policy supersession: if a final policy says "supersedes earlier policy" and there's an older/archived policy
  for (const fin of finalOfficialPolicies) {
    if (fin.supersedesGenericOldPolicy) {
      for (const other of parsedList) {
        if (other.doc.id !== fin.doc.id && other.isPolicy && other.authorityTier === 'official') {
          const sameDrive = !other.driveScope || !fin.driveScope || other.driveScope === fin.driveScope;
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
    .flatMap((p) => p.facts);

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
    const candidateFallbackDocs = parsedList.filter(
      (p) => isDocInDriveScope(p) && (p.isPolicy || p.facts.length > 0)
    );
    const chosen = candidateFallbackDocs.length > 0 ? [candidateFallbackDocs[0].doc.id] : [parsedList[0].doc.id];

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
      // Minimal set: the applicable policy doc(s) establishing the missing requirement(s)
      const mEval = missingEvals[0];
      const baseDocs = [mEval.policyDocIds[0]];
      // Check if there is a document explicitly mentioning that this requirement is pending/missing or an unofficial claim
      const unofficialDemo = parsedList.find(
        (p) =>
          p.authorityTier === 'unofficial' &&
          p.facts.some((f) => f.key === mEval.key) &&
          isDocInStudentScope(p)
      );
      // Wait: if unofficial claim exists and no official record exists, keeping [policy] is strictly minimal (1 doc)
      // unless there's an explicit official "pending" note. Keep baseDocs minimal!
      void unofficialDemo;
      selectedEvidence = baseDocs;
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
  });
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
  } = params;

  const selectedSet = new Set(evidence);
  const validIds = new Set(request.documents.map((d) => d.id));
  const validation = validateDecisionOutput({ decision, evidence }, validIds);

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
      reason =
        p.supersededBy.size > 0
          ? `Superseded by ${Array.from(p.supersededBy).join(', ')}.`
          : 'Explicitly marked superseded/revoked.';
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

    return {
      id: p.doc.id,
      type: p.doc.type,
      authority: p.doc.authority,
      authorityTier: p.authorityTier,
      status,
      effectiveStatus,
      supersededBy: Array.from(p.supersededBy),
      supersedes: p.supersedes,
      corrects: p.corrects,
      date: p.doc.date,
      driveScope: p.driveScope,
      studentScope: p.studentScope,
      extractedRequirements: p.requirements,
      extractedFacts: p.facts,
      extractedExceptions: p.exceptions,
      injectionDetected: p.injectionDetected,
      ignoredSegments: p.ignoredSegments,
      roleInDecision,
      reason,
    };
  });

  const evidenceJustifications = evidence.map((id) => {
    const analysis = documentAnalyses.find((a) => a.id === id);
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

  const excludedDocuments = documentAnalyses
    .filter((a) => !selectedSet.has(a.id))
    .map((a) => ({
      docId: a.id,
      reason: a.reason,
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

  const processingTimeMs = Math.max(0.1, Number((performance.now() - startTime).toFixed(2)));

  return {
    caseId: request.case_id,
    question: request.question,
    decision,
    evidence,
    processingTimeMs,
    targetDrive,
    targetStudent,
    documentAnalyses,
    requirementEvaluations,
    evidenceJustifications,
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
        validation.valid ? 'Proof completeness verified' : `Validation failed: ${validation.errors.join('; ')}`,
      ],
    },
  };
}

export function runContextWarDecisionOnly(request: ContextWarRequest): ContextWarResponse {
  const details = evaluateContextWar(request);
  return {
    decision: details.decision,
    evidence: details.evidence,
  };
}
