# CONTEXT IQ

**Verify the facts. Resolve the conflicts. Prove the decision.**

Context IQ is an AI Evidence Intelligence and Student Placement Eligibility Verification system engineered for the KLYMB.AI Context War hackathon. Given a student eligibility question and up to 30 official and unofficial records, Context IQ resolves policy authority, applies official corrections, detects unresolved conflicts, and computes the globally smallest sufficient evidence set (maximum 5 distinct document IDs).

---

## Core Capabilities

- **Deterministic TypeScript Decision Engine (`src/engine/`)**: Evaluates placement eligibility (`eligible`, `ineligible`, `insufficient_info`) without depending on external LLM availability.
- **Explicit Authority & Supersession Resolution**:
  - Final official policies automatically supersede draft policies in the same scope.
  - Official corrections and amendments replace earlier targeted records (including multi-step correction chains).
  - Unofficial or informal messages never override official records or establish verified facts.
  - Unresolved equal-authority conflicts affecting the outcome produce `insufficient_info`.
  - Official committee exceptions/waivers modify base thresholds only when properly authorized.
- **Exact Combinatorial Minimum Evidence Engine**: Uses bitmask proof-obligation coverage with exhaustive subset search ($k = 1 \dots 5$) and proof validation to return the globally minimal evidence set ($\le 5$ IDs).
- **Prompt Injection Defense**: Isolates and ignores untrusted override instructions embedded inside document content.
- **Optional Gemini AI Provenance Interpreter (`server/geminiInterpreter.ts`)**: Uses `@google/genai` Interactions API (`gemini-4-hydrogen`) with structured JSON output strictly for provenance-tracked extraction when enabled.
- **27-Case Test Laboratory & Regression Suite (`src/tests/testSuite.ts`)**: Executes real cases scored with the official Context War formula (`40` decision points + `120 * matching / (submitted + expected)` evidence points).

---

## Architecture

- `src/engine/` — Pure TypeScript deterministic parser, authority resolver, exact subset optimizer, and input/output validators.
- `server.ts` — Express API server (`POST /api/context-war`, `POST /api/investigate`, `POST /api/ocr/extract`, `GET /api/investigations`, protected `DELETE /api/investigations`, `GET /api/admin/*`, evaluation suites, and `GET /api/health`) + Vite dev/static SPA serving.
- `server/authVerify.ts` — Zero-IAM RS256 Firebase ID token verification using Google's public JWKS.
- `server/geminiInterpreter.ts` & `server/geminiOcr.ts` — Server-side Gemini structured interpretation and multimodal scanned-PDF/image OCR.
- `src/` — React + TypeScript + Tailwind CSS dashboard backed by Firebase Auth and Firestore (`firebase-applet-config.json`, `firestore.rules`).

---

## Local Development & Testing

```bash
# Install dependencies
npm install

# Run full-stack development server (port 3000)
npm run dev

# Build frontend for production
npm run build

# Typecheck
npm run lint

# Execute the 27-case benchmark suite from CLI
npx tsx -e "import { runFullTestSuite } from './src/tests/testSuite.ts'; console.log(JSON.stringify(runFullTestSuite().summary, null, 2));"
```

---

## API Usage (`POST /api/context-war`)

Sample Request (`samples/demo-request.json`):

```json
{
  "case_id": "CW-001",
  "question": "Does the student qualify for the Nexa placement drive?",
  "documents": [
    { "id": "D1", "type": "policy", "authority": "official", "status": "final", "content": "Minimum CGPA 7.0 and zero active backlogs." },
    { "id": "D2", "type": "policy", "authority": "official", "status": "draft", "content": "Minimum CGPA 7.5." },
    { "id": "D3", "type": "student_record", "authority": "official", "content": "Asha CGPA is 7.2." },
    { "id": "D5", "type": "student_record", "authority": "official", "content": "Asha has zero active backlogs." }
  ]
}
```

Response (`200 OK`, `samples/demo-response.json`):

```json
{
  "decision": "eligible",
  "evidence": ["D1", "D3", "D5"]
}
```

Test with `curl`:

```bash
curl -X POST http://localhost:3000/api/context-war \
  -H "Content-Type: application/json" \
  -d @samples/demo-request.json
```

---

## Publishing & Hosting (Google AI Studio + Firebase)

CONTEXT IQ is hosted and published exclusively through **Google AI Studio** with **Firebase Authentication & Firestore** for durable persistence and role-based access control.

1. Use the **Publish** button in Google AI Studio to build and deploy the latest revision (`npm run build` + `node server.ts` on port `3000`).
2. Configure optional server environment variables in AI Studio Secrets / runtime configuration:
   - `GEMINI_API_KEY` (server-side only — enables live OCR for scanned PDFs/images and optional document interpretation).
   - `REQUIRE_AUTH_FOR_EVALUATE` (optional, set to `"true"` to require verified Firebase Bearer tokens on evaluation endpoints; defaults to `"false"`).
   - `ADMIN_EMAILS` (optional comma-separated allowlist of verified admin email addresses).
   - `ALLOWED_ORIGINS` (optional comma-separated cross-origin browser allowlist).
3. Firestore security rules live in `firestore.rules` and enforce default-deny, verified emails, owner/admin investigation isolation, isolated PII subdocuments, and append-only audit logs.
