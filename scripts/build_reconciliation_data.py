import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
import os
import shutil
import math
import json
import re
from datetime import datetime
from collections import defaultdict, Counter

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW_DIR = os.path.join(BASE, "data", "raw")
PROCESSED_DIR = os.path.join(BASE, "data", "processed")
os.makedirs(RAW_DIR, exist_ok=True)
os.makedirs(PROCESSED_DIR, exist_ok=True)

SRC_PATH = os.path.join(RAW_DIR, "Final Fund Vs Invoicing -Komatsu Old fleet- KIM_31.10.2026_LT.xlsx")
MOD_PATH = os.path.join(PROCESSED_DIR, "Modified Dashboard.xlsx")
JS_OUT_PATH = os.path.join(BASE, "data", "dashboard_data.js")

# ==================== MASTER FLEET METADATA ====================
# Contractual HMR slab step per equipment model (from Fund backup calculation rate table)
MODEL_META = {
    'HD785-7':   {'equipment': 'DUMPER',          'slab_step': 5000},
    'WA900-3E0': {'equipment': 'WHEEL LOADER',    'slab_step': 5000},
    'WD600-3':   {'equipment': 'WHEEL DOZER',     'slab_step': 3500},
    'D275A-5R':  {'equipment': 'TRACK DOZER',     'slab_step': 3000},
    'GD825A-2':  {'equipment': 'GRADER',          'slab_step': 3000},
    'HD465-7E0': {'equipment': 'WATER SPRINKLER', 'slab_step': 3000},
}

FLEET_ORDER = [
    'N10706', 'N10710', 'N10711', 'N10712',  # DUMPER (HD785-7)
    '45086', '45087', '45088',                # TRACK DOZER (D275A-5R)
    '60242', '60243',                         # WHEEL LOADER (WA900-3E0)
    '50407',                                  # WHEEL DOZER (WD600-3)
    '12974',                                  # GRADER (GD825A-2)
    'N10285', 'N10286',                       # WATER SPRINKLER (HD465-7E0)
]

CUST_NO_MAP = {
    'N10706': 'O-2K027', 'N10710': 'O-2K028', 'N10711': 'O-2K029', 'N10712': 'O-2K030',
    '12974':  'G-2K003',
    '45086':  'T-2K003', '45087':  'T-2K004', '45088':  'T-2K005',
    '50407':  'WD-2K001',
    'N10285': 'WS T2K01', 'N10286': 'WS-2K02',
    '60242':  'WL-2K003', '60243':  'WL-2K004',
}

def norm_year(y_raw):
    if not y_raw:
        return ''
    m = re.search(r'(\d+)', str(y_raw))
    return f"YEAR {int(m.group(1))}" if m else str(y_raw).strip()

def date_to_operating_year(dt):
    """Contractual operating year: Oct 2015 - Sep 2016 = YEAR 1, etc."""
    if not dt:
        return ''
    yr_num = (dt.year - 2015) + (1 if dt.month >= 10 else 0)
    if yr_num < 1:
        yr_num = 1
    return f"YEAR {yr_num}"

def smr_to_slab(end_smr, step):
    """Compute (slab_label, hmr_interval_label) from END SMR and contractual step."""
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

def map_remarks_to_category(rem):
    s = str(rem or '').strip().upper()
    if s == 'FMC':
        return 'Cap Consumption'
    if s == 'NON-FMC':
        return 'NON-Cap Consumption'
    if s == 'GET':
        return 'GET'
    return s or 'NON-Cap Consumption'

# ==================== 1. READ EXISTING MODIFIED DASHBOARD (FOR VMI LOOKUP & SLAB 5 SHEETS) ====================
wb_old = openpyxl.load_workbook(MOD_PATH, data_only=True)
mat_avail_lookup = {}
ws_old_cc = wb_old['Cap Consumption']
for r in ws_old_cc.iter_rows(min_row=2, values_only=True):
    if not any(r):
        continue
    mat = str(r[4]).strip() if r[4] is not None else ''
    av = r[16]
    if mat and av is not None:
        try:
            mat_avail_lookup[mat] = int(float(str(av).strip()))
        except ValueError:
            pass
print(f"Loaded {len(mat_avail_lookup)} Material->Availability VMI mappings from original Modified Dashboard.xlsx")

# Also extract Slab 5 sheets for dashboard_data.js continuity
slab5_all_dumper_js = []
if 'Slab 5 all dumper' in wb_old.sheetnames:
    ws_s5 = wb_old['Slab 5 all dumper']
    cur_m, cur_y = None, None
    for r in ws_s5.iter_rows(min_row=2, values_only=True):
        if not any(r): continue
        if r[0] is not None: cur_m = r[0]
        if r[1] is not None: cur_y = r[1]
        if r[3] is None: continue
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

cap_cons_slab5_js = []
if 'Cap Consumption Slab 5 ' in wb_old.sheetnames:
    ws_cs5 = wb_old['Cap Consumption Slab 5 ']
    for r in ws_cs5.iter_rows(min_row=2, values_only=True):
        if not any(r): continue
        if r[18] is None and r[13] is None: continue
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

# ==================== 2. EXTRACT FROM SOURCE WORKBOOK ====================
wb_src = openpyxl.load_workbook(SRC_PATH, data_only=True, read_only=True)

# 2A. Fund backup calculation -> Yearwise cap value
ws_fb = wb_src['Fund backup calculation']
yw_records = []
cur_month = None
cur_year_raw = None

for r_idx, row in enumerate(ws_fb.iter_rows(min_row=2, max_col=10, values_only=True), 2):
    m_val, y_val, model, slno, start_smr, end_smr, run_hrs, cost_hr, parity, fund_eq = row
    if m_val is not None:
        cur_month = m_val
    if y_val is not None:
        cur_year_raw = y_val
    if slno is None or model is None:
        continue

    mc = str(slno).strip()
    mod = str(model).strip()
    # Skip empty future placeholder rows (Nov/Dec 2026 where SMR is None and run_hrs=0 and fund=0)
    if start_smr is None and end_smr is None and (run_hrs in (None, 0)) and (fund_eq in (None, 0)):
        continue

    meta = MODEL_META[mod]
    step = meta['slab_step']
    slab, hmr_interval = smr_to_slab(end_smr, step)
    yr_clean = norm_year(cur_year_raw)

    yw_records.append({
        'division': 'Raw Material',
        'department': 'OMQ',
        'section': 'KIM EQUIPMENT MAINTENANCE',
        'equipment': meta['equipment'],
        'model': mod,
        'mc': mc,
        'cust_no': CUST_NO_MAP.get(mc, ''),
        'month_dt': cur_month,
        'month': cur_month.strftime('%Y-%m-%d') if isinstance(cur_month, datetime) else '',
        'year': yr_clean,
        'year_raw': str(cur_year_raw).strip(),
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

# Sort Yearwise records cleanly by fleet order then month
fleet_rank = {mc: i for i, mc in enumerate(FLEET_ORDER)}
yw_records.sort(key=lambda r: (fleet_rank.get(r['mc'], 999), r['month_dt'] or datetime(1900, 1, 1)))

# Build (mc, year_int, month_int) -> (year_clean, slab, hmr_interval, equipment, model) lookup
mc_ym_lookup = {}
mc_latest_lookup = {}
for r in yw_records:
    dt = r['month_dt']
    if dt:
        key = (r['mc'], dt.year, dt.month)
        mc_ym_lookup[key] = (r['year'], r['slab'], r['hmr_interval'], r['equipment'], r['model'])
        mc_latest_lookup[r['mc']] = (r['year'], r['slab'], r['hmr_interval'], r['equipment'], r['model'])

print(f"Extracted {len(yw_records)} active Yearwise cap value rows across {len(set(r['mc'] for r in yw_records))} machines")
print(f"Total CAP Value: {sum(r['cap_value'] for r in yw_records):,.2f}")

# 2B. Spares Consumption -> Cap Consumption
ws_sc = wb_src['Spares Consumption']
raw_sc = []
inv_to_date = {}
for idx, r in enumerate(ws_sc.iter_rows(min_row=2, max_col=16, values_only=True), 2):
    # Skip subtotal row (all identifier cols empty)
    if r[0] is None and r[4] is None and r[12] is None:
        continue
    dt = parse_dt(r[3])
    inv_no = str(r[2]).strip() if r[2] is not None else ''
    if inv_no and dt:
        inv_to_date[inv_no] = dt
    raw_sc.append((idx, r, dt))

cc_records = []
missing_date_resolved = 0
missing_date_fallback = 0

for idx, r, dt in raw_sc:
    sl_no = r[0]
    po_no = r[1]
    inv_no = r[2]
    mat = str(r[4]).strip() if r[4] is not None else ''
    desc = str(r[5]).strip() if r[5] is not None else ''
    qty = float(r[6] or 0) if isinstance(r[6], (int, float)) else 0.0
    amt_wo_tax = float(r[7] or 0) if isinstance(r[7], (int, float)) else 0.0
    tax_amt = float(r[8] or 0) if isinstance(r[8], (int, float)) else 0.0
    sale_val = float(r[9] or 0) if isinstance(r[9], (int, float)) else 0.0
    remarks = str(r[10]).strip() if r[10] is not None else ''
    model = str(r[11]).strip() if r[11] is not None else ''
    mc = str(r[12]).strip() if r[12] is not None else ''
    src_hmr = r[15]

    category = map_remarks_to_category(remarks)

    # Resolve missing invoice date from same invoice number if available
    inv_str = str(inv_no).strip() if inv_no is not None else ''
    effective_dt = dt
    if effective_dt is None and inv_str in inv_to_date:
        effective_dt = inv_to_date[inv_str]
        missing_date_resolved += 1

    # Determine Equipment, Year, Slab, HMR Interval
    meta = MODEL_META.get(model)
    equipment = meta['equipment'] if meta else 'OTHER'
    step = meta['slab_step'] if meta else None

    year_val = ''
    slab_val = 'Unassigned'
    hmr_int = 'N/A'

    if effective_dt is not None and (mc, effective_dt.year, effective_dt.month) in mc_ym_lookup:
        year_val, slab_val, hmr_int, equipment, _ = mc_ym_lookup[(mc, effective_dt.year, effective_dt.month)]
    elif effective_dt is not None:
        year_val = date_to_operating_year(effective_dt)
        if src_hmr is not None and isinstance(src_hmr, (int, float)) and step:
            slab_val, hmr_int = smr_to_slab(src_hmr, step)
    else:
        # Missing date (PO 2100421667 / Inv 307027954, Sl No 144-147 -> early 2016 YEAR 1 SLAB 1)
        missing_date_fallback += 1
        year_val = 'YEAR 1'
        if step:
            slab_val, hmr_int = smr_to_slab(1000, step)
        else:
            slab_val, hmr_int = 'SLAB 1', '0-3,000'

    avail = mat_avail_lookup.get(mat, None)
    vmi_status = (avail - qty) if avail is not None else None

    cc_records.append({
        'sl_no': sl_no,
        'po_no': str(po_no).strip() if po_no is not None else '',
        'po_no_raw': po_no,
        'inv_no': inv_str,
        'inv_no_raw': inv_no,
        'inv_dt': effective_dt,
        'inv_date': effective_dt.strftime('%Y-%m-%d') if effective_dt else '',
        'material': mat,
        'description': desc,
        'qty': qty,
        'total_consumption': amt_wo_tax,
        'tax_amt': tax_amt,
        'invoice_sale_value': sale_val,
        'category': category,
        'remarks': remarks,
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

wb_src.close()

print(f"Extracted {len(cc_records)} Cap Consumption rows (resolved {missing_date_resolved} missing dates via invoice no, {missing_date_fallback} fallback to YEAR 1/SLAB 1)")
by_cat = defaultdict(float)
for r in cc_records:
    by_cat[r['category']] += r['total_consumption']
for k, v in sorted(by_cat.items()):
    print(f"  Category {k:22s}: {v:16,.2f}")
print(f"  Grand Total Spend      : {sum(by_cat.values()):16,.2f}")

# ==================== 3. WRITE UPDATED MODIFIED DASHBOARD.XLSX ====================
wb_out = openpyxl.load_workbook(MOD_PATH)

# Styling definitions
header_fill = PatternFill(start_color="0D238A", end_color="0D238A", fill_type="solid")
header_font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
sub_fill = PatternFill(start_color="E8F0FE", end_color="E8F0FE", fill_type="solid")
total_fill = PatternFill(start_color="D9E2F3", end_color="D9E2F3", fill_type="solid")
bold_font = Font(name="Calibri", size=10, bold=True, color="0F172A")
body_font = Font(name="Calibri", size=10, color="1E293B")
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

# 3A. Rebuild 'Yearwise cap value'
idx_yw = wb_out.sheetnames.index('Yearwise cap value')
del wb_out['Yearwise cap value']
ws_yw = wb_out.create_sheet('Yearwise cap value', idx_yw)

yw_headers = [
    'DIVISION', 'DEPARTMENT', 'SECTION', 'EQUIPMENTS', 'M/C    SL. NO.',
    'MONTH', 'YEAR', 'START SMR', 'END SMR', 'RUN HRS', 'COST /HR',
    'PARITY FACTOR', 'CAP VALUE', 'SLAB', 'HMR Interval', 'MODEL', 'MACHINE NO'
]
ws_yw.append(yw_headers)

for r in yw_records:
    ws_yw.append([
        r['division'], r['department'], r['section'], r['equipment'], r['mc'],
        r['month_dt'], r['year'], r['start_smr'], r['end_smr'], r['run_hrs'],
        r['cost_hr_raw'], r['parity'], r['cap_value'], r['slab'], r['hmr_interval'], r['model'], r['cust_no']
    ])

# Format Yearwise cap value columns
for row_i in range(2, ws_yw.max_row + 1):
    ws_yw.cell(row_i, 6).number_format = 'mmm-yyyy'
    ws_yw.cell(row_i, 8).number_format = '#,##0'
    ws_yw.cell(row_i, 9).number_format = '#,##0'
    ws_yw.cell(row_i, 10).number_format = '#,##0'
    ws_yw.cell(row_i, 12).number_format = '0.00'
    ws_yw.cell(row_i, 13).number_format = '#,##0.00'

style_header_row(ws_yw, len(yw_headers))
yw_widths = [15, 13, 28, 18, 15, 13, 10, 12, 12, 10, 15, 14, 16, 10, 15, 13, 13]
for i, w in enumerate(yw_widths, 1):
    ws_yw.column_dimensions[get_column_letter(i)].width = w

# Remove empty 'Sheet1' if present and blank
if 'Sheet1' in wb_out.sheetnames:
    ws_s1 = wb_out['Sheet1']
    if ws_s1.max_row <= 1 and ws_s1.cell(1, 1).value is None:
        del wb_out['Sheet1']

# 3B. Rebuild 'Cap Consumption'
idx_cc = wb_out.sheetnames.index('Cap Consumption')
del wb_out['Cap Consumption']
ws_cc = wb_out.create_sheet('Cap Consumption', idx_cc)

cc_headers = [
    'Sl No', 'TSL PO NO.', 'Excise Invoice No', 'Excise Invoice Date',
    'Material', 'Product Description', 'QTY', 'Total Cap Consumption',
    '      Tax Amt.', 'Invoice Sale Value', 'Category', 'MODEL', 'M/C SLNO',
    'YEAR', 'SLAB', 'HMR Interval', 'Availability', 'VMI STOCK STATUS', 'EQUIPMENTS', 'MACHINE NO'
]
ws_cc.append(cc_headers)

for r_i, r in enumerate(cc_records, 2):
    vmi_formula = f"=Q{r_i}-G{r_i}" if r['availability'] is not None else None
    ws_cc.append([
        r['sl_no'], r['po_no_raw'], r['inv_no_raw'], r['inv_dt'],
        r['material'], r['description'], r['qty'], r['total_consumption'],
        r['tax_amt'], r['invoice_sale_value'], r['category'], r['model'], r['mc'],
        r['year'], r['slab'], r['hmr_interval'], r['availability'], vmi_formula, r['equipment'], r['cust_no']
    ])

for row_i in range(2, ws_cc.max_row + 1):
    ws_cc.cell(row_i, 4).number_format = 'dd-mmm-yyyy'
    ws_cc.cell(row_i, 7).number_format = '#,##0'
    ws_cc.cell(row_i, 8).number_format = '#,##0.00'
    ws_cc.cell(row_i, 9).number_format = '#,##0.00'
    ws_cc.cell(row_i, 10).number_format = '#,##0.00'

style_header_row(ws_cc, len(cc_headers))
cc_widths = [9, 18, 16, 15, 18, 42, 8, 18, 14, 18, 20, 14, 12, 10, 11, 15, 12, 16, 18, 13]
for i, w in enumerate(cc_widths, 1):
    ws_cc.column_dimensions[get_column_letter(i)].width = w

# 3C. Create / Refresh 'Fleet Summary' sheet with live Excel SUMIFS formulas
if 'Fleet Summary' in wb_out.sheetnames:
    del wb_out['Fleet Summary']
ws_fs = wb_out.create_sheet('Fleet Summary', 0)

fs_headers = [
    'Equipment Type', 'Model', 'M/C Sl. No.', 'Cust No', 'Slab Step (HMR)',
    'Max END SMR', 'Total Run Hrs', 'Allocated CAP Value (Fund)',
    'Cap Consumption (FMC)', 'NON-Cap Consumption', 'GET Spend',
    'Total Invoicing', 'Net CAP Balance (Fund - FMC)'
]
ws_fs.append(fs_headers)

max_smr_by_mc = defaultdict(float)
model_by_mc = {}
equip_by_mc = {}
step_by_mc = {}
for r in yw_records:
    mc = r['mc']
    if r['end_smr'] > max_smr_by_mc[mc]:
        max_smr_by_mc[mc] = r['end_smr']
    model_by_mc[mc] = r['model']
    equip_by_mc[mc] = r['equipment']
    step_by_mc[mc] = r['slab_step']

last_yw_row = ws_yw.max_row
last_cc_row = ws_cc.max_row

for r_i, mc in enumerate(FLEET_ORDER, 2):
    ws_fs.append([
        equip_by_mc[mc],
        model_by_mc[mc],
        mc,
        CUST_NO_MAP.get(mc, ''),
        step_by_mc[mc],
        max_smr_by_mc[mc],
        f"=SUMIFS('Yearwise cap value'!$J$2:$J${last_yw_row},'Yearwise cap value'!$E$2:$E${last_yw_row},C{r_i})",
        f"=SUMIFS('Yearwise cap value'!$M$2:$M${last_yw_row},'Yearwise cap value'!$E$2:$E${last_yw_row},C{r_i})",
        f"=SUMIFS('Cap Consumption'!$H$2:$H${last_cc_row},'Cap Consumption'!$M$2:$M${last_cc_row},C{r_i},'Cap Consumption'!$K$2:$K${last_cc_row},\"Cap Consumption\")",
        f"=SUMIFS('Cap Consumption'!$H$2:$H${last_cc_row},'Cap Consumption'!$M$2:$M${last_cc_row},C{r_i},'Cap Consumption'!$K$2:$K${last_cc_row},\"NON-Cap Consumption\")",
        f"=SUMIFS('Cap Consumption'!$H$2:$H${last_cc_row},'Cap Consumption'!$M$2:$M${last_cc_row},C{r_i},'Cap Consumption'!$K$2:$K${last_cc_row},\"GET\")",
        f"=SUM(I{r_i}:K{r_i})",
        f"=H{r_i}-I{r_i}",
    ])
    for col_i in (5, 6, 7):
        ws_fs.cell(r_i, col_i).number_format = '#,##0'
    for col_i in range(8, 14):
        ws_fs.cell(r_i, col_i).number_format = '#,##0.00'

# Non-fleet / Other items row (45309, Reclaimer, Excavator, -)
other_row = len(FLEET_ORDER) + 2
ws_fs.append([
    'OTHER / NON-FLEET', '45309 / Reclaimer / Excavator / Impr.', 'NON-FLEET', '-', '-', 0, 0, 0,
    f"=SUMIFS('Cap Consumption'!$H$2:$H${last_cc_row},'Cap Consumption'!$K$2:$K${last_cc_row},\"Cap Consumption\")-SUM(I2:I{other_row-1})",
    f"=SUMIFS('Cap Consumption'!$H$2:$H${last_cc_row},'Cap Consumption'!$K$2:$K${last_cc_row},\"NON-Cap Consumption\")-SUM(J2:J{other_row-1})",
    f"=SUMIFS('Cap Consumption'!$H$2:$H${last_cc_row},'Cap Consumption'!$K$2:$K${last_cc_row},\"GET\")-SUM(K2:K{other_row-1})",
    f"=SUM(I{other_row}:K{other_row})",
    f"=H{other_row}-I{other_row}",
])
for col_i in range(8, 14):
    ws_fs.cell(other_row, col_i).number_format = '#,##0.00'

# Grand Total row
tot_row = other_row + 1
ws_fs.append([
    'GRAND TOTAL', 'All KIM Fleet', f'{len(FLEET_ORDER)} Units + Other', '', '', '',
    f"=SUM(G2:G{other_row})",
    f"=SUM(H2:H{other_row})",
    f"=SUM(I2:I{other_row})",
    f"=SUM(J2:J{other_row})",
    f"=SUM(K2:K{other_row})",
    f"=SUM(L2:L{other_row})",
    f"=SUM(M2:M{other_row})",
])
for col_i in range(1, 14):
    c = ws_fs.cell(tot_row, col_i)
    c.fill = total_fill
    c.font = bold_font
    c.border = thin_border
    if col_i == 7:
        c.number_format = '#,##0'
    elif col_i >= 8:
        c.number_format = '#,##0.00'

style_header_row(ws_fs, len(fs_headers))
fs_widths = [20, 34, 14, 12, 16, 14, 14, 24, 22, 20, 18, 20, 26]
for i, w in enumerate(fs_widths, 1):
    ws_fs.column_dimensions[get_column_letter(i)].width = w

# 3D. Create / Refresh 'Equipment Master' lookup sheet (links Equipment Type <-> Model <-> M/C Sl. No. <-> Machine No)
if 'Equipment Master' in wb_out.sheetnames:
    del wb_out['Equipment Master']
ws_em = wb_out.create_sheet('Equipment Master', 1)
em_headers = ['M/C Sl. No.', 'Machine No (Cust No)', 'Equipment Type', 'Model', 'Slab Step (HMR)', 'Active Months', 'Max END SMR', 'PO Lines']
ws_em.append(em_headers)
yw_cnt_by_mc = Counter(r['mc'] for r in yw_records)
cc_cnt_by_mc = Counter(r['mc'] for r in cc_records)
for r_i, mc in enumerate(FLEET_ORDER, 2):
    ws_em.append([
        mc, CUST_NO_MAP.get(mc, ''), equip_by_mc[mc], model_by_mc[mc],
        step_by_mc[mc], yw_cnt_by_mc[mc], max_smr_by_mc[mc], cc_cnt_by_mc[mc]
    ])
    for col_i in (5, 6, 7, 8):
        ws_em.cell(r_i, col_i).number_format = '#,##0'
style_header_row(ws_em, len(em_headers))
for i, w in enumerate([15, 20, 18, 14, 16, 15, 14, 12], 1):
    ws_em.column_dimensions[get_column_letter(i)].width = w

try:
    wb_out.save(MOD_PATH)
    print(f"\nSuccessfully updated and saved {MOD_PATH}")
except PermissionError:
    print(f"\nNOTE: {MOD_PATH} is currently open in Excel (locked); skipping Excel overwrite and continuing to regenerate dashboard_data.js.")

# ==================== 4. EXPORT dashboard_data.js ====================
fleet_meta_js = []
for mc in FLEET_ORDER:
    fleet_meta_js.append({
        'mc': mc,
        'model': model_by_mc[mc],
        'equipment': equip_by_mc[mc],
        'cust_no': CUST_NO_MAP.get(mc, ''),
        'slab_step': step_by_mc[mc],
        'max_smr': round(max_smr_by_mc[mc], 2),
    })

yw_js = [{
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
    'sl_no': r['sl_no'],
    'po_no': r['po_no'],
    'inv_no': r['inv_no'],
    'inv_date': r['inv_date'],
    'material': r['material'],
    'description': r['description'],
    'qty': round(r['qty'], 2),
    'total_consumption': round(r['total_consumption'], 2),
    'tax_amt': round(r['tax_amt'], 2),
    'invoice_sale_value': round(r['invoice_sale_value'], 2),
    'category': r['category'],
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
    'slab5AllDumper': slab5_all_dumper_js,
    'capConsumptionSlab5': cap_cons_slab5_js,
}

with open(JS_OUT_PATH, 'w', encoding='utf-8') as f:
    f.write("window.RECON_DATA = " + json.dumps(payload, separators=(',', ':')) + ";\n")

print(f"Successfully wrote {JS_OUT_PATH} ({os.path.getsize(JS_OUT_PATH):,} bytes)")
