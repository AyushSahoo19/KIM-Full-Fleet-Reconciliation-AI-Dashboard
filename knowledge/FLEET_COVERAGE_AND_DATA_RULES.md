# Fleet Coverage, Machine Register & Data Provenance Rules

> **Source Workbooks (Active Primary Sources in `data/raw/`):**  
> 1. Old Fleet: `data/raw/Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_L&T Spare Sub Category, UMC, HMR.xlsx`  
> 2. New Fleet: `data/raw/Reconciliation new fleet_KIM_31.10.2026 UMC NO.xlsx`  
> **ETL Pipeline:** `scripts/build_reconciliation_data.py` → `data/processed/Modified Dashboard.xlsx` + `data/dashboard_data.js`

---

## 1. Old Fleet vs. New Fleet Data Coverage Comparison

| Dimension | Old Fleet Workbook (13 Units) | New Fleet Workbook (8 Units) |
|---|---|---|
| **Equipment Types Present** | **All 6 Types:** Dumper (4), Track Dozer (3), Wheel Loader (2), Wheel Dozer (1), Grader (1), Water Sprinkler (2) | **Only 3 Types:** Dumper (6), Track Dozer (1), Wheel Loader (1). *Zero rows exist for Wheel Dozer, Grader, or Water Sprinkler.* |
| **Monthly SMR Logs** | **Oct 2015 – Oct 2026** (`YEAR 1–12`, `1,579` rows — complete every calendar year 2015–2026) | **Jul 2020 – Oct 2026** (`YEAR 1–7`, `574` rows) |
| **Spares PO Invoices** | **Nov 2015 – Oct 2026** (`6,320` PO lines — complete across 2015–2026, incl. `3,887` lines in 2015–2021) | **Jan 2022 – Oct 2026** (`2,089` PO lines, `YEAR 2–7` — 0 POs in 2020–2021 under `SLAB 1` warranty) |
| **Recorded `HMR` on Invoices** | **`6,309` Exact HMR (99.83%)** + `4` SMR-Derived + `7` None | **`2,087` Exact HMR (99.90%)** + `2` None |
| **`Spare Sub-Category` Column** | **`5,250` Recorded (83.1%)** + `191` UMC-Matched + `879` Inferred *(743 GET)* | **`1,996` Recorded (95.5%)** + `93` Inferred *(73 GET)* |
| **Tata Steel SAP `UMC NO.`** | **`4,117` Cross-Matched (65.1%)** via shared Part Numbers from New Fleet | **`2,089 / 2,089` Recorded (100.0%)** in Col 8 (`583` unique mappings) |
| **VMI Stock Availability** | **Present** (`availability` & `vmi_status`) | **Not in raw sheet** (`null` unless Material matches Old Fleet VMI stock) |

---

## 2. Complete 21-Machine Fleet Register

### A. New Fleet Sheet (`8` Machines — `Jul 2020 – Oct 2026`)

| Equipment | M/C Sl. No. | Machine No. | Model | Slab Step | POs (New Sheet) | Notes |
|---|---|---|---|---:|---:|---|
| **DUMPER** | `N11266` | `O-2K035` | `HD785-7` | `6,000` | `523` | Includes typo fix `N10266` → `N11266` |
| **DUMPER** | `N11267` | `O-2K036` | `HD785-7` | `6,000` | `466` | Includes typo fix `N10267` → `N11267` |
| **DUMPER** | `N11268` | `O-2K037` | `HD785-7` | `6,000` | `460` | 100% Exact HMR |
| **DUMPER** | `N11269` | `O-2K038` | `HD785-7` | `6,000` | `169` | 100% Exact HMR |
| **DUMPER** | `N11270` | `O-2K039` | `HD785-7` | `6,000` | `170` | 100% Exact HMR |
| **DUMPER** | `N11271` | `O-2K040` | `HD785-7` | `6,000` | `113` | 100% Exact HMR |
| **TRACK DOZER** | `45309` | `T-2K007` | `D275A-5R` | `3,000` | `84` | +5 GET lines also appear in Old Fleet sheet |
| **WHEEL LOADER** | `60363` | `WL-2K008` | `WA900-3E0` | `6,000` | `102` | 100% Exact HMR |

### B. Old Fleet Sheet Only (`13` Machines — `Oct 2015 – Oct 2026`)
*Not present in the New Fleet workbook; managed entirely from the Old Fleet workbook with SMR-Derived HMR & UMC-Matched Sub-Categories:*

| Equipment | M/C Sl. No. | Machine No. | Model | Slab Step | POs | Status / Notes |
|---|---|---|---|---:|---:|---|
| **DUMPER** | `N10706` | `O-2K027` | `HD785-7` | `5,000` | `918` | Active (`SLAB 1–9`) |
| **DUMPER** | `N10710` | `O-2K028` | `HD785-7` | `5,000` | `697` | Active (`SLAB 1–8`) |
| **DUMPER** | `N10711` | `O-2K029` | `HD785-7` | `5,000` | `846` | Active (`SLAB 1–8`) |
| **DUMPER** | `N10712` | `O-2K030` | `HD785-7` | `5,000` | `744` | Active (`SLAB 1–9`) |
| **TRACK DOZER** | `45086` | `T-2K003` | `D275A-5R` | `3,000` | `568` | Active (`SLAB 1–8`) |
| **TRACK DOZER** | `45087` | `T-2K004` | `D275A-5R` | `3,000` | `323` | Active (`SLAB 1–7`) |
| **TRACK DOZER** | `45088` | `T-2K005` | `D275A-5R` | `3,000` | `552` | Active (`SLAB 1–8`) |
| **WHEEL LOADER** | `60242` | `WL-2K003` | `WA900-3E0` | `5,000` | `675` | Active (`SLAB 1–4`) |
| **WHEEL LOADER** | `60243` | `WL-2K004` | `WA900-3E0` | `5,000` | `0` | **Retired (Jul 2017)** — excluded from forward forecasts |
| **WHEEL DOZER** | `50407` | `WD-2K001` | `WD600-3` | `3,500` | `522` | Old Fleet only (`SLAB 1–5`) |
| **GRADER** | `12974` | `G-2K003` | `GD825A-2` | `3,000` | `326` | Old Fleet only (`SLAB 1–3`) |
| **WATER SPRINKLER** | `N10285` | `WS T2K01` | `HD465-7E0` | `3,000` | `71` | Old Fleet only (`SLAB 1–3`) |
| **WATER SPRINKLER** | `N10286` | `WS-2K02` | `HD465-7E0` | `3,000` | `70` | Old Fleet only (`SLAB 1–3`) |

---

## 3. Special Handling & Data Quality Guardrails

1. **Retired Machine `60243` (`WA900-3E0`)**:
   - Retained in historical SMR logs (`yearwiseCapValue`) so Old Fleet historical totals reconcile to `0.00` paisa.
   - Explicitly excluded (`0 Hrs`, `₹0`) from all forward-looking modules (`abp_forecast_engine.js`, `ai_trend_planner.js`, `phase2_vmi_fx.js`, `phase3_monte_carlo.js`) and badged `Retired (Jul 2017)`.
2. **Non-Fleet (`OTHER`) & Improvement Rows**:
   - `2` New Fleet rows (`Improvement(HB Jena)` — `PROXIMITY SENSOR WITH 30 MTS DUAL RADAR`, `₹7.46L`, `mc = "-"`) plus Old Fleet `Reclaimer` / `Excavator` / `Improvement` lines are retained in total spend & isolated in the **Enterprise Non-FMC & GET Outlier Audit** ledger (`enterprise.html`), while excluded from machine-specific slab charts.
3. **Typo Corrections in ETL**:
   - Raw New Fleet POs referencing `N10266` and `N10267` (verified same `HD785-7` contracts) are mapped automatically to `N11266` and `N11267` via `NEW_MC_TYPO_FIX` in `scripts/build_reconciliation_data.py`.
4. **Adding Future New Fleet Machines**:
   - If additional New Fleet workbooks (e.g., new Graders, Wheel Dozers, or Water Sprinklers) become available, place them in `data/raw/`, register their machine serial numbers & slab steps in `scripts/build_reconciliation_data.py`, and re-run `python scripts/build_reconciliation_data.py`.
