import { InvestigationDetails } from '../engine/types.ts';

interface PolicyTimelineProps {
  details: InvestigationDetails;
}

export function PolicyTimeline({ details }: PolicyTimelineProps) {
  // Sort chronologically when dates are present, otherwise preserve submission order
  const timelineDocs = [...details.documentAnalyses]
    .filter(
      (d) =>
        d.extractedRequirements.length > 0 ||
        d.extractedExceptions.length > 0 ||
        d.corrects.length > 0 ||
        d.supersedes.length > 0 ||
        d.supersededBy.length > 0 ||
        d.type === 'policy'
    )
    .sort((a, b) => {
      const da = a.date ? Date.parse(a.date) : NaN;
      const db = b.date ? Date.parse(b.date) : NaN;
      if (!isNaN(da) && !isNaN(db)) return da - db;
      if (!isNaN(da)) return -1;
      if (!isNaN(db)) return 1;
      return 0;
    });

  const controllingPolicies = timelineDocs.filter(
    (d) =>
      d.extractedRequirements.length > 0 &&
      d.authorityTier === 'official' &&
      d.effectiveStatus === 'active'
  );

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Policy Authority Timeline</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Chronological & authority progression. Authority is determined by official final status and explicit supersession links, never by recency alone.
          </p>
        </div>
        <div className="text-xs font-mono text-cyan-700 dark:text-cyan-300">
          Controlling Policy:{' '}
          {controllingPolicies.length > 0 ? controllingPolicies.map((p) => p.id).join(', ') : 'None Active'}
        </div>
      </div>

      {timelineDocs.length === 0 ? (
        <p className="text-xs text-slate-500">No policy or correction lineage events found in this investigation.</p>
      ) : (
        <div className="relative space-y-3 pl-5 border-l border-slate-200 dark:border-slate-800">
          {timelineDocs.map((doc, idx) => {
            const isControlling = controllingPolicies.some((p) => p.id === doc.id);
            const statusColor = isControlling
              ? 'text-emerald-700 dark:text-emerald-400'
              : doc.effectiveStatus === 'draft'
              ? 'text-amber-700 dark:text-amber-400'
              : doc.effectiveStatus === 'superseded'
              ? 'text-slate-500 dark:text-slate-400'
              : 'text-cyan-700 dark:text-cyan-300';

            return (
              <div
                key={doc.id}
                className="relative rounded-lg border border-slate-200 dark:border-slate-800/80 bg-slate-50 dark:bg-[#060B16] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <span
                  aria-hidden="true"
                  className={`absolute -left-[25px] top-4 h-2.5 w-2.5 rounded-full border border-white dark:border-[#060B16] ${
                    isControlling
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : doc.effectiveStatus === 'draft'
                      ? 'bg-amber-500 dark:bg-amber-400'
                      : doc.effectiveStatus === 'superseded'
                      ? 'bg-slate-400 dark:bg-slate-600'
                      : 'bg-cyan-600 dark:bg-cyan-400'
                  }`}
                />

                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{doc.id}</span>
                    <span className="text-slate-400 dark:text-slate-500">·</span>
                    <span className="text-slate-900 dark:text-slate-200 font-medium">{doc.type.replace(/_/g, ' ')}</span>
                    <span className="text-slate-400 dark:text-slate-500">·</span>
                    <span className={statusColor}>
                      {isControlling ? 'Controlling Final Policy' : `${doc.authorityTier} ${doc.status}`}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500">·</span>
                    <span className="font-mono text-slate-600 dark:text-slate-400">
                      {doc.date ? `Date: ${doc.date}` : `Sequence #${idx + 1}`}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    {doc.supersedes.length > 0 && `Supersedes ${doc.supersedes.join(', ')}. `}
                    {doc.supersededBy.length > 0 && `Superseded by ${doc.supersededBy.join(', ')}. `}
                    {doc.reason}
                  </div>
                </div>

                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  {doc.extractedRequirements.length > 0
                    ? `${doc.extractedRequirements.length} rule(s)`
                    : doc.corrects.length > 0
                    ? `Correction`
                    : doc.extractedExceptions.length > 0
                    ? `Waiver/Exception`
                    : `Record`}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
