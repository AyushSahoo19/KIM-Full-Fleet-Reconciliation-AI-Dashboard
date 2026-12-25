# CAP Reconciliation Formulas & Contractual Rules

> **Source Modules:** `scripts/build_reconciliation_data.py`, `assets/js/core/app.js`, `assets/js/enterprise/phase1_sla_audit.js`

---

## 1. Contractual HMR Slab Mapping

Every Komatsu HEMM unit progresses through discrete contractual **HMR (Hour Meter Reading) Slabs** based on its cumulative **SMR (Service Meter Reading)** and fleet cohort:

$$\text{Slab Index} = \left\lfloor \frac{\max(0, \text{SMR} - 1)}{\text{Slab Step}} \right\rfloor + 1$$

$$\text{Slab Interval} = \begin{cases} [0,\; \text{Slab Step}] & \text{if Slab Index} = 1 \\ [(\text{Slab Index}-1)\times\text{Slab Step} + 1,\; \text{Slab Index}\times\text{Slab Step}] & \text{if Slab Index} \ge 2 \end{cases}$$

### Contractual Slab Step Table

| Equipment Type | Model | Old Fleet Step (Base ₹42/USD) | New Fleet Step (Jul 2020 Contract) |
|---|---|---:|---:|
| **DUMPER** | `HD785-7` | `5,000 HMR` | `6,000 HMR` *(SLAB 1 warranty `₹0/hr`)* |
| **WHEEL LOADER** | `WA900-3E0` | `5,000 HMR` | `6,000 HMR` *(SLAB 1 warranty `₹0/hr`)* |
| **WHEEL DOZER** | `WD600-3` | `3,500 HMR` | *(Old Fleet only)* |
| **TRACK DOZER** | `D275A-5R` | `3,000 HMR` | `3,000 HMR` *(SLAB 1 warranty `₹0/hr`)* |
| **GRADER** | `GD825A-2` | `3,000 HMR` | *(Old Fleet only)* |
| **WATER SPRINKLER** | `HD465-7E0` | `3,000 HMR` | *(Old Fleet only)* |

---

## 2. Core Financial Reconciliation Formulas

### A. Allocated CAP Value (CAP Fund / Budget)
Computed monthly per machine from logged operating hours, the contractual hourly CAP rate for that machine's `(Cohort, Model, Slab)`, and the applicable USD Exchange Parity Factor:

$$\text{CAP Value (Month)} = \text{Run Hrs} \times \text{Contractual Cost/Hr}_{(\text{Cohort, Model, Slab})} \times \text{USD Parity Factor}$$

- **Old Fleet Parity:** Base rate `₹42/USD`; observed progression `1.00× → 2.09×` (reflecting INR depreciation over Oct 2015 – Oct 2026).
- **New Fleet Parity:** Base rate indexed to 2020 contract baseline; observed progression `1.00× → 1.16×` (Jul 2020 – Oct 2026).
- **Contractual Verification:** Across all `2,153` monthly SMR logs (`yearwiseCapValue`), summing `Run Hrs × Cost/Hr × Parity` matches the recorded Excel `CAP Value` (`₹699.75M`) at **99.50%** accuracy (the tiny 0.50% difference comes only from boundary months where one calendar month straddles two slab rate tiers).

### B. 3-Category Spend Classification
Every invoice line in `capConsumption` maps from the raw Excel `Remarks` / `Spare Category` column into one of three financial categories:

| Raw Remark | Dashboard Spend Category | Included in CAP Variance? |
|---|---|---|
| `FMC` | **Cap Consumption (FMC)** | **Yes** (compared directly against Allocated CAP Value) |
| `NON-FMC` | **NON-Cap Consumption** | No (tracked separately as outside-CAP spend) |
| `GET` | **GET (Ground Engaging Tools)** | No (wear parts tracked separately) |

$$\text{Total All-Category Spend} = \text{FMC CAP Consumption} + \text{NON-Cap Consumption} + \text{GET Spend}$$

### C. Net CAP Variance (CAP Balance) & Utilization %
Used in the **Executive Overview KPI Card (`Net CAP Variance`)**, **Slab & Year Calculation Table**, and **Enterprise SLA Variance Tracker**:

$$\text{Net CAP Variance} = \text{Allocated CAP Value (Fund)} - \text{FMC CAP Consumption}$$

- **Positive (`≥ ₹0`)**: **Surplus** (under budget — green badge).
- **Negative (`< ₹0`)**: **Overrun / Deficit** (contractor exposure / over budget — red badge).

$$\text{FMC Utilization \%} = \frac{\text{FMC CAP Consumption}}{\text{Allocated CAP Value (Fund)}} \times 100$$

$$\text{FMC Share of Total Spend \%} = \frac{\text{FMC CAP Consumption}}{\text{Total All-Category Spend}} \times 100$$

### D. Operating Year Mapping
Operating years are indexed to each fleet's commissioning month rather than calendar January:

- **Old Fleet (`YEAR 1 – YEAR 12`)**: Commissioned **Oct 2015** (`YEAR 1 = Oct 2015 – Sep 2016`, …, `YEAR 12 = Oct 2026`).
  $$\text{Year}_{\text{Old}} = (\text{CalendarYear} - 2015) + \mathbb{1}[\text{Month} \ge 10]$$
- **New Fleet (`YEAR 1 – YEAR 7`)**: Commissioned **Jul 2020** (`YEAR 1 = Jul 2020 – Jun 2021`, …, `YEAR 7 = Jul 2026 – Oct 2026`).
  $$\text{Year}_{\text{New}} = (\text{CalendarYear} - 2020) + \mathbb{1}[\text{Month} \ge 7]$$

---

## 3. Overview & Slab Breakdown Aggregations

- **CAP Value Breakdown Donut (`#chartCapValueDonut`)**:
  - In **`Fleet`** mode: aggregates `Σ cap_value` by `Equipment Type` on `All Fleet`, by individual `M/C Sl. No.` when a specific Equipment Type is selected, and by `HMR Slab` when a single Machine is isolated.
  - In **`Slab`** mode: aggregates `Σ cap_value` by `SLAB 1 – SLAB 9`.
- **Enterprise SLA Variance Modes (`assets/js/enterprise/phase1_sla_audit.js`)**:
  - **Fleet-Pooled Exposure**: $\max(0, \sum \text{FMC} - \sum \text{CAP Fund})$ (surplus units offset overrun units).
  - **Per-Machine Strict Exposure**: $\sum_{u \in \text{units}} \max(0, \text{FMC}_u - \text{CAP Fund}_u)$ (overrun on each machine evaluated independently without cross-unit offset).
