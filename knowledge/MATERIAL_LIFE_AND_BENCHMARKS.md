# Material Life Tracking, HMR Derivation & Fleet Benchmarking Formulas

> **Source Modules:** `scripts/build_reconciliation_data.py`, `assets/js/ai/part_life_explorer.js`, `assets/js/ai/material_life_tracker.js`, `assets/js/ai/fleet_material_consumption.js`, `assets/js/core/app.js`

---

## 1. Effective HMR Resolution (Exact HMR vs. SMR-Derived HMR)

To calculate component service life consistently across both **Old Fleet** (`99.83%` exact recorded HMR) and **New Fleet** (`99.90%` exact recorded HMR), the ETL pipeline resolves an **`Effective HMR`** for every invoice line (`8,400 / 8,409` lines resolved) and tags its provenance (`hmr_source`):

1. **`Exact HMR`** (`8,396` lines total = **`99.85%`**: `6,309 / 6,320` Old Fleet + `2,087 / 2,089` New Fleet):
   - Uses the exact machine HMR recorded directly on the invoice row in Excel (`recorded_hmr`).
2. **`SMR-Derived`** (`4` fallback lines where raw HMR was `0`/blank on active machines):
   - Interpolates the machine's SMR on the exact invoice date from that machine's monthly `START SMR → END SMR` log in `yearwiseCapValue`:
     $$\text{Effective HMR} = \text{StartSMR}_{\text{month}} + (\text{EndSMR}_{\text{month}} - \text{StartSMR}_{\text{month}}) \times \frac{\text{DayOfMonth}}{\text{DaysInMonth}}$$
3. **`None`** (`9` lines total):
   - Non-machine / `Improvement` lines without a machine serial number (`mc = "-"`).

**Material Life Master Breakdown (`1,497` tracked materials):**
- **`448`** materials backed by **`Exact HMR`** multi-replacement intervals (`0` remaining on `SMR-Derived`!)
- **`1,049`** single-replacement materials tracked via **`First-Replace Est.`**
- **`6,206 / 8,409`** PO rows carry official Tata Steel SAP **`UMC NO.`** (`2,089` direct from New Fleet + `4,117` cross-matched onto Old Fleet via shared Komatsu Part Numbers).

---

## 2. Replacement Event Clustering & Interval Life Calculation

Because a single maintenance event often generates multiple PO invoice lines on the same day (or within a few run hours), raw PO lines for a `(Material, Machine)` pair are first sorted chronologically by `(effective_hmr, inv_date)` and clustered into **unique replacement events**:

- **Clustering Rule:** Two consecutive PO lines on the same machine for the same UMC are merged into a single replacement event if:
  $$|\text{HMR}_j - \text{HMR}_{j-1}| \le 35 \text{ HMR} \quad \text{OR} \quad \text{InvoiceDate}_j = \text{InvoiceDate}_{j-1}$$
- **Realized Replacement Interval (`ΔHMR` & `ΔDays`)**:
  For each consecutive pair of clustered events $(e_{i-1}, e_i)$ on machine $m$:
  $$\Delta\text{HMR}_i = e_i.\text{hmr} - e_{i-1}.\text{hmr} \qquad (\text{counted when } \Delta\text{HMR}_i \ge 50 \text{ HMR})$$
  $$\Delta\text{Days}_i = \begin{cases} \dfrac{\text{Date}(e_i) - \text{Date}(e_{i-1})}{86{,}400{,}000\text{ ms}} & \text{if both invoice dates exist and } > 0 \\ \dfrac{\Delta\text{HMR}_i}{\text{Machine Avg Daily Hrs}} & \text{otherwise} \end{cases}$$
- **Slab Attribution:** Each realized life interval $\Delta\text{HMR}_i$ is attributed to the slab `e_i.slab` in which the component completed its life and was replaced.

---

## 3. Machine-to-Machine Fleet Benchmarking (`Part Life` Tab)

In the dedicated **Part Life** tab (`assets/js/ai/part_life_explorer.js`), component benchmarks are computed by **comparing achieved life across all machines inside the selected fleet**:

### A. Achieved Life per Machine $m$
- **Multi-Replacement Components** (filters, cartridges, O-rings, hoses, GET kits with `≥ 1` repeat interval on machine $m$):
  $$\text{Machine Life (HMR)}_m = \frac{1}{n_m}\sum_{i=1}^{n_m} \Delta\text{HMR}_{m,i}, \qquad \text{Machine Life (Days)}_m = \frac{1}{n_m}\sum_{i=1}^{n_m} \Delta\text{Days}_{m,i}$$
- **Single-Replacement Major Assemblies** (e.g., Engine `HD785-7/ENG`, Transmission, Final Drive replaced once on machine $m$):
  $$\text{Machine Life (HMR)}_m = e_0.\text{hmr} \quad (\text{actual HMR achieved prior to first replacement}), \qquad \text{Machine Life (Days)}_m = \frac{e_0.\text{hmr}}{\text{AvgDailyHrs}_m}$$

### B. Fleet-Wide Benchmark KPIs (Across All Machines $M$ in Selected Fleet)

$$\textbf{Highest Life (Fleet Benchmark)} = \max_{m \in M}\bigl(\text{Machine Life}_m\bigr) \quad \text{(identifies the Top-Performing Machine)}$$

$$\textbf{Fleet Average Life} = \frac{1}{|M|}\sum_{m \in M}\text{Machine Life}_m$$

$$\textbf{Lowest Observed Life} = \min_{m \in M}\bigl(\text{Machine Life}_m\bigr) \quad \text{(identifies the Underperforming Machine)}$$

$$\textbf{\% of Fleet Benchmark}_m = \frac{\text{Machine Life}_m}{\text{Highest Life (Fleet Benchmark)}} \times 100$$

**Verified Real Examples:**
- **`HD785-7/ENG` (Engine Assy Recon across 10 Dumpers):** Highest **`21,336 HMR` (`N11271`)**, Fleet Avg **`18,590 HMR`**, Lowest **`15,327 HMR` (`N10712`)**.
- **`600-319-4540I.` (Cartridge across 10 Dumpers):** Highest **`1,258 HMR` (`N10711`)**, Fleet Avg **`1,045 HMR`**, Lowest **`718 HMR` (`N11266`)**.

---

## 4. Remaining Life & VMI Reorder Status (`Material Life` Tab)

For every active machine $m$ that has installed material $p$:

$$\text{Elapsed HMR}_{m,p} = \max(0,\; \text{CurrentMaxSMR}_m - \text{LastReplacedHMR}_{m,p})$$

$$\text{Remaining HMR}_{m,p} = \text{AvgLifeHMR}_p - \text{Elapsed HMR}_{m,p}$$

$$\text{Estimated Days Left}_{m,p} = \frac{\text{Remaining HMR}_{m,p}}{\text{AvgDailyHrs}_m}$$

| Remaining Days Left | Life Watchlist Status |
|---|---|
| `≤ 0 Days` | **`OVERDUE / REPLACE NOW`** |
| `1 – 30 Days` | **`ORDER SOON (≤30d)`** |
| `31 – 90 Days` | **`PLAN NEXT SLAB`** |
| `> 90 Days` | **`HEALTHY`** |

---

## 5. Spare Sub-Category Taxonomy (Exact Excel Values)

All Slab Breakdown graphs (`Slab & Year` Section 2, `Fleet Consumption` Slide-Over Side Panel, `ABP Procurement`) use the **exact 4 Excel `Sub-Category` classes** from the New Fleet workbook:

| Spare Sub-Category | Color Token | Provenance Across Combined 8,409 PO Lines |
|---|---|---|
| **`Maintenance Consumable`** | Blue (`#1d6ff2`) | Primary preventive & scheduled service spares |
| **`Non OEM Spare`** | Purple (`#8b5cf6`) | Non-OEM / indigenous alternatives |
| **`Operational Impact`** | Amber (`#f59e0b`) | Operational / incidental damage replacements |
| **`GET / Wear Part`** | Coral (`#ef4444`) | Ground Engaging Tools (teeth, cutting edges, blades) |

In addition, `material_category` classifies all `1,497` UMCs into **12 mechanical component families** (e.g., *Tyres, Rims & Wheels*, *Filters & Service Kits*, *Engine & Cooling*, *Hydraulics & Steering*, *Powertrain, Brakes & Suspension*, *GET, Undercarriage & Wear*, etc.) via deterministic keyword rules in `classify_material_category()` (`scripts/build_reconciliation_data.py`).
