import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Calendar, FileUp, Play, Plus, Trash2, Upload } from 'lucide-react';
import type { ContextDocument, ContextWarRequest } from '../engine/types.ts';
import { inferMetadataFromContent, ingestUploadedFiles } from '../lib/documentIngestion.ts';
import type { DuplicateMatch, IngestedDocumentResult } from '../lib/documentIngestion.ts';

export interface InvestigationDraft {
  caseId: string;
  question: string;
  studentName: string;
  applicableDrive: string;
  asOfDate: string;
  documents: ContextDocument[];
  sourceMetaMap: Record<string, IngestedDocumentResult['sourceMeta'][number]>;
}

interface InvestigationViewProps {
  defaultUseAi: boolean;
  geminiConfigured: boolean;
  onRunInvestigation: (request: ContextWarRequest, useAi: boolean) => Promise<void>;
  running: boolean;
  error: string | null;
  getIdToken?: () => Promise<string | null>;
  initialDraft?: InvestigationDraft | null;
  onDraftChange?: (draft: InvestigationDraft) => void;
}

const PRESETS: Record<string, ContextWarRequest> = {
  demo_cw001: {
    case_id: 'CW-001',
    question: 'Does the student qualify for the Nexa placement drive?',
    student_name: 'Asha',
    applicable_drive: 'Nexa',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', source: 'Placement Cell', content: 'Minimum CGPA 7.0 and zero active backlogs.' },
      { id: 'D2', type: 'policy', authority: 'official', status: 'draft', source: 'Working Draft', content: 'Minimum CGPA 7.5.' },
      { id: 'D3', type: 'student_record', authority: 'official', source: 'Academic Transcript', content: 'Asha CGPA is 7.2.' },
      { id: 'D4', type: 'message', authority: 'unofficial', source: 'Student Chat', content: 'Nexa now requires CGPA 8.0.' },
      { id: 'D5', type: 'student_record', authority: 'official', source: 'Exam Cell', content: 'Asha has zero active backlogs.' },
    ],
  },
  correction_cw007: {
    case_id: 'CW-007',
    question: 'Does Kabir qualify for the Zenith placement drive?',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Zenith drive requires minimum CGPA 7.5 and zero active backlogs.' },
      { id: 'D2', type: 'student_record', authority: 'official', content: 'Kabir CGPA is 7.1.' },
      { id: 'D3', type: 'correction', authority: 'official', status: 'final', superseded_doc_id: 'D2', content: 'Official correction to D2: After revaluation, Kabir CGPA is revised to 7.8.' },
      { id: 'D4', type: 'student_record', authority: 'official', content: 'Kabir has zero active backlogs.' },
    ],
  },
  conflict_cw009: {
    case_id: 'CW-009',
    question: 'Does Siddharth qualify for the Nexa placement drive?',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Minimum CGPA 7.0 and zero active backlogs.' },
      { id: 'D2', type: 'student_record', authority: 'official', date: '2026-08-01', content: 'Siddharth CGPA is 7.8.' },
      { id: 'D3', type: 'student_record', authority: 'official', date: '2026-08-02', content: 'Siddharth CGPA is 6.4.' },
      { id: 'D4', type: 'student_record', authority: 'official', content: 'Siddharth has zero active backlogs.' },
    ],
  },
  exception_cw023: {
    case_id: 'CW-023',
    question: 'Does Naina qualify for the Quantum placement drive?',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Quantum drive requires minimum CGPA 7.5 and zero active backlogs.' },
      { id: 'D2', type: 'student_record', authority: 'official', content: 'Naina CGPA is 7.1.' },
      { id: 'D3', type: 'student_record', authority: 'official', content: 'Naina has zero active backlogs.' },
      { id: 'D4', type: 'exception', authority: 'official', status: 'final', content: 'Official Placement Committee exception approved for Naina on Quantum drive: CGPA requirement relaxed to 7.0.' },
    ],
  },
  boundary_date: {
    case_id: 'CW-DATE-BOUNDARY',
    question: 'Does Asha qualify for the Nexa placement drive?',
    as_of_date: '2026-08-15',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Effective from 2026-08-01. Valid until 2026-08-31. Minimum CGPA 7.0 and zero active backlogs.' },
      { id: 'D2', type: 'student_record', authority: 'official', content: 'Asha CGPA is 7.4.' },
      { id: 'D3', type: 'student_record', authority: 'official', content: 'Asha has zero active backlogs.' },
    ],
  },
};

const FIELD_CLASS =
  'w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none transition-colors';

const COMPACT_FIELD_CLASS =
  'w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none transition-colors';

function normalizeImportedDocuments(rawList: unknown[]): { docs?: ContextDocument[]; error?: string } {
  if (rawList.length === 0) {
    return { error: 'Documents array cannot be empty.' };
  }
  if (rawList.length > 30) {
    return { error: 'Imported documents exceed the 30-document limit.' };
  }
  const seenIds = new Set<string>();
  const normalized: ContextDocument[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: `Document at index ${i} must be a JSON object.` };
    }
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    if (!id) {
      return { error: `Document at index ${i} is missing a non-empty string "id".` };
    }
    if (seenIds.has(id)) {
      return { error: `Duplicate document ID detected: "${id}". All document IDs must be unique.` };
    }
    seenIds.add(id);

    const rawText =
      typeof obj.content === 'string'
        ? obj.content
        : typeof obj.text === 'string'
        ? obj.text
        : '';
    const trimmedText = rawText.trim();
    if (!trimmedText) {
      return { error: `Document "${id}" is missing non-empty "content" (or "text").` };
    }

    const inferred = inferMetadataFromContent(id, trimmedText);
    const type = typeof obj.type === 'string' && obj.type.trim() ? obj.type.trim() : inferred.type;
    const authority =
      typeof obj.authority === 'string' && obj.authority.trim()
        ? obj.authority.trim()
        : inferred.authority;
    const status =
      typeof obj.status === 'string' && obj.status.trim() ? obj.status.trim() : inferred.status;
    const date = typeof obj.date === 'string' && obj.date.trim() ? obj.date.trim() : inferred.date;

    const doc: ContextDocument = {
      id,
      type,
      authority,
      content: trimmedText,
      ...(status ? { status } : {}),
      ...(date ? { date } : {}),
      ...(typeof obj.source === 'string' && obj.source.trim() ? { source: obj.source.trim() } : {}),
      ...(typeof obj.title === 'string' && obj.title.trim() ? { title: obj.title.trim() } : {}),
      ...(typeof obj.superseded_doc_id === 'string' && obj.superseded_doc_id.trim()
        ? { superseded_doc_id: obj.superseded_doc_id.trim() }
        : {}),
      ...(typeof obj.supersedes === 'string' && obj.supersedes.trim()
        ? { supersedes: obj.supersedes.trim() }
        : Array.isArray(obj.supersedes)
        ? { supersedes: obj.supersedes.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) }
        : {}),
      ...(typeof obj.corrects === 'string' && obj.corrects.trim()
        ? { corrects: obj.corrects.trim() }
        : Array.isArray(obj.corrects)
        ? { corrects: obj.corrects.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) }
        : {}),
      ...(typeof obj.replaces === 'string' && obj.replaces.trim()
        ? { replaces: obj.replaces.trim() }
        : Array.isArray(obj.replaces)
        ? { replaces: obj.replaces.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) }
        : {}),
      ...(typeof obj.effective_from === 'string' && obj.effective_from.trim()
        ? { effective_from: obj.effective_from.trim() }
        : {}),
      ...(typeof obj.valid_until === 'string' && obj.valid_until.trim()
        ? { valid_until: obj.valid_until.trim() }
        : {}),
    };
    normalized.push(doc);
  }
  return { docs: normalized };
}

export function InvestigationView({
  defaultUseAi,
  geminiConfigured,
  onRunInvestigation,
  running,
  error,
  getIdToken,
  initialDraft,
  onDraftChange,
}: InvestigationViewProps) {
  const rowSeqRef = useRef(1);
  const makeRowKey = () => `row-${rowSeqRef.current++}`;

  const [caseId, setCaseId] = useState(initialDraft?.caseId ?? 'CW-001');
  const [question, setQuestion] = useState(
    initialDraft?.question ?? 'Does the student qualify for the Nexa placement drive?'
  );
  const [studentName, setStudentName] = useState(initialDraft?.studentName ?? 'Asha');
  const [applicableDrive, setApplicableDrive] = useState(initialDraft?.applicableDrive ?? 'Nexa');
  const [asOfDate, setAsOfDate] = useState(initialDraft?.asOfDate ?? '');
  const [documents, setDocuments] = useState<ContextDocument[]>(
    () => (initialDraft?.documents ?? PRESETS.demo_cw001.documents).map((d) => ({ ...d }))
  );
  const [rowKeys, setRowKeys] = useState<string[]>(() =>
    (initialDraft?.documents ?? PRESETS.demo_cw001.documents).map(() => makeRowKey())
  );
  const [confirmRemoveKey, setConfirmRemoveKey] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(defaultUseAi);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [ingesting, setIngesting] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadDuplicates, setUploadDuplicates] = useState<DuplicateMatch[]>([]);
  const [sourceMetaMap, setSourceMetaMap] = useState<Record<string, IngestedDocumentResult['sourceMeta'][number]>>(
    initialDraft?.sourceMetaMap ?? {}
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setUseAi(defaultUseAi);
  }, [defaultUseAi]);

  useEffect(() => {
    onDraftChange?.({
      caseId,
      question,
      studentName,
      applicableDrive,
      asOfDate,
      documents,
      sourceMetaMap,
    });
  }, [caseId, question, studentName, applicableDrive, asOfDate, documents, sourceMetaMap, onDraftChange]);

  const loadPreset = (key: string) => {
    const preset = PRESETS[key];
    if (!preset) return;
    setCaseId(preset.case_id);
    setQuestion(preset.question);
    setStudentName(preset.student_name ?? '');
    setApplicableDrive(preset.applicable_drive ?? preset.placement_company ?? '');
    setAsOfDate(preset.as_of_date ?? '');
    setDocuments(preset.documents.map((d) => ({ ...d })));
    setRowKeys(preset.documents.map(() => makeRowKey()));
    setConfirmRemoveKey(null);
    setJsonError(null);
    setUploadErrors([]);
    setUploadWarnings([]);
    setUploadSuccess(null);
    setUploadDuplicates([]);
    setSourceMetaMap({});
  };

  const addDocument = () => {
    if (documents.length >= 30) return;
    const nextNum = documents.length + 1;
    let candidateId = `D${nextNum}`;
    const existing = new Set(documents.map((d) => d.id));
    let offset = nextNum;
    while (existing.has(candidateId)) {
      offset++;
      candidateId = `D${offset}`;
    }
    setDocuments([
      ...documents,
      {
        id: candidateId,
        type: 'student_record',
        authority: 'official',
        status: 'final',
        content: '',
      },
    ]);
    setRowKeys([...rowKeys, makeRowKey()]);
  };

  const removeDocument = (index: number) => {
    if (documents.length <= 1) return;
    const removed = documents[index];
    setDocuments(documents.filter((_, i) => i !== index));
    setRowKeys(rowKeys.filter((_, i) => i !== index));
    setConfirmRemoveKey(null);
    if (removed && sourceMetaMap[removed.id]) {
      setSourceMetaMap((prev) => {
        const next = { ...prev };
        delete next[removed.id];
        return next;
      });
    }
  };

  const requestRemoveDocument = (index: number, rowKey: string) => {
    if (documents.length <= 1) return;
    const doc = documents[index];
    if (doc?.content.trim()) {
      setConfirmRemoveKey(rowKey);
    } else {
      removeDocument(index);
    }
  };

  const updateDocument = (index: number, patch: Partial<ContextDocument>) => {
    setDocuments(documents.map((doc, i) => (i === index ? { ...doc, ...patch } : doc)));
  };

  const handleFileUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIngesting(true);
    setUploadErrors([]);
    setUploadWarnings([]);
    setUploadSuccess(null);
    setUploadDuplicates([]);
    try {
      const idToken = getIdToken ? await getIdToken() : null;
      const result = await ingestUploadedFiles(files, documents, { idToken });
      setUploadErrors(result.errors);
      setUploadWarnings(result.warnings);
      setUploadDuplicates(result.duplicates);
      if (result.sourceMeta.length > 0) {
        setSourceMetaMap((prev) => {
          const next = { ...prev };
          for (const meta of result.sourceMeta) {
            next[meta.docId] = meta;
          }
          return next;
        });
      }
      if (result.documents.length > 0) {
        const roomLeft = Math.max(0, 30 - documents.length);
        const accepted = result.documents.slice(0, roomLeft);
        if (accepted.length > 0) {
          setDocuments((prev) => [...prev, ...accepted]);
          setRowKeys((prev) => [...prev, ...accepted.map(() => makeRowKey())]);
          setUploadSuccess(
            `Ingested ${accepted.length} document${accepted.length === 1 ? '' : 's'} (${accepted.map((d) => d.id).join(', ')}). Review inferred metadata before running.`
          );
        }
      }
    } finally {
      setIngesting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImportJson = () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(jsonInput);
      if (Array.isArray(parsed)) {
        const result = normalizeImportedDocuments(parsed);
        if (result.error || !result.docs) {
          setJsonError(result.error || 'Could not import documents array.');
          return;
        }
        setDocuments(result.docs);
        setRowKeys(result.docs.map(() => makeRowKey()));
        setConfirmRemoveKey(null);
        setSourceMetaMap({});
        setShowJsonImport(false);
        setJsonInput('');
      } else if (parsed && typeof parsed === 'object') {
        const req = parsed as Partial<ContextWarRequest>;
        if (!Array.isArray(req.documents)) {
          setJsonError('JSON object must contain a "documents" array.');
          return;
        }
        const result = normalizeImportedDocuments(req.documents);
        if (result.error || !result.docs) {
          setJsonError(result.error || 'Could not import documents.');
          return;
        }
        if (typeof req.case_id === 'string' && req.case_id.trim()) setCaseId(req.case_id.trim());
        if (typeof req.question === 'string' && req.question.trim()) setQuestion(req.question.trim());
        if (typeof req.student_name === 'string') setStudentName(req.student_name);
        if (typeof req.applicable_drive === 'string') setApplicableDrive(req.applicable_drive);
        else if (typeof req.placement_company === 'string') setApplicableDrive(req.placement_company);
        if (typeof req.as_of_date === 'string') setAsOfDate(req.as_of_date);
        setDocuments(result.docs);
        setRowKeys(result.docs.map(() => makeRowKey()));
        setConfirmRemoveKey(null);
        setSourceMetaMap({});
        setShowJsonImport(false);
        setJsonInput('');
      } else {
        setJsonError('Provide a valid JSON request object or documents array.');
      }
    } catch {
      setJsonError('Invalid JSON syntax. Please check formatting.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onRunInvestigation(
      {
        case_id: caseId,
        question,
        documents,
        ...(asOfDate.trim() ? { as_of_date: asOfDate.trim() } : {}),
        ...(studentName.trim() ? { student_name: studentName.trim() } : {}),
        ...(applicableDrive.trim() ? { applicable_drive: applicableDrive.trim() } : {}),
      },
      useAi
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* Editorial Header & Actions */}
      <header className="flex flex-col gap-5 border-b border-line pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5 max-w-xl">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
            Case intake
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            New Investigation
          </h1>
          <p className="text-sm text-ink-muted">
            Add or upload up to 30 policies, corrections, records, or messages to produce a verifiable verdict.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Load preset case"
            onChange={(e) => {
              if (e.target.value) loadPreset(e.target.value);
              e.target.value = '';
            }}
            defaultValue=""
            className="rounded-md border border-line bg-surface px-3 py-2 text-xs font-medium text-ink focus:border-accent focus:outline-none"
          >
            <option value="" disabled>
              Load preset case…
            </option>
            <option value="demo_cw001">CW-001 · Eligible (Draft vs Final)</option>
            <option value="correction_cw007">CW-007 · Official Correction</option>
            <option value="conflict_cw009">CW-009 · Equal-Authority Conflict</option>
            <option value="exception_cw023">CW-023 · Approved Exception</option>
            <option value="boundary_date">CW-DATE-BOUNDARY · Effective Window</option>
          </select>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".txt,.md,.json,.csv,.eml,.pdf,.docx,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp,text/plain,text/markdown,application/json,text/csv"
            onChange={(e) => void handleFileUpload(e.target.files)}
            className="sr-only"
            aria-label="Upload evidence documents"
          />

          <button
            type="button"
            disabled={ingesting || documents.length >= 30}
            onClick={() => fileInputRef.current?.click()}
            className="btn-secondary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            {ingesting ? 'Extracting…' : 'Upload files'}
          </button>

          <button
            type="button"
            onClick={() => setShowJsonImport(!showJsonImport)}
            className="btn-secondary whitespace-nowrap shrink-0"
          >
            <FileUp className="h-3.5 w-3.5" />
            Import JSON
          </button>

          <button
            type="submit"
            disabled={running}
            className="btn-primary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Evaluating…' : 'Run investigation'}
          </button>
        </div>
      </header>

      {/* Inline Status Notices */}
      {error && (
        <p className="border-b border-[#8c2323]/30 dark:border-[#e07a7a]/30 pb-3 text-sm text-[#8c2323] dark:text-[#e07a7a]">
          {error}
        </p>
      )}

      {uploadSuccess && (
        <p className="border-b border-[#1b4332]/25 dark:border-[#6ab592]/25 pb-3 text-xs text-[#1b4332] dark:text-[#6ab592]">
          {uploadSuccess}
        </p>
      )}

      {uploadDuplicates.length > 0 && (
        <div className="rounded-md bg-surface-subtle px-4 py-3 text-xs text-[#8a5a12] dark:text-[#e0ae5e] space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" />
            Duplicate or near-duplicate records flagged ({uploadDuplicates.length})
          </div>
          {uploadDuplicates.map((dup, i) => (
            <div key={i} className="font-mono text-[11px] text-ink-muted">
              {dup.docId} ({dup.filename}) ·{' '}
              {dup.matchType === 'exact_hash'
                ? 'Exact SHA-256 match'
                : `${Math.round(dup.similarity * 100)}% near-duplicate`}{' '}
              with {dup.matchedDocId}
            </div>
          ))}
        </div>
      )}

      {uploadWarnings.length > 0 && (
        <div className="rounded-md bg-surface-subtle px-4 py-3 text-xs text-[#8a5a12] dark:text-[#e0ae5e] space-y-1">
          {uploadWarnings.map((w, i) => (
            <div key={i}>{w}</div>
          ))}
        </div>
      )}

      {uploadErrors.length > 0 && (
        <div className="rounded-md bg-surface-subtle px-4 py-3 text-xs text-[#8c2323] dark:text-[#e07a7a] space-y-1">
          {uploadErrors.map((err, i) => (
            <div key={i}>{err}</div>
          ))}
        </div>
      )}

      {/* Optional JSON Import */}
      {showJsonImport && (
        <section className="border-b border-line pb-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-medium text-ink">Import Investigation JSON</h2>
            <button
              type="button"
              onClick={() => setShowJsonImport(false)}
              className="text-xs text-ink-muted hover:text-ink transition-colors"
            >
              Close
            </button>
          </div>
          <textarea
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            rows={7}
            placeholder='Paste full { "case_id": "...", "question": "...", "documents": [...] } or a documents array...'
            className="w-full rounded-md border border-line bg-surface p-3 font-mono text-xs text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
          />
          {jsonError && <p className="text-xs text-[#8c2323] dark:text-[#e07a7a]">{jsonError}</p>}
          <div className="flex justify-end">
            <button type="button" onClick={handleImportJson} className="btn-primary">
              Apply JSON payload
            </button>
          </div>
        </section>
      )}

      {/* Guided Investigation Workflow */}
      <ol
        aria-label="Investigation workflow"
        className="grid grid-cols-2 gap-4 border-b border-line pb-5 text-xs sm:grid-cols-4"
      >
        <li className="space-y-0.5">
          <span className="font-mono text-accent">01. Case intake</span>
          <p className="text-ink-muted">Define question, target, and date.</p>
        </li>
        <li className="space-y-0.5">
          <span className="font-mono text-ink">02. Document registry</span>
          <p className="text-ink-muted">Enter, upload, or import up to 30 docs.</p>
        </li>
        <li className="space-y-0.5">
          <span className="font-mono text-ink">03. Authority &amp; proof</span>
          <p className="text-ink-muted">Filter drafts/rumors; minimize &le; 5 IDs.</p>
        </li>
        <li className="space-y-0.5">
          <span className="font-mono text-ink">04. Decision brief</span>
          <p className="text-ink-muted">Inspect citations, DNA &amp; what-if edits.</p>
        </li>
      </ol>

      {/* Case Metadata */}
      <section className="space-y-5 border-b border-line pb-8">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-2">
            <label htmlFor="case-id-input" className="block text-xs font-medium text-ink-muted mb-1.5">
              Case ID
            </label>
            <input
              id="case-id-input"
              type="text"
              value={caseId}
              onChange={(e) => setCaseId(e.target.value)}
              required
              placeholder="CW-001"
              className={`${FIELD_CLASS} font-mono`}
            />
          </div>

          <div className="lg:col-span-5">
            <label htmlFor="question-input" className="block text-xs font-medium text-ink-muted mb-1.5">
              Eligibility question
            </label>
            <input
              id="question-input"
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              required
              placeholder="Does the student qualify for the Nexa placement drive?"
              className={FIELD_CLASS}
            />
          </div>

          <div className="lg:col-span-2">
            <label
              htmlFor="as-of-date-input"
              className="flex items-center gap-1.5 text-xs font-medium text-ink-muted mb-1.5"
            >
              <Calendar className="h-3.5 w-3.5" />
              As-of date
            </label>
            <input
              id="as-of-date-input"
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className={`${FIELD_CLASS} font-mono text-xs py-2.5`}
            />
          </div>

          <div className="lg:col-span-3 flex flex-col justify-end">
            <label className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface-subtle px-3 py-2 cursor-pointer">
              <span className="text-xs font-medium text-ink">Assisted reading notes</span>
              <input
                type="checkbox"
                checked={useAi}
                onChange={(e) => setUseAi(e.target.checked)}
                className="h-4 w-4 accent-[#1b4332] dark:accent-[#6ab592]"
              />
            </label>
            <span className="mt-1.5 text-[11px] text-ink-muted">
              {geminiConfigured
                ? 'Optional notes only — never alters the verdict.'
                : 'Runs deterministically without external setup.'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <label htmlFor="student-name-input" className="block text-xs font-medium text-ink-muted mb-1.5">
              Student name (optional)
            </label>
            <input
              id="student-name-input"
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value)}
              placeholder="e.g. Asha"
              className={FIELD_CLASS}
            />
          </div>
          <div className="lg:col-span-4">
            <label htmlFor="drive-name-input" className="block text-xs font-medium text-ink-muted mb-1.5">
              Placement company / drive (optional)
            </label>
            <input
              id="drive-name-input"
              type="text"
              value={applicableDrive}
              onChange={(e) => setApplicableDrive(e.target.value)}
              placeholder="e.g. Nexa"
              className={FIELD_CLASS}
            />
          </div>
        </div>
      </section>

      {/* Document Collection Ledger */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-xl font-medium text-ink">Submitted documents</h2>
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              {documents.length} / 30
            </span>
          </div>
          <button
            type="button"
            onClick={addDocument}
            disabled={documents.length >= 30}
            className="btn-secondary whitespace-nowrap disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
            Add document
          </button>
        </div>

        <div className="divide-y divide-line border-t border-b border-line">
          {documents.map((doc, idx) => {
            const rowKey = rowKeys[idx] ?? `fallback-${doc.id}-${idx}`;
            const isConfirmingRemove = confirmRemoveKey === rowKey;
            return (
            <div key={rowKey} className="py-5 space-y-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Document ID</label>
                  <input
                    type="text"
                    aria-label={`Document ${idx + 1} ID`}
                    value={doc.id}
                    onChange={(e) => updateDocument(idx, { id: e.target.value })}
                    required
                    placeholder="D1"
                    className={`${COMPACT_FIELD_CLASS} font-mono font-medium text-accent`}
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Type</label>
                  <select
                    aria-label={`Document ${doc.id} type`}
                    value={doc.type}
                    onChange={(e) => updateDocument(idx, { type: e.target.value })}
                    className={COMPACT_FIELD_CLASS}
                  >
                    <option value="policy">policy</option>
                    <option value="student_record">student_record</option>
                    <option value="correction">correction</option>
                    <option value="official_correction">official_correction</option>
                    <option value="exception">exception</option>
                    <option value="circular">circular</option>
                    <option value="message">message</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Authority</label>
                  <select
                    aria-label={`Document ${doc.id} authority`}
                    value={doc.authority}
                    onChange={(e) => updateDocument(idx, { authority: e.target.value })}
                    className={COMPACT_FIELD_CLASS}
                  >
                    <option value="official">official</option>
                    <option value="unofficial">unofficial</option>
                    <option value="informal">informal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Status</label>
                  <select
                    aria-label={`Document ${doc.id} status`}
                    value={doc.status ?? ''}
                    onChange={(e) => updateDocument(idx, { status: e.target.value || undefined })}
                    className={COMPACT_FIELD_CLASS}
                  >
                    <option value="">unspecified</option>
                    <option value="final">final</option>
                    <option value="draft">draft</option>
                    <option value="superseded">superseded</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Source (optional)</label>
                  <input
                    type="text"
                    aria-label={`Document ${doc.id} source`}
                    value={doc.source ?? ''}
                    onChange={(e) => updateDocument(idx, { source: e.target.value || undefined })}
                    placeholder="e.g. Exam Cell"
                    className={COMPACT_FIELD_CLASS}
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Date (optional)</label>
                  <input
                    type="text"
                    aria-label={`Document ${doc.id} date`}
                    value={doc.date ?? ''}
                    onChange={(e) => updateDocument(idx, { date: e.target.value || undefined })}
                    placeholder="2026-08-15"
                    className={`${COMPACT_FIELD_CLASS} font-mono`}
                  />
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <label className="block text-[11px] text-ink-muted mb-1">Supersedes ID</label>
                    <input
                      type="text"
                      aria-label={`Document ${doc.id} supersedes ID`}
                      value={doc.superseded_doc_id ?? (typeof doc.supersedes === 'string' ? doc.supersedes : '')}
                      onChange={(e) =>
                        updateDocument(idx, {
                          superseded_doc_id: e.target.value || undefined,
                          supersedes: e.target.value || undefined,
                        })
                      }
                      placeholder="e.g. D2"
                      className={`${COMPACT_FIELD_CLASS} font-mono`}
                    />
                  </div>
                  {isConfirmingRemove ? (
                    <div className="flex items-center gap-1.5 pb-1 text-[11px] whitespace-nowrap shrink-0">
                      <button
                        type="button"
                        onClick={() => removeDocument(idx)}
                        className="font-medium text-[#8c2323] dark:text-[#e07a7a] hover:underline"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveKey(null)}
                        className="text-ink-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestRemoveDocument(idx, rowKey)}
                      disabled={documents.length <= 1}
                      aria-label={`Remove document ${doc.id}`}
                      className="rounded-md border border-line p-1.5 text-ink-muted hover:border-[#8c2323]/40 hover:text-[#8c2323] dark:hover:text-[#e07a7a] disabled:opacity-30 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {sourceMetaMap[doc.id] && (
                  <p className="text-[11px] text-ink-muted">
                    Uploaded: {sourceMetaMap[doc.id].filename} · Text extracted
                  </p>
                )}
                <textarea
                  aria-label={`Document ${doc.id} content`}
                  value={doc.content}
                  onChange={(e) => updateDocument(idx, { content: e.target.value })}
                  required
                  rows={2}
                  placeholder="Enter exact policy rule, student record, or correction text…"
                  className="w-full rounded-md border border-line bg-surface px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none transition-colors"
                />
              </div>
            </div>
            );
          })}
        </div>
      </section>
    </form>
  );
}
