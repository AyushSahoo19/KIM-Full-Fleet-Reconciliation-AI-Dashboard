import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
import os
import math
import json
import re
from statistics import median
from datetime import datetime
from collections import defaultdict, Counter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(BASE, "data", "raw")
PROCESSED_DIR = os.path.join(BASE, "data", "processed")
os.makedirs(RAW_DIR, exist_ok=True)
os.makedirs(PROCESSED_DIR, exist_ok=True)

OLD_NEW_PATH = os.path.join(RAW_DIR, "Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_L&T Spare Sub Category, UMC, HMR.xlsx")
OLD_FALLBACK_PATH = os.path.join(RAW_DIR, "Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx")
OLD_SRC_PATH = OLD_NEW_PATH if os.path.exists(OLD_NEW_PATH) else OLD_FALLBACK_PATH

NEW_UMC_PATH = os.path.join(RAW_DIR, "Reconciliation new fleet_KIM_31.10.2026 UMC NO.xlsx")
NEW_FALLBACK_PATH = os.path.join(RAW_DIR, "Reconciliation new fleet_KIM_31.10.2026 HMR, Spare Sub Category,.xlsx")
NEW_SRC_PATH = NEW_UMC_PATH if os.path.exists(NEW_UMC_PATH) else NEW_FALLBACK_PATH

MOD_PATH = os.path.join(PROCESSED_DIR, "Modified Dashboard.xlsx")
JS_OUT_PATH = os.path.join(BASE, "data", "dashboard_data.js")
print(f"Using Old Fleet Source : {os.path.basename(OLD_SRC_PATH)}")
print(f"Using New Fleet Source : {os.path.basename(NEW_SRC_PATH)}")

# ==================== MASTER FLEET METADATA (21 UNITS: 13 OLD + 8 NEW) ====================
MODEL_META = {
    'HD785-7':   {'equipment': 'DUMPER',          'old_step': 5000, 'new_step': 6000},
    'WA900-3E0': {'equipment': 'WHEEL LOADER',    'old_step': 5000, 'new_step': 6000},
    'WD600-3':   {'equipment': 'WHEEL DOZER',     'old_step': 3500, 'new_step': 3500},
    'D275A-5R':  {'equipment': 'TRACK DOZER',     'old_step': 3000, 'new_step': 3000},
    'GD825A-2':  {'equipment': 'GRADER',          'old_step': 3000, 'new_step': 3000},
    'HD465-7E0': {'equipment': 'WATER SPRINKLER', 'old_step': 3000, 'new_step': 3000},
}

OLD_FLEET_ORDER = [
    'N10706', 'N10710', 'N10711', 'N10712',  # DUMPER (HD785-7)
    '45086', '45087', '45088',                # TRACK DOZER (D275A-5R)
    '60242', '60243',                         # WHEEL LOADER (WA900-3E0)
    '50407',                                  # WHEEL DOZER (WD600-3)
    '12974',                                  # GRADER (GD825A-2)
    'N10285', 'N10286',                       # WATER SPRINKLER (HD465-7E0)
]

NEW_FLEET_ORDER = [
    'N11266', 'N11267', 'N11268', 'N11269', 'N11270', 'N11271',  # DUMPER (HD785-7)
    '45309',                                                      # TRACK DOZER (D275A-5R)
    '60363',                                                      # WHEEL LOADER (WA900-3E0)
]

FLEET_ORDER = OLD_FLEET_ORDER + NEW_FLEET_ORDER
OLD_SET = set(OLD_FLEET_ORDER)
NEW_SET = set(NEW_FLEET_ORDER)

CUST_NO_MAP = {
    # Old Fleet (13)
    'N10706': 'O-2K027', 'N10710': 'O-2K028', 'N10711': 'O-2K029', 'N10712': 'O-2K030',
    '12974':  'G-2K003',
    '45086':  'T-2K003', '45087':  'T-2K004', '45088':  'T-2K005',
    '50407':  'WD-2K001',
    'N10285': 'WS T2K01', 'N10286': 'WS-2K02',
    '60242':  'WL-2K003', '60243':  'WL-2K004',
    # New Fleet (8)
    'N11266': 'O-2K035', 'N11267': 'O-2K036', 'N11268': 'O-2K037',
    'N11269': 'O-2K038', 'N11270': 'O-2K039', 'N11271': 'O-2K040',
    '45309':  'T-2K007',
    '60363':  'WL-2K008',
}

# Known data-entry typos in New Fleet spares sheet (verified same HD785-7 POs)
NEW_MC_TYPO_FIX = {
    'N10266': 'N11266',
    'N10267': 'N11267',
}


def norm_year(y_raw):
    if not y_raw:
        return ''
    m = re.search(r'(\d+)', str(y_raw))
    return f"YEAR {int(m.group(1))}" if m else str(y_raw).strip()


def date_to_operating_year(dt, cohort='Old Fleet'):
    if not dt:
        return ''
    if cohort == 'New Fleet':
        # New Fleet commissioned Jul 2020 -> YEAR 1 = Jul 2020 - Jun 2021
        yr_num = (dt.year - 2020) + (1 if dt.month >= 7 else 0)
        return f"YEAR {max(1, yr_num)}"
    # Old Fleet commissioned Oct 2015 -> YEAR 1 = Oct 2015 - Sep 2016
    yr_num = (dt.year - 2015) + (1 if dt.month >= 10 else 0)
    return f"YEAR {max(1, yr_num)}"


def smr_to_slab(end_smr, step):
    if end_smr is None or not isinstance(end_smr, (int, float)):
        return 'SLAB 1', f"0-{step:,}"
    if end_smr <= 0:
        slab_idx = 1
    else:
        slab_idx = int(math.floor((end_smr - 1) / step)) + 1
    lo = 0 if slab_idx == 1 else (slab_idx - 1) * step + 1
    hi = slab_idx * step
    return f"SLAB {slab_idx}", f"{lo:,}-{hi:,}"


def parse_dt(v):
    if isinstance(v, datetime):
        return v
    if isinstance(v, str):
        s = v.strip()
        for fmt in ("%d.%m.%Y", "%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%m/%d/%Y", "%d.%m.%y"):
            try:
                return datetime.strptime(s, fmt)
            except ValueError:
                pass
    return None


def parse_cost_hr_num(v):
    if isinstance(v, (int, float)):
        return round(float(v), 2)
    if isinstance(v, str):
        nums = [float(x) for x in re.findall(r'\d+(?:\.\d+)?', v)]
        if nums:
            return round(sum(nums) / len(nums), 2)
    return 0.0


def parse_float_opt(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(',', '')
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def map_remarks_to_category(rem):
    s = str(rem or '').strip().upper()
    if s == 'FMC':
        return 'Cap Consumption'
    if s == 'NON-FMC':
        return 'NON-Cap Consumption'
    if s == 'GET':
        return 'GET'
    return s or 'NON-Cap Consumption'


def classify_material_category(desc, category=''):
    d = str(desc or '').upper()
    if re.search(r'\b(TYRE|TIRE|RIM|WHEEL|TPMS)\b', d):
        return 'Tyres, Rims & Wheels'
    if re.search(r'\b(FILTER|CARTRIDGE|ELEMENT|STRAINER|BREATHER|AIR CLEANER|SEPARATOR|500 HRS|1000 HRS|2000 HRS|4000 HRS)\b', d):
        return 'Filters & Service Kits'
    if category == 'GET' or re.search(r'\b(TOOTH|TEETH|ADAPTER|CUTTING EDGE|END BIT|BLADE|RIPPER|SHOE|TRACK|LINK ASSY|ROLLER|IDLER|SPROCKET|BUCKET|SHROUD|WEAR PLATE|LINER|EDP)\b', d):
        return 'GET, Undercarriage & Wear'
    if re.search(r'\b(O-RING|ORING|SEAL|GASKET|HOSE|PIPE|TUBE|CLAMP|PACKING|DUST SEAL|WIPER)\b', d):
        return 'Hoses, Seals & O-Rings'
    if re.search(r'\b(HYDRAULIC|PUMP|CYLINDER|VALVE|STEERING|ACCUMULATOR|MOTOR ASSY|SERVO|SPOOL|MANIFOLD|ACTUATOR)\b', d):
        return 'Hydraulics & Steering'
    if re.search(r'\b(ENGINE|TURBO|INJECTOR|RADIATOR|COOLER|FAN|WATER PUMP|BELT|PISTON|HEAD|CRANK|CAMSHAFT|MUFFLER|EXHAUST|AFTERCOOLER|CORE|THERMOSTAT)\b', d):
        return 'Engine & Cooling'
    if re.search(r'\b(TRANSMISSION|TRNS|TORQUE|CONVERTER|FINAL DRIVE|FD ASSY|FDR|AXLE|DIFFERENTIAL|DRIVE SHAFT|SPIDER|YOKE|CLUTCH|GEAR|BRAKE|RETARDER|SUSPENSION)\b', d):
        return 'Powertrain, Brakes & Suspension'
    if re.search(r'\b(SENSOR|SWITCH|HARNESS|WIRING|ALTERNATOR|STARTER|BATTERY|LAMP|LIGHT|RELAY|CONTROLLER|MONITOR|FUSE|RESISTOR|SOLENOID|HORN|GAUGE|PROXIMITY|AUDIO|CAMERA)\b', d):
        return 'Electrical & Sensors'
    if re.search(r'\b(BEARING|BUSHING|BUSH|PIN|BOLT|NUT|WASHER|SCREW|STUD|RING|SNAP RING|SHIM|SPRING|LOCK|CLIP|BAND|BRACKET|SPACER|COLLAR|PLATE|JOINT)\b', d):
        return 'Bearings, Pins & Fasteners'
    if re.search(r'\b(COOLANT|OIL|GREASE|FLUID|LUBRICANT|REFRIGERANT|GAS)\b', d):
        return 'Coolant & Fluids'
    if re.search(r'\b(CAB|GLASS|MIRROR|SEAT|DOOR|WINDOW|AIR CON|COMPRESSOR|CONDENSER|EVAPORATOR|GUARD|FENDER|LADDER|FRAME|CHASSIS|BODY|DUMP)\b', d):
        return 'Cab, AC & Structural'
    return 'General & Other Spares'


# ==================== 1. READ EXISTING MODIFIED DASHBOARD (VMI LOOKUP & SLAB 5) ====================
mat_avail_lookup = {}
slab5_all_dumper_js = []
cap_cons_slab5_js = []

if os.path.exists(MOD_PATH):
    wb_old = openpyxl.load_workbook(MOD_PATH, data_only=True)
    if 'Cap Consumption' in wb_old.sheetnames:
        ws_old_cc = wb_old['Cap Consumption']
        hdr_row = [str(c or '').strip().lower() for c in next(ws_old_cc.iter_rows(min_row=1, max_row=1, values_only=True))]
        mat_idx = hdr_row.index('material') if 'material' in hdr_row else 4
        avail_idx = hdr_row.index('availability') if 'availability' in hdr_row else 16
        for r in ws_old_cc.iter_rows(min_row=2, values_only=True):
            if not any(r):
                continue
            mat = str(r[mat_idx]).strip() if len(r) > mat_idx and r[mat_idx] is not None else ''
            av = r[avail_idx] if len(r) > avail_idx else None
            if mat and av is not None:
                try:
                    mat_avail_lookup[mat] = int(float(str(av).strip()))
                except ValueError:
                    pass
    print(f"Loaded {len(mat_avail_lookup)} Material->Availability VMI mappings from Modified Dashboard.xlsx")

    if 'Slab 5 all dumper' in wb_old.sheetnames:
        ws_s5 = wb_old['Slab 5 all dumper']
        cur_m, cur_y = None, None
        for r in ws_s5.iter_rows(min_row=2, values_only=True):
            if not any(r):
                continue
            if r[0] is not None:
                cur_m = r[0]
            if r[1] is not None:
                cur_y = r[1]
            if r[3] is None:
                continue
            slab5_all_dumper_js.append({
                'month': cur_m.strftime('%Y-%m-%d') if isinstance(cur_m, datetime) else str(cur_m or ''),
                'year': norm_year(cur_y),
                'model': str(r[2] or '').strip(),
                'mc': str(r[3] or '').strip(),
                'start_smr': float(r[4] or 0),
                'end_smr': float(r[5] or 0),
                'run_hrs': float(r[6] or 0),
                'cost_hr': str(r[7] or ''),
                'parity': float(r[8] or 0),
                'total_fund': round(float(r[9] or 0), 2),
                'slab': str(r[10] or 'SLAB 5').strip(),
            })

    if 'Cap Consumption Slab 5 ' in wb_old.sheetnames:
        ws_cs5 = wb_old['Cap Consumption Slab 5 ']
        for r in ws_cs5.iter_rows(min_row=2, values_only=True):
            if not any(r):
                continue
            if r[18] is None and r[13] is None:
                continue
            dt = parse_dt(r[3])
            cap_cons_slab5_js.append({
                'sl_no': r[0],
                'po_no': str(r[1] or ''),
                'inv_no': str(r[2] or ''),
                'inv_date': dt.strftime('%Y-%m-%d') if dt else '',
                'material': str(r[7] or '').strip(),
                'description': str(r[9] or '').strip(),
                'qty': float(r[10] or 0),
                'total_consumption': round(float(r[13] or 0), 2),
                'tax_amt': round(float(r[14] or 0), 2),
                'invoice_sale_value': round(float(r[15] or 0), 2),
                'category': str(r[16] or '').strip(),
                'model': str(r[17] or '').strip(),
                'mc': str(r[18] or '').strip(),
            })
    wb_old.close()


# ==================== 2. EXTRACT MONTHLY SMR & CAP VALUE (OLD + NEW FLEETS) ====================
yw_records = []


def extract_fund_backup(wb, sheet_name, cohort):
    ws = wb[sheet_name]
    cur_month = None
    cur_year_raw = None
    count = 0
    for row in ws.iter_rows(min_row=2, max_col=10, values_only=True):
        m_val, y_val, model, slno, start_smr, end_smr, run_hrs, cost_hr, parity, fund_eq = row
        if m_val is not None:
            cur_month = m_val
        if y_val is not None:
            cur_year_raw = y_val
        if slno is None or model is None:
            continue

        mc = str(slno).strip()
        mod = str(model).strip()
        if mod not in MODEL_META:
            continue
        if start_smr is None and end_smr is None and (run_hrs in (None, 0)) and (fund_eq in (None, 0)):
            continue

        meta = MODEL_META[mod]
        step = meta['new_step'] if cohort == 'New Fleet' else meta['old_step']
        slab, hmr_interval = smr_to_slab(end_smr, step)
        yr_clean = norm_year(cur_year_raw)
        if not yr_clean and isinstance(cur_month, datetime):
            yr_clean = date_to_operating_year(cur_month, cohort)

        yw_records.append({
            'fleet_cohort': cohort,
            'division': 'Raw Material',
            'department': 'OMQ',
            'section': 'KIM EQUIPMENT MAINTENANCE',
            'equipment': meta['equipment'],
            'model': mod,
            'mc': mc,
            'cust_no': CUST_NO_MAP.get(mc, ''),
            'month_dt': cur_month if isinstance(cur_month, datetime) else parse_dt(cur_month),
            'month': cur_month.strftime('%Y-%m-%d') if isinstance(cur_month, datetime) else '',
            'year': yr_clean,
            'year_raw': str(cur_year_raw or '').strip(),
            'start_smr': float(start_smr or 0),
            'end_smr': float(end_smr or 0),
            'run_hrs': float(run_hrs or 0),
            'cost_hr_raw': cost_hr,
            'cost_hr': str(round(cost_hr, 2)) if isinstance(cost_hr, float) else str(cost_hr or '').strip(),
            'cost_hr_num': parse_cost_hr_num(cost_hr),
            'parity': float(parity or 0),
            'cap_value': float(fund_eq or 0),
            'slab': slab,
            'hmr_interval': hmr_interval,
            'slab_step': step,
        })
        count += 1
    return count


wb_old_src = openpyxl.load_workbook(OLD_SRC_PATH, data_only=True, read_only=True)
old_yw_cnt = extract_fund_backup(wb_old_src, 'Fund backup calculation', 'Old Fleet')

wb_new_src = None
new_yw_cnt = 0
if os.path.exists(NEW_SRC_PATH):
    wb_new_src = openpyxl.load_workbook(NEW_SRC_PATH, data_only=True, read_only=True)
    new_yw_cnt = extract_fund_backup(wb_new_src, 'Back-up file', 'New Fleet')

fleet_rank = {mc: i for i, mc in enumerate(FLEET_ORDER)}
yw_records.sort(key=lambda r: (fleet_rank.get(r['mc'], 999), r['month_dt'] or datetime(1900, 1, 1)))

# Build lookup tables per (mc, year, month) and sorted monthly series per mc for SMR interpolation
mc_ym_lookup = {}
mc_monthly_series = defaultdict(list)
for r in yw_records:
    dt = r['month_dt']
    if dt:
        key = (r['mc'], dt.year, dt.month)
        mc_ym_lookup[key] = (r['year'], r['slab'], r['hmr_interval'], r['equipment'], r['model'], r['start_smr'], r['end_smr'])
        mc_monthly_series[r['mc']].append((dt, r['start_smr'], r['end_smr'], r['year'], r['slab'], r['hmr_interval'], r['equipment'], r['model']))

for mc in mc_monthly_series:
    mc_monthly_series[mc].sort(key=lambda x: x[0])

print(f"Extracted Yearwise SMR rows: Old Fleet={old_yw_cnt}, New Fleet={new_yw_cnt}, Total={len(yw_records)}")
print(f"  Old Fleet CAP Value : {sum(r['cap_value'] for r in yw_records if r['fleet_cohort']=='Old Fleet'):16,.2f}")
print(f"  New Fleet CAP Value : {sum(r['cap_value'] for r in yw_records if r['fleet_cohort']=='New Fleet'):16,.2f}")
print(f"  Combined CAP Value  : {sum(r['cap_value'] for r in yw_records):16,.2f}")


def interpolate_smr(mc, dt):
    """Interpolate machine HMR on date dt using monthly START/END SMR logs."""
    if not dt or mc not in mc_monthly_series:
        return None
    ym_key = (mc, dt.year, dt.month)
    if ym_key in mc_ym_lookup:
        _, _, _, _, _, s_smr, e_smr = mc_ym_lookup[ym_key]
        frac = min(1.0, max(0.0, dt.day / 30.0))
        val = s_smr + (e_smr - s_smr) * frac
        return round(val, 1) if val > 0 else (round(e_smr, 1) if e_smr > 0 else None)
    # Nearest monthly log fallback
    series = mc_monthly_series[mc]
    best = None
    best_diff = 10**9
    for s_dt, s_smr, e_smr, *_ in series:
        diff = abs((dt - s_dt).days)
        if diff < best_diff and e_smr > 0:
            best_diff = diff
            best = e_smr
    return round(best, 1) if (best is not None and best_diff <= 120) else None


# ==================== 3. EXTRACT SPARES CONSUMPTION (OLD + NEW FLEETS) ====================
cc_records = []


def extract_spares(wb, sheet_name, cohort):
    ws = wb[sheet_name]
    # Header-driven column resolution (supports optional 'UMC NO.' inserted at Col 8 in New Fleet sheet!)
    hdr_raw = next(ws.iter_rows(min_row=1, max_row=1, max_col=22, values_only=True))
    hdr_norm = [str(h or '').strip().lower() for h in hdr_raw]

    def find_col(predicates, default_idx):
        for i, h in enumerate(hdr_norm):
            for p in predicates:
                if p(h):
                    return i
        return default_idx

    c_sl     = find_col([lambda h: h in ('sl no', 'sl. no', 'sl no.')], 0)
    c_po     = find_col([lambda h: 'po no' in h], 1)
    c_inv    = find_col([lambda h: 'invoice no' in h], 2)
    c_date   = find_col([lambda h: 'invoice date' in h], 3)
    c_mat    = find_col([lambda h: h == 'material'], 4)
    c_desc   = find_col([lambda h: 'product description' in h or h == 'description'], 5)
    c_qty    = find_col([lambda h: h == 'qty'], 6)
    c_umc    = find_col([lambda h: 'umc' in h], -1)
    c_amt    = find_col([lambda h: 'w/o tax' in h], 7)
    c_tax    = find_col([lambda h: 'tax amt' in h], 8)
    c_sale   = find_col([lambda h: 'sale value' in h], 9)
    c_rem    = find_col([lambda h: h in ('remarks', 'category')], 10)
    c_model  = find_col([lambda h: h == 'model'], 11)
    c_mc     = find_col([lambda h: 'm/c' in h and 'sl' in h], 12)
    c_spcat  = find_col([lambda h: h == 'spare category'], 13)
    c_subcat = find_col([lambda h: 'sub-category' in h or 'sub category' in h], 14)
    c_hmr    = find_col([lambda h: h == 'hmr'], 15)

    max_need_col = max(c for c in (c_sl, c_po, c_inv, c_date, c_mat, c_desc, c_qty, c_umc, c_amt, c_tax, c_sale, c_rem, c_model, c_mc, c_spcat, c_subcat, c_hmr) if c >= 0) + 1
    print(f"  [{cohort}] Detected columns (max_col={max_need_col}): UMC={c_umc+1 if c_umc>=0 else 'N/A'}, Amt={c_amt+1}, Remarks={c_rem+1}, MC={c_mc+1}, SubCat={c_subcat+1}, HMR={c_hmr+1}")

    def cell(r, i):
        return r[i] if (i >= 0 and i < len(r)) else None

    raw_rows = []
    inv_to_date = {}
    for idx, r in enumerate(ws.iter_rows(min_row=2, max_col=max_need_col, values_only=True), 2):
        sl_v = cell(r, c_sl)
        mat_v = cell(r, c_mat)
        mc_v = cell(r, c_mc)
        if sl_v is None and mat_v is None and mc_v is None:
            continue
        if isinstance(sl_v, str) and sl_v.strip().lower().startswith('total'):
            continue
        if sl_v is None and mat_v is None:
            continue
        dt = parse_dt(cell(r, c_date))
        inv_no_s = str(cell(r, c_inv)).strip() if cell(r, c_inv) is not None else ''
        if inv_no_s and dt:
            inv_to_date[inv_no_s] = dt
        raw_rows.append((idx, r, dt))

    resolved_dates = 0
    fallback_dates = 0
    extracted = 0

    for idx, r, dt in raw_rows:
        sl_no = cell(r, c_sl)
        po_no = cell(r, c_po)
        inv_no = cell(r, c_inv)
        mat = str(cell(r, c_mat)).strip() if cell(r, c_mat) is not None else ''
        desc = str(cell(r, c_desc)).strip() if cell(r, c_desc) is not None else ''
        qty_v = cell(r, c_qty)
        qty = float(qty_v or 0) if isinstance(qty_v, (int, float)) else 0.0
        umc_raw = str(cell(r, c_umc)).strip() if cell(r, c_umc) is not None else ''
        if umc_raw in ('-', 'N/A', 'NA', 'None'):
            umc_raw = ''
        amt_v = cell(r, c_amt)
        amt_wo_tax = float(amt_v or 0) if isinstance(amt_v, (int, float)) else 0.0
        tax_v = cell(r, c_tax)
        tax_amt = float(tax_v or 0) if isinstance(tax_v, (int, float)) else 0.0
        sale_v = cell(r, c_sale)
        sale_val = float(sale_v or 0) if isinstance(sale_v, (int, float)) else 0.0
        remarks = str(cell(r, c_rem)).strip() if cell(r, c_rem) is not None else ''
        model = str(cell(r, c_model)).strip() if cell(r, c_model) is not None else ''
        mc = str(cell(r, c_mc)).strip() if cell(r, c_mc) is not None else ''
        spare_cat_raw = str(cell(r, c_spcat)).strip() if cell(r, c_spcat) is not None else ''
        sub_cat_raw = str(cell(r, c_subcat)).strip() if cell(r, c_subcat) is not None else ''
        rec_hmr = parse_float_opt(cell(r, c_hmr))
        if rec_hmr is not None and rec_hmr <= 0:
            rec_hmr = None

        if cohort == 'New Fleet' and mc in NEW_MC_TYPO_FIX:
            mc = NEW_MC_TYPO_FIX[mc]

        category = map_remarks_to_category(remarks)

        inv_str = str(inv_no).strip() if inv_no is not None else ''
        effective_dt = dt
        if effective_dt is None and inv_str in inv_to_date:
            effective_dt = inv_to_date[inv_str]
            resolved_dates += 1

        meta = MODEL_META.get(model)
        equipment = meta['equipment'] if meta else 'OTHER'
        step = (meta['new_step'] if cohort == 'New Fleet' else meta['old_step']) if meta else None

        year_val = ''
        slab_val = 'Unassigned'
        hmr_int = 'N/A'

        # For New Fleet rows with Exact Recorded HMR, prioritize exact recorded HMR for slab accuracy
        if cohort == 'New Fleet' and rec_hmr is not None and step:
            slab_val, hmr_int = smr_to_slab(rec_hmr, step)
            if effective_dt is not None and (mc, effective_dt.year, effective_dt.month) in mc_ym_lookup:
                year_val = mc_ym_lookup[(mc, effective_dt.year, effective_dt.month)][0]
            elif effective_dt is not None:
                year_val = date_to_operating_year(effective_dt, cohort)
        elif effective_dt is not None and (mc, effective_dt.year, effective_dt.month) in mc_ym_lookup:
            year_val, slab_val, hmr_int, equipment, _, _, _ = mc_ym_lookup[(mc, effective_dt.year, effective_dt.month)]
        elif effective_dt is not None:
            year_val = date_to_operating_year(effective_dt, cohort)
            if rec_hmr is not None and step:
                slab_val, hmr_int = smr_to_slab(rec_hmr, step)
        else:
            fallback_dates += 1
            year_val = 'YEAR 1'
            slab_val, hmr_int = smr_to_slab(1000, step or 3000)

        # Effective HMR: Exact Recorded HMR first, else SMR-Derived interpolation
        if rec_hmr is not None:
            eff_hmr = round(rec_hmr, 1)
            hmr_src = 'Exact HMR'
        else:
            interp = interpolate_smr(mc, effective_dt)
            if interp is not None:
                eff_hmr = interp
                hmr_src = 'SMR-Derived'
            else:
                eff_hmr = None
                hmr_src = 'None'

        avail = mat_avail_lookup.get(mat, None)
        vmi_status = (avail - qty) if avail is not None else None

        cc_records.append({
            'fleet_cohort': cohort,
            'sl_no': sl_no,
            'po_no': str(po_no).strip() if po_no is not None else '',
            'po_no_raw': po_no,
            'inv_no': inv_str,
            'inv_no_raw': inv_no,
            'inv_dt': effective_dt,
            'inv_date': effective_dt.strftime('%Y-%m-%d') if effective_dt else '',
            'material': mat,
            'umc_no': umc_raw,
            'umc_no_source': 'Recorded' if umc_raw else '',
            'description': desc,
            'qty': qty,
            'total_consumption': amt_wo_tax,
            'tax_amt': tax_amt,
            'invoice_sale_value': sale_val,
            'category': category,
            'remarks': remarks,
            'spare_category': spare_cat_raw,
            'sub_category': sub_cat_raw,
            'sub_category_source': 'Recorded' if sub_cat_raw else '',
            'material_category': classify_material_category(desc, category),
            'recorded_hmr': round(rec_hmr, 1) if rec_hmr is not None else None,
            'effective_hmr': eff_hmr,
            'hmr_source': hmr_src,
            'model': model,
            'mc': mc,
            'cust_no': CUST_NO_MAP.get(mc, ''),
            'equipment': equipment,
            'year': year_val,
            'slab': slab_val,
            'hmr_interval': hmr_int,
            'availability': avail,
            'vmi_status': vmi_status,
        })
        extracted += 1
    return extracted, resolved_dates, fallback_dates


old_cc_cnt, old_res, old_fb = extract_spares(wb_old_src, 'Spares Consumption', 'Old Fleet')
wb_old_src.close()

new_cc_cnt = 0
if wb_new_src is not None:
    new_cc_cnt, new_res, new_fb = extract_spares(wb_new_src, 'Spares consumption', 'New Fleet')
    wb_new_src.close()

# Cross-enrich Spare Category, Sub-Category, and Tata Steel SAP UMC NO. across shared Materials!
mat_subcat_votes = defaultdict(Counter)
mat_spcat_votes = defaultdict(Counter)
mat_umc_votes = defaultdict(Counter)
for r in cc_records:
    if r['material'] and r['sub_category']:
        mat_subcat_votes[r['material']][r['sub_category']] += 1
    if r['material'] and r['spare_category']:
        mat_spcat_votes[r['material']][r['spare_category']] += 1
    if r['material'] and r['umc_no']:
        mat_umc_votes[r['material']][r['umc_no']] += 1

mat_subcat_best = {m: c.most_common(1)[0][0] for m, c in mat_subcat_votes.items()}
mat_spcat_best = {m: c.most_common(1)[0][0] for m, c in mat_spcat_votes.items()}
mat_umc_best = {m: c.most_common(1)[0][0] for m, c in mat_umc_votes.items()}

enriched_umc_cnt = 0
enriched_umc_no_cnt = 0
for r in cc_records:
    if not r['umc_no'] and r['material'] in mat_umc_best:
        r['umc_no'] = mat_umc_best[r['material']]
        r['umc_no_source'] = 'Cross-Matched'
        enriched_umc_no_cnt += 1
    if not r['spare_category']:
        if r['material'] in mat_spcat_best:
            r['spare_category'] = mat_spcat_best[r['material']]
        elif r['category'] == 'Cap Consumption':
            r['spare_category'] = 'Cost Cap'
        else:
            r['spare_category'] = 'Non Cost Cap'

    if not r['sub_category']:
        if r['category'] == 'GET':
            r['sub_category'] = 'GET / Wear Part'
            r['sub_category_source'] = 'Inferred'
        elif r['material'] in mat_subcat_best:
            r['sub_category'] = mat_subcat_best[r['material']]
            r['sub_category_source'] = 'UMC-Matched'
            enriched_umc_cnt += 1
        elif r['category'] == 'NON-Cap Consumption':
            r['sub_category'] = 'Operational Impact'
            r['sub_category_source'] = 'Inferred'
        else:
            r['sub_category'] = 'Maintenance Consumable'
            r['sub_category_source'] = 'Inferred'

print(f"Extracted Spares PO rows: Old Fleet={old_cc_cnt}, New Fleet={new_cc_cnt}, Total={len(cc_records)}")
print(f"Cross-enriched Sub-Category via shared UMC lookup: {enriched_umc_cnt:,} rows")
print(f"Populated Tata Steel SAP UMC NO.: {sum(1 for r in cc_records if r['umc_no']):,} / {len(cc_records):,} rows ({enriched_umc_no_cnt:,} cross-matched onto Old Fleet)")
print(f"Exact HMR coverage: Old={sum(1 for r in cc_records if r['fleet_cohort']=='Old Fleet' and r['hmr_source']=='Exact HMR'):,}/{old_cc_cnt:,} | New={sum(1 for r in cc_records if r['fleet_cohort']=='New Fleet' and r['hmr_source']=='Exact HMR'):,}/{new_cc_cnt:,}")
for coh in ('Old Fleet', 'New Fleet'):
    sub = [r for r in cc_records if r['fleet_cohort'] == coh]
    by_c = defaultdict(float)
    for r in sub:
        by_c[r['category']] += r['total_consumption']
    print(f"  [{coh}] FMC={by_c['Cap Consumption']:,.2f} | NON-FMC={by_c['NON-Cap Consumption']:,.2f} | GET={by_c['GET']:,.2f} | TOTAL={sum(by_c.values()):,.2f}")

# ==================== 4. COMPUTE FLEET META & MATERIAL LIFE MASTER (HMR + DAYS) ====================
max_smr_by_mc = defaultdict(float)
model_by_mc = {}
equip_by_mc = {}
step_by_mc = {}
cohort_by_mc = {}
avg_daily_hrs_by_mc = {}

yw_by_mc = defaultdict(list)
for r in yw_records:
    mc = r['mc']
    yw_by_mc[mc].append(r)
    if r['end_smr'] > max_smr_by_mc[mc]:
        max_smr_by_mc[mc] = r['end_smr']
    model_by_mc[mc] = r['model']
    equip_by_mc[mc] = r['equipment']
    step_by_mc[mc] = r['slab_step']
    cohort_by_mc[mc] = r['fleet_cohort']

for mc in FLEET_ORDER:
    rows = sorted(yw_by_mc[mc], key=lambda x: x['month'] or '')
    active_rows = [x for x in rows if x['run_hrs'] > 0]
    trailing = active_rows[-12:] if len(active_rows) >= 3 else active_rows
    avg_mo_hrs = (sum(x['run_hrs'] for x in trailing) / len(trailing)) if trailing else 0.0
    if mc == '60243':
        avg_daily_hrs_by_mc[mc] = 0.0
    else:
        avg_daily_hrs_by_mc[mc] = round(max(2.0, avg_mo_hrs / 30.4375), 2)

# Build Material Life Master across ALL 21 units
mat_lines = defaultdict(list)
for r in cc_records:
    if r['material']:
        mat_lines[r['material']].append(r)

material_life_records = []
active_fleet_set = set(mc for mc in FLEET_ORDER if mc != '60243')

for mat, lines in mat_lines.items():
    # Sort chronologically
    lines_sorted = sorted(lines, key=lambda x: (x['inv_date'] or '9999-99-99', x['effective_hmr'] or 0))
    latest_line = lines_sorted[-1]
    desc = latest_line['description'] or lines_sorted[0]['description']
    total_qty = sum(x['qty'] for x in lines)
    total_spend = sum(x['total_consumption'] for x in lines)
    unit_rate = (total_spend / total_qty) if total_qty > 0 else 0.0

    cat_votes = Counter(x['category'] for x in lines)
    subcat_votes = Counter(x['sub_category'] for x in lines)
    primary_cat = cat_votes.most_common(1)[0][0]
    primary_subcat = subcat_votes.most_common(1)[0][0]
    models = sorted(set(x['model'] for x in lines if x['model'] in MODEL_META))
    equips = sorted(set(x['equipment'] for x in lines if x['equipment'] and x['equipment'] != 'OTHER'))
    cohorts = sorted(set(x['fleet_cohort'] for x in lines))
    vmi_avail = mat_avail_lookup.get(mat, None)

    # Group per machine into distinct replacement events (dedupe same-day/same-HMR splits)
    mc_events = defaultdict(list)
    for x in lines:
        if x['effective_hmr'] is None or x['effective_hmr'] <= 0:
            continue
        if x['mc'] not in max_smr_by_mc:
            continue
        mc_events[x['mc']].append(x)

    exact_hmr_deltas = []
    exact_day_deltas = []
    all_hmr_deltas = []
    all_day_deltas = []
    first_replace_hmrs = []
    per_mc_last_event = {}
    avg_qty_per_event_list = []

    for mc, mlines in mc_events.items():
        # Cluster events within <=35 HMR or same date on same machine
        mlines_s = sorted(mlines, key=lambda z: (z['effective_hmr'], z['inv_date'] or ''))
        events = []
        for z in mlines_s:
            if events and (abs(z['effective_hmr'] - events[-1]['hmr']) <= 35 or (z['inv_date'] and z['inv_date'] == events[-1]['date'])):
                events[-1]['qty'] += z['qty']
                events[-1]['spend'] += z['total_consumption']
                if z['hmr_source'] == 'Exact HMR':
                    events[-1]['hmr'] = z['effective_hmr']
                    events[-1]['src'] = 'Exact HMR'
            else:
                events.append({
                    'hmr': z['effective_hmr'],
                    'dt': z['inv_dt'],
                    'date': z['inv_date'],
                    'src': z['hmr_source'],
                    'qty': z['qty'],
                    'spend': z['total_consumption'],
                })

        if not events:
            continue
        first_replace_hmrs.append(events[0]['hmr'])
        for ev in events:
            if ev['qty'] > 0:
                avg_qty_per_event_list.append(ev['qty'])

        # Compute machine-specific intervals
        mc_deltas = []
        for i in range(1, len(events)):
            dh = events[i]['hmr'] - events[i - 1]['hmr']
            if dh >= 50:
                all_hmr_deltas.append(dh)
                mc_deltas.append(dh)
                dd = None
                if events[i]['dt'] and events[i - 1]['dt']:
                    d_diff = (events[i]['dt'] - events[i - 1]['dt']).days
                    if d_diff > 0:
                        dd = d_diff
                        all_day_deltas.append(dd)
                if events[i]['src'] == 'Exact HMR' and events[i - 1]['src'] == 'Exact HMR':
                    exact_hmr_deltas.append(dh)
                    if dd is not None:
                        exact_day_deltas.append(dd)

        per_mc_last_event[mc] = {
            'last_hmr': events[-1]['hmr'],
            'last_date': events[-1]['date'],
            'src': events[-1]['src'],
            'events_count': len(events),
            'mc_intervals': len(mc_deltas),
            'mc_avg_hmr': round(sum(mc_deltas) / len(mc_deltas), 1) if mc_deltas else None,
            'mc_min_hmr': round(min(mc_deltas), 1) if mc_deltas else None,
            'mc_max_hmr': round(max(mc_deltas), 1) if mc_deltas else None,
        }

    # Determine authoritative material life (prefer Exact HMR when >=2 exact intervals exist)
    if len(exact_hmr_deltas) >= 2:
        life_basis = 'Exact HMR'
        used_deltas = exact_hmr_deltas
        avg_life_hmr = round(sum(used_deltas) / len(used_deltas), 1)
        med_life_hmr = round(median(used_deltas), 1)
        min_life_hmr = round(min(used_deltas), 1)
        max_life_hmr = round(max(used_deltas), 1)
        cal_days = round(sum(exact_day_deltas) / len(exact_day_deltas), 1) if exact_day_deltas else None
    elif len(all_hmr_deltas) >= 1:
        life_basis = 'Exact HMR' if len(exact_hmr_deltas) >= 1 else 'SMR-Derived'
        used_deltas = all_hmr_deltas
        avg_life_hmr = round(sum(used_deltas) / len(used_deltas), 1)
        med_life_hmr = round(median(used_deltas), 1)
        min_life_hmr = round(min(used_deltas), 1)
        max_life_hmr = round(max(used_deltas), 1)
        cal_days = round(sum(all_day_deltas) / len(all_day_deltas), 1) if all_day_deltas else None
    elif first_replace_hmrs:
        life_basis = 'First-Replace Est.'
        avg_life_hmr = round(sum(first_replace_hmrs) / len(first_replace_hmrs), 1)
        med_life_hmr = round(median(first_replace_hmrs), 1)
        min_life_hmr = round(min(first_replace_hmrs), 1)
        max_life_hmr = round(max(first_replace_hmrs), 1)
        cal_days = None
    else:
        continue

    if avg_life_hmr <= 0:
        continue

    # Machine average daily utilization across active units using this material
    active_mcs_for_mat = [mc for mc in per_mc_last_event if mc in active_fleet_set]
    daily_hrs_list = [avg_daily_hrs_by_mc[mc] for mc in active_mcs_for_mat if avg_daily_hrs_by_mc.get(mc, 0) > 0]
    avg_daily_hrs = round(sum(daily_hrs_list) / len(daily_hrs_list), 2) if daily_hrs_list else 8.5
    avg_life_days = round(avg_life_hmr / avg_daily_hrs, 1)
    med_life_days = round(med_life_hmr / avg_daily_hrs, 1)
    avg_qty_per_replace = max(1, round(sum(avg_qty_per_event_list) / len(avg_qty_per_event_list))) if avg_qty_per_event_list else 1

    # Per-active-machine live remaining life & status
    machine_status = []
    overdue_cnt = 0
    due30_cnt = 0
    due90_cnt = 0
    healthy_cnt = 0
    dormant_cnt = 0

    for mc in sorted(active_mcs_for_mat, key=lambda m: fleet_rank.get(m, 999)):
        info = per_mc_last_event[mc]
        cur_smr = max_smr_by_mc[mc]
        m_daily = avg_daily_hrs_by_mc.get(mc, avg_daily_hrs) or avg_daily_hrs
        elapsed_hmr = max(0.0, cur_smr - info['last_hmr'])
        rem_hmr = avg_life_hmr - elapsed_hmr
        elapsed_pct = round((elapsed_hmr / avg_life_hmr) * 100.0, 1)
        est_days_left = round(rem_hmr / m_daily, 1)
        mc_avg_days = round(info['mc_avg_hmr'] / m_daily, 1) if info['mc_avg_hmr'] else None

        if est_days_left < -365 and elapsed_pct > 250:
            st = 'dormant'
            dormant_cnt += 1
        elif est_days_left <= 0:
            st = 'overdue'
            overdue_cnt += 1
        elif est_days_left <= 30:
            st = 'due_30'
            due30_cnt += 1
        elif est_days_left <= 90:
            st = 'due_90'
            due90_cnt += 1
        else:
            st = 'healthy'
            healthy_cnt += 1

        machine_status.append({
            'mc': mc,
            'cust_no': CUST_NO_MAP.get(mc, ''),
            'equipment': equip_by_mc.get(mc, ''),
            'model': model_by_mc.get(mc, ''),
            'cohort': cohort_by_mc.get(mc, ''),
            'current_smr': round(cur_smr, 1),
            'last_hmr': round(info['last_hmr'], 1),
            'last_date': info['last_date'],
            'events_count': info['events_count'],
            'mc_intervals': info['mc_intervals'],
            'mc_avg_hmr': info['mc_avg_hmr'],
            'mc_avg_days': mc_avg_days,
            'mc_min_hmr': info['mc_min_hmr'],
            'mc_max_hmr': info['mc_max_hmr'],
            'daily_hrs': m_daily,
            'elapsed_hmr': round(elapsed_hmr, 1),
            'remaining_hmr': round(rem_hmr, 1),
            'elapsed_pct': elapsed_pct,
            'est_days_left': est_days_left,
            'status': st,
        })

    if not machine_status:
        continue

    active_non_dormant = [m for m in machine_status if m['status'] != 'dormant']
    min_days_left = min(m['est_days_left'] for m in (active_non_dormant or machine_status))
    max_elapsed_pct = max(m['elapsed_pct'] for m in (active_non_dormant or machine_status))
    urgent_units = overdue_cnt + due30_cnt
    demand_30d_qty = urgent_units * avg_qty_per_replace
    demand_90d_qty = (urgent_units + due90_cnt) * avg_qty_per_replace
    if vmi_avail is None:
        reorder_qty_30d = demand_30d_qty
        vmi_action = 'VERIFY & ORDER' if demand_30d_qty > 0 else 'VERIFY STOCK'
    elif vmi_avail < demand_30d_qty:
        reorder_qty_30d = max(1, int(math.ceil(demand_30d_qty - vmi_avail)))
        vmi_action = 'ORDER NOW'
    elif vmi_avail < demand_90d_qty:
        reorder_qty_30d = max(0, int(math.ceil(demand_90d_qty - vmi_avail)))
        vmi_action = 'PLAN REORDER'
    else:
        reorder_qty_30d = 0
        vmi_action = 'IN STOCK'

    overall_status = 'overdue' if overdue_cnt > 0 else ('due_30' if due30_cnt > 0 else ('due_90' if due90_cnt > 0 else ('healthy' if healthy_cnt > 0 else 'dormant')))
    mat_category = classify_material_category(desc, primary_cat)

    material_life_records.append({
        'material': mat,
        'umc_no': mat_umc_best.get(mat, ''),
        'description': desc,
        'category': primary_cat,
        'sub_category': primary_subcat,
        'material_category': mat_category,
        'models': models,
        'equipments': equips,
        'cohorts': cohorts,
        'total_lines': len(lines),
        'total_qty': round(total_qty, 1),
        'avg_qty_per_replace': avg_qty_per_replace,
        'total_spend': round(total_spend, 2),
        'unit_rate': round(unit_rate, 2),
        'vmi_avail': vmi_avail,
        'intervals_count': len(all_hmr_deltas),
        'exact_intervals_count': len(exact_hmr_deltas),
        'life_basis': life_basis,
        'avg_life_hmr': avg_life_hmr,
        'median_life_hmr': med_life_hmr,
        'min_life_hmr': min_life_hmr,
        'max_life_hmr': max_life_hmr,
        'avg_daily_hrs': avg_daily_hrs,
        'avg_life_days': avg_life_days,
        'median_life_days': med_life_days,
        'cal_avg_days': cal_days,
        'active_units': len(machine_status),
        'overdue_units': overdue_cnt,
        'due30_units': due30_cnt,
        'due90_units': due90_cnt,
        'healthy_units': healthy_cnt,
        'dormant_units': dormant_cnt,
        'min_days_left': min_days_left,
        'max_elapsed_pct': max_elapsed_pct,
        'overall_status': overall_status,
        'demand_30d_qty': demand_30d_qty,
        'demand_90d_qty': demand_90d_qty,
        'reorder_qty': reorder_qty_30d,
        'reorder_cost': round(reorder_qty_30d * unit_rate, 2),
        'vmi_action': vmi_action,
        'machines': machine_status,
    })

# Sort: Exact HMR repeat items & high-spend urgent items first
material_life_records.sort(key=lambda x: (
    0 if x['life_basis'] == 'Exact HMR' else (1 if x['life_basis'] == 'SMR-Derived' else 2),
    -x['intervals_count'],
    -x['total_spend']
))

print(f"Computed Material Life Master: {len(material_life_records):,} tracked UMCs")
print(f"  Exact HMR basis     : {sum(1 for x in material_life_records if x['life_basis']=='Exact HMR'):,}")
print(f"  SMR-Derived basis   : {sum(1 for x in material_life_records if x['life_basis']=='SMR-Derived'):,}")
print(f"  First-Replace Est.  : {sum(1 for x in material_life_records if x['life_basis']=='First-Replace Est.'):,}")
print(f"  Overdue / Due<=30d  : {sum(1 for x in material_life_records if x['overall_status'] in ('overdue','due_30')):,} materials")

# ==================== 5. WRITE UPDATED MODIFIED DASHBOARD.XLSX ====================
wb_out = openpyxl.load_workbook(MOD_PATH) if os.path.exists(MOD_PATH) else openpyxl.Workbook()

header_fill = PatternFill(start_color="0D238A", end_color="0D238A", fill_type="solid")
header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
total_fill = PatternFill(start_color="D9E2F3", end_color="D9E2F3", fill_type="solid")
bold_font = Font(name="Calibri", size=10, bold=True, color="0F172A")
thin_border = Border(
    left=Side(style='thin', color='CBD5E1'),
    right=Side(style='thin', color='CBD5E1'),
    top=Side(style='thin', color='CBD5E1'),
    bottom=Side(style='thin', color='CBD5E1'),
)


def style_header_row(ws, ncols):
    ws.row_dimensions[1].height = 24
    for c in range(1, ncols + 1):
        cell = ws.cell(1, c)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin_border
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(ncols)}{ws.max_row}"


def replace_sheet(wb, name, pos=None):
    if name in wb.sheetnames:
        idx = wb.sheetnames.index(name)
        del wb[name]
        return wb.create_sheet(name, idx if pos is None else pos)
    return wb.create_sheet(name) if pos is None else wb.create_sheet(name, pos)


# 5A. Yearwise cap value (21 units)
ws_yw = replace_sheet(wb_out, 'Yearwise cap value')
yw_headers = [
    'DIVISION', 'DEPARTMENT', 'SECTION', 'EQUIPMENTS', 'M/C    SL. NO.',
    'MONTH', 'YEAR', 'START SMR', 'END SMR', 'RUN HRS', 'COST /HR',
    'PARITY FACTOR', 'CAP VALUE', 'SLAB', 'HMR Interval', 'MODEL', 'MACHINE NO', 'FLEET COHORT'
]
ws_yw.append(yw_headers)
for r in yw_records:
    ws_yw.append([
        r['division'], r['department'], r['section'], r['equipment'], r['mc'],
        r['month_dt'], r['year'], r['start_smr'], r['end_smr'], r['run_hrs'],
        r['cost_hr_raw'], r['parity'], r['cap_value'], r['slab'], r['hmr_interval'],
        r['model'], r['cust_no'], r['fleet_cohort']
    ])
for row_i in range(2, ws_yw.max_row + 1):
    ws_yw.cell(row_i, 6).number_format = 'mmm-yyyy'
    ws_yw.cell(row_i, 8).number_format = '#,##0'
    ws_yw.cell(row_i, 9).number_format = '#,##0'
    ws_yw.cell(row_i, 10).number_format = '#,##0'
    ws_yw.cell(row_i, 12).number_format = '0.00'
    ws_yw.cell(row_i, 13).number_format = '#,##0.00'
style_header_row(ws_yw, len(yw_headers))
for i, w in enumerate([14, 12, 26, 17, 14, 12, 10, 12, 12, 10, 13, 13, 16, 10, 15, 13, 12, 13], 1):
    ws_yw.column_dimensions[get_column_letter(i)].width = w

# 5B. Cap Consumption (8,409 rows + UMC NO. + Spare Sub-Category + Recorded/Effective HMR + Fleet Cohort)
ws_cc = replace_sheet(wb_out, 'Cap Consumption')
cc_headers = [
    'Sl No', 'TSL PO NO.', 'Excise Invoice No', 'Excise Invoice Date',
    'Material', 'Product Description', 'QTY', 'Total Cap Consumption',
    '      Tax Amt.', 'Invoice Sale Value', 'Category', 'MODEL', 'M/C SLNO',
    'YEAR', 'SLAB', 'HMR Interval', 'Availability', 'VMI STOCK STATUS',
    'EQUIPMENTS', 'MACHINE NO', 'FLEET COHORT', 'Spare Category',
    'Spare Sub-Category', 'Recorded HMR', 'Effective HMR', 'HMR Source', 'UMC NO.'
]
ws_cc.append(cc_headers)
for r_i, r in enumerate(cc_records, 2):
    vmi_formula = f"=Q{r_i}-G{r_i}" if r['availability'] is not None else None
    ws_cc.append([
        r['sl_no'], r['po_no_raw'], r['inv_no_raw'], r['inv_dt'],
        r['material'], r['description'], r['qty'], r['total_consumption'],
        r['tax_amt'], r['invoice_sale_value'], r['category'], r['model'], r['mc'],
        r['year'], r['slab'], r['hmr_interval'], r['availability'], vmi_formula,
        r['equipment'], r['cust_no'], r['fleet_cohort'], r['spare_category'],
        r['sub_category'], r['recorded_hmr'], r['effective_hmr'], r['hmr_source'], r['umc_no']
    ])
for row_i in range(2, ws_cc.max_row + 1):
    ws_cc.cell(row_i, 4).number_format = 'dd-mmm-yyyy'
    ws_cc.cell(row_i, 7).number_format = '#,##0'
    ws_cc.cell(row_i, 8).number_format = '#,##0.00'
    ws_cc.cell(row_i, 9).number_format = '#,##0.00'
    ws_cc.cell(row_i, 10).number_format = '#,##0.00'
    ws_cc.cell(row_i, 24).number_format = '#,##0'
    ws_cc.cell(row_i, 25).number_format = '#,##0'
style_header_row(ws_cc, len(cc_headers))
for i, w in enumerate([8, 17, 15, 14, 17, 40, 8, 17, 13, 17, 20, 13, 12, 10, 10, 14, 12, 15, 16, 12, 12, 15, 24, 13, 13, 13, 14], 1):
    ws_cc.column_dimensions[get_column_letter(i)].width = w

# 5C. Fleet Summary (21 units with Cohort column & live Excel formulas)
ws_fs = replace_sheet(wb_out, 'Fleet Summary', 0)
fs_headers = [
    'Fleet Cohort', 'Equipment Type', 'Model', 'M/C Sl. No.', 'Cust No', 'Slab Step (HMR)',
    'Max END SMR', 'Avg Hrs/Day', 'Total Run Hrs', 'Allocated CAP Value (Fund)',
    'Cap Consumption (FMC)', 'NON-Cap Consumption', 'GET Spend',
    'Total Invoicing', 'Net CAP Balance (Fund - FMC)'
]
ws_fs.append(fs_headers)
for row_i, mc in enumerate(FLEET_ORDER, 2):
    ws_fs.append([
        cohort_by_mc.get(mc, 'Old Fleet'),
        equip_by_mc.get(mc, ''),
        model_by_mc.get(mc, ''),
        mc,
        CUST_NO_MAP.get(mc, ''),
        step_by_mc.get(mc, 5000),
        max_smr_by_mc.get(mc, 0),
        avg_daily_hrs_by_mc.get(mc, 0),
        f"=SUMIFS('Yearwise cap value'!J:J,'Yearwise cap value'!E:E,D{row_i})",
        f"=SUMIFS('Yearwise cap value'!M:M,'Yearwise cap value'!E:E,D{row_i})",
        f"=SUMIFS('Cap Consumption'!H:H,'Cap Consumption'!M:M,D{row_i},'Cap Consumption'!K:K,\"Cap Consumption\")",
        f"=SUMIFS('Cap Consumption'!H:H,'Cap Consumption'!M:M,D{row_i},'Cap Consumption'!K:K,\"NON-Cap Consumption\")",
        f"=SUMIFS('Cap Consumption'!H:H,'Cap Consumption'!M:M,D{row_i},'Cap Consumption'!K:K,\"GET\")",
        f"=K{row_i}+L{row_i}+M{row_i}",
        f"=J{row_i}-K{row_i}",
    ])
    for ci in (6, 7, 9):
        ws_fs.cell(row_i, ci).number_format = '#,##0'
    ws_fs.cell(row_i, 8).number_format = '0.00'
    for ci in range(10, 16):
        ws_fs.cell(row_i, ci).number_format = '#,##0.00'

tot_r = len(FLEET_ORDER) + 2
ws_fs.append([
    'TOTAL (21 UNITS)', '', '', '', '', '', '', '',
    f"=SUM(I2:I{tot_r-1})", f"=SUM(J2:J{tot_r-1})", f"=SUM(K2:K{tot_r-1})",
    f"=SUM(L2:L{tot_r-1})", f"=SUM(M2:M{tot_r-1})", f"=SUM(N2:N{tot_r-1})", f"=SUM(O2:O{tot_r-1})"
])
for c in range(1, len(fs_headers) + 1):
    cell = ws_fs.cell(tot_r, c)
    cell.fill = total_fill
    cell.font = bold_font
    cell.border = thin_border
    if c >= 10:
        cell.number_format = '#,##0.00'
    elif c == 9:
        cell.number_format = '#,##0'
style_header_row(ws_fs, len(fs_headers))
for i, w in enumerate([14, 17, 13, 13, 12, 14, 13, 12, 13, 22, 20, 18, 16, 18, 22], 1):
    ws_fs.column_dimensions[get_column_letter(i)].width = w

# 5D. Equipment Master (21 units)
ws_em = replace_sheet(wb_out, 'Equipment Master', 1)
em_headers = ['Fleet Cohort', 'M/C Sl. No.', 'Machine No (Cust No)', 'Equipment Type', 'Model', 'Slab Step (HMR)', 'Active Months', 'Max END SMR', 'Avg Hrs/Day', 'PO Lines']
ws_em.append(em_headers)
yw_cnt_by_mc = Counter(r['mc'] for r in yw_records)
cc_cnt_by_mc = Counter(r['mc'] for r in cc_records)
for r_i, mc in enumerate(FLEET_ORDER, 2):
    ws_em.append([
        cohort_by_mc.get(mc, 'Old Fleet'), mc, CUST_NO_MAP.get(mc, ''),
        equip_by_mc.get(mc, ''), model_by_mc.get(mc, ''),
        step_by_mc.get(mc, 5000), yw_cnt_by_mc[mc], max_smr_by_mc[mc],
        avg_daily_hrs_by_mc.get(mc, 0), cc_cnt_by_mc[mc]
    ])
    for col_i in (6, 7, 8, 10):
        ws_em.cell(r_i, col_i).number_format = '#,##0'
    ws_em.cell(r_i, 9).number_format = '0.00'
style_header_row(ws_em, len(em_headers))
for i, w in enumerate([13, 14, 19, 17, 13, 15, 14, 13, 12, 11], 1):
    ws_em.column_dimensions[get_column_letter(i)].width = w

# 5E. NEW SHEET: Material Life Master (HMR & Days Life + VMI Reorder Plan)
ws_ml = replace_sheet(wb_out, 'Material Life Master', 2)
ml_headers = [
    'Material (Part No)', 'UMC NO.', 'Product Description', 'Material Category', 'Category', 'Spare Sub-Category',
    'Equipments', 'Life Basis', 'Intervals', 'Avg Life (HMR)', 'Median Life (HMR)',
    'Avg Hrs/Day', 'Avg Life (Days)', 'Active Units', 'Overdue Units', 'Due <=30d',
    'Min Days Left', 'VMI Available', 'Reorder Qty', 'Est. Reorder Cost (INR)', 'VMI Action'
]
ws_ml.append(ml_headers)
for r_i, ml in enumerate(material_life_records, 2):
    ws_ml.append([
        ml['material'], ml['umc_no'], ml['description'], ml['material_category'], ml['category'], ml['sub_category'],
        ', '.join(ml['equipments']), ml['life_basis'], ml['intervals_count'],
        ml['avg_life_hmr'], ml['median_life_hmr'], ml['avg_daily_hrs'],
        ml['avg_life_days'], ml['active_units'], ml['overdue_units'], ml['due30_units'],
        ml['min_days_left'], ml['vmi_avail'], ml['reorder_qty'], ml['reorder_cost'], ml['vmi_action']
    ])
    for ci in (9, 10, 11, 14, 15, 16, 18, 19):
        ws_ml.cell(r_i, ci).number_format = '#,##0'
    for ci in (12, 13, 17):
        ws_ml.cell(r_i, ci).number_format = '0.0'
    ws_ml.cell(r_i, 20).number_format = '#,##0.00'
style_header_row(ws_ml, len(ml_headers))
for i, w in enumerate([18, 14, 40, 26, 18, 22, 22, 17, 10, 14, 15, 11, 14, 11, 12, 10, 12, 12, 11, 18, 15], 1):
    ws_ml.column_dimensions[get_column_letter(i)].width = w

if 'Sheet' in wb_out.sheetnames and wb_out['Sheet'].max_row <= 1:
    del wb_out['Sheet']

try:
    wb_out.save(MOD_PATH)
    print(f"\nSuccessfully updated and saved {MOD_PATH}")
except PermissionError:
    print(f"\nNOTE: {MOD_PATH} is currently open in Excel; skipped Excel overwrite and regenerating dashboard_data.js.")

# ==================== 6. EXPORT data/dashboard_data.js ====================
fleet_meta_js = []
for mc in FLEET_ORDER:
    fleet_meta_js.append({
        'mc': mc,
        'model': model_by_mc.get(mc, ''),
        'equipment': equip_by_mc.get(mc, ''),
        'cust_no': CUST_NO_MAP.get(mc, ''),
        'fleet_cohort': cohort_by_mc.get(mc, 'Old Fleet'),
        'slab_step': step_by_mc.get(mc, 5000),
        'max_smr': round(max_smr_by_mc.get(mc, 0), 2),
        'avg_daily_hrs': avg_daily_hrs_by_mc.get(mc, 0),
    })

yw_js = [{
    'fleet_cohort': r['fleet_cohort'],
    'division': r['division'],
    'department': r['department'],
    'section': r['section'],
    'equipment': r['equipment'],
    'model': r['model'],
    'mc': r['mc'],
    'cust_no': r['cust_no'],
    'month': r['month'],
    'year': r['year'],
    'year_raw': r['year_raw'],
    'start_smr': round(r['start_smr'], 2),
    'end_smr': round(r['end_smr'], 2),
    'run_hrs': round(r['run_hrs'], 2),
    'cost_hr': r['cost_hr'],
    'cost_hr_num': r['cost_hr_num'],
    'parity': round(r['parity'], 4),
    'cap_value': round(r['cap_value'], 2),
    'slab': r['slab'],
    'hmr_interval': r['hmr_interval'],
    'slab_step': r['slab_step'],
} for r in yw_records]

cc_js = [{
    'fleet_cohort': r['fleet_cohort'],
    'sl_no': r['sl_no'],
    'po_no': r['po_no'],
    'inv_no': r['inv_no'],
    'inv_date': r['inv_date'],
    'material': r['material'],
    'umc_no': r['umc_no'],
    'description': r['description'],
    'qty': round(r['qty'], 2),
    'total_consumption': round(r['total_consumption'], 2),
    'tax_amt': round(r['tax_amt'], 2),
    'invoice_sale_value': round(r['invoice_sale_value'], 2),
    'category': r['category'],
    'spare_category': r['spare_category'],
    'sub_category': r['sub_category'],
    'sub_category_source': r['sub_category_source'],
    'material_category': r['material_category'],
    'recorded_hmr': r['recorded_hmr'],
    'effective_hmr': r['effective_hmr'],
    'hmr_source': r['hmr_source'],
    'model': r['model'],
    'mc': r['mc'],
    'cust_no': r['cust_no'],
    'equipment': r['equipment'],
    'year': r['year'],
    'slab': r['slab'],
    'hmr_interval': r['hmr_interval'],
    'availability': r['availability'],
    'vmi_status': round(r['vmi_status'], 2) if r['vmi_status'] is not None else None,
} for r in cc_records]

payload = {
    'fleetMeta': fleet_meta_js,
    'yearwiseCapValue': yw_js,
    'capConsumption': cc_js,
    'materialLife': material_life_records,
    'slab5AllDumper': slab5_all_dumper_js,
    'capConsumptionSlab5': cap_cons_slab5_js,
}

js_content = "window.RECON_DATA = " + json.dumps(payload, separators=(',', ':'), ensure_ascii=False) + ";\n"
with open(JS_OUT_PATH, 'w', encoding='utf-8') as f:
    f.write(js_content)

print(f"Successfully wrote {JS_OUT_PATH} ({len(js_content):,} bytes)")
