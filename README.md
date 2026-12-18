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

- `src/engine/` — Pure TypeScript deterministic parser, authority resolver, exact subset optimizer, and input/output validators (zero Node-only dependencies; compatible with both Express and Cloudflare Workers).
- `server.ts` — Express API server (`POST /api/context-war`, `POST /api/investigate`, `GET /api/investigations`, `POST /api/tests/run`, `GET /api/health`) + Vite SSR/static serving.
- `worker.ts` & `wrangler.toml` — Cloudflare Workers backend entry point sharing `src/engine/`.
- `server/geminiInterpreter.ts` — Server-side Gemini API structured interpreter.
- `src/` — React + TypeScript + Tailwind CSS enterprise dashboard (Dashboard, New Investigation, Document Intelligence, Evidence Analysis, Test Laboratory, API Documentation, System Settings).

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

## Cloudflare Deployment

### Backend API (Cloudflare Workers)

```bash
# Authenticate with Cloudflare
npx wrangler login

# Optionally set server-side Gemini API key secret
npx wrangler secret put GEMINI_API_KEY

# Deploy Worker (targets https://context-iq.manojreddy8022.workers.dev per wrangler.toml)
npx wrangler deploy
```

### Frontend (Cloudflare Pages)

```bash
# Point the frontend build at the deployed Cloudflare Worker URL
VITE_API_BASE_URL="https://context-iq.manojreddy8022.workers.dev" npm run build
npx wrangler pages deploy dist --project-name context-iq
```

Environment variables (`.env.example`):
- `GEMINI_API_KEY` (optional, server-side only)
- `APP_URL`
- `VITE_API_BASE_URL` (optional, public Worker URL for split Pages + Worker hosting)

