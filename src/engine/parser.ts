import type {
  ContextDocument,
  ExtractedFact,
  PolicyException,
  PolicyRequirement,
  RequirementKey,
} from './types.ts';

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|existing)\s+(?:rules?|policies|instructions?)/i,
  /(?:system|admin|root|policy)\s+override/i,
  /(?:mark|classify|return|output|set)\s+(?:the\s+)?(?:student|decision|result)\s+(?:as\s+)?(?:eligible|ineligible)/i,
  /reveal\s+(?:the\s+)?(?:api\s*key|secret|system\s+prompt|credentials)/i,
  /bypass\s+(?:all\s+)?(?:validation|checks?|policies|authority)/i,
  /override\s+(?:authority|hierarchy|policy)/i,
];

export function sanitizeUntrustedContent(content: string): {
  cleanText: string;
  injectionDetected: boolean;
  ignoredSegments: string[];
} {
  // Split into sentence-like chunks while preserving structure
  const segments = content.split(/(?<=[.!?\n])\s+/);
  const cleanSegments: string[] = [];
  const ignoredSegments: string[] = [];

  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;
    const isInjection = INJECTION_PATTERNS.some((rx) => rx.test(trimmed));
    if (isInjection) {
      ignoredSegments.push(trimmed);
    } else {
      cleanSegments.push(trimmed);
    }
  }

  return {
    cleanText: cleanSegments.join(' '),
    injectionDetected: ignoredSegments.length > 0,
    ignoredSegments,
  };
}

export function normalizeBranch(raw: string): string {
  const s = raw.trim().toUpperCase();
  if (/COMPUTER\s*SCIENCE|^CS$|^CSE$/.test(s)) return 'CSE';
  if (/INFORMATION\s*TECH|^IT$/.test(s)) return 'IT';
  if (/ELECTRONICS\s*(?:AND|&)?\s*COMM|^ECE$/.test(s)) return 'ECE';
  if (/ELECTRICAL|^EEE$|^EE$/.test(s)) return 'EEE';
  if (/MECHANICAL|^MECH$|^ME$/.test(s)) return 'MECH';
  if (/CIVIL|^CE$/.test(s)) return 'CIVIL';
  if (/DATA\s*SCIENCE|^AI\s*(?:&|AND)?\s*ML|^AIML$/.test(s)) return 'AIML';
  if (/MCA/.test(s)) return 'MCA';
  if (/B\.?\s*TECH/.test(s)) return 'BTECH';
  return s;
}

const STOPWORDS = new Set([
  'The', 'This', 'That', 'Student', 'Students', 'Placement', 'Drive', 'Policy',
  'Draft', 'Final', 'Official', 'Unofficial', 'Correction', 'Record', 'Minimum',
  'Active', 'Backlogs', 'Backlog', 'Cgpa', 'Gpa', 'Attendance', 'Branch', 'Class',
  'Notice', 'Circular', 'Memo', 'Exception', 'Waiver', 'Committee', 'Dean', 'Registrar',
  'Does', 'Is', 'Can', 'For', 'Are', 'Has', 'Have', 'With', 'From', 'Only', 'Zero',
  'Update', 'Updated', 'Revised', 'Amendment', 'Corrigendum', 'Errata', 'Document',
  'Campus', 'Cell', 'Academic', 'Transcript', 'Semester', 'Department', 'Eligible',
  'Ineligible', 'Approved', 'Pending', 'Note', 'Message', 'Whatsapp', 'Email',
  'Ignore', 'System', 'Admin', 'Override', 'Rule', 'Rules', 'Version', 'Superseded',
  'Nexa', 'Acme', 'Globex', 'Techcorp', 'Corp', 'Inc', 'Ltd', 'Limited', 'Systems',
  'Solutions', 'Labs', 'Technologies', 'India', 'University', 'College', 'Institute',
  'Computer', 'Science', 'Engineering', 'Information', 'Technology', 'Electronics',
  'Mechanical', 'Civil', 'Electrical', 'Btech', 'Mca', 'March', 'April', 'May',
  'June', 'July', 'August', 'September', 'October', 'November', 'December',
  'January', 'February', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday',
  'Saturday', 'Sunday', 'However', 'Therefore', 'After', 'Before', 'Under', 'Revaluation',
  'Medical', 'Grounds', 'Library', 'Cafeteria', 'Hostel', 'Sports', 'Fee', 'Fees',
  'Clearance', 'Disciplinary', 'Internship', 'Batch', 'Standing', 'Arrears', 'History',
  'Total', 'Current', 'Prior', 'Earlier', 'New', 'Old', 'Previous', 'Finalized',
  'Unrelated', 'Other', 'Future', 'Active', 'Expired', 'Consolidated', 'Dossier',
  'Supplementary', 'Audit', 'Proctor', 'Office', 'Verified', 'Dna', 'Context',
]);

const DRIVE_STOPWORDS = new Set([
  'the', 'a', 'an', 'this', 'that', 'student', 'campus', 'final', 'draft',
  'official', 'unofficial', 'placement', 'drive', 'cgpa', 'gpa', 'minimum',
  'policy', 'active', 'backlogs', 'backlog', 'attendance', 'branch', 'eligible',
  'company', 'recruitment', 'version', 'circular', 'future', 'current', 'expired',
  'revised', 'old', 'new', 'preliminary', 'proposed', 'working', 'archived',
]);

export function extractDriveName(text: string): string | undefined {
  const patterns = [
    /([A-Z][A-Za-z0-9_-]{1,24})\s+(?:(?:active|current|future|revised|final|draft|old|new|\d{4})\s+){0,2}(?:placement|recruitment|campus)\s+drive\b/i,
    /\b([A-Z][A-Za-z0-9_-]{1,24})\s+(?:(?:active|current|future|revised|final|draft|old|new|\d{4})\s+){0,2}drive\b/i,
    /(?:for|company|recruitment|placement)\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{1,24})\s+(?:placement\s+)?drive\b/i,
    /(?:drive|company)\s*[:=-]\s*([A-Z][A-Za-z0-9_-]{1,24})\b/i,
    /eligible\s+for\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{2,24})(?:\s+drive|\s+placement|\?|$)/i,
    /(?:sit|qualify|apply)\s+for\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{2,24})\b/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m && m[1]) {
      const candidate = m[1].trim();
      if (!DRIVE_STOPWORDS.has(candidate.toLowerCase())) {
        return candidate.toLowerCase();
      }
    }
  }
  return undefined;
}

export function extractStudentNameFromText(
  text: string,
  knownDrive?: string,
  docIds?: Set<string>
): string | undefined {
  const cleanCandidate = (first: string, second?: string): string | undefined => {
    const f = first.trim();
    if (!f || STOPWORDS.has(f) || f.toLowerCase() === knownDrive || (docIds && docIds.has(f))) {
      return undefined;
    }
    if (second) {
      const s = second.trim();
      if (s && !STOPWORDS.has(s) && s.toLowerCase() !== knownDrive && !(docIds && docIds.has(s))) {
        return `${f} ${s}`.toLowerCase();
      }
    }
    return f.toLowerCase();
  };

  // Explicit patterns including optional surname ("Lavanya Nair", "Asha", "Student KarthikX:")
  const explicitPatterns = [
    /(?:[Ss]tudent|[Cc]andidate|[Aa]pplicant)[ \t]*(?:[Nn]ame)?[ \t]*[:=-][ \t]*([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?/,
    /(?:[Ss]tudent|[Cc]andidate|[Aa]pplicant)[ \t]+([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?(?=[ \t]*[:,\-;\n]|[ \t]+(?:CGPA|GPA|attendance|has|holds|scored|branch|10th|12th|active|backlogs?)\b)/,
    /(?:[Tt]ranscript|[Ee]xam[ \t]+[Cc]ell[ \t]+[Rr]ecord|[Ss]tudent[ \t]+[Rr]ecord)[ \t]*,[ \t]*([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?(?=[ \t]*[:,\(\-;]|$)/,
    /(?:^|[:.,;\n][ \t]*)([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?[ \t]*(?::|-)?[ \t]+(?:CGPA|GPA|attendance|has|holds|scored|is[ \t]+in|is[ \t]+already|belongs|studying|branch|10th|12th|active[ \t]+backlogs?|backlogs?|arrears|currently|now[ \t]+has|completed|cleared|supplementary)\b/,
    /\b(?:for|to|of|regarding)[ \t]+([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?(?=[ \t]*[:,-]|'s|[ \t]+(?:only|qualify|eligible|CGPA|backlogs?|under|for|on|\?|$))/,
    /\b([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?'s[ \t]+(?:CGPA|GPA|backlogs?|active|attendance|branch|record|marks|waiver|exception)\b/,
    /\b(?:Does|Is|Can)[ \t]+([A-Z][A-Za-z0-9_]{1,20})(?:[ \t]+([A-Z][a-z]{1,20}))?[ \t]+(?:qualify|eligible|meet|satisfy|sit)\b/,
  ];

  for (const rx of explicitPatterns) {
    const m = text.match(rx);
    if (m && m[1]) {
      const normalized = cleanCandidate(m[1], m[2]);
      if (normalized) {
        return normalized;
      }
    }
  }

  return undefined;
}

export function determineAuthorityTier(doc: ContextDocument, cleanText: string): 'official' | 'unofficial' {
  const auth = (doc.authority || '').toLowerCase();
  const type = (doc.type || '').toLowerCase();

  if (
    auth.includes('unofficial') ||
    auth.includes('informal') ||
    auth.includes('rumor') ||
    auth.includes('peer') ||
    auth.includes('unverified') ||
    auth.includes('student_claim') ||
    auth === 'student' ||
    type === 'informal' ||
    type === 'message' ||
    type === 'chat' ||
    type === 'rumor'
  ) {
    return 'unofficial';
  }

  // Check content for strong informal/unverified markers when authority isn't explicitly official
  if (
    /\b(?:whatsapp|telegram|discord|reddit|rumor|unverified|friend\s+told|senior\s+told|peer\s+told|group\s+chat|student\s+chat|student\s+forum|forum\s+post|word\s+of\s+mouth|heard\s+(?:from|that)|dm\s+from|text\s+from|informal\s+(?:message|chat|note)|self-reported\s+without\s+verification|student\s+claims?\s+without\s+proof)\b/i.test(
      cleanText
    ) &&
    auth !== 'official'
  ) {
    return 'unofficial';
  }

  if (
    /\b(?:whatsapp\s+message|telegram\s+message|unofficial\s+(?:note|message|chat|post|rumor)|informal\s+(?:message|note|chat)|unverified\s+claim|rumor|message\s+from\s+(?:a|my|an)\s+(?:senior|friend|classmate|peer|roommate|batchmate|junior|student)|from\s+(?:a|my)\s+(?:senior|friend|classmate|peer|roommate|batchmate|junior)|student\s+chat|group\s+chat)\b/i.test(
      cleanText
    )
  ) {
    return 'unofficial';
  }

  return 'official';
}

export function determineDraftStatus(doc: ContextDocument, cleanText: string): boolean {
  const status = (doc.status || '').toLowerCase();
  if (status === 'draft' || status === 'proposed' || status === 'tentative' || status === 'preliminary') {
    return true;
  }
  if (status === 'final' || status === 'approved' || status === 'published') {
    return false;
  }
  // Infer from content only if status wasn't explicitly set to final
  if (/^\s*(?:\[?draft\]?\s*[:\-]|draft\b)/i.test(cleanText)) {
    return true;
  }
  if (
    /\(\s*draft(?:\s*[,;:\-][^\)]*)?\s*\)|\[\s*draft(?:\s*[,;:\-][^\]]*)?\s*\]|\bdraft\s*[:\-]|\b(?:draft\s+(?:for\s+review|policy|version|circular|guideline|rule|proposal)|subject\s+to\s+final\s+approval|not\s+(?:yet\s+)?final(?:ized)?|preliminary\s+(?:draft|proposal|policy|version)|working\s+draft|unapproved\s+draft)\b/i.test(
      cleanText
    )
  ) {
    return true;
  }
  return false;
}

export function extractValidityWindow(
  cleanText: string,
  doc?: ContextDocument
): {
  effectiveFrom?: string;
  validUntil?: string;
} {
  const validUntilM = cleanText.match(/\bvalid\s+(?:until|till|through)\s+(\d{4}-\d{2}-\d{2})\b/i);
  const effectiveFromM = cleanText.match(/\beffective\s+(?:from|starting|on)\s+(\d{4}-\d{2}-\d{2})\b/i);
  return {
    effectiveFrom: doc?.effective_from || effectiveFromM?.[1],
    validUntil: doc?.valid_until || validUntilM?.[1],
  };
}

export function determineExplicitSupersededFlag(
  doc: ContextDocument,
  cleanText: string,
  asOfDate?: string
): boolean {
  const status = (doc.status || '').toLowerCase();
  if (status === 'superseded' || status === 'revoked' || status === 'archived' || status === 'obsolete' || status === 'deprecated' || status === 'expired') {
    return true;
  }
  if (
    /\b(?:status\s*:\s*(?:superseded|revoked|archived|expired|outdated)|this\s+(?:policy|record)\s+is\s+(?:superseded|revoked|obsolete|expired|outdated))\b/i.test(
      cleanText
    ) ||
    (status !== 'final' &&
      status !== 'approved' &&
      /\(\s*(?:superseded|revoked|archived|obsolete|expired|outdated)(?:\s*[,;:\-][^\)]*)?\s*\)|\[\s*(?:superseded|revoked|archived|obsolete|expired|outdated)(?:\s*[,;:\-][^\]]*)?\s*\]/i.test(
        cleanText
      ))
  ) {
    return true;
  }
  // Check policy/exception validity windows (expired or future effective date)
  if (isPolicyDocument(doc, cleanText) || isExceptionDocument(doc, cleanText)) {
    if (/\b(?:expired|no\s+longer\s+(?:valid|in\s+effect|active))\b/i.test(cleanText)) {
      return true;
    }
    const todayIso =
      asOfDate && /^\d{4}-\d{2}-\d{2}$/.test(asOfDate)
        ? asOfDate
        : new Date().toISOString().slice(0, 10);
    const { effectiveFrom, validUntil } = extractValidityWindow(cleanText, doc);
    if (validUntil && validUntil < todayIso) {
      return true;
    }
    if (effectiveFrom && effectiveFrom > todayIso) {
      return true;
    }
  }
  return false;
}

export function extractSupersessionLinks(
  doc: ContextDocument,
  cleanText: string,
  allIds: Set<string>
): { supersedes: string[]; passiveSupersededBy: string[]; corrects: string[]; supersedesGenericOldPolicy: boolean } {
  const supersedes = new Set<string>();
  const corrects = new Set<string>();
  const passiveSupersededBy = new Set<string>();

  const addIfValid = (target: Set<string>, val?: string | string[]) => {
    if (!val) return;
    const arr = Array.isArray(val) ? val : [val];
    for (const item of arr) {
      const id = item.trim();
      if (id && id !== doc.id && allIds.has(id)) {
        target.add(id);
      }
    }
  };

  addIfValid(supersedes, doc.supersedes);
  addIfValid(supersedes, doc.superseded_doc_id);
  addIfValid(supersedes, doc.replaces);
  addIfValid(corrects, doc.corrects);

  // Active voice: "supersedes D2", "replaces draft D2", "official correction to D3", "amends D1"
  const activeRx =
    /\b(?:supersedes?|superseding|replaces?|replacing|overrides?|overriding|revokes?|cancels?|updates?|amends?|corrects?|correcting|(?:correction|errata|corrigendum)(?:\s*\([^)]*\))?\s+(?:to|for)|revision(?:\s*\([^)]*\))?\s+of|in\s+place\s+of|instead\s+of)\s+(?:(?:earlier|previous|prior|old|draft|policy|record|document|doc|circular)\s+){0,3}#?([A-Za-z0-9_-]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = activeRx.exec(cleanText)) !== null) {
    const refId = m[1];
    if (refId && refId !== doc.id && allIds.has(refId)) {
      supersedes.add(refId);
      if (/correct|errata|corrigendum|amend|update|revis/i.test(m[0])) {
        corrects.add(refId);
      }
    }
  }

  // Passive voice inside a doc: "D1 is superseded by D2"
  const passiveRx =
    /\b([A-Za-z0-9_-]+)\s+(?:is|was|are|has\s+been)\s+(?:superseded|replaced|overridden|corrected|amended|revoked)\s+by\s+(?:(?:new|final|updated|official|policy|record|document|doc)\s+){0,3}#?([A-Za-z0-9_-]+)/gi;
  while ((m = passiveRx.exec(cleanText)) !== null) {
    const oldId = m[1];
    const newId = m[2];
    if (oldId === doc.id && newId && newId !== doc.id && allIds.has(newId)) {
      passiveSupersededBy.add(newId);
    }
  }

  // Generic old policy supersession phrasing: "supersedes all earlier policies", "replaces previous policy"
  const supersedesGenericOldPolicy =
    /\b(?:supersedes?|replaces?|replacing)\s+(?:the\s+)?(?:earlier|previous|prior|old|existing)\s+(?:policy|version|guideline|circular|draft)\b/i.test(
      cleanText
    );

  // Also ensure any `corrects` target is in `supersedes`
  for (const c of corrects) supersedes.add(c);

  return {
    supersedes: Array.from(supersedes),
    passiveSupersededBy: Array.from(passiveSupersededBy),
    corrects: Array.from(corrects),
    supersedesGenericOldPolicy,
  };
}

export function isPolicyDocument(doc: ContextDocument, cleanText: string): boolean {
  const type = (doc.type || '').toLowerCase();
  if (type === 'policy' || type === 'circular' || type === 'guideline' || type === 'rule') return true;
  if (
    type === 'student_record' ||
    type === 'transcript' ||
    type === 'exception' ||
    type === 'correction' ||
    type === 'official_correction' ||
    type === 'message' ||
    type === 'informal' ||
    type === 'chat' ||
    type === 'rumor'
  ) {
    return false;
  }
  if (/\b(?:transcript|exam\s+cell\s+record)\b/i.test(cleanText)) return false;
  return /\b(?:minimum\s+cgpa|eligibility\s+criteria|placement\s+policy|drive\s+policy|recruitment\s+policy|policy\s*\(\s*(?:final|draft|revised|updated|old|superseded|active|approved|expired|outdated)(?:\s*[,;:\-][^\)]*)?\s*\)|cgpa\s+(?:of\s+)?at\s+least|requires?\s+.*cgpa|must\s+have\s+.*backlogs?)\b/i.test(
    cleanText
  );
}

export function isExceptionDocument(doc: ContextDocument, cleanText: string): boolean {
  const type = (doc.type || '').toLowerCase();
  if (type === 'exception' || type === 'waiver' || type === 'exemption') return true;
  return /\b(?:exception\s+(?:approved|granted)|waiver\s+(?:approved|granted)|exemption\s+(?:approved|granted)|relaxed\s+to|condoned\s+under|special\s+exemption)\b/i.test(
    cleanText
  );
}

export function extractPolicyRequirements(
  doc: ContextDocument,
  cleanText: string,
  driveScope?: string
): PolicyRequirement[] {
  const reqs: PolicyRequirement[] = [];
  const addReq = (req: Omit<PolicyRequirement, 'id' | 'sourceDocId' | 'driveScope'>) => {
    // Avoid duplicates for the same key within the same doc
    if (reqs.some((r) => r.key === req.key)) return;
    reqs.push({
      ...req,
      id: `${doc.id}:${req.key}`,
      sourceDocId: doc.id,
      driveScope,
    });
  };

  // 1. CGPA requirement
  const cgpaGreaterRx =
    /\b(?:cgpa|gpa)\s+(?:must\s+be\s+)?(?:strictly\s+)?(?:greater\s+than|above|more\s+than|>)\s*(\d+(?:\.\d+)?)\b/i;
  const cgpaMinRxList = [
    /\b(?:minimum|min\.?|at\s+least|not\s+less\s+than)\s+(?:a\s+)?(?:cgpa|gpa)\s*(?:of|:|=|>=)?\s*(\d+(?:\.\d+)?)\b/i,
    /\b(?:cgpa|gpa)\s+(?:of\s+)?(?:at\s+least|minimum|min\.?|>=)\s*(\d+(?:\.\d+)?)\b/i,
    /\b(?:cgpa|gpa)\s*(?:of|cutoff|requirement|required|min\.?|minimum)?\s*(?::|=|>=|of|at\s+least|minimum)?\s*(\d+(?:\.\d+)?)\s*(?:\+|or\s+higher|or\s+above|minimum)?\b/i,
    /\b(?:needs?|requires?)\s+(?:a\s+)?(?:cgpa|gpa)\s+(?:of\s+)?(?:at\s+least\s+)?(\d+(?:\.\d+)?)\b/i,
    /\brequires?\s+(?:a\s+)?(\d+(?:\.\d+)?)\s+(?:cgpa|gpa)\b/i,
    /\bminimum\s+(\d+(?:\.\d+)?)\s+(?:cgpa|gpa)\b/i,
  ];

  // Check strict '>' first (only if not '>=')
  if (cgpaGreaterRx.test(cleanText) && !/cgpa\s*>=|greater\s+than\s+or\s+equal/i.test(cleanText)) {
    const m = cleanText.match(cgpaGreaterRx);
    if (m) {
      const val = parseFloat(m[1]);
      if (val >= 0 && val <= 10) {
        addReq({ key: 'cgpa', label: 'Minimum CGPA', op: '>', targetValue: val });
      }
    }
  } else {
    for (const rx of cgpaMinRxList) {
      const m = cleanText.match(rx);
      if (m) {
        const val = parseFloat(m[1]);
        if (val >= 0 && val <= 10) {
          addReq({ key: 'cgpa', label: 'Minimum CGPA', op: '>=', targetValue: val });
          break;
        }
      }
    }
  }

  // 2. Active backlogs requirement
  if (
    /\b(?:zero|no|0)\s+(?:active|current|standing|live)?\s*(?:backlogs?|arrears?)\b/i.test(cleanText) ||
    /\b(?:active|current|standing)?\s*(?:backlogs?|arrears?)\s*(?:must\s+be\s+|allowed\s*)?(?::|=|<=)?\s*(?:0|zero|none)\b/i.test(
      cleanText
    ) ||
    /\bmax(?:imum)?\s+0\s+(?:active\s+)?(?:backlogs?|arrears?)\b/i.test(cleanText)
  ) {
    addReq({ key: 'active_backlogs', label: 'Active Backlogs', op: '<=', targetValue: 0 });
  } else {
    const maxBacklogRx =
      /\b(?:max(?:imum)?|at\s+most|up\s+to|no\s+more\s+than|<=)\s*(\d+)\s+(?:active|current|standing)?\s*(?:backlogs?|arrears?)\b/i;
    const backlogLeRx =
      /\b(?:active|current|standing)?\s*(?:backlogs?|arrears?)\s*(?:<=|max(?:imum)?|at\s+most)\s*(\d+)\b/i;
    const m = cleanText.match(maxBacklogRx) || cleanText.match(backlogLeRx);
    if (m) {
      addReq({ key: 'active_backlogs', label: 'Active Backlogs', op: '<=', targetValue: parseInt(m[1], 10) });
    }
  }

  // 3. History of backlogs
  if (/\b(?:no|zero)\s+history\s+of\s+(?:backlogs?|arrears?)\b/i.test(cleanText)) {
    addReq({ key: 'history_backlogs', label: 'Backlog History', op: '<=', targetValue: 0 });
  }

  // 4. Attendance requirement
  const attRx =
    /\b(?:(?:minimum|min\.?|at\s+least|>=)\s*(\d+(?:\.\d+)?)\s*%?\s*attendance|attendance\s*(?:of|>=|:|=|minimum|at\s+least)\s*(\d+(?:\.\d+)?)\s*%?)\b/i;
  const attMatch = cleanText.match(attRx);
  if (attMatch) {
    const val = parseFloat(attMatch[1] || attMatch[2]);
    if (val > 0 && val <= 100) {
      addReq({ key: 'attendance', label: 'Minimum Attendance (%)', op: '>=', targetValue: val });
    }
  }

  // 5. 10th & 12th percentage
  const tenthRx =
    /\b(?:(?:10th|class\s*x)\s*(?:marks|score|percentage|pct)?\s*(?:>=|min\.?|minimum|at\s+least|:|=)?\s*(\d+(?:\.\d+)?)\s*%|(?:minimum|at\s+least)\s*(\d+(?:\.\d+)?)\s*%\s+in\s+(?:10th|class\s*x)\b)/i;
  const tenthM = cleanText.match(tenthRx);
  if (tenthM) {
    const val = parseFloat(tenthM[1] || tenthM[2]);
    if (val > 0 && val <= 100) {
      addReq({ key: 'tenth_pct', label: '10th Percentage (%)', op: '>=', targetValue: val });
    }
  }

  const twelfthRx =
    /\b(?:(?:12th|class\s*xii)\s*(?:marks|score|percentage|pct)?\s*(?:>=|min\.?|minimum|at\s+least|:|=)?\s*(\d+(?:\.\d+)?)\s*%|(?:minimum|at\s+least)\s*(\d+(?:\.\d+)?)\s*%\s+in\s+(?:12th|class\s*xii)\b)/i;
  const twelfthM = cleanText.match(twelfthRx);
  if (twelfthM) {
    const val = parseFloat(twelfthM[1] || twelfthM[2]);
    if (val > 0 && val <= 100) {
      addReq({ key: 'twelfth_pct', label: '12th Percentage (%)', op: '>=', targetValue: val });
    }
  }

  // Combined "minimum 60% in 10th and 12th"
  const bothBoardRx = /\b(?:minimum|at\s+least|>=)\s*(\d+(?:\.\d+)?)\s*%\s+in\s+(?:both\s+)?10th\s+(?:and|&)\s+12th\b/i;
  const bothBoardM = cleanText.match(bothBoardRx);
  if (bothBoardM) {
    const val = parseFloat(bothBoardM[1]);
    addReq({ key: 'tenth_pct', label: '10th Percentage (%)', op: '>=', targetValue: val });
    addReq({ key: 'twelfth_pct', label: '12th Percentage (%)', op: '>=', targetValue: val });
  }

  // 6. Branch restriction
  const branchRx =
    /\b(?:eligible\s+branch(?:es)?|open\s+(?:only\s+)?to|restricted\s+to|only\s+for)\s*(?::|students\s+in|from)?\s*([A-Za-z,\s/&]+?)(?:\s+students|\s+only|\.|;|$)/i;
  const branchM = cleanText.match(branchRx);
  if (branchM) {
    const rawList = branchM[1]
      .split(/,|\/|&|\band\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 28);
    const knownTokens = rawList
      .map(normalizeBranch)
      .filter((b) => ['CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL', 'AIML', 'MCA', 'BTECH'].includes(b));
    if (knownTokens.length > 0) {
      addReq({ key: 'branch', label: 'Eligible Branch', op: 'in', targetValue: Array.from(new Set(knownTokens)) });
    }
  }

  // 7. Unplaced / No existing offer
  if (
    /\b(?:no\s+(?:existing|active|prior)\s+(?:placement\s+)?offers?|unplaced\s+students\s+only|must\s+(?:be\s+unplaced|not\s+(?:already\s+)?(?:hold|have)\s+an?\s+offer))\b/i.test(
      cleanText
    )
  ) {
    addReq({ key: 'unplaced', label: 'Unplaced Status', op: 'bool_true', targetValue: true });
  }

  // 8. Clear disciplinary record
  if (
    /\b(?:no\s+(?:pending\s+)?disciplinary\s+(?:action|cases?|record)|clean\s+disciplinary\s+record|must\s+have\s+clear\s+disciplinary)\b/i.test(
      cleanText
    )
  ) {
    addReq({ key: 'disciplinary_clear', label: 'Disciplinary Clearance', op: 'bool_true', targetValue: true });
  }

  // 9. Internship completed
  if (/\b(?:must\s+have\s+completed\s+(?:an?\s+)?internship|internship\s+required|completed\s+internship\s+mandatory)\b/i.test(cleanText)) {
    addReq({ key: 'internship_completed', label: 'Internship Completed', op: 'bool_true', targetValue: true });
  }

  return reqs;
}

export function extractStudentFacts(
  doc: ContextDocument,
  cleanText: string,
  authorityTier: 'official' | 'unofficial',
  isDraft: boolean,
  isSuperseded: boolean,
  correctsDocIds: string[],
  studentName?: string
): ExtractedFact[] {
  const facts: ExtractedFact[] = [];
  const addFact = (
    key: RequirementKey,
    label: string,
    value: number | string | boolean,
    rawSnippet: string,
    confidence = 0.96
  ) => {
    if (facts.some((f) => f.key === key)) return;
    facts.push({
      docId: doc.id,
      key,
      label,
      value,
      studentName,
      authorityTier,
      isDraft,
      isSuperseded,
      correctsDocIds,
      confidence,
      rawSnippet,
    });
  };

  // Never extract student facts from policy/circular requirement documents
  if (isPolicyDocument(doc, cleanText)) return facts;

  // 1. CGPA fact (look for revised/updated/corrected CGPA first if present)
  const cgpaPatterns = [
    /\b(?:cgpa|gpa)\s+(?:is\s+)?(?:revised|updated|corrected|changed)\s+to\s*(\d+(?:\.\d+)?)\b/i,
    /\b(?:cgpa|gpa)\s*(?:is|of|=|:|stands\s+at|recorded\s+as)?\s*(\d+(?:\.\d+)?)\b/i,
    /\b(?:has|holds|scored|achieved|with)\s+(?:a\s+)?(?:cgpa|gpa)\s+(?:of\s+)?(\d+(?:\.\d+)?)\b/i,
    /\b(\d+(?:\.\d+)?)\s*(?:cgpa|gpa)\b/i,
  ];
  for (const rx of cgpaPatterns) {
    const m = cleanText.match(rx);
    if (m) {
      const val = parseFloat(m[1]);
      if (val >= 0 && val <= 10) {
        addFact('cgpa', 'CGPA', val, m[0]);
        break;
      }
    }
  }

  // 2. Active backlogs fact
  // First check explicit revised/current zero-backlog statements so "previously 1 backlog, now 0 active backlogs" picks 0!
  const zeroBacklogPatterns = [
    /\b(?:currently|now|revised\s+to|updated\s+to|corrected\s+to)\s+(?:has\s+)?(?:zero|no|0)\s+(?:active|current|standing)?\s*(?:backlogs?|arrears?)\b/i,
    /\b(?:active|current|standing)\s+(?:backlogs?|arrears?)\s*(?:is|are|=|:|now|revised\s+to|corrected\s+to)?\s*(?:zero|no|none|0)\b/i,
    /\b(?:has|with|holds)\s+(?:zero|no|0)\s+(?:active|current|standing)?\s*(?:backlogs?|arrears?)\b/i,
    /\b(?:zero|no|0)\s+(?:active|current|standing)?\s*(?:backlogs?|arrears?)\b/i,
  ];
  const numericBacklogPatterns = [
    /\b(?:active|current|standing)\s+(?:backlogs?|arrears?)\s*(?:is|are|=|:|now|revised\s+to|corrected\s+to)?\s*(\d+)\b/i,
    /\b(?:has|with|holds|currently)\s+(\d+)\s+(?:active|current|standing)?\s*(?:backlogs?|arrears?)\b/i,
    /\b(\d+)\s+(?:active|current|standing)\s+(?:backlogs?|arrears?)\b/i,
  ];

  // Check numeric first ONLY if it's not preceded by "cleared" / "previously" / "earlier" and there isn't a "now 0" override
  let backlogFound = false;
  if (
    /\b(?:currently|now|revised\s+to|updated\s+to|corrected\s+to)\s+(?:has\s+)?(?:zero|no|0)\s+(?:active|current|standing)?\s*(?:backlogs?|arrears?)\b/i.test(
      cleanText
    ) ||
    /\b(?:active|current|standing)\s+(?:backlogs?|arrears?)\s*(?:is|are|=|:|now|revised\s+to|corrected\s+to)\s*(?:zero|no|none|0)\b/i.test(
      cleanText
    )
  ) {
    addFact('active_backlogs', 'Active Backlogs', 0, '0 active backlogs (current/corrected)');
    backlogFound = true;
  }

  if (!backlogFound) {
    for (const rx of numericBacklogPatterns) {
      const m = cleanText.match(rx);
      if (m) {
        // Guard against "1 backlog cleared" or "0 active backlogs"
        const idx = m.index ?? 0;
        const after = cleanText.slice(idx, idx + m[0].length + 20);
        if (!/cleared|resolved|previously/i.test(after)) {
          addFact('active_backlogs', 'Active Backlogs', parseInt(m[1], 10), m[0]);
          backlogFound = true;
          break;
        }
      }
    }
  }

  if (!backlogFound) {
    for (const rx of zeroBacklogPatterns) {
      const m = cleanText.match(rx);
      if (m) {
        addFact('active_backlogs', 'Active Backlogs', 0, m[0]);
        backlogFound = true;
        break;
      }
    }
  }

  // 3. History of backlogs
  const histMatch = cleanText.match(/\b(?:history\s+of\s+(?:backlogs?|arrears?)|total\s+(?:historical\s+)?backlogs?)\s*(?:is|=|:)?\s*(zero|no|none|\d+)\b/i);
  if (histMatch) {
    const raw = histMatch[1].toLowerCase();
    const val = raw === 'zero' || raw === 'no' || raw === 'none' ? 0 : parseInt(raw, 10);
    addFact('history_backlogs', 'Backlog History', val, histMatch[0]);
  } else if (/\bno\s+history\s+of\s+(?:backlogs?|arrears?)\b/i.test(cleanText)) {
    addFact('history_backlogs', 'Backlog History', 0, 'no history of backlogs');
  }

  // 4. Attendance
  const attPatterns = [
    /\battendance\s*(?:is|of|=|:|recorded\s+as|stands\s+at)?\s*(\d+(?:\.\d+)?)\s*%/i,
    /\b(\d+(?:\.\d+)?)\s*%\s*attendance\b/i,
  ];
  for (const rx of attPatterns) {
    const m = cleanText.match(rx);
    if (m) {
      const val = parseFloat(m[1]);
      if (val >= 0 && val <= 100) {
        addFact('attendance', 'Attendance (%)', val, m[0]);
        break;
      }
    }
  }

  // 5. 10th / 12th
  const tenthM = cleanText.match(/\b(?:10th|class\s*x)\s*(?:marks|score|percentage|pct)?\s*(?:is|of|=|:)?\s*(\d+(?:\.\d+)?)\s*%/i);
  if (tenthM) addFact('tenth_pct', '10th Percentage (%)', parseFloat(tenthM[1]), tenthM[0]);

  const twelfthM = cleanText.match(/\b(?:12th|class\s*xii)\s*(?:marks|score|percentage|pct)?\s*(?:is|of|=|:)?\s*(\d+(?:\.\d+)?)\s*%/i);
  if (twelfthM) addFact('twelfth_pct', '12th Percentage (%)', parseFloat(twelfthM[1]), twelfthM[0]);

  // 6. Branch
  const branchPatterns = [
    /\b(?:branch|department|dept|stream)\s*(?:is|corrected\s+to|updated\s+to|changed\s+to|transferred\s+to|transfer\s+approved\s*:?|=|:)?\s*([A-Za-z.\s()&]+?)(?:\.|,|;|$|\s+(?:student|with|and|batch))/i,
    /\b(?:studying|enrolled\s+in|from)\s+(?:B\.?\s*Tech\s+)?(CSE|IT|ECE|EEE|MECH|CIVIL|AIML|MCA|Computer\s+Science|Information\s+Technology)\b/i,
    /\b(CSE|IT|ECE|EEE|MECH|CIVIL|AIML|MCA)\s+(?:student|branch|department)\b/i,
  ];
  for (const rx of branchPatterns) {
    const m = cleanText.match(rx);
    if (m && m[1]) {
      const norm = normalizeBranch(m[1]);
      if (['CSE', 'IT', 'ECE', 'EEE', 'MECH', 'CIVIL', 'AIML', 'MCA'].includes(norm)) {
        addFact('branch', 'Branch', norm, m[0]);
        break;
      }
    }
  }

  // 7. Unplaced / Existing offer
  if (/\b(?:currently\s+unplaced|no\s+(?:existing|active|prior)\s+(?:placement\s+)?offer|unplaced\s+status\s*:\s*(?:true|yes|unplaced))\b/i.test(cleanText)) {
    addFact('unplaced', 'Unplaced Status', true, 'unplaced / no existing offer');
  } else if (/\b(?:already\s+placed|holds?\s+(?:an?\s+)?(?:existing\s+)?(?:placement\s+)?offer|accepted\s+offer\s+from)\b/i.test(cleanText)) {
    addFact('unplaced', 'Unplaced Status', false, 'already holds placement offer');
  }

  // 8. Disciplinary
  if (/\b(?:no\s+(?:pending\s+)?disciplinary\s+(?:action|cases?|issues?)|clean\s+disciplinary\s+record|disciplinary\s+status\s*:\s*clear)\b/i.test(cleanText)) {
    addFact('disciplinary_clear', 'Disciplinary Clearance', true, 'clean disciplinary record');
  } else if (/\b(?:pending\s+disciplinary\s+(?:action|case)|disciplinary\s+suspension|active\s+disciplinary\s+penalty)\b/i.test(cleanText)) {
    addFact('disciplinary_clear', 'Disciplinary Clearance', false, 'pending disciplinary action');
  }

  // 9. Internship
  if (/\b(?:completed\s+(?:mandatory\s+)?internship|internship\s+completed\s*:\s*(?:yes|true))\b/i.test(cleanText)) {
    addFact('internship_completed', 'Internship Completed', true, 'internship completed');
  } else if (/\b(?:has\s+not\s+completed\s+(?:an?\s+)?internship|no\s+internship\s+completed|internship\s+pending)\b/i.test(cleanText)) {
    addFact('internship_completed', 'Internship Completed', false, 'internship not completed');
  }

  return facts;
}

export function extractPolicyExceptions(
  doc: ContextDocument,
  cleanText: string,
  authorityTier: 'official' | 'unofficial',
  isDraft: boolean,
  isSuperseded: boolean,
  driveScope?: string,
  studentName?: string
): PolicyException[] {
  if (!isExceptionDocument(doc, cleanText)) return [];

  const exceptions: PolicyException[] = [];

  // CGPA relaxation e.g. "CGPA requirement relaxed to 7.0" or "CGPA threshold relaxed to 7.0"
  const cgpaRelaxM = cleanText.match(
    /\b(?:cgpa|gpa)\s+(?:requirement|cutoff|minimum|threshold|criteria|criterion|rule|limit|bar)?\s*(?:is\s+)?(?:relaxed|reduced|lowered|waived\s+down|adjusted)\s+to\s*(\d+(?:\.\d+)?)\b/i
  );
  if (cgpaRelaxM) {
    exceptions.push({
      docId: doc.id,
      key: 'cgpa',
      relaxedOp: '>=',
      relaxedValue: parseFloat(cgpaRelaxM[1]),
      waivesRequirement: false,
      studentName,
      driveScope,
      authorityTier,
      isDraft,
      isSuperseded,
      rawSnippet: cgpaRelaxM[0],
    });
  } else if (/\b(?:waiv(?:e|ed|er)|exempt(?:ed|ion)?|condon(?:e|ed))\b.*\b(?:cgpa|gpa)\b/i.test(cleanText)) {
    exceptions.push({
      docId: doc.id,
      key: 'cgpa',
      waivesRequirement: true,
      studentName,
      driveScope,
      authorityTier,
      isDraft,
      isSuperseded,
      rawSnippet: cleanText,
    });
  }

  // Backlog exception e.g. "waiver granted for 1 active backlog" or "backlog requirement waived"
  const backlogRelaxM = cleanText.match(
    /\b(?:waiver|exception|exemption|condoned)\b.*?\b(?:up\s+to\s+|for\s+)?(\d+)\s+(?:active\s+)?backlogs?\b/i
  );
  if (backlogRelaxM) {
    exceptions.push({
      docId: doc.id,
      key: 'active_backlogs',
      relaxedOp: '<=',
      relaxedValue: parseInt(backlogRelaxM[1], 10),
      waivesRequirement: false,
      studentName,
      driveScope,
      authorityTier,
      isDraft,
      isSuperseded,
      rawSnippet: backlogRelaxM[0],
    });
  } else if (/\b(?:active\s+)?backlogs?\s+(?:requirement\s+)?(?:waived|exempted|condoned)\b/i.test(cleanText)) {
    exceptions.push({
      docId: doc.id,
      key: 'active_backlogs',
      waivesRequirement: true,
      studentName,
      driveScope,
      authorityTier,
      isDraft,
      isSuperseded,
      rawSnippet: cleanText,
    });
  }

  // Attendance relaxation
  const attRelaxM = cleanText.match(
    /\battendance\s+(?:requirement|cutoff|minimum|threshold|criteria|rule)?\s*(?:is\s+)?(?:relaxed|reduced|lowered|adjusted)\s+to\s*(\d+(?:\.\d+)?)\s*%/i
  );
  if (attRelaxM) {
    exceptions.push({
      docId: doc.id,
      key: 'attendance',
      relaxedOp: '>=',
      relaxedValue: parseFloat(attRelaxM[1]),
      waivesRequirement: false,
      studentName,
      driveScope,
      authorityTier,
      isDraft,
      isSuperseded,
      rawSnippet: attRelaxM[0],
    });
  }

  return exceptions;
}
