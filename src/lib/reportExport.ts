import type { InvestigationDetails } from '../engine/types.ts';

function sanitizeFilename(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'context_iq_report';
}

function triggerDownload(content: string, filename: string, mimeType: string) {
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
}

export function exportDecisionReportJson(details: InvestigationDetails): void {
  const payload = {
    schemaVersion: '1.0',
    generatedAt: new Date().toISOString(),
    caseId: details.caseId,
    question: details.question,
    asOfDate: details.asOfDate,
    decision: details.decision,
    verdictLabel: details.verdictLabel,
    evidence: details.evidence,
    decisionReport: details.decisionReport,
    citedPassages: details.citedPassages,
    requirementEvaluations: details.requirementEvaluations,
    unresolvedConflicts: details.unresolvedConflicts,
    missingInformation: details.missingInformation,
    documentComparisons: details.documentComparisons,
    proofValidation: details.proofValidation,
  };
  triggerDownload(
    JSON.stringify(payload, null, 2),
    `${sanitizeFilename(details.caseId)}_evidence_report.json`,
    'application/json;charset=utf-8'
  );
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

  if (details.decisionReport.rejectedDocuments.length > 0) {
    lines.push('## Rejected & Conflicting Documents');
    for (const rej of details.decisionReport.rejectedDocuments) {
      lines.push(`- **${rej.docId}** (${rej.category}): ${rej.reason}`);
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

export function exportDecisionReportMarkdown(details: InvestigationDetails): void {
  const md = buildDecisionReportMarkdown(details);
  triggerDownload(
    md,
    `${sanitizeFilename(details.caseId)}_evidence_report.md`,
    'text/markdown;charset=utf-8'
  );
}
