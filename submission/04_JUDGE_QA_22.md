# CONTEXT IQ — Judge Questions & Answers (22 Tough Questions)

Every answer below reflects the **actual implementation**—no inflated claims or unverified features.

---

### 1. Why not simply use ChatGPT or a standard RAG chatbot?
ChatGPT and standard RAG optimize for **fluent summaries and topical similarity**, not **governing authority**. When a folder contains a draft stricter policy, an expired addendum, a WhatsApp rumor with an override instruction, and an official correction, an LLM can blend conflicting facts, pick the loudest or newest text, or invent citations. CONTEXT IQ executes a **deterministic authority-resolution pipeline** that produces identical verdicts on every run, verifies exact character offsets, blocks embedded instructions, and abstains (`insufficient_info`) when evidence is missing or genuinely contradictory.

### 2. How is document authority actually determined?
Through five explicit dimensions—never recency alone:
1. **Authority tier:** `official` vs. `unofficial` / `informal`.
2. **Lifecycle status:** `final` / `active` / `approved` vs. `draft` / `superseded` / `revoked`.
3. **Effective-date validity:** `Effective from` and `Valid until` bounds evaluated against an explicit `as_of_date`.
4. **Scope matching:** Exact target program/drive and subject/student alignment (so Globex/Orion policies cannot govern Apex).
5. **Explicit lineage:** Directed `supersedes`, `replaces`, and `corrects` relationships.

### 3. How do you prevent hallucinated evidence?
The deterministic engine cannot invent a document ID or quotation. `validateDecisionOutput()` verifies every returned evidence ID is unique, exists in the submitted `documents[]`, and stays within 1–5 IDs. Every quoted passage in the Evidence panel and Decision Brief is programmatically validated against `document.content.slice(charStart, charEnd)`.

### 4. What happens when two official, final policies conflict?
If two co-equal `official` + `final` policies apply to the same scope and active date window with conflicting thresholds—and **no** supersession link resolves them—CONTEXT IQ **does not silently pick the newer one**. It records an explicit entry in `unresolvedConflicts` and returns `insufficient_info` so a human authority can resolve the contradiction (demonstrated live in `DEMO-035`).

### 5. How are official corrections handled?
Official corrections (`type: 'correction'` or `'official_correction'`, `authority: 'official'`, `status: 'final'`) linked via `corrects` or active-voice text (e.g., `"Official correction to D4: ..."`) supersede the targeted prior record in the canonical registry. In `JUDGE-30-DOC`, `D5` supersedes `D4`, revising Maya’s CGPA from `6.8` to `7.6`. Unofficial messages claiming to “correct” a record are ignored.

### 6. How are effective dates evaluated?
Every evaluation compares extracted `Effective from YYYY-MM-DD.` and `Valid until YYYY-MM-DD.` boundaries inclusively against the case’s `as_of_date`. A future policy is excluded until its effective date; an expired emergency addendum stops governing after its `Valid until` date (see `DEMO-006`, `DEMO-032`, `DEMO-049`).

### 7. What happens when required evidence is missing?
If an active requirement lacks a verified official record—even if an unofficial message estimates the value—CONTEXT IQ records the exact missing requirement in `missingInformation` and returns `insufficient_info` (see `DEMO-012`). It never fabricates a default passing or failing assumption.

### 8. How is the minimal sufficient evidence set calculated?
After evaluating requirements against the active controlling policy and verified facts/corrections, the optimizer selects the smallest subset of supporting document IDs (between **1 and 5**) that proves the exact same verdict. For example, on `JUDGE-30-DOC` (`eligible`) it keeps **`[D3, D5, D6, D7]`** (4 of 30 docs). When counterfactual `D5` fails CGPA (6.8 < 7.0), it shrinks to **`[D3, D5]`** (2 of 30 docs)—because a single failing requirement suffices to prove `ineligible`.

### 9. How are decisions reproduced across reruns or document shuffling?
The decision engine is pure, deterministic TypeScript with explicit `as_of_date` support and no stochastic sampling. Re-running the same case or reversing/shuffling document order returns the exact same verdict, evidence IDs, controlling policy, and superseded set—verified at **100% permutation invariance** across the 220-case independent evaluation suite and `CON-PERM-01` / `CON-RERUN-01`.

### 10. How is the system tested?
We maintain layered, executable test suites:
- Core benchmark suite (**27/27**)
- Adversarial defense suite (**10/10**)
- Reliability Arena (**135/135** = 27 core + 108 stress cases)
- Integrity & traceability audit (**9/9**)
- Independent unseen evaluation suite (**220/220** across 22 categories, 100% permutation invariance)
- Cross-module consistency audit (**9/9**)
- Demo Library verifier (**18/18** across 50 cases / 467 docs)
- Security & Firestore rules static/policy audits (**20/20**, **10/10** structural, **10/10** policy)

*(Full execution provenance is documented honestly in `05_TECHNICAL_CREDIBILITY_REPORT.md`.)*

### 11. What happens if the deterministic engine makes a mistake or misses a phrasing?
Deterministic systems trade open-ended phrasing coverage for **predictability and auditability**. If a document uses unsupported phrasing, a required fact may extract as missing, causing the engine to safely return `insufficient_info` rather than silently misclassifying someone as eligible or ineligible. The Decision Brief exposes every extracted rule, excluded document, and verbatim quote so human reviewers can spot parsing gaps immediately.

### 12. How does authentication work?
Client sign-in uses **Firebase Authentication (Google Sign-In)**. Protected Express endpoints verify Firebase ID tokens server-side (`server/authVerify.ts`), reject missing, malformed, expired, or revoked tokens (`401`), require verified emails (`403`), and check server-side authorization before permitting privileged operations.

### 13. How is user data isolated?
- Firestore collections (`investigations`, `evaluationRuns`, `users/{uid}`, `activityEvents`) are strictly scoped by owner UID in `firestore.rules`.
- Demonstration runs (`JUDGE-30-DOC` and all 50 `DEMO-001`–`DEMO-050` cases) are explicitly filtered out of `History`, `Home` metrics, and Firestore `/investigations`.
- Ordinary users cannot read or write another user’s profile or records, and cannot self-assign admin roles.

### 14. What is the role of Firebase?
Firebase provides **Google Authentication** and **Cloud Firestore** persistence for authenticated users’ profiles, saved investigations, evaluation run summaries, and allowlisted client activity events. All security enforcement lives in deployed `firestore.rules` (default-deny safety net, viewer-only self-create, immutable `auditLogs`, admin-only `systemConfig`). Note that the 50-case Demo Library is **not** stored in live Firestore; it uses a versioned read-only local data store so client security rules never had to be weakened.

### 15. What is the exact difference between the AI layer and the decision engine?
The optional **AI layer** (server-side Gemini OCR and advisory document interpretation) helps extract text from uploaded images/scans and provide explanatory context. The **deterministic engine** (`src/engine/`) makes the actual decision and selects the evidence IDs. AI never receives write access to `decision`, `evidence`, `controllingPolicyIds`, or verbatim offsets—and never overrides the deterministic output.

### 16. How can another institution integrate the platform?
Via the clean REST contract:
- `POST /api/context-war` accepts `{ case_id, question, as_of_date?, documents[] }` and returns strictly `{ decision, evidence }`.
- `POST /api/investigate` returns the full canonical `InvestigationDetails` trace for UIs, audits, or downstream reporting.
- `POST /api/counterfactual` enables non-mutating what-if checks.
- Exported JSON and Markdown Decision Briefs support recordkeeping pipelines.

### 17. How does the system handle changing policies over time?
Through explicit `Effective from` / `Valid until` date windows evaluated against `as_of_date`, plus directed `supersedes` chains (e.g., `v1 → v2 → v3 → v4` in `DEMO-031`). Historical evaluations remain reproducible when tied to their original `as_of_date`.

### 18. What are the present limitations?
We disclose six concrete limitations transparently:
1. The 50-case Demo Library lives in a versioned, read-only store (`src/data/demoLibrary/`), not live Firestore.
2. Non-academic Demo Library categories map onto the engine’s current 10 supported structured criteria (explicitly labeled on every case).
3. Authenticated JVM Firestore Emulator tests were not run because Java is unavailable in the container.
4. Express mutation rate limiting and session investigation history are process-local rather than distributed.
5. Express admin routes require explicitly configured `ADMIN_EMAILS` on this hosting tier (fail-closed, no hardcoded emails/UIDs).
6. The previously reported 100/100 live HTTP red-team audit was not re-run in this documentation turn.

### 19. What is the current deployment and publishing status?
The application builds cleanly (`vite build`), passes TypeScript (`tsc --noEmit`), ESLint Firestore rules checks, and runs cleanly on port 3000 via Express + Vite (`server.ts`). Firestore security rules are deployed live. **We have not automatically published a new production release** during this preparation turn. Full multi-instance production hardening would also include distributed rate limiting, custom-claim provisioning, and Java-backed Firestore Emulator CI runs.

### 20. What makes this product scalable?
Because the core decision engine is stateless, pure TypeScript running in milliseconds with zero LLM calls per verdict, evaluation scales horizontally at very low cost per decision. Structured evidence contracts (`{ decision, evidence }`), bounded input sizes (≤30 docs/case, ≤5 evidence IDs), and clean REST boundaries keep latency predictable and integration straightforward.

### 21. Why did you include 13 non-academic Demo Library cases if the parser uses academic-style rule grammar?
To demonstrate honest cross-domain applicability of the **authority-resolution architecture** (procurement vendor compliance, HR renewals, regulatory accreditation) without faking unsupported domain parsing. Every non-academic case displays an explicit **Structured Criteria Mapping Note** explaining exactly how its thresholds map onto the deterministic engine’s real vocabulary—so judges see real computed verdicts and exact verbatim offsets, never hardcoded mock outputs.

### 22. Can an untrusted document trick the system into reversing a decision?
Prompt-injection strings inside documents (like `D8` in `JUDGE-30-DOC` or the 10 scenarios in the Adversarial Suite) are quarantined as `ignoredSegments` and flagged with `injectionDetected: true`. Because the decision engine never feeds raw document text to an LLM to choose the verdict, instruction overrides cannot hijack the outcome.
