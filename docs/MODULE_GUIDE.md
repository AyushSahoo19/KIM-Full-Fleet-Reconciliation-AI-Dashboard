# Module Guide — File-by-File Ownership & DOM Reference

Use this reference to locate the exact file, state object, function, or DOM element ID responsible for any UI control, chart, calculation, or API call.

---

## 1. Core Dashboard (`index.html`, `assets/js/core/app.js`, `assets/css/styles.css`)

### Layout & Navigation Structure
- **`.app-header` (`height: 88px`, sticky `top: 0`):**
  - `.topbar` (`50px`): Brand mark, `#globalSearchInput`, `Ask KIM AI` (injected by `chatbot.js`), `Enterprise Suite` (`<a href="enterprise.html">`), `#btnCurrencyFormat` (`M` ↔ `₹ Cr/L`), `#btnExportCsv`, Print, `#btnThemeToggle` (Light/Dark), `OMQ • KIM` user chip.
  - `.subnav` (`38px`): Single-line minimal underline tabs (`#workspaceNav .tab-btn[data-view="overview|analytics|decomposition|fleet|forecast|planner|all"]`) + `#activeFilterSummary`.
- **`.app-layout` (`grid-template-columns: 224px minmax(0, 1fr)`):**
  - **`#filterSidebar`** (`top: 88px`, full height): `#btnResetFilters`, `#activeEquipmentStrip`, `#slicerEquipment`, `#slicerMC`, `#slicerYear`, `#slicerSlab`, `#slicerCategory`, `#btnToggleOrgFilters`, `#orgFiltersDrawer` (`#slicerDivision`, `#slicerDepartment`, `#slicerSection`, `#slicerModel`).
  - **`.content-column`:**
    - `.top-equip-bar` (sticky `top: 88px`, flush to sidebar right edge): `#btnToggleSidebar` (`Filters` collapse toggle) + centered `#equipQuickPills` segmented rail (`All Fleet (13)` + 6 equipment types).
    - `<main class="workspace">`: Contains the 6 `.view-panel[data-view-panel]` sections.

### Key Functions & Public API in `assets/js/core/app.js`
- `switchView(viewId)` — Shows/hides `.view-panel`s, resizes Chart.js instances, activates `window.KIM_TREND_PLANNER.onViewActivated()` when switching to `planner` or `all`.
- `getFilteredData()` — Applies all active slicers + global search query to `window.RECON_DATA`.
- `renderDashboard()` — Master render loop updating KPIs, Blue Banner, all core charts, serial-number comparison (`renderUnitComparisonAndSlabTrends`), decomposition trees, VMI ledger, forecast calculator, and calling `window.KIM_TREND_PLANNER.syncFromDashboard(state)`.
- `window.__KIM_DASHBOARD_API` — Exposes `getState()`, `switchView(viewId)`, and `applyFilter({ equipment, mc, year, slab, category, view })` for KIM AI Copilot 1-click actions.

---

## 2. AI Trend & Slab Planner (`assets/js/ai/ai_trend_planner.js`)

Mounted inside `#view-planner` (`data-view-panel="planner"`) in `index.html`; CSS scoped under `.pl-*` at the bottom of `assets/css/styles.css`.

| Module | Key Functions | Key DOM IDs |
|---|---|---|
| **Module A: 13-Unit Slab Readiness Countdown** | `computeReadinessBoard()`, `renderReadinessBoard()` | `#tbodyPlannerReadiness` (clickable rows select `MC::<mc>`) |
| **Module B: Next-Slab CAP/FMC/Non-Cap/GET Predictor** | `predictForUnit()`, `renderForecastKpis()` | `#plTargetSelect`, `#plSlabHorizon`, `#plCategoryFocus`, `#plParity`, `#plSafetyBuffer`, `#plMethodBadge`, `#plForecastKpis` |
| **Module C: UMC BOM & VMI Stock Verifier** | `buildUmcProcurementPlan()`, `renderUmcTable()` | `#plUmcActionPills`, `#plUmcSearch`, `#tbodyPlannerUmc`, `#btnExportPlannerCsv` |
| **Module D: Multi-Unit Yearly & Slab+Forecast Trends** | `renderTrendCharts()` | `#chartPlannerYearlyTrend`, `#plYearlyMetricPills`, `#chartPlannerSlabTrend`, `#plSlabTrendModePills` |
| **Module E: Gemini AI Strategic Brief** | `generateGeminiPlanningBrief()`, `renderLocalBriefHtml()` | `#btnGenerateAiBrief`, `#plAiBriefStatus`, `#plAiBriefBody`, `#btnOpenBriefInChat` |
| **Public Bridge (`window.KIM_TREND_PLANNER`)** | `syncFromDashboard()`, `onViewActivated()`, `resizeCharts()`, `getCopilotPlanningContext(scope)` | Shared with `app.js` & `recon_query_engine.js` |

> **Pitfall Note:** Target keys use 4-character prefixes `MC::` and `EQ::` (`plState.targetKey.slice(4)`).

---

## 3. KIM AI Copilot (`recon_query_engine.js`, `chatbot.js`, `chatbot.css`, `api/chat.js`)

| File | Key Responsibilities |
|---|---|
| `assets/js/ai/recon_query_engine.js` | `getStaticDigest()`, `parseQueryIntent()`, `buildGroundedPayload()` (injects `nextSlabPlan` when forecast/order/planning keywords match), `buildOfflineVisualAnswer()`. |
| `assets/js/ai/chatbot.js` | Injects topbar `Ask KIM AI` button + floating FAB `#kimChatFab` + slide-over drawer `#kimChatDrawer`. Streams `POST /api/chat` (`{ messages, context }`), parses `data: {"delta":"..."}` SSE lines, renders ` ```widget ` JSON blocks (`kpi_grid`, `chart`, `table`, `callout`, `actions`, `followups`). |
| `api/chat.js` (Vercel) & `scripts/server.py` (Local) | Server-side SSE proxy keeping `GEMINI_API_KEY` secret. Uses `gemini-3.5-flash-lite` with `thinkingConfig: { thinkingLevel: 'MINIMAL' }` and `maxOutputTokens: 4096` (~0.85s TTFT), with automatic fallback to `gemini-flash-lite-latest` / `gemini-3.5-flash` / optional Groq. |

---

## 4. Isolated Enterprise Analytics Suite (`enterprise.html`, `assets/css/enterprise.css`, `assets/js/enterprise/*`)

| File | Feature(s) | Key DOM IDs |
|---|---|---|
| `enterprise_shell.js` | Shared read-only shell (`window.KIM_ENTERPRISE`), `CONTRACT_SLAB_RATES`, currency/theme toggles, phase router (`#phase1/#phase2/#phase3`), `downloadCsv()` | `#entPhaseNav`, `#entBtnCurrency`, `#entBtnTheme` |
| `phase1_sla_audit.js` | **Feature #4:** SLA Penalty & Contractor Variance Tracker (`unit` / `pooled` / `slab` clauses, liability share %, grace band %)<br>**Feature #6:** Non-FMC & GET Outlier Audit Drilldown (`non_fleet` / `outliers` / `hygiene`) | `#slaSettlementPills`, `#slaContractorShare`, `#slaGraceBand`, `#slaEquipFilter`, `#slaKpiRow`, `#chartSlaExposure`, `#tbodySlaScorecard`, `#btnExportSlaCsv`<br>`#auditBucketPills`, `#auditThreshold`, `#auditCatFilter`, `#auditSearch`, `#auditKpiRow`, `#chartAuditScatter`, `#tbodyAuditLedger`, `#btnExportAuditCsv` |
| `phase2_vmi_fx.js` | **Feature #2:** Equipment × Slab VMI Deficit Heatmap (`spend` / `lines` / `unmapped`) + clickable cell drilldown<br>**Feature #3:** Multi-Currency USD Parity Sensitivity Slider (`forward` vs `historical`, `₹65–₹105/USD`, break-even USD) | `#vmiHeatmapMetricPills`, `#vmiHeatmapKpis`, `#vmiHeatmapContainer`, `#vmiDrillTitle`, `#btnResetHeatmapCell`, `#tbodyVmiCritical`, `#btnExportVmiHeatmapCsv`<br>`#fxScopePills`, `#fxUsdSlider`, `#fxPresetBtns`, `#fxHeroStats`, `#chartFxHistory`, `#chartFxElasticity` |
| `phase3_monte_carlo.js` | **Feature #1:** 1,000-Trial Box-Muller Monte Carlo CAP Burn Simulator (P10/P50/P90 fan curve, terminal histogram, VaR 90%, 13-unit risk matrix with `60243` badged Retired) | `#mcTargetUnit`, `#mcHorizon`, `#mcVolatility`, `#mcParityInput`, `#btnRerunMonteCarlo`, `#mcPercentileCards`, `#chartMcFan`, `#chartMcHist`, `#tbodyMcFleetRisk` |

---

## 5. Companion Folders (`bi/`, `comms/`)
- **`bi/`**: Power BI `.pbix` reports (`REconcilation v-3.pbix`, `REconcilation_Modern_Bsinx_v4.pbix`), PowerPoint executive deck (`Reconcillation Dashboard.pptx`), and `bi/templates/` (`Bsinx_Modern_Theme.json` & SVG canvases).
- **`comms/email_draft.html`**: Standalone browser page with inline-styled Outlook/Gmail-safe HTML tables and a 1-click **"Copy Formatted Email"** button (`text/html` clipboard).
