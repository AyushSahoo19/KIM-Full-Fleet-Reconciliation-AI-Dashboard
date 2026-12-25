// ============================================================================
// KIM PART LIFE EXPLORER — DEDICATED MATERIAL-SPECIFIC LIFE & BENCHMARK TAB
// Triggered on clicking any material in Slab & Year -> Section 2 Slab Breakdown
// or directly via the Part Life tab & UMC / Material Search Bar.
// Visualizes Hours (HMR) / Days of life across every Machine (M/C) and Slab,
// Highest Benchmarked Life, Average Life, Lowest Life, and Replacement Audit.
// ============================================================================

(function () {
  const pleState = {
    initialized: false,
    material: null,          // Selected UMC code
    unit: 'hmr',             // 'hmr' (default: Hours of Life) | 'days'
    cohort: 'ALL',           // 'ALL' | 'Old Fleet' | 'New Fleet'
    fleet: 'ALL',            // Synced from top global equipment bar
    currencyMode: 'M',
    darkMode: false,
    searchText: '',
    sourceView: 'analytics',
    lastCsvRows: [],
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
    if (pleState.currencyMode === 'INR') {
      if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + ' Cr';
      if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + ' L';
      return sign + '₹' + abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }
    if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '₹' + abs.toFixed(0);
  }

  function fmtNum(val, dec = 0) {
    return (Number(val) || 0).toLocaleString('en-IN', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec
    });
  }

  function gridColor() {
    return pleState.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  }

  function slabNum(s) {
    const m = String(s || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  const EQ_SHORT = {
    'DUMPER': 'DMP',
    'TRACK DOZER': 'TDZ',
    'WHEEL LOADER': 'WLD',
    'WHEEL DOZER': 'WDZ',
    'GRADER': 'GRD',
    'WATER SPRINKLER': 'SPK'
  };

  function getScopedRows() {
    const cc = getData().capConsumption || [];
    return cc.filter(r => {
      if (!r.material) return false;
      if (!r.equipment || r.equipment === 'OTHER') return false;
      if (pleState.fleet !== 'ALL' && r.equipment !== pleState.fleet) return false;
      if (pleState.cohort !== 'ALL' && r.fleet_cohort !== pleState.cohort) return false;
      return true;
    });
  }

  // Build searchable catalog of all materials in current scope (sorted by multi-machine / PO richness)
  function buildMaterialCatalog(rows) {
    const mlMap = {};
    (getData().materialLife || []).forEach(m => { mlMap[m.material] = m; });

    const map = {};
    rows.forEach(r => {
      const k = r.material;
      if (!map[k]) {
        const ml = mlMap[k];
        map[k] = {
          material: k,
          umcNo: r.umc_no || ml?.umc_no || '',
          description: r.description || ml?.description || k,
          subCat: r.sub_category || ml?.sub_category || 'Maintenance Consumable',
          category: r.category || 'Cap Consumption',
          pos: 0,
          qty: 0,
          spend: 0,
          mcs: new Set(),
          slabs: new Set(),
          fleets: new Set(),
          avgHmr: Number(ml?.avg_life_hmr) || 0,
          avgDays: Number(ml?.avg_life_days) || 0,
          intervals: Number(ml?.intervals_count) || 0
        };
      }
      const g = map[k];
      if (!g.umcNo && r.umc_no) g.umcNo = r.umc_no;
      g.pos += 1;
      g.qty += Number(r.qty) || 0;
      g.spend += Number(r.total_consumption) || 0;
      if (r.mc) g.mcs.add(r.mc);
      if (r.slab && r.slab !== 'Unassigned') g.slabs.add(r.slab);
      if (r.equipment) g.fleets.add(r.equipment);
    });

    return Object.values(map).sort((a, b) =>
      (b.intervals - a.intervals) || (b.mcs.size - a.mcs.size) || (b.pos - a.pos) || (b.spend - a.spend)
    );
  }

  // Compute complete machine-wise & slab-wise life analytics for one selected material
  function analyzeMaterial(materialCode, scopedRows) {
    const fleetMeta = getData().fleetMeta || [];
    const fleetByMc = {};
    fleetMeta.forEach(u => { fleetByMc[u.mc] = u; });

    const ml = (getData().materialLife || []).find(m => m.material === materialCode) || null;
    const allCc = getData().capConsumption || [];

    // Primary rows matching current fleet/cohort; fallback to all fleets if user searched a part outside active fleet
    let matRows = scopedRows.filter(r => r.material === materialCode);
    let expandedAllFleets = false;
    if (!matRows.length) {
      matRows = allCc.filter(r => r.material === materialCode && r.equipment && r.equipment !== 'OTHER');
      expandedAllFleets = matRows.length > 0;
    }

    const firstRow = matRows[0] || {};
    const umcNo = firstRow.umc_no || matRows.find(r => r.umc_no)?.umc_no || ml?.umc_no || '';
    const description = firstRow.description || ml?.description || materialCode;
    const subCat = firstRow.sub_category || ml?.sub_category || 'Maintenance Consumable';
    const category = firstRow.category || ml?.category || 'Cap Consumption';
    const vmiAvail = (ml && ml.vmi_avail !== null && ml.vmi_avail !== undefined)
      ? ml.vmi_avail
      : (matRows.find(r => r.availability !== null && r.availability !== undefined)?.availability ?? null);

    // Group rows by machine
    const byMc = {};
    matRows.forEach(r => {
      if (!r.mc) return;
      if (!byMc[r.mc]) {
        const u = fleetByMc[r.mc] || {};
        byMc[r.mc] = {
          mc: r.mc,
          equipment: r.equipment || u.equipment || 'UNKNOWN',
          model: r.model || u.model || '—',
          cohort: r.fleet_cohort || u.fleet_cohort || 'Old Fleet',
          custNo: r.cust_no || u.cust_no || '—',
          dailyHrs: u.avg_daily_hrs > 0 ? u.avg_daily_hrs : (Number(ml?.avg_daily_hrs) || 8.5),
          maxSmr: Number(u.max_smr) || 0,
          rows: [],
          slabs: new Set(),
          pos: 0,
          qty: 0,
          spend: 0,
          exactHmrCount: 0,
          hmrIntervals: [],
          dayIntervals: []
        };
      }
      const g = byMc[r.mc];
      g.rows.push(r);
      if (r.slab && r.slab !== 'Unassigned') g.slabs.add(r.slab);
      g.pos += 1;
      g.qty += Number(r.qty) || 0;
      g.spend += Number(r.total_consumption) || 0;
      if (r.hmr_source === 'Exact HMR') g.exactHmrCount += 1;
    });

    // Slab buckets
    const slabMap = {};
    const ensureSlab = (s) => {
      if (!slabMap[s]) {
        slabMap[s] = {
          slab: s,
          hmrIntervals: [],
          dayIntervals: [],
          pos: 0,
          qty: 0,
          spend: 0,
          mcs: new Set()
        };
      }
      return slabMap[s];
    };

    matRows.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      const sb = ensureSlab(r.slab);
      sb.pos += 1;
      sb.qty += Number(r.qty) || 0;
      sb.spend += Number(r.total_consumption) || 0;
      if (r.mc) sb.mcs.add(r.mc);
    });

    const eventLog = [];
    const allIntervalsHmr = [];
    const allIntervalsDays = [];
    let bestInterval = null;   // { hmr, days, mc, equipment, slab }
    let worstInterval = null;  // { hmr, days, mc, equipment, slab }

    Object.values(byMc).forEach(m => {
      // Sort chronologically by effective HMR then invoice date
      const validHmr = m.rows.filter(r => Number(r.effective_hmr) > 0);
      validHmr.sort((a, b) => (a.effective_hmr - b.effective_hmr) || String(a.inv_date || '').localeCompare(String(b.inv_date || '')));

      // Cluster same-day or <=35 HMR multi-line PO issues into one replacement event
      const evs = [];
      validHmr.forEach(z => {
        const last = evs[evs.length - 1];
        if (last && (Math.abs(z.effective_hmr - last.hmr) <= 35 || (z.inv_date && z.inv_date === last.date))) {
          last.qty += Number(z.qty) || 0;
          last.spend += Number(z.total_consumption) || 0;
          last.pos += 1;
        } else {
          evs.push({
            hmr: Number(z.effective_hmr),
            hmrSource: z.hmr_source || 'SMR-Derived',
            date: z.inv_date || '',
            slab: z.slab || 'Unassigned',
            qty: Number(z.qty) || 0,
            spend: Number(z.total_consumption) || 0,
            pos: 1
          });
        }
      });

      evs.forEach((ev, idx) => {
        let lifeHmr = null;
        let lifeDays = null;
        if (idx > 0) {
          const dh = ev.hmr - evs[idx - 1].hmr;
          if (dh >= 50) {
            lifeHmr = dh;
            let dd = dh / m.dailyHrs;
            if (ev.date && evs[idx - 1].date) {
              const ms = new Date(ev.date) - new Date(evs[idx - 1].date);
              if (ms > 0) dd = ms / 86400000;
            }
            lifeDays = dd;
            m.hmrIntervals.push(dh);
            m.dayIntervals.push(dd);
            allIntervalsHmr.push(dh);
            allIntervalsDays.push(dd);
            if (ev.slab && ev.slab !== 'Unassigned') {
              const sb = ensureSlab(ev.slab);
              sb.hmrIntervals.push(dh);
              sb.dayIntervals.push(dd);
            }
            if (!bestInterval || dh > bestInterval.hmr) {
              bestInterval = { hmr: dh, days: dd, mc: m.mc, equipment: m.equipment, slab: ev.slab };
            }
            if (!worstInterval || dh < worstInterval.hmr) {
              worstInterval = { hmr: dh, days: dd, mc: m.mc, equipment: m.equipment, slab: ev.slab };
            }
          }
        }
        eventLog.push({
          mc: m.mc,
          equipment: m.equipment,
          cohort: m.cohort,
          slab: ev.slab,
          date: ev.date || '—',
          hmr: ev.hmr,
          hmrSource: ev.hmrSource,
          lifeHmr,
          lifeDays,
          qty: ev.qty,
          spend: ev.spend,
          pos: ev.pos
        });
      });

      // Compute each machine's achieved life (realized interval avg if repeat replacements,
      // or actual HMR at first replacement if single-event major assembly like Engine/Transmission)
      if (!m.hmrIntervals.length) {
        const mlMc = (ml?.machines || []).find(x => x.mc === m.mc);
        const firstEvHmr = (evs.length >= 1 && evs[0].hmr >= 100) ? evs[0].hmr : 0;
        const estH = firstEvHmr || Number(mlMc?.mc_avg_hmr) || (Number(ml?.avg_life_hmr) || 0);
        const estD = estH > 0 ? estH / m.dailyHrs : (Number(ml?.avg_life_days) || 0);
        m.estOnly = !firstEvHmr;
        m.singleEvent = firstEvHmr > 0;
        m.highHmr = estH;
        m.avgHmr = estH;
        m.lowHmr = estH;
        m.highDays = estD;
        m.avgDays = estD;
        m.lowDays = estD;
        if (firstEvHmr > 0 && evs[0].slab && evs[0].slab !== 'Unassigned') {
          const sb = ensureSlab(evs[0].slab);
          sb.hmrIntervals.push(firstEvHmr);
          sb.dayIntervals.push(estD);
        }
      } else {
        m.estOnly = false;
        m.singleEvent = false;
        m.highHmr = Math.max(...m.hmrIntervals);
        m.avgHmr = m.hmrIntervals.reduce((a, b) => a + b, 0) / m.hmrIntervals.length;
        m.lowHmr = Math.min(...m.hmrIntervals);
        m.highDays = Math.max(...m.dayIntervals);
        m.avgDays = m.dayIntervals.reduce((a, b) => a + b, 0) / m.dayIntervals.length;
        m.lowDays = Math.min(...m.dayIntervals);
      }
      m.slabsArr = [...m.slabs].sort((a, b) => slabNum(a) - slabNum(b));
    });

    // Sort machines from Highest Achieved Machine Life -> Lowest Achieved Machine Life
    const machineStats = Object.values(byMc).sort((a, b) =>
      (b.avgHmr - a.avgHmr) || (b.highHmr - a.highHmr) || (b.spend - a.spend)
    );

    // Compare across ALL machines inside the fleet:
    // - Highest Life (Benchmark) = highest achieved life among all machines in that fleet
    // - Fleet Average Life       = mean achieved life across all machines in that fleet
    // - Lowest Observed Life     = lowest achieved life among all machines in that fleet
    const validMachinesHmr = machineStats.filter(m => m.avgHmr > 0);
    const validMachinesDays = machineStats.filter(m => m.avgDays > 0);
    const obsCount = allIntervalsHmr.length;

    const bestMcHmr = validMachinesHmr.length
      ? validMachinesHmr.reduce((best, m) => m.avgHmr > best.avgHmr ? m : best, validMachinesHmr[0])
      : null;
    const worstMcHmr = validMachinesHmr.length
      ? validMachinesHmr.reduce((worst, m) => m.avgHmr < worst.avgHmr ? m : worst, validMachinesHmr[0])
      : null;
    const bestMcDays = validMachinesDays.length
      ? validMachinesDays.reduce((best, m) => m.avgDays > best.avgDays ? m : best, validMachinesDays[0])
      : null;
    const worstMcDays = validMachinesDays.length
      ? validMachinesDays.reduce((worst, m) => m.avgDays < worst.avgDays ? m : worst, validMachinesDays[0])
      : null;

    const fleetHighHmr = bestMcHmr ? bestMcHmr.avgHmr : (Number(ml?.max_life_hmr || ml?.avg_life_hmr) || 0);
    const fleetAvgHmr = validMachinesHmr.length
      ? validMachinesHmr.reduce((s, m) => s + m.avgHmr, 0) / validMachinesHmr.length
      : (Number(ml?.avg_life_hmr) || 0);
    const fleetLowHmr = worstMcHmr ? worstMcHmr.avgHmr : (Number(ml?.min_life_hmr || ml?.avg_life_hmr) || 0);

    const fleetHighDays = bestMcDays ? bestMcDays.avgDays : (Number(ml?.avg_life_days) || 0);
    const fleetAvgDays = validMachinesDays.length
      ? validMachinesDays.reduce((s, m) => s + m.avgDays, 0) / validMachinesDays.length
      : (Number(ml?.avg_life_days) || 0);
    const fleetLowDays = worstMcDays ? worstMcDays.avgDays : fleetAvgDays;

    bestInterval = bestMcHmr ? {
      hmr: bestMcHmr.avgHmr,
      days: bestMcHmr.avgDays,
      mc: bestMcHmr.mc,
      equipment: bestMcHmr.equipment,
      slab: bestMcHmr.slabsArr.length ? bestMcHmr.slabsArr[bestMcHmr.slabsArr.length - 1] : '—'
    } : null;

    worstInterval = worstMcHmr ? {
      hmr: worstMcHmr.avgHmr,
      days: worstMcHmr.avgDays,
      mc: worstMcHmr.mc,
      equipment: worstMcHmr.equipment,
      slab: worstMcHmr.slabsArr.length ? worstMcHmr.slabsArr[0] : '—'
    } : null;

    const bestIntervalDays = bestMcDays ? {
      hmr: bestMcDays.avgHmr,
      days: bestMcDays.avgDays,
      mc: bestMcDays.mc,
      equipment: bestMcDays.equipment,
      slab: bestMcDays.slabsArr.length ? bestMcDays.slabsArr[bestMcDays.slabsArr.length - 1] : '—'
    } : bestInterval;

    const worstIntervalDays = worstMcDays ? {
      hmr: worstMcDays.avgHmr,
      days: worstMcDays.avgDays,
      mc: worstMcDays.mc,
      equipment: worstMcDays.equipment,
      slab: worstMcDays.slabsArr.length ? worstMcDays.slabsArr[0] : '—'
    } : worstInterval;

    const slabStats = Object.values(slabMap)
      .sort((a, b) => slabNum(a.slab) - slabNum(b.slab))
      .map(sb => {
        const cnt = sb.hmrIntervals.length;
        return {
          slab: sb.slab,
          observed: cnt > 0,
          obsCount: cnt,
          pos: sb.pos,
          qty: sb.qty,
          spend: sb.spend,
          unitCount: sb.mcs.size,
          highHmr: cnt ? Math.max(...sb.hmrIntervals) : fleetHighHmr,
          avgHmr: cnt ? sb.hmrIntervals.reduce((a, b) => a + b, 0) / cnt : fleetAvgHmr,
          lowHmr: cnt ? Math.min(...sb.hmrIntervals) : fleetLowHmr,
          highDays: cnt ? Math.max(...sb.dayIntervals) : fleetHighDays,
          avgDays: cnt ? sb.dayIntervals.reduce((a, b) => a + b, 0) / cnt : fleetAvgDays,
          lowDays: cnt ? Math.min(...sb.dayIntervals) : fleetLowDays
        };
      });

    eventLog.sort((a, b) => String(b.date).localeCompare(String(a.date)) || (b.hmr - a.hmr));

    return {
      material: materialCode,
      umcNo,
      description,
      subCat,
      category,
      vmiAvail,
      expandedAllFleets,
      lifeBasis: ml?.life_basis || (obsCount > 0 ? 'Observed HMR' : 'Exposure Est.'),
      obsCount,
      totalPos: matRows.length,
      totalQty: matRows.reduce((s, r) => s + (Number(r.qty) || 0), 0),
      totalSpend: matRows.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0),
      fleetsCount: new Set(machineStats.map(m => m.equipment)).size,
      fleetHighHmr, fleetAvgHmr, fleetLowHmr,
      fleetHighDays, fleetAvgDays, fleetLowDays,
      bestInterval,
      worstInterval,
      bestIntervalDays,
      worstIntervalDays,
      machineStats,
      slabStats,
      eventLog
    };
  }

  function renderSuggestions(catalog) {
    const sugEl = document.getElementById('pleSuggestions');
    if (!sugEl) return;

    const q = (pleState.searchText || '').trim().toLowerCase();
    let matches = catalog;
    if (q) {
      matches = catalog.filter(m =>
        `${m.material} ${m.umcNo || ''} ${m.description} ${m.subCat}`.toLowerCase().includes(q)
      );
    }

    const top = matches.slice(0, 8);
    if (!top.length) {
      sugEl.innerHTML = `<span style="font-size:11px; color:var(--text-muted); padding:2px 6px;">No UMC / material matched "${esc(pleState.searchText)}" in current filter.</span>`;
      return;
    }

    const label = q ? `Matches (${matches.length}):` : 'Quick Inspect Parts:';
    sugEl.innerHTML =
      `<span class="fc-mc-tabs-label" style="margin-right:4px;"><i class="fa-solid fa-magnifying-glass"></i> ${esc(label)}</span>` +
      top.map(m => {
        const isSel = m.material === pleState.material;
        const shortDesc = m.description.length > 26 ? m.description.slice(0, 26) + '…' : m.description;
        return `
          <button type="button" class="fc-mc-tab ${isSel ? 'active' : ''}" data-ple-pick="${esc(m.material)}" title="${esc(m.material)} — ${esc(m.description)} (${m.mcs.size} units, ${m.pos} POs)">
            <strong>${esc(m.material)}</strong>
            <span style="opacity:0.8; font-weight:500;">${esc(shortDesc)}</span>
            <span class="fc-mc-tag">${m.mcs.size} M/C</span>
          </button>
        `;
      }).join('');

    sugEl.querySelectorAll('button[data-ple-pick]').forEach(btn => {
      btn.addEventListener('click', () => {
        pleState.material = btn.getAttribute('data-ple-pick');
        render();
      });
    });
  }

  function executeSearch() {
    const inp = document.getElementById('pleSearchInput');
    pleState.searchText = inp ? inp.value.trim() : '';
    const rows = getScopedRows();
    let catalog = buildMaterialCatalog(rows);
    const q = pleState.searchText.toLowerCase();

    if (q) {
      let matches = catalog.filter(m => `${m.material} ${m.umcNo || ''} ${m.description} ${m.subCat}`.toLowerCase().includes(q));
      // If not found in active fleet filter, search across ALL KIM fleets!
      if (!matches.length) {
        const allCatalog = buildMaterialCatalog((getData().capConsumption || []).filter(r => r.material && r.equipment && r.equipment !== 'OTHER'));
        matches = allCatalog.filter(m => `${m.material} ${m.umcNo || ''} ${m.description} ${m.subCat}`.toLowerCase().includes(q));
      }
      if (matches.length) {
        // Prefer exact Material or SAP UMC NO. match if typed
        const exact = matches.find(m => m.material.toLowerCase() === q || (m.umcNo && m.umcNo.toLowerCase() === q));
        pleState.material = (exact || matches[0]).material;
      }
    }
    render();
  }

  function destroyCharts() {
    Object.keys(pleState.charts).forEach(k => {
      try { if (pleState.charts[k]) pleState.charts[k].destroy(); } catch (_) {}
      pleState.charts[k] = null;
    });
  }

  function render() {
    const panel = document.getElementById('view-part-life-explorer');
    if (!panel) return;
    initControlsOnce();

    const scopedRows = getScopedRows();
    const catalog = buildMaterialCatalog(scopedRows);

    if (!pleState.material && catalog.length) {
      pleState.material = catalog[0].material;
    }

    renderSuggestions(catalog);

    if (!pleState.material) {
      destroyCharts();
      const kpiEl = document.getElementById('pleKpiGrid');
      if (kpiEl) kpiEl.innerHTML = `<div class="card" style="grid-column:1/-1;text-align:center;padding:24px;color:var(--text-muted);">No material consumption records found for the current filter.</div>`;
      return;
    }

    const res = analyzeMaterial(pleState.material, scopedRows);
    const isHmr = pleState.unit === 'hmr';
    const uShort = isHmr ? 'HMR' : 'Days';
    const uLong = isHmr ? 'Hours (HMR)' : 'Days';
    const vHi = o => Math.round(isHmr ? o.highHmr : o.highDays);
    const vAv = o => Math.round(isHmr ? o.avgHmr : o.avgDays);
    const vLo = o => Math.round(isHmr ? o.lowHmr : o.lowDays);
    const fHi = Math.round(isHmr ? res.fleetHighHmr : res.fleetHighDays);
    const fAv = Math.round(isHmr ? res.fleetAvgHmr : res.fleetAvgDays);
    const fLo = Math.round(isHmr ? res.fleetLowHmr : res.fleetLowDays);

    // 1. Selected Material Identity Header
    const idEl = document.getElementById('pleMaterialBanner');
    if (idEl) {
      const catBadge = res.category === 'GET' ? 'pl-act-order'
        : (res.category === 'NON-Cap Consumption' ? 'pl-act-verify' : 'badge-blue');
      const scopeNote = res.expandedAllFleets
        ? `<span class="badge pl-act-verify"><i class="fa-solid fa-globe"></i> Showing across All Fleets (no POs in ${esc(pleState.fleet)})</span>`
        : `<span class="badge badge-neutral">${esc(pleState.fleet === 'ALL' ? 'All KIM Fleets' : pleState.fleet)} • ${esc(pleState.cohort === 'ALL' ? 'Old & New Fleet' : pleState.cohort)}</span>`;
      idEl.innerHTML = `
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
          <div style="min-width:0;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <span style="font-size:16px; font-weight:800; color:var(--text-primary); letter-spacing:-0.2px;">${esc(res.material)}</span>
              ${res.umcNo ? `<span class="badge badge-green" title="Tata Steel SAP UMC Number"><i class="fa-solid fa-barcode"></i> UMC: ${esc(res.umcNo)}</span>` : ''}
              <span class="badge ${catBadge}">${esc(res.category)}</span>
              <span class="badge badge-green">${esc(res.subCat)}</span>
              <span class="badge badge-blue">${esc(res.lifeBasis)}</span>
              ${scopeNote}
            </div>
            <div style="font-size:12.5px; color:var(--text-secondary); margin-top:3px; font-weight:500;">${esc(res.description)}</div>
          </div>
          <div style="display:flex; gap:10px; align-items:center; flex-wrap:wrap; font-size:11.5px; color:var(--text-muted);">
            <span>VMI Stock: <strong style="color:var(--text-primary);">${res.vmiAvail === null ? 'Unmapped' : fmtNum(res.vmiAvail)}</strong></span>
            <span>•</span>
            <span>Benchmarked Life: <strong style="color:#059669;">${fmtNum(fHi)} ${uShort}</strong></span>
          </div>
        </div>
      `;
    }

    // 2. 5 Executive Life & Benchmark KPIs (Compared Across All Machines of That Fleet)
    const kpiEl = document.getElementById('pleKpiGrid');
    if (kpiEl) {
      const gapPct = fHi > 0 ? Math.round((fAv / fHi) * 100) : 100;
      const activeBest = isHmr ? res.bestInterval : res.bestIntervalDays;
      const activeWorst = isHmr ? res.worstInterval : res.worstIntervalDays;
      const bestMeta = activeBest
        ? `Top Machine: <strong>${esc(activeBest.mc)}</strong> (${esc(EQ_SHORT[activeBest.equipment] || activeBest.equipment)}) • ${esc(activeBest.slab)}`
        : '—';
      const worstMeta = activeWorst
        ? `Lowest Machine: <strong>${esc(activeWorst.mc)}</strong> (${esc(EQ_SHORT[activeWorst.equipment] || activeWorst.equipment)}) • ${esc(activeWorst.slab)}`
        : '—';
      const altHi = isHmr ? `${fmtNum(Math.round(res.fleetHighDays))} Days` : `${fmtNum(Math.round(res.fleetHighHmr))} HMR`;
      const altAv = isHmr ? `${fmtNum(Math.round(res.fleetAvgDays))} Days` : `${fmtNum(Math.round(res.fleetAvgHmr))} HMR`;
      const altLo = isHmr ? `${fmtNum(Math.round(res.fleetLowDays))} Days` : `${fmtNum(Math.round(res.fleetLowHmr))} HMR`;

      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Highest Life (Fleet Benchmark)</span><i class="fa-solid fa-trophy"></i></div>
          <div class="pl-kpi-val" style="color:#059669;">${fmtNum(fHi)} ${uShort}</div>
          <div class="pl-kpi-sub">${bestMeta} • ${altHi}</div>
        </div>
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Average Life (Across ${res.machineStats.length} M/C)</span><i class="fa-solid fa-heart-pulse"></i></div>
          <div class="pl-kpi-val" style="color:var(--brand-blue);">${fmtNum(fAv)} ${uShort}</div>
          <div class="pl-kpi-sub">${altAv} • <strong>${gapPct}%</strong> of Top Machine Benchmark</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>Lowest Observed Life</span><i class="fa-solid fa-arrow-trend-down"></i></div>
          <div class="pl-kpi-val" style="color:#dc2626;">${fmtNum(fLo)} ${uShort}</div>
          <div class="pl-kpi-sub">${worstMeta} • ${altLo}</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>Machines &amp; Active Slabs</span><i class="fa-solid fa-truck-monster"></i></div>
          <div class="pl-kpi-val">${res.machineStats.length} M/C • ${res.slabStats.length} Slabs</div>
          <div class="pl-kpi-sub">Across ${res.fleetsCount} fleet(s): ${res.slabStats.length ? `${esc(res.slabStats[0].slab)}–${esc(res.slabStats[res.slabStats.length - 1].slab)}` : '—'}</div>
        </div>
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Total Spend &amp; Replacements</span><i class="fa-solid fa-indian-rupee-sign"></i></div>
          <div class="pl-kpi-val">${fmtCur(res.totalSpend)}</div>
          <div class="pl-kpi-sub">${fmtNum(res.totalPos)} POs • Qty ${fmtNum(res.totalQty)}</div>
        </div>
      `;
    }

    // 3. Chart 1: Machine-to-Machine Life Comparison (Color-Coded Highest / Normal / Lowest vs. Fleet Benchmark & Avg)
    const mcTitleEl = document.getElementById('pleMachineChartTitle');
    if (mcTitleEl) {
      mcTitleEl.innerHTML = `<i class="fa-solid fa-truck-monster" style="color:var(--brand-blue);"></i> Machine-to-Machine Life Comparison (${uLong}) vs. Fleet Benchmark`;
    }
    const mcCanvas = document.getElementById('chartPleMachineLife');
    if (mcCanvas && window.Chart) {
      if (pleState.charts.machineLife) pleState.charts.machineLife.destroy();
      const sortedMachines = [...res.machineStats].sort((a, b) => vAv(b) - vAv(a));
      const mLabels = sortedMachines.map(m => `${m.mc} (${EQ_SHORT[m.equipment] || m.equipment})`);
      const topMcCode = (isHmr ? res.bestInterval : res.bestIntervalDays)?.mc;
      const lowMcCode = (isHmr ? res.worstInterval : res.worstIntervalDays)?.mc;

      const barColors = sortedMachines.map(m => {
        if (m.mc === topMcCode) return 'rgba(16, 185, 129, 0.90)';   // Highest Benchmark Machine (Green)
        if (sortedMachines.length > 1 && m.mc === lowMcCode) return 'rgba(239, 68, 68, 0.85)'; // Lowest Machine (Red)
        return 'rgba(29, 111, 242, 0.86)';                           // Fleet Peers (Blue)
      });

      pleState.charts.machineLife = new Chart(mcCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: mLabels,
          datasets: [
            {
              label: `Machine Achieved Life (${uShort})`,
              data: sortedMachines.map(vAv),
              backgroundColor: barColors,
              borderRadius: 5,
              maxBarThickness: 46
            },
            {
              label: `Highest Machine Benchmark (${fmtNum(fHi)} ${uShort})`,
              data: sortedMachines.map(() => fHi),
              type: 'line',
              borderColor: '#059669',
              borderDash: [6, 4],
              borderWidth: 2,
              pointRadius: 0,
              fill: false
            },
            {
              label: `Fleet Avg Across ${sortedMachines.length} M/C (${fmtNum(fAv)} ${uShort})`,
              data: sortedMachines.map(() => fAv),
              type: 'line',
              borderColor: '#f59e0b',
              borderDash: [3, 3],
              borderWidth: 2,
              pointRadius: 0,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                title: items => {
                  const m = sortedMachines[items[0].dataIndex];
                  const role = m?.mc === topMcCode ? ' ★ HIGHEST BENCHMARK' : (sortedMachines.length > 1 && m?.mc === lowMcCode ? ' ▼ LOWEST LIFE' : '');
                  return m ? `${m.mc} • ${m.equipment} (${m.model} • ${m.cohort})${role}` : '';
                },
                label: ctx => `${ctx.dataset.label}: ${fmtNum(ctx.raw)} ${uShort}`,
                footer: items => {
                  const m = sortedMachines[items[0].dataIndex];
                  if (!m) return '';
                  const pct = fHi > 0 ? Math.round((vAv(m) / fHi) * 100) : 100;
                  const range = m.hmrIntervals.length > 1 ? ` • Range: ${fmtNum(vLo(m))}–${fmtNum(vHi(m))} ${uShort}` : '';
                  return `${pct}% of Fleet Benchmark${range}\nSlabs: ${m.slabsArr.join(', ') || '—'} • ${m.pos} POs • ${fmtCur(m.spend)}`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10 } } }
          }
        }
      });
    }

    // 4. Chart 2: Slab-Wise Life (SLAB 1–9) — Highest, Avg, Lowest + Benchmark Line
    const slTitleEl = document.getElementById('pleSlabChartTitle');
    if (slTitleEl) {
      slTitleEl.innerHTML = `<i class="fa-solid fa-layer-group" style="color:#10b981;"></i> Material Life Across Different Slabs (${uLong})`;
    }
    const slCanvas = document.getElementById('chartPleSlabLife');
    if (slCanvas && window.Chart) {
      if (pleState.charts.slabLife) pleState.charts.slabLife.destroy();
      const sLabels = res.slabStats.map(s => s.observed ? `${s.slab} (${s.obsCount}×)` : `${s.slab} (Est)`);

      pleState.charts.slabLife = new Chart(slCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: sLabels,
          datasets: [
            {
              label: `Highest Life (${uShort})`,
              data: res.slabStats.map(vHi),
              backgroundColor: 'rgba(16, 185, 129, 0.86)',
              borderRadius: 4
            },
            {
              label: `Avg Life (${uShort})`,
              data: res.slabStats.map(vAv),
              backgroundColor: 'rgba(29, 111, 242, 0.88)',
              borderRadius: 4
            },
            {
              label: `Lowest Life (${uShort})`,
              data: res.slabStats.map(vLo),
              backgroundColor: 'rgba(239, 68, 68, 0.80)',
              borderRadius: 4
            },
            {
              label: `Benchmarked Life (${fmtNum(fHi)} ${uShort})`,
              data: res.slabStats.map(() => fHi),
              type: 'line',
              borderColor: '#059669',
              borderDash: [6, 4],
              borderWidth: 2,
              pointRadius: 0,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: ctx => `${ctx.dataset.label}: ${fmtNum(ctx.raw)} ${uShort}`,
                footer: items => {
                  const sb = res.slabStats[items[0].dataIndex];
                  if (!sb) return '';
                  return `${sb.unitCount} Machine(s) • ${sb.pos} POs • Qty ${fmtNum(sb.qty)} • Spend ${fmtCur(sb.spend)}`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${fmtNum(v)} ${uShort}`, font: { size: 10 } } }
          }
        }
      });
    }

    // 5. Chart 3: Machine-Wise Consumption Spend (₹) & Replacement PO Frequency
    const spCanvas = document.getElementById('chartPleMachineSpendFreq');
    if (spCanvas && window.Chart) {
      if (pleState.charts.machineSpend) pleState.charts.machineSpend.destroy();
      const sortedBySpend = [...res.machineStats].sort((a, b) => b.spend - a.spend);
      pleState.charts.machineSpend = new Chart(spCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: sortedBySpend.map(m => `${m.mc} (${EQ_SHORT[m.equipment] || m.equipment})`),
          datasets: [
            {
              label: 'Total Spend (₹)',
              data: sortedBySpend.map(m => Math.round(m.spend)),
              backgroundColor: 'rgba(29, 111, 242, 0.85)',
              borderRadius: 5,
              yAxisID: 'y'
            },
            {
              label: 'Qty Consumed',
              data: sortedBySpend.map(m => m.qty),
              type: 'line',
              borderColor: '#f59e0b',
              backgroundColor: '#f59e0b',
              borderWidth: 2.4,
              pointRadius: 4,
              tension: 0.25,
              yAxisID: 'y1'
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, position: 'left', grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } },
            y1: { beginAtZero: true, position: 'right', grid: { display: false }, ticks: { font: { size: 10 } } }
          }
        }
      });
    }

    // 6. Table 1: Machine-Wise Life & Benchmark Table
    const colH = document.getElementById('pleColHigh');
    const colA = document.getElementById('pleColAvg');
    const colL = document.getElementById('pleColLow');
    if (colH) colH.textContent = `High (${uShort})`;
    if (colA) colA.textContent = `Avg (${uShort})`;
    if (colL) colL.textContent = `Low (${uShort})`;

    const mcTbody = document.getElementById('tbodyPleMachineTable');
    if (mcTbody) {
      mcTbody.innerHTML = res.machineStats.map(m => {
        const hi = vHi(m), av = vAv(m), lo = vLo(m);
        const pctBench = fHi > 0 ? Math.round((av / fHi) * 100) : 100;
        const pctCls = pctBench >= 80 ? 'badge-green' : (pctBench >= 55 ? 'pl-act-verify' : 'badge-red');
        const cohCls = m.cohort === 'New Fleet' ? 'badge-green' : 'badge-neutral';
        const slabTxt = m.slabsArr.length <= 3
          ? m.slabsArr.join(', ')
          : `${m.slabsArr[0]}–${m.slabsArr[m.slabsArr.length - 1]} (${m.slabsArr.length})`;
        return `
          <tr>
            <td>
              <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                <strong>${esc(m.mc)}</strong>
                <span class="badge ${cohCls}" style="font-size:8.5px;padding:0 5px;">${m.cohort === 'New Fleet' ? 'New' : 'Old'}</span>
              </div>
              <div style="font-size:10px;color:var(--text-muted);">${esc(m.equipment)} • ${esc(m.model)}</div>
            </td>
            <td style="font-size:10.5px;color:var(--text-secondary);white-space:nowrap;">${esc(slabTxt || '—')}</td>
            <td class="num" style="white-space:nowrap;"><strong>${m.pos} POs</strong><div style="font-size:9.5px;color:var(--text-muted);">Qty ${fmtNum(m.qty)}</div></td>
            <td class="num" style="white-space:nowrap;"><strong style="color:#059669;">${fmtNum(hi)}</strong></td>
            <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtNum(av)}</strong>${m.estOnly ? '<div style="font-size:9px;color:var(--text-muted);">Est.</div>' : ''}</td>
            <td class="num" style="white-space:nowrap;"><strong style="color:#dc2626;">${fmtNum(lo)}</strong></td>
            <td class="num"><span class="badge ${pctCls}" style="font-size:9.5px;padding:1px 6px;">${pctBench}%</span></td>
            <td class="num" style="white-space:nowrap;"><strong>${fmtCur(m.spend)}</strong></td>
          </tr>
        `;
      }).join('') || `<tr><td colspan="8" style="text-align:center;padding:18px;color:var(--text-muted);">No machine records found.</td></tr>`;
    }

    // 7. Table 2: Chronological Replacement Events Log (Hours & Days Realized Life)
    const evBadge = document.getElementById('pleEventCountBadge');
    if (evBadge) evBadge.textContent = `${fmtNum(res.eventLog.length)} Replacement Events`;

    const evTbody = document.getElementById('tbodyPleEvents');
    if (evTbody) {
      evTbody.innerHTML = res.eventLog.slice(0, 120).map(ev => {
        const lifeCell = ev.lifeHmr !== null
          ? `<strong style="color:var(--brand-blue);">${fmtNum(Math.round(ev.lifeHmr))} HMR</strong> <span style="font-size:10px;color:var(--text-muted);">(${fmtNum(Math.round(ev.lifeDays))} d)</span>`
          : `<span style="font-size:10.5px;color:var(--text-muted);">Initial / Baseline</span>`;
        const srcCls = ev.hmrSource === 'Exact HMR' ? 'badge-green' : 'badge-neutral';
        return `
          <tr>
            <td><strong>${esc(ev.mc)}</strong> <span style="font-size:10px;color:var(--text-muted);">(${esc(EQ_SHORT[ev.equipment] || ev.equipment)})</span></td>
            <td><span class="badge badge-blue" style="font-size:9.5px;">${esc(ev.slab)}</span></td>
            <td style="white-space:nowrap;">${esc(ev.date)}</td>
            <td class="num" style="white-space:nowrap;"><strong>${fmtNum(Math.round(ev.hmr))}</strong> <span class="badge ${srcCls}" style="font-size:8.5px;padding:0 4px;">${ev.hmrSource === 'Exact HMR' ? 'Exact' : 'SMR'}</span></td>
            <td class="num" style="white-space:nowrap;">${lifeCell}</td>
            <td class="num">${fmtNum(ev.qty)}</td>
            <td class="num" style="white-space:nowrap;"><strong>${fmtCur(ev.spend)}</strong></td>
          </tr>
        `;
      }).join('') || `<tr><td colspan="7" style="text-align:center;padding:18px;color:var(--text-muted);">No replacement events recorded.</td></tr>`;
    }

    // Prepare CSV export
    pleState.lastCsvRows = res.machineStats.map(m => [
      res.material, res.description, m.mc, m.equipment, m.model, m.cohort,
      m.slabsArr.join(' / '), m.pos, m.qty,
      Math.round(m.highHmr), Math.round(m.avgHmr), Math.round(m.lowHmr),
      Math.round(m.highDays), Math.round(m.avgDays), Math.round(m.lowDays),
      m.spend.toFixed(2)
    ]);
  }

  function initControlsOnce() {
    if (pleState.initialized) return;
    pleState.initialized = true;

    const searchInp = document.getElementById('pleSearchInput');
    searchInp?.addEventListener('input', (e) => {
      pleState.searchText = e.target.value;
      renderSuggestions(buildMaterialCatalog(getScopedRows()));
    });
    searchInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        executeSearch();
      }
    });
    document.getElementById('btnPleSearch')?.addEventListener('click', executeSearch);

    document.querySelectorAll('#pleUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        pleState.unit = btn.getAttribute('data-pleu') || 'hmr';
        document.querySelectorAll('#pleUnitPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        render();
      });
    });

    document.getElementById('pleCohortFilter')?.addEventListener('change', (e) => {
      pleState.cohort = e.target.value;
      render();
    });

    document.getElementById('btnPleBackToAnalytics')?.addEventListener('click', () => {
      if (typeof window.__switchView === 'function') {
        window.__switchView(pleState.sourceView || 'analytics');
      }
    });

    document.getElementById('btnPleExportCsv')?.addEventListener('click', () => {
      const headers = [
        'UMC', 'Description', 'M/C Sl. No.', 'Equipment', 'Model', 'Cohort', 'Active Slabs',
        'POs', 'Qty', 'Highest Life (HMR)', 'Avg Life (HMR)', 'Lowest Life (HMR)',
        'Highest Life (Days)', 'Avg Life (Days)', 'Lowest Life (Days)', 'Total Spend (INR)'
      ];
      const csv = [
        headers.map(h => `"${h}"`).join(','),
        ...pleState.lastCsvRows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KIM_Part_Life_${(pleState.material || 'Material').replace(/[^A-Za-z0-9_-]/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  function openMaterial(materialCode, fromView = 'analytics') {
    if (!materialCode) return;
    pleState.material = materialCode;
    pleState.sourceView = fromView || 'analytics';
    pleState.searchText = '';
    const backBtn = document.getElementById('btnPleBackToAnalytics');
    if (backBtn) {
      const labelMap = { forecast: 'ABP Planner', analytics: 'Slab & Year', 'fleet-consumption': 'Fleet Consumption', 'material-life': 'Material Life', overview: 'Overview' };
      const lbl = labelMap[pleState.sourceView] || 'Back';
      backBtn.innerHTML = `<i class="fa-solid fa-arrow-left"></i> ${lbl}`;
      backBtn.title = `Return to ${lbl}`;
    }
    const inp = document.getElementById('pleSearchInput');
    if (inp) inp.value = '';
    if (typeof window.__switchView === 'function') {
      window.__switchView('part-life-explorer');
    }
    render();
    resizeCharts();
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    pleState.currencyMode = dashState.currencyMode || 'M';
    pleState.darkMode = Boolean(dashState.darkMode);
    pleState.fleet = dashState.equipment || 'ALL';
    if (dashState.fleetCohort && dashState.fleetCohort !== pleState.cohort) {
      pleState.cohort = dashState.fleetCohort;
      const cEl = document.getElementById('pleCohortFilter');
      if (cEl) cEl.value = pleState.cohort;
    }
    if (dashState.activeView === 'part-life-explorer' || dashState.activeView === 'all') {
      render();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(pleState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  window.KIM_PART_LIFE = {
    openMaterial,
    render,
    syncFromDashboard,
    onViewActivated: () => { render(); resizeCharts(); },
    resizeCharts
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
