# ABP & Next-Slab Forecast Engine + 3-Pillar BOM Procurement Formulas (v2.0)

> **Source Modules:** `assets/js/ai/abp_forecast_engine.js` (Unified **ABP & Forecast** tab, `#view-forecast`) & `assets/js/ai/ai_trend_planner.js` (**AI Trend Planner** tab, `#view-planner`)  
> **Companion Module:** `assets/js/core/app.js` (`runPredictionCalculator`)

---

## 1. Overview of the 3-Pillar Bottom-Up ABP Pipeline

The **ABP (Annual Business Plan) & Next-Slab Forecast Engine (v2.0)** fuses **Exact HMR Material Life (`99.85%` exact HMR coverage, `448` Exact-HMR materials)**, **Historical Slab Trends**, and **Trailing Yearly Consumption Trends** into a unified bottom-up Bill of Materials (BOM) that reconciles **1-to-1** between the **Predicted CAP Spend** and the **Actionable Materials Procurement List (Part No. + Tata Steel SAP `UMC NO.` + VMI Status)**.

> **Retired Machine Guardrail:** Machine `60243` (`WA900-3E0`, Old Fleet Wheel Loader, retired Jul 2017) is **explicitly excluded** from all forward run-hour, budget, and procurement projections (`0 Hrs`, `₹0`) and badged `Retired (Jul 2017)`.

---

## 2. Step-by-Step Prediction Formulas

### Step 1 — Machine Run-Hour Pace & Exact Slab-Boundary Splitting
1. **Baseline Annual Operating Pace (`baseAnnual`):**
   - Each active machine's **actual trailing 12-month SMR run hours** (annualized if `< 12` months logged; fallback to `avg_daily_hrs × 365` if `< 300` trailing hrs).
2. **Projected Hours by Planning Horizon:**
   - **Next Year ABP (12 Months):** $\text{ProjHrs} = \text{round}\!\left(\text{baseAnnual} \times \frac{\text{RunHrsPace\%}}{100}\right)$
   - **6-Month H1 Plan:** $\text{ProjHrs} = \text{round}\!\left(0.5 \times \text{baseAnnual} \times \frac{\text{RunHrsPace\%}}{100}\right)$
   - **Full Next Upcoming Slab:** $\text{ProjHrs} = \text{round}\!\left(\text{SlabStep} \times \frac{\text{RunHrsPace\%}}{100}\right)$ (allocated strictly to `SLAB (current + 1)`)
3. **Slab-Boundary Splitting** (for `12M ABP` and `6M H1` horizons):
   - Starting from each machine's current `Max SMR`, hours fill remaining room in the current slab before spilling over into the next slab(s):
     $$\text{Room in } \text{SLAB}_k = (k \times \text{SlabStep}) - \text{CurrentSMR}, \qquad \text{Take}_k = \min(\text{RemainingHrs},\; \text{Room in SLAB}_k)$$
   - *Example:* An Old Fleet `HD785-7` Dumper at `38,500 SMR` (`SLAB 8`: `35k–40k`) running `3,500 hrs` splits into **`1,500 hrs` in `SLAB 8`** + **`2,000 hrs` in `SLAB 9`**.
4. **Next-Slab Entry Countdown:**
   $$\text{Hrs to Next Slab} = \max(0,\; k \times \text{SlabStep} - \text{MaxSMR}), \qquad \text{Est. Days} = \text{round}\!\left(\frac{\text{Hrs to Next Slab}}{\text{AvgDailyHrs}}\right)$$

---

### Step 2 — Predicted Contractual CAP Fund (Allocated Budget)
For every slab segment `(SLAB_k, segHrs)` of machine $u$:

$$\text{Segment CAP Fund} = \text{segHrs} \times \text{ContractualRate}_{(\text{Cohort, Model, SLAB}_k)} \times \text{EffectiveParity}$$

Where:
- **$\text{ContractualRate}$**: Run-hour-weighted contractual `Cost/Hr` from `yearwiseCapValue` for `(Cohort, Model, SLAB_k)` (fallback to nearest observed slab for `(Cohort, Model)`, then `(Model)` across cohorts).
- **$\text{EffectiveParity}$**:
  $$\text{EffectiveParity} = \text{LatestCohortParity} \times \frac{\text{FXMultiplier\%}}{100}$$
  - Default `LatestCohortParity`: **`2.09×`** (Old Fleet) and **`1.16×`** (New Fleet).

---

### Step 3 — 3-Pillar Bottom-Up Material Demand & CAP Spend Engine

For every active machine $u$, the engine builds bottom-up material demand across three non-overlapping pillars (with **Pillar 1 taking priority** so recurring life-tracked parts are never double-counted in Pillar 2 or Pillar 3):

#### Pillar 1 — `HMR Life Cycle` (Exact HMR Replacement Scheduling)
- **Eligibility:** Verified recurring Exact-HMR materials (`life_basis === 'Exact HMR'`, `median_life_hmr || avg_life_hmr >= 100`, `intervals_count >= 3`, machine status `!== 'dormant'`, `elapsed_pct <= 180%`, and `events_count >= 2 || intervals_count >= 6`).
- **Due Cycles in Forecast Window `[CurrentSMR, CurrentSMR + ProjHrs]`:**
  $$\text{NextDueSMR}_0 = \text{LastReplacedSMR} + \text{LifeHMR}$$
  Count every replacement milestone $\text{NextDueSMR}_j = \text{NextDueSMR}_0 + j \times \text{LifeHMR}$ that falls within the machine's projected operating window (if already overdue within `elapsed_pct <= 180%`, schedules the overdue replacement immediately at the start of the window):
  $$\text{Qty}^{(1)}_{u,m} = \text{DueCycles}_{u,m} \times \text{AvgQtyPerEvent}_{u,m}$$

#### Pillar 2 — `Peer Slab Trend` (Mature Target Slabs: $\text{FullSlabs} \ge 1.2$)
- **Slab Maturity Metric:**
  $$\text{FullSlabs}_{(\text{Equip, Cohort, SLAB}_k)} = \frac{\sum \text{Logged Run Hrs in bucket}}{\text{SlabStep}}$$
- When a target slab segment `(SLAB_k, segHrs)` is **mature** ($\text{FullSlabs} \ge 1.2$), non-Pillar-1 parts consumed by peer machines of the same `(Equipment, Cohort, SLAB_k)` (fallback `(Equipment, SLAB_k)`) contribute exact fractional demand:
  $$\text{Qty}^{(2)}_{u,m} = \frac{\sum \text{Peer Qty}_{m,\text{SLAB}_k}}{\text{Peer Units in SLAB}_k} \times \frac{\text{segHrs}}{\text{SlabStep}}$$

#### Pillar 3 — `Yearly Trend` (Immature / Brand-New High Slabs: $\text{FullSlabs} < 1.2$)
- When machines enter an **immature or newly entered slab** (e.g., Old Fleet Dumper `SLAB 9` where only 2 units have crossed `40,000 SMR`, giving $\text{FullSlabs} = 0.90$), raw slab totals under-count annual spend.
- For all non-Pillar-1 parts in that segment, the engine projects from the fleet/machine **trailing 24-month annual consumption pace**:
  $$\text{Qty}^{(3)}_{u,m} = \text{AnnualQtyRate}_{u,m} \times \frac{\text{segHrs}}{\text{baseAnnual}}$$

---

### Step 4 — Fleet-Aggregated Fractional Rounding & 1-to-1 BOM Reconciliation

To prevent rare, high-value assemblies (e.g., engines or transmissions with fractional demand `0.08` per unit) from falsely rounding up to `1` per machine:

1. **Accumulate Exact Fractional Demand Across Active Fleet:**
   $$\text{RawFleetQty}_m = \sum_{u \in \text{active units}} \text{Qty}_{u,m}$$
2. **Fleet-Level Rounding Gate:**
   $$\text{ABP Planned Qty}_m = \begin{cases} \text{round}(\text{RawFleetQty}_m) & \text{if } \text{RawFleetQty}_m \ge 0.50 \\ 0 & \text{if } \text{RawFleetQty}_m < 0.50 \end{cases}$$
3. **1-to-1 BOM Spend Calculation:**
   $$\text{ABP Spend}_m = \text{ABP Planned Qty}_m \times \text{Historical Unit Rate}_m$$
   Summing $\text{ABP Spend}_m$ by Spare Category (`CAP/FMC`, `Non-Cap`, `GET`) directly produces the **1-to-1 BOM-Driven Forecast** (`bom_hybrid` default model):

| Forecast Model (`#abpBurnMode`) | Predicted FMC CAP Spend Formula | Use Case |
|---|---|---|
| **`Life + Slab + Yearly BOM` (`bom_hybrid`, Default)** | $\sum_{m \in \text{FMC BOM}} \text{ABP Planned Qty}_m \times \text{UnitRate}_m$ (1-to-1 reconciled to Procurement List) | Primary operational ABP grounded in Exact HMR life, mature slabs & yearly pace |
| **`Maturity Slab Trend` (`slab_calibrated`)** | $\text{Segment CAP Fund} \times \text{BlendedBurnRatio}$ (blends slab burn with cohort average when $\text{FullSlabs} < 1.2$) | Top-down rate-based slab trend comparison |
| **`100% CAP Budget Ceiling` (`contractual`)** | $\text{Segment CAP Fund}$ | Contractual CAP ceiling target |
| **`Conservative BOM (+10%)` (`conservative`)** | $\text{BOM FMC Spend} \times 1.10$ | Risk-buffered financial budget with +10% contingency |

**Verified Full-Fleet 12-Month ABP Benchmark (20 Active Units, `56,803` Projected Run Hrs, `v11.2`):**
- **Trailing 12M Actuals (Nov 2025 – Oct 2026):** `₹177.03M` CAP Fund | `₹162.18M` FMC (`91.6%`) | `₹6.20M` Non-Cap | `₹10.46M` GET | `₹178.84M` Total
- **Next-Year 12M ABP (`bom_hybrid`):** **`₹188.11M`** Predicted CAP Fund | **`₹181.21M`** Predicted BOM FMC (`96.3%` utilization; `Maturity Slab Trend` agrees at `₹180.63M` / `96.0%`) | **`₹10.93M`** Non-Cap | **`₹16.51M`** GET | **`+₹6.90M`** Projected Net CAP Surplus | **`509`** Planned Parts (`117` driven by Exact HMR Life, `304/509` SAP `UMC NO.`, Total BOM `₹208.65M`, Net Order `₹195.02M`, `67` `ORDER NOW`).

---

## 3. Historical Engine Backtest Validation (Previous Years & Slabs)

To verify that the engine accurately reproduces historical years (`YEAR 1–YEAR 12`) and slabs (`SLAB 1–SLAB 9`), the `Engine Validation & What-If` sub-tab evaluates Step 2 & historical burn formulas across every logged month in `yearwiseCapValue`:

$$\text{Fund Match \%} = \max\!\left(0,\; 100 - \frac{|\text{Actual Fund} - \text{Engine Formula Fund}|}{\text{Actual Fund}} \times 100\right)$$

$$\text{FMC Spend Match \%} = \max\!\left(0,\; 100 - \frac{|\text{Actual FMC} - \text{Engine Predicted FMC}|}{\text{Actual FMC}} \times 100\right)$$

**Verified Full-Fleet Backtest Results (21 Units, 2015–2026):**
- **CAP Fund Formula Match:** **`99.50%`** (`₹699.75M` Actual vs. `₹703.23M` Formula)
- **FMC Spend Backtest Match:** **`99.19%`** across all 12 Operating Years & 9 Slabs

---

## 4. Procurement List, SAP `UMC NO.` & VMI Stock Action Rules

Each planned part row carries its OEM **Part No. (`material`)**, **Tata Steel SAP `UMC NO.` (`umc_no`)**, **Forecast Driver badge** (`HMR Life Cycle`, `Peer Slab Trend`, `Yearly Trend`, or `Life + Slab Hybrid`), **Exact HMR Life**, **ABP Qty**, **ABP Spend**, **Live VMI Availability**, **Net Order Qty**, and **Net Order Cost**:

| VMI Stock Condition | Net Order Qty | Est. Order Cost | VMI Action Badge |
|---|---:|---:|---|
| `VMI Avail === null` *(unmapped / New Fleet SKU)* | `ABP Planned Qty` | `Net Order × Unit Rate` | **`VERIFY STOCK`** |
| `VMI Avail < ABP Planned Qty` | $\lceil \text{ABP Planned Qty} - \text{VMI Avail} \rceil$ | `Net Order × Unit Rate` | **`ORDER NOW`** |
| `ABP Planned Qty ≤ VMI Avail < 1.25 × ABP Planned Qty` | `0` | `₹0` | **`PLAN REORDER`** |
| `VMI Avail ≥ 1.25 × ABP Planned Qty` | `0` | `₹0` | **`IN STOCK`** |
