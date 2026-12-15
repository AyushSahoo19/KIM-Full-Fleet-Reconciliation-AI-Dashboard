// ============================================================================
// KIM FLEET-WISE MATERIAL CONSUMPTION, FREQUENCY SIDE PANEL & SLAB BREAKDOWN
// - Section A: Fleet-Wise Material Consumption, PO Frequency & Spend Overview
// - Section B: Most Ordered & High-Consumed Materials Fleet-Wise (Dual Charts + Ledger)
// - Section C: Dedicated Slab-Wise Analysis for Each Fleet + Slab Material Breakdown
// - Slide-Over Side Panel: Fleet Material Deep-Dive (All Materials, PO Freq, Qty,
//   Avg Life Days/HMR Bar Graph, High Consumed Bar Graph, Multi-Filters & CSV)
// ============================================================================

(function () {
  const FLEET_ORDER = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
  const FLEET_COLORS = {
    'DUMPER':          { bg: 'rgba(29, 111, 242, 0.86)', border: '#1d6ff2', short: 'DUM' },
    'TRACK DOZER':     { bg: 'rgba(245, 158, 11, 0.86)', border: '#d97706', short: 'DOZ' },
    'WHEEL LOADER':    { bg: 'rgba(16, 185, 129, 0.86)', border: '#059669', short: 'LDR' },
    'WHEEL DOZER':     { bg: 'rgba(139, 92, 246, 0.86)', border: '#7c3aed', short: 'W.DOZ' },
    'GRADER':          { bg: 'rgba(239, 68, 68, 0.84)',  border: '#dc2626', short: 'GRD' },
    'WATER SPRINKLER': { bg: 'rgba(6, 182, 212, 0.84)',  border: '#0891b2', short: 'SPR' }
  };

  const fcState = {
    initialized: false,
    currencyMode: 'M',
    darkMode: false,
    dashCohort: 'ALL',
    dashEquipment: 'ALL',
    dashMc: 'ALL',
    dashYear: 'ALL',
    dashSlab: 'ALL',
    dashCategory: 'ALL',
    // Tab-local top filters
    fleet: 'ALL',
    cohort: 'ALL',
    spendCat: 'ALL',
    matCat: 'ALL',
    slab: 'ALL',
    year: 'ALL',
    sortBy: 'spend_desc',
    search: '',
    // Section A & B modes
    fleetMetric: 'spend',      // 'spend' | 'freq' | 'qty' | 'per_unit'
    freqMode: 'freq',          // 'freq' | 'qty'
    // Section C: Slab-wise fleet & material breakdown
    slabFleet: 'ALL',
    slabChartMode: 'stacked',  // 'stacked' | 'compare' | 'freq'
    pickedSlab: 'ALL',         // 'ALL' | 'SLAB 1'..'SLAB 9'
    smMatCat: 'ALL',
    smSpendCat: 'ALL',
    smMetric: 'spend',         // 'spend' | 'freq' | 'qty'
    smSearch: '',
    // Slide-over Fleet Side Panel (Drawer)
    drOpen: false,
    drFleet: 'DUMPER',
    drUnit: 'days',            // 'days' | 'hmr'
    drCohort: 'ALL',
    drMc: 'ALL',
    drSpendCat: 'ALL',
    drMatCat: 'ALL',
    drSlab: 'ALL',
    drSort: 'spend_desc',
    drSearch: '',
    drMetric1: 'freq',         // 'freq' | 'spend' | 'qty'
    drLifeSort: 'spend',       // 'spend' | 'short' | 'long'
    // Export caches & Chart instances
    lastMainMats: [],
    lastSlabMats: [],
    lastDrMats: [],
    lifeMap: null,
    charts: {}
  };

  function getData() {
    return window.RECON_DATA || { fleetMeta: [], yearwiseCapValue: [], capConsumption: [], materialLife: [] };
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtCur(val) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (fcState.currencyMode === 'INR') {
      if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + ' Cr';
      if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + ' L';
      return sign + '₹' + abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }
    if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '₹' + abs.toFixed(0);
  }

  function fmtNum(val, dec = 0) {
    return (Number(val) || 0).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function gridColor() {
    return fcState.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  }

  function slabNum(s) {
    const m = String(s || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function yearNum(y) {
    const m = String(y || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function getLifeMap() {
    if (fcState.lifeMap) return fcState.lifeMap;
    const map = {};
    (getData().materialLife || []).forEach(item => {
      map[item.material] = item;
    });
    fcState.lifeMap = map;
    return map;
  }

  function getMaterialFleetLife(material, fleetScope, mcScope) {
    const ml = getLifeMap()[material];
    if (!ml) return { avgDays: 0, avgHmr: 0, basis: '—' };

    const mcs = (ml.machines || []).filter(m => {
      if (fleetScope && fleetScope !== 'ALL' && m.equipment !== fleetScope) return false;
      if (mcScope && mcScope !== 'ALL' && m.mc !== mcScope) return false;
      return true;
    });

    if (mcs.length) {
      let wSum = 0, wCnt = 0, dSum = 0, dCnt = 0;
      mcs.forEach(m => {
        if (m.daily_hrs > 0) { dSum += m.daily_hrs; dCnt++; }
        if (m.mc_avg_hmr > 0 && m.mc_intervals > 0) {
          wSum += m.mc_avg_hmr * m.mc_intervals;
          wCnt += m.mc_intervals;
        }
      });
      const avgHmr = wCnt > 0 ? (wSum / wCnt) : (Number(ml.avg_life_hmr) || 0);
      const daily = dCnt > 0 ? (dSum / dCnt) : (Number(ml.avg_daily_hrs) || 8.5);
      const avgDays = daily > 0 ? (avgHmr / daily) : (Number(ml.avg_life_days) || 0);
      return { avgDays, avgHmr, basis: ml.life_basis || 'Est.' };
    }

    return {
      avgDays: Number(ml.avg_life_days) || 0,
      avgHmr: Number(ml.avg_life_hmr) || 0,
      basis: ml.life_basis || 'Est.'
    };
  }

  function downloadCsv(filename, headers, rows) {
    const csv = [
      headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
      ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function aggregateMaterials(lines, fleetScope, mcScope) {
    const map = {};
    lines.forEach(r => {
      const key = r.material || 'UNKNOWN';
      if (!map[key]) {
        map[key] = {
          material: key,
          description: r.description || key,
          matCat: r.material_category || 'General & Other Spares',
          subCat: r.sub_category || '',
          spendCats: {},
          fleets: new Set(),
          mcs: new Set(),
          slabs: new Set(),
          freq: 0,
          qty: 0,
          spend: 0,
          fmcSpend: 0,
          nonCapSpend: 0,
          getSpend: 0
        };
      }
      const g = map[key];
      g.freq += 1;
      g.qty += Number(r.qty) || 0;
      const amt = Number(r.total_consumption) || 0;
      g.spend += amt;
      if (r.category === 'Cap Consumption') g.fmcSpend += amt;
      else if (r.category === 'NON-Cap Consumption') g.nonCapSpend += amt;
      else if (r.category === 'GET') g.getSpend += amt;
      g.spendCats[r.category] = (g.spendCats[r.category] || 0) + amt;
      if (r.equipment && r.equipment !== 'OTHER') g.fleets.add(r.equipment);
      if (r.mc) g.mcs.add(r.mc);
      if (r.slab && r.slab !== 'Unassigned') g.slabs.add(r.slab);
    });

    return Object.values(map).map(g => {
      const life = getMaterialFleetLife(g.material, fleetScope, mcScope);
      const primarySpendCat = Object.entries(g.spendCats).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Cap Consumption';
      const fleetsArr = FLEET_ORDER.filter(eq => g.fleets.has(eq));
      const slabsArr = Array.from(g.slabs).sort((a, b) => slabNum(a) - slabNum(b));
      return {
        ...g,
        primarySpendCat,
        fleetsArr,
        slabsArr,
        unitCount: g.mcs.size,
        avgDays: life.avgDays,
        avgHmr: life.avgHmr,
        lifeBasis: life.basis
      };
    });
  }

  function populateDropdownsOnce() {
    const cc = getData().capConsumption || [];
    const matCats = {};
    const slabs = new Set();
    const years = new Set();
    cc.forEach(r => {
      const mc = r.material_category || 'General & Other Spares';
      matCats[mc] = (matCats[mc] || 0) + 1;
      if (r.slab && r.slab !== 'Unassigned') slabs.add(r.slab);
      if (r.year) years.add(r.year);
    });

    const sortedCats = Object.entries(matCats).sort((a, b) => b[1] - a[1]);
    const catOpts = `<option value="ALL">All 12 Material Categories</option>` +
      sortedCats.map(([c, n]) => `<option value="${esc(c)}">${esc(c)} (${n} POs)</option>`).join('');
    ['fcMatCatFilter', 'fcSmCatFilter', 'fcDrMatCat'].forEach(id => {
      const el = document.getElementById(id);
      if (el && el.options.length <= 1) el.innerHTML = catOpts;
    });

    const sortedSlabs = Array.from(slabs).sort((a, b) => slabNum(a) - slabNum(b));
    const slabOpts = `<option value="ALL">All Slabs (${sortedSlabs[0] || 'SLAB 1'}–${sortedSlabs[sortedSlabs.length - 1] || 'SLAB 9'})</option>` +
      sortedSlabs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    ['fcSlabFilter', 'fcDrSlab'].forEach(id => {
      const el = document.getElementById(id);
      if (el && el.options.length <= 1) el.innerHTML = slabOpts;
    });

    const sortedYears = Array.from(years).sort((a, b) => yearNum(a) - yearNum(b));
    const yrEl = document.getElementById('fcYearFilter');
    if (yrEl && yrEl.options.length <= 1) {
      yrEl.innerHTML = `<option value="ALL">All Years (${sortedYears[0] || 'YEAR 1'}–${sortedYears[sortedYears.length - 1] || 'YEAR 12'})</option>` +
        sortedYears.map(y => `<option value="${esc(y)}">${esc(y)}</option>`).join('');
    }
  }

  function initControlsOnce() {
    if (fcState.initialized) return;
    fcState.initialized = true;
    populateDropdownsOnce();

    const bindSel = (id, key, cb) => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        fcState[key] = e.target.value;
        if (cb) cb(e.target.value);
        else render();
      });
    };

    bindSel('fcFleetFilter', 'fleet', (v) => {
      fcState.slabFleet = v;
      const sf = document.getElementById('fcSlabFleetSelect');
      if (sf) sf.value = v;
      render();
    });
    bindSel('fcCohortFilter', 'cohort');
    bindSel('fcSpendCatFilter', 'spendCat');
    bindSel('fcMatCatFilter', 'matCat');
    bindSel('fcSlabFilter', 'slab', (v) => {
      fcState.pickedSlab = v;
      render();
    });
    bindSel('fcYearFilter', 'year');
    bindSel('fcTopSort', 'sortBy');

    document.getElementById('fcSearch')?.addEventListener('input', (e) => {
      fcState.search = e.target.value.trim().toLowerCase();
      render();
    });

    document.getElementById('btnResetFcFilters')?.addEventListener('click', () => {
      fcState.fleet = 'ALL';
      fcState.cohort = 'ALL';
      fcState.spendCat = 'ALL';
      fcState.matCat = 'ALL';
      fcState.slab = 'ALL';
      fcState.year = 'ALL';
      fcState.sortBy = 'spend_desc';
      fcState.search = '';
      fcState.slabFleet = 'ALL';
      fcState.pickedSlab = 'ALL';
      ['fcFleetFilter', 'fcCohortFilter', 'fcSpendCatFilter', 'fcMatCatFilter', 'fcSlabFilter', 'fcYearFilter', 'fcSlabFleetSelect'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
      });
      const sEl = document.getElementById('fcTopSort');
      if (sEl) sEl.value = 'spend_desc';
      const qEl = document.getElementById('fcSearch');
      if (qEl) qEl.value = '';
      render();
    });

    document.getElementById('btnOpenFcDrawerQuick')?.addEventListener('click', () => {
      openFleetDrawer(fcState.fleet === 'ALL' ? 'DUMPER' : fcState.fleet);
    });

    document.getElementById('btnExportFcCsv')?.addEventListener('click', () => {
      downloadCsv(
        `KIM_Fleet_Material_Consumption_${fcState.fleet.replace(/\s+/g, '_')}.csv`,
        ['Material (UMC)', 'Description', 'Material Category', 'Spend Category', 'Fleets', 'Units', 'PO Frequency', 'Total Qty', 'Avg Life (Days)', 'Avg Life (HMR)', 'Total Consumption (INR)'],
        fcState.lastMainMats.map(m => [
          m.material, m.description, m.matCat, m.primarySpendCat, m.fleetsArr.join(' | '), m.unitCount,
          m.freq, m.qty.toFixed(1), m.avgDays.toFixed(1), m.avgHmr.toFixed(1), m.spend.toFixed(2)
        ])
      );
    });

    document.querySelectorAll('#fcFleetMetricPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.fleetMetric = btn.getAttribute('data-fcfm');
        document.querySelectorAll('#fcFleetMetricPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        render();
      });
    });

    document.querySelectorAll('#fcFreqModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.freqMode = btn.getAttribute('data-fcfq');
        document.querySelectorAll('#fcFreqModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        render();
      });
    });

    // Section C: Slab-Wise Controls
    document.getElementById('fcSlabFleetSelect')?.addEventListener('change', (e) => {
      fcState.slabFleet = e.target.value;
      renderSlabSection();
    });

    document.querySelectorAll('#fcSlabChartModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.slabChartMode = btn.getAttribute('data-fcsm');
        document.querySelectorAll('#fcSlabChartModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabSection();
      });
    });

    document.getElementById('fcSmCatFilter')?.addEventListener('change', (e) => {
      fcState.smMatCat = e.target.value;
      renderSlabSection();
    });
    document.getElementById('fcSmSpendFilter')?.addEventListener('change', (e) => {
      fcState.smSpendCat = e.target.value;
      renderSlabSection();
    });
    document.querySelectorAll('#fcSmMetricPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.smMetric = btn.getAttribute('data-fcsmm');
        document.querySelectorAll('#fcSmMetricPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabSection();
      });
    });
    document.getElementById('fcSmSearch')?.addEventListener('input', (e) => {
      fcState.smSearch = e.target.value.trim().toLowerCase();
      renderSlabSection();
    });
    document.getElementById('btnExportFcSlabCsv')?.addEventListener('click', () => {
      downloadCsv(
        `KIM_Slab_Materials_${fcState.slabFleet.replace(/\s+/g, '_')}_${fcState.pickedSlab.replace(/\s+/g, '_')}.csv`,
        ['Fleet', 'Slab(s)', 'Material (UMC)', 'Description', 'Material Category', 'Spend Category', 'Units', 'PO Frequency', 'Total Qty', 'Avg Life (Days)', 'Avg Life (HMR)', 'Consumption (INR)'],
        fcState.lastSlabMats.map(m => [
          fcState.slabFleet, m.slabsArr.join(' | '), m.material, m.description, m.matCat, m.primarySpendCat,
          m.unitCount, m.freq, m.qty.toFixed(1), m.avgDays.toFixed(1), m.avgHmr.toFixed(1), m.spend.toFixed(2)
        ])
      );
    });

    // Slide-Over Fleet Side Panel Controls
    document.getElementById('btnCloseFcDr')?.addEventListener('click', closeFleetDrawer);
    document.getElementById('fcDrawerBackdrop')?.addEventListener('click', closeFleetDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && fcState.drOpen) closeFleetDrawer();
    });

    document.getElementById('fcDrFleetSwitch')?.addEventListener('change', (e) => {
      fcState.drFleet = e.target.value;
      fcState.drMc = 'ALL';
      renderFleetDrawer();
    });

    document.querySelectorAll('#fcDrUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.drUnit = btn.getAttribute('data-fcdru');
        document.querySelectorAll('#fcDrUnitPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderFleetDrawer();
      });
    });

    ['fcDrCohort:drCohort', 'fcDrMc:drMc', 'fcDrSpendCat:drSpendCat', 'fcDrMatCat:drMatCat', 'fcDrSlab:drSlab', 'fcDrSort:drSort'].forEach(pair => {
      const [id, key] = pair.split(':');
      document.getElementById(id)?.addEventListener('change', (e) => {
        fcState[key] = e.target.value;
        renderFleetDrawer();
      });
    });

    document.getElementById('fcDrSearch')?.addEventListener('input', (e) => {
      fcState.drSearch = e.target.value.trim().toLowerCase();
      renderFleetDrawer();
    });

    document.querySelectorAll('#fcDrMetric1Pills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.drMetric1 = btn.getAttribute('data-fcdr1');
        document.querySelectorAll('#fcDrMetric1Pills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderFleetDrawer();
      });
    });

    document.querySelectorAll('#fcDrLifeSortPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.drLifeSort = btn.getAttribute('data-fcdr2');
        document.querySelectorAll('#fcDrLifeSortPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderFleetDrawer();
      });
    });

    document.getElementById('btnResetFcDr')?.addEventListener('click', () => {
      fcState.drCohort = 'ALL';
      fcState.drMc = 'ALL';
      fcState.drSpendCat = 'ALL';
      fcState.drMatCat = 'ALL';
      fcState.drSlab = 'ALL';
      fcState.drSort = 'spend_desc';
      fcState.drSearch = '';
      ['fcDrCohort', 'fcDrMc', 'fcDrSpendCat', 'fcDrMatCat', 'fcDrSlab'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
      });
      const sortEl = document.getElementById('fcDrSort');
      if (sortEl) sortEl.value = 'spend_desc';
      const qEl = document.getElementById('fcDrSearch');
      if (qEl) qEl.value = '';
      renderFleetDrawer();
    });

    document.getElementById('btnExportFcDrCsv')?.addEventListener('click', () => {
      downloadCsv(
        `KIM_Fleet_DeepDive_${fcState.drFleet.replace(/\s+/g, '_')}.csv`,
        ['Fleet', 'Material (UMC)', 'Description', 'Material Category', 'Spend Category', 'Slabs', 'Units', 'PO Frequency', 'Total Qty', 'Avg Life (Days)', 'Avg Life (HMR)', 'Total Spend (INR)'],
        fcState.lastDrMats.map(m => [
          fcState.drFleet, m.material, m.description, m.matCat, m.primarySpendCat, m.slabsArr.join(' | '),
          m.unitCount, m.freq, m.qty.toFixed(1), m.avgDays.toFixed(1), m.avgHmr.toFixed(1), m.spend.toFixed(2)
        ])
      );
    });
  }

  function getFilteredLines(ignoreFleet = false) {
    const cc = getData().capConsumption || [];
    return cc.filter(r => {
      if (!r.equipment || r.equipment === 'OTHER') return false;
      if (fcState.dashMc !== 'ALL' && r.mc !== fcState.dashMc) return false;
      if (!ignoreFleet && fcState.fleet !== 'ALL' && r.equipment !== fcState.fleet) return false;
      if (fcState.cohort !== 'ALL' && r.fleet_cohort !== fcState.cohort) return false;
      if (fcState.spendCat !== 'ALL' && r.category !== fcState.spendCat) return false;
      if (fcState.matCat !== 'ALL' && (r.material_category || 'General & Other Spares') !== fcState.matCat) return false;
      if (fcState.slab !== 'ALL' && r.slab !== fcState.slab) return false;
      if (fcState.year !== 'ALL' && r.year !== fcState.year) return false;
      if (fcState.search) {
        const hay = `${r.material} ${r.description} ${r.material_category} ${r.sub_category} ${r.mc} ${r.equipment}`.toLowerCase();
        if (!hay.includes(fcState.search)) return false;
      }
      return true;
    });
  }

  // ==========================================================================
  // SECTION A: FLEET-WISE CONSUMPTION & FREQUENCY OVERVIEW
  // ==========================================================================
  function renderFleetOverview(allFleetLines) {
    const canvas = document.getElementById('chartFcFleetBar');
    const tbody = document.getElementById('tbodyFcFleetSummary');
    if (!canvas || !tbody) return;

    const byFleet = {};
    FLEET_ORDER.forEach(eq => {
      byFleet[eq] = { eq, fmc: 0, nonCap: 0, get: 0, total: 0, freq: 0, qty: 0, umcs: new Set(), mcs: new Set(), matSpend: {} };
    });

    allFleetLines.forEach(r => {
      const g = byFleet[r.equipment];
      if (!g) return;
      const amt = Number(r.total_consumption) || 0;
      g.total += amt;
      if (r.category === 'Cap Consumption') g.fmc += amt;
      else if (r.category === 'NON-Cap Consumption') g.nonCap += amt;
      else if (r.category === 'GET') g.get += amt;
      g.freq += 1;
      g.qty += Number(r.qty) || 0;
      if (r.material) {
        g.umcs.add(r.material);
        g.matSpend[r.material] = (g.matSpend[r.material] || 0) + amt;
      }
      if (r.mc) g.mcs.add(r.mc);
    });

    const fleetRows = FLEET_ORDER.map(eq => {
      const g = byFleet[eq];
      const topEntry = Object.entries(g.matSpend).sort((a, b) => b[1] - a[1])[0];
      return {
        ...g,
        umcCount: g.umcs.size,
        unitCount: Math.max(1, g.mcs.size),
        actualUnits: g.mcs.size,
        perUnit: g.mcs.size ? g.total / g.mcs.size : 0,
        topMat: topEntry ? topEntry[0] : '—',
        topMatSpend: topEntry ? topEntry[1] : 0
      };
    }).filter(r => r.freq > 0);

    if (window.Chart) {
      if (fcState.charts.fleetBar) fcState.charts.fleetBar.destroy();
      const labels = fleetRows.map(r => `${r.eq} (${r.actualUnits})`);
      let datasets = [];
      let yCallback = v => fmtCur(v);
      let stacked = false;

      if (fcState.fleetMetric === 'spend') {
        stacked = true;
        datasets = [
          { label: 'FMC Cap (₹)', data: fleetRows.map(r => Math.round(r.fmc)), backgroundColor: 'rgba(29, 111, 242, 0.86)', borderRadius: 4 },
          { label: 'Non-Cap (₹)', data: fleetRows.map(r => Math.round(r.nonCap)), backgroundColor: 'rgba(245, 158, 11, 0.86)', borderRadius: 4 },
          { label: 'GET (₹)', data: fleetRows.map(r => Math.round(r.get)), backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 4 }
        ];
      } else if (fcState.fleetMetric === 'freq') {
        yCallback = v => `${fmtNum(v)} POs`;
        datasets = [{
          label: 'Total Order Frequency (PO Lines)',
          data: fleetRows.map(r => r.freq),
          backgroundColor: fleetRows.map(r => FLEET_COLORS[r.eq].bg),
          borderRadius: 6
        }];
      } else if (fcState.fleetMetric === 'qty') {
        yCallback = v => fmtNum(v);
        datasets = [{
          label: 'Total Quantity Consumed',
          data: fleetRows.map(r => Math.round(r.qty)),
          backgroundColor: fleetRows.map(r => FLEET_COLORS[r.eq].bg),
          borderRadius: 6
        }];
      } else {
        datasets = [{
          label: 'Avg Spend per Machine (₹)',
          data: fleetRows.map(r => Math.round(r.perUnit)),
          backgroundColor: fleetRows.map(r => FLEET_COLORS[r.eq].bg),
          borderRadius: 6
        }];
      }

      fcState.charts.fleetBar = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const picked = fleetRows[els[0].index];
            if (picked) openFleetDrawer(picked.eq);
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                afterBody: (items) => {
                  const r = fleetRows[items[0].dataIndex];
                  if (!r) return '';
                  return `Total: ${fmtCur(r.total)} • ${fmtNum(r.freq)} POs • ${fmtNum(r.umcCount)} UMCs (Click bar to open Side Panel)`;
                }
              }
            }
          },
          scales: {
            x: { stacked, grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
            y: { stacked, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: yCallback, font: { size: 10 } } }
          }
        }
      });
    }

    tbody.innerHTML = fleetRows.map(r => {
      const isSel = fcState.fleet === r.eq || (fcState.drOpen && fcState.drFleet === r.eq);
      return `
        <tr data-fc-eq="${esc(r.eq)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}" title="Click to open ${esc(r.eq)} Material Consumption & Frequency Side Panel">
          <td>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <div>
                <strong>${esc(r.eq)}</strong>
                <div style="font-size:10px;color:var(--text-muted);">${r.actualUnits} unit${r.actualUnits > 1 ? 's' : ''} • ${fmtCur(r.perUnit)}/unit</div>
              </div>
              <i class="fa-solid fa-up-right-from-square" style="font-size:10px;color:var(--brand-blue);opacity:0.8;"></i>
            </div>
          </td>
          <td class="num">${fmtNum(r.umcCount)}</td>
          <td class="num"><strong>${fmtNum(r.freq)}</strong></td>
          <td class="num">${fmtNum(r.qty, 0)}</td>
          <td class="num"><strong style="color:var(--brand-blue);">${fmtCur(r.total)}</strong></td>
          <td style="font-size:10.5px;"><strong>${esc(r.topMat)}</strong><div style="font-size:9.5px;color:var(--text-muted);">${fmtCur(r.topMatSpend)}</div></td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-fc-eq]').forEach(tr => {
      tr.addEventListener('click', () => openFleetDrawer(tr.getAttribute('data-fc-eq')));
    });
  }

  // ==========================================================================
  // SECTION B: HIGH-CONSUMED & MOST FREQUENTLY ORDERED MATERIALS FLEET-WISE
  // ==========================================================================
  function renderTopMaterialsSection(materials, totalSpend) {
    const scopeLbl = fcState.fleet === 'ALL' ? 'All Fleets' : `${fcState.fleet} Fleet`;
    const badgeEl = document.getElementById('fcHighSpendScopeBadge');
    if (badgeEl) badgeEl.textContent = scopeLbl;

    // 1. Top 12 High-Consumed Materials by Spend
    const topSpend = materials.slice().sort((a, b) => b.spend - a.spend).slice(0, 12);
    const spendCanvas = document.getElementById('chartFcTopSpend');
    if (spendCanvas && window.Chart) {
      if (fcState.charts.topSpend) fcState.charts.topSpend.destroy();
      fcState.charts.topSpend = new Chart(spendCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: topSpend.map(m => `${m.material} • ${m.description.slice(0, 16)}`),
          datasets: [{
            label: 'Total Spend (₹)',
            data: topSpend.map(m => Math.round(m.spend)),
            backgroundColor: topSpend.map(m =>
              m.primarySpendCat === 'GET' ? 'rgba(239, 68, 68, 0.84)'
                : (m.primarySpendCat === 'NON-Cap Consumption' ? 'rgba(245, 158, 11, 0.84)' : 'rgba(29, 111, 242, 0.85)')
            ),
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const picked = topSpend[els[0].index];
            if (picked) openFleetDrawer(fcState.fleet === 'ALL' ? (picked.fleetsArr[0] || 'DUMPER') : fcState.fleet, picked.material);
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const m = topSpend[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: (ctx) => {
                  const m = topSpend[ctx.dataIndex];
                  return `Spend: ${fmtCur(m.spend)} • Freq: ${fmtNum(m.freq)} POs • Qty: ${fmtNum(m.qty, 0)} • Avg Life: ${m.avgDays > 0 ? `${Math.round(m.avgDays)}d (${fmtNum(m.avgHmr, 0)}h)` : '—'}`;
                }
              }
            }
          },
          scales: {
            x: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } },
            y: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 600 } } }
          }
        }
      });
    }

    // 2. Top 12 Most Ordered Materials (PO Freq or Qty)
    const isQty = fcState.freqMode === 'qty';
    const topFreq = materials.slice().sort((a, b) => isQty ? (b.qty - a.qty) : (b.freq - a.freq)).slice(0, 12);
    const freqCanvas = document.getElementById('chartFcTopFreq');
    if (freqCanvas && window.Chart) {
      if (fcState.charts.topFreq) fcState.charts.topFreq.destroy();
      fcState.charts.topFreq = new Chart(freqCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: topFreq.map(m => `${m.material} • ${m.description.slice(0, 16)}`),
          datasets: [{
            label: isQty ? 'Total Qty Ordered' : 'Order Frequency (PO Lines)',
            data: topFreq.map(m => isQty ? Math.round(m.qty) : m.freq),
            backgroundColor: isQty ? 'rgba(139, 92, 246, 0.84)' : 'rgba(16, 185, 129, 0.84)',
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const picked = topFreq[els[0].index];
            if (picked) openFleetDrawer(fcState.fleet === 'ALL' ? (picked.fleetsArr[0] || 'DUMPER') : fcState.fleet, picked.material);
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const m = topFreq[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: (ctx) => {
                  const m = topFreq[ctx.dataIndex];
                  return `PO Freq: ${fmtNum(m.freq)} • Total Qty: ${fmtNum(m.qty, 0)} • Spend: ${fmtCur(m.spend)} • Avg Life: ${m.avgDays > 0 ? `${Math.round(m.avgDays)}d (${fmtNum(m.avgHmr, 0)}h)` : '—'}`;
                }
              }
            }
          },
          scales: {
            x: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => isQty ? fmtNum(v) : `${fmtNum(v)} POs`, font: { size: 10 } } },
            y: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 600 } } }
          }
        }
      });
    }

    // 3. Master Ledger Table
    const sorted = materials.slice().sort((a, b) => {
      if (fcState.sortBy === 'freq_desc') return (b.freq - a.freq) || (b.spend - a.spend);
      if (fcState.sortBy === 'qty_desc') return (b.qty - a.qty) || (b.spend - a.spend);
      if (fcState.sortBy === 'life_asc') return ((a.avgDays || 999999) - (b.avgDays || 999999));
      if (fcState.sortBy === 'life_desc') return (b.avgDays - a.avgDays);
      return b.spend - a.spend;
    });
    fcState.lastMainMats = sorted;

    const cntBadge = document.getElementById('fcMasterCountBadge');
    if (cntBadge) cntBadge.textContent = `${fmtNum(sorted.length)} Materials`;

    const tbody = document.getElementById('tbodyFcTopMaterials');
    if (!tbody) return;
    if (!sorted.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--text-muted);">No consumed materials match active filters.</td></tr>`;
      return;
    }

    tbody.innerHTML = sorted.slice(0, 150).map(m => {
      const share = totalSpend > 0 ? (m.spend / totalSpend) * 100 : 0;
      const fleetTags = m.fleetsArr.slice(0, 3).map(eq => {
        const p = FLEET_COLORS[eq] || { bg: '#64748b', short: eq.slice(0, 3) };
        return `<span style="display:inline-block;font-size:9px;padding:1px 4px;border-radius:4px;background:${p.bg};color:#fff;font-weight:700;margin:1px 2px 0 0;">${p.short}</span>`;
      }).join('');
      const lifeTxt = m.avgDays > 0
        ? `<strong>${Math.round(m.avgDays)} d</strong><div style="font-size:9.5px;color:var(--text-muted);">${fmtNum(m.avgHmr, 0)} HMR</div>`
        : `<span style="color:var(--text-muted);">—</span>`;

      return `
        <tr data-fc-mat="${esc(m.material)}" data-fc-f="${esc(m.fleetsArr[0] || 'DUMPER')}" class="pl-row-clickable" title="Click to open Fleet Side Panel filtered to this material">
          <td>
            <strong>${esc(m.material)}</strong>
            <div style="max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--text-secondary);" title="${esc(m.description)}">${esc(m.description)}</div>
          </td>
          <td>
            <div style="font-size:10.5px;font-weight:600;">${esc(m.matCat)}</div>
            <span class="badge badge-neutral" style="font-size:9px;padding:0 5px;">${esc(m.primarySpendCat === 'Cap Consumption' ? 'FMC' : m.primarySpendCat)}</span>
          </td>
          <td>${fleetTags}<div style="font-size:9.5px;color:var(--text-muted);">${m.unitCount} unit${m.unitCount > 1 ? 's' : ''}</div></td>
          <td class="num"><strong>${fmtNum(m.freq)}</strong></td>
          <td class="num">${fmtNum(m.qty, 0)}</td>
          <td class="num">${lifeTxt}</td>
          <td class="num"><strong style="color:var(--brand-blue);">${fmtCur(m.spend)}</strong></td>
          <td class="num">${share.toFixed(1)}%</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-fc-mat]').forEach(tr => {
      tr.addEventListener('click', () => {
        const targetFleet = fcState.fleet === 'ALL' ? tr.getAttribute('data-fc-f') : fcState.fleet;
        openFleetDrawer(targetFleet, tr.getAttribute('data-fc-mat'));
      });
    });
  }

  // ==========================================================================
  // SECTION C: DEDICATED SLAB-WISE FLEET ANALYSIS & MATERIAL BREAKDOWN IN SLABS
  // ==========================================================================
  function renderSlabSection() {
    const cc = getData().capConsumption || [];
    const yw = getData().yearwiseCapValue || [];

    // Lines scoped by Cohort/Year (ignoring top slab filter so all slabs show in Section C)
    const baseLines = cc.filter(r => {
      if (!r.equipment || r.equipment === 'OTHER') return false;
      if (!r.slab || r.slab === 'Unassigned') return false;
      if (fcState.dashMc !== 'ALL' && r.mc !== fcState.dashMc) return false;
      if (fcState.cohort !== 'ALL' && r.fleet_cohort !== fcState.cohort) return false;
      if (fcState.year !== 'ALL' && r.year !== fcState.year) return false;
      return true;
    });

    const fleetScopedLines = fcState.slabFleet === 'ALL'
      ? baseLines
      : baseLines.filter(r => r.equipment === fcState.slabFleet);

    const allSlabs = Array.from(new Set(fleetScopedLines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
    if (fcState.pickedSlab !== 'ALL' && !allSlabs.includes(fcState.pickedSlab)) {
      fcState.pickedSlab = 'ALL';
    }

    // Update section title & Slab Pill Selector
    const tEl = document.getElementById('fcSlabSectionTitle');
    if (tEl) {
      tEl.textContent = `Slab-Wise Consumption Analysis — ${fcState.slabFleet === 'ALL' ? 'All Fleets Combined' : `${fcState.slabFleet} Fleet`}`;
    }

    const pillsEl = document.getElementById('fcSlabPickPills');
    if (pillsEl) {
      pillsEl.innerHTML = `<span style="font-size:11px;font-weight:700;color:var(--text-muted);margin-right:4px;">Select Slab:</span>` +
        `<button class="fc-slab-pill ${fcState.pickedSlab === 'ALL' ? 'active' : ''}" data-fcsb="ALL">All Slabs (${allSlabs.length})</button>` +
        allSlabs.map(s => `<button class="fc-slab-pill ${fcState.pickedSlab === s ? 'active' : ''}" data-fcsb="${esc(s)}">${esc(s)}</button>`).join('');

      pillsEl.querySelectorAll('button[data-fcsb]').forEach(btn => {
        btn.addEventListener('click', () => {
          fcState.pickedSlab = btn.getAttribute('data-fcsb');
          renderSlabSection();
        });
      });
    }

    // Aggregate per Slab
    const slabMap = {};
    allSlabs.forEach(s => {
      slabMap[s] = { slab: s, fmc: 0, nonCap: 0, get: 0, total: 0, capFund: 0, freq: 0, qty: 0, umcs: new Set(), mcs: new Set(), byFleet: {} };
    });

    fleetScopedLines.forEach(r => {
      const g = slabMap[r.slab];
      if (!g) return;
      const amt = Number(r.total_consumption) || 0;
      g.total += amt;
      if (r.category === 'Cap Consumption') g.fmc += amt;
      else if (r.category === 'NON-Cap Consumption') g.nonCap += amt;
      else if (r.category === 'GET') g.get += amt;
      g.freq += 1;
      g.qty += Number(r.qty) || 0;
      if (r.material) g.umcs.add(r.material);
      if (r.mc) g.mcs.add(r.mc);
    });

    // Multi-fleet per slab for Compare Fleets by Slab mode
    const allSlabsCompare = Array.from(new Set(baseLines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
    const fleetBySlab = {};
    allSlabsCompare.forEach(s => { fleetBySlab[s] = {}; });
    baseLines.forEach(r => {
      fleetBySlab[r.slab][r.equipment] = (fleetBySlab[r.slab][r.equipment] || 0) + (Number(r.total_consumption) || 0);
    });

    // CAP Fund overlay from yearwiseCapValue
    yw.forEach(r => {
      if (!r.slab || !slabMap[r.slab]) return;
      if (fcState.slabFleet !== 'ALL' && r.equipment !== fcState.slabFleet) return;
      if (fcState.cohort !== 'ALL' && r.fleet_cohort !== fcState.cohort) return;
      if (fcState.year !== 'ALL' && r.year !== fcState.year) return;
      if (fcState.dashMc !== 'ALL' && r.mc !== fcState.dashMc) return;
      slabMap[r.slab].capFund += Number(r.cap_value) || 0;
    });

    const slabRows = allSlabs.map(s => slabMap[s]);

    // Chart 1: Slab-Wise Fleet Consumption Bar Graph
    const slabCanvas = document.getElementById('chartFcSlabFleet');
    if (slabCanvas && window.Chart) {
      if (fcState.charts.slabFleet) fcState.charts.slabFleet.destroy();
      let labels = slabRows.map(r => r.slab);
      let datasets = [];
      let stacked = false;
      let yCb = v => fmtCur(v);

      if (fcState.slabChartMode === 'compare') {
        labels = allSlabsCompare;
        const activeFleets = FLEET_ORDER.filter(eq => allSlabsCompare.some(s => (fleetBySlab[s][eq] || 0) > 0));
        datasets = activeFleets.map(eq => ({
          label: eq,
          data: allSlabsCompare.map(s => Math.round(fleetBySlab[s][eq] || 0)),
          backgroundColor: FLEET_COLORS[eq].bg,
          borderRadius: 4
        }));
      } else if (fcState.slabChartMode === 'freq') {
        yCb = v => `${fmtNum(v)} POs`;
        datasets = [
          {
            label: 'PO Order Frequency',
            data: slabRows.map(r => r.freq),
            backgroundColor: slabRows.map(r => r.slab === fcState.pickedSlab ? '#f59e0b' : 'rgba(29, 111, 242, 0.85)'),
            borderRadius: 5
          },
          {
            label: 'Unique UMCs Consumed',
            data: slabRows.map(r => r.umcs.size),
            backgroundColor: 'rgba(16, 185, 129, 0.82)',
            borderRadius: 5
          }
        ];
      } else {
        stacked = true;
        datasets = [
          { label: 'FMC Cap (₹)', data: slabRows.map(r => Math.round(r.fmc)), backgroundColor: 'rgba(29, 111, 242, 0.85)', borderRadius: 4 },
          { label: 'Non-Cap (₹)', data: slabRows.map(r => Math.round(r.nonCap)), backgroundColor: 'rgba(245, 158, 11, 0.85)', borderRadius: 4 },
          { label: 'GET (₹)', data: slabRows.map(r => Math.round(r.get)), backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 4 },
          {
            label: 'Allocated CAP Fund (₹)',
            data: slabRows.map(r => Math.round(r.capFund)),
            type: 'line',
            borderColor: '#10b981',
            borderDash: [5, 4],
            borderWidth: 2.2,
            pointRadius: 3,
            backgroundColor: '#10b981'
          }
        ];
      }

      fcState.charts.slabFleet = new Chart(slabCanvas.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const s = labels[els[0].index];
            if (s) {
              fcState.pickedSlab = fcState.pickedSlab === s ? 'ALL' : s;
              renderSlabSection();
            }
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                footer: () => 'Click any slab bar to filter the material breakdown below'
              }
            }
          },
          scales: {
            x: { stacked, grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
            y: { stacked, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: yCb, font: { size: 10 } } }
          }
        }
      });
    }

    // Slab Summary Matrix Table
    const slabTbody = document.getElementById('tbodyFcSlabSummary');
    if (slabTbody) {
      slabTbody.innerHTML = slabRows.map(r => {
        const isSel = r.slab === fcState.pickedSlab;
        return `
          <tr data-fcs-row="${esc(r.slab)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}" title="Click to inspect all materials consumed in ${esc(r.slab)}">
            <td><strong>${esc(r.slab)}</strong></td>
            <td class="num">${r.mcs.size}</td>
            <td class="num">${fmtNum(r.umcs.size)}</td>
            <td class="num"><strong>${fmtNum(r.freq)}</strong></td>
            <td class="num">${fmtCur(r.fmc)}</td>
            <td class="num">${fmtCur(r.nonCap + r.get)}</td>
            <td class="num"><strong style="color:var(--brand-blue);">${fmtCur(r.total)}</strong></td>
          </tr>
        `;
      }).join('');

      slabTbody.querySelectorAll('tr[data-fcs-row]').forEach(tr => {
        tr.addEventListener('click', () => {
          const s = tr.getAttribute('data-fcs-row');
          fcState.pickedSlab = fcState.pickedSlab === s ? 'ALL' : s;
          renderSlabSection();
        });
      });
    }

    // Bottom: Material-Wise Breakdown inside Selected Respective Slab
    const slabMatLines = fleetScopedLines.filter(r => {
      if (fcState.pickedSlab !== 'ALL' && r.slab !== fcState.pickedSlab) return false;
      if (fcState.smMatCat !== 'ALL' && (r.material_category || 'General & Other Spares') !== fcState.smMatCat) return false;
      if (fcState.smSpendCat !== 'ALL' && r.category !== fcState.smSpendCat) return false;
      if (fcState.smSearch) {
        const hay = `${r.material} ${r.description} ${r.material_category} ${r.mc}`.toLowerCase();
        if (!hay.includes(fcState.smSearch)) return false;
      }
      return true;
    });

    const slabMats = aggregateMaterials(slabMatLines, fcState.slabFleet, fcState.dashMc);
    const metricVal = m => fcState.smMetric === 'freq' ? m.freq : (fcState.smMetric === 'qty' ? m.qty : m.spend);
    slabMats.sort((a, b) => metricVal(b) - metricVal(a));
    fcState.lastSlabMats = slabMats;

    const totalSlabSpend = slabMats.reduce((s, m) => s + m.spend, 0);
    const smTitle = document.getElementById('fcSlabMatTitle');
    const smSub = document.getElementById('fcSlabMatSub');
    if (smTitle) {
      smTitle.innerHTML = `<i class="fa-solid fa-boxes-packing" style="color:#f59e0b;"></i> Material Consumption Breakdown — ${esc(fcState.pickedSlab === 'ALL' ? 'All Slabs' : fcState.pickedSlab)} (${esc(fcState.slabFleet === 'ALL' ? 'All Fleets' : fcState.slabFleet)})`;
    }
    if (smSub) {
      smSub.textContent = `${fmtNum(slabMats.length)} unique materials • ${fmtNum(slabMatLines.length)} PO lines • Total Spend: ${fmtCur(totalSlabSpend)}`;
    }

    // Slab Material Breakdown Bar Chart
    const smCanvas = document.getElementById('chartFcSlabMatBar');
    if (smCanvas && window.Chart) {
      if (fcState.charts.slabMatBar) fcState.charts.slabMatBar.destroy();
      const topSm = slabMats.slice(0, 15);
      const isFreq = fcState.smMetric === 'freq';
      const isQty = fcState.smMetric === 'qty';

      fcState.charts.slabMatBar = new Chart(smCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: topSm.map(m => `${m.material} • ${m.description.slice(0, 16)}`),
          datasets: [{
            label: isFreq ? 'PO Frequency' : (isQty ? 'Total Qty' : 'Slab Consumption (₹)'),
            data: topSm.map(m => Math.round(metricVal(m))),
            backgroundColor: isFreq ? 'rgba(16, 185, 129, 0.84)' : (isQty ? 'rgba(139, 92, 246, 0.84)' : 'rgba(29, 111, 242, 0.85)'),
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const m = topSm[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: (ctx) => {
                  const m = topSm[ctx.dataIndex];
                  return `Spend: ${fmtCur(m.spend)} • Freq: ${fmtNum(m.freq)} POs • Qty: ${fmtNum(m.qty, 0)} • Avg Life: ${m.avgDays > 0 ? `${Math.round(m.avgDays)}d` : '—'}`;
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => isFreq ? `${fmtNum(v)} POs` : (isQty ? fmtNum(v) : fmtCur(v)), font: { size: 10 } }
            },
            y: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 600 } } }
          }
        }
      });
    }

    // Slab Materials Side Table
    const smTbody = document.getElementById('tbodyFcSlabMaterials');
    if (smTbody) {
      if (!slabMats.length) {
        smTbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:24px; color:var(--text-muted);">No materials consumed for this slab &amp; filter selection.</td></tr>`;
      } else {
        smTbody.innerHTML = slabMats.slice(0, 150).map(m => {
          const share = totalSlabSpend > 0 ? (m.spend / totalSlabSpend) * 100 : 0;
          const slabDisp = m.slabsArr.length <= 2 ? m.slabsArr.join(', ') : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]}`;
          return `
            <tr data-fcsm-mat="${esc(m.material)}" data-fcsm-f="${esc(m.fleetsArr[0] || 'DUMPER')}" class="pl-row-clickable">
              <td>
                <strong style="font-size:11px;">${esc(m.material)}</strong>
                <div style="max-width:165px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(m.description)}">${esc(m.description)}</div>
              </td>
              <td>
                <strong style="font-size:10px;">${esc(slabDisp)}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">${esc(m.matCat)}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong>${fmtNum(m.freq)} POs</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">Qty: ${fmtNum(m.qty, 0)}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                ${m.avgDays > 0 ? `<strong>${Math.round(m.avgDays)} d</strong><div style="font-size:9.5px;color:var(--text-muted);">${fmtNum(m.avgHmr, 0)} h</div>` : '—'}
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:var(--brand-blue);">${fmtCur(m.spend)}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">${share.toFixed(1)}%</div>
              </td>
            </tr>
          `;
        }).join('');

        smTbody.querySelectorAll('tr[data-fcsm-mat]').forEach(tr => {
          tr.addEventListener('click', () => {
            const targetFleet = fcState.slabFleet === 'ALL' ? tr.getAttribute('data-fcsm-f') : fcState.slabFleet;
            openFleetDrawer(targetFleet, tr.getAttribute('data-fcsm-mat'));
          });
        });
      }
    }
  }

  // ==========================================================================
  // SLIDE-OVER SIDE PANEL: FLEET MATERIAL CONSUMPTION & FREQUENCY DRAWER
  // ==========================================================================
  function openFleetDrawer(fleetName, highlightMat = '') {
    fcState.drOpen = true;
    fcState.drFleet = fleetName || 'DUMPER';
    fcState.drMc = 'ALL';
    fcState.drSearch = highlightMat ? String(highlightMat).toLowerCase() : '';

    const fSw = document.getElementById('fcDrFleetSwitch');
    if (fSw) fSw.value = fcState.drFleet;
    const qEl = document.getElementById('fcDrSearch');
    if (qEl) qEl.value = highlightMat || '';

    const drawer = document.getElementById('fcDrawer');
    const backdrop = document.getElementById('fcDrawerBackdrop');
    if (backdrop) backdrop.classList.add('open');
    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
    }
    renderFleetDrawer();
  }

  function closeFleetDrawer() {
    fcState.drOpen = false;
    const drawer = document.getElementById('fcDrawer');
    const backdrop = document.getElementById('fcDrawerBackdrop');
    if (backdrop) backdrop.classList.remove('open');
    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
    }
  }

  function renderFleetDrawer() {
    if (!fcState.drOpen) return;
    populateDropdownsOnce();

    const cc = getData().capConsumption || [];
    const fleetMeta = getData().fleetMeta || [];

    // Populate M/C Serial No dropdown strictly for this fleet
    const mcEl = document.getElementById('fcDrMc');
    if (mcEl) {
      const fleetMcs = fleetMeta.filter(u =>
        (fcState.drFleet === 'ALL' || u.equipment === fcState.drFleet) &&
        (fcState.drCohort === 'ALL' || u.fleet_cohort === fcState.drCohort)
      );
      mcEl.innerHTML = `<option value="ALL">All Units (${fleetMcs.length})</option>` +
        fleetMcs.map(u => `<option value="${esc(u.mc)}">${esc(u.mc)} (${esc(u.cust_no || u.model)})</option>`).join('');
      if (fcState.drMc !== 'ALL' && !fleetMcs.some(u => u.mc === fcState.drMc)) fcState.drMc = 'ALL';
      mcEl.value = fcState.drMc;
    }

    const lines = cc.filter(r => {
      if (!r.equipment || r.equipment === 'OTHER') return false;
      if (fcState.drFleet !== 'ALL' && r.equipment !== fcState.drFleet) return false;
      if (fcState.drCohort !== 'ALL' && r.fleet_cohort !== fcState.drCohort) return false;
      if (fcState.drMc !== 'ALL' && r.mc !== fcState.drMc) return false;
      if (fcState.drSpendCat !== 'ALL' && r.category !== fcState.drSpendCat) return false;
      if (fcState.drMatCat !== 'ALL' && (r.material_category || 'General & Other Spares') !== fcState.drMatCat) return false;
      if (fcState.drSlab !== 'ALL' && r.slab !== fcState.drSlab) return false;
      if (fcState.drSearch) {
        const hay = `${r.material} ${r.description} ${r.material_category} ${r.mc}`.toLowerCase();
        if (!hay.includes(fcState.drSearch)) return false;
      }
      return true;
    });

    const mats = aggregateMaterials(lines, fcState.drFleet, fcState.drMc);
    const isHmr = fcState.drUnit === 'hmr';
    const uWord = isHmr ? 'HMR' : 'Days';
    const uShort = isHmr ? 'h' : 'd';
    const getLife = m => isHmr ? m.avgHmr : m.avgDays;

    mats.sort((a, b) => {
      if (fcState.drSort === 'freq_desc') return (b.freq - a.freq) || (b.spend - a.spend);
      if (fcState.drSort === 'qty_desc') return (b.qty - a.qty) || (b.spend - a.spend);
      if (fcState.drSort === 'life_desc') return getLife(b) - getLife(a);
      if (fcState.drSort === 'life_asc') return ((getLife(a) || 999999) - (getLife(b) || 999999));
      return b.spend - a.spend;
    });
    fcState.lastDrMats = mats;

    const totalSpend = mats.reduce((s, m) => s + m.spend, 0);
    const totalFreq = lines.length;
    const totalQty = mats.reduce((s, m) => s + m.qty, 0);
    const topSpendM = mats.length ? mats.reduce((b, m) => m.spend > b.spend ? m : b, mats[0]) : null;
    const topFreqM = mats.length ? mats.reduce((b, m) => m.freq > b.freq ? m : b, mats[0]) : null;
    const lifeVals = mats.map(getLife).filter(v => v > 0);
    const avgFleetLife = lifeVals.length ? lifeVals.reduce((a, b) => a + b, 0) / lifeVals.length : 0;

    // Header & 4 KPIs
    const titleEl = document.getElementById('fcDrTitle');
    const subEl = document.getElementById('fcDrSub');
    if (titleEl) titleEl.textContent = `${fcState.drFleet === 'ALL' ? 'All Fleets' : `${fcState.drFleet} Fleet`} — Material Consumption & Frequency`;
    if (subEl) {
      subEl.textContent = `${fmtNum(mats.length)} unique materials • ${fmtNum(totalFreq)} PO orders • Avg Life Metric: ${isHmr ? 'Hours (HMR)' : 'Days'}`;
    }

    const kpiEl = document.getElementById('fcDrKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="ml-cd-kpi">
          <div class="ml-cd-kpi-lbl">Total Consumption</div>
          <div class="ml-cd-kpi-val">${fmtCur(totalSpend)}</div>
          <div class="ml-cd-kpi-sub">${fmtNum(mats.length)} unique materials</div>
        </div>
        <div class="ml-cd-kpi accent-green">
          <div class="ml-cd-kpi-lbl">Order Freq &amp; Qty</div>
          <div class="ml-cd-kpi-val">${fmtNum(totalFreq)} POs</div>
          <div class="ml-cd-kpi-sub">Total Qty: <strong>${fmtNum(totalQty, 0)}</strong></div>
        </div>
        <div class="ml-cd-kpi accent-amber">
          <div class="ml-cd-kpi-lbl">High Consumed / Most Ordered</div>
          <div class="ml-cd-kpi-val">${topSpendM ? esc(topSpendM.material) : '—'}</div>
          <div class="ml-cd-kpi-sub">${topSpendM ? fmtCur(topSpendM.spend) : '—'} • Freq #1: ${topFreqM ? `${esc(topFreqM.material)} (${topFreqM.freq})` : '—'}</div>
        </div>
        <div class="ml-cd-kpi accent-red">
          <div class="ml-cd-kpi-lbl">Fleet Avg Material Life</div>
          <div class="ml-cd-kpi-val">${avgFleetLife > 0 ? `${fmtNum(Math.round(avgFleetLife))} ${uWord}` : '—'}</div>
          <div class="ml-cd-kpi-sub">Across ${lifeVals.length} life-tracked UMCs</div>
        </div>
      `;
    }

    // Drawer Chart 1: Most Ordered (Freq) / High Consumed (Spend) / Qty
    const c1 = document.getElementById('chartFcDrFreq');
    if (c1 && window.Chart) {
      if (fcState.charts.drFreq) fcState.charts.drFreq.destroy();
      const m1 = fcState.drMetric1;
      const top10 = mats.slice().sort((a, b) =>
        m1 === 'spend' ? (b.spend - a.spend) : (m1 === 'qty' ? (b.qty - a.qty) : (b.freq - a.freq))
      ).slice(0, 10);

      fcState.charts.drFreq = new Chart(c1.getContext('2d'), {
        type: 'bar',
        data: {
          labels: top10.map(m => m.description.slice(0, 18)),
          datasets: [{
            label: m1 === 'spend' ? 'Spend (₹)' : (m1 === 'qty' ? 'Qty Ordered' : 'PO Frequency'),
            data: top10.map(m => m1 === 'spend' ? Math.round(m.spend) : (m1 === 'qty' ? Math.round(m.qty) : m.freq)),
            backgroundColor: m1 === 'spend' ? 'rgba(29, 111, 242, 0.85)' : (m1 === 'qty' ? 'rgba(139, 92, 246, 0.85)' : 'rgba(16, 185, 129, 0.85)'),
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const m = top10[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: (ctx) => {
                  const m = top10[ctx.dataIndex];
                  return `Freq: ${m.freq} POs • Qty: ${fmtNum(m.qty, 0)} • Spend: ${fmtCur(m.spend)}`;
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => m1 === 'spend' ? fmtCur(v) : fmtNum(v), font: { size: 9.5 } }
            },
            y: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 600 } } }
          }
        }
      });
    }

    // Drawer Chart 2: Material Avg Life (Days or HMR) vs Fleet Benchmark
    const c2 = document.getElementById('chartFcDrLife');
    const c2Title = document.getElementById('fcDrChart2Title');
    if (c2Title) {
      c2Title.innerHTML = `<i class="fa-solid fa-heart-pulse" style="color:var(--brand-blue);"></i> Material Avg Life (${uWord})`;
    }
    if (c2 && window.Chart) {
      if (fcState.charts.drLife) fcState.charts.drLife.destroy();
      const tracked = mats.filter(m => getLife(m) > 0);
      let topLife = [];
      if (fcState.drLifeSort === 'short') {
        topLife = tracked.slice().sort((a, b) => getLife(a) - getLife(b)).slice(0, 10);
      } else if (fcState.drLifeSort === 'long') {
        topLife = tracked.slice().sort((a, b) => getLife(b) - getLife(a)).slice(0, 10);
      } else {
        topLife = tracked.slice().sort((a, b) => b.spend - a.spend).slice(0, 10);
      }

      fcState.charts.drLife = new Chart(c2.getContext('2d'), {
        type: 'bar',
        data: {
          labels: topLife.map(m => m.description.slice(0, 18)),
          datasets: [
            {
              label: `Avg Life (${uWord})`,
              data: topLife.map(m => Math.round(getLife(m))),
              backgroundColor: topLife.map(m => getLife(m) >= avgFleetLife ? 'rgba(16, 185, 129, 0.84)' : 'rgba(29, 111, 242, 0.84)'),
              borderRadius: 5
            },
            {
              label: `Fleet Avg (${fmtNum(Math.round(avgFleetLife))} ${uShort})`,
              data: topLife.map(() => Math.round(avgFleetLife)),
              type: 'line',
              borderColor: '#f59e0b',
              borderDash: [5, 4],
              borderWidth: 2,
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 9, font: { size: 9.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const m = topLife[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: (ctx) => {
                  if (ctx.datasetIndex === 1) return `Fleet Avg: ${fmtNum(ctx.raw)} ${uWord}`;
                  const m = topLife[ctx.dataIndex];
                  return `Avg Life: ${Math.round(m.avgDays)} Days (${fmtNum(m.avgHmr, 0)} HMR) • Freq: ${m.freq} POs`;
                }
              }
            }
          },
          scales: {
            x: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${fmtNum(v)}${uShort}`, font: { size: 9.5 } } },
            y: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 600 } } }
          }
        }
      });
    }

    // Drawer Full Materials Table
    const colLife = document.getElementById('fcDrColLife');
    const badgeEl = document.getElementById('fcDrRowCountBadge');
    const tbody = document.getElementById('tbodyFcDrTable');
    if (colLife) colLife.textContent = isHmr ? 'Avg Life (HMR)' : 'Avg Life (Days)';
    if (badgeEl) badgeEl.textContent = `${fmtNum(mats.length)} Materials`;

    if (tbody) {
      if (!mats.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">No consumed materials match active side-panel filters.</td></tr>`;
      } else {
        tbody.innerHTML = mats.map(m => {
          const share = totalSpend > 0 ? (m.spend / totalSpend) * 100 : 0;
          const slabTxt = m.slabsArr.length <= 2 ? (m.slabsArr.join(', ') || '—') : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]}`;
          const lifeHtml = m.avgDays > 0
            ? (isHmr
              ? `<strong>${fmtNum(m.avgHmr, 0)} h</strong><div style="font-size:9.5px;color:var(--text-muted);">${Math.round(m.avgDays)} d</div>`
              : `<strong>${Math.round(m.avgDays)} d</strong><div style="font-size:9.5px;color:var(--text-muted);">${fmtNum(m.avgHmr, 0)} h</div>`)
            : `<span style="color:var(--text-muted);">—</span>`;

          return `
            <tr>
              <td>
                <strong style="font-size:11px;">${esc(m.material)}</strong>
                <div style="max-width:195px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(m.description)}">${esc(m.description)}</div>
              </td>
              <td>
                <div style="font-size:10px;font-weight:600;">${esc(m.matCat)}</div>
                <div style="font-size:9.5px;color:var(--text-muted);">${esc(slabTxt)}</div>
              </td>
              <td class="num"><strong>${fmtNum(m.freq)}</strong></td>
              <td class="num">${fmtNum(m.qty, 0)}</td>
              <td class="num" style="white-space:nowrap;">${lifeHtml}</td>
              <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtCur(m.spend)}</strong></td>
              <td class="num">${share.toFixed(1)}%</td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  // ==========================================================================
  // MASTER RENDER
  // ==========================================================================
  function render() {
    const panel = document.getElementById('view-fleet-consumption');
    if (!panel) return;
    initControlsOnce();

    const allFleetLines = getFilteredLines(true);
    const scopedLines = getFilteredLines(false);
    const scopedMats = aggregateMaterials(scopedLines, fcState.fleet, fcState.dashMc);

    const totalSpend = scopedMats.reduce((s, m) => s + m.spend, 0);
    const fmcSpend = scopedMats.reduce((s, m) => s + m.fmcSpend, 0);
    const nonCapSpend = scopedMats.reduce((s, m) => s + m.nonCapSpend, 0);
    const getSpend = scopedMats.reduce((s, m) => s + m.getSpend, 0);
    const totalFreq = scopedLines.length;
    const totalQty = scopedMats.reduce((s, m) => s + m.qty, 0);
    const topSpend = scopedMats.length ? scopedMats.reduce((b, m) => m.spend > b.spend ? m : b, scopedMats[0]) : null;
    const topFreq = scopedMats.length ? scopedMats.reduce((b, m) => m.freq > b.freq ? m : b, scopedMats[0]) : null;

    const kpiEl = document.getElementById('fcKpiGrid');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Filtered Material Consumption</span><i class="fa-solid fa-indian-rupee-sign"></i></div>
          <div class="pl-kpi-val">${fmtCur(totalSpend)}</div>
          <div class="pl-kpi-sub">FMC ${fmtCur(fmcSpend)} • Non-Cap ${fmtCur(nonCapSpend)} • GET ${fmtCur(getSpend)}</div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Order Frequency &amp; Qty</span><i class="fa-solid fa-repeat"></i></div>
          <div class="pl-kpi-val">${fmtNum(totalFreq)} POs</div>
          <div class="pl-kpi-sub"><strong>${fmtNum(scopedMats.length)}</strong> Unique UMCs • <strong>${fmtNum(totalQty, 0)}</strong> Total Qty</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>Highest Consumed Material</span><i class="fa-solid fa-fire"></i></div>
          <div class="pl-kpi-val">${topSpend ? esc(topSpend.material) : '—'}</div>
          <div class="pl-kpi-sub">${topSpend ? `${fmtCur(topSpend.spend)} • ${esc(topSpend.description.slice(0, 28))}` : 'No matching lines'}</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>Most Frequently Ordered</span><i class="fa-solid fa-ranking-star"></i></div>
          <div class="pl-kpi-val">${topFreq ? `${fmtNum(topFreq.freq)} POs` : '—'}</div>
          <div class="pl-kpi-sub">${topFreq ? `${esc(topFreq.material)} (${topFreq.avgDays > 0 ? `${Math.round(topFreq.avgDays)}d life` : `Qty ${fmtNum(topFreq.qty, 0)}`})` : '—'}</div>
        </div>
      `;
    }

    renderFleetOverview(allFleetLines);
    renderTopMaterialsSection(scopedMats, totalSpend);
    renderSlabSection();
    if (fcState.drOpen) renderFleetDrawer();
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    const prevEquip = fcState.dashEquipment;
    const prevCohort = fcState.dashCohort;
    const prevYear = fcState.dashYear;
    const prevSlab = fcState.dashSlab;
    const prevCat = fcState.dashCategory;

    fcState.currencyMode = dashState.currencyMode || 'M';
    fcState.darkMode = Boolean(dashState.darkMode);
    fcState.dashCohort = dashState.fleetCohort || 'ALL';
    fcState.dashEquipment = dashState.equipment || 'ALL';
    fcState.dashMc = dashState.mc || 'ALL';
    fcState.dashYear = dashState.year || 'ALL';
    fcState.dashSlab = dashState.slab || 'ALL';
    fcState.dashCategory = dashState.category || 'ALL';

    const syncVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    if (fcState.dashEquipment !== prevEquip) {
      fcState.fleet = fcState.dashEquipment;
      fcState.slabFleet = fcState.dashEquipment;
      syncVal('fcFleetFilter', fcState.fleet);
      syncVal('fcSlabFleetSelect', fcState.slabFleet);
    }
    if (fcState.dashCohort !== prevCohort) {
      fcState.cohort = fcState.dashCohort;
      syncVal('fcCohortFilter', fcState.cohort);
    }
    if (fcState.dashYear !== prevYear) {
      fcState.year = fcState.dashYear;
      syncVal('fcYearFilter', fcState.year);
    }
    if (fcState.dashSlab !== prevSlab) {
      fcState.slab = fcState.dashSlab;
      fcState.pickedSlab = fcState.dashSlab;
      syncVal('fcSlabFilter', fcState.slab);
    }
    if (fcState.dashCategory !== prevCat) {
      fcState.spendCat = fcState.dashCategory;
      syncVal('fcSpendCatFilter', fcState.spendCat);
    }

    if (dashState.activeView === 'fleet-consumption' || dashState.activeView === 'all') {
      render();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(fcState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  window.KIM_FLEET_CONSUMPTION = {
    render,
    syncFromDashboard,
    onViewActivated: () => { render(); resizeCharts(); },
    openFleetDrawer,
    closeFleetDrawer,
    resizeCharts
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
