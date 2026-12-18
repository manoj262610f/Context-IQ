import { useState } from 'react';
import { FileUp, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ContextDocument, ContextWarRequest } from '../engine/types.ts';

interface InvestigationViewProps {
  defaultUseAi: boolean;
  geminiConfigured: boolean;
  onRunInvestigation: (request: ContextWarRequest, useAi: boolean) => Promise<void>;
  running: boolean;
  error: string | null;
}

const PRESETS: Record<string, ContextWarRequest> = {
  demo_cw001: {
    case_id: 'CW-001',
    question: 'Does the student qualify for the Nexa placement drive?',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Minimum CGPA 7.0 and zero active backlogs.' },
      { id: 'D2', type: 'policy', authority: 'official', status: 'draft', content: 'Minimum CGPA 7.5.' },
      { id: 'D3', type: 'student_record', authority: 'official', content: 'Asha CGPA is 7.2.' },
      { id: 'D5', type: 'student_record', authority: 'official', content: 'Asha has zero active backlogs.' },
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
};

export function InvestigationView({
  defaultUseAi,
  geminiConfigured,
  onRunInvestigation,
  running,
  error,
}: InvestigationViewProps) {
  const [caseId, setCaseId] = useState('CW-001');
  const [question, setQuestion] = useState('Does the student qualify for the Nexa placement drive?');
  const [documents, setDocuments] = useState<ContextDocument[]>(PRESETS.demo_cw001.documents);
  const [useAi, setUseAi] = useState(defaultUseAi);
  const [showJsonImport, setShowJsonImport] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const loadPreset = (key: string) => {
    const preset = PRESETS[key];
    if (!preset) return;
    setCaseId(preset.case_id);
    setQuestion(preset.question);
    setDocuments(preset.documents.map((d) => ({ ...d })));
    setJsonError(null);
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
  };

  const removeDocument = (index: number) => {
    setDocuments(documents.filter((_, i) => i !== index));
  };

  const updateDocument = (index: number, patch: Partial<ContextDocument>) => {
    setDocuments(documents.map((doc, i) => (i === index ? { ...doc, ...patch } : doc)));
  };

  const handleImportJson = () => {
    setJsonError(null);
    try {
      const parsed = JSON.parse(jsonInput);
      if (Array.isArray(parsed)) {
        if (parsed.length > 30) {
          setJsonError('Imported array exceeds the 30-document limit.');
          return;
        }
        setDocuments(parsed as ContextDocument[]);
        setShowJsonImport(false);
        setJsonInput('');
      } else if (parsed && typeof parsed === 'object') {
        const req = parsed as Partial<ContextWarRequest>;
        if (typeof req.case_id === 'string') setCaseId(req.case_id);
        if (typeof req.question === 'string') setQuestion(req.question);
        if (Array.isArray(req.documents)) {
          if (req.documents.length > 30) {
            setJsonError('Imported documents exceed the 30-document limit.');
            return;
          }
          setDocuments(req.documents);
          setShowJsonImport(false);
          setJsonInput('');
        } else {
          setJsonError('JSON object must contain a "documents" array.');
        }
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
      },
      useAi
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Top Action & Preset Bar */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="font-display text-lg font-semibold text-white">New Eligibility Investigation</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Submit up to 30 official and unofficial records for deterministic verification via the backend API.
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
            className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-400 focus:outline-none"
          >
            <option value="" disabled>
              Load Preset Case...
            </option>
            <option value="demo_cw001">CW-001 · Demo Eligible (Draft vs Final)</option>
            <option value="correction_cw007">CW-007 · Official Correction</option>
            <option value="conflict_cw009">CW-009 · Equal-Authority Conflict</option>
            <option value="exception_cw023">CW-023 · Official Policy Exception</option>
          </select>

          <button
            type="button"
            onClick={() => setShowJsonImport(!showJsonImport)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <FileUp className="h-3.5 w-3.5" />
            JSON Import
          </button>

          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Evaluating...' : 'Run Investigation'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-sm text-rose-300">
          {error}
        </div>
      )}

      {/* Optional JSON Import Panel */}
      {showJsonImport && (
        <div className="rounded-xl border border-cyan-500/30 bg-[#0B1222] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Import Investigation JSON</h2>
            <button
              type="button"
              onClick={() => setShowJsonImport(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <textarea
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            rows={7}
            placeholder='Paste full { "case_id": "...", "question": "...", "documents": [...] } or a documents array...'
            className="w-full rounded-lg border border-slate-800 bg-[#060B16] p-3 font-mono text-xs text-slate-200 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
          />
          {jsonError && <p className="text-xs text-rose-400">{jsonError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={handleImportJson}
              className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-medium text-white hover:bg-cyan-500 transition-colors"
            >
              Apply JSON Payload
            </button>
          </div>
        </div>
      )}

      {/* Case Metadata Inputs */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-3">
          <label htmlFor="case-id-input" className="block text-xs font-medium text-slate-400 mb-1.5">
            Case ID
          </label>
          <input
            id="case-id-input"
            type="text"
            value={caseId}
            onChange={(e) => setCaseId(e.target.value)}
            required
            placeholder="CW-001"
            className="w-full rounded-lg border border-slate-800 bg-[#060B16] px-3 py-2 font-mono text-sm text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <div className="lg:col-span-6">
          <label htmlFor="question-input" className="block text-xs font-medium text-slate-400 mb-1.5">
            Student Eligibility Question
          </label>
          <input
            id="question-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            required
            placeholder="Does the student qualify for the Nexa placement drive?"
            className="w-full rounded-lg border border-slate-800 bg-[#060B16] px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none"
          />
        </div>

        <div className="lg:col-span-3 flex flex-col justify-end">
          <label className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#060B16] px-3 py-2 cursor-pointer">
            <span className="flex items-center gap-2 text-xs text-slate-300">
              <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
              Gemini AI Assist
            </span>
            <input
              type="checkbox"
              checked={useAi}
              onChange={(e) => setUseAi(e.target.checked)}
              className="h-4 w-4 accent-cyan-500"
            />
          </label>
          <span className="mt-1 text-[11px] text-slate-500">
            {geminiConfigured ? 'Optional provenance extraction' : 'Engine runs deterministically without key'}
          </span>
        </div>
      </div>

      {/* Document Collection Editor */}
      <div className="rounded-xl border border-slate-800/80 bg-[#0B1222]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-sm font-semibold text-white">Document Collection</h2>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {documents.length} / 30 records
            </span>
          </div>
          <button
            type="button"
            onClick={addDocument}
            disabled={documents.length >= 30}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Document
          </button>
        </div>

        <div className="divide-y divide-slate-800/80">
          {documents.map((doc, idx) => (
            <div key={idx} className="p-5 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Document ID</label>
                  <input
                    type="text"
                    value={doc.id}
                    onChange={(e) => updateDocument(idx, { id: e.target.value })}
                    required
                    placeholder="D1"
                    className="w-full rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1.5 font-mono text-xs text-cyan-300 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Type</label>
                  <select
                    value={doc.type}
                    onChange={(e) => updateDocument(idx, { type: e.target.value })}
                    className="w-full rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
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
                  <label className="block text-[11px] text-slate-400 mb-1">Authority</label>
                  <select
                    value={doc.authority}
                    onChange={(e) => updateDocument(idx, { authority: e.target.value })}
                    className="w-full rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                  >
                    <option value="official">official</option>
                    <option value="unofficial">unofficial</option>
                    <option value="informal">informal</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Status</label>
                  <select
                    value={doc.status ?? ''}
                    onChange={(e) => updateDocument(idx, { status: e.target.value || undefined })}
                    className="w-full rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                  >
                    <option value="">unspecified</option>
                    <option value="final">final</option>
                    <option value="draft">draft</option>
                    <option value="superseded">superseded</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Date (Optional)</label>
                  <input
                    type="text"
                    value={doc.date ?? ''}
                    onChange={(e) => updateDocument(idx, { date: e.target.value || undefined })}
                    placeholder="2026-08-15"
                    className="w-full rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="block text-[11px] text-slate-400 mb-1">Supersedes ID</label>
                    <input
                      type="text"
                      value={doc.superseded_doc_id ?? (typeof doc.supersedes === 'string' ? doc.supersedes : '')}
                      onChange={(e) =>
                        updateDocument(idx, {
                          superseded_doc_id: e.target.value || undefined,
                          supersedes: e.target.value || undefined,
                        })
                      }
                      placeholder="e.g. D2"
                      className="w-full rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1.5 font-mono text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => removeDocument(idx)}
                    disabled={documents.length <= 1}
                    aria-label={`Remove document ${doc.id}`}
                    className="rounded-md border border-slate-800 p-1.5 text-slate-400 hover:border-rose-500/40 hover:text-rose-400 disabled:opacity-30 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <textarea
                  value={doc.content}
                  onChange={(e) => updateDocument(idx, { content: e.target.value })}
                  required
                  rows={2}
                  placeholder="Enter exact policy rule, student record, or correction text..."
                  className="w-full rounded-md border border-slate-800 bg-[#060B16] px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </form>
  );
}
