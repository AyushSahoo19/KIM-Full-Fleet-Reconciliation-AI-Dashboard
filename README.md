# Tata Steel KIM — Full-Fleet CAP Reconciliation & AI Analytics Dashboard

Executive heavy-mining fleet CAP reconciliation, predictive next-slab spare planning, real-time Gemini AI Copilot, and isolated Enterprise Analytics Suite for **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

### Live Production URLs
- **Main Reconciliation Dashboard & AI Trend Planner:** https://kim-reconciliation-ai-dashboard.vercel.app/
- **Enterprise Analytics Suite (Phases 1–3):** https://kim-reconciliation-ai-dashboard.vercel.app/enterprise.html

---

## Executive Data Coverage (Oct 2015 – Oct 2026)

Reconciled to **0.00 paisa variance** against `Summary upto October'26`:

| Metric | Verified Total | Scope |
|---|---:|---|
| **Fleet Units** | **13 Units (6 Types)** | 4 Dumpers (`HD785-7`), 3 Track Dozers (`D275A-5R`), 2 Wheel Loaders (`WA900-3E0`), 1 Wheel Dozer (`WD600-3`), 1 Grader (`GD825A-2`), 2 Water Sprinklers (`HD465-7E0`) |
| **Allocated CAP Fund** | **₹514.97M** (`₹51.50 Cr`) | `1,579` monthly SMR logs (`Run Hrs × Contractual Cost/Hr × USD Parity`) |
| **FMC CAP Consumption** | **₹555.49M** (`₹55.55 Cr`) | `107.9%` utilization across contractual HMR slabs (`5k / 3.5k / 3k`) |
| **Non-Cap & GET Spend** | **₹72.70M** & **₹99.43M** | `6,320` spares PO lines (Total all-category spend: **₹727.62M**) |
| **Net CAP Balance** | **-₹40.52M** | 5 Surplus units (`+₹27.76M`) vs. 8 Overrun units (`-₹68.28M`) |

---

## Core Modules

1. **Core CAP Reconciliation Workspace (`index.html`)**
   - Bidirectional cascading filters (`Equipment Type ↔ Model ↔ M/C Sl. No. ↔ Machine No.`), docked left filter sidebar, centered segmented top equipment quick-filter bar, serial-number-wise comparison & slab trends, Decomposition Trees, Fleet & VMI Ledger, CAP Forecast, and 1-click CSV export.
2. **AI Trend Analysis & Next-Slab Spare Planner (`AI Trend Planner` Tab)**
   - 13-unit slab readiness & crossing ETA countdown, 3-tier next-slab CAP/FMC/Non-Cap/GET predictor using official 10-slab contractual rates + peer benchmarks, predicted UMC BOM verified against live VMI stock (`ORDER NOW` / `VERIFY & PRE-BOOK` / `KEEP IN STOCK` + PO-ready CSV), multi-unit yearly & slab+forecast trend charts, and live Gemini AI Strategic Briefs.
3. **KIM AI Copilot (`Ask KIM AI`)**
   - Real-time Gemini SSE streaming assistant backed by a `<5ms` local deterministic grounding engine (`assets/js/ai/recon_query_engine.js`). Renders interactive KPI grids, Chart.js charts, tables, callouts, and 1-click dashboard filter buttons directly in chat, with full offline fallback.
4. **Isolated Enterprise Analytics Suite (`enterprise.html`)**
   - **Phase 1:** Automated SLA Penalty & Contractor Variance Tracker (`Per-Machine` vs. `Fleet-Pooled` vs. `Slab-Wise`) + Non-FMC & GET Outlier Audit Drilldown.
   - **Phase 2:** Equipment × Slab VMI Stock Deficit Heatmap (`567` deficits cleanly separated from `2,614` unmapped lines) + Multi-Currency USD Parity Sensitivity Slider (`₹42` base).
   - **Phase 3:** 1,000-Trial Monte Carlo CAP Burn & Overrun Date Simulator (P10/P50/P90 fan curves, terminal histograms, VaR 90% contingency buffers, and 13-unit fleet risk matrix).

---

## Data & Execution Architecture

```mermaid
flowchart LR
    RAW["data/raw/<br/>Master Excel (.xlsx)"] -->|"python scripts/build_reconciliation_data.py"| PROC["data/processed/<br/>Modified Dashboard.xlsx"]
    RAW -->|"python scripts/build_reconciliation_data.py"| JS["data/dashboard_data.js<br/>(window.RECON_DATA)"]
    JS --> CORE["index.html<br/>Core + AI Trend Planner"]
    JS --> ENT["enterprise.html<br/>Enterprise Suite (Phases 1–3)"]
    JS --> ENG["recon_query_engine.js<br/>(<5ms Local Grounding)"]
    ENG -->|"POST /api/chat"| API["api/chat.js (Vercel)<br/>or scripts/server.py (Local)"]
    API -->|"SSE Stream"| BOT["KIM AI Copilot &<br/>Strategic Planner Brief"]
```

---

## Quick Start (Local Development)

1. **Configure API Key** (for live Gemini streaming; offline visual fallback works without a key):
   ```powershell
   Copy-Item .env.example .env
   # Set GEMINI_API_KEY=... and GEMINI_MODEL=gemini-3.5-flash-lite in .env
   ```
2. **Start Local Server:**
   ```powershell
   python scripts/server.py 8090
   ```
3. **Open in Browser:**
   - Main Dashboard: `http://localhost:8090/`
   - Enterprise Suite: `http://localhost:8090/enterprise.html`
   - Stakeholder Email Template: `http://localhost:8090/comms/email_draft.html`

## Updating Dashboard Data (Monthly Refresh)

1. Update the master Excel file in `data/raw/Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx`.
2. Close `data/processed/Modified Dashboard.xlsx` if open in Excel, then run:
   ```powershell
   python scripts/build_reconciliation_data.py
   ```
3. Commit and push `data/dashboard_data.js` (and updated Excel files if desired) to `main` — Vercel automatically deploys the updated dashboard in ~10 seconds.

---

## Documentation Index

| Document | Purpose |
|---|---|
| **[AGENTS.md](AGENTS.md)** | Master context, verified invariants, folder map & guardrails for coding agents |
| **[knowledge/README.md](knowledge/README.md)** | Complete Formula & Methodology Knowledge Base (CAP Reconciliation, ABP Forecast & Backtest, Material Life Benchmarks, 21-Unit Fleet Coverage) |
| **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** | System architecture, script load order, global JS bridges & AI widget protocol |
| **[docs/DATA_PIPELINE.md](docs/DATA_PIPELINE.md)** | Excel → Python ETL → `dashboard_data.js` workflow, JSON schema & contractual rate tables |
| **[docs/MODULE_GUIDE.md](docs/MODULE_GUIDE.md)** | File-by-file module guide, DOM IDs, state keys & where to edit what |
| **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** | Local server, GitHub workflow, Vercel Fluid Compute deployment & security checks |
