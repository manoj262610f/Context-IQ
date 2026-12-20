# CONTEXT IQ — Final Hackathon Submission Package

**Product:** CONTEXT IQ  
**Category:** Evidence Intelligence for High-Stakes Decisions  
**Tagline:** **VERIFY. REASON. PROVE.**

---

## A. Executive Summary

High-stakes institutional decisions rarely fail because documents are missing—they fail because **documents contradict one another**. A single eligibility review can contain drafts, superseded rules, official corrections, outdated records, out-of-scope circulars, informal chat rumors, and even embedded instruction overrides. Standard document search and conversational AI assistants retrieve text by similarity and summarize it fluently, often treating drafts as binding policy, citing stale records, or fabricating justifications.

**CONTEXT IQ** is an evidence-intelligence platform that solves this *Context War* problem. Given a question and up to 30 conflicting documents, CONTEXT IQ establishes which source actually holds authority through official status, scope matching, effective-date windows, and explicit supersession/correction links—then executes a **deterministic decision engine** to return a reproducible verdict (`eligible`, `ineligible`, or `insufficient_info`) backed by a **minimal sufficient evidence set** (at most 5 document IDs) and verbatim character-offset source quotations.

### Core Differentiation
- **Deterministic authority resolution** instead of probabilistic summarization.
- **Strict separation** between optional AI-assisted document understanding and final decision-making (AI cannot independently override the deterministic verdict).
- **Cautious abstention:** When evidence is missing, expired, draft-only, or genuinely contradictory across equal-authority final sources, CONTEXT IQ returns `insufficient_info` instead of guessing.
- **Traceable proof:** Every cited passage matches the exact character range and line number of its source document, with interactive Policy Authority Timeline, Evidence DNA graph, What-if (Counterfactual) testing, and Decision Brief exports (JSON, Markdown, Print).
- **Demonstrable breadth:** Includes the flagship 30-document `JUDGE-30-DOC` walkthrough plus a versioned, read-only **50-case Demo Library** containing **467** unique documents across 7 categories.

---

## B. Project Description (Portal-Ready)

> **CONTEXT IQ — Evidence Intelligence for High-Stakes Decisions**  
> *VERIFY. REASON. PROVE.*
>
> When institutional records, policy drafts, amendments, and official corrections contradict one another, finding text isn’t enough—you have to prove which source actually governs the decision.
>
> CONTEXT IQ evaluates conflicting document sets deterministically. It classifies official vs. unofficial sources, isolates unapproved drafts and out-of-scope circulars, checks effective/expiry dates against an explicit review date, resolves supersession and correction chains, blocks prompt-injection text inside documents, and computes the **minimal sufficient set of evidence** (up to 5 documents) that proves the outcome. Every verdict (`eligible`, `ineligible`, or `insufficient_info`) comes with verbatim source quotes, character offsets, a Policy Authority Timeline, an Evidence DNA relationship graph, counterfactual “What-if” analysis, exportable Decision Briefs (JSON/Markdown/Print), and a clean machine-readable API contract (`{ decision, evidence }`).
>
> Built with React, TypeScript, Tailwind CSS, Express, Firebase Authentication, and Firestore—with strict owner-based security rules and optional server-side Gemini document interpretation/OCR that never overrides deterministic decision authority.

---

## C. Problem–Solution Statement

### The Problem: Context War
Organizations routinely adjudicate placements, scholarships, admissions, vendor compliance, HR renewals, and regulatory readiness from sprawling folders of mixed-authority files. Within a single dossier:
- A draft circulated last month looks stricter than the final policy approved yesterday.
- An older policy remains in the shared drive after being formally superseded.
- A pre-revaluation transcript sits right beside an official controller’s correction.
- Unrelated program policies and informal messaging threads dilute search relevance.
- Unresolved conflicts between two co-equal offices create hidden governance risks.

Keyword search and RAG chatbots optimize for **topical similarity**, not **governing authority**. They do not rigorously enforce draft exclusion, date validity windows, correction precedence, or minimal proof sets—and they can hallucinate citations or silently pick a side when sources conflict.

### The Solution: CONTEXT IQ
CONTEXT IQ replaces guesswork with a **canonical, deterministic evidence pipeline**:
1. **Canonical Document Registry:** Assigns every document a single consistent identity, authority tier, status, effective status, date window, scope, and supersession/correction lineage.
2. **Authority & Scope Resolution:** Filters drafts, unofficial messages, prompt-injection text, expired/future rules, and out-of-scope circulars before checking requirements.
3. **Deterministic Evaluation:** Checks every active requirement against authoritative facts and official exceptions, outputting `eligible`, `ineligible`, or `insufficient_info`.
4. **Minimal Sufficient Evidence:** Computes the smallest valid subset (1–5 document IDs) that reproduces the exact verdict.
5. **Explainable Outputs:** Synchronizes the Authority Timeline, Evidence DNA graph, What-if simulator, Decision Brief, and `{ decision, evidence }` API response from one canonical evaluation object.

---

## E. Key Innovations

1. **Authority-First Resolution (Not Recency Alone):** Distinguishes `final` vs. `draft`, `official` vs. `unofficial`, active vs. expired/future effective windows, explicit `supersedes`/`corrects` chains, and exact program/subject scope.
2. **Minimal Sufficient Evidence Optimization:** Instead of dumping 30 documents into an answer, isolates the exact governing subset (e.g., **4 of 30** documents on `JUDGE-30-DOC`, **3 of 10** on `DEMO-001`, **2 of 8** on `DEMO-008`).
3. **Verbatim Offset-Verified Traceability:** Every cited quotation in the Evidence panel and Decision Brief is verified programmatically against `document.content.slice(charStart, charEnd)`.
4. **Safe Abstention on Ambiguity & Conflict:** Unresolved equal-authority contradictions (e.g., `DEMO-035`) and missing official records (e.g., `DEMO-012`) deterministically return `insufficient_info` rather than fabricating certainty.
5. **Non-Mutating Counterfactual Analysis:** Clones the canonical case in memory to answer “What if this document changed?” without altering the original decision record.
6. **AI Containment by Design:** Optional Gemini OCR/interpretation helps read or summarize messy inputs on the server, while the deterministic engine alone computes the verdict and evidence IDs.

---

## I. Limitations & Future Scope

### Completed Capabilities
- Deterministic evaluation engine supporting 10 active structured eligibility/compliance criteria (`cgpa`, `active_backlogs`, `history_backlogs`, `attendance`, `tenth_pct`, `twelfth_pct`, `branch`, `unplaced`, `disciplinary_clear`, `internship_completed`).
- Full cross-module UI: Home, New Investigation, Document Intelligence, Evidence Analysis, Decision Report (JSON/Markdown/Print exports), History, Account, Admin Console, 9-step `JUDGE-30-DOC` walkthrough, and 9-tab **50-case Demo Library** (467 unique docs).
- Express API with rate limiting on mutations, strict request/output schema validation, verified Firebase Auth middleware, and fail-closed admin authorization.
- Deployed Firestore security rules with owner isolation, viewer-only self-create, immutable audit logs, and zero hardcoded admin emails/UIDs.

### Current Limitations (Disclosed Honestly)
1. **Demo Library Storage:** The 50-case Demo Library is served from an isolated, versioned, read-only application store (`src/data/demoLibrary/`), **not** live Firestore, because server-side Firebase Admin credentials are not provisioned in the build environment and client security rules were kept strictly intact.
2. **Structured Rule Grammar Scope:** Non-academic Demo Library categories (Procurement, HR, Regulatory) are transparently modeled onto CONTEXT IQ’s supported structured rule vocabulary (compliance index, open findings, SLA/training rate, clearance status) rather than free-form domain ontologies.
3. **Firestore Emulator Gap:** Automated authenticated JVM Firestore Emulator tests were **not** executed because Java is unavailable in the container environment; rules were verified via ESLint security rules plugin and static/policy matrix checks.
4. **Process-Local Rate Limiting & Volatile Server Buffer:** Express’s in-memory mutation rate limiter and `/api/investigations` session buffer are per-process rather than distributed across multi-instance deployments (authenticated users persist investigations to Firestore).
5. **Manual Admin Provisioning:** On the current hosting tier without a dedicated admin claim-issuance pipeline, Express admin routes fail closed unless `ADMIN_EMAILS` is explicitly configured server-side for verified emails.
6. **Live Red-Team Re-run:** The previously reported 100/100 live HTTP red-team audit was not re-executed during the final documentation audit to avoid triggering the 180 req/min mutation throttle.

### Future Scope
- **Domain-Native Rule Packs:** Extend the deterministic parser/evaluator with dedicated schemas for procurement contracts, HIPAA/GDPR regulatory checklists, clinical triage policies, and HR governance.
- **Distributed Persistence & Admin Tooling:** Move rate-limiting and audit streams to shared server infrastructure and add audited custom-claim provisioning via trusted Cloud Functions.
- **Live Firestore Demo Seeding & Emulator CI:** Run `seedDemoLibrary.ts --firestore` under a scoped Admin service account and execute full authenticated Firestore Emulator tests in a Java-enabled CI pipeline.
- **Multi-Format Enterprise Connectors:** Direct ingestion from SharePoint, Google Drive, and policy management repositories with automated diffing on policy amendments.
- **Cryptographic Proof Bundles:** Sign exported Decision Briefs with verifiable hashes and timestamps for external compliance audits.

---

## J. Final Submission Checklist

| Deliverable | Artifact | Status |
|---|---|---|
| Working Web Application | Existing CONTEXT IQ app (port 3000, verified build & lint) | Verified |
| Flagship 30-Doc Live Case | `JUDGE-30-DOC` (9-step walkthrough, exact evidence `[D3, D5, D6, D7]`) | Verified |
| 50-Case Demo Library | `src/data/demoLibrary/` (50 cases, 467 unique docs, read-only, isolated) | Verified |
| A. Executive Summary | `submission/01_EXECUTIVE_SUMMARY_AND_PORTAL_COPY.md` | Created |
| B. Project Description | `submission/01_EXECUTIVE_SUMMARY_AND_PORTAL_COPY.md` | Created |
| C. Problem–Solution Statement | `submission/01_EXECUTIVE_SUMMARY_AND_PORTAL_COPY.md` | Created |
| D. Technical Architecture | `submission/02_TECHNICAL_ARCHITECTURE.md` | Created |
| E. Key Innovation | `submission/01_EXECUTIVE_SUMMARY_AND_PORTAL_COPY.md` | Created |
| F. 5-Minute Demo Script + Backup | `submission/03_FIVE_MINUTE_DEMO_SCRIPT.md` | Created |
| G. Judge Q&A (22 Q&As) | `submission/04_JUDGE_QA_22.md` | Created |
| H. 12-Slide Presentation Deck | `submission/CONTEXT_IQ_FINAL_DECK.html` | Created |
| I. Limitations & Future Scope | `submission/01_EXECUTIVE_SUMMARY_AND_PORTAL_COPY.md` | Created |
| Credibility & Audit Report | `submission/05_TECHNICAL_CREDIBILITY_REPORT.md` | Created |
| Auto-Publish Guardrail | Not published automatically | Respected |
