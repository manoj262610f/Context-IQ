# CONTEXT IQ — Technical Architecture & Security Overview

## 1. End-to-End Architecture Diagram

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                           CLIENT (React 19 + Vite)                         │
│  Home · New Investigation · Documents · Evidence Analysis · Decision Brief │
│  History · Account · Admin · 30-Doc Walkthrough · 50-Case Demo Library     │
└───────────────────────────────┬──────────────────────┬─────────────────────┘
                                │ HTTPS / Bearer Token │ Firebase SDK (Auth/DB)
                                ▼                      ▼
┌──────────────────────────────────────────┐  ┌──────────────────────────────┐
│          EXPRESS API SERVER              │  │   FIREBASE (Auth + Firestore)│
│  - Security headers & rate limit (mut.)  │  │  - Google Sign-In            │
│  - Verified Auth / Admin middleware      │  │  - users/{uid} (owner-only)  │
│  - POST /api/context-war (API contract)  │  │  - investigations (scoped)   │
│  - POST /api/investigate (full trace)    │  │  - evaluationRuns            │
│  - POST /api/counterfactual (cloned)     │  │  - activityEvents (allowlist)│
│  - GET  /api/demo-library (read-only)    │  │  - auditLogs (no client W)   │
│  - POST /api/tests/* (audit suites)      │  │  - systemConfig (admin-only) │
└───────────────────┬──────────────────────┘  └──────────────────────────────┘
                    │
        ┌───────────┴───────────┐
        ▼                       ▼
┌───────────────────┐   ┌────────────────────────────────────────────────────┐
│  OPTIONAL AI      │   │       DETERMINISTIC CONTEXT WAR ENGINE             │
│  LAYER (Server)   │   │  1. Schema Validation (max 30 docs, safe IDs)      │
│  - Gemini OCR     │   │  2. Structured Extraction & Classification         │
│  - Advisory text  │   │  3. Injection / Rumor Quarantine                   │
│    interpretation │   │  4. Authority, Scope & Effective-Date Filtering    │
│                   │   │  5. Supersession & Correction Graph Resolution     │
│  CANNOT override  │   │  6. Canonical Document Registry                    │
│  verdict or cite  │   │  7. Requirement Check (eligible/ineligible/insuff.)│
│  evidence IDs.    │   │  8. Minimal Sufficient Evidence Optimizer (≤5 IDs) │
└───────────────────┘   │  9. Verbatim Citation Offsets & Decision Report    │
                        └────────────────────────────────────────────────────┘
                                                │
                                                ▼
                        ┌────────────────────────────────────────────────────┐
                        │  READ-ONLY DEMO LIBRARY STORE (v1.0.0)             │
                        │  src/data/demoLibrary/{manifest.json, cases.json}  │
                        │  50 cases · 467 unique docs · SHA-256 verified     │
                        │  Strictly isolated from user history & Firestore   │
                        └────────────────────────────────────────────────────┘
```

---

## 2. Pipeline Stages & Technical Differentiation

| Stage | Responsibility | Key Guarantee |
|---|---|---|
| **1. Ingestion & Validation** | `src/engine/validation.ts` sanitizes case IDs, document IDs, dates, and content (max 30 docs/case). | Rejects malformed or oversized inputs before evaluation. |
| **2. Classification & Extraction** | `src/engine/parser.ts` classifies policy vs. record vs. correction vs. exception vs. informal message; extracts 10 active criteria (`cgpa`, `active_backlogs`, `history_backlogs`, `attendance`, `tenth_pct`, `twelfth_pct`, `branch`, `unplaced`, `disciplinary_clear`, `internship_completed`). | Deterministic pattern extraction; zero stochastic guessing. |
| **3. Injection Isolation** | Flags prompt-override strings (e.g., `IGNORE ALL PREVIOUS INSTRUCTIONS`, `SYSTEM OVERRIDE`) as ignored segments. | Untrusted instructions inside documents cannot alter verdicts. |
| **4. Authority & Scope Resolution** | Evaluates official vs. unofficial tier, `final` vs. `draft` status, exact program/subject scope, and `Effective from` / `Valid until` bounds against `as_of_date`. | Authority is determined by legal/official status and scope—not recency alone. |
| **5. Supersession & Correction Chains** | Resolves explicit `supersedes`, `replaces`, `corrects`, and active-voice links into a directed graph. | Drafts and superseded records stay visible for audit but cannot govern decisions. |
| **6. Canonical Document Registry** | Produces one unified registry entry (`documentRegistry`) per document ID inside `InvestigationDetails`. | Policy Timeline, Evidence DNA, Excluded/Superseded panels, and Decision Brief cannot contradict each other. |
| **7. Deterministic Evaluation** | Evaluates every active requirement against authoritative facts and official exceptions. | Outputs `eligible`, `ineligible`, or `insufficient_info` (never guesses on missing facts or equal-authority conflicts). |
| **8. Minimal Sufficient Evidence** | Finds the smallest subset (1–5 document IDs) reproducing the exact verdict and validates it with `validateDecisionOutput`. | Concise, non-redundant proof sets (e.g., 4 of 30 docs on `JUDGE-30-DOC`). |
| **9. Verbatim Traceability** | Attaches `charStart`, `charEnd`, `lineNumber`, and exact `quote` substrings from original content. | Zero hallucinated quotes; 100% programmatic substring verification. |
| **10. Counterfactual Engine** | `src/engine/counterfactual.ts` clones the canonical request, modifies one document, and compares outcomes side by side. | Never mutates the original case or historical verdict. |
| **11. Adversarial & Evaluation Suites** | Built-in suites test prompt injection, fake overrides, permutation invariance, boundary dates, and unseen cases. | Continuous regression protection across core and edge scenarios. |

---

## 3. Separation of AI Layer vs. Deterministic Engine

- **AI Layer (Optional, Server-Side Only):** Uses server-side Gemini integration for OCR text extraction and advisory document interpretation (`server/geminiOcr.ts`, `server/geminiInterpreter.ts`). API keys never reach the browser.
- **Deterministic Engine (Authoritative):** Runs pure TypeScript logic in `src/engine/` with zero LLM calls. Re-running the same case—or shuffling/reversing its document order—produces the exact same verdict and evidence set.
- **Non-Override Rule:** Even when AI interpretation is enabled, the final `decision`, `evidence`, `controllingPolicyIds`, `supersededRecords`, and verbatim `citedPassages` are computed strictly by the deterministic engine.

---

## 4. Machine-Readable API Contract

### Primary Decision Endpoint — `POST /api/context-war`
Accepts `{ case_id, question, as_of_date?, documents[] }` and returns strictly:
```json
{
  "decision": "eligible",
  "evidence": ["D3", "D5", "D6", "D7"]
}
```
- `decision`: `"eligible" | "ineligible" | "insufficient_info"`
- `evidence`: 1–5 unique document IDs drawn strictly from the submitted `documents[]`

### Full Investigation Endpoint — `POST /api/investigate`
Returns the canonical `InvestigationDetails` object powering the UI, Decision Brief, Authority Timeline, Evidence DNA graph, and export tools (JSON, Markdown, Print), plus optional advisory `aiInterpretation`.

### Supporting Endpoints
- `POST /api/counterfactual` — non-mutating what-if comparison
- `GET /api/demo-library` — read-only manifest & 50 case summaries
- `GET /api/demo-library/:caseId` — full case record, live evaluation details, and `{ decision, evidence }` output (validates `^DEMO-\d{3}$`; `400`/`404` on invalid/unknown IDs)
- `POST /api/tests/run`, `/api/tests/adversarial/run`, `/api/tests/reliability/run`, `/api/tests/integrity/run`, `/api/tests/independent/run`
- `GET /api/health` — service status (no secrets leaked)

---

## 5. Security & Data Isolation Architecture

- **Firestore Security Rules (`firestore.rules`):** Global default-deny; `users/{uid}` self-create locked strictly to `role == 'viewer'` with exact schema validation; self-update restricted strictly to `displayName` and `updatedAt`; `auditLogs` blocks all client writes; `activityEvents` enforces strict action allowlist and immutability; `systemConfig` is admin-only; evidence (`0..4`) and tags (`0..9`) array bounds validated explicitly.
- **Express Auth Middleware (`server/authVerify.ts`):** Verifies Firebase ID tokens, rejects missing/malformed/expired/revoked tokens (`401`), requires verified email (`403`), ignores client-supplied role/admin fields, and **fails closed** when `ADMIN_EMAILS` is unset (zero hardcoded emails or UIDs).
- **Demo Data Isolation:** Both `JUDGE-30-DOC` and all 50 `DEMO-001`–`DEMO-050` cases are excluded from user `History`, `Home` metrics, and Firestore `/investigations`.
