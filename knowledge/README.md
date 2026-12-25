# Knowledge Base — Formulas, Business Logic & Domain Rules

> **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)**  
> **Komatsu Full-Fleet CAP Reconciliation, Material Life & ABP Forecast Dashboard**

This `knowledge/` folder is the single source of truth for **every mathematical formula, forecasting algorithm, life-benchmarking rule, VMI procurement calculation, and dataset provenance invariant** used across the dashboard.

---

## Knowledge Index

| File | What It Documents | Primary Code Modules |
|---|---|---|
| **[CAP_RECONCILIATION_FORMULAS.md](CAP_RECONCILIATION_FORMULAS.md)** | Contractual HMR slab steps, CAP Fund formula (`Run Hrs × Cost/Hr × Parity`), FMC / Non-Cap / GET categorization, Net CAP Variance, Utilization %, and Old vs. New Fleet parity bases | `assets/js/core/app.js`, `scripts/build_reconciliation_data.py` |
| **[ABP_FORECAST_AND_PROCUREMENT.md](ABP_FORECAST_AND_PROCUREMENT.md)** | Full 4-step ABP & Next-Slab Prediction Engine, slab-boundary hour splitting, Peer-Slab Burn Calibration (`Auto-Calibrated` / `100% CAP` / `Conservative +10%`), Historical Backtest Validation (`99.50%` Fund / `99.19%` FMC match), Procurement Qty scaling & VMI Action thresholds, plus partial-slab caveats | `assets/js/ai/abp_forecast_engine.js`, `assets/js/ai/ai_trend_planner.js` |
| **[MATERIAL_LIFE_AND_BENCHMARKS.md](MATERIAL_LIFE_AND_BENCHMARKS.md)** | Exact HMR vs. SMR-Derived HMR interpolation, event clustering (`≤ 35 HMR` / same date), realized life in HMR & Days, Machine-to-Machine Fleet Benchmarking (`Highest`, `Average`, `Lowest`), Slab-by-Slab Life Attribution, and Excel Spare Sub-Category taxonomy | `assets/js/ai/part_life_explorer.js`, `assets/js/ai/fleet_material_consumption.js`, `assets/js/ai/material_life_tracker.js` |
| **[FLEET_COVERAGE_AND_DATA_RULES.md](FLEET_COVERAGE_AND_DATA_RULES.md)** | Complete 21-unit machine register (`13 Old Fleet` + `8 New Fleet`), exact date spans, why only 3 equipment types exist in the New Fleet workbook, missing-column enrichment provenance, retired machine `60243` rule, and non-fleet (`OTHER`) handling | `scripts/build_reconciliation_data.py`, `data/raw/*.xlsx` |

---

## Verified Dataset Baseline (Oct 2015 – Oct 2026)

| Metric | Old Fleet (13 Units) | New Fleet (8 Units) | Combined (21 Units) |
|---|---:|---:|---:|
| **Monthly SMR Logs (`yearwiseCapValue`)** | `1,579` | `574` | `2,153` |
| **Spares Invoice Lines (`capConsumption`)** | `6,320` | `2,089` | `8,409` |
| **Allocated CAP Value (Fund)** | `₹514.97M` | `₹184.79M` | `₹699.75M` |
| **FMC CAP Consumption** | `₹555.49M` | `₹288.52M` | `₹844.00M` |
| **NON-Cap (NON-FMC) Spend** | `₹72.70M` | `₹18.03M` | `₹90.73M` |
| **GET (Ground Engaging Tools) Spend** | `₹99.43M` | `₹24.28M` | `₹123.72M` |
| **Total All-Category Spend** | `₹727.62M` | `₹330.83M` | `₹1,058.45M` |
| **Net CAP Balance (Fund − FMC)** | **`-₹40.52M`** | **`-₹103.73M`** | **`-₹144.25M`** |
| **Tracked UMCs (`materialLife`)** | `448` Exact HMR basis (`0` SMR-Derived), `1,049` First-Replace Est. | `99.9%` Exact HMR (`2,087/2,089`), `100%` SAP `UMC NO.` (`2,089/2,089`) | **`8,396/8,409` Exact HMR (`99.85%`) • `6,206/8,409` SAP `UMC NO.`** |
