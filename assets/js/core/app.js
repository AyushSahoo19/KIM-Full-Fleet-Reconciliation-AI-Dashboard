// ============================================================================
// TATA STEEL | KIM EQUIPMENT MAINTENANCE — CAP RECONCILIATION DASHBOARD v6.0
// Full KIM Komatsu Fleet (13 Units • 6 Equipment Types • Oct 2015 – Oct 2026)
// Contractual HMR Slabs • FMC / NON-FMC / GET 3-Category Reconciliation
// ============================================================================

(function () {
  const DATA = window.RECON_DATA || {
    fleetMeta: [],
    yearwiseCapValue: [],
    capConsumption: [],
    slab5AllDumper: [],
    capConsumptionSlab5: []
  };

  if (window.Chart) {
    Chart.defaults.font.family = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    Chart.defaults.color = '#64748b';
  }

  const FLEET_MAP = {};
  (DATA.fleetMeta || []).forEach(m => { FLEET_MAP[m.mc] = m; });

  const state = {
    currencyMode: 'M',
    darkMode: false,
    activeView: 'overview',
    searchQuery: '',
    division: 'ALL',
    department: 'ALL',
    section: 'ALL',
    fleetCohort: 'ALL',
    equipment: 'ALL',
    model: 'ALL',
    mc: 'ALL',
    year: 'ALL',
    slab: 'ALL',
    category: 'ALL',
    subCategory: 'ALL',
    trendMode: 'year',
    capValBreakMode: 'fleet',
    slabCompMode: 'combo',
    slabChartType: 'vs_cap',
    areaMetric: 'cap_value',
    yearTableMode: 'summary',
    slabSubViz: 'bar',
    selectedSlabForUmc: 'ALL',
    selectedAnalyticsSubCat: 'ALL',
    sySubTab: 'slabs',
    showSlabCalcTable: false,
    showHmrMatrix: false,
    syHmrUnit: 'days',
    syHmrSearch: '',
    syHmrSelectedMaterial: null,
    tree1SelectedYear: null,
    tree1SelectedRate: null,
    tree2Mode: 'year',
    tree2SelectedL1: null,
    tree2SelectedL2: null,
    decompSearch: '',
    fleetSubView: 'both',
    fleetBenchMode: 'all_fleet',
    unitCompMetric: 'cap_vs_fmc',
    unitSlabTrendMetric: 'fmc',
    unitMatrixMode: 'summary',
    sidebarCollapsed: false,
    vmiStatusFilter: 'ALL',
    vmiSearch: '',
    vmiPage: 1,
    vmiPageSize: 50,
    slab5Dumper: 'ALL'
  };

  const charts = {};

  // ==================== FORMATTERS ====================
  function fmtCurrency(val, forceExact = false) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (forceExact) {
      return sign + '₹' + abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    if (state.currencyMode === 'M') {
      if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
      if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
      return sign + '₹' + abs.toFixed(0);
    }
    if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + ' Cr';
    if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + ' L';
    return sign + '₹' + abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  }

  function fmtIndianExact(val) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    return sign + Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtNumber(val, decimals = 0) {
    return (Number(val) || 0).toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    });
  }

  function yearSortKey(y) {
    const m = String(y || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function slabSortKey(s) {
    const m = String(s || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function gridColor() {
    return state.darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.06)';
  }

  function surfaceColor() {
    return state.darkMode ? '#131d31' : '#ffffff';
  }

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ==================== VIEW NAVIGATION (WITH BACK / FORWARD HISTORY) ====================
  const VIEW_LABELS = {
    'overview': 'Overview',
    'analytics': 'Slab & Year',
    'part-life-explorer': 'Part Life',
    'fleet-consumption': 'Fleet Consumption',
    'forecast': 'ABP Planner',
    'decomposition': 'Decomposition',
    'fleet': 'Fleet & VMI',
    'planner': 'AI Trend Planner',
    'material-life': 'Material Life',
    'ai-chat': 'AI Chat',
    'all': 'Full Report'
  };
  const viewHistory = ['overview'];
  let viewHistoryIdx = 0;

  function syncTabHistoryButtons() {
    const backBtn = document.getElementById('btnTabBack');
    const fwdBtn = document.getElementById('btnTabForward');
    if (backBtn) {
      const canBack = viewHistoryIdx > 0;
      backBtn.disabled = !canBack;
      backBtn.title = canBack ? `Back to ${VIEW_LABELS[viewHistory[viewHistoryIdx - 1]] || viewHistory[viewHistoryIdx - 1]}` : 'No previous tab';
    }
    if (fwdBtn) {
      const canFwd = viewHistoryIdx < viewHistory.length - 1;
      fwdBtn.disabled = !canFwd;
      fwdBtn.title = canFwd ? `Forward to ${VIEW_LABELS[viewHistory[viewHistoryIdx + 1]] || viewHistory[viewHistoryIdx + 1]}` : 'No forward tab';
    }
  }

  function switchView(viewId, fromHistory = false) {
    if (!fromHistory && viewHistory[viewHistoryIdx] !== viewId) {
      viewHistory.splice(viewHistoryIdx + 1);
      viewHistory.push(viewId);
      if (viewHistory.length > 30) viewHistory.shift();
      viewHistoryIdx = viewHistory.length - 1;
    }
    state.activeView = viewId;
    syncTabHistoryButtons();

    document.querySelectorAll('#workspaceNav .tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewId);
    });

    document.body.classList.toggle('view-ai-chat-active', viewId === 'ai-chat');

    document.querySelectorAll('.view-panel').forEach(panel => {
      const panelId = panel.getAttribute('data-view-panel');
      const shouldShow = panelId === 'ai-chat'
        ? viewId === 'ai-chat'
        : (viewId === 'all' || panelId === viewId);
      panel.classList.toggle('active', shouldShow);
    });

    requestAnimationFrame(() => {
      Object.values(charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
      if ((viewId === 'planner' || viewId === 'all') && window.KIM_TREND_PLANNER) {
        window.KIM_TREND_PLANNER.onViewActivated();
      }
      if ((viewId === 'material-life' || viewId === 'all') && window.KIM_MATERIAL_LIFE) {
        window.KIM_MATERIAL_LIFE.onViewActivated();
      }
      if ((viewId === 'fleet-consumption' || viewId === 'all') && window.KIM_FLEET_CONSUMPTION) {
        window.KIM_FLEET_CONSUMPTION.onViewActivated();
      }
      if ((viewId === 'part-life-explorer' || viewId === 'all') && window.KIM_PART_LIFE) {
        window.KIM_PART_LIFE.onViewActivated();
      }
      if ((viewId === 'forecast' || viewId === 'all') && window.KIM_ABP_FORECAST) {
        window.KIM_ABP_FORECAST.onViewActivated();
      }
      if (viewId === 'ai-chat' && window.KIM_AI_CHAT) {
        window.KIM_AI_CHAT.onViewActivated();
      }
    });

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  window.__switchView = switchView;

  // ==================== SLICER INITIALIZATION & BIDIRECTIONAL LINKAGE ====================
  function getCohortFleet() {
    const fleet = DATA.fleetMeta || [];
    if (state.fleetCohort === 'ALL') return fleet;
    return fleet.filter(m => (m.fleet_cohort || 'Old Fleet') === state.fleetCohort);
  }

  function populateEquipmentSlicer() {
    const eqEl = document.getElementById('slicerEquipment');
    if (!eqEl) return;
    const fleet = getCohortFleet();
    const equips = [...new Set(fleet.map(m => m.equipment).filter(Boolean))];
    eqEl.innerHTML = `<option value="ALL">All Equipments (${equips.length} Types)</option>` +
      equips.map(eq => {
        const eqUnits = fleet.filter(m => m.equipment === eq);
        const mod = eqUnits[0] ? eqUnits[0].model : '';
        const uWord = eqUnits.length === 1 ? 'Unit' : 'Units';
        return `<option value="${eq}">${eq} — ${mod} (${eqUnits.length} ${uWord})</option>`;
      }).join('');
    if (state.equipment !== 'ALL' && !equips.includes(state.equipment)) {
      state.equipment = 'ALL';
      state.model = 'ALL';
      state.mc = 'ALL';
    }
    eqEl.value = state.equipment;
  }

  function populateMcSlicer() {
    const el = document.getElementById('slicerMC');
    if (!el) return;
    const fleet = getCohortFleet();
    const filteredFleet = fleet.filter(m => {
      if (state.equipment !== 'ALL' && m.equipment !== state.equipment) return false;
      if (state.model !== 'ALL' && m.model !== state.model) return false;
      return true;
    });

    let html = '';
    const cohortTag = state.fleetCohort === 'ALL' ? 'KIM Fleet' : state.fleetCohort;
    if (state.equipment === 'ALL' && state.model === 'ALL') {
      html += `<option value="ALL">All ${cohortTag} (${fleet.length} Units)</option>`;
    } else {
      const scopeLbl = state.equipment !== 'ALL' ? state.equipment : state.model;
      const unitWord = filteredFleet.length === 1 ? 'Unit' : 'Units';
      html += `<option value="ALL">All ${scopeLbl} (${filteredFleet.length} ${unitWord})</option>`;
      html += `<option value="ALL_FLEET">← Show All ${fleet.length} ${cohortTag} Units</option>`;
    }

    const groups = new Map();
    filteredFleet.forEach(m => {
      if (!groups.has(m.equipment)) groups.set(m.equipment, []);
      groups.get(m.equipment).push(m);
    });

    groups.forEach((items, eq) => {
      const steps = [...new Set(items.map(u => (u.slab_step / 1000).toFixed(u.slab_step % 1000 ? 1 : 0) + 'k'))].join('/');
      html += `<optgroup label="${eq} • ${items[0].model} (${steps} HMR Slabs)">`;
      items.forEach(m => {
        const cTag = m.fleet_cohort === 'New Fleet' ? 'NEW' : 'OLD';
        html += `<option value="${m.mc}">${m.mc} — ${m.cust_no} [${cTag}]</option>`;
      });
      html += `</optgroup>`;
    });

    el.innerHTML = html;

    const validVals = new Set(['ALL', ...filteredFleet.map(m => m.mc)]);
    if (!validVals.has(state.mc)) {
      state.mc = 'ALL';
    }
    el.value = state.mc;
  }

  function renderEquipmentContextStrip() {
    const pillsEl = document.getElementById('equipQuickPills');
    const stripEl = document.getElementById('activeEquipmentStrip');
    const fleet = getCohortFleet();

    if (pillsEl) {
      const eqCounts = new Map();
      fleet.forEach(m => { eqCounts.set(m.equipment, (eqCounts.get(m.equipment) || 0) + 1); });
      const allLbl = state.fleetCohort === 'ALL' ? `All Fleet (${fleet.length})` : `${state.fleetCohort} (${fleet.length})`;
      const items = [
        { key: 'ALL', label: allLbl },
        ...[...eqCounts.entries()].map(([eq, cnt]) => ({
          key: eq,
          label: `${eq.replace('WATER SPRINKLER', 'SPRINKLER')} (${cnt})`
        }))
      ];
      pillsEl.innerHTML = items.map(it =>
        `<button type="button" class="equip-pill-btn ${state.equipment === it.key ? 'active' : ''}" onclick="window.__selectEquipmentType('${it.key}')">${escHtml(it.label)}</button>`
      ).join('');
    }

    if (stripEl) {
      const activeUnits = fleet.filter(m => {
        if (state.equipment !== 'ALL' && m.equipment !== state.equipment) return false;
        if (state.model !== 'ALL' && m.model !== state.model) return false;
        if (state.mc !== 'ALL' && m.mc !== state.mc) return false;
        return true;
      });
      if (activeUnits.length === 1) {
        const u = activeUnits[0];
        stripEl.innerHTML = `
          <span class="equip-meta-tag"><i class="fa-solid fa-truck-monster" style="color:var(--brand-blue);"></i> ${escHtml(u.equipment)} • ${escHtml(u.fleet_cohort || 'Old Fleet')}</span>
          <span class="equip-meta-tag">Model: ${escHtml(u.model)} • ${escHtml(u.mc)} (${escHtml(u.cust_no)})</span>
          <span class="equip-meta-tag">Slab: ${fmtNumber(u.slab_step)} HMR • ${u.avg_daily_hrs ? u.avg_daily_hrs.toFixed(1) + ' h/day' : 'Retired'}</span>
        `;
      } else if (state.equipment !== 'ALL' && activeUnits.length > 0) {
        const models = [...new Set(activeUnits.map(u => u.model))].join(', ');
        const mcs = activeUnits.map(u => `${u.mc} (${u.cust_no})`).join(' • ');
        const steps = [...new Set(activeUnits.map(u => fmtNumber(u.slab_step)))].join(' / ');
        stripEl.innerHTML = `
          <span class="equip-meta-tag">Model: ${escHtml(models)} (${activeUnits.length} Units)</span>
          <span class="equip-meta-tag" title="${escHtml(mcs)}">Units: ${activeUnits.map(u => u.mc).join(', ')}</span>
          <span class="equip-meta-tag">Slab: ${steps} HMR</span>
        `;
      } else {
        const eqCnt = new Set(fleet.map(u => u.equipment)).size;
        const oldCnt = fleet.filter(u => (u.fleet_cohort || 'Old Fleet') === 'Old Fleet').length;
        const newCnt = fleet.filter(u => u.fleet_cohort === 'New Fleet').length;
        const cohortDesc = state.fleetCohort === 'ALL'
          ? `${oldCnt} Old + ${newCnt} New = ${fleet.length} Units`
          : `${state.fleetCohort} • ${fleet.length} Units`;
        stripEl.innerHTML = `
          <span class="equip-meta-tag">${eqCnt} Types • ${cohortDesc}</span>
          <span class="equip-meta-tag">Slabs: 6k / 5k / 3.5k / 3k HMR</span>
        `;
      }
    }
  }

  window.__selectEquipmentType = function (eq) {
    state.equipment = eq;
    const eqEl = document.getElementById('slicerEquipment');
    if (eqEl) eqEl.value = eq;

    // Auto-sync Model dropdown to match Equipment Type
    if (eq === 'ALL') {
      state.model = 'ALL';
    } else {
      const modelsForEq = [...new Set((DATA.fleetMeta || []).filter(m => m.equipment === eq).map(m => m.model))];
      state.model = modelsForEq.length === 1 ? modelsForEq[0] : 'ALL';
    }
    const modEl = document.getElementById('slicerModel');
    if (modEl) modEl.value = state.model;

    // Reset unit to ALL units of that equipment type (or keep valid)
    state.mc = 'ALL';
    state.selectedSlabForUmc = 'ALL';
    state.vmiPage = 1;
    populateMcSlicer();
    populateDependentSlicers();
    syncCrossTabEquipmentContext();
    renderDashboard();
  };

  function populateFleetBenchmarkFilter() {
    const el = document.getElementById('slab5DumperFilter');
    if (!el) return;
    if (state.fleetBenchMode === 'slab5') {
      el.innerHTML = `
        <option value="ALL">All 4 Dumpers</option>
        <option value="N10706">N10706 Only</option>
        <option value="N10710">N10710 Only</option>
        <option value="N10711">N10711 Only</option>
        <option value="N10712">N10712 Only</option>
      `;
    } else {
      const equips = [...new Set((DATA.fleetMeta || []).map(m => m.equipment))];
      el.innerHTML = `<option value="ALL">All Equipments (13 Units)</option>` +
        equips.map(eq => `<option value="${eq}">${eq}</option>`).join('');
    }
    state.slab5Dumper = 'ALL';
    el.value = 'ALL';
  }

  function getScopedRowsForSlicers() {
    const matchEqMc = (r) => {
      if (state.fleetCohort !== 'ALL' && (r.fleet_cohort || 'Old Fleet') !== state.fleetCohort) return false;
      if (state.equipment !== 'ALL' && r.equipment !== state.equipment) return false;
      if (state.model !== 'ALL' && r.model !== state.model) return false;
      if (state.mc !== 'ALL' && r.mc !== state.mc) return false;
      return true;
    };
    return {
      yw: DATA.yearwiseCapValue.filter(matchEqMc),
      cc: DATA.capConsumption.filter(matchEqMc)
    };
  }

  function populateDependentSlicers() {
    const { yw, cc } = getScopedRowsForSlicers();

    // Cascade Operating Year dropdown
    const years = [...new Set([
      ...yw.map(r => r.year).filter(Boolean),
      ...cc.map(r => r.year).filter(Boolean)
    ])].sort((a, b) => yearSortKey(a) - yearSortKey(b));

    const yrEl = document.getElementById('slicerYear');
    if (yrEl) {
      const yrLabel = years.length
        ? `All Years (${years[0]}–${years[years.length - 1]})`
        : 'All Years';
      yrEl.innerHTML = `<option value="ALL">${yrLabel}</option>` +
        years.map(y => `<option value="${y}">${y}</option>`).join('');
      if (state.year !== 'ALL' && !years.includes(state.year)) {
        state.year = 'ALL';
      }
      yrEl.value = state.year;
    }

    // Cascade HMR Slab dropdown with exact contractual HMR intervals for the selected equipment/unit
    const slabIntervals = new Map();
    const addSlab = (r) => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!slabIntervals.has(r.slab)) slabIntervals.set(r.slab, new Set());
      if (r.hmr_interval && r.hmr_interval !== 'N/A') slabIntervals.get(r.slab).add(r.hmr_interval);
    };
    yw.forEach(addSlab);
    cc.forEach(addSlab);

    const slabs = [...slabIntervals.keys()].sort((a, b) => slabSortKey(a) - slabSortKey(b));
    const slEl = document.getElementById('slicerSlab');
    if (slEl) {
      const slLabel = slabs.length
        ? `All Slabs (${slabs[0]}–${slabs[slabs.length - 1]})`
        : 'All Slabs';
      slEl.innerHTML = `<option value="ALL">${slLabel}</option>` +
        slabs.map(s => {
          const ivs = [...slabIntervals.get(s)];
          const suffix = ivs.length === 1 ? ` (${ivs[0]} HMR)` : '';
          return `<option value="${s}">${s}${suffix}</option>`;
        }).join('');
      if (state.slab !== 'ALL' && !slabs.includes(state.slab)) {
        state.slab = 'ALL';
      }
      slEl.value = state.slab;
    }
  }

  function syncCrossTabEquipmentContext() {
    // 1. Sync Fleet Reconciliation Benchmark filter with global Equipment Type
    if (state.equipment !== 'ALL') {
      if (state.equipment !== 'DUMPER' && state.fleetBenchMode === 'slab5') {
        state.fleetBenchMode = 'all_fleet';
        document.querySelectorAll('#fleetBenchModePills .seg-btn').forEach(b =>
          b.classList.toggle('active', b.getAttribute('data-bench') === 'all_fleet')
        );
        populateFleetBenchmarkFilter();
      }
      if (state.fleetBenchMode === 'all_fleet') {
        state.slab5Dumper = state.equipment;
        const fEl = document.getElementById('slab5DumperFilter');
        if (fEl) fEl.value = state.equipment;
      }
    } else if (state.mc === 'ALL') {
      if (state.fleetBenchMode === 'all_fleet') {
        state.slab5Dumper = 'ALL';
        const fEl = document.getElementById('slab5DumperFilter');
        if (fEl) fEl.value = 'ALL';
      }
    } else if (state.mc !== 'ALL_DUMPERS' && FLEET_MAP[state.mc]) {
      const eq = FLEET_MAP[state.mc].equipment;
      if (eq !== 'DUMPER' && state.fleetBenchMode === 'slab5') {
        state.fleetBenchMode = 'all_fleet';
        document.querySelectorAll('#fleetBenchModePills .seg-btn').forEach(b =>
          b.classList.toggle('active', b.getAttribute('data-bench') === 'all_fleet')
        );
        populateFleetBenchmarkFilter();
      }
      if (state.fleetBenchMode === 'all_fleet') {
        state.slab5Dumper = eq;
        const fEl = document.getElementById('slab5DumperFilter');
        if (fEl) fEl.value = eq;
      }
    }

    // 2. Sync CAP Forecast target machine & contractual presets with global selection
    const predEl = document.getElementById('predDumper');
    if (predEl && DATA.fleetMeta && DATA.fleetMeta.length) {
      let targetMc = null;
      if (state.mc !== 'ALL' && FLEET_MAP[state.mc]) {
        targetMc = state.mc;
      } else if (state.equipment !== 'ALL') {
        const firstUnit = DATA.fleetMeta.find(m => m.equipment === state.equipment);
        if (firstUnit) targetMc = firstUnit.mc;
      } else if (state.model !== 'ALL') {
        const firstUnit = DATA.fleetMeta.find(m => m.model === state.model);
        if (firstUnit) targetMc = firstUnit.mc;
      } else {
        targetMc = DATA.fleetMeta[0].mc;
      }
      if (targetMc && predEl.value !== targetMc) {
        predEl.value = targetMc;
        syncForecastDefaultsForUnit(targetMc);
      }
    }
  }

  function initSlicers() {
    const divisions = [...new Set(DATA.yearwiseCapValue.map(r => r.division).filter(Boolean))];
    const depts = [...new Set(DATA.yearwiseCapValue.map(r => r.department).filter(Boolean))];
    const sections = [...new Set(DATA.yearwiseCapValue.map(r => r.section).filter(Boolean))];
    const fleet = DATA.fleetMeta || [];
    const equips = [...new Set(fleet.map(m => m.equipment).filter(Boolean))];
    const models = [...new Set(fleet.map(m => m.model).filter(Boolean))];

    const fillSelect = (id, items, allLabel) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = `<option value="ALL">${allLabel}</option>` +
        items.map(i => `<option value="${i}">${i}</option>`).join('');
    };

    fillSelect('slicerDivision', divisions, 'All (Raw Material)');
    fillSelect('slicerDepartment', depts, 'All (OMQ)');
    fillSelect('slicerSection', sections, 'All Sections');
    fillSelect('slicerModel', models, `All Models (${models.length})`);

    // Populate Equipment Type with linked Model & unit count for crystal clarity
    populateEquipmentSlicer();

    // Populate Spare Sub-Category slicer
    const subCats = [...new Set(DATA.capConsumption.map(r => r.sub_category).filter(Boolean))].sort();
    fillSelect('slicerSubCategory', subCats, 'All Sub-Categories');

    populateMcSlicer();
    populateDependentSlicers();
    populateFleetBenchmarkFilter();

    // Populate Forecast target machine dropdown with all 13 units (including Machine No.)
    const predEl = document.getElementById('predDumper');
    if (predEl && fleet.length) {
      predEl.innerHTML = fleet.map(m =>
        `<option value="${m.mc}">${m.equipment} • ${m.model} • ${m.mc} (${m.cust_no})</option>`
      ).join('');
      syncForecastDefaultsForUnit(predEl.value);
    }
  }

  function getFilteredData() {
    const q = state.searchQuery.trim().toLowerCase();

    const yw = DATA.yearwiseCapValue.filter(r => {
      if (!r.year && !r.cap_value) return false;
      if (state.fleetCohort !== 'ALL' && (r.fleet_cohort || 'Old Fleet') !== state.fleetCohort) return false;
      if (state.division !== 'ALL' && r.division !== state.division) return false;
      if (state.department !== 'ALL' && r.department !== state.department) return false;
      if (state.section !== 'ALL' && r.section !== state.section) return false;
      if (state.equipment !== 'ALL' && r.equipment !== state.equipment) return false;
      if (state.model !== 'ALL' && r.model !== state.model) return false;
      if (state.mc !== 'ALL' && r.mc !== state.mc) return false;
      if (state.year !== 'ALL' && r.year !== state.year) return false;
      if (state.slab !== 'ALL' && r.slab !== state.slab) return false;
      if (q) {
        const hay = `${r.mc} ${r.cust_no || ''} ${r.model} ${r.year} ${r.slab} ${r.hmr_interval} ${r.equipment} ${r.section} ${r.cost_hr} ${r.fleet_cohort || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const cc = DATA.capConsumption.filter(r => {
      if (state.fleetCohort !== 'ALL' && (r.fleet_cohort || 'Old Fleet') !== state.fleetCohort) return false;
      if (state.equipment !== 'ALL' && r.equipment !== state.equipment) return false;
      if (state.model !== 'ALL' && r.model !== state.model) return false;
      if (state.mc !== 'ALL' && r.mc !== state.mc) return false;
      if (state.year !== 'ALL' && r.year !== state.year) return false;
      if (state.slab !== 'ALL' && r.slab !== state.slab) return false;
      if (state.category !== 'ALL' && r.category !== state.category) return false;
      if (state.subCategory !== 'ALL' && r.sub_category !== state.subCategory) return false;
      if (q) {
        const hay = `${r.mc} ${r.cust_no || ''} ${r.model} ${r.equipment} ${r.material} ${r.umc_no || ''} ${r.description} ${r.slab} ${r.year} ${r.po_no} ${r.inv_no} ${r.category} ${r.sub_category || ''} ${r.fleet_cohort || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return { yw, cc };
  }

  // ==================== MASTER RENDER ====================
  function renderDashboard() {
    const { yw, cc } = getFilteredData();

    const totalCapValue = yw.reduce((s, r) => s + (r.cap_value || 0), 0);
    const totalRunHrs = yw.reduce((s, r) => s + (r.run_hrs || 0), 0);
    const totalEndSmr = yw.reduce((s, r) => s + (r.end_smr || 0), 0);
    const maxEndSmr = yw.reduce((m, r) => Math.max(m, r.end_smr || 0), 0);
    const totalParity = yw.reduce((s, r) => s + (r.parity || 0), 0);

    const capOnlyRows = cc.filter(r => r.category === 'Cap Consumption');
    const nonCapRows = cc.filter(r => r.category === 'NON-Cap Consumption');
    const getRows = cc.filter(r => r.category === 'GET');
    const totalCapCons = capOnlyRows.reduce((s, r) => s + (r.total_consumption || 0), 0);
    const totalNonCapCons = nonCapRows.reduce((s, r) => s + (r.total_consumption || 0), 0);
    const totalGetCons = getRows.reduce((s, r) => s + (r.total_consumption || 0), 0);
    const totalAllCons = totalCapCons + totalNonCapCons + totalGetCons;

    const netVariance = totalCapValue - totalCapCons;
    const capSharePct = totalAllCons > 0 ? (totalCapCons / totalAllCons) * 100 : 0;
    const utilizationPct = totalCapValue > 0 ? (totalCapCons / totalCapValue) * 100 : 0;

    // Header Status Chip + Live Equipment Context Strip
    renderEquipmentContextStrip();
    let scopeText = '';
    if (state.mc !== 'ALL') {
      const m = FLEET_MAP[state.mc];
      scopeText = m ? `${m.equipment} • ${m.mc} (${m.cust_no} • ${m.model})` : state.mc;
    } else if (state.equipment !== 'ALL') {
      const cPrefix = state.fleetCohort === 'ALL' ? '' : `${state.fleetCohort} • `;
      scopeText = `${cPrefix}${state.equipment}${state.model !== 'ALL' ? ` (${state.model})` : ''}`;
    } else {
      const cohortUnits = getCohortFleet().length;
      scopeText = state.fleetCohort === 'ALL'
        ? `All KIM Fleet (${cohortUnits} Units)`
        : `${state.fleetCohort} (${cohortUnits} Units)`;
    }
    const yrText = state.year === 'ALL' ? 'All Years' : state.year;
    const slText = state.slab === 'ALL' ? '' : ` • ${state.slab}`;
    document.getElementById('activeFilterSummary').textContent = `${scopeText} • ${yrText}${slText}`;
    document.getElementById('recordCountBadge').textContent = `${fmtNumber(yw.length)} SMR Logs • ${fmtNumber(cc.length)} PO Lines`;

    const sideScope = document.getElementById('sidebarFleetScopeLabel');
    if (sideScope) sideScope.innerHTML = `<i class="fa-solid fa-location-dot"></i> ${escHtml(scopeText)}`;

    // Row 1 Top 4 KPI Cards
    document.getElementById('kpiCapValue').textContent = fmtCurrency(totalCapValue);
    document.getElementById('kpiCapValueSub').textContent = `₹${fmtIndianExact(totalCapValue)} • Parity Σ ${totalParity.toFixed(1)}`;

    document.getElementById('kpiCapConsumption').textContent = fmtCurrency(totalCapCons);
    document.getElementById('kpiCapConsSub').textContent = `${capSharePct.toFixed(1)}% of Total Spend (FMC)`;

    document.getElementById('kpiTotalConsumption').textContent = fmtCurrency(totalAllCons);
    document.getElementById('kpiNonCapSub').textContent =
      `Non-Cap: ${fmtCurrency(totalNonCapCons)} • GET: ${fmtCurrency(totalGetCons)}`;

    // Card 4: Net CAP Variance (replaced Cumulative Run Hours)
    const netVarEl = document.getElementById('kpiNetVariance');
    const netSubEl = document.getElementById('kpiNetVarianceSub');
    const netCircEl = document.getElementById('kpiNetVarianceCircle');
    const isSurplus = netVariance >= 0;
    if (netVarEl) {
      netVarEl.textContent = fmtCurrency(netVariance);
      netVarEl.style.color = isSurplus ? '#059669' : '#dc2626';
    }
    if (netSubEl) {
      netSubEl.textContent = `${utilizationPct.toFixed(1)}% FMC Utilization (${isSurplus ? 'Surplus' : 'Overrun'})`;
      netSubEl.className = `kpi-meta-pill ${isSurplus ? 'pill-green' : 'pill-coral'}`;
    }
    if (netCircEl) {
      netCircEl.className = `kpi-circle ${isSurplus ? 'circle-green' : 'circle-coral'}`;
    }

    const trackedVmi = cc.filter(r => r.vmi_status !== null && r.vmi_status !== undefined);
    const deficitLines = trackedVmi.filter(r => r.vmi_status < 0).length;
    const healthyLines = trackedVmi.length - deficitLines;

    // Fleet & VMI Tab KPI Strip
    document.getElementById('fleetKpiTotalPos').textContent = fmtNumber(cc.length);
    document.getElementById('fleetKpiDeficits').textContent = fmtNumber(deficitLines);
    document.getElementById('fleetKpiHealthy').textContent = fmtNumber(healthyLines);

    // Blue Banner
    document.getElementById('bannerCapVal').textContent = fmtCurrency(totalCapValue);
    document.getElementById('bannerCapDelta').textContent = `${fmtNumber(totalRunHrs)} Run Hrs • ${new Set(yw.map(r => r.mc)).size} Active Units`;
    document.getElementById('bannerCapCons').textContent = fmtCurrency(totalCapCons);
    document.getElementById('bannerConsDelta').textContent = `Total ${fmtCurrency(totalAllCons)} • FMC Gap ${fmtCurrency(netVariance)}`;

    renderBannerSparkBars(yw, cc);
    renderCapValueBreakdownDonut(yw, totalCapValue);
    renderCategoryDonut(totalCapCons, totalNonCapCons, totalGetCons, totalCapValue);
    renderReconciliationSpline(yw, cc);
    renderSlabCapComparison(yw, cc);
    renderUnitComparisonAndSlabTrends(yw, cc);
    renderSlabColumns(yw, cc);
    renderYearwiseTable(yw, cc);
    renderSlabHorizontalAndDonut(cc);
    renderSlabHmrTableAndUmc(yw, cc);
    renderSidebarAndDecompTrees(yw, cc);
    renderVmiExplorer(cc);
    renderSlab5FleetSection();
    runPredictionCalculator();
    if (window.KIM_TREND_PLANNER) {
      window.KIM_TREND_PLANNER.syncFromDashboard(state);
    }
    if (window.KIM_MATERIAL_LIFE) {
      window.KIM_MATERIAL_LIFE.syncFromDashboard(state);
    }
    if (window.KIM_FLEET_CONSUMPTION) {
      window.KIM_FLEET_CONSUMPTION.syncFromDashboard(state);
    }
    if (window.KIM_PART_LIFE) {
      window.KIM_PART_LIFE.syncFromDashboard(state);
    }
    if (window.KIM_ABP_FORECAST) {
      window.KIM_ABP_FORECAST.syncFromDashboard(state);
    }
    window.dispatchEvent(new CustomEvent('kim-dashboard-updated'));
  }

  // ==================== SHARED SLAB RECONCILIATION HELPER ====================
  // Uses exact contractual slab column from Yearwise cap value & Cap Consumption
  function computeSlabReconciliation(yw, cc) {
    const map = {};

    const ensure = (slabKey) => {
      if (!map[slabKey]) {
        map[slabKey] = {
          key: slabKey,
          intervals: new Set(),
          capValue: 0,
          capCons: 0,
          nonCap: 0,
          getSpend: 0,
          runHrs: 0,
          poCount: 0
        };
      }
      return map[slabKey];
    };

    yw.forEach(r => {
      if (!r.slab) return;
      const g = ensure(r.slab);
      if (r.hmr_interval && r.hmr_interval !== 'N/A') g.intervals.add(r.hmr_interval);
      g.capValue += (r.cap_value || 0);
      g.runHrs += (r.run_hrs || 0);
    });

    cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      const g = ensure(r.slab);
      if (r.hmr_interval && r.hmr_interval !== 'N/A') g.intervals.add(r.hmr_interval);
      if (r.category === 'Cap Consumption') g.capCons += (r.total_consumption || 0);
      else if (r.category === 'GET') g.getSpend += (r.total_consumption || 0);
      else g.nonCap += (r.total_consumption || 0);
      g.poCount += 1;
    });

    return Object.values(map)
      .sort((a, b) => slabSortKey(a.key) - slabSortKey(b.key))
      .map(g => {
        const ivArr = [...g.intervals];
        const hmrDisplay = ivArr.length === 1 ? ivArr[0] : (ivArr.length > 1 ? ivArr.join(' / ') : '—');
        const label = ivArr.length === 1 ? `${g.key} (${ivArr[0]})` : g.key;
        return {
          key: g.key,
          label,
          hmrDisplay,
          capValue: g.capValue,
          capCons: g.capCons,
          nonCap: g.nonCap,
          getSpend: g.getSpend,
          totalCons: g.capCons + g.nonCap + g.getSpend,
          variance: g.capValue - g.capCons,
          runHrs: g.runHrs,
          poCount: g.poCount
        };
      });
  }

  // ==================== VISUALIZATIONS ====================
  function renderBannerSparkBars(yw, cc) {
    const byYearVal = {};
    yw.forEach(r => { byYearVal[r.year] = (byYearVal[r.year] || 0) + (r.cap_value || 0); });
    const years = Object.keys(byYearVal).sort((a, b) => yearSortKey(a) - yearSortKey(b));
    const maxY = Math.max(...Object.values(byYearVal), 1);

    document.getElementById('sparkBarsCapValue').innerHTML = years.map(y => {
      const val = byYearVal[y] || 0;
      const h = Math.max(8, Math.round((val / maxY) * 60));
      return `<div class="spark-col" title="${y}: ${fmtCurrency(val)}">
        <div class="spark-bar" style="height:${h}px;"></div>
        <span class="spark-lbl">${y.replace('YEAR ', 'Y')}</span>
      </div>`;
    }).join('');

    const bySlabCons = {};
    cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      bySlabCons[r.slab] = (bySlabCons[r.slab] || 0) + (r.total_consumption || 0);
    });
    const slabs = Object.keys(bySlabCons).sort((a, b) => slabSortKey(a) - slabSortKey(b));
    const maxS = Math.max(...Object.values(bySlabCons), 1);

    document.getElementById('sparkBarsCapCons').innerHTML = slabs.map(s => {
      const val = bySlabCons[s] || 0;
      const h = Math.max(8, Math.round((val / maxS) * 60));
      return `<div class="spark-col" title="${s}: ${fmtCurrency(val)}">
        <div class="spark-bar" style="height:${h}px;"></div>
        <span class="spark-lbl">${s.replace('SLAB ', 'S')}</span>
      </div>`;
    }).join('');
  }

  // CAP Value Breakdown Donut Chart (Below CAP Value Card)
  function renderCapValueBreakdownDonut(yw, totalCapValue) {
    const ctx = document.getElementById('chartCapValueDonut');
    if (!ctx) return;
    if (charts.capValueDonut) charts.capValueDonut.destroy();

    const centerEl = document.getElementById('capValueDonutCenter');
    const subEl = document.getElementById('capValueDonutSub');
    const legEl = document.getElementById('capValueLegendBox');
    if (centerEl) centerEl.textContent = fmtCurrency(totalCapValue);

    const palette = ['#10b981', '#1d6ff2', '#f59e0b', '#8b5cf6', '#06b6d4', '#ef5350', '#ec4899', '#64748b'];
    const useSlab = state.capValBreakMode === 'slab' || state.mc !== 'ALL';
    const isByMc = !useSlab && state.equipment !== 'ALL';

    if (subEl) {
      subEl.textContent = useSlab
        ? 'Allocated CAP Fund by Contractual HMR Slab'
        : (isByMc ? `Allocated CAP Fund by ${state.equipment} Unit (M/C)` : 'Allocated CAP Fund by Equipment Fleet');
    }

    const bucketMap = {};
    yw.forEach(r => {
      const val = Number(r.cap_value) || 0;
      if (val <= 0) return;
      const key = useSlab
        ? (r.slab || 'SLAB 1')
        : (isByMc ? (r.mc || 'Unknown') : (r.equipment || 'OTHER'));
      bucketMap[key] = (bucketMap[key] || 0) + val;
    });

    let entries = Object.entries(bucketMap).map(([label, value]) => ({ label, value }));
    if (useSlab) {
      entries.sort((a, b) => slabSortKey(a.label) - slabSortKey(b.label));
    } else {
      entries.sort((a, b) => b.value - a.value);
    }

    // Keep legend ultra-clean: show top 5 + group remainder into "Other" if > 6 items
    let displayEntries = entries;
    if (entries.length > 6) {
      const top5 = entries.slice(0, 5);
      const restVal = entries.slice(5).reduce((s, e) => s + e.value, 0);
      displayEntries = [...top5, { label: `Others (${entries.length - 5})`, value: restVal, isOther: true }];
    }

    const total = totalCapValue > 0 ? totalCapValue : displayEntries.reduce((s, e) => s + e.value, 0);

    charts.capValueDonut = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: displayEntries.map(e => e.label),
        datasets: [{
          data: displayEntries.map(e => e.value),
          backgroundColor: displayEntries.map((_, i) => palette[i % palette.length]),
          borderWidth: 4,
          borderColor: surfaceColor(),
          hoverOffset: 5,
          cutout: '73%'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, els) => {
          if (!els || !els.length) return;
          const picked = displayEntries[els[0].index];
          if (!picked || picked.isOther) return;
          if (!useSlab && !isByMc) {
            window.__selectEquipmentType(picked.label);
          } else if (isByMc && FLEET_MAP[picked.label]) {
            window.__focusFleetUnit(picked.label);
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => {
                const pct = total > 0 ? ((item.raw / total) * 100).toFixed(1) : '0.0';
                return `${item.label}: ${fmtCurrency(item.raw)} (${pct}%) • ₹${fmtIndianExact(item.raw)}`;
              }
            }
          }
        }
      }
    });

    if (legEl) {
      if (!displayEntries.length) {
        legEl.innerHTML = `<div class="legend-row"><span class="legend-left" style="color:var(--text-muted);">No CAP Value in current filter</span><span class="legend-val">₹0</span></div>`;
      } else {
        legEl.innerHTML = displayEntries.map((e, i) => {
          const pct = total > 0 ? ((e.value / total) * 100).toFixed(1) : '0.0';
          const col = palette[i % palette.length];
          return `
            <div class="legend-row">
              <span class="legend-left"><span class="legend-dot" style="background:${col};"></span> ${escHtml(e.label)}</span>
              <span class="legend-val">${fmtCurrency(e.value)} (${pct}%)</span>
            </div>
          `;
        }).join('');
      }
    }
  }

  // 3-Category Spend Donut Chart
  function renderCategoryDonut(capCons, nonCapCons, getCons, capValue) {
    const ctx = document.getElementById('chartCategoryDonut');
    if (!ctx) return;
    if (charts.categoryDonut) charts.categoryDonut.destroy();

    const total = capCons + nonCapCons + getCons;
    const capPct = total > 0 ? ((capCons / total) * 100).toFixed(1) : '0.0';
    const nonCapPct = total > 0 ? ((nonCapCons / total) * 100).toFixed(1) : '0.0';
    const getPct = total > 0 ? ((getCons / total) * 100).toFixed(1) : '0.0';

    document.getElementById('donutCenterTotal').textContent = fmtCurrency(total);

    charts.categoryDonut = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: ['Cap Consumption (FMC)', 'NON-Cap Consumption', 'GET Spend'],
        datasets: [{
          data: [capCons, nonCapCons, getCons],
          backgroundColor: ['#1d6ff2', '#ef5350', '#f59e0b'],
          borderWidth: 4,
          borderColor: surfaceColor(),
          hoverOffset: 5,
          cutout: '73%'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (item) => `${item.label}: ${fmtCurrency(item.raw)} (₹${fmtIndianExact(item.raw)})`
            }
          }
        }
      }
    });

    document.getElementById('categoryLegendBox').innerHTML = `
      <div class="legend-row">
        <span class="legend-left"><span class="legend-dot" style="background:#1d6ff2;"></span> Cap Consumption (FMC)</span>
        <span class="legend-val">${fmtCurrency(capCons)} (${capPct}%)</span>
      </div>
      <div class="legend-row">
        <span class="legend-left"><span class="legend-dot" style="background:#ef5350;"></span> Non-Cap (NON-FMC)</span>
        <span class="legend-val">${fmtCurrency(nonCapCons)} (${nonCapPct}%)</span>
      </div>
      <div class="legend-row">
        <span class="legend-left"><span class="legend-dot" style="background:#f59e0b;"></span> GET (Ground Engaging)</span>
        <span class="legend-val">${fmtCurrency(getCons)} (${getPct}%)</span>
      </div>
      <div class="legend-row">
        <span class="legend-left"><span class="legend-dot" style="background:#10b981;"></span> Allocated CAP Fund</span>
        <span class="legend-val">${fmtCurrency(capValue)}</span>
      </div>
    `;
  }

  // Smooth Reconciliation Spline Chart
  function renderReconciliationSpline(yw, cc) {
    const ctx = document.getElementById('chartReconciliationSpline');
    if (!ctx) return;
    if (charts.spline) charts.spline.destroy();

    let labels = [];
    let seriesCapVal = [];
    let seriesCapCons = [];
    let seriesNonCap = [];
    let seriesGet = [];

    if (state.trendMode === 'slab') {
      const rows = computeSlabReconciliation(yw, cc);
      labels = rows.map(r => r.key);
      seriesCapVal = rows.map(r => r.capValue);
      seriesCapCons = rows.map(r => r.capCons);
      seriesNonCap = rows.map(r => r.nonCap);
      seriesGet = rows.map(r => r.getSpend);
    } else {
      const allYears = [...new Set([
        ...yw.map(r => r.year).filter(Boolean),
        ...cc.map(r => r.year).filter(Boolean)
      ])].sort((a, b) => yearSortKey(a) - yearSortKey(b));
      labels = allYears;
      let cumVal = 0, cumCap = 0, cumNon = 0, cumGet = 0;
      allYears.forEach(y => {
        const v = yw.filter(r => r.year === y).reduce((s, r) => s + r.cap_value, 0);
        const c = cc.filter(r => r.year === y && r.category === 'Cap Consumption').reduce((s, r) => s + r.total_consumption, 0);
        const n = cc.filter(r => r.year === y && r.category === 'NON-Cap Consumption').reduce((s, r) => s + r.total_consumption, 0);
        const g = cc.filter(r => r.year === y && r.category === 'GET').reduce((s, r) => s + r.total_consumption, 0);
        if (state.trendMode === 'cumulative') {
          cumVal += v; cumCap += c; cumNon += n; cumGet += g;
          seriesCapVal.push(cumVal);
          seriesCapCons.push(cumCap);
          seriesNonCap.push(cumNon);
          seriesGet.push(cumGet);
        } else {
          seriesCapVal.push(v);
          seriesCapCons.push(c);
          seriesNonCap.push(n);
          seriesGet.push(g);
        }
      });
    }

    const datasets = [
      {
        label: 'CAP Value (Fund)',
        data: seriesCapVal,
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.08)',
        tension: 0.35,
        borderWidth: 2.5,
        pointRadius: 3.5,
        pointHoverRadius: 5,
        pointBackgroundColor: surfaceColor(),
        pointBorderColor: '#10b981',
        pointBorderWidth: 2
      },
      {
        label: 'CAP Consumption (FMC)',
        data: seriesCapCons,
        borderColor: '#ef5350',
        backgroundColor: 'rgba(239, 83, 80, 0.08)',
        tension: 0.35,
        borderWidth: 2.5,
        pointRadius: 3.5,
        pointHoverRadius: 5,
        pointBackgroundColor: surfaceColor(),
        pointBorderColor: '#ef5350',
        pointBorderWidth: 2
      },
      {
        label: 'Non-Cap Spend',
        data: seriesNonCap,
        borderColor: '#1d6ff2',
        borderDash: [4, 4],
        tension: 0.35,
        borderWidth: 1.8,
        pointRadius: 2.5
      }
    ];

    if (seriesGet.some(v => v > 0)) {
      datasets.push({
        label: 'GET Spend',
        data: seriesGet,
        borderColor: '#f59e0b',
        borderDash: [3, 3],
        tension: 0.35,
        borderWidth: 1.8,
        pointRadius: 2.5
      });
    }

    charts.spline = new Chart(ctx, {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`
            }
          }
        },
        scales: {
          y: {
            border: { display: false },
            ticks: { callback: (v) => fmtCurrency(v), font: { size: 11 } },
            grid: { color: gridColor() }
          },
          x: {
            border: { display: false },
            ticks: { font: { size: 11 } },
            grid: { display: false }
          }
        }
      }
    });
  }

  // Overview Bar Graph Comparison: Slab-wise CAP Value vs. CAP Consumption & Trend
  function renderSlabCapComparison(yw, cc) {
    const ctx = document.getElementById('chartSlabCapComparison');
    if (!ctx) return;
    if (charts.slabCapComp) charts.slabCapComp.destroy();

    const rows = computeSlabReconciliation(yw, cc);
    const labels = rows.map(r => r.label);
    const capVals = rows.map(r => r.capValue);
    const capCons = rows.map(r => r.capCons);
    const variances = rows.map(r => r.variance);

    const subEl = document.getElementById('slabCompSubtitle');
    if (subEl && rows.length) {
      subEl.textContent = `Contractual SMR Slab CAP Value (Allocated Fund) vs. Actual FMC CAP Consumption (${rows[0].key} – ${rows[rows.length - 1].key})`;
    }

    const worst = [...rows].sort((a, b) => a.variance - b.variance)[0];
    const badgeEl = document.getElementById('slabCompHighlight');
    if (badgeEl && worst) {
      badgeEl.textContent = worst.variance < 0
        ? `Peak Overrun: ${worst.key} (${fmtCurrency(worst.variance)})`
        : `Highest Surplus: ${worst.key} (${fmtCurrency(worst.variance)})`;
      badgeEl.className = `badge ${worst.variance < 0 ? 'badge-red' : 'badge-green'}`;
    }

    let datasets = [];
    if (state.slabCompMode === 'variance') {
      datasets = [
        {
          type: 'bar',
          label: 'Net CAP Balance (CAP Fund − FMC Spend)',
          data: variances,
          backgroundColor: variances.map(v => v >= 0 ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 83, 80, 0.85)'),
          borderColor: variances.map(v => v >= 0 ? '#10b981' : '#ef5350'),
          borderWidth: 1,
          borderRadius: 6,
          barPercentage: 0.55
        },
        {
          type: 'line',
          label: 'Variance Trend',
          data: variances,
          borderColor: '#0d238a',
          backgroundColor: 'transparent',
          tension: 0.35,
          borderWidth: 2.2,
          pointRadius: 4,
          pointBackgroundColor: surfaceColor(),
          pointBorderColor: '#0d238a',
          pointBorderWidth: 2
        }
      ];
    } else {
      datasets = [
        {
          type: 'bar',
          label: 'CAP Value (Allocated Fund)',
          data: capVals,
          backgroundColor: '#10b981',
          borderRadius: 6,
          barPercentage: 0.72,
          categoryPercentage: 0.68,
          order: 2
        },
        {
          type: 'bar',
          label: 'CAP Consumption (FMC)',
          data: capCons,
          backgroundColor: '#1d6ff2',
          borderRadius: 6,
          barPercentage: 0.72,
          categoryPercentage: 0.68,
          order: 2
        }
      ];

      if (state.slabCompMode === 'combo') {
        datasets.push(
          {
            type: 'line',
            label: 'CAP Value Trend',
            data: capVals,
            borderColor: '#059669',
            borderDash: [5, 4],
            tension: 0.36,
            borderWidth: 2.2,
            pointRadius: 3.5,
            pointBackgroundColor: surfaceColor(),
            pointBorderColor: '#059669',
            pointBorderWidth: 2,
            order: 1
          },
          {
            type: 'line',
            label: 'FMC Spend Trend',
            data: capCons,
            borderColor: '#ef5350',
            tension: 0.36,
            borderWidth: 2.6,
            pointRadius: 4,
            pointBackgroundColor: surfaceColor(),
            pointBorderColor: '#ef5350',
            pointBorderWidth: 2,
            order: 1
          }
        );
      }
    }

    charts.slabCapComp = new Chart(ctx, {
      type: 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onClick: (_, els) => {
          if (els && els.length > 0) {
            state.selectedSlabForUmc = rows[els[0].index].key;
            const d = getFilteredData();
            renderSlabHmrTableAndUmc(d.yw, d.cc);
          }
        },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: { usePointStyle: true, boxWidth: 8, font: { size: 11.5 } }
          },
          tooltip: {
            callbacks: {
              label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`
            }
          }
        },
        scales: {
          x: {
            border: { display: false },
            grid: { display: false },
            ticks: { font: { size: 10.5, weight: '600' } }
          },
          y: {
            border: { display: false },
            grid: { color: gridColor() },
            ticks: { callback: (v) => fmtCurrency(v), font: { size: 11 } }
          }
        }
      }
    });
  }

  // ==================== ROW 4: M/C SERIAL NUMBER COMPARISON & SLAB TRENDS ====================
  function renderUnitComparisonAndSlabTrends(yw, cc) {
    const ctxBar = document.getElementById('chartUnitComparison');
    const ctxTrend = document.getElementById('chartUnitSlabTrends');
    const thead = document.getElementById('theadUnitCompareMatrix');
    const tbody = document.getElementById('tbodyUnitCompareMatrix');
    const tfoot = document.getElementById('tfootUnitCompareMatrix');
    if (!ctxBar || !ctxTrend || !thead || !tbody || !tfoot) return;

    if (charts.unitComp) charts.unitComp.destroy();
    if (charts.unitSlabTrends) charts.unitSlabTrends.destroy();

    const fleet = DATA.fleetMeta || [];
    const activeUnits = fleet.filter(m => {
      if (state.equipment !== 'ALL' && m.equipment !== state.equipment) return false;
      if (state.model !== 'ALL' && m.model !== state.model) return false;
      if (state.mc !== 'ALL' && m.mc !== state.mc) return false;
      return true;
    });

    const isAllFleetMode = state.equipment === 'ALL' && state.model === 'ALL' && state.mc === 'ALL';

    // Collect all active slabs across filtered data
    const slabIntervalMap = new Map();
    const recordSlab = (r) => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!slabIntervalMap.has(r.slab)) slabIntervalMap.set(r.slab, new Set());
      if (r.hmr_interval && r.hmr_interval !== 'N/A') slabIntervalMap.get(r.slab).add(r.hmr_interval);
    };
    yw.forEach(recordSlab);
    cc.forEach(recordSlab);
    const slabs = [...slabIntervalMap.keys()].sort((a, b) => slabSortKey(a) - slabSortKey(b));
    const slabLabels = slabs.map(s => {
      const ivs = [...(slabIntervalMap.get(s) || [])];
      return ivs.length === 1 ? `${s} (${ivs[0]})` : s;
    });

    // Aggregate per M/C Serial Number (and per slab within each M/C)
    const unitStats = activeUnits.map(m => {
      const uYw = yw.filter(r => r.mc === m.mc);
      const uCc = cc.filter(r => r.mc === m.mc);
      const capValue = uYw.reduce((s, r) => s + (r.cap_value || 0), 0);
      const runHrs = uYw.reduce((s, r) => s + (r.run_hrs || 0), 0);
      const maxSmr = uYw.reduce((mx, r) => Math.max(mx, r.end_smr || 0), 0);
      const fmc = uCc.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + (r.total_consumption || 0), 0);
      const nonCap = uCc.filter(r => r.category === 'NON-Cap Consumption').reduce((s, r) => s + (r.total_consumption || 0), 0);
      const getSpend = uCc.filter(r => r.category === 'GET').reduce((s, r) => s + (r.total_consumption || 0), 0);
      const totalSpend = fmc + nonCap + getSpend;
      const variance = capValue - fmc;
      const utilPct = capValue > 0 ? (fmc / capValue) * 100 : 0;

      const bySlab = {};
      slabs.forEach(s => { bySlab[s] = { capValue: 0, fmc: 0, nonCap: 0, getSpend: 0, totalSpend: 0, variance: 0 }; });
      uYw.forEach(r => {
        if (r.slab && bySlab[r.slab]) bySlab[r.slab].capValue += (r.cap_value || 0);
      });
      uCc.forEach(r => {
        if (!r.slab || !bySlab[r.slab]) return;
        const val = r.total_consumption || 0;
        if (r.category === 'Cap Consumption') bySlab[r.slab].fmc += val;
        else if (r.category === 'GET') bySlab[r.slab].getSpend += val;
        else bySlab[r.slab].nonCap += val;
        bySlab[r.slab].totalSpend += val;
      });
      let peakSlab = '—', peakVal = -1;
      slabs.forEach(s => {
        bySlab[s].variance = bySlab[s].capValue - bySlab[s].fmc;
        if (bySlab[s].fmc > peakVal && bySlab[s].fmc > 0) {
          peakVal = bySlab[s].fmc;
          peakSlab = s;
        }
      });

      return {
        mc: m.mc,
        custNo: m.cust_no || '—',
        equipment: m.equipment,
        model: m.model,
        slabStep: m.slab_step,
        label: `${m.mc} (${m.cust_no})`,
        capValue, runHrs, maxSmr, fmc, nonCap, getSpend, totalSpend, variance, utilPct,
        peakSlab, bySlab
      };
    });

    // Update dynamic headings for current scope
    const eyebrowEl = document.getElementById('unitCompareEyebrow');
    const barTitleEl = document.getElementById('unitCompareBarTitle');
    const barSubEl = document.getElementById('unitCompareBarSub');
    const trendTitleEl = document.getElementById('unitSlabTrendTitle');
    const trendSubEl = document.getElementById('unitSlabTrendSub');
    const matTitleEl = document.getElementById('unitMatrixTitle');
    const matSubEl = document.getElementById('unitMatrixSub');

    if (isAllFleetMode) {
      if (eyebrowEl) eyebrowEl.textContent = 'Equipment Fleet Comparison & Slab Trends (Click any Equipment Pill above for M/C Serial Number Comparison)';
      if (barTitleEl) barTitleEl.textContent = 'Equipment-wise CAP Value vs. Consumption Comparison';
      if (barSubEl) barSubEl.textContent = 'Click any equipment bar to drill into its individual M/C serial numbers';
      if (trendTitleEl) trendTitleEl.textContent = 'Slab-wise Trends Across Equipment Types';
      if (trendSubEl) trendSubEl.textContent = 'Compare slab progression across Dumpers, Dozers, Loaders, Grader & Sprinklers';
      if (matTitleEl) matTitleEl.textContent = 'All 13 Fleet Units — Serial Number & Slab Consumption Matrix';
      if (matSubEl) matSubEl.textContent = 'Click any M/C serial number row to isolate that machine across the dashboard';
    } else if (state.mc === 'ALL') {
      const eqName = state.equipment !== 'ALL' ? state.equipment : state.model;
      const uCnt = unitStats.length;
      if (eyebrowEl) eyebrowEl.textContent = `${eqName} — M/C Serial Number Comparison & Slab Trends (${uCnt} ${uCnt === 1 ? 'Unit' : 'Units'})`;
      if (barTitleEl) barTitleEl.textContent = `${eqName} — M/C Serial Number Comparison`;
      if (barSubEl) barSubEl.textContent = `Side-by-side comparison across ${unitStats.map(u => u.mc).join(', ')} (click any bar to drill into that unit)`;
      if (trendTitleEl) trendTitleEl.textContent = `${eqName} — Slab-wise Trends by M/C Serial Number`;
      if (trendSubEl) trendSubEl.textContent = `Compare slab-to-slab progression between ${unitStats.map(u => u.mc).join(', ')}`;
      if (matTitleEl) matTitleEl.textContent = `${eqName} — M/C Serial Number & Slab Breakdown Matrix`;
      if (matSubEl) matSubEl.textContent = `Click any serial number row to isolate that unit • Switch between Summary, Slab FMC & Slab CAP Fund`;
    } else {
      const u = unitStats[0];
      if (eyebrowEl) eyebrowEl.textContent = `Selected Unit Breakdown — ${u ? `${u.equipment} ${u.mc} (${u.custNo})` : state.mc}`;
      if (barTitleEl) barTitleEl.textContent = `Unit ${state.mc} — CAP Value vs. Spend Breakdown`;
      if (barSubEl) barSubEl.innerHTML = `Isolated view for ${escHtml(state.mc)} • <a href="#" onclick="event.preventDefault(); window.__selectEquipmentType('${u ? u.equipment : 'ALL'}');" style="color:var(--brand-blue); font-weight:700;">Compare all ${u ? escHtml(u.equipment) : ''} serial numbers →</a>`;
      if (trendTitleEl) trendTitleEl.textContent = `Unit ${state.mc} — Slab-wise Progression Trend`;
      if (trendSubEl) trendSubEl.textContent = `Contractual ${u ? fmtNumber(u.slabStep) : ''} HMR slab curve for ${state.mc}`;
      if (matTitleEl) matTitleEl.textContent = `Unit ${state.mc} — Summary & Slab-by-Slab Matrix`;
      if (matSubEl) matSubEl.textContent = `Switch to All ${u ? u.equipment : 'Fleet'} to compare multiple M/C serial numbers side by side`;
    }

    // Build entities for the two charts:
    // - In All Fleet mode: aggregate by Equipment Type (6 crisp series) for clean readability
    // - When an Equipment Type (or specific M/C) is selected: plot each M/C Serial Number!
    let chartEntities = [];
    if (isAllFleetMode) {
      const eqMap = new Map();
      unitStats.forEach(u => {
        if (!eqMap.has(u.equipment)) {
          const initSlab = {};
          slabs.forEach(s => { initSlab[s] = { capValue: 0, fmc: 0, nonCap: 0, getSpend: 0, totalSpend: 0, variance: 0 }; });
          eqMap.set(u.equipment, {
            id: u.equipment,
            isEquip: true,
            label: u.equipment.replace('WATER SPRINKLER', 'SPRINKLER'),
            capValue: 0, fmc: 0, nonCap: 0, getSpend: 0, totalSpend: 0, variance: 0, runHrs: 0, utilPct: 0,
            bySlab: initSlab
          });
        }
        const g = eqMap.get(u.equipment);
        g.capValue += u.capValue;
        g.fmc += u.fmc;
        g.nonCap += u.nonCap;
        g.getSpend += u.getSpend;
        g.totalSpend += u.totalSpend;
        g.runHrs += u.runHrs;
        slabs.forEach(s => {
          g.bySlab[s].capValue += u.bySlab[s].capValue;
          g.bySlab[s].fmc += u.bySlab[s].fmc;
          g.bySlab[s].nonCap += u.bySlab[s].nonCap;
          g.bySlab[s].getSpend += u.bySlab[s].getSpend;
          g.bySlab[s].totalSpend += u.bySlab[s].totalSpend;
          g.bySlab[s].variance = g.bySlab[s].capValue - g.bySlab[s].fmc;
        });
      });
      chartEntities = [...eqMap.values()].map(g => {
        g.variance = g.capValue - g.fmc;
        g.utilPct = g.capValue > 0 ? (g.fmc / g.capValue) * 100 : 0;
        return g;
      });
    } else {
      chartEntities = unitStats.map(u => ({ ...u, id: u.mc, isEquip: false }));
    }

    // 1. LEFT CHART: Unit / Equipment Bar Comparison
    const barLabels = chartEntities.map(e => e.label);
    let barDatasets = [];
    let barScales = {
      x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 11, weight: '600' } } },
      y: { border: { display: false }, grid: { color: gridColor() }, ticks: { callback: (v) => fmtCurrency(v), font: { size: 11 } } }
    };

    if (state.unitCompMetric === 'variance') {
      barDatasets = [{
        type: 'bar',
        label: 'Net CAP Balance (Fund − FMC)',
        data: chartEntities.map(e => e.variance),
        backgroundColor: chartEntities.map(e => e.variance >= 0 ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 83, 80, 0.85)'),
        borderColor: chartEntities.map(e => e.variance >= 0 ? '#10b981' : '#ef5350'),
        borderWidth: 1,
        borderRadius: 6,
        barPercentage: 0.55
      }];
    } else if (state.unitCompMetric === 'run_hrs') {
      barDatasets = [
        {
          type: 'bar',
          label: 'Total Run Hours',
          data: chartEntities.map(e => e.runHrs),
          backgroundColor: '#1d6ff2',
          borderRadius: 6,
          barPercentage: 0.55,
          yAxisID: 'y'
        },
        {
          type: 'line',
          label: 'FMC Utilization (%)',
          data: chartEntities.map(e => Number(e.utilPct.toFixed(1))),
          borderColor: '#f59e0b',
          backgroundColor: surfaceColor(),
          borderWidth: 2.5,
          pointRadius: 4,
          tension: 0.3,
          yAxisID: 'y1'
        }
      ];
      barScales = {
        x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 11, weight: '600' } } },
        y: { position: 'left', border: { display: false }, grid: { color: gridColor() }, ticks: { callback: (v) => fmtNumber(v) + 'h', font: { size: 10.5 } } },
        y1: { position: 'right', border: { display: false }, grid: { display: false }, ticks: { callback: (v) => v + '%', font: { size: 10.5 } } }
      };
    } else {
      barDatasets = [
        { label: 'CAP Value (Fund)', data: chartEntities.map(e => e.capValue), backgroundColor: '#10b981', borderRadius: 6, barPercentage: 0.72 },
        { label: 'FMC Cap Spend', data: chartEntities.map(e => e.fmc), backgroundColor: '#1d6ff2', borderRadius: 6, barPercentage: 0.72 }
      ];
      if (chartEntities.some(e => e.nonCap > 0)) {
        barDatasets.push({ label: 'Non-Cap Spend', data: chartEntities.map(e => e.nonCap), backgroundColor: '#ef5350', borderRadius: 6, barPercentage: 0.72 });
      }
      if (chartEntities.some(e => e.getSpend > 0)) {
        barDatasets.push({ label: 'GET Spend', data: chartEntities.map(e => e.getSpend), backgroundColor: '#f59e0b', borderRadius: 6, barPercentage: 0.72 });
      }
    }

    charts.unitComp = new Chart(ctxBar, {
      type: 'bar',
      data: { labels: barLabels, datasets: barDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        onClick: (_, els) => {
          if (els && els.length > 0) {
            const target = chartEntities[els[0].index];
            if (target.isEquip) window.__selectEquipmentType(target.id);
            else window.__focusFleetUnit(target.id);
          }
        },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => {
                if (state.unitCompMetric === 'run_hrs') {
                  return c.dataset.yAxisID === 'y1'
                    ? `${c.dataset.label}: ${c.raw}%`
                    : `${c.dataset.label}: ${fmtNumber(c.raw)} Hrs`;
                }
                return `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`;
              }
            }
          }
        },
        scales: barScales
      }
    });

    // 2. RIGHT CHART: Multi-Unit Slab-wise Trend Lines
    const palette = ['#1d6ff2', '#10b981', '#ef5350', '#f59e0b', '#8b5cf6', '#06b6d4', '#ec4899'];
    const trendField = state.unitSlabTrendMetric === 'cap_value'
      ? 'capValue'
      : state.unitSlabTrendMetric === 'variance'
        ? 'variance'
        : state.unitSlabTrendMetric === 'total_spend'
          ? 'totalSpend'
          : 'fmc';

    const trendDatasets = chartEntities.map((e, idx) => {
      const col = palette[idx % palette.length];
      return {
        label: e.label,
        data: slabs.map(s => e.bySlab[s] ? e.bySlab[s][trendField] : 0),
        borderColor: col,
        backgroundColor: col + '18',
        tension: 0.34,
        borderWidth: 2.5,
        pointRadius: 3.5,
        pointHoverRadius: 5.5,
        pointBackgroundColor: surfaceColor(),
        pointBorderColor: col,
        pointBorderWidth: 2
      };
    });

    charts.unitSlabTrends = new Chart(ctxTrend, {
      type: 'line',
      data: { labels: slabLabels, datasets: trendDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`
            }
          }
        },
        scales: {
          x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 10.5, weight: '600' } } },
          y: { border: { display: false }, grid: { color: gridColor() }, ticks: { callback: (v) => fmtCurrency(v), font: { size: 11 } } }
        }
      }
    });

    // 3. BOTTOM MATRIX: Unit Summary OR Slab-by-Slab FMC / CAP Fund Pivot
    if (state.unitMatrixMode === 'summary') {
      thead.innerHTML = `
        <tr>
          <th>M/C Sl. No.</th>
          <th>Model</th>
          <th class="num">Peak SMR</th>
          <th class="num">Run Hrs</th>
          <th class="num">CAP Value</th>
          <th class="num">FMC Spend</th>
          <th class="num">Non-Cap</th>
          <th class="num">GET</th>
          <th class="num">Net Balance</th>
          <th class="num">Util. %</th>
          <th>Peak Slab</th>
        </tr>
      `;
      let tHrs = 0, tCap = 0, tFmc = 0, tNon = 0, tGet = 0;
      tbody.innerHTML = unitStats.map(u => {
        tHrs += u.runHrs; tCap += u.capValue; tFmc += u.fmc; tNon += u.nonCap; tGet += u.getSpend;
        const balCls = u.variance >= 0 ? 'badge-green' : 'badge-red';
        const utilCls = u.utilPct <= 100 ? 'badge-green' : 'badge-red';
        return `
          <tr class="clickable" onclick="window.__focusFleetUnit('${u.mc}')">
            <td><strong>${escHtml(u.mc)}</strong><div style="font-size:10.5px; color:var(--text-muted);">${escHtml(u.custNo)}</div></td>
            <td style="font-size:11.5px; color:var(--text-secondary);">${escHtml(u.model)}</td>
            <td class="num">${fmtNumber(u.maxSmr)}</td>
            <td class="num">${fmtNumber(u.runHrs)}</td>
            <td class="num" title="₹${fmtIndianExact(u.capValue)}">${fmtCurrency(u.capValue)}</td>
            <td class="num" title="₹${fmtIndianExact(u.fmc)}"><strong>${fmtCurrency(u.fmc)}</strong></td>
            <td class="num" title="₹${fmtIndianExact(u.nonCap)}">${fmtCurrency(u.nonCap)}</td>
            <td class="num" title="₹${fmtIndianExact(u.getSpend)}">${fmtCurrency(u.getSpend)}</td>
            <td class="num" title="₹${fmtIndianExact(u.variance)}"><span class="badge ${balCls}">${fmtCurrency(u.variance)}</span></td>
            <td class="num"><span class="badge ${utilCls}">${u.utilPct.toFixed(1)}%</span></td>
            <td><span class="badge badge-blue">${escHtml(u.peakSlab)}</span></td>
          </tr>
        `;
      }).join('');

      const tVar = tCap - tFmc;
      const tUtil = tCap > 0 ? (tFmc / tCap) * 100 : 0;
      tfoot.innerHTML = `
        <tr>
          <td>Total (${unitStats.length})</td>
          <td>—</td>
          <td class="num">—</td>
          <td class="num">${fmtNumber(tHrs)}</td>
          <td class="num" title="₹${fmtIndianExact(tCap)}">${fmtCurrency(tCap)}</td>
          <td class="num" title="₹${fmtIndianExact(tFmc)}">${fmtCurrency(tFmc)}</td>
          <td class="num" title="₹${fmtIndianExact(tNon)}">${fmtCurrency(tNon)}</td>
          <td class="num" title="₹${fmtIndianExact(tGet)}">${fmtCurrency(tGet)}</td>
          <td class="num" title="₹${fmtIndianExact(tVar)}"><span class="badge ${tVar >= 0 ? 'badge-green' : 'badge-red'}">${fmtCurrency(tVar)}</span></td>
          <td class="num">${tUtil.toFixed(1)}%</td>
          <td>—</td>
        </tr>
      `;
    } else {
      const field = state.unitMatrixMode === 'slab_cap' ? 'capValue' : 'fmc';
      const totalColLabel = state.unitMatrixMode === 'slab_cap' ? 'Total CAP Fund' : 'Total FMC Spend';
      thead.innerHTML = `
        <tr>
          <th>M/C Sl. No.</th>
          <th>Machine No.</th>
          ${slabs.map(s => `<th class="num">${escHtml(s)}</th>`).join('')}
          <th class="num">${totalColLabel}</th>
        </tr>
      `;
      const slabColTotals = {};
      slabs.forEach(s => { slabColTotals[s] = 0; });
      let grandTot = 0;

      tbody.innerHTML = unitStats.map(u => {
        const rowVals = slabs.map(s => u.bySlab[s] ? u.bySlab[s][field] : 0);
        const maxRowVal = Math.max(...rowVals, 0);
        const rowSum = rowVals.reduce((a, b) => a + b, 0);
        grandTot += rowSum;
        const cells = slabs.map((s, i) => {
          const v = rowVals[i];
          slabColTotals[s] += v;
          const isPeak = v > 0 && v === maxRowVal;
          return `<td class="num" style="${isPeak ? 'font-weight:700; color:var(--brand-blue);' : (v === 0 ? 'color:var(--text-muted);' : '')}">${v > 0 ? fmtCurrency(v) : '—'}</td>`;
        }).join('');
        return `
          <tr class="clickable" onclick="window.__focusFleetUnit('${u.mc}')">
            <td><strong>${escHtml(u.mc)}</strong></td>
            <td style="color:var(--text-secondary);">${escHtml(u.custNo)}</td>
            ${cells}
            <td class="num"><strong>${fmtCurrency(rowSum)}</strong></td>
          </tr>
        `;
      }).join('');

      tfoot.innerHTML = `
        <tr>
          <td>Total</td>
          <td>${unitStats.length} Unit(s)</td>
          ${slabs.map(s => `<td class="num">${fmtCurrency(slabColTotals[s])}</td>`).join('')}
          <td class="num"><strong>${fmtCurrency(grandTot)}</strong></td>
        </tr>
      `;
    }
  }

  // Slab Column Chart (View 2: vs CAP Value, Grouped, Stacked — with GET!)
  function renderSlabColumns(yw, cc) {
    const ctx = document.getElementById('chartSlabColumns');
    if (!ctx) return;
    if (charts.slabCols) charts.slabCols.destroy();

    const rows = computeSlabReconciliation(yw, cc);
    const slabs = rows.map(r => r.key);
    const isStacked = state.slabChartType === 'stacked';
    const isVsCap = state.slabChartType === 'vs_cap';
    const hasGet = rows.some(r => r.getSpend > 0);

    const datasets = isVsCap
      ? [
          {
            label: 'CAP Value (Fund)',
            data: rows.map(r => r.capValue),
            backgroundColor: '#10b981',
            borderRadius: 6,
            barPercentage: 0.68
          },
          {
            label: 'CAP Consumption (FMC)',
            data: rows.map(r => r.capCons),
            backgroundColor: '#1d6ff2',
            borderRadius: 6,
            barPercentage: 0.68
          }
        ]
      : [
          {
            label: 'Cap Consumption (FMC)',
            data: rows.map(r => r.capCons),
            backgroundColor: '#1d6ff2',
            borderRadius: 5,
            barPercentage: 0.66
          },
          {
            label: 'Non-Cap Spend',
            data: rows.map(r => r.nonCap),
            backgroundColor: '#ef5350',
            borderRadius: 5,
            barPercentage: 0.66
          },
          ...(hasGet ? [{
            label: 'GET Spend',
            data: rows.map(r => r.getSpend),
            backgroundColor: '#f59e0b',
            borderRadius: 5,
            barPercentage: 0.66
          }] : [])
        ];

    charts.slabCols = new Chart(ctx, {
      type: 'bar',
      data: { labels: slabs, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, els) => {
          if (els && els.length > 0) {
            window.__selectSlabForUmc(slabs[els[0].index]);
          }
        },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`
            }
          }
        },
        scales: {
          x: { stacked: isStacked, border: { display: false }, grid: { display: false } },
          y: {
            stacked: isStacked,
            border: { display: false },
            ticks: { callback: (v) => fmtCurrency(v), font: { size: 11 } },
            grid: { color: gridColor() }
          }
        }
      }
    });

    // Render companion Selected-Fleet Slab CAP, Non-Cap & Net Value Calculation Table right beside the chart!
    renderSlabCalcTopTable(rows);
  }

  function renderSlabCalcTopTable(rows) {
    const tbody = document.getElementById('tbodySlabCalcTop');
    const tfoot = document.getElementById('tfootSlabCalcTop');
    const badge = document.getElementById('slabCalcScopeBadge');
    if (!tbody || !tfoot) return;

    if (badge) {
      const scopeTxt = state.mc !== 'ALL'
        ? `M/C ${state.mc}`
        : (state.equipment !== 'ALL' ? `${state.equipment}` : 'All KIM Fleet');
      badge.textContent = scopeTxt;
    }

    let totVal = 0, totCap = 0, totOther = 0;
    tbody.innerHTML = rows.map(r => {
      const otherSpend = (r.nonCap || 0) + (r.getSpend || 0);
      const net = (r.capValue || 0) - (r.capCons || 0);
      totVal += (r.capValue || 0);
      totCap += (r.capCons || 0);
      totOther += otherSpend;
      const isSel = state.selectedSlabForUmc === r.key ? 'row-selected' : '';
      const netCls = net >= 0 ? 'badge-green' : 'badge-red';
      return `
        <tr class="clickable ${isSel}" onclick="window.__selectSlabForUmc('${r.key}')" title="Click to inspect ${r.key} sub-categories &amp; materials below">
          <td><strong>${r.key}</strong></td>
          <td class="num">${fmtCurrency(r.capValue)}</td>
          <td class="num"><strong>${fmtCurrency(r.capCons)}</strong></td>
          <td class="num" title="Non-Cap: ${fmtCurrency(r.nonCap)} | GET: ${fmtCurrency(r.getSpend)}">${fmtCurrency(otherSpend)}</td>
          <td class="num"><span class="badge ${netCls}">${fmtCurrency(net)}</span></td>
        </tr>
      `;
    }).join('');

    const totNet = totVal - totCap;
    const totCls = totNet >= 0 ? 'badge-green' : 'badge-red';
    tfoot.innerHTML = `
      <tr class="clickable" onclick="window.__selectSlabForUmc('ALL')">
        <td><strong>Total</strong></td>
        <td class="num"><strong>${fmtCurrency(totVal)}</strong></td>
        <td class="num"><strong>${fmtCurrency(totCap)}</strong></td>
        <td class="num"><strong>${fmtCurrency(totOther)}</strong></td>
        <td class="num"><span class="badge ${totCls}">${fmtCurrency(totNet)}</span></td>
      </tr>
    `;
  }

  // Monthly SMR & CAP Value Area Chart (Aggregated cleanly by Month across selected fleet)
  function renderSmrArea(yw) {
    const ctx = document.getElementById('chartSmrArea');
    if (!ctx) return;
    if (charts.smrArea) charts.smrArea.destroy();

    const byMonth = new Map();
    yw.forEach(r => {
      if (!r.month) return;
      const ym = r.month.slice(0, 7);
      if (!byMonth.has(ym)) byMonth.set(ym, { cap_value: 0, run_hrs: 0, max_smr: 0, cnt: 0 });
      const g = byMonth.get(ym);
      g.cap_value += (r.cap_value || 0);
      g.run_hrs += (r.run_hrs || 0);
      if ((r.end_smr || 0) > g.max_smr) g.max_smr = r.end_smr || 0;
      g.cnt += 1;
    });

    const sortedMonths = [...byMonth.keys()].sort();
    const values = sortedMonths.map(ym => {
      const g = byMonth.get(ym);
      if (state.areaMetric === 'end_smr') return g.max_smr;
      if (state.areaMetric === 'run_hrs') return g.run_hrs;
      return g.cap_value;
    });

    const subEl = document.getElementById('smrAreaSubtitle');
    if (subEl) {
      subEl.textContent = `${sortedMonths.length} active months (${sortedMonths[0] || '—'} to ${sortedMonths[sortedMonths.length - 1] || '—'}) across ${new Set(yw.map(r => r.mc)).size} unit(s)`;
    }

    const grad = ctx.getContext('2d').createLinearGradient(0, 0, 0, 260);
    grad.addColorStop(0, 'rgba(29, 111, 242, 0.34)');
    grad.addColorStop(1, 'rgba(29, 111, 242, 0.01)');

    const metricLabel = state.areaMetric === 'end_smr'
      ? 'Peak End SMR Reading (Hrs)'
      : state.areaMetric === 'run_hrs'
        ? 'Total Monthly Run Hours'
        : 'Monthly CAP Value (₹)';

    charts.smrArea = new Chart(ctx, {
      type: 'line',
      data: {
        labels: sortedMonths,
        datasets: [{
          label: metricLabel,
          data: values,
          borderColor: '#1d6ff2',
          backgroundColor: grad,
          fill: true,
          tension: 0.3,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11.5 } } },
          tooltip: {
            callbacks: {
              label: (c) => state.areaMetric === 'cap_value'
                ? `${metricLabel}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`
                : `${metricLabel}: ${fmtNumber(c.raw)} Hrs`
            }
          }
        },
        scales: {
          x: { border: { display: false }, ticks: { maxTicksLimit: 10, font: { size: 10.5 } }, grid: { display: false } },
          y: {
            border: { display: false },
            ticks: { callback: (v) => state.areaMetric === 'cap_value' ? fmtCurrency(v) : fmtNumber(v), font: { size: 11 } },
            grid: { color: gridColor() }
          }
        }
      }
    });
  }

  // Year-wise CAP Value Table
  function renderYearwiseTable(yw, cc) {
    const tbody = document.getElementById('tbodyYearwiseCap');
    const tfoot = document.getElementById('tfootYearwiseCap');
    if (!tbody || !tfoot) return;

    const consByYear = {};
    cc.filter(r => r.category === 'Cap Consumption').forEach(r => {
      consByYear[r.year] = (consByYear[r.year] || 0) + r.total_consumption;
    });

    let rowsHtml = '';
    let totRun = 0, totParity = 0, totCapVal = 0, totCapCons = 0;

    if (state.yearTableMode === 'detailed') {
      const groups = new Map();
      yw.forEach(r => {
        if (!r.year) return;
        const key = `${r.year}|||${r.equipment}|||${r.cost_hr}`;
        if (!groups.has(key)) {
          groups.set(key, { year: r.year, equipment: r.equipment, cost_hr: r.cost_hr, run_hrs: 0, parity: 0, cap_value: 0 });
        }
        const g = groups.get(key);
        g.run_hrs += r.run_hrs;
        g.parity += r.parity;
        g.cap_value += r.cap_value;
      });

      const sorted = [...groups.values()].sort((a, b) =>
        yearSortKey(a.year) - yearSortKey(b.year) || a.equipment.localeCompare(b.equipment)
      );
      sorted.forEach(g => {
        totRun += g.run_hrs;
        totParity += g.parity;
        totCapVal += g.cap_value;
        rowsHtml += `
          <tr>
            <td><strong>${g.year}</strong> <span style="font-size:11px; color:var(--text-muted);">• ${g.equipment}</span></td>
            <td class="num">${fmtNumber(g.run_hrs)}</td>
            <td class="num">${g.parity.toFixed(2)}</td>
            <td><span class="badge badge-blue">₹${escHtml(g.cost_hr)}</span></td>
            <td class="num"><strong>₹${fmtIndianExact(g.cap_value)}</strong></td>
            <td class="num" style="color:var(--text-muted);">—</td>
            <td class="num" style="color:var(--text-muted);">—</td>
          </tr>
        `;
      });
      totCapCons = Object.values(consByYear).reduce((a, b) => a + b, 0);
    } else {
      const byYear = new Map();
      yw.forEach(r => {
        if (!r.year) return;
        if (!byYear.has(r.year)) byYear.set(r.year, { year: r.year, run_hrs: 0, parity: 0, parityCnt: 0, rates: new Set(), cap_value: 0 });
        const g = byYear.get(r.year);
        g.run_hrs += r.run_hrs;
        g.parity += r.parity;
        g.parityCnt += 1;
        if (r.cost_hr) g.rates.add(r.cost_hr);
        g.cap_value += r.cap_value;
      });

      const allYears = [...new Set([...byYear.keys(), ...Object.keys(consByYear)])].sort((a, b) => yearSortKey(a) - yearSortKey(b));
      allYears.forEach(y => {
        const g = byYear.get(y) || { year: y, run_hrs: 0, parity: 0, parityCnt: 0, rates: new Set(['—']), cap_value: 0 };
        const capC = consByYear[y] || 0;
        const diff = g.cap_value - capC;
        totRun += g.run_hrs;
        totParity += g.parity;
        totCapVal += g.cap_value;
        totCapCons += capC;
        const badgeCls = diff >= 0 ? 'badge-green' : 'badge-red';
        const rateList = [...g.rates];
        const rateText = rateList.length <= 4 ? rateList.join(', ') : `${rateList.slice(0, 3).join(', ')} (+${rateList.length - 3})`;
        rowsHtml += `
          <tr class="clickable" onclick="window.__inspectYearInTree('${y}')">
            <td><strong>${y}</strong></td>
            <td class="num">${fmtNumber(g.run_hrs)}</td>
            <td class="num">${g.parityCnt > 0 ? (g.parity / g.parityCnt).toFixed(2) + ' avg' : '—'}</td>
            <td style="color:var(--text-secondary);" title="${escHtml(rateList.join(', '))}">${escHtml(rateText)}</td>
            <td class="num"><strong>₹${fmtIndianExact(g.cap_value)}</strong></td>
            <td class="num">₹${fmtIndianExact(capC)}</td>
            <td class="num"><span class="badge ${badgeCls}">${fmtCurrency(diff)}</span></td>
          </tr>
        `;
      });
    }

    const totalDiff = totCapVal - totCapCons;
    tbody.innerHTML = rowsHtml;
    tfoot.innerHTML = `
      <tr>
        <td>Total</td>
        <td class="num">${fmtNumber(totRun)}</td>
        <td class="num">Σ ${totParity.toFixed(1)}</td>
        <td>—</td>
        <td class="num">₹${fmtIndianExact(totCapVal)}</td>
        <td class="num">₹${fmtIndianExact(totCapCons)}</td>
        <td class="num"><span class="badge ${totalDiff >= 0 ? 'badge-green' : 'badge-red'}">${fmtCurrency(totalDiff)}</span></td>
      </tr>
    `;
  }

  window.__inspectYearInTree = function (year) {
    state.tree1SelectedYear = year;
    const d = getFilteredData();
    renderSidebarAndDecompTrees(d.yw, d.cc);
  };

  // Section 3 Left: Slab Distribution (ALL 3 Spare Categories: CAP, Non-Cap, GET) + Clickable Slab Selector
  function renderSlabHorizontalAndDonut(cc) {
    const ctxBar = document.getElementById('chartSlabHorizontalBar');
    const ctxDonut = document.getElementById('chartSlabDonut');
    if (!ctxBar || !ctxDonut) return;

    if (charts.slabHoriz) charts.slabHoriz.destroy();
    if (charts.slabDonut) charts.slabDonut.destroy();

    const slabMap = {};
    cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!slabMap[r.slab]) slabMap[r.slab] = { cap: 0, nonCap: 0, get: 0, total: 0 };
      if (r.category === 'Cap Consumption') slabMap[r.slab].cap += r.total_consumption;
      else if (r.category === 'GET') slabMap[r.slab].get += r.total_consumption;
      else slabMap[r.slab].nonCap += r.total_consumption;
      slabMap[r.slab].total += r.total_consumption;
    });

    const orderedSlabs = Object.keys(slabMap).sort((a, b) => slabSortKey(a) - slabSortKey(b));
    const sortedSlabs = Object.keys(slabMap).sort((a, b) => slabMap[b].total - slabMap[a].total);

    // Clickable slab pills right above the distribution chart
    const pillsEl = document.getElementById('analyticsSlabPickPills');
    if (pillsEl) {
      pillsEl.innerHTML =
        `<button type="button" class="fc-slab-pill ${state.selectedSlabForUmc === 'ALL' ? 'active' : ''}" onclick="window.__selectSlabForUmc('ALL')">All Slabs</button>` +
        orderedSlabs.map(s =>
          `<button type="button" class="fc-slab-pill ${state.selectedSlabForUmc === s ? 'active' : ''}" onclick="window.__selectSlabForUmc('${s}')">${s}</button>`
        ).join('');
    }

    // Always include all 3 spare categories: CAP (FMC), Non-Cap, and GET
    charts.slabHoriz = new Chart(ctxBar, {
      type: 'bar',
      data: {
        labels: sortedSlabs,
        datasets: [
          {
            label: 'CAP (FMC)',
            data: sortedSlabs.map(s => slabMap[s].cap),
            backgroundColor: sortedSlabs.map(s => state.selectedSlabForUmc === s ? '#0b4fd1' : '#1d6ff2'),
            borderRadius: 4
          },
          {
            label: 'Non-Cap',
            data: sortedSlabs.map(s => slabMap[s].nonCap),
            backgroundColor: '#f59e0b',
            borderRadius: 4
          },
          {
            label: 'GET',
            data: sortedSlabs.map(s => slabMap[s].get),
            backgroundColor: '#ef5350',
            borderRadius: 4
          }
        ]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, els) => {
          if (els && els.length > 0) {
            window.__selectSlabForUmc(sortedSlabs[els[0].index]);
          }
        },
        plugins: {
          legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})`,
              footer: () => 'Click bar to inspect sub-categories & materials on the right'
            }
          }
        },
        scales: {
          x: { stacked: true, border: { display: false }, ticks: { callback: (v) => fmtCurrency(v), font: { size: 10.5 } }, grid: { color: gridColor() } },
          y: { stacked: true, border: { display: false }, grid: { display: false }, ticks: { font: { size: 10.5, weight: 700 } } }
        }
      }
    });

    const donutColors = ['#1d6ff2', '#0d238a', '#f59e0b', '#10b981', '#8b5cf6', '#ec4899', '#06b6d4', '#f97316', '#64748b'];
    charts.slabDonut = new Chart(ctxDonut, {
      type: 'doughnut',
      data: {
        labels: sortedSlabs,
        datasets: [{
          data: sortedSlabs.map(s => slabMap[s].total),
          backgroundColor: donutColors,
          borderWidth: 3,
          borderColor: surfaceColor(),
          cutout: '62%'
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_, els) => {
          if (els && els.length > 0) {
            window.__selectSlabForUmc(sortedSlabs[els[0].index]);
          }
        },
        plugins: {
          legend: { position: 'right', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (c) => {
                const s = sortedSlabs[c.dataIndex];
                const d = slabMap[s];
                return `${s}: ${fmtCurrency(d.total)} (CAP ${fmtCurrency(d.cap)} | NC ${fmtCurrency(d.nonCap)} | GET ${fmtCurrency(d.get)})`;
              }
            }
          }
        }
      }
    });
  }

  // Section 3: Slab HMR Matrix & Clickable UMC List
  function renderSlabHmrTableAndUmc(yw, cc) {
    const tbody = document.getElementById('tbodySlabHmr');
    const tfoot = document.getElementById('tfootSlabHmr');
    if (!tbody || !tfoot) return;

    const rows = computeSlabReconciliation(yw, cc);
    const grandVal = rows.reduce((s, r) => s + r.capValue, 0);
    const grandCap = rows.reduce((s, r) => s + r.capCons, 0);
    const grandNonCap = rows.reduce((s, r) => s + r.nonCap, 0);
    const grandGet = rows.reduce((s, r) => s + r.getSpend, 0);
    const grandCount = rows.reduce((s, r) => s + r.poCount, 0);

    tbody.innerHTML = rows.map(d => {
      const selected = state.selectedSlabForUmc === d.key ? 'row-selected' : '';
      const hmrShort = d.hmrDisplay.length > 18 ? d.hmrDisplay.split(' / ')[0] + ' +' : d.hmrDisplay;
      return `
        <tr class="clickable ${selected}" onclick="window.__selectSlabForUmc('${d.key}')">
          <td><strong>${d.key}</strong></td>
          <td title="${escHtml(d.hmrDisplay)}"><span class="badge badge-blue">${escHtml(hmrShort)}</span></td>
          <td class="num">₹${fmtIndianExact(d.capValue)}</td>
          <td class="num"><strong>₹${fmtIndianExact(d.capCons)}</strong></td>
          <td class="num">₹${fmtIndianExact(d.nonCap)}</td>
          <td class="num">₹${fmtIndianExact(d.getSpend)}</td>
          <td class="num">${fmtNumber(d.poCount)}</td>
          <td><button class="btn btn-soft btn-sm" type="button">UMC <i class="fa-solid fa-chevron-right"></i></button></td>
        </tr>
      `;
    }).join('');

    const spanLabel = rows.length ? `${rows[0].key} – ${rows[rows.length - 1].key}` : 'All Slabs';
    tfoot.innerHTML = `
      <tr class="clickable" onclick="window.__selectSlabForUmc('ALL')">
        <td>Total</td>
        <td>${spanLabel}</td>
        <td class="num">₹${fmtIndianExact(grandVal)}</td>
        <td class="num">₹${fmtIndianExact(grandCap)}</td>
        <td class="num">₹${fmtIndianExact(grandNonCap)}</td>
        <td class="num">₹${fmtIndianExact(grandGet)}</td>
        <td class="num">${fmtNumber(grandCount)}</td>
        <td>All</td>
      </tr>
    `;

    const umcRows = state.selectedSlabForUmc === 'ALL' ? cc : cc.filter(r => r.slab === state.selectedSlabForUmc);

    const indEl = document.getElementById('selectedSlabIndicator');
    if (indEl) {
      indEl.textContent = state.selectedSlabForUmc === 'ALL'
        ? `All Slabs (${fmtNumber(umcRows.length)} POs)`
        : `${state.selectedSlabForUmc} (${fmtNumber(umcRows.length)} POs)`;
    }

    const titleEl = document.getElementById('umcPreviewTitle');
    if (titleEl) {
      titleEl.textContent = state.selectedSlabForUmc === 'ALL'
        ? 'Slab Breakdown — All Slabs'
        : `Slab Breakdown — ${state.selectedSlabForUmc}`;
    }

    // Live Summary Chips (CAP, Non-Cap, GET, Total Spend)
    const sCap = umcRows.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + r.total_consumption, 0);
    const sNon = umcRows.filter(r => r.category === 'NON-Cap Consumption').reduce((s, r) => s + r.total_consumption, 0);
    const sGet = umcRows.filter(r => r.category === 'GET').reduce((s, r) => s + r.total_consumption, 0);
    const chipsEl = document.getElementById('analyticsSlabChips');
    if (chipsEl) {
      chipsEl.innerHTML = `
        <span class="ml-mf-stat-chip">CAP: <strong style="color:var(--brand-blue);">${fmtCurrency(sCap)}</strong></span>
        <span class="ml-mf-stat-chip">Non-Cap: <strong style="color:#d97706;">${fmtCurrency(sNon)}</strong></span>
        <span class="ml-mf-stat-chip">GET: <strong style="color:#dc2626;">${fmtCurrency(sGet)}</strong></span>
        <span class="ml-mf-stat-chip">Total: <strong>${fmtCurrency(sCap + sNon + sGet)}</strong></span>
      `;
    }

    // Sub-Category Breakdown Bar Graph (Excel Spare Sub-Categories: Maintenance Consumable, Non OEM Spare, Operational Impact, GET / Wear Part)
    const subCatColors = {
      'Maintenance Consumable': 'rgba(29, 111, 242, 0.88)',
      'Non OEM Spare':          'rgba(139, 92, 246, 0.88)',
      'Operational Impact':     'rgba(245, 158, 11, 0.88)',
      'GET / Wear Part':        'rgba(239, 68, 68, 0.85)'
    };
    const scMap = {};
    umcRows.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      if (!scMap[sc]) scMap[sc] = { sc, spend: 0, pos: 0, umcs: new Set() };
      scMap[sc].spend += r.total_consumption;
      scMap[sc].pos += 1;
      if (r.material) scMap[sc].umcs.add(r.material);
    });
    const scRows = Object.values(scMap).sort((a, b) => b.spend - a.spend);
    if (state.selectedAnalyticsSubCat !== 'ALL' && !scMap[state.selectedAnalyticsSubCat]) {
      state.selectedAnalyticsSubCat = 'ALL';
    }

    const resetScBtn = document.getElementById('btnAnalyticsResetSubCat');
    if (resetScBtn) {
      resetScBtn.style.display = state.selectedAnalyticsSubCat !== 'ALL' ? 'inline-flex' : 'none';
      resetScBtn.onclick = () => {
        state.selectedAnalyticsSubCat = 'ALL';
        const d = getFilteredData();
        renderSlabHmrTableAndUmc(d.yw, d.cc);
      };
    }

    const scCanvas = document.getElementById('chartAnalyticsSlabSubCat');
    if (scCanvas && window.Chart) {
      if (charts.analyticsSlabSubCat) charts.analyticsSlabSubCat.destroy();
      charts.analyticsSlabSubCat = new Chart(scCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: scRows.map(r => `${r.sc} (${r.umcs.size})`),
          datasets: [{
            label: 'Sub-Category Spend (₹)',
            data: scRows.map(r => Math.round(r.spend)),
            backgroundColor: scRows.map(r =>
              r.sc === state.selectedAnalyticsSubCat
                ? '#0f172a'
                : (subCatColors[r.sc] || 'rgba(29, 111, 242, 0.85)')
            ),
            borderRadius: 5,
            maxBarThickness: 44
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els && els.length > 0) {
              const picked = scRows[els[0].index].sc;
              state.selectedAnalyticsSubCat = state.selectedAnalyticsSubCat === picked ? 'ALL' : picked;
              const d = getFilteredData();
              renderSlabHmrTableAndUmc(d.yw, d.cc);
            }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (c) => {
                  const r = scRows[c.dataIndex];
                  return `${r.sc}: ${fmtCurrency(r.spend)} • ${r.umcs.size} UMCs • ${r.pos} POs (Click to filter materials)`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCurrency(v), font: { size: 9.5 }, maxTicksLimit: 5 } }
          }
        }
      });
    }

    // Materials Consumed Side Table (filtered by clicked Slab & optional Sub-Category)
    const matRows = state.selectedAnalyticsSubCat === 'ALL'
      ? umcRows
      : umcRows.filter(r => (r.sub_category || 'Maintenance Consumable') === state.selectedAnalyticsSubCat);

    const grouped = {};
    matRows.forEach(r => {
      const key = r.material || 'UNKNOWN';
      if (!grouped[key]) {
        grouped[key] = {
          material: key,
          umcNo: r.umc_no || '',
          description: r.description || key,
          subCat: r.sub_category || 'Maintenance Consumable',
          category: r.category,
          pos: 0,
          qty: 0,
          total: 0
        };
      }
      if (!grouped[key].umcNo && r.umc_no) grouped[key].umcNo = r.umc_no;
      grouped[key].pos += 1;
      grouped[key].qty += r.qty;
      grouped[key].total += r.total_consumption;
    });

    const topUmc = Object.values(grouped).sort((a, b) => b.total - a.total).slice(0, 40);
    const umcTbody = document.getElementById('tbodySlabUmcQuick');
    if (umcTbody) {
      if (!topUmc.length) {
        umcTbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:18px;color:var(--text-muted);">No materials found for this slab selection.</td></tr>`;
      } else {
        umcTbody.innerHTML = topUmc.map(u => {
          const catBadge = u.category === 'GET' ? 'pl-act-order'
            : (u.category === 'NON-Cap Consumption' ? 'pl-act-verify' : 'badge-blue');
          const catLbl = u.category === 'Cap Consumption' ? 'CAP' : (u.category === 'NON-Cap Consumption' ? 'NON-CAP' : 'GET');
          return `
            <tr class="clickable" data-open-ple="${escHtml(u.material)}" title="Click to open ${escHtml(u.material)} Life &amp; Benchmark across all Machines and Slabs">
              <td>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;">
                  <strong style="font-size:11px;color:var(--brand-blue);">${escHtml(u.material)}</strong>
                  <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:9px;color:var(--brand-blue);opacity:0.75;"></i>
                </div>
                ${u.umcNo ? `<div style="font-size:9.5px;color:#059669;font-weight:700;">UMC: ${escHtml(u.umcNo)}</div>` : ''}
                <div style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${escHtml(u.description)}">${escHtml(u.description)}</div>
              </td>
              <td>
                <div style="font-size:10px;font-weight:700;">${escHtml(u.subCat)}</div>
                <span class="badge ${catBadge}" style="font-size:8.5px;padding:0 5px;">${catLbl}</span>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong>${u.pos} POs</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">Qty: ${fmtNumber(u.qty)}</div>
              </td>
              <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtCurrency(u.total)}</strong></td>
            </tr>
          `;
        }).join('');

        umcTbody.querySelectorAll('tr[data-open-ple]').forEach(tr => {
          tr.addEventListener('click', () => {
            const mat = tr.getAttribute('data-open-ple');
            if (mat && window.KIM_PART_LIFE) {
              window.KIM_PART_LIFE.openMaterial(mat, 'analytics');
            }
          });
        });
      }
    }

    if (state.showHmrMatrix) {
      renderSyHmrMaterialLife(cc);
    }
  }

  // Searchable Material Life Breakdowns & Benchmarking Across Slabs (Days / Hours HMR)
  function renderSyHmrMaterialLife(cc) {
    const tbody = document.getElementById('tbodySyHmrLifeBench');
    const canvas = document.getElementById('chartSyHmrLifeBench');
    if (!tbody || !canvas) return;

    const isDays = state.syHmrUnit === 'days';
    const uShort = isDays ? 'Days' : 'HMR';
    const uLong = isDays ? 'Days' : 'Hours (HMR)';

    const colH = document.getElementById('syHmrColHigh');
    const colA = document.getElementById('syHmrColAvg');
    const colL = document.getElementById('syHmrColLow');
    if (colH) colH.textContent = `High (${uShort})`;
    if (colA) colA.textContent = `Avg (${uShort})`;
    if (colL) colL.textContent = `Low (${uShort})`;

    const mlMap = {};
    (DATA.materialLife || []).forEach(m => { mlMap[m.material] = m; });

    const dailyByMc = {};
    (DATA.fleetMeta || []).forEach(u => {
      dailyByMc[u.mc] = u.avg_daily_hrs > 0 ? u.avg_daily_hrs : 8.5;
    });

    // Group PO lines by material across slabs in current filtered scope
    const matMap = {};
    cc.forEach(r => {
      if (!r.material || !r.slab || r.slab === 'Unassigned') return;
      const k = r.material;
      if (!matMap[k]) {
        matMap[k] = {
          material: k,
          description: r.description || k,
          subCat: r.sub_category || 'Maintenance Consumable',
          mechCat: r.material_category || '',
          slabs: new Set(),
          spend: 0,
          pos: 0,
          rows: []
        };
      }
      const g = matMap[k];
      g.slabs.add(r.slab);
      g.spend += (Number(r.total_consumption) || 0);
      g.pos += 1;
      g.rows.push(r);
    });

    const q = (state.syHmrSearch || '').trim().toLowerCase();
    const matList = [];

    Object.values(matMap).forEach(g => {
      const ml = mlMap[g.material];
      const slabsArr = [...g.slabs].sort((a, b) => slabSortKey(a) - slabSortKey(b));

      if (q) {
        const hay = `${g.material} ${g.description} ${g.subCat} ${g.mechCat} ${slabsArr.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return;
      }

      // Compute observed replacement intervals per machine & attribute to slab
      const byMc = {};
      g.rows.forEach(r => {
        if (r.effective_hmr > 0 && r.mc) {
          (byMc[r.mc] = byMc[r.mc] || []).push(r);
        }
      });

      const slabStats = {};
      slabsArr.forEach(s => {
        slabStats[s] = { slab: s, hmrs: [], days: [], spend: 0, pos: 0 };
      });
      g.rows.forEach(r => {
        if (slabStats[r.slab]) {
          slabStats[r.slab].spend += (Number(r.total_consumption) || 0);
          slabStats[r.slab].pos += 1;
        }
      });

      const allHmrs = [];
      const allDays = [];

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
          if (dh >= 50 && slabStats[evs[i].slab]) {
            let dd = dh / daily;
            if (evs[i].date && evs[i - 1].date) {
              const ms = new Date(evs[i].date) - new Date(evs[i - 1].date);
              if (ms > 0) dd = ms / 86400000;
            }
            slabStats[evs[i].slab].hmrs.push(dh);
            slabStats[evs[i].slab].days.push(dd);
            allHmrs.push(dh);
            allDays.push(dd);
          }
        }
      });

      const fallbackAvgH = Number(ml?.avg_life_hmr) || 0;
      const fallbackHighH = Number(ml?.max_life_hmr || fallbackAvgH) || 0;
      const fallbackLowH = Number(ml?.min_life_hmr || fallbackAvgH) || 0;
      const fallbackDaily = Number(ml?.avg_daily_hrs) || 8.5;
      const fallbackAvgD = Number(ml?.avg_life_days) || (fallbackAvgH > 0 ? fallbackAvgH / fallbackDaily : 0);
      const fallbackHighD = fallbackHighH > 0 ? Math.max(fallbackHighH / fallbackDaily, fallbackAvgD) : fallbackAvgD;
      const fallbackLowD = fallbackLowH > 0 ? Math.min(fallbackLowH / fallbackDaily, fallbackAvgD) : fallbackAvgD;

      const obsCount = allHmrs.length;
      const avgHmr = obsCount ? allHmrs.reduce((a, b) => a + b, 0) / obsCount : fallbackAvgH;
      const highHmr = obsCount ? Math.max(...allHmrs) : fallbackHighH;
      const lowHmr = obsCount ? Math.min(...allHmrs) : fallbackLowH;
      const avgDays = obsCount ? allDays.reduce((a, b) => a + b, 0) / obsCount : fallbackAvgD;
      const highDays = obsCount ? Math.max(...allDays) : fallbackHighD;
      const lowDays = obsCount ? Math.min(...allDays) : fallbackLowD;

      if (avgHmr <= 0 && avgDays <= 0) return;

      const perSlab = slabsArr.map(s => {
        const st = slabStats[s];
        const cnt = st.hmrs.length;
        return {
          slab: s,
          observed: cnt > 0,
          obsCount: cnt,
          pos: st.pos,
          spend: st.spend,
          avgHmr: cnt ? st.hmrs.reduce((a, b) => a + b, 0) / cnt : avgHmr,
          highHmr: cnt ? Math.max(...st.hmrs) : highHmr,
          lowHmr: cnt ? Math.min(...st.hmrs) : lowHmr,
          avgDays: cnt ? st.days.reduce((a, b) => a + b, 0) / cnt : avgDays,
          highDays: cnt ? Math.max(...st.days) : highDays,
          lowDays: cnt ? Math.min(...st.days) : lowDays
        };
      });

      let peakSlab = slabsArr[0] || '—';
      let bestSlabVal = -1;
      perSlab.forEach(ps => {
        const v = isDays ? ps.highDays : ps.highHmr;
        if (ps.observed && v > bestSlabVal) {
          bestSlabVal = v;
          peakSlab = ps.slab;
        }
      });
      if (bestSlabVal < 0 && perSlab.length) {
        peakSlab = perSlab[perSlab.length - 1].slab;
      }

      matList.push({
        material: g.material,
        description: g.description,
        subCat: g.subCat,
        slabsArr,
        perSlab,
        obsCount,
        spend: g.spend,
        pos: g.pos,
        highHmr, avgHmr, lowHmr,
        highDays, avgDays, lowDays,
        peakSlab
      });
    });

    matList.sort((a, b) => (b.obsCount - a.obsCount) || (b.slabsArr.length - a.slabsArr.length) || (b.spend - a.spend));

    const cntBadge = document.getElementById('syHmrMatCountBadge');
    if (cntBadge) cntBadge.textContent = `${fmtNumber(matList.length)} Life-Tracked Materials`;

    // Resolve single-material focus (explicit click OR search narrowed to 1 material)
    let focusedMat = state.syHmrSelectedMaterial
      ? matList.find(m => m.material === state.syHmrSelectedMaterial) || null
      : null;
    if (!focusedMat && q && matList.length === 1) {
      focusedMat = matList[0];
    }

    const titleEl = document.getElementById('syHmrBenchTitle');
    const subEl = document.getElementById('syHmrBenchSubtitle');
    const backBtn = document.getElementById('btnSyHmrBackAll');
    if (backBtn) backBtn.style.display = focusedMat ? 'inline-flex' : 'none';

    const hiV = m => Math.round(isDays ? m.highDays : m.highHmr);
    const avV = m => Math.round(isDays ? m.avgDays : m.avgHmr);
    const loV = m => Math.round(isDays ? m.lowDays : m.lowHmr);

    if (charts.syHmrLifeBench) charts.syHmrLifeBench.destroy();

    if (focusedMat) {
      if (titleEl) {
        titleEl.innerHTML = `<i class="fa-solid fa-scale-balanced" style="color:#10b981;"></i> ${escHtml(focusedMat.material)} — Slab-by-Slab Life Breakdown (${uLong})`;
      }
      if (subEl) {
        subEl.textContent = `${focusedMat.description} • Highest / Avg / Lowest life across ${focusedMat.perSlab.length} active slab(s) (${focusedMat.obsCount} observed replacement intervals)`;
      }
      const labels = focusedMat.perSlab.map(ps => ps.observed ? `${ps.slab} (${ps.obsCount}×)` : `${ps.slab} (Est)`);
      charts.syHmrLifeBench = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: `Highest Benchmark (${uShort})`, data: focusedMat.perSlab.map(hiV), backgroundColor: 'rgba(16, 185, 129, 0.88)', borderRadius: 4 },
            { label: `Avg Life (${uShort})`, data: focusedMat.perSlab.map(avV), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 4 },
            { label: `Lowest Life (${uShort})`, data: focusedMat.perSlab.map(loV), backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (c) => `${c.dataset.label}: ${fmtNumber(c.raw)} ${uShort}`
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${fmtNumber(v)} ${uShort}`, font: { size: 10 } } }
          }
        }
      });
    } else {
      if (titleEl) {
        titleEl.innerHTML = `<i class="fa-solid fa-scale-balanced" style="color:#10b981;"></i> Material Life Breakdown &amp; Benchmarking Across Slabs (${uLong})`;
      }
      if (subEl) {
        subEl.textContent = q
          ? `Showing ${matList.length} material(s) matching "${state.syHmrSearch}" — click any bar or row to inspect its SLAB 1–9 life breakdown`
          : 'Top life-tracked materials — Highest vs. Average vs. Lowest life across slabs (click any bar or row to drill into SLAB 1–9)';
      }
      const top = matList.slice(0, 10);
      charts.syHmrLifeBench = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: top.map(m => m.description.length > 18 ? m.description.slice(0, 18) + '…' : m.description),
          datasets: [
            { label: `Highest Benchmark (${uShort})`, data: top.map(hiV), backgroundColor: 'rgba(16, 185, 129, 0.88)', borderRadius: 4 },
            { label: `Avg Life (${uShort})`, data: top.map(avV), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 4 },
            { label: `Lowest Life (${uShort})`, data: top.map(loV), backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els && els.length > 0 && top[els[0].index]) {
              state.syHmrSelectedMaterial = top[els[0].index].material;
              renderSyHmrMaterialLife(getFilteredData().cc);
            }
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                title: items => {
                  const m = top[items[0].dataIndex];
                  return m ? `${m.material} — ${m.description}` : '';
                },
                label: (c) => `${c.dataset.label}: ${fmtNumber(c.raw)} ${uShort}`,
                footer: () => 'Click bar to inspect slab-by-slab (SLAB 1–9) life breakdown'
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 600 }, maxRotation: 30, minRotation: 14 } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${fmtNumber(v)} ${uShort}`, font: { size: 10 } } }
          }
        }
      });
    }

    // Populate Material Life Benchmarking Table
    const rowsToShow = matList.slice(0, 60);
    if (!rowsToShow.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:22px; color:var(--text-muted);">No life-tracked materials match "${escHtml(state.syHmrSearch)}".</td></tr>`;
    } else {
      tbody.innerHTML = rowsToShow.map(m => {
        const isSel = focusedMat && focusedMat.material === m.material ? 'row-selected' : '';
        const slabTxt = m.slabsArr.length <= 3
          ? m.slabsArr.join(', ')
          : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]} (${m.slabsArr.length})`;
        return `
          <tr class="clickable ${isSel}" data-syhmr-mat="${escHtml(m.material)}" title="Click to inspect ${escHtml(m.material)} life breakdown across slabs">
            <td>
              <strong style="font-size:11px;">${escHtml(m.material)}</strong>
              <div style="max-width:175px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${escHtml(m.description)}">${escHtml(m.description)}</div>
            </td>
            <td style="font-size:10px;color:var(--text-secondary);white-space:nowrap;">${escHtml(slabTxt)}</td>
            <td class="num" style="white-space:nowrap;"><strong style="color:#059669;">${fmtNumber(hiV(m))}</strong></td>
            <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtNumber(avV(m))}</strong></td>
            <td class="num" style="white-space:nowrap;"><strong style="color:#dc2626;">${fmtNumber(loV(m))}</strong></td>
            <td><span class="badge badge-blue" style="font-size:9.5px;padding:1px 6px;">${escHtml(m.peakSlab)}</span></td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('tr[data-syhmr-mat]').forEach(tr => {
        tr.addEventListener('click', () => {
          const mat = tr.getAttribute('data-syhmr-mat');
          state.syHmrSelectedMaterial = state.syHmrSelectedMaterial === mat ? null : mat;
          renderSyHmrMaterialLife(getFilteredData().cc);
        });
      });
    }
  }

  window.__selectSlabForUmc = function (slab) {
    state.selectedSlabForUmc = slab;
    state.selectedAnalyticsSubCat = 'ALL';
    const d = getFilteredData();
    renderSlabCalcTopTable(computeSlabReconciliation(d.yw, d.cc));
    renderSlabHorizontalAndDonut(d.cc);
    renderSlabHmrTableAndUmc(d.yw, d.cc);
  };

  // Section 4: Sidebar + Dual Decomposition Trees
  function renderSidebarAndDecompTrees(yw, cc) {
    const dq = state.decompSearch.trim().toLowerCase();

    const slabTotals = {};
    cc.filter(r => r.category === 'Cap Consumption' && r.slab && r.slab !== 'Unassigned').forEach(r => {
      slabTotals[r.slab] = (slabTotals[r.slab] || 0) + r.total_consumption;
    });
    const totalCap = Object.values(slabTotals).reduce((a, b) => a + b, 0) || 1;
    const sortedSlabs = Object.keys(slabTotals).sort((a, b) => slabTotals[b] - slabTotals[a]);
    const barColors = ['#f87171', '#fbbf24', '#38bdf8', '#34d399', '#c084fc', '#f472b6', '#facc15', '#fb923c', '#94a3b8'];

    document.getElementById('sidebarSlabBars').innerHTML = sortedSlabs.map((s, idx) => {
      const val = slabTotals[s];
      const pct = ((val / totalCap) * 100).toFixed(1);
      return `
        <div class="slab-bar-row" onclick="window.__tree2FocusSlab('${s}')">
          <div class="slab-bar-meta">
            <span>${s}</span>
            <span>${fmtCurrency(val)} (${pct}%)</span>
          </div>
          <div class="slab-bar-track">
            <div class="slab-bar-fill" style="width:${Math.max(4, pct)}%; background:${barColors[idx % barColors.length]};"></div>
          </div>
        </div>
      `;
    }).join('');

    // Tree 1: Year -> Cost/Hr & Parity -> Monthly SMR
    const byYear = {};
    yw.forEach(r => {
      if (!r.year) return;
      if (dq && !`${r.year} ${r.mc} ${r.equipment} ${r.cost_hr} ${r.month} ${r.slab}`.toLowerCase().includes(dq)) return;
      if (!byYear[r.year]) byYear[r.year] = { total: 0, rows: [] };
      byYear[r.year].total += r.cap_value;
      byYear[r.year].rows.push(r);
    });

    const sortedYears = Object.keys(byYear).sort((a, b) => byYear[b].total - byYear[a].total);
    if (!state.tree1SelectedYear || !byYear[state.tree1SelectedYear]) state.tree1SelectedYear = sortedYears[0] || null;
    const maxY = Math.max(...sortedYears.map(y => byYear[y].total), 1);
    const totTree1 = sortedYears.reduce((s, y) => s + byYear[y].total, 0);
    document.getElementById('tree1RootTotal').textContent = `Total: ${fmtCurrency(totTree1)}`;

    document.getElementById('tree1ColYear').innerHTML = sortedYears.map(y => {
      const val = byYear[y].total;
      const w = Math.max(6, Math.round((val / maxY) * 100));
      return `
        <div class="tree-node ${state.tree1SelectedYear === y ? 'active' : ''}" onclick="window.__tree1SelectYear('${y}')">
          <div class="tree-progress"><div class="tree-progress-fill" style="width:${w}%;"></div></div>
          <div class="tree-node-top"><span>${y}</span><i class="fa-solid fa-chevron-right" style="font-size:10px; opacity:0.5;"></i></div>
          <div class="tree-node-sub">₹${fmtIndianExact(val)}</div>
        </div>
      `;
    }).join('');

    const yRows = (state.tree1SelectedYear && byYear[state.tree1SelectedYear]) ? byYear[state.tree1SelectedYear].rows : [];
    const byRate = {};
    yRows.forEach(r => {
      const k = `${r.equipment} • ₹${r.cost_hr}/Hr • P ${r.parity}`;
      if (!byRate[k]) byRate[k] = { total: 0, hrs: 0, rows: [] };
      byRate[k].total += r.cap_value;
      byRate[k].hrs += r.run_hrs;
      byRate[k].rows.push(r);
    });

    const rateKeys = Object.keys(byRate).sort((a, b) => byRate[b].total - byRate[a].total).slice(0, 30);
    if (!state.tree1SelectedRate || !byRate[state.tree1SelectedRate]) state.tree1SelectedRate = rateKeys[0] || null;
    const maxR = Math.max(...rateKeys.map(k => byRate[k].total), 1);

    document.getElementById('tree1ColRate').innerHTML = rateKeys.map(k => {
      const d = byRate[k];
      const w = Math.max(6, Math.round((d.total / maxR) * 100));
      return `
        <div class="tree-node ${state.tree1SelectedRate === k ? 'active' : ''}" onclick="window.__tree1SelectRate('${k.replace(/'/g, "\\'")}')">
          <div class="tree-progress"><div class="tree-progress-fill" style="width:${w}%;"></div></div>
          <div class="tree-node-top"><span>${escHtml(k)}</span><span>${fmtNumber(d.hrs)}h</span></div>
          <div class="tree-node-sub">₹${fmtIndianExact(d.total)}</div>
        </div>
      `;
    }).join('');

    const mRows = ((state.tree1SelectedRate && byRate[state.tree1SelectedRate]) ? byRate[state.tree1SelectedRate].rows : yRows).slice(0, 50);
    document.getElementById('tree1ColMonths').innerHTML = mRows.map(r => `
      <div class="tree-node">
        <div class="tree-node-top"><span>${r.mc} • ${r.month || r.year}</span><span class="badge badge-blue">${fmtNumber(r.run_hrs)} Hrs</span></div>
        <div class="tree-node-sub">${r.slab} (${r.hmr_interval}) • SMR ${fmtNumber(r.start_smr)} → ${fmtNumber(r.end_smr)} • ₹${fmtIndianExact(r.cap_value)}</div>
      </div>
    `).join('');

    // Tree 2: Year/Slab -> Material -> Description & VMI
    const l1Key = state.tree2Mode === 'slab' ? 'slab' : 'year';
    document.getElementById('tree2Header1').textContent = state.tree2Mode === 'slab' ? 'Step 1 • HMR Slab' : 'Step 1 • Year';

    const byL1 = {};
    cc.forEach(r => {
      const k = r[l1Key] || 'Other';
      if (dq && !`${r.mc} ${r.year} ${r.slab} ${r.material} ${r.description} ${r.category}`.toLowerCase().includes(dq)) return;
      if (!byL1[k]) byL1[k] = { total: 0, rows: [] };
      byL1[k].total += r.total_consumption;
      byL1[k].rows.push(r);
    });

    const l1Keys = Object.keys(byL1).sort((a, b) => byL1[b].total - byL1[a].total);
    if (!state.tree2SelectedL1 || !byL1[state.tree2SelectedL1]) state.tree2SelectedL1 = l1Keys[0] || null;
    const maxL1 = Math.max(...l1Keys.map(k => byL1[k].total), 1);
    const totTree2 = l1Keys.reduce((s, k) => s + byL1[k].total, 0);
    document.getElementById('tree2RootTotal').textContent = `Total: ${fmtCurrency(totTree2)}`;

    document.getElementById('tree2ColLevel1').innerHTML = l1Keys.map(k => {
      const val = byL1[k].total;
      const w = Math.max(6, Math.round((val / maxL1) * 100));
      return `
        <div class="tree-node ${state.tree2SelectedL1 === k ? 'active' : ''}" onclick="window.__tree2SelectL1('${k}')">
          <div class="tree-progress"><div class="tree-progress-fill navy" style="width:${w}%;"></div></div>
          <div class="tree-node-top"><span>${escHtml(k)}</span><i class="fa-solid fa-chevron-right" style="font-size:10px; opacity:0.5;"></i></div>
          <div class="tree-node-sub">₹${fmtIndianExact(val)}</div>
        </div>
      `;
    }).join('');

    const l1Rows = (state.tree2SelectedL1 && byL1[state.tree2SelectedL1]) ? byL1[state.tree2SelectedL1].rows : [];
    const byMat = {};
    l1Rows.forEach(r => {
      const m = r.material || 'Unknown';
      if (!byMat[m]) byMat[m] = { total: 0, qty: 0, rows: [] };
      byMat[m].total += r.total_consumption;
      byMat[m].qty += r.qty;
      byMat[m].rows.push(r);
    });

    const matKeys = Object.keys(byMat).sort((a, b) => byMat[b].total - byMat[a].total).slice(0, 25);
    if (!state.tree2SelectedL2 || !byMat[state.tree2SelectedL2]) state.tree2SelectedL2 = matKeys[0] || null;
    const maxM = Math.max(...matKeys.map(m => byMat[m].total), 1);

    document.getElementById('tree2ColLevel2').innerHTML = matKeys.map(m => {
      const d = byMat[m];
      const w = Math.max(6, Math.round((d.total / maxM) * 100));
      return `
        <div class="tree-node ${state.tree2SelectedL2 === m ? 'active' : ''}" onclick="window.__tree2SelectL2('${m.replace(/'/g, "\\'")}')">
          <div class="tree-progress"><div class="tree-progress-fill navy" style="width:${w}%;"></div></div>
          <div class="tree-node-top"><span>${escHtml(m)}</span><span>Qty ${fmtNumber(d.qty)}</span></div>
          <div class="tree-node-sub">₹${fmtIndianExact(d.total)}</div>
        </div>
      `;
    }).join('');

    const mItems = ((state.tree2SelectedL2 && byMat[state.tree2SelectedL2]) ? byMat[state.tree2SelectedL2].rows : []).slice(0, 40);
    document.getElementById('tree2ColLevel3').innerHTML = mItems.map(r => {
      const vmiBadge = r.vmi_status === null || r.vmi_status === undefined
        ? `<span class="badge badge-blue">${escHtml(r.mc)}</span>`
        : `<span class="badge ${r.vmi_status < 0 ? 'badge-red' : 'badge-green'}">VMI ${r.vmi_status}</span>`;
      return `
        <div class="tree-node">
          <div class="tree-node-top">
            <span>${escHtml(r.description)}</span>
            ${vmiBadge}
          </div>
          <div class="tree-node-sub">${escHtml(r.mc)} • ${escHtml(r.slab)} (${escHtml(r.hmr_interval)}) • Qty ${r.qty} • ₹${fmtIndianExact(r.total_consumption)}</div>
        </div>
      `;
    }).join('');
  }

  window.__tree1SelectYear = (y) => { state.tree1SelectedYear = y; state.tree1SelectedRate = null; const d = getFilteredData(); renderSidebarAndDecompTrees(d.yw, d.cc); };
  window.__tree1SelectRate = (r) => { state.tree1SelectedRate = r; const d = getFilteredData(); renderSidebarAndDecompTrees(d.yw, d.cc); };
  window.__tree2SelectL1 = (k) => { state.tree2SelectedL1 = k; state.tree2SelectedL2 = null; const d = getFilteredData(); renderSidebarAndDecompTrees(d.yw, d.cc); };
  window.__tree2SelectL2 = (m) => { state.tree2SelectedL2 = m; const d = getFilteredData(); renderSidebarAndDecompTrees(d.yw, d.cc); };
  window.__tree2FocusSlab = (s) => {
    state.tree2Mode = 'slab';
    state.tree2SelectedL1 = s;
    state.tree2SelectedL2 = null;
    document.querySelectorAll('#decompRightModePills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-tree') === 'slab'));
    const d = getFilteredData();
    renderSidebarAndDecompTrees(d.yw, d.cc);
  };

  // Page 2: VMI Explorer
  function renderVmiExplorer(cc) {
    const vq = state.vmiSearch.trim().toLowerCase();
    const filtered = cc.filter(r => {
      const hasVmi = r.vmi_status !== null && r.vmi_status !== undefined;
      if (state.vmiStatusFilter === 'DEFICIT' && !(hasVmi && r.vmi_status < 0)) return false;
      if (state.vmiStatusFilter === 'ZERO' && !(hasVmi && r.vmi_status === 0)) return false;
      if (state.vmiStatusFilter === 'POSITIVE' && !(hasVmi && r.vmi_status > 0)) return false;
      if (vq) {
        const hay = `${r.mc} ${r.model} ${r.material} ${r.umc_no || ''} ${r.description} ${r.slab} ${r.year} ${r.po_no} ${r.category}`.toLowerCase();
        if (!hay.includes(vq)) return false;
      }
      return true;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.vmiPageSize));
    if (state.vmiPage > totalPages) state.vmiPage = 1;
    const start = (state.vmiPage - 1) * state.vmiPageSize;
    const pageRows = filtered.slice(start, start + state.vmiPageSize);

    document.getElementById('vmiPaginationInfo').textContent =
      `Showing ${filtered.length ? fmtNumber(start + 1) : 0}–${fmtNumber(Math.min(filtered.length, start + state.vmiPageSize))} of ${fmtNumber(filtered.length)} records (Page ${state.vmiPage}/${totalPages})`;

    document.getElementById('tbodyVmiExplorer').innerHTML = pageRows.map(r => {
      let vmiBadge = `<span class="badge" style="background:var(--bg-subtle); color:var(--text-muted);">N/A</span>`;
      if (r.vmi_status !== null && r.vmi_status !== undefined) {
        vmiBadge = r.vmi_status < 0
          ? `<span class="badge badge-red">${r.vmi_status} Deficit</span>`
          : r.vmi_status === 0
            ? `<span class="badge badge-amber">0 Zero</span>`
            : `<span class="badge badge-green">+${r.vmi_status} Stock</span>`;
      }
      const catCls = r.category === 'Cap Consumption' ? 'badge-blue' : (r.category === 'GET' ? 'badge-amber' : 'badge-red');
      const catLbl = r.category === 'Cap Consumption' ? 'Cap (FMC)' : (r.category === 'GET' ? 'GET' : 'Non-Cap');
      return `
        <tr>
          <td><strong>${escHtml(r.mc)}</strong>${r.cust_no ? `<div style="font-size:10.5px; color:var(--text-muted);">${escHtml(r.cust_no)}</div>` : ''}</td>
          <td style="font-size:11.5px; color:var(--text-secondary);">${escHtml(r.equipment)}<div style="font-size:10.5px; color:var(--text-muted);">${escHtml(r.model)}</div></td>
          <td><strong>${escHtml(r.slab)}</strong></td>
          <td>${escHtml(r.year)}</td>
          <td style="color:var(--text-secondary);">${escHtml(r.hmr_interval)}</td>
          <td><strong>${escHtml(r.material)}</strong>${r.umc_no ? `<div style="font-size:10px;color:#059669;font-weight:700;">UMC: ${escHtml(r.umc_no)}</div>` : ''}</td>
          <td>${escHtml(r.description)}</td>
          <td><span class="badge ${catCls}">${catLbl}</span></td>
          <td class="num">${fmtNumber(r.qty)}</td>
          <td class="num"><strong>₹${fmtIndianExact(r.total_consumption)}</strong></td>
          <td class="num">${r.availability !== null && r.availability !== undefined ? r.availability : '—'}</td>
          <td class="num">${vmiBadge}</td>
        </tr>
      `;
    }).join('');
  }

  // Page 3: Full 13-Unit Fleet Reconciliation Benchmark + Legacy Slab 5 Dumper Benchmark
  function renderSlab5FleetSection() {
    const titleEl = document.getElementById('fleetBenchmarkTitle');
    const subEl = document.getElementById('fleetBenchmarkSub');
    const kpiLblEl = document.getElementById('fleetKpiSlab5Label');
    const ctx = document.getElementById('chartSlab5Fleet');

    if (state.fleetBenchMode === 'slab5') {
      if (titleEl) titleEl.textContent = 'Page 3 — Slab 5 Multi-Dumper Fleet Benchmark (20,000–25,000 HMR)';
      if (subEl) subEl.textContent = 'Allocated Slab 5 CAP Fund vs. Actual FMC Consumption across N10706, N10710, N10711, and N10712';
      if (kpiLblEl) kpiLblEl.textContent = 'Slab 5 4-Dumper Net Variance';

      const dumpers = ['N10706', 'N10710', 'N10711', 'N10712'];
      const activeDumpers = state.slab5Dumper === 'ALL' ? dumpers : [state.slab5Dumper];

      const summary = activeDumpers.map(mc => {
        const fundRows = DATA.slab5AllDumper.filter(r => r.mc === mc);
        const consRows = DATA.capConsumptionSlab5.filter(r => r.mc === mc);
        const runHrs = fundRows.reduce((s, r) => s + (r.run_hrs || 0), 0);
        const fund = fundRows.reduce((s, r) => s + (r.total_fund || 0), 0);
        const spend = consRows.reduce((s, r) => s + (r.total_consumption || 0), 0);
        return { mc, custNo: FLEET_MAP[mc]?.cust_no || '—', eq: 'DUMPER • HD785-7', runHrs, fund, spend, other: 0, variance: fund - spend };
      });

      const allVar = dumpers.reduce((acc, mc) => {
        const f = DATA.slab5AllDumper.filter(r => r.mc === mc).reduce((s, r) => s + (r.total_fund || 0), 0);
        const c = DATA.capConsumptionSlab5.filter(r => r.mc === mc).reduce((s, r) => s + (r.total_consumption || 0), 0);
        return acc + (f - c);
      }, 0);
      document.getElementById('fleetKpiSlab5Var').textContent = fmtCurrency(allVar);
      renderFleetBenchmarkVisuals(ctx, summary);
      return;
    }

    // Default: All Fleet Units Reconciliation (strictly reflects active Equipment / M/C Sl. No. / Year / Slab filters!)
    const yrNote = state.year === 'ALL' ? 'Oct 2015 – Oct 2026' : state.year;
    const slNote = state.slab === 'ALL' ? 'All Slabs' : state.slab;
    const scopeNote = state.mc !== 'ALL'
      ? `${state.mc} (${FLEET_MAP[state.mc]?.cust_no || ''})`
      : (state.slab5Dumper === 'ALL' ? 'All 13 Units' : state.slab5Dumper);
    if (titleEl) titleEl.textContent = `KIM Fleet Reconciliation Benchmark — ${scopeNote} (${yrNote} • ${slNote})`;
    if (subEl) subEl.textContent = 'Allocated CAP Fund vs. Actual FMC Cap Consumption, Non-Cap & GET Spend (click any row or bar to focus that unit)';
    if (kpiLblEl) kpiLblEl.textContent = state.mc !== 'ALL'
      ? `${state.mc} Net CAP Balance`
      : (state.slab5Dumper === 'ALL' ? 'Full Fleet Net CAP Balance' : `${state.slab5Dumper} Net CAP Balance`);

    const fleetList = (DATA.fleetMeta || []).filter(m => {
      if (state.mc !== 'ALL' && m.mc !== state.mc) return false;
      if (state.slab5Dumper !== 'ALL' && m.equipment !== state.slab5Dumper) return false;
      return true;
    });

    const ywBase = DATA.yearwiseCapValue.filter(r =>
      (state.year === 'ALL' || r.year === state.year) &&
      (state.slab === 'ALL' || r.slab === state.slab)
    );
    const ccBase = DATA.capConsumption.filter(r =>
      (state.year === 'ALL' || r.year === state.year) &&
      (state.slab === 'ALL' || r.slab === state.slab)
    );

    const summary = fleetList.map(m => {
      const fRows = ywBase.filter(r => r.mc === m.mc);
      const cRows = ccBase.filter(r => r.mc === m.mc);
      const runHrs = fRows.reduce((s, r) => s + (r.run_hrs || 0), 0);
      const fund = fRows.reduce((s, r) => s + (r.cap_value || 0), 0);
      const spend = cRows.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + (r.total_consumption || 0), 0);
      const other = cRows.filter(r => r.category !== 'Cap Consumption').reduce((s, r) => s + (r.total_consumption || 0), 0);
      return {
        mc: m.mc,
        custNo: m.cust_no || '—',
        eq: `${m.equipment} • ${m.model}`,
        runHrs,
        fund,
        spend,
        other,
        variance: fund - spend
      };
    });

    const totalNet = summary.reduce((s, r) => s + r.variance, 0);
    document.getElementById('fleetKpiSlab5Var').textContent = fmtCurrency(totalNet);
    renderFleetBenchmarkVisuals(ctx, summary);
  }

  function renderFleetBenchmarkVisuals(ctx, summary) {
    if (ctx) {
      if (charts.slab5Fleet) charts.slab5Fleet.destroy();
      const datasets = [
        { label: 'CAP Fund (Budget)', data: summary.map(s => s.fund), backgroundColor: '#10b981', borderRadius: 5, barPercentage: 0.72 },
        { label: 'FMC Spend (Cap)', data: summary.map(s => s.spend), backgroundColor: '#1d6ff2', borderRadius: 5, barPercentage: 0.72 }
      ];
      if (summary.some(s => s.other > 0)) {
        datasets.push({ label: 'Non-Cap + GET', data: summary.map(s => s.other), backgroundColor: '#f59e0b', borderRadius: 5, barPercentage: 0.72 });
      }
      charts.slab5Fleet = new Chart(ctx, {
        type: 'bar',
        data: {
          labels: summary.map(s => s.mc),
          datasets
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onClick: (_, els) => {
            if (els && els.length > 0) {
              window.__focusFleetUnit(summary[els[0].index].mc);
            }
          },
          plugins: {
            legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 11 } } },
            tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${fmtCurrency(c.raw)} (₹${fmtIndianExact(c.raw)})` } }
          },
          scales: {
            y: { border: { display: false }, ticks: { callback: (v) => fmtCurrency(v), font: { size: 10.5 } }, grid: { color: gridColor() } },
            x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 10.5, weight: '600' } } }
          }
        }
      });
    }

    let totHrs = 0, totFund = 0, totSpend = 0, totOther = 0;
    document.getElementById('tbodySlab5Summary').innerHTML = summary.map(s => {
      totHrs += s.runHrs; totFund += s.fund; totSpend += s.spend; totOther += s.other;
      return `
        <tr class="clickable" onclick="window.__focusFleetUnit('${s.mc}')">
          <td><strong>${escHtml(s.mc)}</strong></td>
          <td style="font-size:11.5px; color:var(--text-secondary);">${escHtml(s.custNo || '—')}</td>
          <td style="font-size:11.5px; color:var(--text-secondary);">${escHtml(s.eq)}</td>
          <td class="num">${fmtNumber(s.runHrs)}</td>
          <td class="num">₹${fmtIndianExact(s.fund)}</td>
          <td class="num"><strong>₹${fmtIndianExact(s.spend)}</strong></td>
          <td class="num">₹${fmtIndianExact(s.other)}</td>
          <td class="num"><span class="badge ${s.variance >= 0 ? 'badge-green' : 'badge-red'}">${fmtCurrency(s.variance)}</span></td>
        </tr>
      `;
    }).join('');

    const totVar = totFund - totSpend;
    document.getElementById('tfootSlab5Summary').innerHTML = `
      <tr>
        <td>Total</td>
        <td>—</td>
        <td>${summary.length} Unit(s)</td>
        <td class="num">${fmtNumber(totHrs)}</td>
        <td class="num">₹${fmtIndianExact(totFund)}</td>
        <td class="num">₹${fmtIndianExact(totSpend)}</td>
        <td class="num">₹${fmtIndianExact(totOther)}</td>
        <td class="num"><span class="badge ${totVar >= 0 ? 'badge-green' : 'badge-red'}">${fmtCurrency(totVar)}</span></td>
      </tr>
    `;
  }

  window.__focusFleetUnit = function (mc) {
    if (!FLEET_MAP[mc]) return;
    state.equipment = FLEET_MAP[mc].equipment;
    state.model = FLEET_MAP[mc].model;
    const eqEl = document.getElementById('slicerEquipment');
    if (eqEl) eqEl.value = state.equipment;
    const modEl = document.getElementById('slicerModel');
    if (modEl) modEl.value = state.model;
    state.mc = mc;
    populateMcSlicer();
    populateDependentSlicers();
    syncCrossTabEquipmentContext();
    renderDashboard();
  };

  // Way Forward Prediction Calculator
  function syncForecastDefaultsForUnit(mc) {
    const meta = FLEET_MAP[mc];
    if (!meta) return;
    const mcYw = DATA.yearwiseCapValue.filter(r => r.mc === mc);
    const mcCc = DATA.capConsumption.filter(r => r.mc === mc && r.category === 'Cap Consumption');
    const latest = mcYw[mcYw.length - 1];
    const totFund = mcYw.reduce((s, r) => s + (r.cap_value || 0), 0);
    const totCap = mcCc.reduce((s, r) => s + (r.total_consumption || 0), 0);
    const burn = totFund > 0 ? ((totCap / totFund) * 100) : 100;

    // Dynamically build HMR Slab Rate Presets for this unit's actual model & slabs
    const presetEl = document.getElementById('predSlabPreset');
    if (presetEl) {
      const modelRows = DATA.yearwiseCapValue.filter(r => r.model === meta.model);
      const bySlab = new Map();
      modelRows.forEach(r => {
        if (!r.slab) return;
        // Keep latest rate & parity observed in each slab for this model
        bySlab.set(r.slab, {
          slab: r.slab,
          hmr: r.hmr_interval,
          rate: r.cost_hr_num || 0,
          parity: Number(r.parity || 2.09).toFixed(2),
          step: meta.slab_step
        });
      });
      const presets = [...bySlab.values()].sort((a, b) => slabSortKey(a.slab) - slabSortKey(b.slab));
      if (presets.length) {
        const latestSlabKey = latest ? latest.slab : presets[presets.length - 1].slab;
        presetEl.innerHTML = presets.map(p => {
          const val = `${p.rate}|${p.parity}|${p.step}`;
          const sel = p.slab === latestSlabKey ? ' selected' : '';
          return `<option value="${val}"${sel}>${meta.model} ${p.slab} (${p.hmr} HMR) • ₹${fmtNumber(p.rate)}/Hr</option>`;
        }).join('');
      }
    }

    const runEl = document.getElementById('predRunHrs');
    const costEl = document.getElementById('predCostHr');
    const parEl = document.getElementById('predParity');
    const burnEl = document.getElementById('predBurnRatio');

    if (runEl) runEl.value = meta.slab_step;
    if (costEl && latest) costEl.value = latest.cost_hr_num || 1329;
    if (parEl && latest) parEl.value = Number(latest.parity || 2.09).toFixed(2);
    if (burnEl) burnEl.value = burn.toFixed(2);
  }

  function runPredictionCalculator() {
    const selectedMc = document.getElementById('predDumper')?.value || 'N10706';
    const runHrs = parseFloat(document.getElementById('predRunHrs')?.value) || 5000;
    const costHr = parseFloat(document.getElementById('predCostHr')?.value) || 2251;
    const parity = parseFloat(document.getElementById('predParity')?.value) || 2.09;
    const burnRatio = parseFloat(document.getElementById('predBurnRatio')?.value) || 100;

    const projCapVal = runHrs * costHr * parity;
    const projCons = projCapVal * (burnRatio / 100);
    const projVar = projCapVal - projCons;

    document.getElementById('predOutCapVal').textContent = fmtCurrency(projCapVal);
    document.getElementById('predOutCapFormula').textContent = `${fmtNumber(runHrs)} Hrs × ₹${fmtNumber(costHr)} × ${parity.toFixed(2)}`;

    document.getElementById('predOutCons').textContent = fmtCurrency(projCons);
    document.getElementById('predOutConsFormula').textContent = `At ${burnRatio.toFixed(2)}% Burn Ratio (${selectedMc})`;

    const varEl = document.getElementById('predOutVariance');
    varEl.textContent = fmtCurrency(projVar);
    varEl.style.color = projVar >= 0 ? 'var(--accent-green-text)' : 'var(--accent-coral-text)';
    document.getElementById('predOutRec').textContent = projVar >= 0 ? 'Projected Budget Surplus' : 'Recommended Contingency Buffer';

    const byMat = {};
    const unitRows = DATA.capConsumption.filter(r => r.mc === selectedMc && r.category === 'Cap Consumption');
    const sourceRows = unitRows.length ? unitRows : DATA.capConsumption;

    sourceRows.forEach(r => {
      if (!byMat[r.material]) {
        byMat[r.material] = { material: r.material, description: r.description, slab: r.slab, spend: 0, vmi: r.vmi_status };
      }
      byMat[r.material].spend += r.total_consumption;
      if (r.vmi_status !== null && r.vmi_status !== undefined) {
        byMat[r.material].vmi = byMat[r.material].vmi === null ? r.vmi_status : Math.min(byMat[r.material].vmi, r.vmi_status);
      }
    });

    const topSpares = Object.values(byMat).sort((a, b) => b.spend - a.spend).slice(0, 10);
    document.getElementById('tbodyPredRecommendations').innerHTML = topSpares.map(s => {
      const hasVmi = s.vmi !== null && s.vmi !== undefined;
      const vmiCell = hasVmi
        ? `<span class="badge ${s.vmi < 0 ? 'badge-red' : 'badge-green'}">${s.vmi}</span>`
        : `<span class="badge" style="background:var(--bg-subtle); color:var(--text-muted);">N/A</span>`;
      const actionCell = hasVmi && s.vmi < 0
        ? `<span class="badge badge-red">Reorder Now</span>`
        : `<span class="badge badge-amber">Pre-Book</span>`;
      return `
        <tr>
          <td><strong>${escHtml(s.material)}</strong></td>
          <td>${escHtml(s.description)}</td>
          <td><span class="badge badge-blue">${escHtml(s.slab)}</span></td>
          <td class="num"><strong>₹${fmtIndianExact(s.spend)}</strong></td>
          <td class="num">${vmiCell}</td>
          <td>${actionCell}</td>
        </tr>
      `;
    }).join('');
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    document.querySelectorAll('#workspaceNav .tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-view')));
    });

    // Left Filter Sidebar Collapse / Expand Toggle
    const appLayout = document.getElementById('appLayout');
    const sidebarToggleBtn = document.getElementById('btnToggleSidebar');
    if (sidebarToggleBtn && appLayout) {
      sidebarToggleBtn.classList.add('active');
      sidebarToggleBtn.addEventListener('click', () => {
        state.sidebarCollapsed = !state.sidebarCollapsed;
        appLayout.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
        sidebarToggleBtn.classList.toggle('active', !state.sidebarCollapsed);
        requestAnimationFrame(() => {
          Object.values(charts).forEach(ch => {
            if (ch && typeof ch.resize === 'function') ch.resize();
          });
          if (window.KIM_TREND_PLANNER) window.KIM_TREND_PLANNER.resizeCharts();
        });
      });
    }

    const orgDrawer = document.getElementById('orgFiltersDrawer');
    const orgToggleBtn = document.getElementById('btnToggleOrgFilters');
    orgToggleBtn.addEventListener('click', () => {
      const isOpen = orgDrawer.classList.toggle('open');
      orgToggleBtn.classList.toggle('active', isOpen);
    });

    document.getElementById('btnCurrencyFormat').addEventListener('click', () => {
      state.currencyMode = state.currencyMode === 'M' ? 'INR' : 'M';
      document.getElementById('currencyFormatLabel').textContent = state.currencyMode === 'M' ? 'Millions (M)' : '₹ Cr / Lakhs';
      renderDashboard();
    });

    document.getElementById('btnThemeToggle').addEventListener('click', () => {
      state.darkMode = !state.darkMode;
      document.body.classList.toggle('dark-mode', state.darkMode);
      document.getElementById('themeIcon').className = state.darkMode ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      renderDashboard();
    });

    document.getElementById('globalSearchInput').addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      state.vmiPage = 1;
      renderDashboard();
    });

    // Equipment slicer cascades bidirectionally into Model, M/C Sl. No., Year, Slab, Fleet Benchmark & CAP Forecast
    document.getElementById('slicerEquipment')?.addEventListener('change', (e) => {
      window.__selectEquipmentType(e.target.value);
    });

    // Model slicer cascades bidirectionally into Equipment Type, M/C Sl. No., Year, Slab & all tabs
    document.getElementById('slicerModel')?.addEventListener('change', (e) => {
      const mod = e.target.value;
      state.model = mod;
      if (mod === 'ALL') {
        state.equipment = 'ALL';
      } else {
        const match = (DATA.fleetMeta || []).find(m => m.model === mod);
        state.equipment = match ? match.equipment : 'ALL';
      }
      const eqEl = document.getElementById('slicerEquipment');
      if (eqEl) eqEl.value = state.equipment;
      state.mc = 'ALL';
      state.selectedSlabForUmc = 'ALL';
      state.vmiPage = 1;
      populateMcSlicer();
      populateDependentSlicers();
      syncCrossTabEquipmentContext();
      renderDashboard();
    });

    // M/C Sl. No. / Machine No. slicer cascades bidirectionally into Equipment Type, Model, Year, Slab & all tabs
    document.getElementById('slicerMC')?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (val === 'ALL_FLEET') {
        state.equipment = 'ALL';
        state.model = 'ALL';
        state.mc = 'ALL';
        const eqEl = document.getElementById('slicerEquipment');
        if (eqEl) eqEl.value = 'ALL';
        const modEl = document.getElementById('slicerModel');
        if (modEl) modEl.value = 'ALL';
        populateMcSlicer();
      } else if (val !== 'ALL' && FLEET_MAP[val]) {
        state.mc = val;
        state.equipment = FLEET_MAP[val].equipment;
        state.model = FLEET_MAP[val].model;
        const eqEl = document.getElementById('slicerEquipment');
        if (eqEl) eqEl.value = state.equipment;
        const modEl = document.getElementById('slicerModel');
        if (modEl) modEl.value = state.model;
        populateMcSlicer();
      } else {
        state.mc = 'ALL';
      }
      state.selectedSlabForUmc = 'ALL';
      state.vmiPage = 1;
      populateDependentSlicers();
      syncCrossTabEquipmentContext();
      renderDashboard();
    });

    const bindSlicer = (id, key) => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        state[key] = e.target.value;
        state.selectedSlabForUmc = 'ALL';
        state.vmiPage = 1;
        renderDashboard();
      });
    };
    document.getElementById('slicerFleetCohort')?.addEventListener('change', (e) => {
      state.fleetCohort = e.target.value;
      state.mc = 'ALL';
      state.selectedSlabForUmc = 'ALL';
      state.vmiPage = 1;
      populateEquipmentSlicer();
      populateMcSlicer();
      populateDependentSlicers();
      syncCrossTabEquipmentContext();
      renderDashboard();
    });

    bindSlicer('slicerDivision', 'division');
    bindSlicer('slicerDepartment', 'department');
    bindSlicer('slicerSection', 'section');
    bindSlicer('slicerYear', 'year');
    bindSlicer('slicerSlab', 'slab');
    bindSlicer('slicerCategory', 'category');
    bindSlicer('slicerSubCategory', 'subCategory');

    // Reset Filters
    document.getElementById('btnResetFilters').addEventListener('click', () => {
      Object.assign(state, {
        fleetCohort: 'ALL', division: 'ALL', department: 'ALL', section: 'ALL', equipment: 'ALL',
        model: 'ALL', mc: 'ALL', year: 'ALL', slab: 'ALL', category: 'ALL', subCategory: 'ALL',
        selectedSlabForUmc: 'ALL', searchQuery: '', vmiPage: 1
      });
      document.getElementById('globalSearchInput').value = '';
      ['slicerFleetCohort', 'slicerDivision', 'slicerDepartment', 'slicerSection', 'slicerEquipment', 'slicerModel', 'slicerYear', 'slicerSlab', 'slicerCategory', 'slicerSubCategory']
        .forEach(id => { const el = document.getElementById(id); if (el) el.value = 'ALL'; });
      populateEquipmentSlicer();
      populateMcSlicer();
      populateDependentSlicers();
      syncCrossTabEquipmentContext();
      renderDashboard();
    });

    // Segmented Helper
    const bindSegmented = (containerId, attr, cb) => {
      const container = document.getElementById(containerId);
      if (!container) return;
      container.querySelectorAll('.seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          container.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          cb(btn.getAttribute(attr));
        });
      });
    };

    bindSegmented('trendModePills', 'data-mode', (val) => {
      state.trendMode = val;
      const d = getFilteredData();
      renderReconciliationSpline(d.yw, d.cc);
    });

    bindSegmented('capValBreakPills', 'data-cvmode', (val) => {
      state.capValBreakMode = val || 'fleet';
      const d = getFilteredData();
      const totCapVal = d.yw.reduce((s, r) => s + (r.cap_value || 0), 0);
      renderCapValueBreakdownDonut(d.yw, totCapVal);
    });

    bindSegmented('slabCompModePills', 'data-compmode', (val) => {
      state.slabCompMode = val;
      const d = getFilteredData();
      renderSlabCapComparison(d.yw, d.cc);
    });

    bindSegmented('unitCompMetricPills', 'data-umetric', (val) => {
      state.unitCompMetric = val;
      const d = getFilteredData();
      renderUnitComparisonAndSlabTrends(d.yw, d.cc);
    });

    bindSegmented('unitSlabTrendPills', 'data-utrend', (val) => {
      state.unitSlabTrendMetric = val;
      const d = getFilteredData();
      renderUnitComparisonAndSlabTrends(d.yw, d.cc);
    });

    bindSegmented('unitMatrixModePills', 'data-umode', (val) => {
      state.unitMatrixMode = val;
      const d = getFilteredData();
      renderUnitComparisonAndSlabTrends(d.yw, d.cc);
    });

    bindSegmented('slabChartPills', 'data-type', (val) => {
      state.slabChartType = val;
      const d = getFilteredData();
      renderSlabColumns(d.yw, d.cc);
    });

    // Slab & Year Internal Sub-Tabs (Slab Analysis vs. Year-wise CAP Calculation)
    document.querySelectorAll('#sySubTabs .fc-subtab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.sySubTab = btn.getAttribute('data-sysub') || 'slabs';
        document.querySelectorAll('#sySubTabs .fc-subtab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('#view-analytics .fc-subpanel').forEach(p =>
          p.classList.toggle('active', p.id === `sySub-${state.sySubTab}`)
        );
        if (state.sySubTab === 'slabs') {
          requestAnimationFrame(() => {
            if (charts.slabCols) charts.slabCols.resize();
            if (charts.slabHoriz) charts.slabHoriz.resize();
            if (charts.slabDonut) charts.slabDonut.resize();
            if (charts.analyticsSlabSubCat) charts.analyticsSlabSubCat.resize();
            if (charts.syHmrLifeBench) charts.syHmrLifeBench.resize();
          });
        }
      });
    });

    // Toggle Slab-wise CAP & Net Value Calculation Table beside full-width Section 1 bar graph
    const btnToggleSlabCalc = document.getElementById('btnToggleSlabCalcTable');
    if (btnToggleSlabCalc) {
      btnToggleSlabCalc.addEventListener('click', () => {
        state.showSlabCalcTable = !state.showSlabCalcTable;
        const gridEl = document.getElementById('sySlabTopGrid');
        const wrapEl = document.getElementById('wrapSlabCalcTop');
        if (gridEl) {
          gridEl.classList.toggle('sy-top-split', state.showSlabCalcTable);
          gridEl.classList.toggle('sy-top-full', !state.showSlabCalcTable);
        }
        if (wrapEl) wrapEl.style.display = state.showSlabCalcTable ? '' : 'none';
        btnToggleSlabCalc.classList.toggle('active', state.showSlabCalcTable);
        const spanEl = btnToggleSlabCalc.querySelector('span');
        if (spanEl) spanEl.textContent = state.showSlabCalcTable ? 'Hide Table' : 'Calculation Table';
        requestAnimationFrame(() => {
          if (charts.slabCols) charts.slabCols.resize();
        });
      });
    }

    // Toggle Slab-wise HMR Interval Matrix & Material Life Benchmarking inside Section 2
    const toggleSyHmrMatrix = (forceOpen = null) => {
      state.showHmrMatrix = forceOpen !== null ? forceOpen : !state.showHmrMatrix;
      const cardEl = document.getElementById('cardSyHmrMatrix');
      const btnEl = document.getElementById('btnToggleHmrMatrix');
      if (cardEl) cardEl.style.display = state.showHmrMatrix ? '' : 'none';
      if (btnEl) btnEl.classList.toggle('active', state.showHmrMatrix);
      if (state.showHmrMatrix) {
        const d = getFilteredData();
        renderSlabHmrTableAndUmc(d.yw, d.cc);
        requestAnimationFrame(() => {
          if (charts.syHmrLifeBench) charts.syHmrLifeBench.resize();
        });
      }
    };
    document.getElementById('btnToggleHmrMatrix')?.addEventListener('click', () => toggleSyHmrMatrix());
    document.getElementById('btnCloseSyHmrMatrix')?.addEventListener('click', () => toggleSyHmrMatrix(false));

    document.getElementById('syHmrMatSearch')?.addEventListener('input', (e) => {
      state.syHmrSearch = e.target.value;
      if (!state.syHmrSearch.trim()) state.syHmrSelectedMaterial = null;
      renderSyHmrMaterialLife(getFilteredData().cc);
    });

    bindSegmented('syHmrUnitPills', 'data-syhu', (val) => {
      state.syHmrUnit = val || 'days';
      renderSyHmrMaterialLife(getFilteredData().cc);
    });

    document.getElementById('btnSyHmrBackAll')?.addEventListener('click', () => {
      state.syHmrSelectedMaterial = null;
      renderSyHmrMaterialLife(getFilteredData().cc);
    });

    bindSegmented('areaChartPills', 'data-metric', (val) => {
      state.areaMetric = val;
      renderSmrArea(getFilteredData().yw);
    });

    bindSegmented('yearTableModePills', 'data-view', (val) => {
      state.yearTableMode = val;
      const d = getFilteredData();
      renderYearwiseTable(d.yw, d.cc);
    });

    bindSegmented('slabSubVizPills', 'data-subviz', (val) => {
      state.slabSubViz = val;
      document.getElementById('wrapSlabBar').style.display = val === 'bar' ? '' : 'none';
      document.getElementById('wrapSlabDonut').style.display = val === 'donut' ? '' : 'none';
      requestAnimationFrame(() => {
        if (val === 'bar' && charts.slabHoriz) charts.slabHoriz.resize();
        if (val === 'donut' && charts.slabDonut) charts.slabDonut.resize();
      });
    });

    bindSegmented('decompRightModePills', 'data-tree', (val) => {
      state.tree2Mode = val;
      state.tree2SelectedL1 = null;
      state.tree2SelectedL2 = null;
      const d = getFilteredData();
      renderSidebarAndDecompTrees(d.yw, d.cc);
    });

    bindSegmented('fleetSubTabPills', 'data-sub', (val) => {
      state.fleetSubView = val;
      document.getElementById('cardVmiSection').style.display = (val === 'both' || val === 'vmi') ? '' : 'none';
      document.getElementById('cardSlab5Section').style.display = (val === 'both' || val === 'slab5') ? '' : 'none';
      if ((val === 'both' || val === 'slab5') && charts.slab5Fleet) {
        requestAnimationFrame(() => charts.slab5Fleet.resize());
      }
    });

    bindSegmented('fleetBenchModePills', 'data-bench', (val) => {
      state.fleetBenchMode = val;
      populateFleetBenchmarkFilter();
      renderSlab5FleetSection();
    });

    bindSegmented('vmiStatusPills', 'data-vmi', (val) => {
      state.vmiStatusFilter = val;
      state.vmiPage = 1;
      renderVmiExplorer(getFilteredData().cc);
    });

    document.getElementById('decompSearchInput').addEventListener('input', (e) => {
      state.decompSearch = e.target.value;
      const d = getFilteredData();
      renderSidebarAndDecompTrees(d.yw, d.cc);
    });

    document.getElementById('vmiTableSearch').addEventListener('input', (e) => {
      state.vmiSearch = e.target.value;
      state.vmiPage = 1;
      renderVmiExplorer(getFilteredData().cc);
    });

    document.getElementById('btnVmiPrev').addEventListener('click', () => {
      if (state.vmiPage > 1) { state.vmiPage--; renderVmiExplorer(getFilteredData().cc); }
    });
    document.getElementById('btnVmiNext').addEventListener('click', () => {
      state.vmiPage++;
      renderVmiExplorer(getFilteredData().cc);
    });

    document.getElementById('slab5DumperFilter').addEventListener('change', (e) => {
      state.slab5Dumper = e.target.value;
      if (state.fleetBenchMode === 'all_fleet') {
        window.__selectEquipmentType(e.target.value);
      } else {
        renderSlab5FleetSection();
      }
    });

    // Forecast Calculator
    document.getElementById('predDumper')?.addEventListener('change', (e) => {
      syncForecastDefaultsForUnit(e.target.value);
      runPredictionCalculator();
    });

    document.getElementById('predSlabPreset').addEventListener('change', (e) => {
      const parts = e.target.value.split('|');
      document.getElementById('predCostHr').value = parts[0];
      document.getElementById('predParity').value = parts[1];
      if (parts[2]) document.getElementById('predRunHrs').value = parts[2];
      runPredictionCalculator();
    });

    ['predRunHrs', 'predCostHr', 'predParity', 'predBurnRatio'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', runPredictionCalculator);
    });
    document.getElementById('btnRunPrediction').addEventListener('click', runPredictionCalculator);
    document.getElementById('btnResetForecast').addEventListener('click', () => {
      const predEl = document.getElementById('predDumper');
      if (predEl) syncForecastDefaultsForUnit(predEl.value);
      runPredictionCalculator();
    });

    // Export CSV
    document.getElementById('btnExportCsv').addEventListener('click', () => {
      const { cc } = getFilteredData();
      const headers = ['M/C SLNO', 'Equipment', 'Model', 'SLAB', 'YEAR', 'HMR Interval', 'Invoice Date', 'Material', 'Product Description', 'Category', 'QTY', 'Total Consumption', 'Availability', 'VMI Stock Status'];
      const csvRows = [
        headers.join(','),
        ...cc.map(r => [
          `"${r.mc}"`, `"${r.equipment}"`, `"${r.model}"`, `"${r.slab}"`, `"${r.year}"`, `"${r.hmr_interval}"`,
          `"${r.inv_date || ''}"`, `"${r.material}"`, `"${(r.description || '').replace(/"/g, '""')}"`, `"${r.category}"`,
          r.qty, r.total_consumption, r.availability ?? '', r.vmi_status ?? ''
        ].join(','))
      ];
      const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TataSteel_KIM_Reconciliation_${state.equipment}_${state.mc}_${state.slab}.csv`;
      a.click();
    });
  }

  // Public bridge for KIM AI Copilot (read live state & apply filters/views)
  window.__KIM_DASHBOARD_API = {
    getState: () => ({
      fleetCohort: state.fleetCohort,
      equipment: state.equipment,
      model: state.model,
      mc: state.mc,
      year: state.year,
      slab: state.slab,
      category: state.category,
      subCategory: state.subCategory,
      currencyMode: state.currencyMode,
      darkMode: state.darkMode,
      activeView: state.activeView
    }),
    switchView: (viewId) => switchView(viewId),
    applyFilter: (payload = {}) => {
      if (payload.mc && FLEET_MAP[payload.mc]) {
        window.__focusFleetUnit(payload.mc);
      } else if (payload.equipment) {
        window.__selectEquipmentType(payload.equipment);
      }
      if (payload.year) {
        state.year = payload.year;
        const yrEl = document.getElementById('slicerYear');
        if (yrEl) yrEl.value = payload.year;
        renderDashboard();
      }
      if (payload.slab) {
        state.slab = payload.slab;
        const slEl = document.getElementById('slicerSlab');
        if (slEl) slEl.value = payload.slab;
        renderDashboard();
      }
      if (payload.category) {
        state.category = payload.category;
        const cEl = document.getElementById('slicerCategory');
        if (cEl) cEl.value = payload.category;
        renderDashboard();
      }
      if (payload.view) switchView(payload.view);
    }
  };

  function syncHeaderHeightVar() {
    const hdr = document.querySelector('.app-header');
    if (hdr) document.documentElement.style.setProperty('--header-h', `${hdr.offsetHeight}px`);
  }

  window.addEventListener('DOMContentLoaded', () => {
    initSlicers();
    bindEvents();
    document.getElementById('btnTabBack')?.addEventListener('click', () => {
      if (viewHistoryIdx > 0) {
        viewHistoryIdx -= 1;
        switchView(viewHistory[viewHistoryIdx], true);
      }
    });
    document.getElementById('btnTabForward')?.addEventListener('click', () => {
      if (viewHistoryIdx < viewHistory.length - 1) {
        viewHistoryIdx += 1;
        switchView(viewHistory[viewHistoryIdx], true);
      }
    });
    syncTabHistoryButtons();
    renderDashboard();
    syncHeaderHeightVar();
    window.addEventListener('resize', syncHeaderHeightVar);
  });
})();
