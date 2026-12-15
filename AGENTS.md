# AGENTS.md — Master Context & Operating Guide for Coding Agents

> **Read this file first.** It gives any coding agent or engineer complete architectural context, data invariants, file locations, execution commands, and safety guardrails for the **Tata Steel KIM Full-Fleet CAP Reconciliation & AI Analytics Dashboard**.

---

## 1. Project Identity & Live Endpoints

| Item | Value |
|---|---|
| **Domain** | Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division) Heavy-Mining Komatsu HEMM CAP Reconciliation |
| **Stack** | Vanilla ES6+ HTML/CSS/JS + Chart.js 4.4 + Python 3 (`openpyxl`) ETL + Node.js ESM Vercel Fluid Compute Functions (`/api/*`) + Gemini Streaming AI |
| **Live Production URL** | https://kim-reconciliation-ai-dashboard.vercel.app/ |
| **Enterprise Suite URL** | https://kim-reconciliation-ai-dashboard.vercel.app/enterprise.html |
| **GitHub Repo (MIT)** | https://github.com/AyushSahoo19/KIM-Full-Fleet-Reconciliation-AI-Dashboard (`main` auto-deploys to Vercel) |
| **Local Dev Server** | `python scripts/server.py 8090` → `http://localhost:8090/` |
| **Data Refresh Command** | `python scripts/build_reconciliation_data.py` |

---

## 2. Verified Dataset Invariants (Must Never Drift After ETL)

Source of truth: `data/raw/Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx` (Oct 2015 – Oct 2026, reconciled to **0.00 variance** against `Summary upto October'26`):

| Metric | Exact Reconciled Value |
|---|---|
| **Fleet Scope** | **13 Units** across **6 Equipment Types / Models** (`60243` WA900-3E0 retired Jul 2017 at `673 SMR`; **12 active units**) |
| **Monthly SMR Logs (`yearwiseCapValue`)** | `1,579` active rows (`YEAR 1 – YEAR 12`, `SLAB 1 – SLAB 9`) |
| **Spares Invoice Lines (`capConsumption`)** | `6,320` PO lines (`Cap Consumption` FMC + `NON-Cap Consumption` + `GET`) |
| **Allocated CAP Value (Fund)** | `₹514,966,323.67` (`₹514.97M`) |
| **FMC CAP Consumption** | `₹555,486,244.61` (`₹555.49M`, `107.9%` utilization) |
| **NON-Cap (NON-FMC) Spend** | `₹72,703,602.04` (`₹72.70M`) |
| **GET Spend** | `₹99,432,481.32` (`₹99.43M`) |
| **Total All-Category Spend** | `₹727,622,327.97` (`₹727.62M`) |
| **Net CAP Balance (Pooled)** | `-₹40,519,920.94` (`-₹40.52M`) — **5 Surplus (`+₹27.76M`)** vs. **8 Overrun (`-₹68.28M`)** |
| **Non-Fleet Audit Lines** | `8` lines (`₹3.06M`): `45309` (5 GET = `₹1.58M`), `Excavator` (`₹0.75M`), `-` Improvement (`₹0.37M`), `Reclaimer` (`₹0.35M`) |
| **VMI Stock Deficits** | `567` confirmed deficit lines (`₹190.80M`) out of `3,706` VMI-tracked lines; `2,614` unmapped lines |

### Contractual HMR Slab Steps (Non-Negotiable Domain Rule)
- **5,000 HMR:** `HD785-7` (DUMPER), `WA900-3E0` (WHEEL LOADER)
- **3,500 HMR:** `WD600-3` (WHEEL DOZER)
- **3,000 HMR:** `D275A-5R` (TRACK DOZER), `GD825A-2` (GRADER), `HD465-7E0` (WATER SPRINKLER)
- **USD Parity Base:** `1 USD = ₹42.00` (`parity = usd_rate / 42.0`, ranging `1.00× → 2.09×`)

---

## 3. Repository Map — Where to Look for What

```text
├── index.html                           # Core Dashboard shell (6 views + Full Report)
├── enterprise.html                      # Isolated Enterprise Analytics Suite (Phases 1–3)
├── AGENTS.md                            # ← You are here (Master AI agent operating guide)
├── README.md                            # Project overview & quick start
├── vercel.json / package.json           # Vercel Fluid Compute ESM config & caching headers
├── .env / .env.example                  # Local secrets (.env is GITIGNORED — never commit!)
│
├── api/                                 # Vercel Serverless Functions (production backend)
│   ├── chat.js                          # POST /api/chat — Gemini SSE streaming + visual widget prompt
│   └── health.js                        # GET  /api/health — API key & model health check
│
├── assets/
│   ├── css/
│   │   ├── styles.css                   # Core dashboard + AI Trend Planner (.pl-*) + Light/Dark tokens
│   │   ├── chatbot.css                  # KIM AI Copilot drawer, FAB & in-chat widgets
│   │   └── enterprise.css               # Scoped (.ent-*) styles for enterprise.html ONLY
│   └── js/
│       ├── core/
│       │   └── app.js                   # Core slicers, KPIs, charts, tables & window.__KIM_DASHBOARD_API
│       ├── ai/
│       │   ├── ai_trend_planner.js      # AI Trend & Next-Slab Spare Planner (Modules A–E)
│       │   ├── recon_query_engine.js    # <5ms local deterministic grounding & offline visual answers
│       │   └── chatbot.js               # KIM AI Copilot UI, SSE parser & Chart.js/table widget renderer
│       └── enterprise/
│           ├── enterprise_shell.js      # Read-only shell, formatters & CONTRACT_SLAB_RATES
│           ├── phase1_sla_audit.js      # Feature #4 (SLA Variance Tracker) + Feature #6 (Outlier Audit)
│           ├── phase2_vmi_fx.js         # Feature #2 (VMI Deficit Heatmap) + Feature #3 (USD FX Slider)
│           └── phase3_monte_carlo.js    # Feature #1 (1,000-Trial Monte Carlo CAP Burn Simulator)
│
├── data/
│   ├── raw/                             # Master source Excel workbook (input to ETL)
│   ├── processed/                       # Structured Excel output (Modified Dashboard.xlsx)
│   └── dashboard_data.js                # Generated JS bundle (window.RECON_DATA) read by browser
│
├── scripts/
│   ├── build_reconciliation_data.py     # Master ETL: data/raw/*.xlsx → data/processed/*.xlsx + data/dashboard_data.js
│   └── server.py                        # Local dev server + /api/chat & /api/health SSE proxy
│
├── docs/                                # Detailed subsystem documentation
│   ├── ARCHITECTURE.md                  # Runtime data flow, global bridges & script load order
│   ├── DATA_PIPELINE.md                 # How to update Excel data, JSON schema & edge cases
│   ├── MODULE_GUIDE.md                  # DOM IDs, functions & "which file owns what" lookup
│   └── DEPLOYMENT.md                    # Local dev, GitHub, Vercel env vars & QA checks
│
├── bi/                                  # Companion Power BI (.pbix), SVG canvases & PPTX deck
└── comms/                               # Stakeholder rich-HTML email template (email_draft.html)
```

---

## 4. Strict Engineering Guardrails (DO & DO NOT)

1. **NEVER edit `data/dashboard_data.js` manually.** Always update `data/raw/Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx` and run `python scripts/build_reconciliation_data.py`.
2. **NEVER commit `.env` or hardcode API keys.** `.env` is gitignored; production keys live only in Vercel encrypted env vars (`GEMINI_API_KEY`, `GEMINI_MODEL`, optional `GROQ_API_KEY`).
3. **Preserve Enterprise Suite isolation.** `enterprise.html` and `assets/js/enterprise/*.js` are strictly read-only consumers of `window.RECON_DATA`. Do NOT couple `app.js` state into `enterprise.html`, and keep all enterprise CSS scoped under `.ent-*`.
4. **Keep `api/chat.js` and `scripts/server.py` synchronized.** Both implement `POST /api/chat` SSE streaming (`{ messages, context }` → `data: {"delta": "..."}\n\n`). Any prompt or payload change must be updated in BOTH files.
5. **Preserve Gemini low-latency config.** Always pass `thinkingConfig: { thinkingLevel: 'MINIMAL' }` and `maxOutputTokens: 4096` for `gemini-3.5-flash-lite` (do NOT use `thinkingBudget: 0` — returns HTTP 400 on 3.5 models).
6. **Respect `api/*.js` Vercel Fluid Compute ESM format.** `"type": "module"` is set in `package.json`. Use Web Standard `export async function POST(req)` / `GET(req)` / `OPTIONS()` — do NOT re-introduce deprecated `export const config = { runtime: 'edge' }`.
7. **Always bump cache-bust query versions** (`?v=X.Y`) in `index.html` / `enterprise.html` when modifying CSS/JS files, and run `node --check` on every modified JS file before pushing.
8. **Handle retired machine `60243` explicitly.** In forward forecasting (`ai_trend_planner.js`, `phase2_vmi_fx.js`, `phase3_monte_carlo.js`), exclude `60243` from active run-hour projections and badge it `Retired (Jul 2017)`.

---

## 5. Fast Symptom → File Troubleshooting Map

| If you need to change or debug... | Go directly to... |
|---|---|
| Excel extraction, slab mapping, VMI calculation, or adding a new machine | `scripts/build_reconciliation_data.py` + `docs/DATA_PIPELINE.md` |
| Topbar, underline tabs, segmented equipment pills, or left filter sidebar | `assets/css/styles.css` + `index.html` |
| Bidirectional filters (`Equipment ↔ Model ↔ M/C ↔ Year ↔ Slab`) or Overview/Analytics/Decomp/Fleet/Forecast charts | `assets/js/core/app.js` |
| Next-Slab Countdown, CAP/FMC/Non-Cap/GET predictor, UMC VMI `ORDER NOW` table, or Yearly/Slab+Forecast trends | `assets/js/ai/ai_trend_planner.js` |
| KIM AI Copilot chat drawer, streaming widget rendering, or suggested prompts | `assets/js/ai/chatbot.js` + `assets/css/chatbot.css` |
| Local `<5ms` grounding context sent to Gemini or offline visual answers | `assets/js/ai/recon_query_engine.js` |
| Gemini system prompt, model fallback chain, or SSE streaming backend | `api/chat.js` (Vercel) + `scripts/server.py` (Local) |
| Enterprise SLA Penalty Tracker or Non-FMC/GET Outlier Audit | `assets/js/enterprise/phase1_sla_audit.js` + `enterprise.html` |
| Enterprise VMI Deficit Heatmap or USD Parity Sensitivity Slider | `assets/js/enterprise/phase2_vmi_fx.js` + `enterprise.html` |
| Enterprise Monte Carlo 1,000-Trial CAP Burn Simulator | `assets/js/enterprise/phase3_monte_carlo.js` + `enterprise.html` |

---

## 6. Standard Verification Checklist Before Every Push

```powershell
# 1. Syntax check all JS files
Get-ChildItem -Recurse -Include *.js -Path assets,api | ForEach-Object { node --check $_.FullName }

# 2. Confirm .env is NOT staged/tracked
git status -s

# 3. Run local server and verify health + UI
python scripts/server.py 8090
# Check http://localhost:8090/api/health -> {"ok": true, "hasGemini": true}
# Verify http://localhost:8090/index.html and http://localhost:8090/enterprise.html (0 console errors)

# 4. Push to main (triggers automatic Vercel production deploy)
git push origin main
```
