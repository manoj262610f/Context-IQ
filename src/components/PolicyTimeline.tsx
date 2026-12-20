import type { InvestigationDetails } from '../engine/types.ts';
import { documentTypeLabel } from '../lib/terminology.ts';

interface PolicyTimelineProps {
  details: InvestigationDetails;
}

export function PolicyTimeline({ details }: PolicyTimelineProps) {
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
      if (!isNaN(da) && !isNaN(db) && da !== db) return da - db;
      if (!isNaN(da) && isNaN(db)) return -1;
      if (isNaN(da) && !isNaN(db)) return 1;
      // Tie-break deterministically by authority tier, active/final precedence, then ID
      const authRank = (tier: string) => (tier === 'official' ? 0 : 1);
      if (authRank(a.authorityTier) !== authRank(b.authorityTier)) {
        return authRank(a.authorityTier) - authRank(b.authorityTier);
      }
      const statusRank = (d: typeof a) =>
        d.effectiveStatus === 'active'
          ? 0
          : d.effectiveStatus === 'superseded' || d.isSuperseded
          ? 1
          : d.effectiveStatus === 'draft'
          ? 2
          : 3;
      if (statusRank(a) !== statusRank(b)) return statusRank(a) - statusRank(b);
      return a.id.localeCompare(b.id);
    });

  const controllingIdSet = new Set(
    details.controllingPolicyIds ??
      details.documentAnalyses
        .filter((d) => d.extractedRequirements.length > 0 && d.authorityTier === 'official' && d.effectiveStatus === 'active')
        .map((d) => d.id)
  );
  const controllingPolicies = timelineDocs.filter((d) => controllingIdSet.has(d.id));

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-medium text-ink">
            Document Authority Timeline
          </h2>
          <p className="text-sm text-ink-muted max-w-2xl">
            Authority is determined by official final status, relevance to this case, effective dates, and replacement links — never by recency alone.
          </p>
        </div>
        <div className="text-xs text-ink-muted shrink-0">
          Governing policy:{' '}
          <span className="font-mono font-medium text-accent">
            {controllingPolicies.length > 0 ? controllingPolicies.map((p) => p.id).join(', ') : 'None active'}
          </span>
        </div>
      </div>

      {timelineDocs.length === 0 ? (
        <p className="text-sm text-ink-muted py-4">
          No policy or correction timeline events were found in this case.
        </p>
      ) : (
        <ol className="divide-y divide-line border-b border-line">
          {timelineDocs.map((doc, idx) => {
            const isControlling = controllingIdSet.has(doc.id);
            const isOutOfScope = doc.effectiveStatus === 'excluded_unrelated';
            const statusColor = isControlling
              ? 'text-[#1b4332] dark:text-[#6ab592] font-semibold'
              : doc.effectiveStatus === 'draft'
              ? 'text-[#8a5a12] dark:text-[#e0ae5e] font-medium'
              : doc.effectiveStatus === 'superseded' || isOutOfScope
              ? 'text-ink-muted'
              : 'text-ink font-medium';

            const statusLabel = isControlling
              ? 'Governing policy'
              : isOutOfScope
              ? `Not relevant to this case${doc.driveScope ? ` (${doc.driveScope})` : ''}`
              : doc.effectiveStatus === 'superseded' || doc.isSuperseded
              ? 'Replaced by a newer authoritative document'
              : doc.effectiveStatus === 'draft'
              ? 'Draft — not final'
              : `${doc.authorityTier} ${doc.status}`;

            const reasonMentionsSupersession = /supersed|replac/i.test(doc.reason);

            return (
              <li
                key={doc.id}
                className="py-4 flex flex-col sm:flex-row sm:items-baseline justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs">
                    <span className="font-mono font-semibold text-ink">{doc.id}</span>
                    <span className="text-ink-muted" aria-hidden="true">·</span>
                    <span className="text-ink font-medium">{documentTypeLabel(doc.type)}</span>
                    <span className="text-ink-muted" aria-hidden="true">·</span>
                    <span className={statusColor}>{statusLabel}</span>
                    <span className="text-ink-muted" aria-hidden="true">·</span>
                    <span className="text-ink-muted tabular-nums font-mono">
                      {doc.date
                        ? doc.date
                        : doc.effectiveFrom
                        ? `from ${doc.effectiveFrom}`
                        : `step ${idx + 1}`}
                    </span>
                  </div>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    {doc.supersedes.length > 0 && !reasonMentionsSupersession && `Replaces ${doc.supersedes.join(', ')}. `}
                    {doc.supersededBy.length > 0 && !reasonMentionsSupersession && `Replaced by ${doc.supersededBy.join(', ')}. `}
                    {doc.reason}
                  </p>
                </div>

                <div className="text-xs text-ink-muted shrink-0 whitespace-nowrap">
                  {doc.extractedRequirements.length > 0
                    ? `${doc.extractedRequirements.length} criterion${doc.extractedRequirements.length === 1 ? '' : 'a'}`
                    : doc.corrects.length > 0
                    ? 'Correction'
                    : doc.extractedExceptions.length > 0
                    ? 'Approved exception'
                    : 'Record'}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
