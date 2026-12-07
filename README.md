# Tata Steel KIM — Full-Fleet CAP Reconciliation Dashboard & AI Copilot

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An executive web analytics platform and real-time **KIM AI Copilot** built for **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)** to reconcile **Allocated CAP Value (Fund)** vs. **FMC Cap Consumption, NON-Cap Consumption, and GET Spend** across the complete **13-unit Komatsu mining fleet** (Oct 2015 – Oct 2026, `YEAR 1`–`YEAR 12`).

## Fleet Coverage (13 Units • 6 Equipment Types)

| Equipment Type | Model | M/C Sl. No. (Machine No.) | Contractual HMR Slab |
|---|---|---|---|
| **Dumper (4)** | `HD785-7` | `N10706` (`O-2K027`), `N10710` (`O-2K028`), `N10711` (`O-2K029`), `N10712` (`O-2K030`) | 5,000 HMR (`SLAB 1`–`SLAB 9`) |
| **Track Dozer (3)** | `D275A-5R` | `45086` (`T-2K003`), `45087` (`T-2K004`), `45088` (`T-2K005`) | 3,000 HMR (`SLAB 1`–`SLAB 8`) |
| **Wheel Loader (2)** | `WA900-3E0` | `60242` (`WL-2K003`), `60243` (`WL-2K004`) | 5,000 HMR (`SLAB 1`–`SLAB 4`) |
| **Wheel Dozer (1)** | `WD600-3` | `50407` (`WD-2K001`) | 3,500 HMR (`SLAB 1`–`SLAB 5`) |
| **Motor Grader (1)** | `GD825A-2` | `12974` (`G-2K003`) | 3,000 HMR (`SLAB 1`–`SLAB 3`) |
| **Water Sprinkler (2)** | `HD465-7E0` | `N10285` (`WS T2K01`), `N10286` (`WS-2K02`) | 3,000 HMR (`SLAB 1`–`SLAB 3`) |

## Key Features

- **Real-Time KIM AI Copilot (ChatGPT-Grade Visual Assistant)**:
  - Grounded in all 1,579 monthly SMR logs and 6,320 spares invoice lines via a `<5ms` deterministic local query engine (`recon_query_engine.js`) paired with real-time Gemini SSE streaming (`/api/chat`).
  - Renders structured executive UI widgets inside chat replies: **KPI metric strips**, **inline interactive Chart.js bar/line/doughnut charts**, **comparison tables**, **root-cause alert callouts**, **follow-up chips**, and **1-click Dashboard Action Buttons** that filter or navigate the live dashboard.
  - Supports docked drawer + expanded full ChatGPT modal, saved conversation history, Light/Dark modes, and an instant offline analytical fallback.
- **Docked Compact Filter Rail + Sticky Top Equipment Bar**:
  - One-click top equipment pills (`All Fleet`, `Dumper`, `Track Dozer`, `Wheel Loader`, `Wheel Dozer`, `Grader`, `Sprinkler`) + bidirectional `Equipment Type ↔ Model ↔ M/C Sl. No. / Machine No.` cascading filters (`Operating Year`, `HMR Slab`, `Spend Category`, `Org Filters`).
- **M/C Serial Number Comparison & Slab Trends**:
  - Side-by-side serial number bar comparisons (`CAP vs FMC`, `Net Balance`, `Run Hrs & Util %`), multi-unit slab progression trend lines (`FMC`, `CAP Value`, `Variance`, `Total Spend`), and dynamic `Unit Summary` / `Slab FMC Matrix` / `Slab CAP Fund Matrix`.
- **Full 5-Tab Executive Workspace**:
  - `Overview`, `Slab & Year Analysis`, `Decomposition Trees`, `Fleet & VMI Ledger` (13-unit benchmark + 6,320-line VMI ledger + legacy Slab 5 dumper view), and `CAP Forecast` (contractual rate presets for all 13 units).

## Running Locally

1. Copy `.env.example` to `.env` and add your free [Google AI Studio Gemini API Key](https://aistudio.google.com/apikey):
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```
2. Start the local dashboard + AI streaming server:
   ```bash
   python server.py 8090
   ```
3. Open [http://localhost:8090/index.html](http://localhost:8090/index.html).

## Deploying to Vercel

1. Import this repository in [Vercel](https://vercel.com).
2. Add Environment Variables under **Project Settings → Environment Variables**:
   - `GEMINI_API_KEY` (required for live AI streaming)
   - `GEMINI_MODEL` (`gemini-3.5-flash-lite`)
   - `GROQ_API_KEY` (optional free failover)
3. Deploy — Vercel serves all static dashboard assets on global CDN and runs `api/chat.js` + `api/health.js` as Fluid Compute streaming functions.

## License

Released under the [MIT License](LICENSE) — Copyright (c) 2026 Ayush Kumar Sahoo.
