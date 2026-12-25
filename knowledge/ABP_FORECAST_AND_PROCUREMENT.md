# ABP & Next-Slab Forecast Engine + Procurement & VMI Formulas

> **Source Module:** `assets/js/ai/abp_forecast_engine.js` (Unified **ABP & Forecast** tab, `#view-forecast`)  
> **Companion Modules:** `assets/js/ai/ai_trend_planner.js`, `assets/js/core/app.js` (`runPredictionCalculator`)

---

## 1. Overview of the 4-Step ABP Forecasting Pipeline

The **ABP (Annual Business Plan) & Next-Slab Forecast Engine** predicts upcoming-year and upcoming-slab **CAP Fund**, **FMC CAP Consumption**, **Non-Cap Spend**, **GET Spend**, **Net Balance**, and **Spare Procurement Quantities** using a strictly deterministic, historically backtested pipeline.

> **Retired Machine Guardrail:** Machine `60243` (`WA900-3E0`, Old Fleet Wheel Loader, retired Jul 2017) is **explicitly excluded** from all forward run-hour, budget, and procurement projections (`0 Hrs`, `₹0`) and badged `Retired (Jul 2017)`.

---

## 2. Step-by-Step Prediction Formulas

### Step 1 — Machine Run-Hour Pace & Exact Slab-Boundary Splitting
1. **Baseline Annual Operating Pace** (`baseAnnual`):
   - Taken from each active machine's **actual trailing 12-month SMR run hours** (annualized if `< 12` months logged; fallback to `avg_daily_hrs × 365` if `< 300` trailing hrs).
2. **Projected Hours by Planning Horizon**:
   - **Next Year ABP (12 Months)**: $\text{ProjHrs} = \text{round}\!\left(\text{baseAnnual} \times \frac{\text{RunHrsPace\%}}{100}\right)$
   - **6-Month H1 Plan**: $\text{ProjHrs} = \text{round}\!\left(0.5 \times \text{baseAnnual} \times \frac{\text{RunHrsPace\%}}{100}\right)$
   - **Full Next Upcoming Slab**: $\text{ProjHrs} = \text{round}\!\left(\text{SlabStep} \times \frac{\text{RunHrsPace\%}}{100}\right)$ (allocated strictly to `SLAB (current + 1)`)
3. **Slab-Boundary Splitting** (for `12M ABP` and `6M H1` horizons):
   - Starting at the machine's current `Max SMR`, hours are sequentially allocated to the remaining room in the current slab before spilling over into the next slab(s):
     $$\text{Room in } \text{SLAB}_k = (k \times \text{SlabStep}) - \text{CurrentSMR}$$
     $$\text{Take}_k = \min(\text{RemainingHrs},\; \text{Room in SLAB}_k)$$
   - *Example:* An Old Fleet `HD785-7` Dumper at `38,500 SMR` (`SLAB 8`: `35k–40k`) running `3,500 hrs` in Next Year ABP splits into **`1,500 hrs` in `SLAB 8`** + **`2,000 hrs` in `SLAB 9`**.
4. **Next-Slab Entry Countdown**:
   $$\text{Hrs to Next Slab} = \max(0,\; k \times \text{SlabStep} - \text{MaxSMR}), \qquad \text{Est. Days} = \text{round}\!\left(\frac{\text{Hrs to Next Slab}}{\text{AvgDailyHrs}}\right)$$

---

### Step 2 — Predicted Contractual CAP Fund (Allocated Budget)
For every slab segment `(SLAB_k, segHrs)` of machine $u$:

$$\text{Segment CAP Fund} = \text{segHrs} \times \text{ContractualRate}_{(\text{Cohort, Model, SLAB}_k)} \times \text{EffectiveParity}$$

Where:
- **$\text{ContractualRate}$**: Run-hour-weighted contractual `Cost/Hr` from `yearwiseCapValue` for `(Cohort, Model, SLAB_k)`. If no machine has reached `SLAB_k` yet, the engine falls back to the nearest observed slab rate for `(Cohort, Model)`, then `(Model)` across cohorts.
- **$\text{EffectiveParity}$**:
  $$\text{EffectiveParity} = \text{LatestCohortParity} \times \frac{\text{FXMultiplier\%}}{100}$$
  - Default `LatestCohortParity`: **`2.09×`** (Old Fleet) and **`1.16×`** (New Fleet).

---

### Step 3 — Predicted CAP Consumption (FMC), Non-Cap & GET
From all historical SMR logs and PO lines, the engine precomputes a **Calibrated Slab Consumption Profile** using a 4-tier specificity fallback (requiring at least `250` logged run hours to prevent tiny-sample distortion):

1. `(Equipment, Cohort, Slab)` *(most specific)*
2. `(Equipment, Slab)`
3. `(Equipment, Cohort)`
4. `(Equipment)` *(fleet-wide fallback)*

Within the matched profile bucket:

$$\text{Historical Slab Burn Ratio} = \frac{\sum \text{Actual FMC Spend}}{\sum \text{Actual CAP Fund}}$$

$$\text{FMC Rate/Hr} = \frac{\sum \text{Actual FMC Spend}}{\sum \text{Run Hrs}}, \quad \text{Non-Cap Rate/Hr} = \frac{\sum \text{Actual Non-Cap}}{\sum \text{Run Hrs}}, \quad \text{GET Rate/Hr} = \frac{\sum \text{Actual GET}}{\sum \text{Run Hrs}}$$

Then, based on the selected **Burn Calibration Mode**:

| Mode | Predicted FMC CAP Consumption Formula | Use Case |
|---|---|---|
| **`Auto-Calibrated` (Default)** | $\text{Segment CAP Fund} \times \text{Historical Slab Burn Ratio}$ *(falls back to $\text{segHrs} \times \text{FMC Rate/Hr}$ if Fund = 0)* | Matches historical slab & yearly actuals (`99.19%` backtest match) |
| **`100% CAP Budget`** | $\text{Segment CAP Fund}$ *(contractual ceiling)* | Target-budget ABP assuming 100% CAP adherence |
| **`Conservative (+10%)`** | $\text{Auto-Calibrated FMC} \times 1.10$ | Risk-buffered ABP planning with 10% contingency |

And for **Non-Cap** and **GET** (with $\text{burnMult} = 1.10$ in Conservative mode, else $1.00$):

$$\text{Predicted Non-Cap} = \text{segHrs} \times \text{Non-Cap Rate/Hr} \times \text{burnMult}$$

$$\text{Predicted GET} = \text{segHrs} \times \text{GET Rate/Hr} \times \text{burnMult}$$

$$\text{Predicted Total Spend} = \text{Predicted FMC} + \text{Predicted Non-Cap} + \text{Predicted GET}$$

$$\text{Projected Net CAP Balance} = \text{Predicted CAP Fund} - \text{Predicted FMC}$$

---

### Step 4 — Historical Engine Backtest Validation (Previous Years & Slabs)
To verify that the engine matches previous years (`YEAR 1–YEAR 12`) and previous slabs (`SLAB 1–SLAB 9`), the engine runs the exact Step 2 & Step 3 formulas across every historical month in `yearwiseCapValue` and compares against actual `CAP Value` and `FMC Spend`:

$$\text{Fund Match \%} = \max\!\left(0,\; 100 - \frac{|\text{Actual Fund} - \text{Engine Formula Fund}|}{\text{Actual Fund}} \times 100\right)$$

$$\text{FMC Spend Match \%} = \max\!\left(0,\; 100 - \frac{|\text{Actual FMC} - \text{Engine Predicted FMC}|}{\text{Actual FMC}} \times 100\right)$$

**Verified Full-Fleet Backtest Results (21 Units, 2015–2026):**
- **CAP Fund Formula Match:** **`99.50%`** (`₹699.75M` Actual vs. `₹703.23M` Formula)
- **FMC Spend Backtest Match:** **`99.19%`** across all 12 Operating Years & 9 Slabs

---

## 3. ABP Procurement List & VMI Availability Formulas

For each active machine's projected slab segment `(SLAB_k, segHrs)`:

1. **Slab Fraction Scaling:**
   $$\text{SlabFrac} = \max\!\left(0.15,\; \frac{\text{segHrs}}{\text{SlabStep}}\right)$$
2. **Peer-Slab Quantity Demand (Primary Basis):**
   - When peer machines of the same `Equipment` have already consumed spares in `SLAB_k`:
     $$\text{Qty}_{u,m} = \text{round}\!\left(\frac{\sum \text{Peer Qty}_{m,\text{SLAB}_k}}{\text{Peer Units in SLAB}_k} \times \text{SlabFrac}\right)$$
     *(Items with raw scaled quantity `< 0.35` are filtered out to avoid low-probability noise.)*
3. **Recurring-Slab Fallback (New Unseen High Slabs):**
   - If no peer has reached `SLAB_k`, the engine selects recurring materials consumed across `≥ 2` prior slabs of machine $u$:
     $$\text{Qty}_{u,m} = \text{round}\!\left(\frac{\sum \text{Machine Prior Qty}_m}{\text{Prior Slabs Count}} \times \text{SlabFrac}\right)$$
4. **Total ABP Planned Quantity & Historical Unit Rate:**
   $$\text{ABP Planned Qty}_m = \sum_{u \in \text{active units}} \text{Qty}_{u,m}, \qquad \text{Unit Rate}_m = \frac{\sum \text{Peer Spend}_m}{\sum \text{Peer Qty}_m}$$
5. **VMI Stock Cross-Check & Action Classification:**

| Condition | Net Order Qty | Est. Order Cost | VMI Action Badge |
|---|---:|---:|---|
| `VMI Avail === null` *(unmapped / New Fleet UMC)* | `ABP Planned Qty` | `Net Order × Unit Rate` | **`VERIFY STOCK`** |
| `VMI Avail < ABP Planned Qty` | $\lceil \text{ABP Planned Qty} - \text{VMI Avail} \rceil$ | `Net Order × Unit Rate` | **`ORDER NOW`** |
| `ABP Planned Qty ≤ VMI Avail < 1.25 × ABP Planned Qty` | `0` | `₹0` | **`PLAN REORDER`** |
| `VMI Avail ≥ 1.25 × ABP Planned Qty` | `0` | `₹0` | **`IN STOCK`** |

---

## 4. Practical Planning Caveat (Partially Completed Slabs)

> [!NOTE]
> **Early-Stage Slab Effect:** Because **New Fleet Dumpers (`SLAB 5`)** and **Old Fleet Dumpers (`SLAB 9`)** have only *partially* entered those slabs as of Oct 2026, their currently booked FMC invoices in `SLAB 5` / `SLAB 9` are still early-stage, making their raw `Historical Slab Burn Ratio` lower than mature full slabs (yielding `~71.7%` default utilization / `+₹53.33M` surplus on the 12M ABP).  
> For conservative financial budgeting when units cross into partially completed slabs, switch the **Burn** mode to **`100% CAP Budget`** or **`Conservative (+10%)`** and test FX sensitivity using the **USD Parity / FX Multiplier** slider.
