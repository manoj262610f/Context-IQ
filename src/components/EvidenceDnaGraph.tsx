import { useEffect, useState } from 'react';
import type { InvestigationDetails } from '../engine/types.ts';
import { verdictLabel } from '../lib/terminology.ts';

interface EvidenceDnaGraphProps {
  details: InvestigationDetails;
}

interface GraphNode {
  id: string;
  label: string;
  category:
    | 'final_policy'
    | 'draft_policy'
    | 'student_record'
    | 'correction'
    | 'exception'
    | 'superseded'
    | 'conflicting'
    | 'unofficial'
    | 'excluded';
  selected: boolean;
  col: number;
  row: number;
}

interface GraphEdge {
  from: string;
  to: string;
  label: string;
  kind: 'supersedes' | 'corrects' | 'conflicts' | 'proves' | 'waives' | 'draft_replaced';
}

export function EvidenceDnaGraph({ details }: EvidenceDnaGraphProps) {
  const selectedSet = new Set(details.evidence);
  const colBuckets: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [] };

  const nodes: GraphNode[] = details.documentAnalyses.map((doc) => {
    const selected = selectedSet.has(doc.id);
    let category: GraphNode['category'] = 'excluded';
    let col = 0;

    if (doc.roleInDecision === 'conflict_participant') {
      category = 'conflicting';
      col = doc.extractedRequirements.length > 0 ? 1 : 2;
    } else if (doc.effectiveStatus === 'draft') {
      category = 'draft_policy';
      col = 0;
    } else if (doc.effectiveStatus === 'superseded') {
      category = 'superseded';
      col = 0;
    } else if (doc.authorityTier === 'unofficial') {
      category = 'unofficial';
      col = 0;
    } else if (doc.extractedExceptions.length > 0) {
      category = 'exception';
      col = 1;
    } else if (doc.extractedRequirements.length > 0 && doc.effectiveStatus === 'active') {
      category = 'final_policy';
      col = 1;
    } else if (doc.corrects.length > 0) {
      category = 'correction';
      col = 2;
    } else if (doc.extractedFacts.length > 0 && doc.effectiveStatus === 'active') {
      category = 'student_record';
      col = 2;
    } else {
      category = 'excluded';
      col = 0;
    }

    const node: GraphNode = {
      id: doc.id,
      label: doc.type.replace(/_/g, ' '),
      category,
      selected,
      col,
      row: colBuckets[col].length,
    };
    colBuckets[col].push(node);
    return node;
  });

  const maxRows = Math.max(colBuckets[0].length, colBuckets[1].length, colBuckets[2].length, 1);
  const nodeHeight = 46;
  const rowGap = 14;
  const svgHeight = Math.max(260, maxRows * (nodeHeight + rowGap) + 52);
  const colX: Record<number, number> = { 0: 28, 1: 268, 2: 518, 3: 768 };

  const nodePos = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    nodePos.set(n.id, { x: colX[n.col], y: 30 + n.row * (nodeHeight + rowGap) });
  }
  const verdictPos = { x: colX[3], y: Math.max(44, svgHeight / 2 - 30) };

  const edges: GraphEdge[] = [];
  for (const doc of details.documentAnalyses) {
    for (const targetId of doc.supersedes) {
      edges.push({
        from: targetId,
        to: doc.id,
        label: doc.corrects.includes(targetId) ? 'corrects' : 'supersedes',
        kind: doc.corrects.includes(targetId) ? 'corrects' : 'supersedes',
      });
    }
    for (const finId of doc.supersededBy) {
      if (!edges.some((e) => e.from === doc.id && e.to === finId)) {
        edges.push({
          from: doc.id,
          to: finId,
          label: doc.effectiveStatus === 'draft' ? 'replaced by final' : 'superseded by',
          kind: doc.effectiveStatus === 'draft' ? 'draft_replaced' : 'supersedes',
        });
      }
    }
    if (selectedSet.has(doc.id)) {
      edges.push({
        from: doc.id,
        to: '__VERDICT__',
        label: doc.extractedExceptions.length > 0 ? 'waives' : 'proves',
        kind: doc.extractedExceptions.length > 0 ? 'waives' : 'proves',
      });
    }
  }

  for (const conflict of details.unresolvedConflicts) {
    if (conflict.docIds.length >= 2) {
      for (let i = 0; i < conflict.docIds.length - 1; i++) {
        edges.push({
          from: conflict.docIds[i],
          to: conflict.docIds[i + 1],
          label: 'conflicts',
          kind: 'conflicts',
        });
      }
    }
  }

  const [selectedNodeId, setSelectedNodeId] = useState<string>(details.evidence[0] ?? nodes[0]?.id ?? '');
  useEffect(() => {
    setSelectedNodeId(details.evidence[0] ?? details.documentAnalyses[0]?.id ?? '');
  }, [details.caseId, details.evidence, details.documentAnalyses]);
  const activeAnalysis = details.documentAnalyses.find((d) => d.id === selectedNodeId);

  const relatedReqs = details.requirementEvaluations.filter(
    (ev) =>
      ev.policyDocIds.includes(selectedNodeId) ||
      ev.supportingDocIds.includes(selectedNodeId) ||
      ev.conflictingDocIds.includes(selectedNodeId) ||
      ev.exceptionDocIds.includes(selectedNodeId)
  );

  const alternativesForNode = relatedReqs.flatMap((ev) => {
    const others = [...ev.policyDocIds, ...ev.supportingDocIds, ...ev.exceptionDocIds].filter(
      (id) => id !== selectedNodeId
    );
    return others.map((id) => `${id} (${ev.label})`);
  });

  // Theme-adaptive SVG fills via CSS custom properties defined in index.css
  const nodeStyle = (n: GraphNode) => {
    if (n.selected) {
      return {
        fill: 'var(--accent-soft)',
        stroke: 'var(--accent)',
        text: 'var(--ink)',
        sub: 'var(--accent)',
      };
    }
    if (n.category === 'conflicting') {
      return {
        fill: 'var(--surface)',
        stroke: 'var(--verdict-ineligible)',
        text: 'var(--verdict-ineligible)',
        sub: 'var(--ink-muted)',
      };
    }
    if (n.category === 'superseded' || n.category === 'draft_policy') {
      return {
        fill: 'var(--surface-subtle)',
        stroke: 'var(--verdict-insufficient)',
        text: 'var(--ink)',
        sub: 'var(--verdict-insufficient)',
      };
    }
    return {
      fill: 'var(--surface)',
      stroke: 'var(--line)',
      text: 'var(--ink-muted)',
      sub: 'var(--ink-muted)',
    };
  };

  const verdictStroke =
    details.decision === 'eligible'
      ? 'var(--verdict-eligible)'
      : details.decision === 'ineligible'
      ? 'var(--verdict-ineligible)'
      : 'var(--verdict-insufficient)';

  return (
    <section className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-medium text-ink">
            Document authority relationships
          </h2>
          <p className="text-sm text-ink-muted max-w-2xl">
            How governing policies, corrections, conflicts, and excluded records connect to the outcome. Select any document to inspect its role.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted shrink-0">
          <span className="text-[#1b4332] dark:text-[#6ab592] font-medium">Cited proof</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#8a5a12] dark:text-[#e0ae5e]">Draft / replaced</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#8c2323] dark:text-[#e07a7a]">Conflict</span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Clean Editorial SVG Diagram */}
        <div className="xl:col-span-8 rounded-md border border-line bg-surface overflow-x-auto">
          <svg
            viewBox={`0 0 960 ${svgHeight}`}
            className="w-full min-w-[700px]"
            role="img"
            aria-label="Evidence dependency graph"
          >
            <defs>
              <marker id="arrow-accent" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
              </marker>
              <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--verdict-insufficient)" />
              </marker>
              <marker id="arrow-rose" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--verdict-ineligible)" />
              </marker>
            </defs>

            <text x={28} y={18} fill="var(--ink-muted)" fontSize="10" fontFamily="var(--font-sans)" fontWeight="600">
              Excluded or replaced
            </text>
            <text x={268} y={18} fill="var(--ink-muted)" fontSize="10" fontFamily="var(--font-sans)" fontWeight="600">
              Policies and exceptions
            </text>
            <text x={518} y={18} fill="var(--ink-muted)" fontSize="10" fontFamily="var(--font-sans)" fontWeight="600">
              Facts and corrections
            </text>
            <text x={768} y={18} fill="var(--ink-muted)" fontSize="10" fontFamily="var(--font-sans)" fontWeight="600">
              Outcome
            </text>

            {edges.map((edge, idx) => {
              const p1 = nodePos.get(edge.from);
              const p2 = edge.to === '__VERDICT__' ? verdictPos : nodePos.get(edge.to);
              if (!p1 || !p2) return null;

              const x1 = p1.x + 170;
              const y1 = p1.y + 23;
              const x2 = p2.x;
              const y2 = edge.to === '__VERDICT__' ? p2.y + 30 : p2.y + 23;

              const stroke =
                edge.kind === 'proves' || edge.kind === 'waives'
                  ? 'var(--accent)'
                  : edge.kind === 'conflicts'
                  ? 'var(--verdict-ineligible)'
                  : 'var(--verdict-insufficient)';
              const marker =
                edge.kind === 'proves' || edge.kind === 'waives'
                  ? 'url(#arrow-accent)'
                  : edge.kind === 'conflicts'
                  ? 'url(#arrow-rose)'
                  : 'url(#arrow-amber)';

              const cx1 = (x1 + x2) / 2;
              const d =
                Math.abs(x1 - x2) < 40
                  ? `M ${x1} ${y1} C ${x1 + 50} ${y1}, ${x2 + 50} ${y2}, ${x2 + 170} ${y2}`
                  : `M ${x1} ${y1} C ${cx1} ${y1}, ${cx1} ${y2}, ${x2} ${y2}`;

              return (
                <path
                  key={idx}
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={edge.kind === 'proves' ? 1.6 : 1.15}
                  strokeDasharray={edge.kind === 'supersedes' || edge.kind === 'draft_replaced' ? '4 3' : undefined}
                  opacity={edge.kind === 'proves' ? 0.9 : 0.65}
                  markerEnd={marker}
                />
              );
            })}

            {nodes.map((n) => {
              const pos = nodePos.get(n.id)!;
              const colors = nodeStyle(n);
              const isFocused = selectedNodeId === n.id;

              return (
                <g
                  key={n.id}
                  transform={`translate(${pos.x}, ${pos.y})`}
                  onClick={() => setSelectedNodeId(n.id)}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    width={170}
                    height={nodeHeight}
                    rx={6}
                    fill={colors.fill}
                    stroke={isFocused ? 'var(--ink)' : colors.stroke}
                    strokeWidth={isFocused ? 1.8 : n.selected ? 1.4 : 1}
                  />
                  <text x={12} y={19} fill={colors.text} fontSize="11.5" fontWeight="600" fontFamily="var(--font-mono)">
                    {n.id}
                  </text>
                  <text x={12} y={35} fill={colors.sub} fontSize="10" fontFamily="var(--font-sans)">
                    {n.label}{n.selected ? ' · cited' : ''}
                  </text>
                </g>
              );
            })}

            <g transform={`translate(${verdictPos.x}, ${verdictPos.y})`}>
              <rect
                width={164}
                height={60}
                rx={6}
                fill="var(--surface)"
                stroke={verdictStroke}
                strokeWidth={1.8}
              />
              <text x={14} y={26} fill={verdictStroke} fontSize="13" fontWeight="600" fontFamily="var(--font-display)">
                {verdictLabel(details.decision)}
              </text>
              <text x={14} y={45} fill="var(--ink-muted)" fontSize="10.5" fontFamily="var(--font-sans)">
                {details.evidence.length} cited document{details.evidence.length === 1 ? '' : 's'}
              </text>
            </g>
          </svg>
        </div>

        {/* Open Inspector Column */}
        <aside className="xl:col-span-4 space-y-5 xl:pt-1">
          {activeAnalysis ? (
            <>
              <div className="flex items-baseline justify-between border-b border-line pb-3 gap-3">
                <div>
                  <div className="font-mono text-base font-semibold text-ink">{activeAnalysis.id}</div>
                  <div className="text-xs text-ink-muted mt-0.5">
                    {activeAnalysis.type.replace(/_/g, ' ')} · {activeAnalysis.authorityTier} · {activeAnalysis.status}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium shrink-0 ${
                    selectedSet.has(activeAnalysis.id)
                      ? 'text-[#1b4332] dark:text-[#6ab592]'
                      : activeAnalysis.isSuperseded || activeAnalysis.supersededBy.length > 0
                      ? 'text-[#8a5a12] dark:text-[#e0ae5e]'
                      : 'text-ink-muted'
                  }`}
                >
                  {selectedSet.has(activeAnalysis.id)
                    ? 'Essential evidence'
                    : activeAnalysis.isSuperseded || activeAnalysis.supersededBy.length > 0
                    ? 'Replaced'
                    : 'Excluded'}
                </span>
              </div>

              <dl className="space-y-4 text-xs">
                <div className="space-y-1">
                  <dt className="font-medium text-ink-muted">What it establishes</dt>
                  <dd className="text-sm text-ink space-y-1 leading-relaxed">
                    {activeAnalysis.extractedRequirements.map((r) => (
                      <div key={r.id}>
                        Policy rule: {r.label} ({r.op} {Array.isArray(r.targetValue) ? r.targetValue.join(', ') : String(r.targetValue)})
                      </div>
                    ))}
                    {activeAnalysis.extractedFacts.map((f, i) => (
                      <div key={i}>
                        Verified record: {f.label} = {String(f.value)}
                      </div>
                    ))}
                    {activeAnalysis.extractedExceptions.map((ex, i) => (
                      <div key={i}>
                        Approved exception: {ex.key} {ex.waivesRequirement ? 'waived' : `relaxed to ${String(ex.relaxedValue)}`}
                      </div>
                    ))}
                    {activeAnalysis.extractedRequirements.length === 0 &&
                      activeAnalysis.extractedFacts.length === 0 &&
                      activeAnalysis.extractedExceptions.length === 0 && (
                        <div className="text-ink-muted">No applicable policy or fact extracted for this scope.</div>
                      )}
                  </dd>
                </div>

                <div className="space-y-1 pt-3 border-t border-line">
                  <dt className="font-medium text-ink-muted">Linked requirements</dt>
                  <dd className="text-sm text-ink leading-relaxed">
                    {relatedReqs.length > 0
                      ? relatedReqs.map((r) => `${r.label} (${r.status})`).join(', ')
                      : 'Not linked to any requirement in the final proof.'}
                  </dd>
                </div>

                <div className="space-y-1 pt-3 border-t border-line">
                  <dt className="font-medium text-ink-muted">Why it is included or excluded</dt>
                  <dd className="text-sm text-ink leading-relaxed">{activeAnalysis.reason}</dd>
                </div>

                <div className="space-y-1 pt-3 border-t border-line">
                  <dt className="font-medium text-ink-muted">Alternative records</dt>
                  <dd className="text-sm text-ink-muted leading-relaxed">
                    {alternativesForNode.length > 0
                      ? Array.from(new Set(alternativesForNode)).join('; ')
                      : 'No alternative active record covers this obligation.'}
                  </dd>
                </div>
              </dl>
            </>
          ) : (
            <p className="text-sm text-ink-muted">Select a document in the diagram to inspect its role.</p>
          )}
        </aside>
      </div>
    </section>
  );
}
