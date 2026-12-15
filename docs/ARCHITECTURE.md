# System Architecture & Execution Flow

This document explains how the browser frontend, local predictive/grounding engines, Vercel Fluid Compute AI endpoints, and isolated Enterprise Analytics Suite interact at runtime.

---

## 1. High-Level Architectural Separation

The application is intentionally organized into **two independent HTML entry points** sharing the same read-only dataset (`data/dashboard_data.js`) and AI backend (`/api/chat`):

1. **Core Operational Workspace (`index.html`)**
   - Loads `assets/css/styles.css` and `assets/css/chatbot.css`.
   - Houses 6 workspace tabs (`overview`, `analytics`, `decomposition`, `fleet`, `forecast`, `planner`) + `all` (Full Report), docked left filter sidebar, top-middle segmented equipment bar, and KIM AI Copilot.
2. **Isolated Enterprise Analytics Suite (`enterprise.html`)**
   - Loads `assets/css/styles.css`, `assets/css/chatbot.css`, and scoped `assets/css/enterprise.css`.
   - Zero dependency on `assets/js/core/app.js` — changes inside `enterprise.html` or `assets/js/enterprise/*.js` cannot break core reconciliation views.

---

## 2. Exact Script Load Order & Runtime Boot Sequence

### A. Core Dashboard (`index.html`)
Scripts execute sequentially at the bottom of `<body>`:

| Load Order | File | Global Export Created | Responsibility |
|---:|---|---|---|
| 1 | `Chart.js 4.4.1` (CDN) | `window.Chart` | Chart rendering library |
| 2 | `data/dashboard_data.js` | `window.RECON_DATA` | Full 13-unit dataset (`fleetMeta`, `yearwiseCapValue`, `capConsumption`, Slab 5 sets) |
| 3 | `assets/js/core/app.js` | `window.__KIM_DASHBOARD_API`, `window.__switchView`, `window.__selectEquipmentType`, `window.__focusFleetUnit` | Initializes slicers, renders Overview/Analytics/Decomp/Fleet/Forecast, binds UI events |
| 4 | `assets/js/ai/ai_trend_planner.js` | `window.KIM_TREND_PLANNER` | 13-unit slab readiness, 3-tier next-slab CAP/UMC predictor, VMI verifier, trend charts, Gemini brief |
| 5 | `assets/js/ai/recon_query_engine.js` | `window.KIM_QUERY_ENGINE` | `<5ms` deterministic rollups, intent parser, grounded JSON packet builder, offline visual fallback |
| 6 | `assets/js/ai/chatbot.js` | Self-mounted DOM (`#kimChatFab`, `#kimChatDrawer`) | Real-time SSE streaming chat UI + interactive widget renderer |

**Synchronization Hooks (Core ↔ Planner ↔ Copilot):**
- Whenever any filter, currency mode (`M` vs `INR`), or Dark Mode changes in `app.js`, `renderDashboard()` calls `window.KIM_TREND_PLANNER.syncFromDashboard(state)` and dispatches `window.dispatchEvent(new CustomEvent('kim-dashboard-updated'))`.
- Whenever a user switches to the `planner` (or `all`) view, `switchView()` calls `window.KIM_TREND_PLANNER.onViewActivated()` to render & resize charts cleanly.
- Whenever a user asks **KIM AI Copilot** a forecast/planning/order question, `recon_query_engine.js` invokes `window.KIM_TREND_PLANNER.getCopilotPlanningContext(scope)` so chat answers match the AI Trend Planner rupee-for-rupee.

### B. Enterprise Analytics Suite (`enterprise.html`)
| Load Order | File | Global Export / Hook | Responsibility |
|---:|---|---|---|
| 1 | `data/dashboard_data.js` | `window.RECON_DATA` | Read-only shared fleet dataset |
| 2 | `assets/js/ai/recon_query_engine.js` | `window.KIM_QUERY_ENGINE` | Grounding engine for KIM AI Copilot |
| 3 | `assets/js/enterprise/enterprise_shell.js` | `window.KIM_ENTERPRISE`, `window.__KIM_DASHBOARD_API` | Phase switcher (`#phase1/#phase2/#phase3`), formatters, CSV exporter, `CONTRACT_SLAB_RATES` |
| 4 | `assets/js/enterprise/phase1_sla_audit.js` | `registerPhase('phase1', ...)` | Feature #4 (SLA Penalty Tracker) + Feature #6 (Outlier Audit Drilldown) |
| 5 | `assets/js/enterprise/phase2_vmi_fx.js` | `registerPhase('phase2', ...)` | Feature #2 (VMI Stock Deficit Heatmap) + Feature #3 (USD Parity Sensitivity Slider) |
| 6 | `assets/js/enterprise/phase3_monte_carlo.js` | `registerPhase('phase3', ...)` | Feature #1 (1,000-Trial Monte Carlo CAP Burn Simulator) |
| 7 | `assets/js/ai/chatbot.js` | Self-mounted AI drawer | Full KIM AI Copilot available inside Enterprise Suite too |

---

## 3. Real-Time AI Streaming & Visual Widget Protocol

```mermaid
sequenceDiagram
    participant U as User (Browser)
    participant C as chatbot.js
    participant Q as recon_query_engine.js
    participant A as /api/chat (Vercel or server.py)
    participant G as Gemini 3.5 Flash Lite

    U->>C: Submits question (e.g. "Compare all 4 HD785-7 dumpers")
    C->>Q: buildGroundedPayload(question, activeState) (<5ms)
    Q-->>C: Compact verified JSON (digest + targeted rollups + nextSlabPlan)
    C->>A: POST /api/chat { messages, context }
    A->>G: streamGenerateContent?alt=sse (thinkingLevel: MINIMAL)
    loop Live SSE Chunks
        G-->>A: Text delta
        A-->>C: data: {"delta":"..."}\n\n
        C->>U: Streams Markdown + renders ```widget JSON (KPIs, Chart.js, Tables, Actions)
    end
    A-->>C: data: {"done":true,"model":"gemini-3.5-flash-lite"}
```

### Supported Visual Widget Types (` ```widget ` blocks)
1. `kpi_grid` — Responsive 2–4 card executive KPI strip (`tone: green | blue | red | amber | slate`).
2. `chart` — Inline Chart.js `bar`, `line`, or `doughnut` chart using raw numeric rupees.
3. `table` — Clean tabular comparison / top spares breakdown.
4. `callout` — Highlighted root-cause alert (`tone: info | success | warning | danger`).
5. `actions` — 1-click buttons invoking `window.__KIM_DASHBOARD_API.applyFilter(...)` or `.switchView(...)`.
6. `followups` — Clickable next-question chips appended at the bottom of the reply.

### Automatic Resilience (Offline Fallback)
If `/api/chat` is unavailable (no API key, network offline, or upstream error), `chatbot.js` seamlessly falls back to `window.KIM_QUERY_ENGINE.buildOfflineVisualAnswer()` and `ai_trend_planner.js` renders its instant local executive brief — the UI never dead-ends.
