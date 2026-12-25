// ============================================================================
// KIM FLEET SLAB CONSUMPTION, SUB-CATEGORY SIDE PANEL, LIFE BENCHMARKING &
// NEXT-SLAB PROCUREMENT & VMI PLANNER (v2.0 Redesigned)
// ============================================================================

(function () {
  const FLEET_ORDER = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
  const EXCEL_SUBCAT_COLORS = {
    'Maintenance Consumable': 'rgba(29, 111, 242, 0.88)',
    'Non OEM Spare':          'rgba(139, 92, 246, 0.88)',
    'Operational Impact':     'rgba(245, 158, 11, 0.88)',
    'GET / Wear Part':        'rgba(239, 68, 68, 0.85)'
  };
  const UNIT_PALETTE = [
    '#1d6ff2', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6',
    '#06b6d4', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'
  ];

  const fcState = {
    initialized: false,
    currencyMode: 'M',
    darkMode: false,
    // Global dashboard mirror
    dashCohort: 'ALL',
    dashEquipment: 'ALL',
    dashMc: 'ALL',
    dashYear: 'ALL',
    dashSlab: 'ALL',
    // Clean top bar filters (Fleet controlled by global top equipment bar)
    fleet: 'ALL',              // synced from top global equipment bar
    cohort: 'ALL',             // 'ALL' | 'Old Fleet' | 'New Fleet'
    year: 'ALL',               // 'ALL' | 'YEAR 1'..'YEAR 12'
    slab: 'ALL',               // 'ALL' | 'SLAB 1'..'SLAB 9'
    subTab: 'slabs',           // 'slabs' | 'benchmark' | 'procurement'
    // Sub-Tab 1 controls
    overallBarStyle: 'stacked', // 'stacked' | 'grouped'
    showOverallTable: false,    // default graph-only full width
    overallMc: 'ALL',           // 'ALL' (Fleet Overall) | specific M/C inside selected fleet
    compSlab: 'ALL',            // 'ALL' (Trend) | 'SLAB 1'..'SLAB 9'
    compCat: 'ALL',             // 'ALL' | 'Cap Consumption' | 'NON-Cap Consumption' | 'GET'
    compType: 'line',           // 'line' | 'bar'
    // Sub-Tab 2 (Material Life Benchmarking Fleet x Slab)
    bmSlab: 'ALL',
    bmMc: 'ALL',
    bmSubGroup: 'excel',        // 'excel' (default) | 'mech'
    bmSubCat: 'ALL',
    bmSpendCat: 'ALL',
    bmUnit: 'days',             // 'days' | 'hmr'
    bmSort: 'gap_desc',
    bmLimit: 12,
    bmOrient: 'vertical',
    bmSearch: '',
    // Sub-Tab 3 (Next-Slab Procurement & VMI Planner)
    procMc: 'ALL',
    procSpendCat: 'ALL',
    procAction: 'ALL',
    procSearch: '',
    // Slide-Over Slab Side Panel (Uses exact Excel Spare Sub-Category!)
    sdOpen: false,
    sdTab: 'subcat',            // 'subcat' | 'benchmark' | 'mat-slabs'
    sdFleet: 'DUMPER',          // 'ALL' | 'DUMPER' | ...
    sdMc: 'ALL',                // 'ALL' (Fleet Overall) | specific M/C
    sdSlab: 'SLAB 4',
    sdUnit: 'days',             // 'days' | 'hmr'
    sdSubGroup: 'excel',        // always Excel Spare Sub-Category in Side Panel
    sdSpendCat: 'ALL',
    sdSort: 'spend_desc',
    sdSearch: '',
    sdPickedSubCat: 'ALL',
    sdMatMetric: 'spend',       // 'spend' | 'freq' | 'qty'
    // Side Panel Tab 2 Benchmark controls
    sdBmSubCat: 'ALL',
    sdBmSpendCat: 'ALL',
    sdBmSort: 'high_desc',
    sdBmSearch: '',
    // Side Panel Tab 3 (Material Life by Slab) controls
    sdSlMaterial: null,
    sdSlSubCat: 'ALL',
    sdSlSearch: '',
    sdSlBarMode: 'avg',         // 'avg' | 'hl'
    // Caches & chart instances
    lifeMap: null,
    vmiMap: null,
    lastSlabCsvRows: [],
    lastBmCsvRows: [],
    lastProcCsvRows: [],
    lastSdCsvRows: [],
    charts: {},
    equipCharts: []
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

  function subCatOf(row, mode) {
    if (mode === 'excel') return row.sub_category || 'Maintenance Consumable';
    return row.material_category || 'General & Other Spares';
  }

  function getLifeMap() {
    if (fcState.lifeMap) return fcState.lifeMap;
    const map = {};
    (getData().materialLife || []).forEach(item => { map[item.material] = item; });
    fcState.lifeMap = map;
    return map;
  }

  function getVmiMap() {
    if (fcState.vmiMap) return fcState.vmiMap;
    const map = {};
    (getData().materialLife || []).forEach(item => {
      if (item.vmi_avail !== null && item.vmi_avail !== undefined) map[item.material] = Number(item.vmi_avail);
    });
    (getData().capConsumption || []).forEach(r => {
      if (r.material && map[r.material] === undefined && r.availability !== null && r.availability !== undefined) {
        map[r.material] = Number(r.availability);
      }
    });
    fcState.vmiMap = map;
    return map;
  }

  // Computes Highest Benchmarked Life, Average Life, and Lowest Observed Life (both HMR & Days)
  // scoped to a particular fleet (and optionally individual machine) for any material!
  function getMaterialBenchmark(material, fleetScope, mcScope) {
    const ml = getLifeMap()[material];
    if (!ml) {
      return {
        hasLife: false,
        highHmr: 0, avgHmr: 0, lowHmr: 0,
        highDays: 0, avgDays: 0, lowDays: 0,
        bestMc: '—', worstMc: '—', basis: '—', intervals: 0
      };
    }

    const fleetMcs = (ml.machines || []).filter(m =>
      !fleetScope || fleetScope === 'ALL' || m.equipment === fleetScope
    );
    const pool = fleetMcs.length ? fleetMcs : (ml.machines || []);

    let wSumH = 0, wCnt = 0;
    let dSum = 0, dCnt = 0;
    let highH = -Infinity, lowH = Infinity;
    let highD = -Infinity, lowD = Infinity;
    let bestMc = '—', worstMc = '—';

    pool.forEach(m => {
      const dHrs = m.daily_hrs > 0 ? m.daily_hrs : (Number(ml.avg_daily_hrs) || 8.5);
      dSum += dHrs; dCnt++;
      if (m.mc_avg_hmr > 0 && m.mc_intervals > 0) {
        wSumH += m.mc_avg_hmr * m.mc_intervals;
        wCnt += m.mc_intervals;
        const hi = Number(m.mc_max_hmr || m.mc_avg_hmr);
        const lo = Number(m.mc_min_hmr || m.mc_avg_hmr);
        if (hi > highH) { highH = hi; bestMc = m.mc; }
        if (lo < lowH) { lowH = lo; worstMc = m.mc; }
        const hiD = hi / dHrs;
        const loD = lo / dHrs;
        if (hiD > highD) highD = hiD;
        if (loD < lowD) lowD = loD;
      }
    });

    // If single machine selected and it has observed intervals, show its own avg while keeping fleet benchmark high/low for reference!
    let avgDaily = dCnt > 0 ? dSum / dCnt : (Number(ml.avg_daily_hrs) || 8.5);
    let avgHmr = wCnt > 0 ? (wSumH / wCnt) : (Number(ml.avg_life_hmr) || 0);
    if (mcScope && mcScope !== 'ALL') {
      const targetM = pool.find(m => m.mc === mcScope);
      if (targetM && targetM.mc_avg_hmr > 0) {
        avgHmr = targetM.mc_avg_hmr;
        if (targetM.daily_hrs > 0) avgDaily = targetM.daily_hrs;
      }
    }

    if (highH === -Infinity) {
      highH = Number(ml.max_life_hmr || ml.avg_life_hmr) || 0;
      lowH = Number(ml.min_life_hmr || ml.avg_life_hmr) || 0;
      highD = avgDaily > 0 ? highH / avgDaily : (Number(ml.avg_life_days) || 0);
      lowD = avgDaily > 0 ? lowH / avgDaily : (Number(ml.avg_life_days) || 0);
      bestMc = pool[0]?.mc || 'Fleet';
      worstMc = pool[pool.length - 1]?.mc || 'Fleet';
    }

    const avgDays = avgDaily > 0 ? avgHmr / avgDaily : (Number(ml.avg_life_days) || 0);
    // Ensure clean ordering low <= avg <= high
    const finalHighH = Math.max(highH, avgHmr);
    const finalLowH = Math.min(lowH, avgHmr);
    const finalHighD = Math.max(highD, avgDays);
    const finalLowD = Math.min(lowD, avgDays);

    return {
      hasLife: avgHmr > 0,
      highHmr: finalHighH,
      avgHmr,
      lowHmr: finalLowH,
      highDays: finalHighD,
      avgDays,
      lowDays: finalLowD,
      bestMc,
      worstMc,
      basis: ml.life_basis || 'Est.',
      intervals: wCnt || (ml.intervals_count || 0)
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

  function getScopedPoLines(fleetOverride = null, mcOverride = null, ignoreTopSlab = false) {
    const cc = getData().capConsumption || [];
    const targetFleet = fleetOverride !== null ? fleetOverride : fcState.fleet;
    const targetMc = mcOverride !== null ? mcOverride : fcState.dashMc;
    return cc.filter(r => {
      if (!r.equipment || r.equipment === 'OTHER') return false;
      if (!r.slab || r.slab === 'Unassigned') return false;
      if (targetFleet !== 'ALL' && r.equipment !== targetFleet) return false;
      if (targetMc !== 'ALL' && r.mc !== targetMc) return false;
      if (fcState.cohort !== 'ALL' && r.fleet_cohort !== fcState.cohort) return false;
      if (fcState.year !== 'ALL' && r.year !== fcState.year) return false;
      if (!ignoreTopSlab && fcState.slab !== 'ALL' && r.slab !== fcState.slab) return false;
      return true;
    });
  }

  function getScopedYwLines(fleetOverride = null, mcOverride = null, ignoreTopSlab = false) {
    const yw = getData().yearwiseCapValue || [];
    const targetFleet = fleetOverride !== null ? fleetOverride : fcState.fleet;
    const targetMc = mcOverride !== null ? mcOverride : fcState.dashMc;
    return yw.filter(r => {
      if (!r.slab || r.slab === 'Unassigned') return false;
      if (targetFleet !== 'ALL' && r.equipment !== targetFleet) return false;
      if (targetMc !== 'ALL' && r.mc !== targetMc) return false;
      if (fcState.cohort !== 'ALL' && r.fleet_cohort !== fcState.cohort) return false;
      if (fcState.year !== 'ALL' && r.year !== fcState.year) return false;
      if (!ignoreTopSlab && fcState.slab !== 'ALL' && r.slab !== fcState.slab) return false;
      return true;
    });
  }

  function aggregateBySlab(poLines, ywLines) {
    const map = {};
    const ensure = s => {
      if (!map[s]) {
        map[s] = { slab: s, cap: 0, nonCap: 0, get: 0, total: 0, fund: 0, freq: 0, qty: 0, mcs: new Set(), umcs: new Set() };
      }
      return map[s];
    };
    poLines.forEach(r => {
      const g = ensure(r.slab);
      const amt = Number(r.total_consumption) || 0;
      g.total += amt;
      if (r.category === 'Cap Consumption') g.cap += amt;
      else if (r.category === 'NON-Cap Consumption') g.nonCap += amt;
      else if (r.category === 'GET') g.get += amt;
      g.freq += 1;
      g.qty += Number(r.qty) || 0;
      if (r.mc) g.mcs.add(r.mc);
      if (r.material) g.umcs.add(r.material);
    });
    (ywLines || []).forEach(r => {
      const g = ensure(r.slab);
      g.fund += Number(r.cap_value) || 0;
      if (r.mc) g.mcs.add(r.mc);
    });
    return Object.values(map).sort((a, b) => slabNum(a.slab) - slabNum(b.slab));
  }

  function populateStaticDropdowns() {
    const cc = getData().capConsumption || [];
    const slabs = Array.from(new Set(cc.map(r => r.slab).filter(s => s && s !== 'Unassigned'))).sort((a, b) => slabNum(a) - slabNum(b));
    const slEl = document.getElementById('fcTopSlabFilter');
    if (slEl && slEl.options.length <= 1) {
      slEl.innerHTML = `<option value="ALL">All Slabs (${slabs[0] || 'SLAB 1'}–${slabs[slabs.length - 1] || 'SLAB 9'})</option>` +
        slabs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    }
    const compSlEl = document.getElementById('fcCompSlabFilter');
    if (compSlEl && compSlEl.options.length <= 1) {
      compSlEl.innerHTML = `<option value="ALL">All Slabs (Trend)</option>` +
        slabs.map(s => `<option value="${esc(s)}">Compare in ${esc(s)}</option>`).join('');
    }
    const years = Array.from(new Set(cc.map(r => r.year).filter(Boolean))).sort((a, b) => yearNum(a) - yearNum(b));
    const yrEl = document.getElementById('fcYearFilter');
    if (yrEl && yrEl.options.length <= 1) {
      yrEl.innerHTML = `<option value="ALL">All Years (${years[0] || 'YEAR 1'}–${years[years.length - 1] || 'YEAR 12'})</option>` +
        years.map(y => `<option value="${esc(y)}">${esc(y)}</option>`).join('');
    }
  }

  function initControlsOnce() {
    if (fcState.initialized) return;
    fcState.initialized = true;
    populateStaticDropdowns();

    document.getElementById('fcTopSlabFilter')?.addEventListener('change', (e) => {
      fcState.slab = e.target.value;
      fcState.compSlab = e.target.value;
      fcState.bmSlab = e.target.value;
      const compSl = document.getElementById('fcCompSlabFilter');
      if (compSl) compSl.value = fcState.compSlab;
      const bmSl = document.getElementById('fcBmSlabFilter');
      if (bmSl) bmSl.value = fcState.bmSlab;
      render();
    });
    document.getElementById('fcCohortFilter')?.addEventListener('change', (e) => {
      fcState.cohort = e.target.value;
      render();
    });
    document.getElementById('fcYearFilter')?.addEventListener('change', (e) => {
      fcState.year = e.target.value;
      render();
    });
    document.getElementById('btnResetFcFilters')?.addEventListener('click', () => {
      fcState.slab = 'ALL';
      fcState.overallMc = 'ALL';
      fcState.compSlab = 'ALL';
      fcState.cohort = 'ALL';
      fcState.year = 'ALL';
      fcState.bmSlab = 'ALL';
      fcState.bmMc = 'ALL';
      fcState.bmSubCat = 'ALL';
      fcState.bmSpendCat = 'ALL';
      fcState.bmSearch = '';
      fcState.procMc = 'ALL';
      fcState.procSpendCat = 'ALL';
      fcState.procAction = 'ALL';
      fcState.procSearch = '';
      ['fcTopSlabFilter', 'fcCompSlabFilter', 'fcCohortFilter', 'fcYearFilter', 'fcBmSlabFilter', 'fcBmMcFilter', 'fcBmSubCatFilter', 'fcBmSpendCat', 'fcProcMcSelect', 'fcProcSpendCat', 'fcProcActionFilter'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
      });
      ['fcBmSearch', 'fcProcSearch'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
      render();
    });

    // Sub-Tabs (strictly those with data-fcsub)
    document.querySelectorAll('#fcSubTabs .fc-subtab-btn[data-fcsub]').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.subTab = btn.getAttribute('data-fcsub');
        document.querySelectorAll('#fcSubTabs .fc-subtab-btn[data-fcsub]').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('#view-fleet-consumption .fc-subpanel').forEach(p =>
          p.classList.toggle('active', p.id === `fcSub-${fcState.subTab}`)
        );
        render();
        resizeCharts();
      });
    });

    document.getElementById('btnOpenFcDrawerQuick')?.addEventListener('click', () => {
      const targetFleet = fcState.fleet === 'ALL' ? 'DUMPER' : fcState.fleet;
      const lines = getScopedPoLines(targetFleet, 'ALL');
      const slabs = Array.from(new Set(lines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
      const pickSlab = slabs.includes('SLAB 4') ? 'SLAB 4' : (slabs[0] || 'SLAB 1');
      openSlabDrawer(targetFleet, 'ALL', pickSlab);
    });

    document.getElementById('btnExportFcCsv')?.addEventListener('click', () => {
      if (fcState.subTab === 'benchmark') {
        exportBmCsv();
      } else if (fcState.subTab === 'procurement') {
        exportProcCsv();
      } else {
        downloadCsv(
          `KIM_Fleet_Slab_Breakdown_${fcState.fleet.replace(/\s+/g, '_')}.csv`,
          ['Fleet', 'HMR Slab', 'Units', 'CAP (FMC)', 'NON-CAP', 'GET', 'Total Spend', 'CAP Fund', 'PO Lines'],
          fcState.lastSlabCsvRows
        );
      }
    });

    // Sub-Tab 1 Controls
    document.querySelectorAll('#fcOverallBarStylePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.overallBarStyle = btn.getAttribute('data-fcbs');
        document.querySelectorAll('#fcOverallBarStylePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabsSubTab();
      });
    });

    const btnToggleFcTbl = document.getElementById('btnToggleFcOverallTable');
    if (btnToggleFcTbl) {
      btnToggleFcTbl.addEventListener('click', () => {
        fcState.showOverallTable = !fcState.showOverallTable;
        const splitEl = document.getElementById('fcOverallSplit');
        const tblWrap = document.getElementById('fcOverallTableWrap');
        if (splitEl) splitEl.classList.toggle('grid-2', fcState.showOverallTable);
        if (tblWrap) tblWrap.style.display = fcState.showOverallTable ? '' : 'none';
        btnToggleFcTbl.classList.toggle('active', fcState.showOverallTable);
        const sp = btnToggleFcTbl.querySelector('span');
        if (sp) sp.textContent = fcState.showOverallTable ? 'Hide Table' : 'Show Table';
        requestAnimationFrame(() => {
          if (fcState.charts.overallSlab) fcState.charts.overallSlab.resize();
        });
      });
    }

    document.getElementById('fcCompSlabFilter')?.addEventListener('change', (e) => {
      fcState.compSlab = e.target.value;
      renderSlabsSubTab();
    });

    document.querySelectorAll('#fcCompCatPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.compCat = btn.getAttribute('data-fccc');
        document.querySelectorAll('#fcCompCatPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabsSubTab();
      });
    });
    document.querySelectorAll('#fcCompTypePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.compType = btn.getAttribute('data-fcct');
        document.querySelectorAll('#fcCompTypePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabsSubTab();
      });
    });

    // Sub-Tab 2 (Material Life Benchmarking) Controls
    const bindBm = (id, key, isNum = false) => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        fcState[key] = isNum ? (Number(e.target.value) || 12) : e.target.value;
        if (key === 'bmSubGroup') fcState.bmSubCat = 'ALL';
        renderBenchmarkSubTab();
      });
    };
    bindBm('fcBmSlabFilter', 'bmSlab');
    bindBm('fcBmMcFilter', 'bmMc');
    bindBm('fcBmSubGroup', 'bmSubGroup');
    bindBm('fcBmSubCatFilter', 'bmSubCat');
    bindBm('fcBmSpendCat', 'bmSpendCat');
    bindBm('fcBmSort', 'bmSort');
    bindBm('fcBmLimit', 'bmLimit', true);

    document.querySelectorAll('#fcBmUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.bmUnit = btn.getAttribute('data-fcbmu');
        document.querySelectorAll('#fcBmUnitPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderBenchmarkSubTab();
      });
    });
    document.querySelectorAll('#fcBmOrientPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.bmOrient = btn.getAttribute('data-fcbmo');
        document.querySelectorAll('#fcBmOrientPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderBenchmarkSubTab();
      });
    });
    document.getElementById('fcBmSearch')?.addEventListener('input', (e) => {
      fcState.bmSearch = e.target.value.trim().toLowerCase();
      renderBenchmarkSubTab();
    });
    document.getElementById('btnExportFcBmCsv')?.addEventListener('click', exportBmCsv);

    // Sub-Tab 3 (Next-Slab Procurement) Controls
    ['fcProcMcSelect:procMc', 'fcProcSpendCat:procSpendCat', 'fcProcActionFilter:procAction'].forEach(p => {
      const [id, key] = p.split(':');
      document.getElementById(id)?.addEventListener('change', (e) => {
        fcState[key] = e.target.value;
        renderProcurementSubTab();
      });
    });
    document.getElementById('fcProcSearch')?.addEventListener('input', (e) => {
      fcState.procSearch = e.target.value.trim().toLowerCase();
      renderProcurementSubTab();
    });
    document.getElementById('btnExportFcProcCsv')?.addEventListener('click', exportProcCsv);

    // Slide-Over Slab Side Panel Controls
    document.getElementById('btnCloseFcDr')?.addEventListener('click', closeSlabDrawer);
    document.getElementById('fcDrawerBackdrop')?.addEventListener('click', closeSlabDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && fcState.sdOpen) closeSlabDrawer();
    });

    document.querySelectorAll('#fcSdTabs .fc-sd-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.sdTab = btn.getAttribute('data-fcsdt');
        document.querySelectorAll('#fcSdTabs .fc-sd-tab').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('#fcDrawer .fc-sd-pane').forEach(p =>
          p.classList.toggle('active', p.id === `fcSdPane-${fcState.sdTab}`)
        );
        renderSlabDrawer();
      });
    });

    document.getElementById('fcSdScopeSwitch')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val.startsWith('FLEET:')) {
        fcState.sdFleet = val.slice(6);
        fcState.sdMc = 'ALL';
      } else if (val.startsWith('MC:')) {
        const [, eq, mc] = val.split(':');
        fcState.sdFleet = eq;
        fcState.sdMc = mc;
      }
      fcState.sdPickedSubCat = 'ALL';
      fcState.sdBmSubCat = 'ALL';
      renderSlabDrawer();
    });

    document.getElementById('fcSdSlabSwitch')?.addEventListener('change', (e) => {
      fcState.sdSlab = e.target.value;
      fcState.sdPickedSubCat = 'ALL';
      fcState.sdBmSubCat = 'ALL';
      renderSlabDrawer();
    });

    document.querySelectorAll('#fcSdUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.sdUnit = btn.getAttribute('data-fcsdu');
        document.querySelectorAll('#fcSdUnitPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabDrawer();
      });
    });

    document.getElementById('fcSdSubCatFilter')?.addEventListener('change', (e) => {
      fcState.sdPickedSubCat = e.target.value;
      fcState.sdBmSubCat = e.target.value;
      renderSlabDrawer();
    });
    document.getElementById('fcSdSpendCat')?.addEventListener('change', (e) => {
      fcState.sdSpendCat = e.target.value;
      renderSlabDrawer();
    });
    document.getElementById('fcSdSort')?.addEventListener('change', (e) => {
      fcState.sdSort = e.target.value;
      renderSlabDrawer();
    });
    // Unified live search helper across all 3 Side Panel tabs
    const setUnifiedSdSearch = (rawVal, sourceId) => {
      const q = String(rawVal || '').trim().toLowerCase();
      fcState.sdSearch = q;
      fcState.sdBmSearch = q;
      fcState.sdSlSearch = q;
      fcState.sdSlMaterial = null;
      ['fcSdSearch', 'fcSdBmSearch', 'fcSdSlSearch'].forEach(id => {
        if (id === sourceId) return;
        const el = document.getElementById(id);
        if (el) el.value = rawVal || '';
      });
      renderSlabDrawer();
    };
    fcState._setUnifiedSdSearch = setUnifiedSdSearch;

    document.getElementById('fcSdSearch')?.addEventListener('input', (e) => {
      setUnifiedSdSearch(e.target.value, 'fcSdSearch');
    });
    document.getElementById('btnResetFcSd')?.addEventListener('click', () => {
      fcState.sdSpendCat = 'ALL';
      fcState.sdSort = 'spend_desc';
      fcState.sdPickedSubCat = 'ALL';
      fcState.sdBmSubCat = 'ALL';
      const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setV('fcSdSubCatFilter', 'ALL');
      setV('fcSdSpendCat', 'ALL');
      setV('fcSdSort', 'spend_desc');
      setUnifiedSdSearch('', null);
    });
    document.querySelectorAll('#fcSdMatMetricPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.sdMatMetric = btn.getAttribute('data-fcsdmm');
        document.querySelectorAll('#fcSdMatMetricPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabDrawer();
      });
    });

    // Side Panel Tab 2 Benchmark Controls
    ['fcSdBmSubCat:sdBmSubCat', 'fcSdBmSpendCat:sdBmSpendCat', 'fcSdBmSort:sdBmSort'].forEach(p => {
      const [id, key] = p.split(':');
      document.getElementById(id)?.addEventListener('change', (e) => {
        fcState[key] = e.target.value;
        renderSlabDrawer();
      });
    });
    document.getElementById('fcSdBmSearch')?.addEventListener('input', (e) => {
      setUnifiedSdSearch(e.target.value, 'fcSdBmSearch');
    });

    // Side Panel Tab 3 (Material Life by Slab) Controls
    document.getElementById('fcSdSlMatSelect')?.addEventListener('change', (e) => {
      fcState.sdSlMaterial = e.target.value;
      renderSlabDrawer();
    });
    document.getElementById('fcSdSlSubCatFilter')?.addEventListener('change', (e) => {
      fcState.sdSlSubCat = e.target.value;
      fcState.sdSlMaterial = null;
      renderSlabDrawer();
    });
    document.getElementById('fcSdSlSearch')?.addEventListener('input', (e) => {
      setUnifiedSdSearch(e.target.value, 'fcSdSlSearch');
    });
    document.querySelectorAll('#fcSdSlBarModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        fcState.sdSlBarMode = btn.getAttribute('data-fcsdslm');
        document.querySelectorAll('#fcSdSlBarModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderSlabDrawer();
      });
    });

    document.getElementById('btnExportFcSdCsv')?.addEventListener('click', () => {
      downloadCsv(
        `KIM_Slab_Panel_${fcState.sdFleet.replace(/\s+/g, '_')}_${fcState.sdMc}_${fcState.sdSlab.replace(/\s+/g, '_')}.csv`,
        ['Scope', 'Slab', 'Sub-Category', 'Material (UMC)', 'Description', 'Spend Type', 'PO Freq', 'Qty', 'Highest Benchmark (Days)', 'Avg Life (Days)', 'Lowest Life (Days)', 'Highest Benchmark (HMR)', 'Avg Life (HMR)', 'Lowest Life (HMR)', 'Slab Spend (INR)'],
        fcState.lastSdCsvRows
      );
    });
  }

  function exportBmCsv() {
    downloadCsv(
      `KIM_Material_Life_Benchmark_${fcState.fleet.replace(/\s+/g, '_')}_${fcState.bmSlab.replace(/\s+/g, '_')}.csv`,
      ['Fleet', 'Slab(s)', 'Material (UMC)', 'Description', 'Sub-Category', 'Highest Benchmark (Days)', 'Avg Life (Days)', 'Lowest Life (Days)', 'Highest Benchmark (HMR)', 'Avg Life (HMR)', 'Lowest Life (HMR)', 'Best M/C', 'Worst M/C', 'Slab Spend (INR)', 'PO Freq'],
      fcState.lastBmCsvRows
    );
  }

  function exportProcCsv() {
    downloadCsv(
      `KIM_Next_Slab_Procurement_VMI_Plan_${fcState.fleet.replace(/\s+/g, '_')}_${fcState.procMc}.csv`,
      ['Fleet', 'Target Machine(s)', 'Upcoming Slab', 'Material (UMC)', 'Description', 'Sub-Category', 'Spend Type', 'Planning Basis', 'Avg Life (Days)', 'High Benchmark (Days)', 'Planned Qty', 'VMI Available', 'Net Order Qty', 'Est. Cost (INR)', 'VMI Action'],
      fcState.lastProcCsvRows
    );
  }

  // ==========================================================================
  // SUB-TAB 1: FLEET OVERALL SLAB BREAKDOWN + INDIVIDUAL EQUIPMENT SLAB CARDS
  // ==========================================================================
  function renderSlabsSubTab() {
    const poLines = getScopedPoLines();
    const ywLines = getScopedYwLines();
    const slabRows = aggregateBySlab(poLines, ywLines);
    const fleetName = fcState.fleet === 'ALL' ? 'All KIM Fleets (21 Units)' : `${fcState.fleet} Fleet`;

    // 4 Clean KPIs
    const totCap = slabRows.reduce((s, r) => s + r.cap, 0);
    const totNon = slabRows.reduce((s, r) => s + r.nonCap, 0);
    const totGet = slabRows.reduce((s, r) => s + r.get, 0);
    const totAll = totCap + totNon + totGet;
    const totFund = slabRows.reduce((s, r) => s + r.fund, 0);
    const netBal = totFund - totCap;
    const totPos = slabRows.reduce((s, r) => s + r.freq, 0);
    const peakSlab = slabRows.length ? slabRows.reduce((b, r) => r.total > b.total ? r : b, slabRows[0]) : null;

    const kpiEl = document.getElementById('fcKpiGrid');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>${esc(fleetName)} Total Spend</span><i class="fa-solid fa-indian-rupee-sign"></i></div>
          <div class="pl-kpi-val">${fmtCur(totAll)}</div>
          <div class="pl-kpi-sub">CAP ${fmtCur(totCap)} • Non-Cap ${fmtCur(totNon)} • GET ${fmtCur(totGet)}</div>
        </div>
        <div class="pl-kpi-card ${netBal >= 0 ? 'pl-accent-green' : 'pl-accent-red'}">
          <div class="pl-kpi-top"><span>Allocated CAP Fund vs. FMC</span><i class="fa-solid fa-scale-unbalanced"></i></div>
          <div class="pl-kpi-val" style="color:${netBal >= 0 ? '#059669' : '#dc2626'};">${fmtCur(netBal)}</div>
          <div class="pl-kpi-sub">Fund: <strong>${fmtCur(totFund)}</strong> vs. CAP Spend <strong>${fmtCur(totCap)}</strong></div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Active Slabs &amp; PO Frequency</span><i class="fa-solid fa-layer-group"></i></div>
          <div class="pl-kpi-val">${slabRows.length} Slabs • ${fmtNum(totPos)} POs</div>
          <div class="pl-kpi-sub">Click any slab bar below to drill into Sub-Categories</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>Peak Consumption Slab</span><i class="fa-solid fa-fire"></i></div>
          <div class="pl-kpi-val">${peakSlab ? esc(peakSlab.slab) : '—'}</div>
          <div class="pl-kpi-sub">${peakSlab ? `${fmtCur(peakSlab.total)} (${fmtNum(peakSlab.freq)} POs • ${peakSlab.umcs.size} UMCs)` : '—'}</div>
        </div>
      `;
    }

    // CARD 1: FLEET OVERALL / MACHINE-WISE SLAB BREAKDOWN (CAP / NON-CAP / GET)
    const fleetMachines = (getData().fleetMeta || []).filter(u => {
      if (fcState.fleet !== 'ALL' && u.equipment !== fcState.fleet) return false;
      if (fcState.cohort !== 'ALL' && u.fleet_cohort !== fcState.cohort) return false;
      if (fcState.dashMc !== 'ALL' && u.mc !== fcState.dashMc) return false;
      return true;
    });

    if (fcState.dashMc !== 'ALL') {
      fcState.overallMc = fcState.dashMc;
    } else if (fcState.overallMc !== 'ALL' && !fleetMachines.some(u => u.mc === fcState.overallMc)) {
      fcState.overallMc = 'ALL';
    }

    const activeMc = fcState.overallMc || 'ALL';
    const selUnit = activeMc !== 'ALL' ? fleetMachines.find(u => u.mc === activeMc) : null;
    const eqShortMap = {
      'DUMPER': 'DMP',
      'TRACK DOZER': 'TDZ',
      'WHEEL LOADER': 'WLD',
      'WHEEL DOZER': 'WDZ',
      'GRADER': 'GRD',
      'WATER SPRINKLER': 'SPK'
    };

    const mcTabsEl = document.getElementById('fcOverallMcTabs');
    if (mcTabsEl) {
      const allLbl = fcState.fleet === 'ALL'
        ? `All Fleet (${fleetMachines.length})`
        : `All ${fcState.fleet} (${fleetMachines.length})`;
      const showAllTab = fcState.dashMc === 'ALL';
      mcTabsEl.innerHTML =
        `<span class="fc-mc-tabs-label"><i class="fa-solid fa-truck-monster"></i> Machines:</span>` +
        (showAllTab
          ? `<button type="button" class="fc-mc-tab ${activeMc === 'ALL' ? 'active' : ''}" data-fcmc="ALL">${esc(allLbl)}</button>`
          : '') +
        fleetMachines.map(u => {
          const isNew = u.fleet_cohort === 'New Fleet';
          const isRet = u.mc === '60243';
          const tagTxt = isRet ? 'Ret.' : (isNew ? 'New' : 'Old');
          const tagCls = isNew ? 'fc-mc-tag fc-mc-tag-new' : 'fc-mc-tag';
          const eqPrefix = fcState.fleet === 'ALL' ? `<span style="opacity:0.75;font-size:9.5px;">${eqShortMap[u.equipment] || u.equipment}</span> ` : '';
          const tip = `${u.mc} • ${u.equipment} (${u.model}) • ${u.fleet_cohort} • Cust No: ${u.cust_no || '—'} • Peak SMR: ${fmtNum(u.max_smr || 0)}`;
          return `<button type="button" class="fc-mc-tab ${activeMc === u.mc ? 'active' : ''}" data-fcmc="${esc(u.mc)}" title="${esc(tip)}">${eqPrefix}<span>${esc(u.mc)}</span><span class="${tagCls}">${tagTxt}</span></button>`;
        }).join('');

      mcTabsEl.querySelectorAll('.fc-mc-tab').forEach(btn => {
        btn.addEventListener('click', () => {
          fcState.overallMc = btn.getAttribute('data-fcmc') || 'ALL';
          renderSlabsSubTab();
        });
      });
    }

    const card1PoLines = activeMc === 'ALL' ? poLines : poLines.filter(r => r.mc === activeMc);
    const card1YwLines = activeMc === 'ALL' ? ywLines : ywLines.filter(r => r.mc === activeMc);
    const card1SlabRows = aggregateBySlab(card1PoLines, card1YwLines);
    const card1ScopeLabel = selUnit ? `M/C ${selUnit.mc} (${selUnit.equipment})` : fleetName;
    const activeDrawerFleet = selUnit ? selUnit.equipment : fcState.fleet;

    // Export cache reflects current Card 1 machine/fleet scope
    fcState.lastSlabCsvRows = card1SlabRows.map(r => [
      card1ScopeLabel, r.slab, r.mcs.size, r.cap.toFixed(2), r.nonCap.toFixed(2), r.get.toFixed(2),
      r.total.toFixed(2), r.fund.toFixed(2), r.freq
    ]);

    const tEl = document.getElementById('fcOverallSlabTitle');
    if (tEl) {
      tEl.innerHTML = selUnit
        ? `<i class="fa-solid fa-chart-bar" style="color:var(--brand-blue);"></i> M/C ${esc(selUnit.mc)} (${esc(selUnit.equipment)} • ${esc(selUnit.model)} • ${esc(selUnit.fleet_cohort)}) Slab Breakdown — CAP, NON-CAP &amp; GET`
        : `<i class="fa-solid fa-chart-bar" style="color:var(--brand-blue);"></i> ${esc(fleetName)} (${fleetMachines.length} Units) Overall Slab Breakdown — CAP, NON-CAP &amp; GET`;
    }

    const sEl = document.getElementById('fcOverallSlabSub');
    if (sEl) {
      const c1Cap = card1SlabRows.reduce((s, r) => s + r.cap, 0);
      const c1Non = card1SlabRows.reduce((s, r) => s + r.nonCap, 0);
      const c1Get = card1SlabRows.reduce((s, r) => s + r.get, 0);
      const c1Fund = card1SlabRows.reduce((s, r) => s + r.fund, 0);
      const c1Pos = card1SlabRows.reduce((s, r) => s + r.freq, 0);
      sEl.innerHTML = selUnit
        ? `<strong>${esc(selUnit.mc)}</strong> (${esc(selUnit.cust_no || '—')} • SMR ${fmtNum(selUnit.max_smr || 0)}): CAP <strong>${fmtCur(c1Cap)}</strong> • Non-Cap <strong>${fmtCur(c1Non)}</strong> • GET <strong>${fmtCur(c1Get)}</strong> • Fund <strong>${fmtCur(c1Fund)}</strong> (${fmtNum(c1Pos)} POs) — click any slab bar for Side Panel`
        : `Combined across <strong>${fleetMachines.length} units</strong> — click any machine tab below to isolate a single machine, or click any slab bar to open the Slab Side Panel`;
    }

    const overallCanvas = document.getElementById('chartFcOverallSlab');
    if (overallCanvas && window.Chart) {
      if (fcState.charts.overallSlab) fcState.charts.overallSlab.destroy();
      const stacked = fcState.overallBarStyle === 'stacked';
      const labels = card1SlabRows.map(r => r.slab);

      fcState.charts.overallSlab = new Chart(overallCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'CAP (FMC)', data: card1SlabRows.map(r => Math.round(r.cap)), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 4 },
            { label: 'NON-CAP', data: card1SlabRows.map(r => Math.round(r.nonCap)), backgroundColor: 'rgba(245, 158, 11, 0.88)', borderRadius: 4 },
            { label: 'GET', data: card1SlabRows.map(r => Math.round(r.get)), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 4 },
            {
              label: 'Allocated CAP Fund',
              data: card1SlabRows.map(r => Math.round(r.fund)),
              type: 'line',
              borderColor: '#10b981',
              borderDash: [5, 4],
              borderWidth: 2.2,
              pointRadius: 3.5,
              backgroundColor: '#10b981'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const s = labels[els[0].index];
            if (s) openSlabDrawer(activeDrawerFleet, activeMc, s);
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                footer: (items) => {
                  const idx = items?.[0]?.dataIndex;
                  const row = card1SlabRows[idx];
                  if (!row) return 'Click bar to open Slab Side Panel';
                  const mList = [...row.mcs].sort();
                  const mTxt = mList.length <= 6 ? mList.join(', ') : `${mList.slice(0, 6).join(', ')} (+${mList.length - 6})`;
                  return `Units (${mList.length}): ${mTxt}\nClick bar to open ${activeMc === 'ALL' ? 'Fleet' : activeMc} ${row.slab} Side Panel`;
                }
              }
            }
          },
          scales: {
            x: { stacked, grid: { display: false }, ticks: { font: { size: 10.5, weight: 700 } } },
            y: { stacked, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });
    }

    const overallTbody = document.getElementById('tbodyFcOverallSlab');
    if (overallTbody) {
      if (!card1SlabRows.length) {
        overallTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">No slab consumption data for this selection.</td></tr>`;
      } else {
        overallTbody.innerHTML = card1SlabRows.map(r => {
          const mList = [...r.mcs].sort().join(', ');
          return `
          <tr data-fcos-slab="${esc(r.slab)}" class="pl-row-clickable" title="Click to open ${esc(card1ScopeLabel)} ${esc(r.slab)} Sub-Category Side Panel">
            <td>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:5px;">
                <strong>${esc(r.slab)}</strong>
                <i class="fa-solid fa-up-right-from-square" style="font-size:10px;color:var(--brand-blue);opacity:0.8;"></i>
              </div>
            </td>
            <td class="num" title="${esc(mList)}">${r.mcs.size}</td>
            <td class="num">${fmtCur(r.cap)}</td>
            <td class="num">${fmtCur(r.nonCap)}</td>
            <td class="num">${fmtCur(r.get)}</td>
            <td class="num"><strong style="color:var(--brand-blue);">${fmtCur(r.total)}</strong></td>
            <td class="num">${fmtNum(r.freq)}</td>
          </tr>
        `;
        }).join('');

        overallTbody.querySelectorAll('tr[data-fcos-slab]').forEach(tr => {
          tr.addEventListener('click', () => openSlabDrawer(activeDrawerFleet, activeMc, tr.getAttribute('data-fcos-slab')));
        });
      }
    }

    // CARD 2: EQUIPMENT-WISE SLAB TREND COMPARISON INSIDE SELECTED FLEET
    const allSlabPoLines = getScopedPoLines(null, null, true);
    const allSlabList = Array.from(new Set(allSlabPoLines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
    renderEquipmentComparisonChart(allSlabPoLines, allSlabList);

    // CARD 3: INDIVIDUAL EQUIPMENT SLAB BREAKDOWN MINI-CARDS GRID
    renderIndividualEquipmentSlabCards(poLines, ywLines);
  }

  function renderEquipmentComparisonChart(poLines, allSlabs) {
    const canvas = document.getElementById('chartFcEquipCompare');
    const titleEl = document.getElementById('fcEquipCompareTitle');
    const subEl = document.getElementById('fcEquipCompareSub');
    const stripEl = document.getElementById('fcCompClickStrip');
    const typePillsEl = document.getElementById('fcCompTypePills');
    if (!canvas || !window.Chart) return;
    if (fcState.charts.equipCompare) fcState.charts.equipCompare.destroy();

    const fleetMeta = getData().fleetMeta || [];
    const isFleetCompare = fcState.fleet === 'ALL';
    const pickedSlab = fcState.compSlab || 'ALL';

    // Keep dropdown options synced with active slabs in current fleet/cohort
    const compSlSel = document.getElementById('fcCompSlabFilter');
    if (compSlSel) {
      const prevVal = pickedSlab;
      compSlSel.innerHTML = `<option value="ALL">All Slabs (Trend)</option>` +
        allSlabs.map(s => `<option value="${esc(s)}">Compare in ${esc(s)}</option>`).join('');
      if (prevVal !== 'ALL' && allSlabs.includes(prevVal)) {
        compSlSel.value = prevVal;
      } else {
        compSlSel.value = 'ALL';
        fcState.compSlab = 'ALL';
      }
    }

    const activeSlab = fcState.compSlab || 'ALL';

    // MODE B: SINGLE SLAB HEAD-TO-HEAD MACHINE COMPARISON (CAP / NON-CAP / GET)
    if (activeSlab !== 'ALL') {
      if (typePillsEl) typePillsEl.style.display = 'none';
      const slabPo = poLines.filter(r => r.slab === activeSlab);
      const catFiltered = fcState.compCat === 'ALL' ? slabPo : slabPo.filter(r => r.category === fcState.compCat);

      const entityKeys = isFleetCompare
        ? FLEET_ORDER.filter(eq => catFiltered.some(r => r.equipment === eq))
        : fleetMeta
          .filter(u => u.equipment === fcState.fleet && (fcState.cohort === 'ALL' || u.fleet_cohort === fcState.cohort))
          .map(u => u.mc)
          .filter(mc => catFiltered.some(r => r.mc === mc));

      if (titleEl) {
        titleEl.innerHTML = isFleetCompare
          ? `<i class="fa-solid fa-code-compare" style="color:#10b981;"></i> Fleet-to-Fleet Comparison in ${esc(activeSlab)} — CAP, NON-CAP &amp; GET`
          : `<i class="fa-solid fa-code-compare" style="color:#10b981;"></i> ${esc(fcState.fleet)} Machine-to-Machine Comparison in ${esc(activeSlab)}`;
      }
      if (subEl) {
        subEl.textContent = isFleetCompare
          ? `Direct ${activeSlab} comparison across fleets — click any fleet bar or pill below to open its ${activeSlab} Sub-Category & Materials Side Panel`
          : `Head-to-head ${activeSlab} spend across every ${fcState.fleet} machine — click any machine bar to open that exact machine's ${activeSlab} Category, Sub-Category & Materials Side Panel`;
      }

      const labels = entityKeys.map(k => {
        if (isFleetCompare) return k;
        const u = fleetMeta.find(x => x.mc === k);
        return `${k} (${u?.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})`;
      });

      const sumCat = (key, cat) => Math.round(
        slabPo
          .filter(r => (isFleetCompare ? r.equipment === key : r.mc === key) && (!cat || r.category === cat))
          .reduce((acc, r) => acc + (Number(r.total_consumption) || 0), 0)
      );

      let datasets = [];
      let stacked = false;
      if (fcState.compCat === 'ALL') {
        stacked = true;
        datasets = [
          { label: 'CAP (FMC)', data: entityKeys.map(k => sumCat(k, 'Cap Consumption')), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 4 },
          { label: 'NON-CAP', data: entityKeys.map(k => sumCat(k, 'NON-Cap Consumption')), backgroundColor: 'rgba(245, 158, 11, 0.88)', borderRadius: 4 },
          { label: 'GET', data: entityKeys.map(k => sumCat(k, 'GET')), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 4 }
        ];
      } else {
        const col = fcState.compCat === 'Cap Consumption'
          ? 'rgba(29, 111, 242, 0.88)'
          : (fcState.compCat === 'NON-Cap Consumption' ? 'rgba(245, 158, 11, 0.88)' : 'rgba(239, 68, 68, 0.84)');
        datasets = [
          { label: `${fcState.compCat} (${activeSlab})`, data: entityKeys.map(k => sumCat(k, fcState.compCat)), backgroundColor: col, borderRadius: 5, maxBarThickness: 54 }
        ];
      }

      fcState.charts.equipCompare = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const key = entityKeys[els[0].index];
            if (!key) return;
            if (isFleetCompare) openSlabDrawer(key, 'ALL', activeSlab);
            else openSlabDrawer(fcState.fleet, key, activeSlab);
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}`,
                footer: () => `Click bar to inspect this machine's ${activeSlab} Category, Sub-Category & Materials in Side Panel`
              }
            }
          },
          scales: {
            x: { stacked, grid: { display: false }, ticks: { font: { size: 10.5, weight: 700 } } },
            y: { stacked, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });

      if (stripEl) {
        stripEl.innerHTML =
          `<span style="font-size:10.5px;font-weight:700;color:var(--text-muted);margin-right:4px;">Inspect ${esc(activeSlab)} Panel:</span>` +
          entityKeys.map(k =>
            `<button type="button" class="fc-slab-pill" data-comp-open="${esc(isFleetCompare ? k : fcState.fleet)}|${esc(isFleetCompare ? 'ALL' : k)}|${esc(activeSlab)}">${esc(k)}</button>`
          ).join('') +
          `<button type="button" class="fc-slab-pill active" id="btnCompBackTrend" style="margin-left:auto;"><i class="fa-solid fa-rotate-left"></i> All Slabs Trend</button>`;

        stripEl.querySelectorAll('button[data-comp-open]').forEach(btn => {
          btn.addEventListener('click', () => {
            const [eq, mc, sl] = btn.getAttribute('data-comp-open').split('|');
            openSlabDrawer(eq, mc, sl);
          });
        });
        stripEl.querySelector('#btnCompBackTrend')?.addEventListener('click', () => {
          fcState.compSlab = 'ALL';
          if (compSlSel) compSlSel.value = 'ALL';
          renderSlabsSubTab();
        });
      }
      return;
    }

    // MODE A: ALL SLABS TREND COMPARISON ACROSS MACHINES (OR FLEETS WHEN ALL FLEET)
    if (typePillsEl) typePillsEl.style.display = '';
    const catFiltered = fcState.compCat === 'ALL'
      ? poLines
      : poLines.filter(r => r.category === fcState.compCat);

    if (titleEl) {
      titleEl.innerHTML = isFleetCompare
        ? `<i class="fa-solid fa-code-compare" style="color:#10b981;"></i> Fleet-to-Fleet Slab Trend Comparison (Select a Fleet above to compare individual machines)`
        : `<i class="fa-solid fa-code-compare" style="color:#10b981;"></i> ${esc(fcState.fleet)} Machine-to-Machine Slab Trend Comparison`;
    }
    if (subEl) {
      subEl.textContent = isFleetCompare
        ? 'Compare SLAB 1–9 consumption curves across all 6 fleets, or pick a Slab filter above — click any point/bar to open its Slab Side Panel'
        : `Compare SLAB 1–9 trends across every ${fcState.fleet} machine (${fcState.compCat === 'ALL' ? 'Total Spend' : fcState.compCat}) — click any machine point/bar to open that machine's Slab Side Panel`;
    }

    const seriesKeys = isFleetCompare
      ? FLEET_ORDER.filter(eq => catFiltered.some(r => r.equipment === eq))
      : fleetMeta
        .filter(u => u.equipment === fcState.fleet && (fcState.cohort === 'ALL' || u.fleet_cohort === fcState.cohort))
        .map(u => u.mc)
        .filter(mc => catFiltered.some(r => r.mc === mc));

    const datasets = seriesKeys.map((key, idx) => {
      const color = UNIT_PALETTE[idx % UNIT_PALETTE.length];
      const uMeta = fleetMeta.find(u => u.mc === key);
      const lbl = isFleetCompare ? key : `${key} (${uMeta?.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})`;
      const data = allSlabs.map(s => {
        const sum = catFiltered
          .filter(r => r.slab === s && (isFleetCompare ? r.equipment === key : r.mc === key))
          .reduce((acc, r) => acc + (Number(r.total_consumption) || 0), 0);
        return sum > 0 ? Math.round(sum) : (fcState.compType === 'line' ? null : 0);
      });
      return {
        label: lbl,
        data,
        borderColor: color,
        backgroundColor: fcState.compType === 'line' ? color : `${color}cc`,
        borderWidth: fcState.compType === 'line' ? 2.4 : 1,
        tension: 0.25,
        pointRadius: fcState.compType === 'line' ? 4 : 0,
        borderRadius: 4,
        spanGaps: false
      };
    });

    fcState.charts.equipCompare = new Chart(canvas.getContext('2d'), {
      type: fcState.compType,
      data: { labels: allSlabs, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, els) => {
          if (!els || !els.length) return;
          const s = allSlabs[els[0].index];
          const dsIdx = els[0].datasetIndex;
          const key = seriesKeys[dsIdx];
          if (s && key) {
            if (isFleetCompare) openSlabDrawer(key, 'ALL', s);
            else openSlabDrawer(fcState.fleet, key, s);
          }
        },
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
          tooltip: {
            callbacks: {
              label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}`,
              footer: () => 'Click any point/bar to open that exact Machine + Slab Side Panel'
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 700 } } },
          y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
        }
      }
    });

    if (stripEl) {
      stripEl.innerHTML =
        `<span style="font-size:10.5px;font-weight:700;color:var(--text-muted);margin-right:4px;">Quick Slab Compare:</span>` +
        allSlabs.map(s =>
          `<button type="button" class="fc-slab-pill" data-comp-pickslab="${esc(s)}">${esc(s)}</button>`
        ).join('');
      stripEl.querySelectorAll('button[data-comp-pickslab]').forEach(btn => {
        btn.addEventListener('click', () => {
          fcState.compSlab = btn.getAttribute('data-comp-pickslab');
          if (compSlSel) compSlSel.value = fcState.compSlab;
          renderSlabsSubTab();
        });
      });
    }
  }

  function renderIndividualEquipmentSlabCards(poLines, ywLines) {
    const gridEl = document.getElementById('fcEquipCardsGrid');
    const titleEl = document.getElementById('fcEquipGridTitle');
    const cntBadge = document.getElementById('fcEquipCountBadge');
    if (!gridEl) return;

    // Destroy previous mini-charts cleanly
    fcState.equipCharts.forEach(ch => { try { ch.destroy(); } catch (_) {} });
    fcState.equipCharts = [];

    const fleetMeta = (getData().fleetMeta || []).filter(u => {
      if (fcState.fleet !== 'ALL' && u.equipment !== fcState.fleet) return false;
      if (fcState.cohort !== 'ALL' && u.fleet_cohort !== fcState.cohort) return false;
      if (fcState.dashMc !== 'ALL' && u.mc !== fcState.dashMc) return false;
      return true;
    });

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-truck-monster" style="color:#f59e0b;"></i> Individual Equipment Slab Breakdown — ${esc(fcState.fleet === 'ALL' ? 'All Fleets' : fcState.fleet)} (${fleetMeta.length} Units)`;
    }
    if (cntBadge) cntBadge.textContent = `${fleetMeta.length} Units`;

    if (!fleetMeta.length) {
      gridEl.innerHTML = `<div style="padding:24px;color:var(--text-muted);text-align:center;">No machines match the current fleet &amp; cohort selection.</div>`;
      return;
    }

    // Build HTML cards first
    const cardData = fleetMeta.map(u => {
      const mPos = poLines.filter(r => r.mc === u.mc);
      const mYw = ywLines.filter(r => r.mc === u.mc);
      const mSlabs = aggregateBySlab(mPos, mYw);
      const mTotal = mSlabs.reduce((s, r) => s + r.total, 0);
      const mCap = mSlabs.reduce((s, r) => s + r.cap, 0);
      const mNon = mSlabs.reduce((s, r) => s + r.nonCap, 0);
      const mGet = mSlabs.reduce((s, r) => s + r.get, 0);
      const curSlabNum = Math.max(1, Math.floor((u.max_smr || 0) / (u.slab_step || 5000)) + 1);
      return { u, mSlabs, mTotal, mCap, mNon, mGet, curSlab: `SLAB ${curSlabNum}` };
    });

    gridEl.innerHTML = cardData.map((d, idx) => {
      const isRetired = d.u.mc === '60243';
      const cohCls = d.u.fleet_cohort === 'New Fleet' ? 'badge-green' : 'badge-neutral';
      const slabChips = d.mSlabs.map(s =>
        `<button type="button" class="fc-slab-pill" style="padding:2px 7px;font-size:10px;" data-eq-open="${esc(d.u.equipment)}|${esc(d.u.mc)}|${esc(s.slab)}">${esc(s.slab)}</button>`
      ).join('');

      return `
        <div class="fc-equip-card ${isRetired ? 'pl-row-retired' : ''}">
          <div class="fc-equip-card-head">
            <div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <strong style="font-size:13.5px;color:var(--text-primary);">${esc(d.u.mc)}</strong>
                <span class="badge ${cohCls}" style="font-size:9.5px;padding:1px 6px;">${d.u.fleet_cohort === 'New Fleet' ? 'New Fleet' : 'Old Fleet'}</span>
                ${isRetired ? `<span class="badge badge-neutral" style="font-size:9.5px;padding:1px 6px;">Retired (Jul 2017)</span>` : `<span class="badge badge-blue" style="font-size:9.5px;padding:1px 6px;">${esc(d.curSlab)} • ${fmtNum(d.u.max_smr, 0)} SMR</span>`}
              </div>
              <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">${esc(d.u.equipment)} • ${esc(d.u.model)} • ${esc(d.u.cust_no || '—')}</div>
            </div>
            <div style="text-align:right;">
              <div style="font-size:13.5px;font-weight:800;color:var(--brand-blue);">${fmtCur(d.mTotal)}</div>
              <div style="font-size:9.5px;color:var(--text-muted);">CAP ${fmtCur(d.mCap)} • NC ${fmtCur(d.mNon)} • GET ${fmtCur(d.mGet)}</div>
            </div>
          </div>
          <div class="fc-equip-chart-box">
            <canvas id="chartFcEquip_${idx}"></canvas>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding-top:4px;border-top:1px dashed var(--border-light);">
            <span style="font-size:10px;font-weight:700;color:var(--text-muted);margin-right:3px;">Inspect Slab:</span>
            ${slabChips || '<span style="font-size:10px;color:var(--text-muted);">No slab POs</span>'}
          </div>
        </div>
      `;
    }).join('');

    // Wire slab pill buttons inside each machine card
    gridEl.querySelectorAll('button[data-eq-open]').forEach(btn => {
      btn.addEventListener('click', () => {
        const [eq, mc, slab] = btn.getAttribute('data-eq-open').split('|');
        openSlabDrawer(eq, mc, slab);
      });
    });

    // Render mini Chart.js stacked bar graph for each equipment
    if (window.Chart) {
      cardData.forEach((d, idx) => {
        const canvas = document.getElementById(`chartFcEquip_${idx}`);
        if (!canvas || !d.mSlabs.length) return;
        const labels = d.mSlabs.map(s => s.slab);
        const ch = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [
              { label: 'CAP (FMC)', data: d.mSlabs.map(s => Math.round(s.cap)), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 3 },
              { label: 'NON-CAP', data: d.mSlabs.map(s => Math.round(s.nonCap)), backgroundColor: 'rgba(245, 158, 11, 0.88)', borderRadius: 3 },
              { label: 'GET', data: d.mSlabs.map(s => Math.round(s.get)), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 3 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            onClick: (_evt, els) => {
              if (!els || !els.length) return;
              const pickedSlab = labels[els[0].index];
              if (pickedSlab) openSlabDrawer(d.u.equipment, d.u.mc, pickedSlab);
            },
            plugins: {
              legend: { display: idx < 2, position: 'top', labels: { boxWidth: 8, font: { size: 9.5, weight: 600 } } },
              tooltip: {
                callbacks: {
                  footer: () => `Click bar to open ${d.u.mc} Slab Sub-Category Side Panel`
                }
              }
            },
            scales: {
              x: { stacked: true, grid: { display: false }, ticks: { font: { size: 9.5, weight: 700 } } },
              y: { stacked: true, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 9.5 }, maxTicksLimit: 5 } }
            }
          }
        });
        fcState.equipCharts.push(ch);
      });
    }
  }

  // ==========================================================================
  // SLIDE-OVER SLAB DEEP-DIVE SIDE PANEL (2 TABS: SUB-CAT->MATERIALS & BENCHMARK)
  // ==========================================================================
  function openSlabDrawer(fleet, mc, slab) {
    fcState.sdOpen = true;
    fcState.sdFleet = fleet || 'DUMPER';
    fcState.sdMc = mc || 'ALL';
    fcState.sdSlab = slab || 'SLAB 4';
    fcState.sdPickedSubCat = 'ALL';
    fcState.sdBmSubCat = 'ALL';
    fcState.sdSearch = '';
    fcState.sdBmSearch = '';
    fcState.sdSlSearch = '';
    ['fcSdSearch', 'fcSdBmSearch', 'fcSdSlSearch'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    const drawer = document.getElementById('fcDrawer');
    const backdrop = document.getElementById('fcDrawerBackdrop');
    if (backdrop) backdrop.classList.add('open');
    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
    }
    renderSlabDrawer();
  }

  function closeSlabDrawer() {
    fcState.sdOpen = false;
    const drawer = document.getElementById('fcDrawer');
    const backdrop = document.getElementById('fcDrawerBackdrop');
    if (backdrop) backdrop.classList.remove('open');
    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
    }
  }

  function renderSlabDrawer() {
    if (!fcState.sdOpen) return;
    const cc = getData().capConsumption || [];
    const fleetMeta = getData().fleetMeta || [];
    const vmiMap = getVmiMap();

    // Populate Scope Switcher (Fleet Overall + Individual M/Cs in that fleet)
    const scopeSel = document.getElementById('fcSdScopeSwitch');
    if (scopeSel) {
      let opts = `<optgroup label="Fleet Overall">`;
      opts += `<option value="FLEET:ALL">All Fleets Overall</option>`;
      FLEET_ORDER.forEach(eq => { opts += `<option value="FLEET:${esc(eq)}">${esc(eq)} Fleet Overall</option>`; });
      opts += `</optgroup>`;
      const mcsForGroup = fleetMeta.filter(u => fcState.sdFleet === 'ALL' || u.equipment === fcState.sdFleet);
      opts += `<optgroup label="Individual Equipment (M/C)">`;
      mcsForGroup.forEach(u => {
        opts += `<option value="MC:${esc(u.equipment)}:${esc(u.mc)}">${esc(u.mc)} (${esc(u.equipment)})</option>`;
      });
      opts += `</optgroup>`;
      scopeSel.innerHTML = opts;
      scopeSel.value = fcState.sdMc === 'ALL' ? `FLEET:${fcState.sdFleet}` : `MC:${fcState.sdFleet}:${fcState.sdMc}`;
    }

    // All PO lines for this Fleet/M/C across all slabs (for Slab Switcher dropdown)
    const scopeAllSlabsLines = cc.filter(r => {
      if (!r.equipment || r.equipment === 'OTHER' || !r.slab || r.slab === 'Unassigned') return false;
      if (fcState.sdFleet !== 'ALL' && r.equipment !== fcState.sdFleet) return false;
      if (fcState.sdMc !== 'ALL' && r.mc !== fcState.sdMc) return false;
      if (fcState.cohort !== 'ALL' && r.fleet_cohort !== fcState.cohort) return false;
      if (fcState.year !== 'ALL' && r.year !== fcState.year) return false;
      return true;
    });
    const availSlabs = Array.from(new Set(scopeAllSlabsLines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
    if (availSlabs.length && !availSlabs.includes(fcState.sdSlab)) {
      fcState.sdSlab = availSlabs[0];
    }
    const slabSel = document.getElementById('fcSdSlabSwitch');
    if (slabSel) {
      slabSel.innerHTML = availSlabs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
      slabSel.value = fcState.sdSlab;
    }

    // Filter to exact chosen Slab (or unified cross-slab search lines when searching!)
    const slabLinesRaw = scopeAllSlabsLines.filter(r => r.slab === fcState.sdSlab);
    const activeSearch = fcState.sdSearch || '';
    const isUnifiedSearch = Boolean(activeSearch);
    const searchMatchedAllSlabs = isUnifiedSearch
      ? scopeAllSlabsLines.filter(r => {
        const sc = r.sub_category || 'Maintenance Consumable';
        const hay = `${r.material} ${r.umc_no || ''} ${r.description} ${sc} ${r.material_category} ${r.slab}`.toLowerCase();
        return hay.includes(activeSearch);
      })
      : slabLinesRaw;

    const scopeShortName = fcState.sdMc !== 'ALL'
      ? `M/C ${fcState.sdMc} (${fcState.sdFleet})`
      : (fcState.sdFleet === 'ALL' ? 'All Fleets' : `${fcState.sdFleet} Fleet`);
    const scopeTitle = `${scopeShortName} — ${fcState.sdSlab}`;

    const tEl = document.getElementById('fcSdTitle');
    const subEl = document.getElementById('fcSdSub');
    if (tEl) {
      tEl.textContent = isUnifiedSearch
        ? `${scopeShortName} — Live Search: "${activeSearch.toUpperCase()}" (All Slabs)`
        : `${scopeTitle} Deep-Dive`;
    }
    if (subEl) {
      subEl.textContent = isUnifiedSearch
        ? `Found ${fmtNum(searchMatchedAllSlabs.length)} PO lines across ALL slabs of ${scopeShortName} • All charts & tabs updated live`
        : `${fmtNum(slabLinesRaw.length)} PO lines in ${fcState.sdSlab} • Switch tabs for Sub-Category Materials, Benchmarks & Slab-by-Slab Life`;
    }

    // Render Prev/Next Slab & Tab Navigation Bar inside #fcDrawer
    const fcDr = document.getElementById('fcDrawer');
    const fcHdr = fcDr?.querySelector('.ml-cd-header');
    if (fcDr && fcHdr) {
      let stepBar = fcDr.querySelector('.drawer-step-bar');
      if (!stepBar) {
        stepBar = document.createElement('div');
        stepBar.className = 'drawer-step-bar';
        fcHdr.insertAdjacentElement('afterend', stepBar);
      }
      const sIdx = availSlabs.indexOf(fcState.sdSlab);
      const prevSlab = sIdx > 0 ? availSlabs[sIdx - 1] : null;
      const nextSlab = sIdx >= 0 && sIdx < availSlabs.length - 1 ? availSlabs[sIdx + 1] : null;
      const tabOrder = ['subcat', 'benchmark', 'mat-slabs'];
      const tIdx = tabOrder.indexOf(fcState.sdTab);
      const prevTab = tIdx > 0 ? tabOrder[tIdx - 1] : null;
      const nextTab = tIdx >= 0 && tIdx < tabOrder.length - 1 ? tabOrder[tIdx + 1] : null;

      stepBar.innerHTML = `
        <div class="abp-mnav-left">
          <button type="button" class="abp-mnav-btn" id="btnFcPrevSlab" ${prevSlab ? '' : 'disabled'}><i class="fa-solid fa-chevron-left"></i> ${prevSlab ? esc(prevSlab) : 'Prev Slab'}</button>
          <span class="abp-mnav-pos">${esc(fcState.sdSlab)} (${sIdx >= 0 ? sIdx + 1 : 1}/${Math.max(1, availSlabs.length)})</span>
          <button type="button" class="abp-mnav-btn" id="btnFcNextSlab" ${nextSlab ? '' : 'disabled'}>${nextSlab ? esc(nextSlab) : 'Next Slab'} <i class="fa-solid fa-chevron-right"></i></button>
        </div>
        <div class="abp-mnav-right">
          <button type="button" class="abp-mnav-btn" id="btnFcPrevTab" ${prevTab ? '' : 'disabled'}><i class="fa-solid fa-arrow-left"></i> Prev View</button>
          <button type="button" class="abp-mnav-btn" id="btnFcNextTab" ${nextTab ? '' : 'disabled'}>Next View <i class="fa-solid fa-arrow-right"></i></button>
        </div>
      `;
      stepBar.querySelector('#btnFcPrevSlab')?.addEventListener('click', () => { if (prevSlab) openSlabDrawer(fcState.sdFleet, fcState.sdMc, prevSlab); });
      stepBar.querySelector('#btnFcNextSlab')?.addEventListener('click', () => { if (nextSlab) openSlabDrawer(fcState.sdFleet, fcState.sdMc, nextSlab); });
      const switchDrawerTab = (t) => {
        if (!t) return;
        fcState.sdTab = t;
        document.querySelectorAll('#fcSdTabs .fc-sd-tab').forEach(b => b.classList.toggle('active', b.getAttribute('data-fcsdt') === t));
        document.querySelectorAll('#fcDrawer .fc-sd-pane').forEach(p => p.classList.toggle('active', p.id === `fcSdPane-${t}`));
        renderSlabDrawer();
      };
      stepBar.querySelector('#btnFcPrevTab')?.addEventListener('click', () => switchDrawerTab(prevTab));
      stepBar.querySelector('#btnFcNextTab')?.addEventListener('click', () => switchDrawerTab(nextTab));
    }

    // Shared 4 KPIs (live-updates to search matches across all slabs when searching!)
    const kpiSource = searchMatchedAllSlabs;
    const totCap = kpiSource.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const totNon = kpiSource.filter(r => r.category === 'NON-Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const totGet = kpiSource.filter(r => r.category === 'GET').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const totSpend = totCap + totNon + totGet;
    const uniqUmcs = new Set(kpiSource.map(r => r.material)).size;
    const matchedSlabsSet = new Set(kpiSource.map(r => r.slab).filter(Boolean));

    const subCatTotals = {};
    kpiSource.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      subCatTotals[sc] = (subCatTotals[sc] || 0) + (Number(r.total_consumption) || 0);
    });
    const topSc = Object.entries(subCatTotals).sort((a, b) => b[1] - a[1])[0];

    const kpiEl = document.getElementById('fcSdKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="ml-cd-kpi">
          <div class="ml-cd-kpi-lbl">${isUnifiedSearch ? 'Matched Spend (All Slabs)' : `${esc(fcState.sdSlab)} Total Spend`}</div>
          <div class="ml-cd-kpi-val">${fmtCur(totSpend)}</div>
          <div class="ml-cd-kpi-sub">CAP ${fmtCur(totCap)} • NC ${fmtCur(totNon)} • GET ${fmtCur(totGet)}</div>
        </div>
        <div class="ml-cd-kpi accent-green">
          <div class="ml-cd-kpi-lbl">Spare Sub-Categories</div>
          <div class="ml-cd-kpi-val">${Object.keys(subCatTotals).length} Categories</div>
          <div class="ml-cd-kpi-sub">Top: <strong>${topSc ? esc(topSc[0]) : '—'}</strong></div>
        </div>
        <div class="ml-cd-kpi accent-amber">
          <div class="ml-cd-kpi-lbl">${isUnifiedSearch ? 'Matched Materials' : 'Consumed Materials'}</div>
          <div class="ml-cd-kpi-val">${fmtNum(uniqUmcs)} UMCs</div>
          <div class="ml-cd-kpi-sub">${fmtNum(kpiSource.length)} PO lines${isUnifiedSearch ? ` across ${matchedSlabsSet.size} slabs` : ''}</div>
        </div>
        <div class="ml-cd-kpi accent-red">
          <div class="ml-cd-kpi-lbl">Top Sub-Category Share</div>
          <div class="ml-cd-kpi-val">${topSc && totSpend > 0 ? `${((topSc[1] / totSpend) * 100).toFixed(1)}%` : '—'}</div>
          <div class="ml-cd-kpi-sub">${topSc ? fmtCur(topSc[1]) : '—'}</div>
        </div>
      `;
    }

    // Live Related UMC / Material Quick-Match Strip (appears immediately on search)
    const matchStripEl = document.getElementById('fcSdSearchMatches');
    if (matchStripEl) {
      if (!isUnifiedSearch) {
        matchStripEl.style.display = 'none';
      } else {
        const mAgg = {};
        searchMatchedAllSlabs.forEach(r => {
          const k = r.material;
          if (!k) return;
          if (!mAgg[k]) mAgg[k] = { mat: k, desc: r.description || k, spend: 0, freq: 0, slabs: new Set() };
          mAgg[k].spend += Number(r.total_consumption) || 0;
          mAgg[k].freq += 1;
          if (r.slab) mAgg[k].slabs.add(r.slab);
        });
        const related = Object.values(mAgg).sort((a, b) => (b.spend - a.spend) || (b.freq - a.freq));
        matchStripEl.style.display = 'block';
        matchStripEl.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div style="font-size:11.5px;font-weight:700;color:var(--text-primary);">
              <i class="fa-solid fa-magnifying-glass" style="color:var(--brand-blue);"></i>
              Related Materials Matching "${esc(activeSearch)}" across ALL Slabs of ${esc(scopeShortName)}
              <span class="badge badge-green" style="margin-left:5px;">${related.length} UMC${related.length === 1 ? '' : 's'}</span>
            </div>
            <button class="btn btn-soft btn-sm" id="btnClearSdSearch" type="button" style="height:24px;padding:0 8px;font-size:10.5px;">
              <i class="fa-solid fa-xmark"></i> Clear Search
            </button>
          </div>
          ${related.length ? `
            <div class="ml-cd-mc-pills">
              ${related.slice(0, 10).map(m => {
                const sArr = Array.from(m.slabs).sort((a, b) => slabNum(a) - slabNum(b));
                const sTxt = sArr.length <= 2 ? sArr.join(', ') : `${sArr[0]}–${sArr[sArr.length - 1]} (${sArr.length})`;
                return `
                  <div class="ml-cd-mc-chip" style="cursor:pointer;" data-sd-pick-umc="${esc(m.mat)}" title="Click to focus all charts on ${esc(m.mat)}">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <strong style="color:var(--brand-blue);">${esc(m.mat)}</strong>
                      <span class="badge badge-neutral" style="font-size:9px;padding:0 4px;" data-sd-life-umc="${esc(m.mat)}" title="Open Slab-by-Slab Life Graph">Life →</span>
                    </div>
                    <div style="font-size:10px;color:var(--text-secondary);max-width:165px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.desc)}</div>
                    <div style="font-size:9.5px;color:var(--text-muted);"><strong>${fmtCur(m.spend)}</strong> • ${m.freq} POs • ${esc(sTxt)}</div>
                  </div>
                `;
              }).join('')}
            </div>
          ` : `<div style="font-size:11px;color:var(--text-muted);margin-top:6px;">No related materials found in ${esc(scopeShortName)} across any slab.</div>`}
        `;

        document.getElementById('btnClearSdSearch')?.addEventListener('click', () => {
          if (fcState._setUnifiedSdSearch) fcState._setUnifiedSdSearch('', null);
        });
        matchStripEl.querySelectorAll('[data-sd-life-umc]').forEach(el => {
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            switchSdToMaterialSlabTab(el.getAttribute('data-sd-life-umc'));
          });
        });
        matchStripEl.querySelectorAll('[data-sd-pick-umc]').forEach(el => {
          el.addEventListener('click', () => {
            const umc = el.getAttribute('data-sd-pick-umc');
            if (fcState._setUnifiedSdSearch) fcState._setUnifiedSdSearch(umc, null);
          });
        });
      }
    }

    // Aggregate all materials in this slab with their Benchmarked Life (High / Avg / Low)
    const buildMats = (lines) => {
      const map = {};
      lines.forEach(r => {
        const key = r.material || 'UNKNOWN';
        if (!map[key]) {
          map[key] = {
            material: key,
            description: r.description || key,
            subCat: subCatOf(r, fcState.sdSubGroup),
            excelSub: r.sub_category || 'Maintenance Consumable',
            mechSub: r.material_category || 'General & Other Spares',
            spendCats: {},
            slabs: new Set(),
            freq: 0,
            qty: 0,
            spend: 0
          };
        }
        const g = map[key];
        const amt = Number(r.total_consumption) || 0;
        g.freq += 1;
        g.qty += Number(r.qty) || 0;
        g.spend += amt;
        g.spendCats[r.category] = (g.spendCats[r.category] || 0) + amt;
        if (r.slab && r.slab !== 'Unassigned') g.slabs.add(r.slab);
      });
      return Object.values(map).map(g => {
        const bm = getMaterialBenchmark(g.material, fcState.sdFleet, fcState.sdMc);
        const primarySpendCat = Object.entries(g.spendCats).sort((a, b) => b[1] - a[1])[0]?.[0] || 'Cap Consumption';
        const slabsArr = Array.from(g.slabs).sort((a, b) => slabNum(a) - slabNum(b));
        return {
          ...g,
          slabsArr,
          primarySpendCat,
          vmiAvail: vmiMap[g.material] !== undefined ? vmiMap[g.material] : null,
          ...bm
        };
      });
    };

    const allSlabMatsForCsv = buildMats(slabLinesRaw);
    fcState.lastSdCsvRows = allSlabMatsForCsv.map(m => [
      scopeTitle, fcState.sdSlab, m.subCat, m.material, m.description, m.primarySpendCat,
      m.freq, m.qty.toFixed(1),
      m.highDays.toFixed(1), m.avgDays.toFixed(1), m.lowDays.toFixed(1),
      m.highHmr.toFixed(1), m.avgHmr.toFixed(1), m.lowHmr.toFixed(1),
      m.spend.toFixed(2)
    ]);

    if (fcState.sdTab === 'benchmark') {
      renderSlabDrawerBenchmarkTab(slabLinesRaw, scopeAllSlabsLines, buildMats);
    } else if (fcState.sdTab === 'mat-slabs') {
      renderSlabDrawerMatSlabsTab(scopeAllSlabsLines, slabLinesRaw);
    } else {
      renderSlabDrawerSubCatTab(slabLinesRaw, scopeAllSlabsLines, buildMats);
    }
  }

  function switchSdToMaterialSlabTab(materialCode) {
    fcState.sdSlMaterial = materialCode;
    fcState.sdTab = 'mat-slabs';
    document.querySelectorAll('#fcSdTabs .fc-sd-tab').forEach(b =>
      b.classList.toggle('active', b.getAttribute('data-fcsdt') === 'mat-slabs')
    );
    document.querySelectorAll('#fcDrawer .fc-sd-pane').forEach(p =>
      p.classList.toggle('active', p.id === 'fcSdPane-mat-slabs')
    );
    renderSlabDrawer();
  }

  function renderSlabDrawerSubCatTab(slabLinesRaw, scopeAllSlabsLines, buildMats) {
    const isAllSlabSearch = Boolean(fcState.sdSearch);
    const sourceLines = isAllSlabSearch ? scopeAllSlabsLines : slabLinesRaw;
    const filteredLines = sourceLines.filter(r => {
      if (fcState.sdSpendCat !== 'ALL' && r.category !== fcState.sdSpendCat) return false;
      if (isAllSlabSearch) {
        const sc = r.sub_category || 'Maintenance Consumable';
        const hay = `${r.material} ${r.description} ${sc} ${r.material_category} ${r.slab}`.toLowerCase();
        if (!hay.includes(fcState.sdSearch)) return false;
      }
      return true;
    });

    // Aggregate strictly by Excel Spare Sub-Category (Maintenance Consumable, Non OEM Spare, Operational Impact, GET / Wear Part)
    const scMap = {};
    filteredLines.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      if (!scMap[sc]) scMap[sc] = { sc, spend: 0, cap: 0, nonCap: 0, get: 0, freq: 0, qty: 0, umcs: new Set() };
      const amt = Number(r.total_consumption) || 0;
      scMap[sc].spend += amt;
      if (r.category === 'Cap Consumption') scMap[sc].cap += amt;
      else if (r.category === 'NON-Cap Consumption') scMap[sc].nonCap += amt;
      else if (r.category === 'GET') scMap[sc].get += amt;
      scMap[sc].freq += 1;
      scMap[sc].qty += Number(r.qty) || 0;
      if (r.material) scMap[sc].umcs.add(r.material);
    });

    const scRows = Object.values(scMap).sort((a, b) => b.spend - a.spend);
    if (fcState.sdPickedSubCat !== 'ALL' && !scMap[fcState.sdPickedSubCat]) {
      fcState.sdPickedSubCat = 'ALL';
    }
    const scSel = document.getElementById('fcSdSubCatFilter');
    if (scSel) scSel.value = fcState.sdPickedSubCat;

    const scTitleEl = document.getElementById('fcSdSubCatTitle');
    if (scTitleEl) {
      scTitleEl.innerHTML = isAllSlabSearch
        ? `<i class="fa-solid fa-chart-column" style="color:var(--brand-blue);"></i> Spare Consumption by Sub-Category <span class="badge badge-green" style="margin-left:5px;">All Slabs Search</span>`
        : `<i class="fa-solid fa-chart-column" style="color:var(--brand-blue);"></i> Spare Consumption by Sub-Category (${esc(fcState.sdSlab)})`;
    }

    // Compact clickable Excel Spare Sub-Category Pills
    const pillsEl = document.getElementById('fcSdSubCatPills');
    if (pillsEl) {
      pillsEl.innerHTML =
        `<button type="button" class="fc-slab-pill ${fcState.sdPickedSubCat === 'ALL' ? 'active' : ''}" data-sd-pill="ALL">All (${filteredLines.length} POs)</button>` +
        scRows.map(r => `<button type="button" class="fc-slab-pill ${fcState.sdPickedSubCat === r.sc ? 'active' : ''}" data-sd-pill="${esc(r.sc)}">${esc(r.sc)} (${fmtCur(r.spend)})</button>`).join('');

      pillsEl.querySelectorAll('button[data-sd-pill]').forEach(btn => {
        btn.addEventListener('click', () => {
          const picked = btn.getAttribute('data-sd-pill');
          fcState.sdPickedSubCat = picked;
          fcState.sdBmSubCat = picked;
          renderSlabDrawer();
        });
      });
    }

    // Excel Spare Sub-Category Bar Graph (CAP / NON-CAP / GET or Distinct Sub-Category Colors)
    const scCanvas = document.getElementById('chartFcSdSubCat');
    if (scCanvas && window.Chart) {
      if (fcState.charts.sdSubCat) fcState.charts.sdSubCat.destroy();
      fcState.charts.sdSubCat = new Chart(scCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: scRows.map(r => `${r.sc} (${r.umcs.size} UMCs)`),
          datasets: [{
            label: 'Sub-Category Consumption (₹)',
            data: scRows.map(r => Math.round(r.spend)),
            backgroundColor: scRows.map(r =>
              r.sc === fcState.sdPickedSubCat
                ? '#0f172a'
                : (EXCEL_SUBCAT_COLORS[r.sc] || 'rgba(29, 111, 242, 0.85)')
            ),
            borderRadius: 6,
            maxBarThickness: 56
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const picked = scRows[els[0].index];
            if (picked) {
              fcState.sdPickedSubCat = fcState.sdPickedSubCat === picked.sc ? 'ALL' : picked.sc;
              fcState.sdBmSubCat = fcState.sdPickedSubCat;
              renderSlabDrawer();
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const r = scRows[ctx.dataIndex];
                  return `${r.sc}: ${fmtCur(r.spend)} • ${r.umcs.size} UMCs • ${r.freq} POs • Qty ${fmtNum(r.qty, 0)} (Click to filter materials)`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 9.5 } } }
          }
        }
      });
    }

    // Live Cross-Slab Consumption Graph for Searched Material(s) (SLAB 1..SLAB 9)
    const searchSlabSec = document.getElementById('fcSdSearchSlabSection');
    const searchSlabCanvas = document.getElementById('chartFcSdSearchSlab');
    if (searchSlabSec) {
      if (!isAllSlabSearch || !filteredLines.length) {
        searchSlabSec.style.display = 'none';
      } else {
        searchSlabSec.style.display = 'block';
        const sRows = aggregateBySlab(filteredLines, []);
        const sTitle = document.getElementById('fcSdSearchSlabTitle');
        const sBadge = document.getElementById('fcSdSearchSlabBadge');
        if (sTitle) {
          sTitle.innerHTML = `<i class="fa-solid fa-layer-group" style="color:#f59e0b;"></i> Slab-by-Slab Consumption for "${esc(fcState.sdSearch.toUpperCase())}"`;
        }
        if (sBadge) sBadge.textContent = `${sRows.length} Slab${sRows.length === 1 ? '' : 's'} • ${fmtNum(filteredLines.length)} POs`;
        if (searchSlabCanvas && window.Chart) {
          if (fcState.charts.sdSearchSlab) fcState.charts.sdSearchSlab.destroy();
          fcState.charts.sdSearchSlab = new Chart(searchSlabCanvas.getContext('2d'), {
            type: 'bar',
            data: {
              labels: sRows.map(r => r.slab),
              datasets: [
                { label: 'CAP (FMC)', data: sRows.map(r => Math.round(r.cap)), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 4 },
                { label: 'NON-CAP', data: sRows.map(r => Math.round(r.nonCap)), backgroundColor: 'rgba(245, 158, 11, 0.88)', borderRadius: 4 },
                { label: 'GET', data: sRows.map(r => Math.round(r.get)), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 4 }
              ]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
                tooltip: {
                  callbacks: {
                    afterBody: items => {
                      const r = sRows[items[0].dataIndex];
                      return r ? `Total: ${fmtCur(r.total)} • ${r.freq} POs • Qty ${fmtNum(r.qty, 0)}` : '';
                    }
                  }
                }
              },
              scales: {
                x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
                y: { stacked: true, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 9.5 } } }
              }
            }
          });
        }
      }
    }

    // Materials Consumed inside Selected Excel Spare Sub-Category (across ALL slabs of fleet when search is active!)
    const matLines = filteredLines.filter(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      if (fcState.sdPickedSubCat !== 'ALL' && sc !== fcState.sdPickedSubCat) return false;
      return true;
    });

    const mats = buildMats(matLines);
    mats.sort((a, b) => {
      if (fcState.sdSort === 'freq_desc') return (b.freq - a.freq) || (b.spend - a.spend);
      if (fcState.sdSort === 'qty_desc') return (b.qty - a.qty) || (b.spend - a.spend);
      return b.spend - a.spend;
    });

    const isHmr = fcState.sdUnit === 'hmr';
    const matTitle = document.getElementById('fcSdMatTitle');
    const matBadge = document.getElementById('fcSdMatCountBadge');
    if (matTitle) {
      const scopeTag = isAllSlabSearch
        ? `<span class="badge badge-green" style="margin-left:5px;">Across ALL Slabs (${esc(fcState.sdMc !== 'ALL' ? fcState.sdMc : (fcState.sdFleet === 'ALL' ? 'All Fleets' : fcState.sdFleet))})</span>`
        : '';
      matTitle.innerHTML = `<i class="fa-solid fa-cubes" style="color:#10b981;"></i> Materials Consumed — ${esc(fcState.sdPickedSubCat === 'ALL' ? 'All Spare Sub-Categories' : fcState.sdPickedSubCat)} ${scopeTag}`;
    }
    if (matBadge) matBadge.textContent = `${fmtNum(mats.length)} UMCs`;

    // Materials Bar Chart
    const mCanvas = document.getElementById('chartFcSdMatBar');
    if (mCanvas && window.Chart) {
      if (fcState.charts.sdMatBar) fcState.charts.sdMatBar.destroy();
      const mm = fcState.sdMatMetric;
      const topM = mats.slice().sort((a, b) =>
        mm === 'freq' ? (b.freq - a.freq) : (mm === 'qty' ? (b.qty - a.qty) : (b.spend - a.spend))
      ).slice(0, 12);

      fcState.charts.sdMatBar = new Chart(mCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: topM.map(m => m.description.slice(0, 18)),
          datasets: [{
            label: mm === 'freq' ? 'PO Frequency' : (mm === 'qty' ? 'Qty' : 'Consumption (₹)'),
            data: topM.map(m => mm === 'freq' ? m.freq : (mm === 'qty' ? Math.round(m.qty) : Math.round(m.spend))),
            backgroundColor: topM.map(m => EXCEL_SUBCAT_COLORS[m.excelSub] || 'rgba(29, 111, 242, 0.86)'),
            borderRadius: 4
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const picked = topM[els[0].index];
            if (picked) switchSdToMaterialSlabTab(picked.material);
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                title: items => {
                  const m = topM[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: ctx => {
                  const m = topM[ctx.dataIndex];
                  return `${m.excelSub} • Spend: ${fmtCur(m.spend)} • Freq: ${m.freq} POs • Qty: ${fmtNum(m.qty, 0)} (Click to view Slab-by-Slab Life)`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 9, weight: 600 }, maxRotation: 35, minRotation: 18 } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => mm === 'spend' ? fmtCur(v) : fmtNum(v), font: { size: 9.5 } }
            }
          }
        }
      });
    }

    // Materials Table (Click any row -> opens Tab 3 Material Life by Slab!)
    const mTbody = document.getElementById('tbodyFcSdMatTable');
    if (mTbody) {
      if (!mats.length) {
        mTbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">No materials match active filters in this slab.</td></tr>`;
      } else {
        mTbody.innerHTML = mats.map(m => {
          const spBadge = m.primarySpendCat === 'GET' ? 'pl-act-order'
            : (m.primarySpendCat === 'NON-Cap Consumption' ? 'pl-act-verify' : 'badge-blue');
          const spLbl = m.primarySpendCat === 'Cap Consumption' ? 'CAP' : (m.primarySpendCat === 'NON-Cap Consumption' ? 'NON-CAP' : 'GET');
          const lifeTxt = m.hasLife
            ? (isHmr ? `<strong>${fmtNum(m.avgHmr, 0)} h</strong><div style="font-size:9px;color:var(--text-muted);">${Math.round(m.avgDays)} d</div>`
              : `<strong>${Math.round(m.avgDays)} d</strong><div style="font-size:9px;color:var(--text-muted);">${fmtNum(m.avgHmr, 0)} h</div>`)
            : '—';
          const slabBadgeTxt = isAllSlabSearch && m.slabsArr && m.slabsArr.length
            ? `<div style="font-size:9px;color:var(--brand-blue);font-weight:700;margin-top:1px;">${esc(m.slabsArr.length <= 3 ? m.slabsArr.join(', ') : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]} (${m.slabsArr.length} slabs)`)}</div>`
            : '';
          return `
            <tr data-sd-slmat="${esc(m.material)}" class="pl-row-clickable" title="Click to inspect ${esc(m.material)} life across each slab in Tab 3">
              <td>
                <strong style="font-size:11px;">${esc(m.material)}</strong>
                <div style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(m.description)}">${esc(m.description)}</div>
              </td>
              <td>
                <div style="font-size:10px;font-weight:700;">${esc(m.excelSub)}</div>
                <span class="badge ${spBadge}" style="font-size:8.5px;padding:0 5px;">${spLbl}</span>
                ${slabBadgeTxt}
              </td>
              <td class="num"><strong>${m.freq}</strong></td>
              <td class="num">${fmtNum(m.qty, 0)}</td>
              <td class="num" style="white-space:nowrap;">${lifeTxt}</td>
              <td class="num">${m.vmiAvail === null ? '—' : fmtNum(m.vmiAvail)}</td>
              <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtCur(m.spend)}</strong></td>
            </tr>
          `;
        }).join('');

        mTbody.querySelectorAll('tr[data-sd-slmat]').forEach(tr => {
          tr.addEventListener('click', () => switchSdToMaterialSlabTab(tr.getAttribute('data-sd-slmat')));
        });
      }
    }
  }

  // DRAWER TAB 2: EXCEL SPARE SUB-CATEGORY LIFE BENCHMARK (HIGHEST / AVG / LOWEST)
  function renderSlabDrawerBenchmarkTab(slabLinesRaw, scopeAllSlabsLines, buildMats) {
    const isAllSlabSearch = Boolean(fcState.sdBmSearch);
    const sourceLines = isAllSlabSearch ? scopeAllSlabsLines : slabLinesRaw;

    const scCounts = {};
    sourceLines.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      scCounts[sc] = (scCounts[sc] || 0) + 1;
    });
    const bmScSel = document.getElementById('fcSdBmSubCat');
    if (bmScSel) {
      bmScSel.innerHTML = `<option value="ALL">All Spare Sub-Categories (${isAllSlabSearch ? 'All Slabs' : esc(fcState.sdSlab)})</option>` +
        Object.entries(scCounts).sort((a, b) => b[1] - a[1])
          .map(([sc, n]) => `<option value="${esc(sc)}">${esc(sc)} (${n} POs)</option>`).join('');
      if (fcState.sdBmSubCat !== 'ALL' && !scCounts[fcState.sdBmSubCat]) fcState.sdBmSubCat = 'ALL';
      bmScSel.value = fcState.sdBmSubCat;
    }

    const lines = sourceLines.filter(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      if (fcState.sdBmSubCat !== 'ALL' && sc !== fcState.sdBmSubCat) return false;
      if (fcState.sdBmSpendCat !== 'ALL' && r.category !== fcState.sdBmSpendCat) return false;
      if (isAllSlabSearch) {
        const hay = `${r.material} ${r.description} ${sc} ${r.material_category} ${r.slab}`.toLowerCase();
        if (!hay.includes(fcState.sdBmSearch)) return false;
      }
      return true;
    });

    const bmTitleEl = document.getElementById('fcSdBenchTitle');
    if (bmTitleEl) {
      bmTitleEl.innerHTML = isAllSlabSearch
        ? `<i class="fa-solid fa-scale-balanced" style="color:var(--brand-blue);"></i> Highest Benchmarked vs. Avg vs. Lowest Life <span class="badge badge-green" style="margin-left:5px;">All Slabs Search</span>`
        : `<i class="fa-solid fa-scale-balanced" style="color:var(--brand-blue);"></i> Highest Benchmarked Life vs. Avg Life vs. Lowest Life`;
    }

    const isHmr = fcState.sdUnit === 'hmr';
    const uWord = isHmr ? 'HMR' : 'Days';
    const uShort = isHmr ? 'h' : 'd';
    const hiV = m => isHmr ? m.highHmr : m.highDays;
    const avV = m => isHmr ? m.avgHmr : m.avgDays;
    const loV = m => isHmr ? m.lowHmr : m.lowDays;

    const mats = buildMats(lines).filter(m => m.hasLife);
    mats.sort((a, b) => {
      if (fcState.sdBmSort === 'gap_desc') return (hiV(b) - loV(b)) - (hiV(a) - loV(a));
      if (fcState.sdBmSort === 'low_asc') return loV(a) - loV(b);
      if (fcState.sdBmSort === 'spend_desc') return b.spend - a.spend;
      return hiV(b) - hiV(a);
    });

    const avgHigh = mats.length ? mats.reduce((s, m) => s + hiV(m), 0) / mats.length : 0;
    const avgMean = mats.length ? mats.reduce((s, m) => s + avV(m), 0) / mats.length : 0;
    const avgLow = mats.length ? mats.reduce((s, m) => s + loV(m), 0) / mats.length : 0;

    const chipsEl = document.getElementById('fcSdBenchChips');
    if (chipsEl) {
      chipsEl.innerHTML = `
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-trophy" style="color:#059669;"></i> Mean Highest Benchmark: <strong>${fmtNum(Math.round(avgHigh))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-gauge" style="color:var(--brand-blue);"></i> Mean Average Life: <strong>${fmtNum(Math.round(avgMean))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-arrow-trend-down" style="color:#dc2626;"></i> Mean Lowest Life: <strong>${fmtNum(Math.round(avgLow))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-cubes" style="color:#f59e0b;"></i> Benchmarked UMCs: <strong>${mats.length}</strong></span>
      `;
    }

    const cntB = document.getElementById('fcSdBenchCountBadge');
    if (cntB) cntB.textContent = `${mats.length} Materials`;
    const cH = document.getElementById('fcSdBmColHigh');
    const cA = document.getElementById('fcSdBmColAvg');
    const cL = document.getElementById('fcSdBmColLow');
    if (cH) cH.textContent = `Highest (${uWord})`;
    if (cA) cA.textContent = `Avg (${uWord})`;
    if (cL) cL.textContent = `Lowest (${uWord})`;

    const canvas = document.getElementById('chartFcSdBenchBar');
    if (canvas && window.Chart) {
      if (fcState.charts.sdBenchBar) fcState.charts.sdBenchBar.destroy();
      const top = mats.slice(0, 12);
      fcState.charts.sdBenchBar = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: top.map(m => m.description.slice(0, 16)),
          datasets: [
            { label: `Highest Benchmark (${uWord})`, data: top.map(m => Math.round(hiV(m))), backgroundColor: 'rgba(16, 185, 129, 0.86)', borderRadius: 4 },
            { label: `Avg Life (${uWord})`, data: top.map(m => Math.round(avV(m))), backgroundColor: 'rgba(29, 111, 242, 0.86)', borderRadius: 4 },
            { label: `Lowest Life (${uWord})`, data: top.map(m => Math.round(loV(m))), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_evt, els) => {
            if (!els || !els.length) return;
            const picked = top[els[0].index];
            if (picked) switchSdToMaterialSlabTab(picked.material);
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                title: items => {
                  const m = top[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: ctx => {
                  const m = top[ctx.dataIndex];
                  if (ctx.datasetIndex === 0) return `Highest Benchmark: ${fmtNum(ctx.raw)} ${uWord} (Best M/C: ${m.bestMc})`;
                  if (ctx.datasetIndex === 2) return `Lowest Life: ${fmtNum(ctx.raw)} ${uWord} (Worst M/C: ${m.worstMc})`;
                  return `Avg Life: ${fmtNum(ctx.raw)} ${uWord} (${Math.round(m.avgDays)}d / ${fmtNum(m.avgHmr, 0)}h)`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 9, weight: 600 }, maxRotation: 35, minRotation: 18 } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 9.5 } } }
          }
        }
      });
    }

    const tbody = document.getElementById('tbodyFcSdBenchTable');
    if (tbody) {
      if (!mats.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">No life-tracked materials match this slab &amp; sub-category filter.</td></tr>`;
      } else {
        tbody.innerHTML = mats.map(m => {
          const hi = hiV(m), av = avV(m), lo = loV(m);
          const ratioPct = hi > 0 ? Math.round((lo / hi) * 100) : 100;
          const gapCls = ratioPct < 55 ? 'badge-red' : (ratioPct < 80 ? 'pl-act-verify' : 'badge-green');
          const slabInfo = isAllSlabSearch && m.slabsArr && m.slabsArr.length
            ? `<div style="font-size:9px;color:var(--brand-blue);font-weight:700;">${esc(m.slabsArr.length <= 3 ? m.slabsArr.join(', ') : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]}`)}</div>`
            : '';
          return `
            <tr data-sd-slmat="${esc(m.material)}" class="pl-row-clickable" title="Click to view ${esc(m.material)} life across each slab in Tab 3">
              <td>
                <strong style="font-size:11px;">${esc(m.material)}</strong>
                <div style="max-width:185px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(m.description)}">${esc(m.description)}</div>
              </td>
              <td style="font-size:10px;font-weight:600;">${esc(m.excelSub)}${slabInfo}</td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:#059669;">${fmtNum(Math.round(hi))} ${uShort}</strong>
                <div style="font-size:9px;color:var(--text-muted);">Best: ${esc(m.bestMc)}</div>
              </td>
              <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtNum(Math.round(av))} ${uShort}</strong></td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:#dc2626;">${fmtNum(Math.round(lo))} ${uShort}</strong>
                <div style="font-size:9px;color:var(--text-muted);">Low: ${esc(m.worstMc)}</div>
              </td>
              <td class="num"><span class="badge ${gapCls}" style="font-size:9.5px;padding:1px 5px;">${ratioPct}% of High</span></td>
              <td class="num" style="white-space:nowrap;">${fmtCur(m.spend)}</td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('tr[data-sd-slmat]').forEach(tr => {
          tr.addEventListener('click', () => switchSdToMaterialSlabTab(tr.getAttribute('data-sd-slmat')));
        });
      }
    }
  }

  // ==========================================================================
  // DRAWER TAB 3: MATERIAL LIFE BY SLAB (HOW MUCH LIFE EACH MATERIAL GAVE IN EACH SLAB)
  // ==========================================================================
  function computeMaterialLifeAcrossSlabs(materialCode, scopeAllSlabsLines) {
    const fleetMeta = getData().fleetMeta || [];
    const dailyByMc = {};
    fleetMeta.forEach(u => { dailyByMc[u.mc] = u.avg_daily_hrs > 0 ? u.avg_daily_hrs : 8.5; });

    const matLines = scopeAllSlabsLines.filter(r => r.material === materialCode);
    const slabBuckets = {};
    const ensure = s => {
      if (!slabBuckets[s]) {
        slabBuckets[s] = { slab: s, hmrs: [], days: [], poFreq: 0, qty: 0, spend: 0, mcs: new Set() };
      }
      return slabBuckets[s];
    };

    // Track PO frequency, qty, spend per slab
    matLines.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      const g = ensure(r.slab);
      g.poFreq += 1;
      g.qty += Number(r.qty) || 0;
      g.spend += Number(r.total_consumption) || 0;
      if (r.mc) g.mcs.add(r.mc);
    });

    // Compute genuine replacement intervals per machine, attributing each realized life interval to ev[i].slab
    const byMc = {};
    matLines.forEach(r => {
      if (r.effective_hmr > 0 && r.mc) {
        (byMc[r.mc] = byMc[r.mc] || []).push(r);
      }
    });

    Object.entries(byMc).forEach(([mc, arr]) => {
      arr.sort((a, b) => (a.effective_hmr - b.effective_hmr) || String(a.inv_date || '').localeCompare(String(b.inv_date || '')));
      const evs = [];
      arr.forEach(z => {
        if (evs.length && (Math.abs(z.effective_hmr - evs[evs.length - 1].hmr) <= 35 || (z.inv_date && z.inv_date === evs[evs.length - 1].date))) {
          evs[evs.length - 1].qty += Number(z.qty) || 0;
        } else {
          evs.push({ hmr: z.effective_hmr, date: z.inv_date || '', slab: z.slab, qty: Number(z.qty) || 0 });
        }
      });
      const daily = dailyByMc[mc] || 8.5;
      for (let i = 1; i < evs.length; i++) {
        const dh = evs[i].hmr - evs[i - 1].hmr;
        if (dh >= 50 && evs[i].slab && evs[i].slab !== 'Unassigned') {
          let dd = dh / daily;
          if (evs[i].date && evs[i - 1].date) {
            const ms = new Date(evs[i].date) - new Date(evs[i - 1].date);
            if (ms > 0) dd = ms / 86400000;
          }
          const g = ensure(evs[i].slab);
          g.hmrs.push(dh);
          g.days.push(dd);
        }
      }
    });

    const fallbackBm = getMaterialBenchmark(materialCode, fcState.sdFleet, fcState.sdMc);
    return Object.values(slabBuckets)
      .sort((a, b) => slabNum(a.slab) - slabNum(b.slab))
      .map(g => {
        const obsCount = g.hmrs.length;
        const avgHmr = obsCount ? g.hmrs.reduce((a, b) => a + b, 0) / obsCount : fallbackBm.avgHmr;
        const highHmr = obsCount ? Math.max(...g.hmrs) : fallbackBm.highHmr;
        const lowHmr = obsCount ? Math.min(...g.hmrs) : fallbackBm.lowHmr;
        const avgDays = obsCount ? g.days.reduce((a, b) => a + b, 0) / obsCount : fallbackBm.avgDays;
        const highDays = obsCount ? Math.max(...g.days) : fallbackBm.highDays;
        const lowDays = obsCount ? Math.min(...g.days) : fallbackBm.lowDays;
        return {
          slab: g.slab,
          obsCount,
          observed: obsCount > 0,
          avgHmr,
          highHmr,
          lowHmr,
          avgDays,
          highDays,
          lowDays,
          poFreq: g.poFreq,
          qty: g.qty,
          spend: g.spend,
          unitCount: g.mcs.size
        };
      });
  }

  function renderSlabDrawerMatSlabsTab(scopeAllSlabsLines, slabLinesRaw) {
    // Build selectable material list (prioritizing materials with repeat POs across multiple slabs)
    const matIndex = {};
    scopeAllSlabsLines.forEach(r => {
      const k = r.material;
      if (!k) return;
      const sc = r.sub_category || 'Maintenance Consumable';
      if (fcState.sdSlSubCat !== 'ALL' && sc !== fcState.sdSlSubCat) return;
      if (fcState.sdSlSearch) {
        const hay = `${k} ${r.description} ${sc}`.toLowerCase();
        if (!hay.includes(fcState.sdSlSearch)) return;
      }
      if (!matIndex[k]) matIndex[k] = { material: k, desc: r.description || k, subCat: sc, slabs: new Set(), freq: 0, spend: 0, inCurSlab: false };
      matIndex[k].slabs.add(r.slab);
      matIndex[k].freq += 1;
      matIndex[k].spend += Number(r.total_consumption) || 0;
      if (r.slab === fcState.sdSlab) matIndex[k].inCurSlab = true;
    });

    const matList = Object.values(matIndex).sort((a, b) =>
      (b.slabs.size - a.slabs.size) || (b.freq - a.freq) || (b.spend - a.spend)
    );

    const matSel = document.getElementById('fcSdSlMatSelect');
    if (matSel) {
      if (!matList.length) {
        matSel.innerHTML = `<option value="">No matching materials</option>`;
      } else {
        matSel.innerHTML = matList.slice(0, 250).map(m =>
          `<option value="${esc(m.material)}">${esc(m.material)} — ${esc(m.desc.slice(0, 32))} (${m.slabs.size} slabs • ${m.freq} POs)</option>`
        ).join('');
      }
    }

    if (!fcState.sdSlMaterial || !matIndex[fcState.sdSlMaterial]) {
      // Pick top multi-slab material that also appears in the active slab
      const bestDefault = matList.find(m => m.inCurSlab && m.slabs.size >= 2) || matList[0];
      fcState.sdSlMaterial = bestDefault ? bestDefault.material : null;
    }
    if (matSel && fcState.sdSlMaterial) matSel.value = fcState.sdSlMaterial;

    const isHmr = fcState.sdUnit === 'hmr';
    const uWord = isHmr ? 'HMR' : 'Days';
    const uShort = isHmr ? 'h' : 'd';
    const vAvg = r => isHmr ? r.avgHmr : r.avgDays;
    const vHi = r => isHmr ? r.highHmr : r.highDays;
    const vLo = r => isHmr ? r.lowHmr : r.lowDays;

    const chipsEl = document.getElementById('fcSdSlChips');
    const cTitle = document.getElementById('fcSdSlChartTitle');
    const cSub = document.getElementById('fcSdSlChartSub');
    const cntBadge = document.getElementById('fcSdSlCountBadge');
    const tbody = document.getElementById('tbodyFcSdMatSlabTable');
    const canvas = document.getElementById('chartFcSdMatSlabLife');

    if (!fcState.sdSlMaterial) {
      if (chipsEl) chipsEl.innerHTML = '';
      if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:20px;color:var(--text-muted);">No material selected.</td></tr>`;
      return;
    }

    const meta = matIndex[fcState.sdSlMaterial];
    const slabRows = computeMaterialLifeAcrossSlabs(fcState.sdSlMaterial, scopeAllSlabsLines);
    const validRows = slabRows.filter(r => vAvg(r) > 0);
    const obsRows = validRows.filter(r => r.observed);
    const statPool = obsRows.length ? obsRows : validRows;
    const overallAvg = statPool.length ? statPool.reduce((s, r) => s + vAvg(r), 0) / statPool.length : 0;
    const bestSlab = statPool.length ? statPool.reduce((b, r) => vAvg(r) > vAvg(b) ? r : b, statPool[0]) : null;
    const worstSlab = statPool.length ? statPool.reduce((b, r) => vAvg(r) < vAvg(b) ? r : b, statPool[0]) : null;
    const totalObs = slabRows.reduce((s, r) => s + r.obsCount, 0);

    if (cTitle) {
      cTitle.innerHTML = `<i class="fa-solid fa-chart-column" style="color:var(--brand-blue);"></i> ${esc(meta.material)} — ${esc(meta.desc)} <span class="badge badge-neutral" style="margin-left:5px;">${esc(meta.subCat)}</span>`;
    }
    if (cSub) {
      cSub.textContent = `Exact ${uWord} life delivered in each slab across ${fcState.sdMc !== 'ALL' ? `M/C ${fcState.sdMc}` : `${fcState.sdFleet === 'ALL' ? 'All Fleets' : fcState.sdFleet}`} (Amber bar = currently opened ${fcState.sdSlab})`;
    }
    if (cntBadge) cntBadge.textContent = `${slabRows.length} Slab${slabRows.length === 1 ? '' : 's'}`;

    const colSp = document.getElementById('fcSdSlColSpread');
    if (colSp) colSp.textContent = `High / Low (${uWord})`;

    if (chipsEl) {
      chipsEl.innerHTML = `
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-trophy" style="color:#059669;"></i> Best Slab: <strong>${bestSlab ? `${esc(bestSlab.slab)} (${fmtNum(Math.round(vAvg(bestSlab)))}${uShort})` : '—'}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-gauge" style="color:var(--brand-blue);"></i> Overall Avg: <strong>${fmtNum(Math.round(overallAvg))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-arrow-down" style="color:#dc2626;"></i> Lowest Slab: <strong>${worstSlab ? `${esc(worstSlab.slab)} (${fmtNum(Math.round(vAvg(worstSlab)))}${uShort})` : '—'}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-layer-group" style="color:#f59e0b;"></i> Observed Intervals: <strong>n=${totalObs}</strong> across ${slabRows.length} slabs</span>
      `;
    }

    if (canvas && window.Chart) {
      if (fcState.charts.sdMatSlabLife) fcState.charts.sdMatSlabLife.destroy();
      const labels = slabRows.map(r => r.slab);
      let datasets = [];
      if (fcState.sdSlBarMode === 'hl') {
        datasets = [
          { label: `Highest in Slab (${uWord})`, data: slabRows.map(r => Math.round(vHi(r))), backgroundColor: 'rgba(16, 185, 129, 0.86)', borderRadius: 4 },
          { label: `Avg in Slab (${uWord})`, data: slabRows.map(r => Math.round(vAvg(r))), backgroundColor: 'rgba(29, 111, 242, 0.86)', borderRadius: 4 },
          { label: `Lowest in Slab (${uWord})`, data: slabRows.map(r => Math.round(vLo(r))), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 4 }
        ];
      } else {
        datasets = [
          {
            label: `Material Avg Life in Slab (${uWord})`,
            data: slabRows.map(r => Math.round(vAvg(r))),
            backgroundColor: slabRows.map(r => {
              if (!r.observed) return 'rgba(148, 163, 184, 0.58)';
              if (r.slab === fcState.sdSlab) return 'rgba(245, 158, 11, 0.92)';
              return vAvg(r) >= overallAvg ? 'rgba(16, 185, 129, 0.86)' : 'rgba(29, 111, 242, 0.86)';
            }),
            borderRadius: 6,
            maxBarThickness: 46
          },
          {
            label: `Overall Material Avg (${fmtNum(Math.round(overallAvg))} ${uWord})`,
            data: slabRows.map(() => Math.round(overallAvg)),
            type: 'line',
            borderColor: '#1d6ff2',
            borderDash: [6, 4],
            borderWidth: 2,
            pointRadius: 0
          }
        ];
      }

      fcState.charts.sdMatSlabLife = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: ctx => {
                  const r = slabRows[ctx.dataIndex];
                  if (fcState.sdSlBarMode === 'avg' && ctx.datasetIndex === 1) {
                    return `Overall Avg: ${fmtNum(ctx.raw)} ${uWord}`;
                  }
                  const tag = r.observed ? `Observed (n=${r.obsCount})` : 'Est. (1st Repl)';
                  return `${r.slab}: ${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • ${tag} • ${r.poFreq} POs (${fmtCur(r.spend)})`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 700 } } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10 } },
              title: { display: true, text: isHmr ? 'Life Delivered (HMR)' : 'Life Delivered (Days)', font: { size: 10, weight: 700 } }
            }
          }
        }
      });
    }

    if (tbody) {
      tbody.innerHTML = slabRows.map(r => {
        const isCur = r.slab === fcState.sdSlab;
        const diffPct = overallAvg > 0 ? ((vAvg(r) - overallAvg) / overallAvg) * 100 : 0;
        const diffCls = diffPct >= 10 ? 'badge-green' : (diffPct <= -15 ? 'badge-red' : 'badge-neutral');
        return `
          <tr class="${isCur ? 'pl-row-selected' : ''}">
            <td><strong>${esc(r.slab)}</strong>${isCur ? ' <span class="badge pl-act-verify" style="font-size:8.5px;padding:0 4px;">Current</span>' : ''}</td>
            <td class="num">${r.observed ? `<strong>n=${r.obsCount}</strong>` : '<span style="color:var(--text-muted);font-size:10px;">Est.</span>'}</td>
            <td class="num"><strong style="color:var(--brand-blue);">${fmtNum(Math.round(r.avgDays))} d</strong></td>
            <td class="num"><strong>${fmtNum(Math.round(r.avgHmr))} h</strong></td>
            <td class="num" style="font-size:10px;white-space:nowrap;">
              <span style="color:#059669;font-weight:700;">${fmtNum(Math.round(vHi(r)))}${uShort}</span> /
              <span style="color:#dc2626;font-weight:700;">${fmtNum(Math.round(vLo(r)))}${uShort}</span>
            </td>
            <td class="num"><span class="badge ${diffCls}" style="font-size:9.5px;padding:1px 5px;">${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%</span></td>
            <td class="num" style="white-space:nowrap;"><strong>${r.poFreq} POs</strong><div style="font-size:9.5px;color:var(--text-muted);">${fmtCur(r.spend)}</div></td>
          </tr>
        `;
      }).join('');
    }
  }

  // ==========================================================================
  // SUB-TAB 2: ALL MATERIALS LIFE BENCHMARKING ACROSS FLEET × SLAB
  // ==========================================================================
  function renderBenchmarkSubTab() {
    const baseLines = getScopedPoLines(null, null, true);
    const fleetMeta = (getData().fleetMeta || []).filter(u =>
      (fcState.fleet === 'ALL' || u.equipment === fcState.fleet) &&
      (fcState.cohort === 'ALL' || u.fleet_cohort === fcState.cohort)
    );

    // Populate Slab, M/C, and Sub-Category filters dynamically
    const slabs = Array.from(new Set(baseLines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
    const slabEl = document.getElementById('fcBmSlabFilter');
    if (slabEl) {
      slabEl.innerHTML = `<option value="ALL">All Slabs (${slabs.length})</option>` +
        slabs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
      if (fcState.bmSlab !== 'ALL' && !slabs.includes(fcState.bmSlab)) fcState.bmSlab = 'ALL';
      slabEl.value = fcState.bmSlab;
    }

    const mcEl = document.getElementById('fcBmMcFilter');
    if (mcEl) {
      mcEl.innerHTML = `<option value="ALL">All Units in Fleet (${fleetMeta.length})</option>` +
        fleetMeta.map(u => `<option value="${esc(u.mc)}">${esc(u.mc)} (${esc(u.equipment)})</option>`).join('');
      if (fcState.bmMc !== 'ALL' && !fleetMeta.some(u => u.mc === fcState.bmMc)) fcState.bmMc = 'ALL';
      mcEl.value = fcState.bmMc;
    }

    const scCounts = {};
    baseLines.forEach(r => {
      const sc = subCatOf(r, fcState.bmSubGroup);
      scCounts[sc] = (scCounts[sc] || 0) + 1;
    });
    const scEl = document.getElementById('fcBmSubCatFilter');
    if (scEl) {
      scEl.innerHTML = `<option value="ALL">All Sub-Categories</option>` +
        Object.entries(scCounts).sort((a, b) => b[1] - a[1])
          .map(([sc, n]) => `<option value="${esc(sc)}">${esc(sc)} (${n})</option>`).join('');
      if (fcState.bmSubCat !== 'ALL' && !scCounts[fcState.bmSubCat]) fcState.bmSubCat = 'ALL';
      scEl.value = fcState.bmSubCat;
    }

    // Filter PO lines to exact Fleet × M/C × Slab × Sub-Category × Spend Type
    const lines = baseLines.filter(r => {
      if (fcState.bmSlab !== 'ALL' && r.slab !== fcState.bmSlab) return false;
      if (fcState.bmMc !== 'ALL' && r.mc !== fcState.bmMc) return false;
      if (fcState.bmSubCat !== 'ALL' && subCatOf(r, fcState.bmSubGroup) !== fcState.bmSubCat) return false;
      if (fcState.bmSpendCat !== 'ALL' && r.category !== fcState.bmSpendCat) return false;
      if (fcState.bmSearch) {
        const hay = `${r.material} ${r.description} ${r.material_category} ${r.sub_category}`.toLowerCase();
        if (!hay.includes(fcState.bmSearch)) return false;
      }
      return true;
    });

    const matMap = {};
    lines.forEach(r => {
      const k = r.material || 'UNKNOWN';
      if (!matMap[k]) {
        matMap[k] = {
          material: k,
          description: r.description || k,
          subCat: subCatOf(r, fcState.bmSubGroup),
          slabs: new Set(),
          freq: 0,
          spend: 0
        };
      }
      matMap[k].slabs.add(r.slab);
      matMap[k].freq += 1;
      matMap[k].spend += Number(r.total_consumption) || 0;
    });

    const isHmr = fcState.bmUnit === 'hmr';
    const uWord = isHmr ? 'HMR' : 'Days';
    const uShort = isHmr ? 'h' : 'd';
    const hiV = m => isHmr ? m.highHmr : m.highDays;
    const avV = m => isHmr ? m.avgHmr : m.avgDays;
    const loV = m => isHmr ? m.lowHmr : m.lowDays;

    const rows = Object.values(matMap).map(g => {
      const bm = getMaterialBenchmark(g.material, fcState.fleet, fcState.bmMc);
      const slabsArr = Array.from(g.slabs).sort((a, b) => slabNum(a) - slabNum(b));
      return { ...g, slabsArr, ...bm };
    }).filter(m => m.hasLife);

    rows.sort((a, b) => {
      if (fcState.bmSort === 'high_desc') return hiV(b) - hiV(a);
      if (fcState.bmSort === 'low_asc') return loV(a) - loV(b);
      if (fcState.bmSort === 'spend_desc') return b.spend - a.spend;
      return (hiV(b) - loV(b)) - (hiV(a) - loV(a));
    });

    fcState.lastBmCsvRows = rows.map(m => [
      fcState.fleet, m.slabsArr.join(' | '), m.material, m.description, m.subCat,
      m.highDays.toFixed(1), m.avgDays.toFixed(1), m.lowDays.toFixed(1),
      m.highHmr.toFixed(1), m.avgHmr.toFixed(1), m.lowHmr.toFixed(1),
      m.bestMc, m.worstMc, m.spend.toFixed(2), m.freq
    ]);

    const meanHi = rows.length ? rows.reduce((s, m) => s + hiV(m), 0) / rows.length : 0;
    const meanAv = rows.length ? rows.reduce((s, m) => s + avV(m), 0) / rows.length : 0;
    const meanLo = rows.length ? rows.reduce((s, m) => s + loV(m), 0) / rows.length : 0;

    const chips = document.getElementById('fcBmSummaryChips');
    if (chips) {
      chips.innerHTML = `
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-trophy" style="color:#059669;"></i> Avg Highest Benchmark: <strong>${fmtNum(Math.round(meanHi))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-gauge" style="color:var(--brand-blue);"></i> Fleet Average Life: <strong>${fmtNum(Math.round(meanAv))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-arrow-down" style="color:#dc2626;"></i> Avg Lowest Life: <strong>${fmtNum(Math.round(meanLo))} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-cubes" style="color:#f59e0b;"></i> Scope: <strong>${esc(fcState.fleet === 'ALL' ? 'All Fleets' : fcState.fleet)} • ${esc(fcState.bmSlab === 'ALL' ? 'All Slabs' : fcState.bmSlab)}</strong> (${rows.length} UMCs)</span>
      `;
    }

    const titleEl = document.getElementById('fcBmChartTitle');
    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-scale-balanced" style="color:var(--brand-blue);"></i> Material Life Benchmarking (${uWord}) — ${esc(fcState.fleet === 'ALL' ? 'All Fleets' : fcState.fleet)} • ${esc(fcState.bmSlab === 'ALL' ? 'All Slabs' : fcState.bmSlab)}`;
    }
    const cntB = document.getElementById('fcBmCountBadge');
    if (cntB) cntB.textContent = `${rows.length} Materials`;
    const cH = document.getElementById('fcBmColHigh');
    const cA = document.getElementById('fcBmColAvg');
    const cL = document.getElementById('fcBmColLow');
    if (cH) cH.textContent = `Highest Benchmark (${uWord})`;
    if (cA) cA.textContent = `Avg Life (${uWord})`;
    if (cL) cL.textContent = `Lowest Life (${uWord})`;

    // 3-Series Grouped Bar Chart (Vertical or Horizontal)
    const canvas = document.getElementById('chartFcBenchAll');
    if (canvas && window.Chart) {
      if (fcState.charts.benchAll) fcState.charts.benchAll.destroy();
      const top = rows.slice(0, fcState.bmLimit);
      const isHoriz = fcState.bmOrient === 'horizontal';
      const labels = top.map(m => isHoriz ? `${m.material} • ${m.description.slice(0, 18)}` : m.description.slice(0, 17));
      const vScale = {
        beginAtZero: true,
        grid: { color: gridColor() },
        ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10 } },
        title: { display: true, text: isHmr ? 'Operating Life (HMR)' : 'Operating Life (Days)', font: { size: 10.5, weight: 700 } }
      };
      const cScale = {
        grid: { display: false },
        ticks: { font: { size: 9.5, weight: 600 }, autoSkip: false, maxRotation: isHoriz ? 0 : 38, minRotation: isHoriz ? 0 : 20 }
      };

      fcState.charts.benchAll = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: `Highest Benchmark (${uWord})`, data: top.map(m => Math.round(hiV(m))), backgroundColor: 'rgba(16, 185, 129, 0.86)', borderRadius: 4 },
            { label: `Average Life (${uWord})`, data: top.map(m => Math.round(avV(m))), backgroundColor: 'rgba(29, 111, 242, 0.86)', borderRadius: 4 },
            { label: `Lowest Life (${uWord})`, data: top.map(m => Math.round(loV(m))), backgroundColor: 'rgba(239, 68, 68, 0.84)', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: isHoriz ? 'y' : 'x',
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                title: items => {
                  const m = top[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: ctx => {
                  const m = top[ctx.dataIndex];
                  if (ctx.datasetIndex === 0) return `Highest Benchmark: ${fmtNum(ctx.raw)} ${uWord} (Best M/C: ${m.bestMc})`;
                  if (ctx.datasetIndex === 2) return `Lowest Life: ${fmtNum(ctx.raw)} ${uWord} (Worst M/C: ${m.worstMc})`;
                  return `Avg Life: ${fmtNum(ctx.raw)} ${uWord} • Slabs: ${m.slabsArr.join(', ')}`;
                }
              }
            }
          },
          scales: isHoriz ? { x: vScale, y: cScale } : { x: cScale, y: vScale }
        }
      });
    }

    const tbody = document.getElementById('tbodyFcBenchAll');
    if (tbody) {
      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">No life-benchmarked materials match these Fleet × Slab filters.</td></tr>`;
      } else {
        tbody.innerHTML = rows.slice(0, 150).map(m => {
          const hi = hiV(m), av = avV(m), lo = loV(m);
          const ratioPct = hi > 0 ? Math.round((lo / hi) * 100) : 100;
          const gapCls = ratioPct < 55 ? 'badge-red' : (ratioPct < 80 ? 'pl-act-verify' : 'badge-green');
          const slabDisp = m.slabsArr.length <= 2 ? m.slabsArr.join(', ') : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]}`;
          return `
            <tr>
              <td>
                <strong>${esc(m.material)}</strong>
                <div style="max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--text-secondary);" title="${esc(m.description)}">${esc(m.description)}</div>
              </td>
              <td>
                <div style="font-size:10.5px;font-weight:600;">${esc(m.subCat)}</div>
                <div style="font-size:9.5px;color:var(--text-muted);">${esc(slabDisp)}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:#059669;font-size:12px;">${fmtNum(Math.round(hi))} ${uShort}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">Best: ${esc(m.bestMc)}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:var(--brand-blue);font-size:12px;">${fmtNum(Math.round(av))} ${uShort}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">${isHmr ? `${Math.round(m.avgDays)} d` : `${fmtNum(m.avgHmr, 0)} h`}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:#dc2626;font-size:12px;">${fmtNum(Math.round(lo))} ${uShort}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">Low: ${esc(m.worstMc)}</div>
              </td>
              <td class="num"><span class="badge ${gapCls}">${ratioPct}% of High</span></td>
              <td class="num" style="white-space:nowrap;">
                <strong>${fmtCur(m.spend)}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">${m.freq} POs</div>
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  // ==========================================================================
  // SUB-TAB 3: NEXT-SLAB PROCUREMENT & VMI AVAILABILITY PLANNER
  // ==========================================================================
  function renderProcurementSubTab() {
    const data = getData();
    const allCc = data.capConsumption || [];
    const fleetMeta = (data.fleetMeta || []).filter(u =>
      (fcState.fleet === 'ALL' || u.equipment === fcState.fleet) &&
      (fcState.cohort === 'ALL' || u.fleet_cohort === fcState.cohort)
    );
    const activeUnits = fleetMeta.filter(u => u.mc !== '60243');

    // Populate Target Machine selector
    const mcSel = document.getElementById('fcProcMcSelect');
    if (mcSel) {
      mcSel.innerHTML = `<option value="ALL">All Active Units in Scope (${activeUnits.length})</option>` +
        activeUnits.map(u => `<option value="${esc(u.mc)}">${esc(u.mc)} — ${esc(u.equipment)} (${u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})</option>`).join('');
      if (fcState.procMc !== 'ALL' && !activeUnits.some(u => u.mc === fcState.procMc)) fcState.procMc = 'ALL';
      mcSel.value = fcState.procMc;
    }

    const targetUnits = fcState.procMc === 'ALL'
      ? activeUnits
      : activeUnits.filter(u => u.mc === fcState.procMc);

    // Compute each machine's Current Slab, Next Upcoming Slab, Hrs & Days Remaining, and Peer-Driven Next-Slab Spend
    const equipSchedule = fleetMeta.map(u => {
      const isRetired = u.mc === '60243';
      const step = u.slab_step || 5000;
      const smr = Number(u.max_smr) || 0;
      const curIdx = Math.max(1, Math.floor(smr / step) + 1);
      const nextIdx = curIdx + 1;
      const nextBoundary = curIdx * step;
      const hrsLeft = Math.max(0, nextBoundary - smr);
      const daily = u.avg_daily_hrs > 0 ? u.avg_daily_hrs : 8.5;
      const daysLeft = isRetired ? null : Math.round(hrsLeft / daily);

      // Estimate upcoming slab spend from peers of same equipment in SLAB nextIdx, fallback to machine's trailing slab avg
      const peerNextLines = allCc.filter(r => r.equipment === u.equipment && r.slab === `SLAB ${nextIdx}`);
      const peerMcs = new Set(peerNextLines.map(r => r.mc));
      let predSpend = 0;
      if (peerMcs.size > 0) {
        predSpend = peerNextLines.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / peerMcs.size;
      } else {
        const ownLines = allCc.filter(r => r.mc === u.mc && r.slab && r.slab !== 'Unassigned');
        const ownSlabs = new Set(ownLines.map(r => r.slab));
        predSpend = ownSlabs.size > 0
          ? (ownLines.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / ownSlabs.size) * 1.08
          : 0;
      }

      return {
        u,
        isRetired,
        curSlab: `SLAB ${curIdx}`,
        nextSlab: `SLAB ${nextIdx}`,
        nextIdx,
        hrsLeft,
        daysLeft,
        predSpend: isRetired ? 0 : predSpend
      };
    }).sort((a, b) => {
      if (a.isRetired !== b.isRetired) return a.isRetired ? 1 : -1;
      return (a.daysLeft ?? 99999) - (b.daysLeft ?? 99999);
    });

    const activeSched = equipSchedule.filter(e => !e.isRetired && targetUnits.some(u => u.mc === e.u.mc));
    const dominantNextSlab = activeSched.length
      ? Object.entries(activeSched.reduce((acc, e) => { acc[e.nextSlab] = (acc[e.nextSlab] || 0) + 1; return acc; }, {}))
        .sort((a, b) => b[1] - a[1])[0][0]
      : 'SLAB 5';

    // Build Upcoming Slab Material Procurement Plan from:
    // (1) Peer actual consumption in each active unit's upcoming slab (exact same equipment)
    // (2) Recurring historical slab spares for that unit/fleet
    const vmiMap = getVmiMap();
    const planMap = {};

    activeSched.forEach(sched => {
      const eq = sched.u.equipment;
      const tgtSlab = sched.nextSlab;
      const peerLines = allCc.filter(r =>
        r.equipment === eq && r.slab === tgtSlab &&
        (fcState.procSpendCat === 'ALL' || r.category === fcState.procSpendCat)
      );
      const peerMcs = new Set(peerLines.map(r => r.mc));

      if (peerMcs.size > 0) {
        const perMat = {};
        peerLines.forEach(r => {
          const k = r.material;
          if (!k) return;
          if (!perMat[k]) perMat[k] = { r, qty: 0, spend: 0, mcs: new Set() };
          perMat[k].qty += Number(r.qty) || 0;
          perMat[k].spend += Number(r.total_consumption) || 0;
          perMat[k].mcs.add(r.mc);
        });
        Object.entries(perMat).forEach(([mat, g]) => {
          const avgQtyPerUnit = Math.max(1, Math.round(g.qty / peerMcs.size));
          const avgRate = g.qty > 0 ? g.spend / g.qty : 0;
          if (!planMap[mat]) {
            planMap[mat] = {
              material: mat,
              description: g.r.description || mat,
              subCat: g.r.material_category || 'General & Other Spares',
              spendCat: g.r.category || 'Cap Consumption',
              basis: `Peer ${tgtSlab} Actual (${peerMcs.size} unit${peerMcs.size > 1 ? 's' : ''})`,
              plannedQty: 0,
              unitRate: avgRate,
              targetSlabs: new Set(),
              targetUnits: new Set()
            };
          }
          planMap[mat].plannedQty += avgQtyPerUnit;
          planMap[mat].targetSlabs.add(tgtSlab);
          planMap[mat].targetUnits.add(sched.u.mc);
        });
      } else {
        // Fallback: recurring spares from machine's own prior slabs
        const ownLines = allCc.filter(r =>
          r.mc === sched.u.mc && r.slab && r.slab !== 'Unassigned' &&
          (fcState.procSpendCat === 'ALL' || r.category === fcState.procSpendCat)
        );
        const byM = {};
        ownLines.forEach(r => {
          const k = r.material;
          if (!k) return;
          if (!byM[k]) byM[k] = { r, qty: 0, spend: 0, slabs: new Set() };
          byM[k].qty += Number(r.qty) || 0;
          byM[k].spend += Number(r.total_consumption) || 0;
          byM[k].slabs.add(r.slab);
        });
        Object.entries(byM).forEach(([mat, g]) => {
          if (g.slabs.size < 2) return; // recurring across >=2 prior slabs
          const avgQty = Math.max(1, Math.round(g.qty / g.slabs.size));
          const rate = g.qty > 0 ? g.spend / g.qty : 0;
          if (!planMap[mat]) {
            planMap[mat] = {
              material: mat,
              description: g.r.description || mat,
              subCat: g.r.material_category || 'General & Other Spares',
              spendCat: g.r.category || 'Cap Consumption',
              basis: `Recurring (${g.slabs.size} prior slabs)`,
              plannedQty: 0,
              unitRate: rate,
              targetSlabs: new Set(),
              targetUnits: new Set()
            };
          }
          planMap[mat].plannedQty += avgQty;
          planMap[mat].targetSlabs.add(tgtSlab);
          planMap[mat].targetUnits.add(sched.u.mc);
        });
      }
    });

    let planRows = Object.values(planMap).map(p => {
      const vmi = vmiMap[p.material] !== undefined ? vmiMap[p.material] : null;
      const bm = getMaterialBenchmark(p.material, fcState.fleet, fcState.procMc);
      let netOrder = 0;
      let action = 'IN STOCK';
      if (vmi === null) {
        netOrder = p.plannedQty;
        action = 'VERIFY STOCK';
      } else if (vmi < p.plannedQty) {
        netOrder = Math.max(1, Math.ceil(p.plannedQty - vmi));
        action = 'ORDER NOW';
      } else if (vmi < Math.ceil(p.plannedQty * 1.25)) {
        netOrder = 0;
        action = 'PLAN REORDER';
      }
      const estCost = netOrder * (p.unitRate || 0);
      const totalPlannedVal = p.plannedQty * (p.unitRate || 0);
      return {
        ...p,
        vmiAvail: vmi,
        netOrder,
        estCost,
        totalPlannedVal,
        action,
        slabsTxt: Array.from(p.targetSlabs).sort((a, b) => slabNum(a) - slabNum(b)).join(', '),
        unitsCount: p.targetUnits.size,
        ...bm
      };
    });

    if (fcState.procAction !== 'ALL') {
      planRows = planRows.filter(r => r.action === fcState.procAction);
    }
    if (fcState.procSearch) {
      planRows = planRows.filter(r =>
        `${r.material} ${r.description} ${r.subCat} ${r.basis}`.toLowerCase().includes(fcState.procSearch)
      );
    }

    const actW = { 'ORDER NOW': 0, 'VERIFY STOCK': 1, 'PLAN REORDER': 2, 'IN STOCK': 3 };
    planRows.sort((a, b) => (actW[a.action] - actW[b.action]) || (b.estCost - a.estCost) || (b.totalPlannedVal - a.totalPlannedVal));

    fcState.lastProcCsvRows = planRows.map(r => [
      fcState.fleet, fcState.procMc, r.slabsTxt, r.material, r.description, r.subCat, r.spendCat,
      r.basis, r.avgDays.toFixed(1), r.highDays.toFixed(1),
      r.plannedQty, r.vmiAvail === null ? 'UNMAPPED' : r.vmiAvail, r.netOrder, r.estCost.toFixed(2), r.action
    ]);

    // 4 Procurement KPIs
    const predTotalBudget = activeSched.reduce((s, e) => s + e.predSpend, 0);
    const orderNowRows = planRows.filter(r => r.action === 'ORDER NOW');
    const netProcCost = planRows.reduce((s, r) => s + r.estCost, 0);
    const inStockRows = planRows.filter(r => r.action === 'IN STOCK' || r.action === 'PLAN REORDER');

    const kpiEl = document.getElementById('fcProcKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Predicted Next-Slab Spend</span><i class="fa-solid fa-wand-magic-sparkles"></i></div>
          <div class="pl-kpi-val">${fmtCur(predTotalBudget)}</div>
          <div class="pl-kpi-sub">Across <strong>${activeSched.length}</strong> active units entering ${esc(dominantNextSlab)}</div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Planned Upcoming Materials</span><i class="fa-solid fa-boxes-stacked"></i></div>
          <div class="pl-kpi-val">${fmtNum(planRows.length)} UMCs</div>
          <div class="pl-kpi-sub"><strong>${inStockRows.length}</strong> ready in VMI stock</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>ORDER NOW (VMI Deficit)</span><i class="fa-solid fa-triangle-exclamation"></i></div>
          <div class="pl-kpi-val" style="color:#dc2626;">${fmtNum(orderNowRows.length)} Parts</div>
          <div class="pl-kpi-sub">Shortfall vs. next-slab requirement</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>Est. Net Procurement Value</span><i class="fa-solid fa-cart-shopping"></i></div>
          <div class="pl-kpi-val">${fmtCur(netProcCost)}</div>
          <div class="pl-kpi-sub">Net order qty × historical unit rate</div>
        </div>
      `;
    }

    // Previous Slabs -> Upcoming Slab Forecast Chart
    const histLines = getScopedPoLines(fcState.fleet, fcState.procMc === 'ALL' ? 'ALL' : fcState.procMc, true);
    const histSlabs = aggregateBySlab(histLines, []);
    const nextBadge = document.getElementById('fcProcNextSlabBadge');
    if (nextBadge) nextBadge.textContent = `Forecast: ${dominantNextSlab} (Pred)`;

    const trendCanvas = document.getElementById('chartFcProcTrend');
    if (trendCanvas && window.Chart) {
      if (fcState.charts.procTrend) fcState.charts.procTrend.destroy();
      const labels = [...histSlabs.map(r => r.slab), `${dominantNextSlab} (Plan)`];
      const capSeries = [...histSlabs.map(r => Math.round(r.cap)), null];
      const nonSeries = [...histSlabs.map(r => Math.round(r.nonCap)), null];
      const getSeries = [...histSlabs.map(r => Math.round(r.get)), null];
      const predSeries = [...histSlabs.map(() => null), Math.round(predTotalBudget)];

      fcState.charts.procTrend = new Chart(trendCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Historical CAP', data: capSeries, backgroundColor: 'rgba(29, 111, 242, 0.85)', borderRadius: 4 },
            { label: 'Historical NON-CAP', data: nonSeries, backgroundColor: 'rgba(245, 158, 11, 0.85)', borderRadius: 4 },
            { label: 'Historical GET', data: getSeries, backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 4 },
            { label: `Predicted ${dominantNextSlab}`, data: predSeries, backgroundColor: 'rgba(16, 185, 129, 0.88)', borderColor: '#047857', borderWidth: 2, borderRadius: 5 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } }
          },
          scales: {
            x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { stacked: true, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });
    }

    // Equipment Next-Slab Countdown Schedule Table
    const eqTbody = document.getElementById('tbodyFcProcEquip');
    if (eqTbody) {
      eqTbody.innerHTML = equipSchedule.map(e => {
        const isSel = e.u.mc === fcState.procMc;
        if (e.isRetired) {
          return `
            <tr class="pl-row-retired">
              <td><strong>${esc(e.u.mc)}</strong> <span class="badge badge-neutral" style="font-size:9px;">Retired (Jul 2017)</span></td>
              <td>${esc(e.u.equipment)}</td>
              <td class="num">—</td>
              <td class="num">—</td>
              <td class="num">Excluded</td>
            </tr>
          `;
        }
        const urgCls = e.daysLeft <= 60 ? 'pl-badge-imminent' : (e.daysLeft <= 180 ? 'pl-badge-plan' : 'pl-badge-monitor');
        return `
          <tr data-proc-mc="${esc(e.u.mc)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}">
            <td><strong>${esc(e.u.mc)}</strong><div style="font-size:9.5px;color:var(--text-muted);">${esc(e.u.equipment)} • ${e.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</div></td>
            <td><strong>${esc(e.curSlab)}</strong> → <span class="badge badge-blue" style="font-size:9.5px;padding:1px 5px;">${esc(e.nextSlab)}</span></td>
            <td class="num">${fmtNum(e.hrsLeft, 0)} h</td>
            <td class="num"><span class="badge ${urgCls}" style="font-size:9.5px;padding:1px 6px;">${fmtNum(e.daysLeft)} d</span></td>
            <td class="num"><strong style="color:var(--brand-blue);">${fmtCur(e.predSpend)}</strong></td>
          </tr>
        `;
      }).join('');

      eqTbody.querySelectorAll('tr[data-proc-mc]').forEach(tr => {
        tr.addEventListener('click', () => {
          const picked = tr.getAttribute('data-proc-mc');
          fcState.procMc = fcState.procMc === picked ? 'ALL' : picked;
          const sel = document.getElementById('fcProcMcSelect');
          if (sel) sel.value = fcState.procMc;
          renderProcurementSubTab();
        });
      });
    }

    // Upcoming Slab Material Procurement & VMI Plan Table
    const planBadge = document.getElementById('fcProcPlanCountBadge');
    if (planBadge) planBadge.textContent = `${fmtNum(planRows.length)} Materials`;
    const planTbody = document.getElementById('tbodyFcProcPlan');
    if (planTbody) {
      if (!planRows.length) {
        planTbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">No planned materials match these VMI / search filters.</td></tr>`;
      } else {
        planTbody.innerHTML = planRows.slice(0, 150).map(r => {
          const actCls = r.action === 'ORDER NOW' ? 'pl-act-order'
            : (r.action === 'VERIFY STOCK' || r.action === 'PLAN REORDER' ? 'pl-act-verify' : 'pl-act-stock');
          const lifeDisp = r.hasLife
            ? `<strong>${Math.round(r.avgDays)} d</strong><div style="font-size:9.5px;color:#059669;">High: ${Math.round(r.highDays)} d</div>`
            : '—';
          return `
            <tr>
              <td>
                <strong>${esc(r.material)}</strong>
                <div style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(r.description)}">${esc(r.description)}</div>
              </td>
              <td>
                <div style="font-size:10px;font-weight:600;">${esc(r.subCat)}</div>
                <span class="badge badge-neutral" style="font-size:8.5px;padding:0 5px;">${r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'NON-Cap Consumption' ? 'NON-CAP' : 'GET')}</span>
              </td>
              <td>
                <div style="font-size:10px;font-weight:600;">${esc(r.basis)}</div>
                <div style="font-size:9.5px;color:var(--text-muted);">${esc(r.slabsTxt)} (${r.unitsCount}u)</div>
              </td>
              <td class="num" style="white-space:nowrap;">${lifeDisp}</td>
              <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
              <td class="num" style="color:${r.action === 'ORDER NOW' ? '#dc2626' : '#059669'};font-weight:700;">${r.vmiAvail === null ? 'Unmap' : fmtNum(r.vmiAvail)}</td>
              <td class="num"><strong style="color:${r.netOrder > 0 ? '#dc2626' : 'var(--text-muted)'};">${fmtNum(r.netOrder)}</strong></td>
              <td class="num" style="white-space:nowrap;"><strong>${r.estCost > 0 ? fmtCur(r.estCost) : '—'}</strong></td>
              <td><span class="badge ${actCls}">${esc(r.action)}</span></td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  // ==========================================================================
  // MASTER RENDER & DASHBOARD SYNC
  // ==========================================================================
  function render() {
    const panel = document.getElementById('view-fleet-consumption');
    if (!panel) return;
    initControlsOnce();

    if (fcState.subTab === 'benchmark') {
      renderBenchmarkSubTab();
    } else if (fcState.subTab === 'procurement') {
      renderProcurementSubTab();
    } else {
      renderSlabsSubTab();
    }

    if (fcState.sdOpen) renderSlabDrawer();
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    const prevEquip = fcState.dashEquipment;
    const prevCohort = fcState.dashCohort;
    const prevYear = fcState.dashYear;
    const prevSlab = fcState.dashSlab;

    fcState.currencyMode = dashState.currencyMode || 'M';
    fcState.darkMode = Boolean(dashState.darkMode);
    fcState.dashCohort = dashState.fleetCohort || 'ALL';
    fcState.dashEquipment = dashState.equipment || 'ALL';
    fcState.dashMc = dashState.mc || 'ALL';
    fcState.dashYear = dashState.year || 'ALL';
    fcState.dashSlab = dashState.slab || 'ALL';

    if (fcState.dashEquipment !== prevEquip) {
      fcState.fleet = fcState.dashEquipment;
      fcState.overallMc = 'ALL';
      fcState.bmMc = 'ALL';
      fcState.procMc = 'ALL';
    }
    if (fcState.dashMc !== 'ALL') {
      fcState.overallMc = fcState.dashMc;
    }
    if (fcState.dashCohort !== prevCohort) {
      fcState.cohort = fcState.dashCohort;
      const cEl = document.getElementById('fcCohortFilter');
      if (cEl) cEl.value = fcState.cohort;
    }
    if (fcState.dashYear !== prevYear) {
      fcState.year = fcState.dashYear;
      const yEl = document.getElementById('fcYearFilter');
      if (yEl) yEl.value = fcState.year;
    }
    if (fcState.dashSlab !== prevSlab) {
      fcState.slab = fcState.dashSlab;
      fcState.bmSlab = fcState.dashSlab;
      const slEl = document.getElementById('fcTopSlabFilter');
      if (slEl) slEl.value = fcState.slab;
    }

    if (dashState.activeView === 'fleet-consumption' || dashState.activeView === 'all') {
      render();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(fcState.charts).forEach(ch => { if (ch && typeof ch.resize === 'function') ch.resize(); });
      fcState.equipCharts.forEach(ch => { if (ch && typeof ch.resize === 'function') ch.resize(); });
    });
  }

  window.KIM_FLEET_CONSUMPTION = {
    render,
    syncFromDashboard,
    onViewActivated: () => { render(); resizeCharts(); },
    openSlabDrawer,
    closeSlabDrawer,
    resizeCharts
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
