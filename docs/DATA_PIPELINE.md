# Data Pipeline, Update Workflow & Schema Reference

This guide documents how raw Excel data flows into `Modified Dashboard.xlsx` and `data/dashboard_data.js`, how to perform monthly data refreshes, and the exact schema consumed by all JavaScript modules.

---

## 1. End-to-End Data Flow

```text
data/raw/Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx  (Master Truth)
        │
        ▼   python scripts/build_reconciliation_data.py
        ├──► data/processed/Modified Dashboard.xlsx   (Formatted multi-sheet Excel for BI / reporting)
        └──► data/dashboard_data.js                   (window.RECON_DATA loaded by browser)
```

> **Important:** The web browser NEVER reads `.xlsx` files directly at runtime. Always regenerate `data/dashboard_data.js` via `scripts/build_reconciliation_data.py` so the Excel report and live web dashboard remain 100% synchronized.

---

## 2. Step-by-Step Monthly Data Refresh Workflow

1. **Place / Update the Master Excel Workbook:**
   - Update `data/raw/Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx` (keep the exact filename, OR update `SRC_PATH` at the top of `scripts/build_reconciliation_data.py`).
2. **Close `Modified Dashboard.xlsx` in Excel** (if open, Windows locks the file — the script will catch `PermissionError`, skip overwriting the Excel file, and still regenerate `data/dashboard_data.js`).
3. **Run the ETL Script:**
   ```powershell
   python scripts/build_reconciliation_data.py
   ```
4. **Verify Console Reconciliation Output:**
   - The script automatically compares extracted totals per machine against `Summary upto October'26` (or the latest summary sheet) and prints per-machine variance. Confirm **0.00 variance** across all 13 fleet units.
5. **Verify Locally & Deploy:**
   ```powershell
   python scripts/server.py 8090
   # Inspect http://localhost:8090/ and http://localhost:8090/enterprise.html
   git add data/dashboard_data.js data/processed/ data/raw/
   git commit -m "data: refresh monthly KIM fleet reconciliation dataset"
   git push origin main
   ```

---

## 3. Adding a New Machine or Equipment Model

If Tata Steel KIM adds a new Komatsu unit or model:
1. In `scripts/build_reconciliation_data.py`:
   - Add the model (if new) to `MODEL_META` (`equipment`, `slab_step`).
   - Append the new `M/C Sl. No.` to `FLEET_ORDER` and its customer/machine ID to `CUST_NO_MAP`.
2. If a **new equipment model** is added, also add its official 10-slab contractual base rate array (`Rs/Hr`) to `CONTRACT_SLAB_RATES` in:
   - `assets/js/ai/ai_trend_planner.js`
   - `assets/js/enterprise/enterprise_shell.js`
3. Re-run `python scripts/build_reconciliation_data.py` and test all tabs.

---

## 4. `window.RECON_DATA` Schema (`data/dashboard_data.js`)

| Top-Level Key | Type | Records | Description |
|---|---|---:|---|
| `fleetMeta` | `Array<Object>` | `13` | Master machine lookup (`mc`, `model`, `equipment`, `cust_no`, `slab_step`, `max_smr`) |
| `yearwiseCapValue` | `Array<Object>` | `1,579` | Monthly SMR & CAP Fund rows (`division`, `department`, `section`, `equipment`, `model`, `mc`, `cust_no`, `month`, `year`, `year_raw`, `start_smr`, `end_smr`, `run_hrs`, `cost_hr`, `cost_hr_num`, `parity`, `cap_value`, `slab`, `hmr_interval`, `slab_step`) |
| `capConsumption` | `Array<Object>` | `6,320` | Spares invoice PO lines (`sl_no`, `po_no`, `inv_no`, `inv_date`, `material`, `description`, `qty`, `total_consumption`, `tax_amt`, `invoice_sale_value`, `category`, `model`, `mc`, `cust_no`, `equipment`, `year`, `slab`, `hmr_interval`, `availability`, `vmi_status`) |
| `slab5AllDumper` | `Array<Object>` | — | Legacy Slab 5 Dumper benchmark comparison slice |
| `capConsumptionSlab5` | `Array<Object>` | — | Legacy Slab 5 Dumper spares slice |

### Exact Spend Category Values (`capConsumption[].category`)
- `'Cap Consumption'` — Contractual FMC spares (counted against Allocated CAP Value)
- `'NON-Cap Consumption'` — Accidental, improvement & non-FMC spares
- `'GET'` — Ground Engaging Tools (teeth, cutting edges, track shoes, blades)

### VMI Fields (`availability` & `vmi_status`)
- When mapped in the ERP VMI master: `availability` is a numeric stock count and `vmi_status = availability - qty` (negative `< 0` indicates a confirmed VMI deficit).
- When NOT present in the VMI sheet: both `availability` and `vmi_status` are `null`. **Never treat `null` as `0`** — modules cleanly separate confirmed deficits (`567` lines) from unmapped VMI lines (`2,614` lines).

---

## 5. Official 10-Slab Contractual Base Rates (`Rs/Hr`, 80% Tata Steel Share)

Extracted verbatim from `Fund backup calculation` (`Cols P..AH`, base `1 USD = ₹42.00`):

| Model | Equipment | Slab Step | S1 | S2 | S3 | S4 | S5 | S6 | S7 | S8 | S9 | S10 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `HD785-7` | DUMPER | 5,000 | 109.33 | 288.89 | 843.56 | 1430.22 | 1722.67 | 1328.89 | 805.33 | 1698.67 | 2251.56 | 560.89 |
| `WA900-3E0` | WHEEL LOADER | 5,000 | 95.11 | 567.11 | 967.11 | 1670.22 | 1288.89 | 1373.33 | 2150.22 | 1220.44 | 2327.11 | 2395.56 |
| `WD600-3` | WHEEL DOZER | 3,500 | 62.22 | 203.56 | 383.11 | 605.33 | 1053.33 | 1215.11 | 777.78 | 820.44 | 1644.44 | 322.67 |
| `D275A-5R` | TRACK DOZER | 3,000 | 102.22 | 857.78 | 521.78 | 1791.11 | 1902.22 | 1628.44 | 1552.89 | 1046.22 | 1694.22 | 2059.56 |
| `GD825A-2` | GRADER | 3,000 | 64.89 | 112.00 | 416.00 | 1305.78 | 1062.22 | 1744.00 | 894.22 | 1115.56 | 969.78 | 289.78 |
| `HD465-7E0` | WATER SPRINKLER | 3,000 | 94.22 | 104.00 | 189.33 | 344.00 | 448.00 | 2572.44 | 457.78 | 1069.33 | 130.67 | 551.11 |

---

## 6. Known Source Data Edge Cases (Preserved for Audit Integrity)
- **Retired Machine `60243` (`WA900-3E0`):** Only 22 monthly rows ending Jul 2017 (`673 SMR`, `+₹0.11M` surplus). Included in historical reconciliation; explicitly badged `Retired` and excluded from forward run-hour simulations.
- **8 Non-Fleet PO Lines (`₹3.06M`):** `45309` (`D275A-5R`, 5 GET lines = `₹1.58M`), `Excavator` (1 Non-Cap = `₹0.75M`), `-` (`Improvement(HB Jena)`, 1 Non-Cap = `₹0.37M`), `Reclaimer` (1 Non-Cap = `₹0.35M`). Isolated in Enterprise Phase 1 Feature #6.
- **Source Blank Invoice Dates:** `Sl No 144–147` (`PO 2100421667 / Inv 307027954`, `inv_date === ''`) and `Sl No 206` (`PO 2100426472 / Inv 67002970`, CAB HD785 `₹4.59M` whose date was resolved via matching invoice `67002970`). Flagged transparently in Data Hygiene audit.
