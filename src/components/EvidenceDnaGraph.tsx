import { useState } from 'react';
import { InvestigationDetails } from '../engine/types.ts';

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

  // Build categorized nodes for clean layered SVG layout (max 4 columns)
  // Col 0: Draft / Superseded / Unofficial sources
  // Col 1: Final Policies & Exceptions
  // Col 2: Active Student Records / Corrections / Conflicts
  // Col 3: Verdict Node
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

  // Cap visible nodes nicely or expand SVG height dynamically
  const maxRows = Math.max(colBuckets[0].length, colBuckets[1].length, colBuckets[2].length, 1);
  const nodeHeight = 46;
  const rowGap = 14;
  const svgHeight = Math.max(280, maxRows * (nodeHeight + rowGap) + 48);
  const colX: Record<number, number> = { 0: 32, 1: 270, 2: 520, 3: 770 };

  const nodePos = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    const x = colX[n.col];
    const y = 24 + n.row * (nodeHeight + rowGap);
    nodePos.set(n.id, { x, y });
  }
  const verdictPos = { x: colX[3], y: Math.max(40, svgHeight / 2 - 28) };

  // Build relationship edges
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
  const activeAnalysis = details.documentAnalyses.find((d) => d.id === selectedNodeId);

  // Compute detailed explanation for the inspected document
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

  const nodeColorClasses = (n: GraphNode) => {
    if (n.selected) {
      return { fill: '#082F49', stroke: '#22D3EE', text: '#ECFEFF' };
    }
    if (n.category === 'conflicting') {
      return { fill: '#3B0A17', stroke: '#FB7185', text: '#FFE4E6' };
    }
    if (n.category === 'superseded' || n.category === 'draft_policy') {
      return { fill: '#1E1B0E', stroke: '#F59E0B', text: '#FEF3C7' };
    }
    return { fill: '#0F172A', stroke: '#334155', text: '#94A3B8' };
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Evidence DNA Dependency Graph</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Interactive provenance graph linking policies, corrections, conflicts, and excluded noise to the final proof set. Click any node to inspect its necessity.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
          <span className="text-cyan-700 dark:text-cyan-300">Cyan border: Selected Evidence</span>
          <span className="text-amber-700 dark:text-amber-300">Amber: Draft / Superseded</span>
          <span className="text-rose-700 dark:text-rose-300">Rose: Conflict</span>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Interactive SVG Canvas */}
        <div className="xl:col-span-8 rounded-lg border border-slate-300 dark:border-slate-800 bg-[#060B16] overflow-x-auto">
          <svg
            viewBox={`0 0 960 ${svgHeight}`}
            className="w-full min-w-[720px]"
            role="img"
            aria-label="Evidence dependency graph"
          >
            <defs>
              <marker id="arrow-cyan" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#22D3EE" />
              </marker>
              <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#F59E0B" />
              </marker>
              <marker id="arrow-rose" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#FB7185" />
              </marker>
            </defs>

            {/* Column headers */}
            <text x={32} y={16} fill="#64748B" fontSize="10" fontFamily="monospace">EXCLUDED / SUPERSEDED</text>
            <text x={270} y={16} fill="#64748B" fontSize="10" fontFamily="monospace">POLICIES & EXCEPTIONS</text>
            <text x={520} y={16} fill="#64748B" fontSize="10" fontFamily="monospace">FACTS & CORRECTIONS</text>
            <text x={770} y={16} fill="#64748B" fontSize="10" fontFamily="monospace">VERDICT</text>

            {/* Edges */}
            {edges.map((edge, idx) => {
              const p1 = nodePos.get(edge.from);
              const p2 = edge.to === '__VERDICT__' ? verdictPos : nodePos.get(edge.to);
              if (!p1 || !p2) return null;

              const x1 = p1.x + 170;
              const y1 = p1.y + 23;
              const x2 = edge.to === '__VERDICT__' ? p2.x : p2.x;
              const y2 = edge.to === '__VERDICT__' ? p2.y + 28 : p2.y + 23;

              const stroke =
                edge.kind === 'proves' || edge.kind === 'waives'
                  ? '#22D3EE'
                  : edge.kind === 'conflicts'
                  ? '#FB7185'
                  : '#F59E0B';
              const marker =
                edge.kind === 'proves' || edge.kind === 'waives'
                  ? 'url(#arrow-cyan)'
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
                  strokeWidth={edge.kind === 'proves' ? 1.8 : 1.25}
                  strokeDasharray={edge.kind === 'supersedes' || edge.kind === 'draft_replaced' ? '4 3' : undefined}
                  opacity={0.75}
                  markerEnd={marker}
                />
              );
            })}

            {/* Document Nodes */}
            {nodes.map((n) => {
              const pos = nodePos.get(n.id)!;
              const colors = nodeColorClasses(n);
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
                    rx={8}
                    fill={colors.fill}
                    stroke={isFocused ? '#FFFFFF' : colors.stroke}
                    strokeWidth={isFocused ? 2 : n.selected ? 1.6 : 1}
                  />
                  <text x={12} y={19} fill={colors.text} fontSize="12" fontWeight="600" fontFamily="monospace">
                    {n.id}
                  </text>
                  <text x={12} y={35} fill={n.selected ? '#A5F3FC' : '#94A3B8'} fontSize="10">
                    {n.label} {n.selected ? '· CITED' : ''}
                  </text>
                </g>
              );
            })}

            {/* Final Verdict Node */}
            <g transform={`translate(${verdictPos.x}, ${verdictPos.y})`}>
              <rect
                width={160}
                height={56}
                rx={10}
                fill={
                  details.decision === 'eligible'
                    ? '#052E16'
                    : details.decision === 'ineligible'
                    ? '#4C0519'
                    : '#451A03'
                }
                stroke={
                  details.decision === 'eligible'
                    ? '#10B981'
                    : details.decision === 'ineligible'
                    ? '#F43F5E'
                    : '#F59E0B'
                }
                strokeWidth={1.8}
              />
              <text x={14} y={24} fill="#FFFFFF" fontSize="12" fontWeight="700" fontFamily="monospace">
                {details.decision.toUpperCase()}
              </text>
              <text x={14} y={42} fill="#CBD5E1" fontSize="10" fontFamily="monospace">
                Evidence: {details.evidence.length} doc(s)
              </text>
            </g>
          </svg>
        </div>

        {/* Node Explanation Inspector */}
        <div className="xl:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-4 space-y-4">
          {activeAnalysis ? (
            <>
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <div className="font-mono text-base font-semibold text-cyan-700 dark:text-cyan-300">{activeAnalysis.id}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {activeAnalysis.type} · {activeAnalysis.authorityTier} · {activeAnalysis.status}
                  </div>
                </div>
                <span
                  className={`text-xs font-medium ${
                    selectedSet.has(activeAnalysis.id) ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {selectedSet.has(activeAnalysis.id) ? 'Selected Evidence' : 'Excluded'}
                </span>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400 font-medium">What Fact / Rule It Proves</div>
                  <div className="mt-1 text-slate-800 dark:text-slate-200 space-y-1">
                    {activeAnalysis.extractedRequirements.map((r) => (
                      <div key={r.id}>
                        Policy rule: {r.label} ({r.op} {Array.isArray(r.targetValue) ? r.targetValue.join(', ') : String(r.targetValue)})
                      </div>
                    ))}
                    {activeAnalysis.extractedFacts.map((f, i) => (
                      <div key={i}>
                        Verified student fact: {f.label} = {String(f.value)}
                      </div>
                    ))}
                    {activeAnalysis.extractedExceptions.map((ex, i) => (
                      <div key={i}>
                        Official exception: {ex.key} {ex.waivesRequirement ? 'waived' : `relaxed to ${String(ex.relaxedValue)}`}
                      </div>
                    ))}
                    {activeAnalysis.extractedRequirements.length === 0 &&
                      activeAnalysis.extractedFacts.length === 0 &&
                      activeAnalysis.extractedExceptions.length === 0 && (
                        <div className="text-slate-500 dark:text-slate-400">No applicable policy or student fact extracted for this scope.</div>
                      )}
                  </div>
                </div>

                <div>
                  <div className="text-slate-500 dark:text-slate-400 font-medium">Which Requirement It Satisfies / Affects</div>
                  <div className="mt-1 text-slate-800 dark:text-slate-200">
                    {relatedReqs.length > 0
                      ? relatedReqs.map((r) => `${r.label} (${r.status})`).join(', ')
                      : 'Not linked to any requirement in the final proof.'}
                  </div>
                </div>

                <div>
                  <div className="text-slate-500 dark:text-slate-400 font-medium">Why It Is Necessary / Excluded</div>
                  <p className="mt-1 text-slate-700 dark:text-slate-300 leading-relaxed">{activeAnalysis.reason}</p>
                </div>

                <div>
                  <div className="text-slate-500 dark:text-slate-400 font-medium">Alternatives Available</div>
                  <div className="mt-1 text-slate-700 dark:text-slate-300">
                    {alternativesForNode.length > 0
                      ? Array.from(new Set(alternativesForNode)).join('; ')
                      : 'No alternative active record covers this exact obligation.'}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">Select a node on the Evidence DNA graph to inspect its proof role.</p>
          )}
        </div>
      </div>
    </section>
  );
}
