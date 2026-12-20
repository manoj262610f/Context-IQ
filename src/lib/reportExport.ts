import type { InvestigationDetails } from '../engine/types.ts';

function sanitizeFilename(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'context_iq_report';
}

export interface ExportResult {
  ok: boolean;
  filename?: string;
  error?: string;
}

function triggerDownload(content: string, filename: string, mimeType: string): ExportResult {
  try {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
      return { ok: false, error: 'Downloads are not available in this environment.' };
    }
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, filename };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to start file download.',
    };
  }
}

export function exportDecisionReportJson(details: InvestigationDetails): ExportResult {
  try {
    const payload = {
      schemaVersion: '1.0',
      generatedAt: new Date().toISOString(),
      caseId: details.caseId,
      question: details.question,
      asOfDate: details.asOfDate,
      decision: details.decision,
      verdictLabel: details.verdictLabel,
      evidence: details.evidence,
      apiResponse: {
        case_id: details.caseId,
        decision: details.decision,
        evidence: details.evidence,
      },
      controllingPolicyIds: details.controllingPolicyIds,
      supersededRecords: details.supersededRecords,
      documentRegistry: details.documentRegistry,
      decisionReport: details.decisionReport,
      citedPassages: details.citedPassages,
      requirementEvaluations: details.requirementEvaluations,
      unresolvedConflicts: details.unresolvedConflicts,
      missingInformation: details.missingInformation,
      documentComparisons: details.documentComparisons,
      proofValidation: details.proofValidation,
    };
    const serialized = JSON.stringify(payload, null, 2);
    // Validate serialized output is parseable JSON before downloading
    JSON.parse(serialized);
    return triggerDownload(
      serialized,
      `${sanitizeFilename(details.caseId)}_evidence_report.json`,
      'application/json;charset=utf-8'
    );
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to serialize JSON report.',
    };
  }
}

export function buildDecisionReportMarkdown(details: InvestigationDetails): string {
  const lines: string[] = [];
  lines.push(`# Context IQ — Evidence Decision Report`);
  lines.push('');
  lines.push(`- **Case ID:** \`${details.caseId}\``);
  lines.push(`- **Question:** ${details.question}`);
  lines.push(`- **Evaluated As Of:** ${details.asOfDate}`);
  lines.push(`- **Verdict:** **${details.verdictLabel}** (\`${details.decision}\`)`);
  lines.push(`- **Minimal Evidence Set (${details.evidence.length}/5):** \`[${details.evidence.join(', ')}]\``);
  lines.push(`- **Processing Latency:** ${details.processingTimeMs}ms`);
  lines.push('');
  lines.push('## Executive Summary');
  lines.push(details.decisionReport.executiveSummary);
  lines.push('');
  lines.push('## Controlling Documents & Verbatim Citations');
  if (details.decisionReport.controllingDocuments.length === 0) {
    lines.push('_None recorded._');
  } else {
    for (const doc of details.decisionReport.controllingDocuments) {
      lines.push(`### ${doc.docId} — ${doc.role}`);
      lines.push(`- **Authority Rationale:** ${doc.authorityRationale}`);
      lines.push(`- **Location:** Line ${doc.lineNumber} (chars ${doc.charStart}–${doc.charEnd})`);
      lines.push(`- **Verbatim Passage:**`);
      lines.push(`  > ${doc.quote.replace(/\n/g, '\n  > ')}`);
      lines.push('');
    }
  }

  lines.push('## Policy Requirement Evaluation');
  if (details.requirementEvaluations.length > 0) {
    lines.push('| Requirement | Policy Threshold | Observed | Status | Explanation |');
    lines.push('|---|---|---|---|---|');
    for (const ev of details.requirementEvaluations) {
      lines.push(
        `| ${ev.label} | ${ev.requiredDisplay} | ${ev.observedDisplay} | ${ev.status} | ${ev.explanation} |`
      );
    }
    lines.push('');
  } else {
    lines.push('_No active requirement evaluations._');
    lines.push('');
  }

  if (details.supersededRecords && details.supersededRecords.length > 0) {
    lines.push('## Superseded Records');
    for (const sup of details.supersededRecords) {
      lines.push(`- **${sup.docId}** (${sup.status}): ${sup.reason}`);
    }
    lines.push('');
  }

  if (details.decisionReport.rejectedDocuments.length > 0) {
    lines.push('## Rejected & Conflicting Documents');
    for (const rej of details.decisionReport.rejectedDocuments) {
      const statusSuffix = rej.status && rej.status !== rej.category ? `, status: ${rej.status}` : '';
      lines.push(`- **${rej.docId}** (${rej.category}${statusSuffix}): ${rej.reason}`);
      if (rej.quote) {
        lines.push(`  - Source excerpt: "${rej.quote.replace(/\n/g, ' ')}"`);
      }
    }
    lines.push('');
  }

  if (details.decisionReport.timelineSummary.length > 0) {
    lines.push('## Chronological Policy & Record Timeline');
    for (const t of details.decisionReport.timelineSummary) {
      lines.push(`${t.order}. **${t.docId}** (${t.dateLabel} · ${t.statusLabel}) — ${t.summary}`);
    }
    lines.push('');
  }

  if (details.decisionReport.uncertaintyNotes.length > 0) {
    lines.push('## Remaining Uncertainty & Safety Notes');
    for (const note of details.decisionReport.uncertaintyNotes) {
      lines.push(`- ${note}`);
    }
    lines.push('');
  }

  lines.push('## Deterministic Proof Validation');
  for (const check of details.proofValidation.checks) {
    lines.push(`- [x] ${check}`);
  }
  lines.push('');
  lines.push(`_${details.decisionReport.deterministicGuarantee}_`);
  return lines.join('\n');
}

export function exportDecisionReportMarkdown(details: InvestigationDetails): ExportResult {
  const md = buildDecisionReportMarkdown(details);
  return triggerDownload(
    md,
    `${sanitizeFilename(details.caseId)}_evidence_report.md`,
    'text/markdown;charset=utf-8'
  );
}

export function buildDecisionBriefMarkdown(details: InvestigationDetails): string {
  const lines: string[] = [];
  const docById = new Map(details.documentAnalyses.map((d) => [d.id, d]));
  const governingIds = details.controllingPolicyIds ?? [];
  const superseded = details.supersededRecords ?? [];
  const supersededSet = new Set(superseded.map((s) => s.docId));
  const otherExcluded = details.excludedDocuments.filter((e) => !supersededSet.has(e.docId));

  lines.push(`# Context IQ — Decision Brief (${details.caseId})`);
  lines.push('');
  lines.push(`- **Case ID:** \`${details.caseId}\``);
  lines.push(`- **Decision question:** ${details.question}`);
  lines.push(`- **Final verdict:** ${details.verdictLabel} (\`${details.decision}\`)`);
  lines.push(`- **Evaluated as of:** ${details.asOfDate}`);
  lines.push(`- **Evidence budget:** Analyzed ${details.documentAnalyses.length} · Cited ${details.evidence.length}/5 · Remaining slots ${Math.max(0, 5 - details.evidence.length)} · Excluded ${details.excludedDocuments.length}`);
  lines.push('');
  lines.push('## Plain-Language Explanation');
  lines.push(details.decisionReport.executiveSummary);
  lines.push('');
  lines.push('## Governing Policy and Authority');
  if (governingIds.length === 0) {
    lines.push('_No single governing policy applied to this case._');
  } else {
    for (const id of governingIds) {
      const doc = docById.get(id);
      if (doc) {
        lines.push(`- **${doc.id}**: ${doc.originalContent}`);
      }
    }
  }
  lines.push('');
  lines.push('## Essential Supporting Evidence');
  if (details.evidence.length === 0) {
    lines.push('_No complete supporting evidence set available._');
  } else {
    for (const id of details.evidence) {
      const doc = docById.get(id);
      const just = details.evidenceJustifications.find((j) => j.docId === id);
      lines.push(`- **${id}**${just ? ` (${just.role})` : ''}: ${just?.necessity ?? ''}`);
      if (doc) {
        lines.push(`  > ${doc.originalContent.replace(/\n/g, '\n  > ')}`);
      }
    }
  }
  lines.push('');
  if (details.requirementEvaluations.length > 0) {
    lines.push('## Criteria Checked');
    lines.push('| Criterion | Required | Verified record | Result | Summary |');
    lines.push('|---|---|---|---|---|');
    for (const ev of details.requirementEvaluations) {
      lines.push(`| ${ev.label} | ${ev.requiredDisplay} | ${ev.observedDisplay} | ${ev.status} | ${ev.explanation} |`);
    }
    lines.push('');
  }
  lines.push('## Replaced Documents');
  if (superseded.length === 0) {
    lines.push('_None._');
  } else {
    for (const s of superseded) {
      const by = s.supersededBy.length ? ` (replaced by ${s.supersededBy.join(', ')})` : '';
      lines.push(`- **${s.docId}**${by}: ${s.reason}`);
    }
  }
  lines.push('');
  lines.push('## Excluded Documents');
  if (otherExcluded.length === 0) {
    lines.push('_None._');
  } else {
    for (const e of otherExcluded) {
      lines.push(`- **${e.docId}** (${e.category}): ${e.reason}`);
    }
  }
  lines.push('');
  const datedDocs = details.documentAnalyses.filter(
    (d) =>
      (d.date || d.effectiveFrom || d.validUntil) &&
      (details.evidence.includes(d.id) || governingIds.includes(d.id) || supersededSet.has(d.id))
  );
  if (datedDocs.length > 0) {
    lines.push('## Relevant Effective Dates');
    for (const d of datedDocs) {
      const parts = [d.date, d.effectiveFrom && `from ${d.effectiveFrom}`, d.validUntil && `until ${d.validUntil}`].filter(Boolean);
      lines.push(`- **${d.id}**: ${parts.join(' · ')}`);
    }
    lines.push('');
  }
  lines.push('## Important Assumptions');
  lines.push(`- Evaluated strictly from submitted records as of ${details.asOfDate}.`);
  lines.push('- Official final policies, corrections, and exceptions override drafts and informal messages.');
  lines.push('');
  lines.push('## Unresolved Issues & Limitations');
  const notes = [
    ...details.missingInformation,
    ...details.unresolvedConflicts.map((c) => `${c.subject}: ${c.description}`),
  ];
  if (notes.length === 0) {
    lines.push('_No unresolved conflicts or missing details remain among controlling records._');
  } else {
    for (const n of notes) lines.push(`- ${n}`);
  }
  return lines.join('\n');
}

export function exportDecisionBriefMarkdown(details: InvestigationDetails): ExportResult {
  const md = buildDecisionBriefMarkdown(details);
  return triggerDownload(
    md,
    `${sanitizeFilename(details.caseId)}_decision_brief.md`,
    'text/markdown;charset=utf-8'
  );
}

