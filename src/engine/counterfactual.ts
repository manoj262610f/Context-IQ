import { evaluateContextWar } from './decisionEngine.ts';
import type { ContextWarRequest } from './types.ts';

export function evaluateCounterfactual(
  baseRequest: ContextWarRequest,
  modifiedDocId: string,
  modifiedContent: string
): { error?: string; result?: Record<string, unknown> } {
  const targetDoc = baseRequest.documents.find((d) => d.id === modifiedDocId);
  if (!targetDoc) {
    return { error: `Document "${modifiedDocId}" not found in base request.` };
  }

  const clonedRequest: ContextWarRequest = {
    case_id: `${baseRequest.case_id}-CF`,
    question: baseRequest.question,
    ...(baseRequest.student_name ? { student_name: baseRequest.student_name } : {}),
    ...(baseRequest.placement_company ? { placement_company: baseRequest.placement_company } : {}),
    ...(baseRequest.applicable_drive ? { applicable_drive: baseRequest.applicable_drive } : {}),
    ...(baseRequest.as_of_date ? { as_of_date: baseRequest.as_of_date } : {}),
    documents: baseRequest.documents.map((d) => ({
      ...d,
      ...(Array.isArray(d.supersedes) ? { supersedes: [...d.supersedes] } : {}),
      ...(Array.isArray(d.corrects) ? { corrects: [...d.corrects] } : {}),
      ...(Array.isArray(d.replaces) ? { replaces: [...d.replaces] } : {}),
      content: d.id === modifiedDocId ? modifiedContent : d.content,
    })),
  };

  const original = evaluateContextWar(baseRequest);
  const modified = evaluateContextWar(clonedRequest);

  const origEvSet = new Set(original.evidence);
  const modEvSet = new Set(modified.evidence);
  const addedEvidence = modified.evidence.filter((id) => !origEvSet.has(id));
  const removedEvidence = original.evidence.filter((id) => !modEvSet.has(id));

  const changedRequirements = modified.requirementEvaluations
    .map((mEv) => {
      const oEv = original.requirementEvaluations.find((o) => o.key === mEv.key);
      if (!oEv || oEv.observedDisplay !== mEv.observedDisplay || oEv.status !== mEv.status) {
        return {
          key: mEv.key,
          label: mEv.label,
          originalStatus: oEv?.status ?? 'none',
          modifiedStatus: mEv.status,
          originalObserved: oEv?.observedDisplay ?? 'none',
          modifiedObserved: mEv.observedDisplay,
          required: mEv.requiredDisplay,
        };
      }
      return null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const reversed = original.decision !== modified.decision;
  const explanation = reversed
    ? `Modifying ${modifiedDocId} reversed the verdict from "${original.decision}" to "${modified.decision}" because ${
        changedRequirements.length > 0
          ? changedRequirements
              .map(
                (c) =>
                  `${c.label} shifted from ${c.originalObserved} (${c.originalStatus}) to ${c.modifiedObserved} (${c.modifiedStatus}) against threshold ${c.required}`
              )
              .join('; ')
          : 'the authoritative fact coverage changed'
      }.`
    : `Modifying ${modifiedDocId} did NOT alter the final decision ("${original.decision}") under the active policy rules.`;

  return {
    result: {
      original: {
        decision: original.decision,
        evidence: original.evidence,
        processingTimeMs: original.processingTimeMs,
        requirementEvaluations: original.requirementEvaluations,
      },
      modified: {
        decision: modified.decision,
        evidence: modified.evidence,
        processingTimeMs: modified.processingTimeMs,
        requirementEvaluations: modified.requirementEvaluations,
      },
      changedDocId: modifiedDocId,
      originalContent: targetDoc.content,
      modifiedContent,
      reversed,
      changedRequirements,
      evidenceDiff: {
        added: addedEvidence,
        removed: removedEvidence,
      },
      explanation,
    },
  };
}
