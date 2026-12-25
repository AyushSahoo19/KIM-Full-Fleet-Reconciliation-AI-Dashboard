// ============================================================================
// KIM MATERIAL LIFE TRACKING (HMR & DAYS) & VMI REPLACEMENT PLANNER v2.0
// - 12 Mechanical Material Categories (Filters, GET, Tyres/Rims, Hydraulics, etc.)
// - Equipment-Wise & Serial-Number-Wise Avg Life Graph + Table (Fleet/Dumper/Dozer/Loader)
// - Category-Wise Avg Life Graph + Clickable Summary Table
// - Individual Material Life Graph by M/C Serial Number vs. Fleet & Category Avg
// - Rich Avg Life Band + Custom Min/Max Range (Days or HMR) Filters + CSV Export
// ============================================================================

(function () {
  const mlState = {
    initialized: false,
    currencyMode: 'M',
    darkMode: false,
    dashCohort: 'ALL',
    dashEquipment: 'ALL',
    dashMc: 'ALL',
    dashCategory: 'ALL',
    dashSubCategory: 'ALL',
    // Tab-local filters
    lifeUnit: 'days',          // 'days' | 'hmr'
    matCategory: 'ALL',        // 12 mechanical material categories
    materialPick: 'ALL',       // specific UMC selected in dropdown
    lifeBand: 'ALL',           // 'ALL' | 'lt90' | '90_180' | '180_365' | '365_730' | 'gt730'
    minLife: null,
    maxLife: null,
    statusFilter: 'ALL',       // 'ALL' | 'overdue' | 'due_30' | 'due_90' | 'healthy' | 'dormant'
    basisFilter: 'REPEAT',     // 'ALL' | 'REPEAT' | 'EXACT'
    equipView: 'fleet',        // 'fleet' | 'DUMPER' | 'TRACK DOZER' | 'WHEEL LOADER' | 'units'
    catSortMode: 'avglife',    // 'avglife' | 'spend'
    drillChartMode: 'life',    // 'life' | 'elapsed'
    searchQuery: '',
    selectedMaterial: null,
    lastExportRows: [],
    // Material-Wise Fleet Avg Hours / Days Bar Graph + Side Table state
    mfUnit: 'hmr',             // 'hmr' | 'days'
    mfMode: 'single',          // 'single' | 'compare' | 'cohort'
    mfOrient: 'vertical',      // 'vertical' | 'horizontal'
    mfFleet: 'ALL',            // 'ALL' | 'DUMPER' | 'TRACK DOZER' | ...
    mfCohort: 'ALL',           // 'ALL' | 'Old Fleet' | 'New Fleet'
    mfCat: 'ALL',              // 12 material categories
    mfHmrBand: 'ALL',          // 'ALL' | 'lt500' | '500_1500' | '1500_3000' | '3000_6000' | 'gt6000'
    mfMinHmr: null,
    mfMaxHmr: null,
    mfDayBand: 'ALL',          // 'ALL' | 'lt60' | '60_180' | '180_365' | '365_730' | 'gt730'
    mfMinDays: null,
    mfMaxDays: null,
    mfSort: 'hmr_desc',        // 'hmr_desc' | 'hmr_asc' | 'spend_desc' | 'units_desc'
    mfLimit: 15,
    mfSearch: '',
    mfLastRows: [],
    // Slide-Over Category Deep-Dive Side Panel state
    cdOpen: false,
    cdCategory: null,
    cdUnit: 'days',            // 'days' | 'hmr'
    cdChartMode: 'materials',  // 'materials' | 'fleets'
    cdOrient: 'vertical',      // 'vertical' | 'horizontal'
    cdFleet: 'ALL',
    cdCohort: 'ALL',
    cdBasis: 'ALL',            // 'ALL' | 'REPEAT' | 'EXACT'
    cdStatus: 'ALL',
    cdDayBand: 'ALL',
    cdMinDays: null,
    cdMaxDays: null,
    cdHmrBand: 'ALL',
    cdMinHmr: null,
    cdMaxHmr: null,
    cdSort: 'life_desc',
    cdBarLimit: 20,
    cdSearch: '',
    cdSelectedMat: null,
    cdLastRows: [],
    lastAllRaw: [],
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
    if (mlState.currencyMode === 'INR') {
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
    return mlState.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  }

  function getLifeVal(item) {
    return mlState.lifeUnit === 'hmr' ? (Number(item.avg_life_hmr) || 0) : (Number(item.avg_life_days) || 0);
  }

  function unitSuffix() {
    return mlState.lifeUnit === 'hmr' ? 'HMR' : 'Days';
  }

  function matchesLifeBand(item) {
    const d = Number(item.avg_life_days) || 0;
    const h = Number(item.avg_life_hmr) || 0;
    const isHmr = mlState.lifeUnit === 'hmr';
    const v = isHmr ? h : d;

    if (mlState.lifeBand === 'lt90') {
      if (isHmr ? h >= 800 : d >= 90) return false;
    } else if (mlState.lifeBand === '90_180') {
      if (isHmr ? (h < 800 || h >= 1800) : (d < 90 || d >= 180)) return false;
    } else if (mlState.lifeBand === '180_365') {
      if (isHmr ? (h < 1800 || h >= 3500) : (d < 180 || d >= 365)) return false;
    } else if (mlState.lifeBand === '365_730') {
      if (isHmr ? (h < 3500 || h >= 7000) : (d < 365 || d >= 730)) return false;
    } else if (mlState.lifeBand === 'gt730') {
      if (isHmr ? h < 7000 : d < 730) return false;
    }

    if (mlState.minLife !== null && !Number.isNaN(mlState.minLife) && v < mlState.minLife) return false;
    if (mlState.maxLife !== null && !Number.isNaN(mlState.maxLife) && v > mlState.maxLife) return false;
    return true;
  }

  function computeScopedMaterials(ignoreMatCategory = false) {
    const data = getData();
    const all = data.materialLife || [];

    const scoped = [];
    all.forEach(item => {
      if (mlState.dashCategory !== 'ALL' && item.category !== mlState.dashCategory) return;
      if (mlState.dashSubCategory !== 'ALL' && item.sub_category !== mlState.dashSubCategory) return;
      if (!ignoreMatCategory && mlState.matCategory !== 'ALL' && item.material_category !== mlState.matCategory) return;

      const matchedMachines = (item.machines || []).filter(m => {
        if (mlState.dashCohort !== 'ALL' && m.cohort !== mlState.dashCohort) return false;
        if (mlState.dashEquipment !== 'ALL' && m.equipment !== mlState.dashEquipment) return false;
        if (mlState.dashMc !== 'ALL' && m.mc !== mlState.dashMc) return false;
        return true;
      });
      if (!matchedMachines.length) return;

      let overdue = 0, due30 = 0, due90 = 0, healthy = 0, dormant = 0;
      const nonDormant = matchedMachines.filter(m => m.status !== 'dormant');
      const poolForWorst = nonDormant.length ? nonDormant : matchedMachines;
      let worst = poolForWorst[0];

      matchedMachines.forEach(m => {
        if (m.status === 'overdue') overdue++;
        else if (m.status === 'due_30') due30++;
        else if (m.status === 'due_90') due90++;
        else if (m.status === 'dormant') dormant++;
        else healthy++;
      });
      poolForWorst.forEach(m => {
        if (m.est_days_left < worst.est_days_left) worst = m;
      });

      const overallStatus = overdue > 0 ? 'overdue'
        : (due30 > 0 ? 'due_30'
          : (due90 > 0 ? 'due_90'
            : (healthy > 0 ? 'healthy' : 'dormant')));

      const urgentUnits = overdue + due30;
      const qtyPer = item.avg_qty_per_replace || 1;
      const demand30 = urgentUnits * qtyPer;
      const demand90 = (urgentUnits + due90) * qtyPer;
      const vmi = item.vmi_avail;

      let reorderQty = 0;
      let vmiAction = 'IN STOCK';
      if (overallStatus === 'dormant') {
        reorderQty = 0;
        vmiAction = 'DORMANT';
      } else if (vmi === null || vmi === undefined) {
        reorderQty = demand30;
        vmiAction = demand30 > 0 ? 'VERIFY & ORDER' : 'VERIFY STOCK';
      } else if (vmi < demand30) {
        reorderQty = Math.max(1, Math.ceil(demand30 - vmi));
        vmiAction = 'ORDER NOW';
      } else if (vmi < demand90) {
        reorderQty = Math.max(0, Math.ceil(demand90 - vmi));
        vmiAction = 'PLAN REORDER';
      }

      scoped.push({
        ...item,
        _machines: matchedMachines,
        _overdue: overdue,
        _due30: due30,
        _due90: due90,
        _healthy: healthy,
        _dormant: dormant,
        _worstMc: worst.mc,
        _worstCohort: worst.cohort,
        _minDaysLeft: worst.est_days_left,
        _maxElapsedPct: worst.elapsed_pct,
        _overallStatus: overallStatus,
        _demand30: demand30,
        _reorderQty: reorderQty,
        _reorderCost: reorderQty * (item.unit_rate || 0),
        _vmiAction: vmiAction
      });
    });

    return scoped;
  }

  function applyBasisAndLifeFilters(list) {
    return list.filter(r => {
      if (mlState.basisFilter === 'EXACT' && r.life_basis !== 'Exact HMR') return false;
      if (mlState.basisFilter === 'REPEAT' && r.intervals_count < 1) return false;
      if (!matchesLifeBand(r)) return false;
      return true;
    });
  }

  function populateCategoryDropdown(allScoped) {
    const sel = document.getElementById('mlMatCategoryFilter');
    if (!sel) return;
    const counts = {};
    allScoped.forEach(r => {
      const c = r.material_category || 'General & Other Spares';
      counts[c] = (counts[c] || 0) + 1;
    });
    const cats = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    let html = `<option value="ALL">All Material Categories (${allScoped.length} UMCs)</option>`;
    cats.forEach(([c, n]) => {
      html += `<option value="${esc(c)}">${esc(c)} (${n})</option>`;
    });
    sel.innerHTML = html;
    if (mlState.matCategory !== 'ALL' && !counts[mlState.matCategory]) {
      mlState.matCategory = 'ALL';
    }
    sel.value = mlState.matCategory;
  }

  function populateMaterialDropdown(filteredItems) {
    const sel = document.getElementById('mlMaterialSelect');
    if (!sel) return;
    const top = filteredItems.slice().sort((a, b) => b.total_spend - a.total_spend).slice(0, 250);
    let html = `<option value="ALL">All Matching Materials (${filteredItems.length} UMCs)</option>`;
    top.forEach(r => {
      html += `<option value="${esc(r.material)}">${esc(r.material)} — ${esc(r.description.slice(0, 32))} (${Math.round(r.avg_life_days)}d)</option>`;
    });
    sel.innerHTML = html;
    if (mlState.materialPick !== 'ALL' && !filteredItems.some(r => r.material === mlState.materialPick)) {
      mlState.materialPick = 'ALL';
    }
    sel.value = mlState.materialPick;
  }

  function initControlsOnce() {
    if (mlState.initialized) return;
    mlState.initialized = true;

    document.querySelectorAll('#mlLifeUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.lifeUnit = btn.getAttribute('data-mlunit');
        document.querySelectorAll('#mlLifeUnitPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        const uLbl = document.getElementById('mlRangeUnitLbl');
        if (uLbl) uLbl.textContent = unitSuffix();
        renderMaterialLife();
      });
    });

    document.getElementById('mlMatCategoryFilter')?.addEventListener('change', (e) => {
      mlState.matCategory = e.target.value;
      mlState.materialPick = 'ALL';
      // If user picks Tyres, Rims & Wheels (which has First-Replace items), auto-switch basis to ALL so they see all tyre/wheel records immediately!
      if (mlState.matCategory === 'Tyres, Rims & Wheels' && mlState.basisFilter !== 'ALL') {
        mlState.basisFilter = 'ALL';
        const bSel = document.getElementById('mlBasisFilter');
        if (bSel) bSel.value = 'ALL';
      }
      renderMaterialLife();
    });

    document.getElementById('mlMaterialSelect')?.addEventListener('change', (e) => {
      mlState.materialPick = e.target.value;
      if (mlState.materialPick !== 'ALL') {
        mlState.selectedMaterial = mlState.materialPick;
      }
      renderMaterialLife();
    });

    document.getElementById('mlLifeBandFilter')?.addEventListener('change', (e) => {
      mlState.lifeBand = e.target.value;
      renderMaterialLife();
    });

    const bindRange = (id, key) => {
      document.getElementById(id)?.addEventListener('input', (e) => {
        const raw = e.target.value.trim();
        mlState[key] = raw === '' ? null : Number(raw);
        renderMaterialLife();
      });
    };
    bindRange('mlMinLife', 'minLife');
    bindRange('mlMaxLife', 'maxLife');

    document.getElementById('mlBasisFilter')?.addEventListener('change', (e) => {
      mlState.basisFilter = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlSearchInput')?.addEventListener('input', (e) => {
      mlState.searchQuery = e.target.value.trim().toLowerCase();
      renderMaterialLife();
    });

    document.getElementById('btnResetMlFilters')?.addEventListener('click', () => {
      mlState.matCategory = 'ALL';
      mlState.materialPick = 'ALL';
      mlState.lifeBand = 'ALL';
      mlState.minLife = null;
      mlState.maxLife = null;
      mlState.statusFilter = 'ALL';
      mlState.basisFilter = 'REPEAT';
      mlState.searchQuery = '';
      ['mlMatCategoryFilter', 'mlMaterialSelect', 'mlLifeBandFilter'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
      });
      const bEl = document.getElementById('mlBasisFilter');
      if (bEl) bEl.value = 'REPEAT';
      ['mlMinLife', 'mlMaxLife', 'mlSearchInput'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.querySelectorAll('#mlStatusPills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-mlst') === 'ALL'));
      renderMaterialLife();
    });

    document.querySelectorAll('#mlEquipViewPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.equipView = btn.getAttribute('data-mleqv');
        document.querySelectorAll('#mlEquipViewPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlChartLifeModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.catSortMode = btn.getAttribute('data-mlcm');
        document.querySelectorAll('#mlChartLifeModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlDrillChartModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.drillChartMode = btn.getAttribute('data-mldm');
        document.querySelectorAll('#mlDrillChartModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlStatusPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.statusFilter = btn.getAttribute('data-mlst');
        document.querySelectorAll('#mlStatusPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.getElementById('btnExportMaterialLifeCsv')?.addEventListener('click', () => {
      const headers = [
        'Material (UMC)', 'Product Description', 'Material Category', 'Spend Category', 'Spare Sub-Category',
        'Life Basis', 'Repeat Intervals', 'Avg Life (HMR)', 'Avg Hrs/Day', 'Avg Life (Days)',
        'Active Units', 'Overdue Units', 'Due <=30d Units', 'Dormant Units', 'Worst Machine', 'Min Days Left',
        'VMI Available', '30d Reorder Qty', 'Est Reorder Cost (INR)', 'VMI Action'
      ];
      const rows = mlState.lastExportRows.map(r => [
        r.material, r.description, r.material_category, r.category, r.sub_category,
        r.life_basis, r.intervals_count, r.avg_life_hmr, r.avg_daily_hrs, r.avg_life_days,
        r._machines.length, r._overdue, r._due30, r._dormant, r._worstMc, r._minDaysLeft,
        r.vmi_avail === null ? 'UNMAPPED' : r.vmi_avail, r._reorderQty, r._reorderCost.toFixed(2), r._vmiAction
      ]);
      const csv = [
        headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KIM_Material_Life_VMI_${mlState.matCategory.replace(/[^A-Za-z0-9]+/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    // ---- Material-Wise Fleet Avg Hours / Days Bar Graph Controls ----
    const setMfUnit = (u) => {
      mlState.mfUnit = u;
      document.querySelectorAll('#mlMfUnitPills .seg-btn').forEach(b =>
        b.classList.toggle('active', b.getAttribute('data-mlmfu') === u)
      );
    };

    document.querySelectorAll('#mlMfUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        setMfUnit(btn.getAttribute('data-mlmfu'));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlMfModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.mfMode = btn.getAttribute('data-mlmfm');
        document.querySelectorAll('#mlMfModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlMfOrientPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.mfOrient = btn.getAttribute('data-mlmfo');
        document.querySelectorAll('#mlMfOrientPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.getElementById('mlMfFleetFilter')?.addEventListener('change', (e) => {
      mlState.mfFleet = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlMfCohortFilter')?.addEventListener('change', (e) => {
      mlState.mfCohort = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlMfCatFilter')?.addEventListener('change', (e) => {
      mlState.mfCat = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlMfHmrBand')?.addEventListener('change', (e) => {
      mlState.mfHmrBand = e.target.value;
      if (mlState.mfHmrBand !== 'ALL') setMfUnit('hmr');
      renderMaterialLife();
    });

    document.getElementById('mlMfDayBand')?.addEventListener('change', (e) => {
      mlState.mfDayBand = e.target.value;
      if (mlState.mfDayBand !== 'ALL') setMfUnit('days');
      renderMaterialLife();
    });

    const bindMfRange = (id, key, autoUnit) => {
      document.getElementById(id)?.addEventListener('input', (e) => {
        const raw = e.target.value.trim();
        mlState[key] = raw === '' ? null : Number(raw);
        if (raw !== '' && autoUnit) setMfUnit(autoUnit);
        renderMaterialLife();
      });
    };
    bindMfRange('mlMfMinHmr', 'mfMinHmr', 'hmr');
    bindMfRange('mlMfMaxHmr', 'mfMaxHmr', 'hmr');
    bindMfRange('mlMfMinDays', 'mfMinDays', 'days');
    bindMfRange('mlMfMaxDays', 'mfMaxDays', 'days');

    document.getElementById('mlMfSort')?.addEventListener('change', (e) => {
      mlState.mfSort = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlMfLimit')?.addEventListener('change', (e) => {
      mlState.mfLimit = Number(e.target.value) || 15;
      renderMaterialLife();
    });

    document.getElementById('mlMfSearch')?.addEventListener('input', (e) => {
      mlState.mfSearch = e.target.value.trim().toLowerCase();
      renderMaterialLife();
    });

    document.getElementById('btnResetMlMf')?.addEventListener('click', () => {
      setMfUnit('hmr');
      mlState.mfMode = 'single';
      mlState.mfOrient = 'vertical';
      mlState.mfFleet = 'ALL';
      mlState.mfCohort = 'ALL';
      mlState.mfCat = 'ALL';
      mlState.mfHmrBand = 'ALL';
      mlState.mfMinHmr = null;
      mlState.mfMaxHmr = null;
      mlState.mfDayBand = 'ALL';
      mlState.mfMinDays = null;
      mlState.mfMaxDays = null;
      mlState.mfSort = 'hmr_desc';
      mlState.mfLimit = 15;
      mlState.mfSearch = '';
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setVal('mlMfFleetFilter', 'ALL');
      setVal('mlMfCohortFilter', 'ALL');
      setVal('mlMfCatFilter', 'ALL');
      setVal('mlMfHmrBand', 'ALL');
      setVal('mlMfMinHmr', '');
      setVal('mlMfMaxHmr', '');
      setVal('mlMfDayBand', 'ALL');
      setVal('mlMfMinDays', '');
      setVal('mlMfMaxDays', '');
      setVal('mlMfSort', 'hmr_desc');
      setVal('mlMfLimit', '15');
      setVal('mlMfSearch', '');
      document.querySelectorAll('#mlMfModePills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-mlmfm') === 'single'));
      document.querySelectorAll('#mlMfOrientPills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-mlmfo') === 'vertical'));
      renderMaterialLife();
    });

    document.getElementById('btnExportMlMfCsv')?.addEventListener('click', () => {
      const headers = [
        'Material (UMC)', 'Description', 'Material Category', 'Fleet Scope', 'Units in Fleet',
        'Avg Hours (HMR)', 'Min HMR', 'Max HMR', 'Avg Days', 'Observed Intervals', 'Total Spend (INR)'
      ];
      const rows = (mlState.mfLastRows || []).map(r => [
        r.material, r.description, r.material_category, r.fleetLabel, r.unitCount,
        r.avgHmr.toFixed(1), r.minHmr.toFixed(1), r.maxHmr.toFixed(1), r.avgDays.toFixed(1),
        r.intervals, r.totalSpend.toFixed(2)
      ]);
      const csv = [
        headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KIM_Material_Avg_Hours_${mlState.mfFleet.replace(/\s+/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    // ---- Category Deep-Dive Slide-Over Side Panel Controls ----
    const setCdUnit = (u) => {
      mlState.cdUnit = u;
      document.querySelectorAll('#mlCdUnitPills .seg-btn').forEach(b =>
        b.classList.toggle('active', b.getAttribute('data-mlcdu') === u)
      );
    };

    document.getElementById('btnCloseMlCd')?.addEventListener('click', closeCategoryDrawer);
    document.getElementById('mlCatDrawerBackdrop')?.addEventListener('click', closeCategoryDrawer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mlState.cdOpen) closeCategoryDrawer();
    });

    document.getElementById('mlCdCatSwitch')?.addEventListener('change', (e) => {
      mlState.cdCategory = e.target.value;
      mlState.cdSelectedMat = null;
      renderCategoryDrawer();
    });

    document.querySelectorAll('#mlCdUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        setCdUnit(btn.getAttribute('data-mlcdu'));
        renderCategoryDrawer();
      });
    });

    document.querySelectorAll('#mlCdChartModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.cdChartMode = btn.getAttribute('data-mlcdm');
        document.querySelectorAll('#mlCdChartModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderCategoryDrawer();
      });
    });

    document.querySelectorAll('#mlCdOrientPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.cdOrient = btn.getAttribute('data-mlcdo');
        document.querySelectorAll('#mlCdOrientPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderCategoryDrawer();
      });
    });

    const bindCdSelect = (id, key, autoUnit) => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        mlState[key] = key === 'cdBarLimit' ? (Number(e.target.value) || 20) : e.target.value;
        if (autoUnit && e.target.value !== 'ALL') setCdUnit(autoUnit);
        renderCategoryDrawer();
      });
    };
    bindCdSelect('mlCdFleetFilter', 'cdFleet');
    bindCdSelect('mlCdCohortFilter', 'cdCohort');
    bindCdSelect('mlCdBasisFilter', 'cdBasis');
    bindCdSelect('mlCdStatusFilter', 'cdStatus');
    bindCdSelect('mlCdDayBand', 'cdDayBand', 'days');
    bindCdSelect('mlCdHmrBand', 'cdHmrBand', 'hmr');
    bindCdSelect('mlCdSort', 'cdSort');
    bindCdSelect('mlCdBarLimit', 'cdBarLimit');

    const bindCdRange = (id, key, autoUnit) => {
      document.getElementById(id)?.addEventListener('input', (e) => {
        const raw = e.target.value.trim();
        mlState[key] = raw === '' ? null : Number(raw);
        if (raw !== '' && autoUnit) setCdUnit(autoUnit);
        renderCategoryDrawer();
      });
    };
    bindCdRange('mlCdMinDays', 'cdMinDays', 'days');
    bindCdRange('mlCdMaxDays', 'cdMaxDays', 'days');
    bindCdRange('mlCdMinHmr', 'cdMinHmr', 'hmr');
    bindCdRange('mlCdMaxHmr', 'cdMaxHmr', 'hmr');

    document.getElementById('mlCdSearch')?.addEventListener('input', (e) => {
      mlState.cdSearch = e.target.value.trim().toLowerCase();
      renderCategoryDrawer();
    });

    document.getElementById('btnResetMlCd')?.addEventListener('click', () => {
      mlState.cdFleet = 'ALL';
      mlState.cdCohort = 'ALL';
      mlState.cdBasis = 'ALL';
      mlState.cdStatus = 'ALL';
      mlState.cdDayBand = 'ALL';
      mlState.cdMinDays = null;
      mlState.cdMaxDays = null;
      mlState.cdHmrBand = 'ALL';
      mlState.cdMinHmr = null;
      mlState.cdMaxHmr = null;
      mlState.cdSort = 'life_desc';
      mlState.cdBarLimit = 20;
      mlState.cdSearch = '';
      mlState.cdSelectedMat = null;
      const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      ['mlCdFleetFilter', 'mlCdCohortFilter', 'mlCdBasisFilter', 'mlCdStatusFilter', 'mlCdDayBand', 'mlCdHmrBand'].forEach(id => setV(id, 'ALL'));
      ['mlCdMinDays', 'mlCdMaxDays', 'mlCdMinHmr', 'mlCdMaxHmr', 'mlCdSearch'].forEach(id => setV(id, ''));
      setV('mlCdSort', 'life_desc');
      setV('mlCdBarLimit', '20');
      renderCategoryDrawer();
    });

    document.getElementById('btnExportMlCdCsv')?.addEventListener('click', () => {
      const headers = [
        'Category', 'Material (UMC)', 'Description', 'Life Basis', 'Fleets', 'Active Units',
        'Avg Life (Days)', 'Min Days', 'Max Days', 'Avg Life (HMR)', 'Min HMR', 'Max HMR',
        'Observed Intervals', 'Status', 'Min Days Left', 'VMI Avail', 'VMI Action', 'Total Spend (INR)'
      ];
      const rows = (mlState.cdLastRows || []).map(r => [
        mlState.cdCategory, r.material, r.description, r.life_basis, r.fleetsUsed.join(' | '), r.unitCount,
        r.avgDays.toFixed(1), r.minDays.toFixed(1), r.maxDays.toFixed(1),
        r.avgHmr.toFixed(1), r.minHmr.toFixed(1), r.maxHmr.toFixed(1),
        r.intervals, r.status, r.minDaysLeft.toFixed(1),
        r.vmiAvail === null ? 'UNMAPPED' : r.vmiAvail, r.vmiAction, r.totalSpend.toFixed(2)
      ]);
      const csv = [
        headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KIM_Category_${String(mlState.cdCategory || 'Details').replace(/[^A-Za-z0-9]+/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  // ==========================================================================
  // FEATURED SECTION: MATERIAL-WISE AVG HOURS (HMR) BY FLEET (BAR + SIDE TABLE)
  // ==========================================================================
  const FLEET_PALETTE = {
    'DUMPER':       { bg: 'rgba(29, 111, 242, 0.85)',  border: '#1d6ff2', short: 'DUM' },
    'TRACK DOZER':  { bg: 'rgba(245, 158, 11, 0.85)',  border: '#d97706', short: 'DOZ' },
    'WHEEL LOADER': { bg: 'rgba(16, 185, 129, 0.85)',  border: '#059669', short: 'LDR' },
    'WHEEL DOZER':  { bg: 'rgba(139, 92, 246, 0.85)',  border: '#7c3aed', short: 'W.DOZ' },
    'GRADER':          { bg: 'rgba(239, 68, 68, 0.84)',   border: '#dc2626', short: 'GRD' },
    'WATER SPRINKLER': { bg: 'rgba(6, 182, 212, 0.84)',   border: '#0891b2', short: 'SPR' }
  };

  function computeMachineGroupHmr(machines, fallbackHmr, fallbackDaily) {
    if (!machines || !machines.length) return null;
    let wSum = 0, wCnt = 0;
    let minH = Infinity, maxH = -Infinity;
    let dSum = 0, dCnt = 0;

    machines.forEach(m => {
      if (m.daily_hrs > 0) { dSum += m.daily_hrs; dCnt++; }
      if (m.mc_avg_hmr > 0 && m.mc_intervals > 0) {
        wSum += m.mc_avg_hmr * m.mc_intervals;
        wCnt += m.mc_intervals;
        const lo = m.mc_min_hmr || m.mc_avg_hmr;
        const hi = m.mc_max_hmr || m.mc_avg_hmr;
        if (lo < minH) minH = lo;
        if (hi > maxH) maxH = hi;
      }
    });

    const daily = dCnt > 0 ? dSum / dCnt : (Number(fallbackDaily) || 8.5);
    const avgHmr = wCnt > 0 ? (wSum / wCnt) : (Number(fallbackHmr) || 0);
    if (avgHmr <= 0) return null;

    const minFinalHmr = wCnt > 0 ? minH : avgHmr;
    const maxFinalHmr = wCnt > 0 ? maxH : avgHmr;
    return {
      avgHmr,
      minHmr: minFinalHmr,
      maxHmr: maxFinalHmr,
      avgDays: daily > 0 ? avgHmr / daily : 0,
      minDays: daily > 0 ? minFinalHmr / daily : 0,
      maxDays: daily > 0 ? maxFinalHmr / daily : 0,
      dailyHrs: daily,
      intervals: wCnt,
      unitCount: machines.length,
      observed: wCnt > 0
    };
  }

  function matchesMfLifeFilter(stats) {
    const avgHmr = stats.avgHmr;
    const avgDays = stats.avgDays;
    // Hours (HMR) band & custom range
    const b = mlState.mfHmrBand;
    if (b === 'lt500' && avgHmr >= 500) return false;
    if (b === '500_1500' && (avgHmr < 500 || avgHmr >= 1500)) return false;
    if (b === '1500_3000' && (avgHmr < 1500 || avgHmr >= 3000)) return false;
    if (b === '3000_6000' && (avgHmr < 3000 || avgHmr >= 6000)) return false;
    if (b === 'gt6000' && avgHmr < 6000) return false;
    if (mlState.mfMinHmr !== null && !Number.isNaN(mlState.mfMinHmr) && avgHmr < mlState.mfMinHmr) return false;
    if (mlState.mfMaxHmr !== null && !Number.isNaN(mlState.mfMaxHmr) && avgHmr > mlState.mfMaxHmr) return false;
    // Days band & custom range
    const db = mlState.mfDayBand;
    if (db === 'lt60' && avgDays >= 60) return false;
    if (db === '60_180' && (avgDays < 60 || avgDays >= 180)) return false;
    if (db === '180_365' && (avgDays < 180 || avgDays >= 365)) return false;
    if (db === '365_730' && (avgDays < 365 || avgDays >= 730)) return false;
    if (db === 'gt730' && avgDays < 730) return false;
    if (mlState.mfMinDays !== null && !Number.isNaN(mlState.mfMinDays) && avgDays < mlState.mfMinDays) return false;
    if (mlState.mfMaxDays !== null && !Number.isNaN(mlState.mfMaxDays) && avgDays > mlState.mfMaxDays) return false;
    return true;
  }

  function populateMfCategoryDropdown(allRawMaterials) {
    const sel = document.getElementById('mlMfCatFilter');
    if (!sel) return;
    const counts = {};
    allRawMaterials.forEach(r => {
      const c = r.material_category || 'General & Other Spares';
      counts[c] = (counts[c] || 0) + 1;
    });
    const cats = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    let html = `<option value="ALL">All 12 Categories (${allRawMaterials.length} UMCs)</option>`;
    cats.forEach(([c, n]) => {
      html += `<option value="${esc(c)}">${esc(c)} (${n})</option>`;
    });
    sel.innerHTML = html;
    if (mlState.mfCat !== 'ALL' && !counts[mlState.mfCat]) mlState.mfCat = 'ALL';
    sel.value = mlState.mfCat;
  }

  function renderMaterialFleetHoursSection(allRawIgnoringCat, catAvgMap) {
    const canvas = document.getElementById('chartMlMatFleetHours');
    const tbody = document.getElementById('tbodyMlMatFleetHours');
    const summaryEl = document.getElementById('mlMfSummaryPills');
    const titleEl = document.getElementById('mlMfTitle');
    const subEl = document.getElementById('mlMfSub');
    if (!canvas || !tbody) return;

    populateMfCategoryDropdown(allRawIgnoringCat);

    const activeBasis = mlState.mfCat === 'Tyres, Rims & Wheels' ? 'ALL' : mlState.basisFilter;
    const fleetOrder = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];

    // Build material-level rows computed specifically for the selected fleet & cohort
    const rows = [];
    allRawIgnoringCat.forEach(item => {
      if (activeBasis === 'EXACT' && item.life_basis !== 'Exact HMR') return;
      if (activeBasis === 'REPEAT' && item.intervals_count < 1) return;
      if (mlState.mfCat !== 'ALL' && item.material_category !== mlState.mfCat) return;
      if (mlState.mfSearch) {
        const hay = `${item.material} ${item.description} ${item.material_category} ${item.sub_category}`.toLowerCase();
        if (!hay.includes(mlState.mfSearch)) return;
      }

      // Filter machines by card-level cohort & fleet
      const cohortMachines = item._machines.filter(m =>
        mlState.mfCohort === 'ALL' || m.cohort === mlState.mfCohort
      );
      if (!cohortMachines.length) return;

      const scopedMachines = (mlState.mfMode === 'single' && mlState.mfFleet !== 'ALL')
        ? cohortMachines.filter(m => m.equipment === mlState.mfFleet)
        : cohortMachines;
      if (!scopedMachines.length) return;

      const stats = computeMachineGroupHmr(scopedMachines, item.avg_life_hmr, item.avg_daily_hrs);
      if (!stats || !matchesMfLifeFilter(stats)) return;

      // Compute per-fleet breakdown for Compare Fleets mode
      const perFleet = {};
      fleetOrder.forEach(eq => {
        const eqMcs = cohortMachines.filter(m => m.equipment === eq);
        if (eqMcs.length) {
          const st = computeMachineGroupHmr(eqMcs, item.avg_life_hmr, item.avg_daily_hrs);
          if (st) perFleet[eq] = st;
        }
      });

      // Compute Old vs New cohort breakdown for Cohort Compare mode
      const oldMcs = scopedMachines.filter(m => m.cohort === 'Old Fleet');
      const newMcs = scopedMachines.filter(m => m.cohort === 'New Fleet');
      const oldStats = oldMcs.length ? computeMachineGroupHmr(oldMcs, item.avg_life_hmr, item.avg_daily_hrs) : null;
      const newStats = newMcs.length ? computeMachineGroupHmr(newMcs, item.avg_life_hmr, item.avg_daily_hrs) : null;

      const fleetsUsed = Object.keys(perFleet);
      const fleetLabel = (mlState.mfMode === 'single' && mlState.mfFleet !== 'ALL')
        ? mlState.mfFleet
        : (fleetsUsed.length === 1 ? fleetsUsed[0] : `${fleetsUsed.length} Fleets`);

      rows.push({
        raw: item,
        material: item.material,
        description: item.description,
        material_category: item.material_category || 'General & Other Spares',
        life_basis: item.life_basis,
        totalSpend: Number(item.total_spend) || 0,
        fleetLabel,
        fleetsUsed,
        perFleet,
        oldStats,
        newStats,
        ...stats
      });
    });

    // In Compare Fleets or Old vs New mode, prioritize shared materials (>=2 fleets or both cohorts)
    let displayPool = rows;
    if (mlState.mfMode === 'compare') {
      const shared = rows.filter(r => r.fleetsUsed.length >= 2);
      if (shared.length >= 3) displayPool = shared;
    } else if (mlState.mfMode === 'cohort') {
      const sharedCoh = rows.filter(r => r.oldStats && r.newStats);
      if (sharedCoh.length >= 3) displayPool = sharedCoh;
    }

    const isDayMode = mlState.mfUnit === 'days';
    const uWord = isDayMode ? 'Days' : 'HMR';
    const uShort = isDayMode ? 'd' : 'h';
    const getVal = (st) => isDayMode ? st.avgDays : st.avgHmr;

    // Sort
    displayPool = displayPool.slice().sort((a, b) => {
      if (mlState.mfSort === 'hmr_asc') return getVal(a) - getVal(b);
      if (mlState.mfSort === 'spend_desc') return b.totalSpend - a.totalSpend;
      if (mlState.mfSort === 'units_desc') return (b.unitCount - a.unitCount) || (getVal(b) - getVal(a));
      return getVal(b) - getVal(a);
    });

    mlState.mfLastRows = displayPool;
    const chartRows = displayPool.slice(0, mlState.mfLimit);
    const fleetBenchVal = displayPool.length
      ? displayPool.reduce((s, r) => s + getVal(r), 0) / displayPool.length
      : 0;
    const maxRow = displayPool.length
      ? displayPool.reduce((best, r) => getVal(r) > getVal(best) ? r : best, displayPool[0])
      : null;
    const minRow = displayPool.length
      ? displayPool.reduce((best, r) => getVal(r) < getVal(best) ? r : best, displayPool[0])
      : null;

    // Dynamic Header, Table Headers & Summary Strip
    const scopeName = mlState.mfMode === 'compare'
      ? 'Multi-Fleet Side-by-Side Comparison'
      : (mlState.mfMode === 'cohort'
        ? 'Old Fleet vs. New Fleet Comparison'
        : (mlState.mfFleet === 'ALL' ? 'All Fleets Combined' : `${mlState.mfFleet} Fleet`));
    const catName = mlState.mfCat === 'ALL' ? 'All Categories' : mlState.mfCat;

    const colPrim = document.getElementById('mlMfColPrimary');
    const colSec = document.getElementById('mlMfColSecondary');
    if (colPrim) colPrim.textContent = isDayMode ? 'Avg Days' : 'Avg Hrs (HMR)';
    if (colSec) colSec.textContent = isDayMode ? 'HMR / vs. Avg' : 'Days / vs. Avg';

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-chart-bar" style="color:var(--brand-blue);"></i> Material-Wise Avg ${isDayMode ? 'Days' : 'Hours (HMR)'} — ${esc(scopeName)} <span class="badge badge-blue" style="margin-left:6px;">${esc(catName)}</span>`;
    }
    if (subEl) {
      subEl.textContent = `Showing Top ${chartRows.length} of ${displayPool.length} matching materials in ${isDayMode ? 'Day-Wise' : 'Hour-Wise (HMR)'} bar graph (click any bar or side-table row to inspect serial numbers below)`;
    }
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-gauge-high" style="color:var(--brand-blue);"></i> Fleet Benchmark Avg: <strong>${fmtNum(fleetBenchVal, 0)} ${uWord}</strong></span>
        <span class="ml-mf-stat-chip"><i class="fa-solid fa-cubes" style="color:#10b981;"></i> Matching Materials: <strong>${fmtNum(displayPool.length)} UMCs</strong></span>
        ${maxRow ? `<span class="ml-mf-stat-chip"><i class="fa-solid fa-arrow-up" style="color:#059669;"></i> Longest: <strong>${esc(maxRow.material)}</strong> (${fmtNum(getVal(maxRow), 0)}${uShort})</span>` : ''}
        ${minRow ? `<span class="ml-mf-stat-chip"><i class="fa-solid fa-arrow-down" style="color:#dc2626;"></i> Shortest: <strong>${esc(minRow.material)}</strong> (${fmtNum(getVal(minRow), 0)}${uShort})</span>` : ''}
      `;
    }

    // Build Bar Graph (Vertical or Horizontal, Hours or Days)
    if (window.Chart) {
      if (mlState.charts.matFleetHours) mlState.charts.matFleetHours.destroy();
      const isHoriz = mlState.mfOrient === 'horizontal';
      const labels = chartRows.map(r => {
        const shortDesc = r.description.length > 20 ? r.description.slice(0, 19) + '…' : r.description;
        return isHoriz ? `${r.material} • ${shortDesc}` : shortDesc;
      });

      let datasets = [];
      if (mlState.mfMode === 'compare') {
        const activeFleets = fleetOrder.filter(eq => chartRows.some(r => r.perFleet[eq]));
        datasets = activeFleets.map(eq => ({
          label: eq,
          data: chartRows.map(r => r.perFleet[eq] ? Math.round(getVal(r.perFleet[eq])) : null),
          backgroundColor: FLEET_PALETTE[eq].bg,
          borderColor: FLEET_PALETTE[eq].border,
          borderWidth: 1,
          borderRadius: 4,
          maxBarThickness: 28
        }));
      } else if (mlState.mfMode === 'cohort') {
        datasets = [
          {
            label: `Old Fleet (13 Units) Avg ${uWord}`,
            data: chartRows.map(r => r.oldStats ? Math.round(getVal(r.oldStats)) : null),
            backgroundColor: 'rgba(29, 111, 242, 0.84)',
            borderColor: '#1d6ff2',
            borderWidth: 1,
            borderRadius: 5,
            maxBarThickness: 28
          },
          {
            label: `New Fleet (8 Units) Avg ${uWord}`,
            data: chartRows.map(r => r.newStats ? Math.round(getVal(r.newStats)) : null),
            backgroundColor: 'rgba(16, 185, 129, 0.84)',
            borderColor: '#059669',
            borderWidth: 1,
            borderRadius: 5,
            maxBarThickness: 28
          }
        ];
      } else {
        const barVals = chartRows.map(r => Math.round(getVal(r)));
        datasets = [
          {
            label: `${mlState.mfFleet === 'ALL' ? 'Fleet' : mlState.mfFleet} Avg ${isDayMode ? 'Days' : 'Hours (HMR)'}`,
            data: barVals,
            backgroundColor: chartRows.map(r => {
              if (r.material === mlState.selectedMaterial) return 'rgba(245, 158, 11, 0.92)';
              return getVal(r) >= fleetBenchVal ? 'rgba(16, 185, 129, 0.84)' : 'rgba(29, 111, 242, 0.84)';
            }),
            borderColor: chartRows.map(r => r.material === mlState.selectedMaterial ? '#b45309' : 'transparent'),
            borderWidth: chartRows.map(r => r.material === mlState.selectedMaterial ? 2 : 0),
            borderRadius: 5,
            maxBarThickness: 34
          },
          {
            label: `Fleet Avg Benchmark (${fmtNum(Math.round(fleetBenchVal))} ${uWord})`,
            data: chartRows.map(() => Math.round(fleetBenchVal)),
            type: 'line',
            borderColor: '#f59e0b',
            borderDash: [6, 4],
            borderWidth: 2,
            pointRadius: 0
          }
        ];
      }

      const valueScale = {
        beginAtZero: true,
        grid: { color: gridColor() },
        ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10.5 } },
        title: { display: true, text: isDayMode ? 'Average Operating Life (Days)' : 'Average Operating Hours (HMR)', font: { size: 10.5, weight: 700 } }
      };
      const catScale = {
        grid: { display: false },
        ticks: {
          font: { size: isHoriz ? 10 : 9.5, weight: 600 },
          autoSkip: false,
          maxRotation: isHoriz ? 0 : 42,
          minRotation: isHoriz ? 0 : 25
        }
      };

      mlState.charts.matFleetHours = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: isHoriz ? 'y' : 'x',
          onClick: (_evt, elements) => {
            if (!elements || !elements.length) return;
            const picked = chartRows[elements[0].index];
            if (!picked) return;
            mlState.selectedMaterial = picked.material;
            renderMaterialDrilldown(picked.raw, catAvgMap);
            tbody.querySelectorAll('tr').forEach(tr =>
              tr.classList.toggle('pl-row-selected', tr.getAttribute('data-mf-mat') === picked.material)
            );
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const r = chartRows[items[0].dataIndex];
                  return r ? `${r.material} — ${r.description}` : '';
                },
                label: (ctx) => {
                  const r = chartRows[ctx.dataIndex];
                  if (!r) return '';
                  if (mlState.mfMode === 'single' && ctx.datasetIndex === 1) {
                    return `Fleet Avg Benchmark: ${fmtNum(ctx.raw)} ${uWord}`;
                  }
                  if (mlState.mfMode === 'compare') {
                    const eq = ctx.dataset.label;
                    const st = r.perFleet[eq];
                    if (!st) return '';
                    return isDayMode
                      ? `${eq}: ${Math.round(st.avgDays)} Days (${fmtNum(st.avgHmr, 0)} HMR • ${st.unitCount} unit${st.unitCount > 1 ? 's' : ''})`
                      : `${eq}: ${fmtNum(st.avgHmr, 0)} HMR (${Math.round(st.avgDays)}d • ${st.unitCount} unit${st.unitCount > 1 ? 's' : ''})`;
                  }
                  if (mlState.mfMode === 'cohort') {
                    const st = ctx.datasetIndex === 0 ? r.oldStats : r.newStats;
                    if (!st) return '';
                    return isDayMode
                      ? `${ctx.dataset.label}: ${Math.round(st.avgDays)} Days (${fmtNum(st.avgHmr, 0)} HMR • ${st.unitCount} units)`
                      : `${ctx.dataset.label}: ${fmtNum(st.avgHmr, 0)} HMR (${Math.round(st.avgDays)}d • ${st.unitCount} units)`;
                  }
                  return isDayMode
                    ? `Avg Life: ${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • Range: ${Math.round(r.minDays)}–${Math.round(r.maxDays)}d • ${r.unitCount} units`
                    : `Avg Life: ${fmtNum(r.avgHmr, 0)} HMR (${Math.round(r.avgDays)} Days) • Range: ${fmtNum(r.minHmr, 0)}–${fmtNum(r.maxHmr, 0)} HMR • ${r.unitCount} units`;
                },
                afterLabel: (ctx) => {
                  if (mlState.mfMode !== 'single' || ctx.datasetIndex !== 0) return '';
                  const r = chartRows[ctx.dataIndex];
                  return `Category: ${r.material_category} • ${r.observed ? `${r.intervals} repeat intervals` : 'Single-event est.'} • Spend: ${fmtCur(r.totalSpend)}`;
                }
              }
            }
          },
          scales: isHoriz
            ? { x: valueScale, y: catScale }
            : { x: catScale, y: valueScale }
        }
      });
    }

    // Render Synchronized Side Table
    if (!displayPool.length) {
      tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:26px; color:var(--text-muted);">No materials match these fleet / Hours / Days filters. Click the reset button to restore all materials.</td></tr>`;
    } else {
      tbody.innerHTML = displayPool.slice(0, 120).map((r, idx) => {
        const isSel = r.material === mlState.selectedMaterial;
        const inChart = idx < chartRows.length;
        const primVal = getVal(r);
        const diffPct = fleetBenchVal > 0 ? ((primVal - fleetBenchVal) / fleetBenchVal) * 100 : 0;
        const diffCls = diffPct >= 10 ? 'badge-green' : (diffPct <= -15 ? 'badge-red' : 'badge-neutral');

        let fleetSubHtml = '';
        if (mlState.mfMode === 'compare') {
          fleetSubHtml = `<div style="display:flex;flex-wrap:wrap;gap:2px;margin-top:2px;">` + r.fleetsUsed.slice(0, 3).map(eq => {
            const p = FLEET_PALETTE[eq];
            const v = Math.round(getVal(r.perFleet[eq]));
            return `<span style="display:inline-block;font-size:9px;padding:1px 4px;border-radius:4px;background:${p.bg};color:#fff;font-weight:700;">${p.short}:${fmtNum(v, 0)}${uShort}</span>`;
          }).join('') + `</div>`;
        } else if (mlState.mfMode === 'cohort') {
          const oTxt = r.oldStats ? `Old:${fmtNum(Math.round(getVal(r.oldStats)), 0)}${uShort}` : 'Old:—';
          const nTxt = r.newStats ? `New:${fmtNum(Math.round(getVal(r.newStats)), 0)}${uShort}` : 'New:—';
          fleetSubHtml = `<div style="font-size:9.5px;color:var(--text-muted);">${oTxt}<br>${nTxt}</div>`;
        } else {
          fleetSubHtml = `<div style="font-size:9.5px;color:var(--text-muted);">${r.unitCount} unit${r.unitCount > 1 ? 's' : ''} • ${r.observed ? `n=${r.intervals}` : 'Est.'}</div>`;
        }

        const primaryMain = isDayMode ? `${fmtNum(Math.round(r.avgDays), 0)} d` : `${fmtNum(r.avgHmr, 0)} h`;
        const primaryRange = isDayMode
          ? (Math.round(r.minDays) !== Math.round(r.maxDays) ? `${fmtNum(Math.round(r.minDays), 0)}–${fmtNum(Math.round(r.maxDays), 0)}d` : `Single avg`)
          : (r.minHmr !== r.maxHmr ? `${fmtNum(r.minHmr, 0)}–${fmtNum(r.maxHmr, 0)}h` : `Single avg`);
        const secondaryMain = isDayMode ? `${fmtNum(r.avgHmr, 0)} h` : `${fmtNum(Math.round(r.avgDays), 0)} d`;

        return `
          <tr data-mf-mat="${esc(r.material)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}" title="Click to inspect serial-number breakdown below">
            <td>
              <div style="display:flex;align-items:center;gap:5px;">
                ${inChart ? `<span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--brand-blue);flex-shrink:0;" title="Plotted in bar graph"></span>` : ''}
                <strong style="font-size:11px;">${esc(r.material)}</strong>
              </div>
              <div style="max-width:148px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(r.description)}">${esc(r.description)}</div>
              <div style="font-size:9px;color:var(--text-muted);">${esc(r.material_category)}</div>
            </td>
            <td style="white-space:nowrap;">
              <strong style="font-size:10px;">${esc(r.fleetLabel)}</strong>
              ${fleetSubHtml}
            </td>
            <td class="num" style="white-space:nowrap;">
              <strong style="font-size:12px;color:var(--brand-blue);">${primaryMain}</strong>
              <div style="font-size:9.5px;color:var(--text-muted);">${primaryRange}</div>
            </td>
            <td class="num" style="white-space:nowrap;">
              <div style="font-weight:700;font-size:11px;">${secondaryMain}</div>
              <span class="badge ${diffCls}" style="font-size:9.5px;padding:1px 5px;margin-top:2px;">${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%</span>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('tr[data-mf-mat]').forEach(tr => {
        tr.addEventListener('click', () => {
          const mat = tr.getAttribute('data-mf-mat');
          mlState.selectedMaterial = mat;
          tbody.querySelectorAll('tr').forEach(x => x.classList.remove('pl-row-selected'));
          tr.classList.add('pl-row-selected');
          const found = displayPool.find(x => x.material === mat);
          if (found) renderMaterialDrilldown(found.raw, catAvgMap);
          document.getElementById('mlDrilldownCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      });
    }
  }

  // ==========================================================================
  // SECTION 1: EQUIPMENT-WISE & SERIAL-NUMBER-WISE AVERAGE LIFE (GRAPH + TABLE)
  // ==========================================================================
  function renderEquipmentLifeSection(filteredItems) {
    const titleEl = document.getElementById('mlEquipSectionTitle');
    const subEl = document.getElementById('mlEquipSectionSub');
    const canvas = document.getElementById('chartMlEquipAvgLife');
    const tbody = document.getElementById('tbodyMlEquipLife');
    if (!canvas || !tbody) return;

    const isHmr = mlState.lifeUnit === 'hmr';
    const catTag = mlState.matCategory === 'ALL' ? 'All Filtered Materials' : mlState.matCategory;
    const matTag = mlState.materialPick !== 'ALL' ? ` • ${mlState.materialPick}` : '';
    const viewLabels = {
      fleet: 'Fleet-Wise (By Equipment Type)',
      DUMPER: 'Dumper-Wise (10 Units)',
      'TRACK DOZER': 'Track Dozer-Wise (4 Units)',
      'WHEEL LOADER': 'Wheel Loader-Wise (2 Active Units)',
      units: 'All Active Fleet Units (20 Units)'
    };

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-truck-monster" style="color:var(--brand-blue);"></i> ${esc(viewLabels[mlState.equipView] || 'Equipment-Wise')} Avg Life — ${esc(catTag)}${esc(matTag)}`;
    }
    if (subEl) {
      subEl.textContent = `Compares average observed life (${unitSuffix()}) across machines vs. overall fleet benchmark for ${catTag}`;
    }

    // Aggregate observed per-machine lives across filteredItems
    const groups = {};
    const ensureGroup = (key, label, sub, cohort, dailyHrs) => {
      if (!groups[key]) {
        groups[key] = { key, label, sub, cohort, dailyHrs, hmrVals: [], dayVals: [], mats: new Set(), due30: 0 };
      }
      return groups[key];
    };

    filteredItems.forEach(item => {
      if (mlState.materialPick !== 'ALL' && item.material !== mlState.materialPick) return;
      item._machines.forEach(m => {
        if (mlState.equipView === 'DUMPER' && m.equipment !== 'DUMPER') return;
        if (mlState.equipView === 'TRACK DOZER' && m.equipment !== 'TRACK DOZER') return;
        if (mlState.equipView === 'WHEEL LOADER' && m.equipment !== 'WHEEL LOADER') return;

        const key = mlState.equipView === 'fleet' ? m.equipment : m.mc;
        const label = mlState.equipView === 'fleet' ? m.equipment : `${m.mc} (${m.cohort === 'New Fleet' ? 'New' : 'Old'})`;
        const sub = mlState.equipView === 'fleet' ? m.model : `${m.equipment} • ${m.cust_no}`;
        const g = ensureGroup(key, label, sub, m.cohort, m.daily_hrs || item.avg_daily_hrs);

        // Prefer machine's own observed interval avg if available, else item's fleet avg life scaled to machine daily utilization
        const obsHmr = m.mc_avg_hmr || item.avg_life_hmr;
        const obsDays = m.mc_avg_days || (m.daily_hrs > 0 ? obsHmr / m.daily_hrs : item.avg_life_days);
        if (obsHmr > 0) g.hmrVals.push(obsHmr);
        if (obsDays > 0) g.dayVals.push(obsDays);
        g.mats.add(item.material);
        if (m.status === 'overdue' || m.status === 'due_30') g.due30++;
      });
    });

    const rows = Object.values(groups).map(g => {
      const avgHmr = g.hmrVals.length ? g.hmrVals.reduce((a, b) => a + b, 0) / g.hmrVals.length : 0;
      const avgDays = g.dayVals.length ? g.dayVals.reduce((a, b) => a + b, 0) / g.dayVals.length : 0;
      return {
        ...g,
        matCount: g.mats.size,
        avgHmr,
        avgDays,
        metricVal: isHmr ? avgHmr : avgDays
      };
    }).sort((a, b) => b.metricVal - a.metricVal);

    const fleetAvg = rows.length ? rows.reduce((s, r) => s + r.metricVal, 0) / rows.length : 0;

    if (window.Chart) {
      if (mlState.charts.equipAvg) mlState.charts.equipAvg.destroy();
      const labels = rows.map(r => r.label);
      const vals = rows.map(r => Math.round(r.metricVal));
      const benchLine = rows.map(() => Math.round(fleetAvg));

      mlState.charts.equipAvg = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: `Avg Life (${unitSuffix()})`,
              data: vals,
              backgroundColor: vals.map(v => v >= fleetAvg ? 'rgba(16, 185, 129, 0.84)' : 'rgba(29, 111, 242, 0.82)'),
              borderRadius: 6
            },
            {
              label: `Fleet Benchmark (${fmtNum(Math.round(fleetAvg))} ${unitSuffix()})`,
              data: benchLine,
              type: 'line',
              borderColor: '#f59e0b',
              borderDash: [6, 4],
              borderWidth: 2,
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  if (ctx.datasetIndex === 1) return `Fleet Avg: ${fmtNum(ctx.raw)} ${unitSuffix()}`;
                  const r = rows[ctx.dataIndex];
                  return `${r.label}: ${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • ${r.matCount} UMCs`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `${fmtNum(v)} ${isHmr ? 'h' : 'd'}`, font: { size: 10.5 } }
            }
          }
        }
      });
    }

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">No life records match this equipment scope and filter.</td></tr>`;
    } else {
      tbody.innerHTML = rows.map(r => {
        const diffPct = fleetAvg > 0 ? ((r.metricVal - fleetAvg) / fleetAvg) * 100 : 0;
        const diffCls = diffPct >= 5 ? 'badge-green' : (diffPct <= -10 ? 'badge-red' : 'badge-neutral');
        const diffTxt = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%`;
        return `
          <tr>
            <td><strong>${esc(r.label)}</strong><div style="font-size:10px;color:var(--text-muted);">${esc(r.sub)}</div></td>
            <td class="num">${fmtNum(r.matCount)}</td>
            <td class="num"><strong>${fmtNum(r.avgHmr, 0)}</strong></td>
            <td class="num" style="font-weight:700; color:var(--brand-blue);">${fmtNum(r.avgDays, 0)} d</td>
            <td class="num">${(r.dailyHrs || 0).toFixed(1)}</td>
            <td class="num" style="font-weight:700; color:${r.due30 > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.due30)}</td>
            <td><span class="badge ${diffCls}">${diffTxt}</span></td>
          </tr>
        `;
      }).join('');
    }
  }

  // ==========================================================================
  // SECTION 2: MATERIAL CATEGORY-WISE AVERAGE LIFE (GRAPH + CLICKABLE TABLE)
  // ==========================================================================
  function renderCategoryLifeSection(allCatFiltered, allRawIgnoringCat) {
    const canvas = document.getElementById('chartMlCatAvgLife');
    const tbody = document.getElementById('tbodyMlCatSummary');
    if (!canvas || !tbody) return;

    const isHmr = mlState.lifeUnit === 'hmr';
    const catMap = {};
    const addToCatMap = (r, isFallback) => {
      const c = r.material_category || 'General & Other Spares';
      if (!catMap[c]) {
        catMap[c] = { cat: c, count: 0, hmrSum: 0, daySum: 0, spend: 0, due30: 0, fallbackOnly: isFallback };
      }
      catMap[c].count++;
      catMap[c].hmrSum += Number(r.avg_life_hmr) || 0;
      catMap[c].daySum += Number(r.avg_life_days) || 0;
      catMap[c].spend += Number(r.total_spend) || 0;
      if (r._overallStatus === 'overdue' || r._overallStatus === 'due_30') catMap[c].due30++;
    };

    allCatFiltered.forEach(r => addToCatMap(r, false));
    // Ensure categories with First-Replace-only items (e.g. Tyres, Rims & Wheels) always appear and are clickable!
    if (Array.isArray(allRawIgnoringCat)) {
      const present = new Set(Object.keys(catMap));
      allRawIgnoringCat.forEach(r => {
        const c = r.material_category || 'General & Other Spares';
        if (!present.has(c)) addToCatMap(r, true);
      });
    }

    const catRows = Object.values(catMap).map(g => ({
      cat: g.cat,
      count: g.count,
      avgHmr: g.count ? g.hmrSum / g.count : 0,
      avgDays: g.count ? g.daySum / g.count : 0,
      spend: g.spend,
      due30: g.due30,
      fallbackOnly: g.fallbackOnly
    }));

    if (mlState.catSortMode === 'spend') {
      catRows.sort((a, b) => b.spend - a.spend);
    } else {
      catRows.sort((a, b) => (isHmr ? a.avgHmr - b.avgHmr : a.avgDays - b.avgDays));
    }

    // Build lookup map of category avg for watchlist comparison
    const catAvgMap = {};
    catRows.forEach(r => { catAvgMap[r.cat] = { avgHmr: r.avgHmr, avgDays: r.avgDays }; });

    if (window.Chart) {
      if (mlState.charts.catLife) mlState.charts.catLife.destroy();
      const labels = catRows.map(r => r.cat);
      const vals = catRows.map(r => Math.round(isHmr ? r.avgHmr : r.avgDays));

      mlState.charts.catLife = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: `Category Avg Life (${unitSuffix()})`,
            data: vals,
            backgroundColor: catRows.map(r =>
              (r.cat === mlState.cdCategory && mlState.cdOpen) || r.cat === mlState.matCategory
                ? '#1d6ff2'
                : 'rgba(16, 185, 129, 0.78)'
            ),
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          onClick: (_evt, elements) => {
            if (!elements || !elements.length) return;
            const picked = catRows[elements[0].index];
            if (picked) openCategoryDrawer(picked.cat);
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const r = catRows[ctx.dataIndex];
                  return `${r.cat}: Avg ${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • ${r.count} UMCs • ${fmtCur(r.spend)} (Click to open panel)`;
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `${fmtNum(v)} ${isHmr ? 'h' : 'd'}`, font: { size: 10.5 } }
            },
            y: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 600 } } }
          }
        }
      });
    }

    tbody.innerHTML = catRows.map(r => {
      const isSel = (mlState.cdOpen && r.cat === mlState.cdCategory) || r.cat === mlState.matCategory;
      return `
        <tr data-ml-cat="${esc(r.cat)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}" title="Click to open full ${esc(r.cat)} Deep-Dive Side Panel">
          <td>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <strong>${esc(r.cat)}${r.fallbackOnly ? ' <span class="badge badge-neutral" style="font-size:9px;padding:0 4px;">Est.</span>' : ''}</strong>
              <i class="fa-solid fa-up-right-from-square" style="font-size:10px;color:var(--brand-blue);opacity:0.75;"></i>
            </div>
          </td>
          <td class="num">${fmtNum(r.count)}</td>
          <td class="num">${fmtNum(r.avgHmr, 0)}</td>
          <td class="num" style="font-weight:700; color:var(--brand-blue);">${fmtNum(r.avgDays, 0)} d</td>
          <td class="num">${fmtCur(r.spend)}</td>
          <td class="num" style="font-weight:700; color:${r.due30 > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.due30)}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-ml-cat]').forEach(tr => {
      tr.addEventListener('click', () => {
        const picked = tr.getAttribute('data-ml-cat');
        openCategoryDrawer(picked);
      });
    });

    return catAvgMap;
  }

  // ==========================================================================
  // SLIDE-OVER SIDE PANEL: MATERIAL CATEGORY DEEP-DIVE DRAWER
  // ==========================================================================
  function openCategoryDrawer(categoryName) {
    if (!categoryName) return;
    mlState.cdOpen = true;
    mlState.cdCategory = categoryName;
    mlState.cdSelectedMat = null;
    // Default unit matches active Material Life page unit
    mlState.cdUnit = mlState.lifeUnit === 'hmr' ? 'hmr' : 'days';
    document.querySelectorAll('#mlCdUnitPills .seg-btn').forEach(b =>
      b.classList.toggle('active', b.getAttribute('data-mlcdu') === mlState.cdUnit)
    );

    const drawer = document.getElementById('mlCatDrawer');
    const backdrop = document.getElementById('mlCatDrawerBackdrop');
    if (backdrop) backdrop.classList.add('open');
    if (drawer) {
      drawer.classList.add('open');
      drawer.setAttribute('aria-hidden', 'false');
    }
    renderCategoryDrawer();
  }

  function closeCategoryDrawer() {
    mlState.cdOpen = false;
    const drawer = document.getElementById('mlCatDrawer');
    const backdrop = document.getElementById('mlCatDrawerBackdrop');
    if (backdrop) backdrop.classList.remove('open');
    if (drawer) {
      drawer.classList.remove('open');
      drawer.setAttribute('aria-hidden', 'true');
    }
  }

  function matchesCdLifeFilter(stats) {
    const d = stats.avgDays;
    const h = stats.avgHmr;
    if (mlState.cdDayBand === 'lt60' && d >= 60) return false;
    if (mlState.cdDayBand === '60_180' && (d < 60 || d >= 180)) return false;
    if (mlState.cdDayBand === '180_365' && (d < 180 || d >= 365)) return false;
    if (mlState.cdDayBand === '365_730' && (d < 365 || d >= 730)) return false;
    if (mlState.cdDayBand === 'gt730' && d < 730) return false;
    if (mlState.cdMinDays !== null && !Number.isNaN(mlState.cdMinDays) && d < mlState.cdMinDays) return false;
    if (mlState.cdMaxDays !== null && !Number.isNaN(mlState.cdMaxDays) && d > mlState.cdMaxDays) return false;

    if (mlState.cdHmrBand === 'lt500' && h >= 500) return false;
    if (mlState.cdHmrBand === '500_1500' && (h < 500 || h >= 1500)) return false;
    if (mlState.cdHmrBand === '1500_3000' && (h < 1500 || h >= 3000)) return false;
    if (mlState.cdHmrBand === '3000_6000' && (h < 3000 || h >= 6000)) return false;
    if (mlState.cdHmrBand === 'gt6000' && h < 6000) return false;
    if (mlState.cdMinHmr !== null && !Number.isNaN(mlState.cdMinHmr) && h < mlState.cdMinHmr) return false;
    if (mlState.cdMaxHmr !== null && !Number.isNaN(mlState.cdMaxHmr) && h > mlState.cdMaxHmr) return false;
    return true;
  }

  function renderCdMcStrip(row) {
    const strip = document.getElementById('mlCdMcStrip');
    if (!strip) return;
    if (!row) {
      strip.style.display = 'none';
      return;
    }
    const isHmr = mlState.cdUnit === 'hmr';
    const mcs = row.scopedMachines.slice().sort((a, b) => a.est_days_left - b.est_days_left);
    strip.style.display = 'block';
    strip.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div style="font-size:12px;font-weight:700;color:var(--text-primary);">
          <i class="fa-solid fa-microchip" style="color:var(--brand-blue);"></i>
          ${esc(row.material)} — ${esc(row.description)}
          <span class="badge badge-blue" style="margin-left:6px;">${mcs.length} Unit${mcs.length > 1 ? 's' : ''}</span>
        </div>
        <button class="btn btn-soft btn-sm" id="btnCloseCdMcStrip" type="button" style="height:24px;padding:0 8px;font-size:10.5px;">Hide Units</button>
      </div>
      <div class="ml-cd-mc-pills">
        ${mcs.map(m => {
          const stCol = m.status === 'dormant' ? 'var(--text-muted)'
            : (m.status === 'overdue' ? '#dc2626' : (m.status === 'due_30' ? '#d97706' : '#059669'));
          const indTxt = m.mc_avg_hmr
            ? (isHmr ? `${fmtNum(m.mc_avg_hmr, 0)}h (${Math.round(m.mc_avg_days || 0)}d)` : `${Math.round(m.mc_avg_days || 0)}d (${fmtNum(m.mc_avg_hmr, 0)}h)`)
            : (isHmr ? `~${fmtNum(row.avgHmr, 0)}h Est.` : `~${Math.round(row.avgDays)}d Est.`);
          const leftTxt = m.status === 'dormant' ? 'Dormant'
            : (m.est_days_left <= 0 ? `Overdue ${Math.abs(Math.round(m.est_days_left))}d` : `+${Math.round(m.est_days_left)}d left`);
          return `
            <div class="ml-cd-mc-chip">
              <div><strong>${esc(m.mc)}</strong> <span style="color:var(--text-muted);font-size:9.5px;">${esc(m.equipment)}</span></div>
              <div style="font-weight:700;color:var(--brand-blue);">${indTxt}</div>
              <div style="font-size:9.5px;color:${stCol};font-weight:700;">${leftTxt} • Last ${fmtNum(m.last_hmr, 0)}h</div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    document.getElementById('btnCloseCdMcStrip')?.addEventListener('click', () => {
      mlState.cdSelectedMat = null;
      strip.style.display = 'none';
    });
  }

  function renderCategoryDrawer() {
    if (!mlState.cdOpen || !mlState.cdCategory) return;
    const allRaw = mlState.lastAllRaw || computeScopedMaterials(true);

    // Populate Category Switcher dropdown with all 12 categories
    const swSel = document.getElementById('mlCdCatSwitch');
    if (swSel) {
      const catCounts = {};
      allRaw.forEach(r => {
        const c = r.material_category || 'General & Other Spares';
        catCounts[c] = (catCounts[c] || 0) + 1;
      });
      swSel.innerHTML = Object.entries(catCounts)
        .sort((a, b) => b[1] - a[1])
        .map(([c, n]) => `<option value="${esc(c)}">${esc(c)} (${n})</option>`)
        .join('');
      swSel.value = mlState.cdCategory;
    }

    const fleetOrder = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
    const isHmr = mlState.cdUnit === 'hmr';
    const uWord = isHmr ? 'HMR' : 'Days';
    const uShort = isHmr ? 'h' : 'd';
    const getVal = (st) => isHmr ? st.avgHmr : st.avgDays;

    const catItemsAll = allRaw.filter(r => (r.material_category || 'General & Other Spares') === mlState.cdCategory);
    const rows = [];

    catItemsAll.forEach(item => {
      if (mlState.cdBasis === 'EXACT' && item.life_basis !== 'Exact HMR') return;
      if (mlState.cdBasis === 'REPEAT' && item.intervals_count < 1) return;

      const scopedMachines = item._machines.filter(m => {
        if (mlState.cdFleet !== 'ALL' && m.equipment !== mlState.cdFleet) return false;
        if (mlState.cdCohort !== 'ALL' && m.cohort !== mlState.cdCohort) return false;
        return true;
      });
      if (!scopedMachines.length) return;

      // Recompute status for the drawer's fleet/cohort slice
      let ov = 0, d30 = 0, d90 = 0, hl = 0, dm = 0;
      const nonDm = scopedMachines.filter(m => m.status !== 'dormant');
      const pool = nonDm.length ? nonDm : scopedMachines;
      let worst = pool[0];
      scopedMachines.forEach(m => {
        if (m.status === 'overdue') ov++;
        else if (m.status === 'due_30') d30++;
        else if (m.status === 'due_90') d90++;
        else if (m.status === 'dormant') dm++;
        else hl++;
      });
      pool.forEach(m => { if (m.est_days_left < worst.est_days_left) worst = m; });
      const status = ov > 0 ? 'overdue' : (d30 > 0 ? 'due_30' : (d90 > 0 ? 'due_90' : (hl > 0 ? 'healthy' : 'dormant')));

      if (mlState.cdStatus !== 'ALL' && status !== mlState.cdStatus) return;

      const stats = computeMachineGroupHmr(scopedMachines, item.avg_life_hmr, item.avg_daily_hrs);
      if (!stats || !matchesCdLifeFilter(stats)) return;

      if (mlState.cdSearch) {
        const hay = `${item.material} ${item.description} ${item.sub_category} ${scopedMachines.map(m => `${m.mc} ${m.equipment}`).join(' ')}`.toLowerCase();
        if (!hay.includes(mlState.cdSearch)) return;
      }

      const fleetsUsed = fleetOrder.filter(eq => scopedMachines.some(m => m.equipment === eq));
      rows.push({
        raw: item,
        material: item.material,
        description: item.description,
        life_basis: item.life_basis,
        totalSpend: Number(item.total_spend) || 0,
        vmiAvail: item.vmi_avail,
        vmiAction: item._vmiAction,
        status,
        minDaysLeft: worst.est_days_left,
        worstMc: worst.mc,
        fleetsUsed,
        scopedMachines,
        ...stats
      });
    });

    // Sort
    const stWeight = { overdue: 0, due_30: 1, due_90: 2, healthy: 3, dormant: 4 };
    rows.sort((a, b) => {
      if (mlState.cdSort === 'life_asc') return getVal(a) - getVal(b);
      if (mlState.cdSort === 'spend_desc') return b.totalSpend - a.totalSpend;
      if (mlState.cdSort === 'units_desc') return (b.unitCount - a.unitCount) || (getVal(b) - getVal(a));
      if (mlState.cdSort === 'urgent') return (stWeight[a.status] - stWeight[b.status]) || (a.minDaysLeft - b.minDaysLeft);
      return getVal(b) - getVal(a);
    });

    mlState.cdLastRows = rows;

    // Header & KPIs
    const titleEl = document.getElementById('mlCdTitle');
    const subEl = document.getElementById('mlCdSub');
    if (titleEl) titleEl.textContent = `${mlState.cdCategory} — Full Material Deep-Dive`;
    if (subEl) {
      const fTag = mlState.cdFleet === 'ALL' ? 'All Fleets' : `${mlState.cdFleet} Fleet`;
      const cTag = mlState.cdCohort === 'ALL' ? 'Old + New' : mlState.cdCohort;
      subEl.textContent = `${rows.length} of ${catItemsAll.length} materials shown • Scope: ${fTag} (${cTag}) • Metric: ${isHmr ? 'Hours (HMR)' : 'Days'}`;
    }

    // Render Prev/Next Category Navigation Bar inside #mlCatDrawer
    const mlDr = document.getElementById('mlCatDrawer');
    const mlHdr = mlDr?.querySelector('.ml-cd-header');
    if (mlDr && mlHdr) {
      let stepBar = mlDr.querySelector('.drawer-step-bar');
      if (!stepBar) {
        stepBar = document.createElement('div');
        stepBar.className = 'drawer-step-bar';
        mlHdr.insertAdjacentElement('afterend', stepBar);
      }
      const allCats = Array.from(new Set((getData().materialLife || []).map(m => m.material_category || 'General & Other Spares').filter(Boolean))).sort();
      const cIdx = allCats.indexOf(mlState.cdCategory);
      const prevCat = cIdx > 0 ? allCats[cIdx - 1] : null;
      const nextCat = cIdx >= 0 && cIdx < allCats.length - 1 ? allCats[cIdx + 1] : null;
      stepBar.innerHTML = `
        <div class="abp-mnav-left">
          <button type="button" class="abp-mnav-btn" id="btnMlPrevCat" ${prevCat ? '' : 'disabled'}><i class="fa-solid fa-chevron-left"></i> ${prevCat ? esc(prevCat) : 'Prev Category'}</button>
          <span class="abp-mnav-pos">${cIdx >= 0 ? cIdx + 1 : 1} / ${Math.max(1, allCats.length)}</span>
          <button type="button" class="abp-mnav-btn" id="btnMlNextCat" ${nextCat ? '' : 'disabled'}>${nextCat ? esc(nextCat) : 'Next Category'} <i class="fa-solid fa-chevron-right"></i></button>
        </div>
        <button type="button" class="abp-mnav-btn" id="btnMlCloseStep"><i class="fa-solid fa-arrow-left"></i> Back to Material Life</button>
      `;
      stepBar.querySelector('#btnMlPrevCat')?.addEventListener('click', () => { if (prevCat) openCategoryDrawer(prevCat); });
      stepBar.querySelector('#btnMlNextCat')?.addEventListener('click', () => { if (nextCat) openCategoryDrawer(nextCat); });
      stepBar.querySelector('#btnMlCloseStep')?.addEventListener('click', closeCategoryDrawer);
    }

    const vals = rows.map(getVal).filter(v => v > 0).sort((a, b) => a - b);
    const catAvgVal = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    const catMedVal = vals.length ? vals[Math.floor(vals.length / 2)] : 0;
    const catAvgOther = rows.length
      ? rows.reduce((s, r) => s + (isHmr ? r.avgDays : r.avgHmr), 0) / rows.length
      : 0;
    const exactCnt = rows.filter(r => r.life_basis === 'Exact HMR').length;
    const smrCnt = rows.filter(r => r.life_basis === 'SMR-Derived').length;
    const firstCnt = rows.length - exactCnt - smrCnt;
    const urgentCnt = rows.filter(r => r.status === 'overdue' || r.status === 'due_30').length;
    const catSpend = rows.reduce((s, r) => s + r.totalSpend, 0);
    const longestR = rows.length ? rows.reduce((b, r) => getVal(r) > getVal(b) ? r : b, rows[0]) : null;
    const shortestR = rows.length ? rows.reduce((b, r) => getVal(r) < getVal(b) ? r : b, rows[0]) : null;

    const kpiEl = document.getElementById('mlCdKpis');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="ml-cd-kpi">
          <div class="ml-cd-kpi-lbl">Materials in View</div>
          <div class="ml-cd-kpi-val">${fmtNum(rows.length)} UMCs</div>
          <div class="ml-cd-kpi-sub">${exactCnt} Exact • ${smrCnt} SMR • ${firstCnt} 1st-Repl</div>
        </div>
        <div class="ml-cd-kpi accent-green">
          <div class="ml-cd-kpi-lbl">Category Avg / Median</div>
          <div class="ml-cd-kpi-val">${vals.length ? `${fmtNum(Math.round(catAvgVal))} / ${fmtNum(Math.round(catMedVal))} ${uShort}` : '—'}</div>
          <div class="ml-cd-kpi-sub">Equiv. Avg ${fmtNum(Math.round(catAvgOther))} ${isHmr ? 'Days' : 'HMR'}</div>
        </div>
        <div class="ml-cd-kpi accent-amber">
          <div class="ml-cd-kpi-lbl">Shortest / Longest</div>
          <div class="ml-cd-kpi-val">${shortestR && longestR ? `${fmtNum(Math.round(getVal(shortestR)))}${uShort} – ${fmtNum(Math.round(getVal(longestR)))}${uShort}` : '—'}</div>
          <div class="ml-cd-kpi-sub">${shortestR ? esc(shortestR.material) : '—'} → ${longestR ? esc(longestR.material) : '—'}</div>
        </div>
        <div class="ml-cd-kpi accent-red">
          <div class="ml-cd-kpi-lbl">Overdue / Due ≤30d</div>
          <div class="ml-cd-kpi-val" style="color:${urgentCnt > 0 ? '#dc2626' : '#059669'};">${fmtNum(urgentCnt)} Parts</div>
          <div class="ml-cd-kpi-sub">Total Spend: <strong>${fmtCur(catSpend)}</strong></div>
        </div>
      `;
    }

    // Bar Graph Inside Drawer (Material Bars OR Fleet-Wise Bars)
    const canvas = document.getElementById('chartMlCdBar');
    const cTitle = document.getElementById('mlCdChartTitle');
    const cSub = document.getElementById('mlCdChartSub');
    const isHoriz = mlState.cdOrient === 'horizontal';

    if (canvas && window.Chart) {
      if (mlState.charts.catDrawerBar) mlState.charts.catDrawerBar.destroy();

      if (mlState.cdChartMode === 'fleets') {
        const fAgg = {};
        rows.forEach(r => {
          r.scopedMachines.forEach(m => {
            if (!fAgg[m.equipment]) fAgg[m.equipment] = { eq: m.equipment, vals: [], mats: new Set() };
            const mH = m.mc_avg_hmr || r.avgHmr;
            const mD = m.mc_avg_days || (m.daily_hrs > 0 ? mH / m.daily_hrs : r.avgDays);
            fAgg[m.equipment].vals.push(isHmr ? mH : mD);
            fAgg[m.equipment].mats.add(r.material);
          });
        });
        const fRows = Object.values(fAgg)
          .map(g => ({
            eq: g.eq,
            avg: g.vals.length ? g.vals.reduce((a, b) => a + b, 0) / g.vals.length : 0,
            matCount: g.mats.size
          }))
          .sort((a, b) => b.avg - a.avg);

        if (cTitle) cTitle.innerHTML = `<i class="fa-solid fa-truck-monster" style="color:var(--brand-blue);"></i> ${esc(mlState.cdCategory)} — Fleet-Wise Avg Life (${uWord})`;
        if (cSub) cSub.textContent = `Average component life across each equipment fleet for ${mlState.cdCategory}`;

        const vScale = {
          beginAtZero: true,
          grid: { color: gridColor() },
          ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10 } },
          title: { display: true, text: isHmr ? 'Avg Life (HMR)' : 'Avg Life (Days)', font: { size: 10, weight: 700 } }
        };
        const cScale = { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } };

        mlState.charts.catDrawerBar = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: fRows.map(f => `${f.eq} (${f.matCount})`),
            datasets: [
              {
                label: `Fleet Avg Life (${uWord})`,
                data: fRows.map(f => Math.round(f.avg)),
                backgroundColor: fRows.map(f => (FLEET_PALETTE[f.eq] || { bg: 'rgba(29,111,242,0.85)' }).bg),
                borderRadius: 6,
                maxBarThickness: 44
              },
              {
                label: `Category Avg (${fmtNum(Math.round(catAvgVal))} ${uWord})`,
                data: fRows.map(() => Math.round(catAvgVal)),
                type: 'line',
                borderColor: '#f59e0b',
                borderDash: [6, 4],
                borderWidth: 2,
                pointRadius: 0
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: isHoriz ? 'y' : 'x',
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    if (ctx.datasetIndex === 1) return `Category Avg: ${fmtNum(ctx.raw)} ${uWord}`;
                    const f = fRows[ctx.dataIndex];
                    return `${f.eq}: Avg ${fmtNum(Math.round(f.avg))} ${uWord} across ${f.matCount} UMCs`;
                  }
                }
              }
            },
            scales: isHoriz ? { x: vScale, y: cScale } : { x: cScale, y: vScale }
          }
        });
      } else {
        const chartRows = rows.slice(0, mlState.cdBarLimit);
        if (cTitle) cTitle.innerHTML = `<i class="fa-solid fa-chart-column" style="color:var(--brand-blue);"></i> ${esc(mlState.cdCategory)} — Material-Wise Avg Life (${uWord})`;
        if (cSub) cSub.textContent = `Showing ${chartRows.length} of ${rows.length} materials • Click any bar to inspect individual serial numbers below`;

        const labels = chartRows.map(r => {
          const shortD = r.description.length > 18 ? r.description.slice(0, 17) + '…' : r.description;
          return isHoriz ? `${r.material} • ${shortD}` : shortD;
        });

        const vScale = {
          beginAtZero: true,
          grid: { color: gridColor() },
          ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10 } },
          title: { display: true, text: isHmr ? 'Average Life (HMR)' : 'Average Life (Days)', font: { size: 10, weight: 700 } }
        };
        const cScale = {
          grid: { display: false },
          ticks: {
            font: { size: isHoriz ? 9.5 : 9, weight: 600 },
            autoSkip: chartRows.length > 30,
            maxRotation: isHoriz ? 0 : 42,
            minRotation: isHoriz ? 0 : 22
          }
        };

        mlState.charts.catDrawerBar = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: `Material Avg Life (${uWord})`,
                data: chartRows.map(r => Math.round(getVal(r))),
                backgroundColor: chartRows.map(r => {
                  if (r.material === mlState.cdSelectedMat) return 'rgba(245, 158, 11, 0.94)';
                  return getVal(r) >= catAvgVal ? 'rgba(16, 185, 129, 0.84)' : 'rgba(29, 111, 242, 0.84)';
                }),
                borderRadius: 5,
                maxBarThickness: 32
              },
              {
                label: `Category Avg (${fmtNum(Math.round(catAvgVal))} ${uWord})`,
                data: chartRows.map(() => Math.round(catAvgVal)),
                type: 'line',
                borderColor: '#f59e0b',
                borderDash: [6, 4],
                borderWidth: 2,
                pointRadius: 0
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: isHoriz ? 'y' : 'x',
            onClick: (_evt, elements) => {
              if (!elements || !elements.length) return;
              const picked = chartRows[elements[0].index];
              if (!picked) return;
              mlState.cdSelectedMat = picked.material;
              renderCdMcStrip(picked);
              document.querySelectorAll('#tbodyMlCdTable tr').forEach(tr =>
                tr.classList.toggle('pl-row-selected', tr.getAttribute('data-cd-mat') === picked.material)
              );
            },
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
              tooltip: {
                callbacks: {
                  title: (items) => {
                    const r = chartRows[items[0].dataIndex];
                    return r ? `${r.material} — ${r.description}` : '';
                  },
                  label: (ctx) => {
                    if (ctx.datasetIndex === 1) return `Category Avg: ${fmtNum(ctx.raw)} ${uWord}`;
                    const r = chartRows[ctx.dataIndex];
                    return isHmr
                      ? `${fmtNum(r.avgHmr, 0)} HMR (${Math.round(r.avgDays)} Days) • ${r.unitCount} unit${r.unitCount > 1 ? 's' : ''} • ${fmtCur(r.totalSpend)}`
                      : `${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • ${r.unitCount} unit${r.unitCount > 1 ? 's' : ''} • ${fmtCur(r.totalSpend)}`;
                  }
                }
              }
            },
            scales: isHoriz ? { x: vScale, y: cScale } : { x: cScale, y: vScale }
          }
        });
      }
    }

    // Full Materials Table Inside Drawer
    const colPrim = document.getElementById('mlCdColPrim');
    const colSec = document.getElementById('mlCdColSec');
    const badgeEl = document.getElementById('mlCdRowCountBadge');
    const tTitleEl = document.getElementById('mlCdTableTitle');
    const tbody = document.getElementById('tbodyMlCdTable');
    if (colPrim) colPrim.textContent = isHmr ? 'Avg HMR' : 'Avg Days';
    if (colSec) colSec.textContent = isHmr ? 'Avg Days' : 'Avg HMR';
    if (badgeEl) badgeEl.textContent = `${rows.length} Material${rows.length === 1 ? '' : 's'}`;
    if (tTitleEl) tTitleEl.innerHTML = `<i class="fa-solid fa-table-list" style="color:#10b981;"></i> All Materials in ${esc(mlState.cdCategory)}`;

    if (tbody) {
      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">No materials in this category match the active side-panel filters. Click Reset to view all materials.</td></tr>`;
      } else {
        tbody.innerHTML = rows.map(r => {
          const isSel = r.material === mlState.cdSelectedMat;
          const basisCls = r.life_basis === 'Exact HMR' ? 'badge-green'
            : (r.life_basis === 'SMR-Derived' ? 'badge-blue' : 'badge-neutral');
          const diffPct = catAvgVal > 0 ? ((getVal(r) - catAvgVal) / catAvgVal) * 100 : 0;
          const diffCls = diffPct >= 10 ? 'badge-green' : (diffPct <= -15 ? 'badge-red' : 'badge-neutral');
          const stBadge = r.status === 'dormant' ? 'badge-neutral'
            : (r.status === 'overdue' ? 'pl-act-order'
              : (r.status === 'due_30' ? 'pl-act-verify' : (r.status === 'due_90' ? 'badge-blue' : 'pl-act-stock')));
          const stLbl = r.status === 'dormant' ? 'DORMANT'
            : (r.status === 'overdue' ? `OVD ${Math.abs(Math.round(r.minDaysLeft))}d`
              : (r.status === 'due_30' ? `DUE ${Math.round(r.minDaysLeft)}d`
                : (r.status === 'due_90' ? `PLAN ${Math.round(r.minDaysLeft)}d` : `+${Math.round(r.minDaysLeft)}d`)));

          const primTxt = isHmr ? `${fmtNum(r.avgHmr, 0)} h` : `${fmtNum(Math.round(r.avgDays), 0)} d`;
          const primRange = isHmr
            ? (r.minHmr !== r.maxHmr ? `${fmtNum(r.minHmr, 0)}–${fmtNum(r.maxHmr, 0)}h` : (r.observed ? `n=${r.intervals}` : '1st Repl.'))
            : (Math.round(r.minDays) !== Math.round(r.maxDays) ? `${fmtNum(Math.round(r.minDays), 0)}–${fmtNum(Math.round(r.maxDays), 0)}d` : (r.observed ? `n=${r.intervals}` : '1st Repl.'));
          const secTxt = isHmr ? `${fmtNum(Math.round(r.avgDays), 0)} d` : `${fmtNum(r.avgHmr, 0)} h`;

          const fleetTags = r.fleetsUsed.slice(0, 3).map(eq => {
            const p = FLEET_PALETTE[eq] || { bg: '#64748b', short: eq.slice(0, 3) };
            return `<span style="display:inline-block;font-size:9px;padding:1px 4px;border-radius:4px;background:${p.bg};color:#fff;font-weight:700;margin:1px 2px 0 0;">${p.short}</span>`;
          }).join('');

          const vmiTxt = r.vmiAvail === null ? 'Unmap' : fmtNum(r.vmiAvail);
          return `
            <tr data-cd-mat="${esc(r.material)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}">
              <td>
                <strong style="font-size:11px;">${esc(r.material)}</strong>
                <div style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--text-secondary);" title="${esc(r.description)}">${esc(r.description)}</div>
                <span class="badge ${basisCls}" style="font-size:9px;padding:0 5px;margin-top:2px;">${esc(r.life_basis)}</span>
              </td>
              <td>
                <div>${fleetTags}</div>
                <div style="font-size:9.5px;color:var(--text-muted);margin-top:1px;">${r.unitCount} unit${r.unitCount > 1 ? 's' : ''}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong style="font-size:12px;color:var(--brand-blue);">${primTxt}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">${primRange}</div>
              </td>
              <td class="num" style="white-space:nowrap;font-weight:600;">${secTxt}</td>
              <td class="num"><span class="badge ${diffCls}" style="font-size:9.5px;padding:1px 5px;">${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%</span></td>
              <td style="white-space:nowrap;">
                <span class="badge ${stBadge}" style="font-size:9.5px;padding:1px 6px;">${stLbl}</span>
                <div style="font-size:9.5px;color:var(--text-muted);">${esc(r.worstMc)}</div>
              </td>
              <td class="num" style="white-space:nowrap;">
                <strong>${fmtCur(r.totalSpend)}</strong>
                <div style="font-size:9.5px;color:var(--text-muted);">VMI: ${vmiTxt}</div>
              </td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('tr[data-cd-mat]').forEach(tr => {
          tr.addEventListener('click', () => {
            const mat = tr.getAttribute('data-cd-mat');
            mlState.cdSelectedMat = mat;
            tbody.querySelectorAll('tr').forEach(x => x.classList.remove('pl-row-selected'));
            tr.classList.add('pl-row-selected');
            const found = rows.find(x => x.material === mat);
            if (found) renderCdMcStrip(found);
          });
        });
      }
    }

    // Keep serial-number strip synced if a material is selected
    const selRow = rows.find(r => r.material === mlState.cdSelectedMat) || null;
    renderCdMcStrip(selRow);
  }

  // ==========================================================================
  // SECTION 3: INDIVIDUAL MATERIAL LIFE BY SERIAL NUMBER / EQUIPMENT
  // ==========================================================================
  function renderMaterialDrilldown(item, catAvgMap) {
    const titleEl = document.getElementById('mlDrillTitle');
    const subEl = document.getElementById('mlDrillSub');
    const tbody = document.getElementById('tbodyMlMachineDetail');
    const canvas = document.getElementById('chartMlMachineLife');
    if (!item || !canvas || !tbody) return;

    const isHmr = mlState.lifeUnit === 'hmr';
    const fleetAvgMetric = isHmr ? item.avg_life_hmr : item.avg_life_days;
    const catInfo = catAvgMap[item.material_category];
    const catAvgTxt = catInfo ? `${Math.round(catInfo.avgDays)}d (${fmtNum(catInfo.avgHmr, 0)} HMR)` : '—';
    const slabStepSample = item.equipments.includes('DUMPER') ? 5000 : 3000;
    const estPerSlab = Math.max(1, Math.ceil(slabStepSample / Math.max(100, item.avg_life_hmr)));

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-chart-column" style="color:var(--brand-blue);"></i> ${esc(item.material)} — ${esc(item.description)} <span class="badge badge-blue" style="margin-left:6px;">${esc(item.material_category)}</span>`;
    }
    if (subEl) {
      subEl.innerHTML = `Fleet Avg Life: <strong>${Math.round(item.avg_life_days)} Days (${fmtNum(item.avg_life_hmr, 0)} HMR)</strong> • Category Avg: <strong>${catAvgTxt}</strong> • Next-Slab Freq: <strong>~${estPerSlab}×/slab</strong> • VMI: <strong>${item.vmi_avail === null ? 'Unmapped' : fmtNum(item.vmi_avail)}</strong>`;
    }

    const machines = item._machines.slice().sort((a, b) => {
      if (mlState.drillChartMode === 'life') {
        const va = isHmr ? (a.mc_avg_hmr || item.avg_life_hmr) : (a.mc_avg_days || item.avg_life_days);
        const vb = isHmr ? (b.mc_avg_hmr || item.avg_life_hmr) : (b.mc_avg_days || item.avg_life_days);
        return va - vb; // shortest-life serial numbers first so underperformers jump out!
      }
      return a.est_days_left - b.est_days_left;
    });

    if (window.Chart) {
      if (mlState.charts.machineDetail) mlState.charts.machineDetail.destroy();
      const labels = machines.map(m => `${m.mc} (${m.cohort === 'New Fleet' ? 'New' : 'Old'})`);

      if (mlState.drillChartMode === 'life') {
        const indVals = machines.map(m => {
          const val = isHmr
            ? (m.mc_avg_hmr || item.avg_life_hmr)
            : (m.mc_avg_days || (m.daily_hrs > 0 ? item.avg_life_hmr / m.daily_hrs : item.avg_life_days));
          return Math.round(val);
        });
        const avgLine = machines.map(() => Math.round(fleetAvgMetric));

        mlState.charts.machineDetail = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: `Individual M/C Life (${unitSuffix()})`,
                data: indVals,
                backgroundColor: machines.map((m, idx) => {
                  if (!m.mc_avg_hmr) return 'rgba(148, 163, 184, 0.55)'; // single-event fleet est
                  return indVals[idx] >= fleetAvgMetric ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 68, 68, 0.80)';
                }),
                borderRadius: 5
              },
              {
                label: `Material Fleet Avg (${fmtNum(Math.round(fleetAvgMetric))} ${unitSuffix()})`,
                data: avgLine,
                type: 'line',
                borderColor: '#1d6ff2',
                borderDash: [6, 4],
                borderWidth: 2.2,
                pointRadius: 0
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    if (ctx.datasetIndex === 1) return `Fleet Avg: ${fmtNum(ctx.raw)} ${unitSuffix()}`;
                    const m = machines[ctx.dataIndex];
                    const tag = m.mc_avg_hmr ? `Observed (${m.mc_intervals} intervals)` : 'Est. (1 event only)';
                    return `${m.mc} (${m.equipment}): ${fmtNum(ctx.raw)} ${unitSuffix()} — ${tag}`;
                  }
                }
              }
            },
            scales: {
              x: { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
              y: {
                beginAtZero: true,
                grid: { color: gridColor() },
                ticks: { callback: v => `${fmtNum(v)} ${isHmr ? 'h' : 'd'}`, font: { size: 10.5 } }
              }
            }
          }
        });
      } else {
        mlState.charts.machineDetail = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [{
              label: 'Elapsed Component Life (%)',
              data: machines.map(m => Math.min(200, Math.round(m.elapsed_pct))),
              backgroundColor: machines.map(m =>
                m.status === 'dormant' ? 'rgba(148, 163, 184, 0.55)'
                  : (m.status === 'overdue' ? 'rgba(239, 68, 68, 0.85)'
                    : (m.status === 'due_30' ? 'rgba(245, 158, 11, 0.85)'
                      : (m.status === 'due_90' ? 'rgba(29, 111, 242, 0.82)' : 'rgba(16, 185, 129, 0.82)')))
              ),
              borderRadius: 5
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    const m = machines[ctx.dataIndex];
                    return `Elapsed: ${Math.round(m.elapsed_pct)}% (${fmtNum(m.elapsed_hmr, 0)} / ${fmtNum(item.avg_life_hmr, 0)} HMR)`;
                  }
                }
              }
            },
            scales: {
              x: { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
              y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${v}%`, font: { size: 10.5 } } }
            }
          }
        });
      }
    }

    tbody.innerHTML = machines.map(m => {
      const stBadge = m.status === 'dormant' ? 'badge-neutral'
        : (m.status === 'overdue' ? 'pl-act-order'
          : (m.status === 'due_30' ? 'pl-act-verify' : (m.status === 'due_90' ? 'badge-blue' : 'pl-act-stock')));
      const stLbl = m.status === 'dormant' ? 'DORMANT'
        : (m.status === 'overdue' ? 'OVERDUE'
          : (m.status === 'due_30' ? 'DUE ≤30d' : (m.status === 'due_90' ? 'PLAN ≤90d' : 'HEALTHY')));

      const indVal = isHmr ? m.mc_avg_hmr : m.mc_avg_days;
      const vsPct = (indVal && fleetAvgMetric > 0) ? ((indVal - fleetAvgMetric) / fleetAvgMetric) * 100 : null;
      const vsBadge = vsPct === null
        ? `<span class="badge badge-neutral">1 Event</span>`
        : `<span class="badge ${vsPct >= 5 ? 'badge-green' : (vsPct <= -10 ? 'badge-red' : 'badge-neutral')}">${vsPct >= 0 ? '+' : ''}${vsPct.toFixed(0)}%</span>`;

      const indDisp = m.mc_avg_hmr
        ? `<strong>${Math.round(m.mc_avg_days || 0)} d</strong> <div style="font-size:10px;color:var(--text-muted);">${fmtNum(m.mc_avg_hmr, 0)} HMR (n=${m.mc_intervals})</div>`
        : `<span style="color:var(--text-muted); font-size:11px;">~${Math.round(item.avg_life_days)} d (Est.)</span>`;

      return `
        <tr>
          <td><strong>${esc(m.mc)}</strong> <span class="badge badge-neutral" style="font-size:9.5px;padding:1px 5px;">${m.cohort === 'New Fleet' ? 'New' : 'Old'}</span></td>
          <td>${esc(m.equipment)}<div style="font-size:10px;color:var(--text-muted);">${esc(m.cust_no)}</div></td>
          <td class="num">${indDisp}</td>
          <td class="num">${vsBadge}</td>
          <td class="num">${fmtNum(m.last_hmr, 0)}<div style="font-size:10px;color:var(--text-muted);">${esc(m.last_date || '—')}</div></td>
          <td class="num" style="font-weight:700; color:${m.status === 'dormant' ? 'var(--text-muted)' : (m.est_days_left <= 0 ? '#dc2626' : (m.est_days_left <= 30 ? '#d97706' : '#059669'))};">${m.status === 'dormant' ? 'Dormant' : (m.est_days_left <= 0 ? `${Math.round(m.est_days_left)} d` : `+${Math.round(m.est_days_left)} d`)}</td>
          <td><span class="badge ${stBadge}">${stLbl}</span></td>
        </tr>
      `;
    }).join('');
  }

  // ==========================================================================
  // MASTER RENDER LOOP
  // ==========================================================================
  function renderMaterialLife() {
    const panel = document.getElementById('view-material-life');
    if (!panel) return;
    initControlsOnce();

    // 1. All scoped ignoring matCategory (for Category Dropdown always showing all 12 categories including Tyres/Rims, + Category Summary Chart)
    const allRawIgnoringCat = computeScopedMaterials(true);
    const allIgnoringCat = applyBasisAndLifeFilters(allRawIgnoringCat);
    populateCategoryDropdown(allRawIgnoringCat);

    // 2. Scoped including active matCategory
    const scopedAll = computeScopedMaterials(false);
    const basisAndLifeFiltered = applyBasisAndLifeFilters(scopedAll);
    populateMaterialDropdown(basisAndLifeFiltered);

    // 3. Apply text search & specific material pick
    const searchFiltered = basisAndLifeFiltered.filter(r => {
      if (mlState.materialPick !== 'ALL' && r.material !== mlState.materialPick) return false;
      if (mlState.searchQuery) {
        const hay = `${r.material} ${r.umc_no || ''} ${r.description} ${r.material_category} ${r.sub_category} ${r.category} ${r._machines.map(m => m.mc).join(' ')}`.toLowerCase();
        if (!hay.includes(mlState.searchQuery)) return false;
      }
      return true;
    });

    // 4. KPIs
    const exactCnt = searchFiltered.filter(r => r.life_basis === 'Exact HMR').length;
    const derivedCnt = searchFiltered.filter(r => r.life_basis === 'SMR-Derived').length;
    const daysArr = searchFiltered.map(r => r.avg_life_days).filter(v => v > 0).sort((a, b) => a - b);
    const hmrArr = searchFiltered.map(r => r.avg_life_hmr).filter(v => v > 0).sort((a, b) => a - b);
    const avgDays = daysArr.length ? daysArr.reduce((a, b) => a + b, 0) / daysArr.length : 0;
    const avgHmr = hmrArr.length ? hmrArr.reduce((a, b) => a + b, 0) / hmrArr.length : 0;
    const medDays = daysArr.length ? daysArr[Math.floor(daysArr.length / 2)] : 0;

    const urgentItems = searchFiltered.filter(r => r._overallStatus === 'overdue' || r._overallStatus === 'due_30');
    const orderNowItems = searchFiltered.filter(r => r._vmiAction === 'ORDER NOW' || r._vmiAction === 'VERIFY & ORDER');
    const reorderSpend = orderNowItems.reduce((s, r) => s + r._reorderCost, 0);

    const kpiEl = document.getElementById('mlKpiGrid');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Filtered Materials</span><i class="fa-solid fa-heart-pulse"></i></div>
          <div class="pl-kpi-val">${fmtNum(searchFiltered.length)} UMCs</div>
          <div class="pl-kpi-sub"><strong>${exactCnt}</strong> Exact HMR • <strong>${derivedCnt}</strong> SMR-Derived</div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Mean / Median Part Life</span><i class="fa-solid fa-hourglass-half"></i></div>
          <div class="pl-kpi-val">${avgDays > 0 ? `${fmtNum(avgDays, 0)} d / ${fmtNum(medDays, 0)} d` : '—'}</div>
          <div class="pl-kpi-sub">Avg <strong>${fmtNum(avgHmr, 0)} HMR</strong> across filtered scope</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>Active Overdue / Due ≤30d</span><i class="fa-solid fa-bell"></i></div>
          <div class="pl-kpi-val" style="color:#dc2626;">${fmtNum(urgentItems.length)} Parts</div>
          <div class="pl-kpi-sub">Dormant/superseded units cleanly excluded</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>30-Day Life Reorder Value</span><i class="fa-solid fa-truck-fast"></i></div>
          <div class="pl-kpi-val">${fmtCur(reorderSpend)}</div>
          <div class="pl-kpi-sub"><strong>${orderNowItems.length}</strong> UMCs require VMI order / verification</div>
        </div>
      `;
    }

    // 5. Render Equipment-Wise, Category-Wise & Featured Material-Wise Fleet Avg Hours sections
    mlState.lastAllRaw = allRawIgnoringCat;
    renderEquipmentLifeSection(searchFiltered);
    const catAvgMap = renderCategoryLifeSection(allIgnoringCat, allRawIgnoringCat);
    renderMaterialFleetHoursSection(allRawIgnoringCat, catAvgMap);
    if (mlState.cdOpen) renderCategoryDrawer();

    // 6. Status Pills & Watchlist Table
    const setPill = (k, lbl) => {
      const btn = document.querySelector(`#mlStatusPills .seg-btn[data-mlst="${k}"]`);
      if (btn) btn.textContent = lbl;
    };
    setPill('ALL', `All (${searchFiltered.length})`);
    setPill('overdue', `Overdue (${searchFiltered.filter(r => r._overallStatus === 'overdue').length})`);
    setPill('due_30', `Due ≤30d (${searchFiltered.filter(r => r._overallStatus === 'due_30').length})`);
    setPill('due_90', `Plan 31–90d (${searchFiltered.filter(r => r._overallStatus === 'due_90').length})`);
    setPill('healthy', `Healthy (${searchFiltered.filter(r => r._overallStatus === 'healthy').length})`);
    setPill('dormant', `Dormant (${searchFiltered.filter(r => r._overallStatus === 'dormant').length})`);

    const tableRows = searchFiltered.filter(r =>
      mlState.statusFilter === 'ALL' || r._overallStatus === mlState.statusFilter
    ).sort((a, b) => {
      const stW = { overdue: 0, due_30: 1, due_90: 2, healthy: 3, dormant: 4 };
      if (stW[a._overallStatus] !== stW[b._overallStatus]) return stW[a._overallStatus] - stW[b._overallStatus];
      return b.total_spend - a.total_spend;
    });

    mlState.lastExportRows = tableRows;

    if (mlState.materialPick !== 'ALL') {
      mlState.selectedMaterial = mlState.materialPick;
    } else if (!mlState.selectedMaterial || !tableRows.some(r => r.material === mlState.selectedMaterial)) {
      mlState.selectedMaterial = tableRows[0]?.material || searchFiltered[0]?.material || null;
    }

    const tbody = document.getElementById('tbodyMaterialLife');
    if (tbody) {
      if (!tableRows.length) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:24px; color:var(--text-muted);">No materials match the active Avg Life / Category filters. Click the reset icon to clear filters.</td></tr>`;
      } else {
        tbody.innerHTML = tableRows.slice(0, 150).map(r => {
          const isSel = r.material === mlState.selectedMaterial;
          const basisCls = r.life_basis === 'Exact HMR' ? 'badge-green'
            : (r.life_basis === 'SMR-Derived' ? 'badge-blue' : 'badge-neutral');
          const actCls = r._vmiAction === 'ORDER NOW' ? 'pl-act-order'
            : (r._vmiAction === 'DORMANT' ? 'badge-neutral'
              : (r._vmiAction.includes('VERIFY') || r._vmiAction === 'PLAN REORDER' ? 'pl-act-verify' : 'pl-act-stock'));

          const catInfo = catAvgMap[r.material_category];
          const catRef = catInfo ? (mlState.lifeUnit === 'hmr' ? catInfo.avgHmr : catInfo.avgDays) : 0;
          const vsCatPct = catRef > 0 ? ((getLifeVal(r) - catRef) / catRef) * 100 : 0;
          const vsCatCls = vsCatPct >= 10 ? 'badge-green' : (vsCatPct <= -15 ? 'badge-red' : 'badge-neutral');

          const pctCapped = Math.min(100, Math.max(0, r._maxElapsedPct));
          const barCol = r._overallStatus === 'dormant' ? '#94a3b8'
            : (r._overallStatus === 'overdue' ? '#ef4444'
              : (r._overallStatus === 'due_30' ? '#f59e0b' : (r._overallStatus === 'due_90' ? '#1d6ff2' : '#10b981')));

          const daysTxt = r._overallStatus === 'dormant'
            ? `<span style="color:var(--text-muted); font-size:11px;">Dormant</span>`
            : (r._minDaysLeft <= 0
              ? `<span style="color:#dc2626; font-weight:800;">Overdue (${Math.abs(Math.round(r._minDaysLeft))}d)</span>`
              : (r._minDaysLeft <= 30
                ? `<span style="color:#d97706; font-weight:800;">${Math.round(r._minDaysLeft)} d left</span>`
                : `<span style="color:#059669; font-weight:700;">${Math.round(r._minDaysLeft)} d left</span>`));

          const vmiTxt = r.vmi_avail === null
            ? `<span style="color:var(--text-muted); font-size:10.5px;">Unmapped</span>`
            : `<strong style="color:${r._vmiAction === 'ORDER NOW' ? '#dc2626' : '#059669'};">${fmtNum(r.vmi_avail)}</strong>`;

          return `
            <tr data-ml-mat="${esc(r.material)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}">
              <td>
                <strong>${esc(r.material)}</strong>
                <div><span class="badge ${basisCls}" style="font-size:9.5px; padding:1px 6px; margin-top:2px;">${esc(r.life_basis)}${r.intervals_count > 0 ? ` (n=${r.intervals_count})` : ''}</span></div>
              </td>
              <td>
                <div style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;" title="${esc(r.description)}">${esc(r.description)}</div>
                <span class="badge badge-neutral" style="font-size:9.5px; padding:1px 6px; margin-top:2px;">${esc(r.material_category)}</span>
              </td>
              <td class="num"><strong>${fmtNum(r.avg_life_hmr, 0)}</strong></td>
              <td class="num"><strong style="font-size:12px; color:var(--brand-blue);">${fmtNum(r.avg_life_days, 0)} d</strong></td>
              <td><span class="badge ${vsCatCls}" title="Compared vs ${esc(r.material_category)} Avg">${vsCatPct >= 0 ? '+' : ''}${vsCatPct.toFixed(0)}%</span></td>
              <td style="min-width:110px;">
                <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:700;margin-bottom:3px;">
                  <span>${esc(r._worstMc)}</span>
                  <span>${Math.round(r._maxElapsedPct)}%</span>
                </div>
                <div class="pl-progress-track">
                  <div class="pl-progress-fill" style="width:${pctCapped}%; background:${barCol};"></div>
                </div>
              </td>
              <td style="white-space:nowrap;">${daysTxt}</td>
              <td class="num">${vmiTxt}</td>
              <td class="num">
                <strong>${r._reorderQty > 0 ? fmtNum(r._reorderQty) : '0'}</strong>
                <div style="font-size:10px;color:var(--text-muted);">${r._reorderCost > 0 ? fmtCur(r._reorderCost) : '—'}</div>
              </td>
              <td><span class="badge ${actCls}">${esc(r._vmiAction)}</span></td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('tr[data-ml-mat]').forEach(tr => {
          tr.addEventListener('click', () => {
            mlState.selectedMaterial = tr.getAttribute('data-ml-mat');
            tbody.querySelectorAll('tr').forEach(x => x.classList.remove('pl-row-selected'));
            tr.classList.add('pl-row-selected');
            const found = tableRows.find(r => r.material === mlState.selectedMaterial) || searchFiltered.find(r => r.material === mlState.selectedMaterial);
            if (found) renderMaterialDrilldown(found, catAvgMap);
            document.getElementById('mlDrilldownCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        });
      }
    }

    // 7. Render Individual Material Serial-Number Life Graph & Table
    const activeItem = tableRows.find(r => r.material === mlState.selectedMaterial) || searchFiltered[0] || null;
    if (activeItem) renderMaterialDrilldown(activeItem, catAvgMap);
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    const prevEquip = mlState.dashEquipment;
    const prevCohort = mlState.dashCohort;
    mlState.currencyMode = dashState.currencyMode || 'M';
    mlState.darkMode = Boolean(dashState.darkMode);
    mlState.dashCohort = dashState.fleetCohort || 'ALL';
    mlState.dashEquipment = dashState.equipment || 'ALL';
    mlState.dashMc = dashState.mc || 'ALL';
    mlState.dashCategory = dashState.category || 'ALL';
    mlState.dashSubCategory = dashState.subCategory || 'ALL';

    // Sync bar graph Fleet / Cohort filter when top equipment bar or sidebar cohort changes
    if (mlState.dashEquipment !== prevEquip) {
      mlState.mfFleet = mlState.dashEquipment;
      const fSel = document.getElementById('mlMfFleetFilter');
      if (fSel) fSel.value = mlState.mfFleet;
    }
    if (mlState.dashCohort !== prevCohort) {
      mlState.mfCohort = mlState.dashCohort;
      const cSel = document.getElementById('mlMfCohortFilter');
      if (cSel) cSel.value = mlState.mfCohort;
    }

    if (dashState.activeView === 'material-life' || dashState.activeView === 'all') {
      renderMaterialLife();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(mlState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  function getCopilotMaterialLifeContext(scope = {}) {
    const data = getData();
    const all = data.materialLife || [];
    const filtered = all.filter(item => {
      if (scope.equipment && scope.equipment !== 'ALL' && !(item.equipments || []).includes(scope.equipment)) return false;
      if (scope.mc && scope.mc !== 'ALL' && !(item.machines || []).some(m => m.mc === scope.mc)) return false;
      return true;
    });
    const exactRepeat = filtered.filter(r => r.life_basis === 'Exact HMR' && r.intervals_count >= 2);
    const overdueOrder = filtered.filter(r => r.vmi_action === 'ORDER NOW' || r.vmi_action === 'VERIFY & ORDER')
      .sort((a, b) => b.reorder_cost - a.reorder_cost);
    return {
      totalTrackedMaterials: filtered.length,
      exactHmrVerifiedCount: exactRepeat.length,
      topVerifiedLifespans: exactRepeat.slice(0, 12).map(r => ({
        umc: r.material, desc: r.description, materialCategory: r.material_category, subCategory: r.sub_category,
        intervals: r.intervals_count, avgLifeHmr: r.avg_life_hmr, avgLifeDays: r.avg_life_days,
        vmiAvail: r.vmi_avail, overdueUnits: r.overdue_units, minDaysLeft: r.min_days_left, action: r.vmi_action
      })),
      topUrgentReorders: overdueOrder.slice(0, 10).map(r => ({
        umc: r.material, desc: r.description, materialCategory: r.material_category,
        avgLifeDays: r.avg_life_days, avgLifeHmr: r.avg_life_hmr,
        overdueUnits: r.overdue_units, due30Units: r.due30_units,
        vmiAvail: r.vmi_avail, reorderQty: r.reorder_qty, reorderCost: Math.round(r.reorder_cost)
      }))
    };
  }

  window.KIM_MATERIAL_LIFE = {
    renderMaterialLife,
    syncFromDashboard,
    onViewActivated: () => { renderMaterialLife(); resizeCharts(); },
    resizeCharts,
    getCopilotMaterialLifeContext
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
