# Local Development, GitHub & Vercel Deployment Guide

---

## 1. Local Development Setup

### Prerequisites
- **Python 3.10+** with `openpyxl` installed (only needed for ETL `scripts/build_reconciliation_data.py`; `scripts/server.py` uses Python stdlib only — zero pip dependencies).
- **Node.js 18+** (optional, for syntax verification via `node --check`).

### Environment Variables (`.env`)
Copy `.env.example` to `.env` in the repository root (never commit `.env`!):
```env
GEMINI_API_KEY=your_google_ai_studio_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
# Optional fallback provider:
# GROQ_API_KEY=gsk_...
# GROQ_MODEL=llama-3.3-70b-versatile
```

### Run Local Dev Server
```powershell
python scripts/server.py 8090
```
- Main Dashboard: `http://localhost:8090/`
- Enterprise Suite: `http://localhost:8090/enterprise.html`
- API Health Check: `http://localhost:8090/api/health` → `{"ok": true, "hasGemini": true, "model": "gemini-3.5-flash-lite"}`
- Email Copy Helper: `http://localhost:8090/comms/email_draft.html`

> **Note:** `scripts/server.py` explicitly returns `403 Forbidden` for any request targeting `.env*` files.

---

## 2. Production Deployment (Vercel + GitHub Auto-Deploy)

The repository `AyushSahoo19/KIM-Full-Fleet-Reconciliation-AI-Dashboard` (`main` branch) is connected directly to Vercel project **`kim-reconciliation-ai-dashboard`** (`prj_8RtoFEmwNc4p5etD8dzJdq6TQPHS`).

### Production Endpoints
- **Core Dashboard:** https://kim-reconciliation-ai-dashboard.vercel.app/
- **Enterprise Suite:** https://kim-reconciliation-ai-dashboard.vercel.app/enterprise.html
- **AI Health Endpoint:** https://kim-reconciliation-ai-dashboard.vercel.app/api/health
- **AI Chat Streaming:** `POST https://kim-reconciliation-ai-dashboard.vercel.app/api/chat`

### Vercel Configuration Details
- **`package.json`**: Sets `"type": "module"` so `api/chat.js` and `api/health.js` run on **Vercel Node.js Fluid Compute** using Web Standard `Request` / `Response` streaming exports (`export async function POST(req)` / `GET(req)` / `OPTIONS()`).
- **`vercel.json`**:
  - Caches `/data/dashboard_data.js` (`max-age=3600, stale-while-revalidate=86400`).
  - Sets `Cache-Control: no-store` on `/api/*`.
- **Encrypted Environment Variables (Vercel Dashboard → Settings → Environment Variables)**:
  - `GEMINI_API_KEY` (Production + Preview)
  - `GEMINI_MODEL=gemini-3.5-flash-lite`
- **Deployment Protection**: Production is publicly accessible (`ssoProtection.deploymentType = "preview"`).

---

## 3. Release & Verification Workflow

Before pushing any change to `main`:

```powershell
# 1. Verify all JS syntax cleanly
Get-ChildItem -Recurse -Include *.js -Path assets,api | ForEach-Object { node --check $_.FullName }

# 2. Verify no secrets or lock files are staged
git status -s
# Confirm .env and ~$*.xlsx are NOT listed!

# 3. Commit and push (triggers automatic Vercel build ~10s)
git add .
git commit -m "feat/fix/data: concise summary"
git push origin main
```

### Post-Deploy Production Smoke Tests
```powershell
# 1. Verify Core Dashboard HTML (HTTP 200)
(Invoke-WebRequest "https://kim-reconciliation-ai-dashboard.vercel.app/" -UseBasicParsing).StatusCode

# 2. Verify Enterprise Suite HTML (HTTP 200)
(Invoke-WebRequest "https://kim-reconciliation-ai-dashboard.vercel.app/enterprise.html" -UseBasicParsing).StatusCode

# 3. Verify Runtime Data Bundle (HTTP 200)
(Invoke-WebRequest "https://kim-reconciliation-ai-dashboard.vercel.app/data/dashboard_data.js" -UseBasicParsing).StatusCode

# 4. Verify AI Health Endpoint
(Invoke-WebRequest "https://kim-reconciliation-ai-dashboard.vercel.app/api/health" -UseBasicParsing).Content
```
