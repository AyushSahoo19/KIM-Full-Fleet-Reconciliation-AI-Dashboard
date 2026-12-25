// ============================================================================
// KIM AI TREND ANALYSIS & NEXT-SLAB SPARE PLANNING ENGINE
// Contractual 10-Slab Rate Schedule • Next-Slab Countdown & ETA
// 3-Tier CAP Consumption Predictor • UMC BOM & VMI Stock Verification
// Multi-Unit Yearly & Slab+Forecast Trend Charts • Gemini Strategic Brief
// ============================================================================

(function () {
  // Official 10-Slab Contractual Base Rates (Rs/Hr, 80% Tata Steel share, Fund backup Cols P..AH)
  const CONTRACT_SLAB_RATES = {
    'HD785-7':   { step: 5000, rates: [109.33, 288.89, 843.56, 1430.22, 1722.67, 1328.89, 805.33, 1698.67, 2251.56, 560.89] },
    'WA900-3E0': { step: 5000, rates: [95.11, 567.11, 967.11, 1670.22, 1288.89, 1373.33, 2150.22, 1220.44, 2327.11, 2395.56] },
    'WD600-3':   { step: 3500, rates: [62.22, 203.56, 383.11, 605.33, 1053.33, 1215.11, 777.78, 820.44, 1644.44, 322.67] },
    'D275A-5R':  { step: 3000, rates: [102.22, 857.78, 521.78, 1791.11, 1902.22, 1628.44, 1552.89, 1046.22, 1694.22, 2059.56] },
    'GD825A-2':  { step: 3000, rates: [64.89, 112.00, 416.00, 1305.78, 1062.22, 1744.00, 894.22, 1115.56, 969.78, 289.78] },
    'HD465-7E0': { step: 3000, rates: [94.22, 104.00, 189.33, 344.00, 448.00, 2572.44, 457.78, 1069.33, 130.67, 551.11] }
  };

  // Official New Fleet Slab Rates (6,000 HMR for HD785-7 / WA900-3E0; 3,000 HMR for D275A-5R; Slab 1 = Warranty Rs 0/Hr)
  const NEW_FLEET_SLAB_RATES = {
    'HD785-7':   { step: 6000, rates: [0, 136.17, 1102.00, 2078.33, 1634.50, 1698.67, 2251.56, 2251.56, 2251.56, 2251.56] },
    'WA900-3E0': { step: 6000, rates: [0, 936.00, 1288.89, 1670.22, 2150.22, 2327.11, 2395.56, 2395.56, 2395.56, 2395.56] },
    'D275A-5R':  { step: 3000, rates: [0, 1786.67, 1087.33, 3728.67, 1902.22, 1628.44, 1552.89, 1694.22, 2059.56, 2059.56] }
  };

  function getCohortRateConfig(model, cohort) {
    if (cohort === 'New Fleet' && NEW_FLEET_SLAB_RATES[model]) return NEW_FLEET_SLAB_RATES[model];
    return CONTRACT_SLAB_RATES[model] || { step: 5000, rates: [1000] };
  }

  const PALETTE = ['#1d6ff2', '#10b981', '#f59e0b', '#ef5350', '#8b5cf6', '#06b6d4', '#ec4899'];

  const plState = {
    initialized: false,
    currencyMode: 'M',
    darkMode: false,
    dashCohort: 'ALL',
    dashEquipment: 'ALL',
    dashMc: 'ALL',
    targetKey: 'EQ::DUMPER', // 'ALL' | 'EQ::<EQUIP>' | 'MC::<MC>'
    slabAhead: 1,            // 1 = Next Slab, 2 = +2 Slabs Ahead
    parity: 2.09,
    safetyBufferPct: 10,
    categoryFocus: 'ALL',    // 'ALL' | 'Cap Consumption' | 'NON-Cap Consumption' | 'GET'
    umcActionFilter: 'ALL',  // 'ALL' | 'order' | 'verify' | 'instock'
    umcSearch: '',
    yearlyMetric: 'fmc',     // 'fmc' | 'cap' | 'total' | 'hrs' | 'variance'
    slabTrendMode: 'category', // 'category' | 'units'
    charts: {},
    lastPlan: null,
    aiBriefRunning: false
  };

  function getData() {
    return window.RECON_DATA || { fleetMeta: [], yearwiseCapValue: [], capConsumption: [] };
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
    if (plState.currencyMode === 'INR') {
      if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + ' Cr';
      if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + ' L';
      return sign + '₹' + abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }
    if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '₹' + abs.toFixed(0);
  }

  function fmtExact(val) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    return sign + '₹' + Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtNum(val, dec = 0) {
    return (Number(val) || 0).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function yearNum(y) {
    const m = String(y || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function slabNum(s) {
    const m = String(s || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function gridColor() {
    return plState.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  }

  function addMonthsFormatted(baseYm, offsetMonths) {
    const [yStr, mStr] = String(baseYm || '2026-10').split('-');
    const y = parseInt(yStr, 10) || 2026;
    const m = (parseInt(mStr, 10) || 10) - 1;
    const dt = new Date(y, m + Math.max(1, Math.round(offsetMonths)), 1);
    return dt.toLocaleString('en-US', { month: 'short', year: 'numeric' });
  }

  function formatHmrInterval(slabIdx1Based, step) {
    const start = (slabIdx1Based - 1) * step;
    const end = slabIdx1Based * step;
    return `${start === 0 ? '0' : (start + 1).toLocaleString('en-IN')}–${end.toLocaleString('en-IN')}`;
  }

  // Build lookup of latest VMI availability & unit rate per material
  let _vmiMasterCache = null;
  function getVmiMaster() {
    if (_vmiMasterCache) return _vmiMasterCache;
    const data = getData();
    const map = {};
    (data.capConsumption || []).forEach(r => {
      const mat = String(r.material || '').trim();
      if (!mat) return;
      if (!map[mat]) {
        map[mat] = {
          material: mat,
          description: r.description || '—',
          vmiAvail: null,
          latestDate: '',
          latestUnitRate: 0,
          category: r.category || 'Cap Consumption'
        };
      }
      const rec = map[mat];
      const dt = String(r.inv_date || '');
      const qty = Math.max(1, Number(r.qty) || 1);
      const val = Number(r.total_consumption) || 0;
      if (dt >= rec.latestDate) {
        rec.latestDate = dt;
        if (val > 0) rec.latestUnitRate = val / qty;
        if (r.description) rec.description = r.description;
      }
      if (r.availability !== null && r.availability !== undefined && r.availability !== '') {
        rec.vmiAvail = Number(r.availability);
      }
    });
    _vmiMasterCache = map;
    return map;
  }

  // ==========================================================================
  // MODULE A — 13-UNIT UPCOMING SLAB READINESS & COUNTDOWN BOARD
  // ==========================================================================
  function computeReadinessBoard() {
    const data = getData();
    const fleet = data.fleetMeta || [];
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];

    const ywByMc = {};
    yw.forEach(r => {
      if (!ywByMc[r.mc]) ywByMc[r.mc] = [];
      ywByMc[r.mc].push(r);
    });

    const fmcByMc = {};
    const nonCapByMc = {};
    const getByMc = {};
    cc.forEach(r => {
      const val = Number(r.total_consumption) || 0;
      if (r.category === 'Cap Consumption') fmcByMc[r.mc] = (fmcByMc[r.mc] || 0) + val;
      else if (r.category === 'GET') getByMc[r.mc] = (getByMc[r.mc] || 0) + val;
      else nonCapByMc[r.mc] = (nonCapByMc[r.mc] || 0) + val;
    });

    const units = fleet.map(f => {
      const cohort = f.fleet_cohort || 'Old Fleet';
      const cfg = getCohortRateConfig(f.model, cohort);
      const step = f.slab_step || cfg.step;
      const rows = (ywByMc[f.mc] || []).slice().sort((a, b) => String(a.month).localeCompare(String(b.month)));
      const lastRow = rows[rows.length - 1] || {};
      const lastMonth = lastRow.month ? String(lastRow.month).slice(0, 7) : '2026-10';
      const currentSmr = Number(f.max_smr) || Number(lastRow.end_smr) || 0;
      const retired = f.mc === '60243' || lastMonth < '2020-01';

      const currentSlabNum = Math.max(1, Math.min(10, Math.floor(Math.max(0, currentSmr - 1) / step) + 1));
      const nextSlabNum = Math.min(10, currentSlabNum + 1);
      const slabStart = (currentSlabNum - 1) * step;
      const slabEnd = currentSlabNum * step;
      const remainingHrs = Math.max(0, slabEnd - currentSmr);
      const progressPct = Math.min(100, Math.max(0, ((currentSmr - slabStart) / step) * 100));

      const activeRows = rows.filter(r => (Number(r.run_hrs) || 0) > 0);
      const trailing12 = activeRows.slice(-12);
      const avgMonthlyHrs = trailing12.length
        ? trailing12.reduce((s, r) => s + (Number(r.run_hrs) || 0), 0) / trailing12.length
        : (activeRows.length ? activeRows.reduce((s, r) => s + (Number(r.run_hrs) || 0), 0) / activeRows.length : 240);

      const monthsToCross = retired ? 999 : (avgMonthlyHrs > 0 ? remainingHrs / avgMonthlyHrs : 99);
      const etaLabel = retired ? 'Retired (Jul 2017)' : `~${Math.max(1, Math.round(monthsToCross))} mo (${addMonthsFormatted(lastMonth, monthsToCross)})`;

      let urgency = 'monitor';
      let urgencyLabel = 'Monitor';
      if (retired) {
        urgency = 'retired';
        urgencyLabel = 'Retired';
      } else if (remainingHrs <= 500) {
        urgency = 'imminent';
        urgencyLabel = 'Imminent (<500h)';
      } else if (remainingHrs <= 1500) {
        urgency = 'plan';
        urgencyLabel = 'Plan Now';
      }

      const capValue = rows.reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
      const fmc = fmcByMc[f.mc] || 0;
      const nonCap = nonCapByMc[f.mc] || 0;
      const getSpend = getByMc[f.mc] || 0;
      const histBurnRatio = capValue > 0 ? fmc / capValue : 1.0;

      return {
        mc: f.mc,
        custNo: f.cust_no,
        fleetCohort: cohort,
        equipment: f.equipment,
        model: f.model,
        step,
        retired,
        lastMonth,
        currentSmr,
        currentSlabNum,
        nextSlabNum,
        currentSlabLabel: `SLAB ${currentSlabNum}`,
        nextSlabLabel: `SLAB ${nextSlabNum}`,
        nextInterval: formatHmrInterval(nextSlabNum, step),
        progressPct,
        remainingHrs,
        avgMonthlyHrs,
        monthsToCross,
        etaLabel,
        urgency,
        urgencyLabel,
        capValue,
        fmc,
        nonCap,
        getSpend,
        histBurnRatio,
        peersInNextSlab: []
      };
    });

    // Identify peer sister machines that already reached each unit's nextSlabNum
    units.forEach(u => {
      if (u.retired) return;
      u.peersInNextSlab = units
        .filter(p => !p.retired && p.model === u.model && p.mc !== u.mc && p.currentSlabNum >= u.nextSlabNum)
        .map(p => p.mc);
    });

    return units;
  }

  // ==========================================================================
  // MODULE B & C — NEXT-SLAB CAP PREDICTOR + VERIFIED UMC PROCUREMENT BOM
  // ==========================================================================
  function predictForUnit(unit, slabAhead, parity, safetyBufferPct) {
    const data = getData();
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];
    const cfg = getCohortRateConfig(unit.model, unit.fleetCohort);
    const targetSlabNum = Math.min(10, unit.currentSlabNum + slabAhead);
    const targetSlabLabel = `SLAB ${targetSlabNum}`;
    const baseRate = cfg.rates[Math.min(cfg.rates.length - 1, targetSlabNum - 1)] || cfg.rates[cfg.rates.length - 1];
    const effectiveParity = unit.fleetCohort === 'New Fleet' ? Math.min(parity, 1.16) : parity;
    const predCapBudget = cfg.step * baseRate * effectiveParity;

    // Check peer actuals in targetSlabLabel for same model
    const peerYw = yw.filter(r => r.model === unit.model && r.slab === targetSlabLabel && r.mc !== unit.mc);
    const peerHrs = peerYw.reduce((s, r) => s + (Number(r.run_hrs) || 0), 0);
    const peerMcs = [...new Set(peerYw.map(r => r.mc))];
    const peerCc = cc.filter(r => r.model === unit.model && r.slab === targetSlabLabel && r.mc !== unit.mc);
    const peerFmc = peerCc.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);

    const clampedBurn = Math.min(1.38, Math.max(0.78, unit.histBurnRatio));
    let predFmc = 0;
    let method = 'Rate-Scaled Burn Curve';
    let confidence = 'Medium';

    if (peerHrs >= cfg.step * 0.25 && peerFmc > 0) {
      // Scale peer actuals proportionally to full slab step, blended with unit's own burn discipline
      const peerFullSlabFmc = (peerFmc / peerHrs) * cfg.step;
      const rateScaled = predCapBudget * clampedBurn;
      predFmc = 0.60 * peerFullSlabFmc + 0.40 * rateScaled;
      method = `Peer-Benchmarked (${peerMcs.join(', ')})`;
      confidence = 'High';
    } else {
      const overhaulMult = [4, 7, 10].includes(targetSlabNum) ? 1.08 : 1.0;
      predFmc = predCapBudget * clampedBurn * overhaulMult;
      method = [4, 7, 10].includes(targetSlabNum) ? 'Rate-Scaled + Overhaul Cycle' : 'Rate-Scaled Burn Curve';
      confidence = 'Medium';
    }

    // Historical per-slab Non-Cap and GET intensity for this machine (or model fallback)
    const unitSlabsCompleted = Math.max(1, unit.currentSmr / cfg.step);
    const modelCc = cc.filter(r => r.model === unit.model);
    const modelUnitsActive = Math.max(1, new Set(modelCc.map(r => r.mc)).size);
    const modelNonCapPerSlab = modelCc.filter(r => r.category === 'NON-Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / (modelUnitsActive * unitSlabsCompleted);
    const modelGetPerSlab = modelCc.filter(r => r.category === 'GET').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / (modelUnitsActive * unitSlabsCompleted);

    const predNonCap = 0.65 * (unit.nonCap / unitSlabsCompleted) + 0.35 * modelNonCapPerSlab;
    const predGet = 0.65 * (unit.getSpend / unitSlabsCompleted) + 0.35 * modelGetPerSlab;
    const safetyMult = 1 + safetyBufferPct / 100;

    return {
      unit,
      targetSlabNum,
      targetSlabLabel,
      targetInterval: formatHmrInterval(targetSlabNum, cfg.step),
      baseRate,
      step: cfg.step,
      predCapBudget,
      predFmc,
      predNonCap,
      predGet,
      predTotalSpend: predFmc + predNonCap + predGet,
      predNetGap: predCapBudget - predFmc,
      method,
      confidence,
      peerMcs,
      safetyMult
    };
  }

  function buildUmcProcurementPlan(unitPredictions, categoryFocus, safetyBufferPct) {
    const data = getData();
    const allCc = data.capConsumption || [];
    const vmiMaster = getVmiMaster();
    const safetyMult = 1 + safetyBufferPct / 100;

    const umcAgg = {};
    const addDemand = (mat, desc, cat, basis, priorityRank, qtyRaw, unitRate, mc, slabLabel) => {
      if (!mat) return;
      if (categoryFocus !== 'ALL' && cat !== categoryFocus) return;
      if (!umcAgg[mat]) {
        const vm = vmiMaster[mat] || {};
        umcAgg[mat] = {
          material: mat,
          description: desc || vm.description || '—',
          category: cat || vm.category || 'Cap Consumption',
          basis,
          priorityRank,
          rawQty: 0,
          unitRate: unitRate || vm.latestUnitRate || 0,
          vmiAvail: vm.vmiAvail !== undefined ? vm.vmiAvail : null,
          machines: new Set(),
          targetSlabs: new Set()
        };
      }
      const g = umcAgg[mat];
      g.rawQty += qtyRaw;
      if (priorityRank < g.priorityRank) {
        g.priorityRank = priorityRank;
        g.basis = basis;
      }
      if (unitRate > 0 && g.unitRate <= 0) g.unitRate = unitRate;
      g.machines.add(mc);
      g.targetSlabs.add(slabLabel);
    };

    const mlByMat = {};
    (getData().materialLife || []).forEach(m => { mlByMat[m.material] = m; });

    unitPredictions.forEach(pred => {
      const model = pred.unit.model;
      const mc = pred.unit.mc;
      const step = pred.unit.slab_step || 5000;
      const targetSlab = pred.targetSlabLabel;
      const modelLines = allCc.filter(r => r.model === model && (Number(r.qty) || 0) > 0);
      const modelSlabsSet = new Set(modelLines.map(r => r.slab).filter(s => s && s !== 'Unassigned'));
      const totalDistinctSlabs = Math.max(1, modelSlabsSet.size);
      const addedForUnit = new Set();

      // 0. Exact HMR Material Life-Cycle Replacements due across the target slab step (highest engineering precision!)
      (getData().materialLife || []).forEach(ml => {
        const lifeH = Number(ml.median_life_hmr || ml.avg_life_hmr) || 0;
        if (ml.life_basis !== 'Exact HMR' || lifeH < 100 || (ml.intervals_count || 0) < 3) return;
        const ms = (ml.machines || []).find(x => x.mc === mc);
        if (!ms || ms.status === 'dormant' || (ms.elapsed_pct || 0) > 180) return;
        if ((ms.events_count || 0) < 2 && (ml.intervals_count || 0) < 6) return;
        const cycles = Math.max(1, Math.min(Math.round(step / lifeH), Math.ceil(step / Math.max(300, lifeH))));
        const qty = cycles * (ml.avg_qty_per_replace || 1);
        addDemand(ml.material, ml.description, ml.category, `HMR Life Cycle (${Math.round(lifeH)}h)`, 1, qty, Number(ml.unit_rate) || 0, mc, targetSlab);
        addedForUnit.add(ml.material);
      });

      // 1. Peer Slab Actuals (rank 1)
      const peerLines = modelLines.filter(r => r.slab === targetSlab);
      const peerMachinesCount = Math.max(1, new Set(peerLines.map(r => r.mc)).size);
      const peerByMat = {};
      peerLines.forEach(r => {
        const mat = String(r.material || '').trim();
        if (!mat) return;
        if (!peerByMat[mat]) peerByMat[mat] = { qty: 0, spend: 0, desc: r.description, cat: r.category };
        peerByMat[mat].qty += Number(r.qty) || 0;
        peerByMat[mat].spend += Number(r.total_consumption) || 0;
      });
      Object.entries(peerByMat).forEach(([mat, info]) => {
        if (addedForUnit.has(mat)) return;
        const expectedQty = info.qty / peerMachinesCount;
        const rate = info.qty > 0 ? info.spend / info.qty : 0;
        addDemand(mat, info.desc, info.cat, 'Peer Slab Actual', 1, expectedQty, rate, pred.unit.mc, targetSlab);
        addedForUnit.add(mat);
      });

      // 2. Core Recurring Parts (appears in >= 40% of prior slabs, min 2 slabs; rank 2)
      const matStats = {};
      modelLines.forEach(r => {
        const mat = String(r.material || '').trim();
        if (!mat) return;
        if (!matStats[mat]) {
          matStats[mat] = { slabs: new Set(), mcs: new Set(), qty: 0, spend: 0, desc: r.description, cat: r.category, maxSingle: 0 };
        }
        const st = matStats[mat];
        if (r.slab && r.slab !== 'Unassigned') st.slabs.add(r.slab);
        if (r.mc) st.mcs.add(r.mc);
        st.qty += Number(r.qty) || 0;
        st.spend += Number(r.total_consumption) || 0;
        st.maxSingle = Math.max(st.maxSingle, Number(r.total_consumption) || 0);
      });

      Object.entries(matStats).forEach(([mat, st]) => {
        if (addedForUnit.has(mat)) return;
        const slabCoverage = st.slabs.size / totalDistinctSlabs;
        const unitSlabCount = Math.max(1, st.slabs.size * Math.max(1, st.mcs.size * 0.65));
        const rate = st.qty > 0 ? st.spend / st.qty : 0;

        if (st.slabs.size >= 2 && slabCoverage >= 0.40) {
          addDemand(mat, st.desc, st.cat, 'Core Recurring', 2, st.qty / unitSlabCount, rate, pred.unit.mc, targetSlab);
          addedForUnit.add(mat);
        } else if (st.maxSingle >= 250000 && ([4, 7, 9, 10].includes(pred.targetSlabNum) || Object.keys(peerByMat).length === 0)) {
          // 3. Cyclic Overhaul / High-Impact Assemblies (rank 3)
          addDemand(mat, st.desc, st.cat, 'Cyclic Overhaul', 3, Math.max(1, Math.round(st.qty / Math.max(1, st.mcs.size * st.slabs.size))), rate, pred.unit.mc, targetSlab);
          addedForUnit.add(mat);
        }
      });
    });

    const items = Object.values(umcAgg).map(g => {
      const predictedQty = Math.max(1, Math.ceil(g.rawQty * safetyMult));
      let netOrderQty = 0;
      let actionKey = 'instock';
      let actionLabel = 'KEEP IN STOCK';

      if (g.vmiAvail === null || Number.isNaN(g.vmiAvail)) {
        netOrderQty = predictedQty;
        actionKey = 'verify';
        actionLabel = 'VERIFY & PRE-BOOK';
      } else if (g.vmiAvail < predictedQty) {
        netOrderQty = Math.max(1, Math.ceil(predictedQty - g.vmiAvail));
        actionKey = 'order';
        actionLabel = 'ORDER NOW';
      } else {
        netOrderQty = 0;
        actionKey = 'instock';
        actionLabel = 'KEEP IN STOCK';
      }

      const plannedCost = g.unitRate * predictedQty;
      const orderCost = g.unitRate * netOrderQty;

      return {
        material: g.material,
        description: g.description,
        category: g.category,
        basis: g.basis,
        priorityRank: g.priorityRank,
        predictedQty,
        vmiAvail: g.vmiAvail,
        netOrderQty,
        unitRate: g.unitRate,
        plannedCost,
        orderCost,
        actionKey,
        actionLabel,
        machines: [...g.machines].join(', '),
        targetSlabs: [...g.targetSlabs].sort().join(', ')
      };
    });

    // Sort: ORDER NOW first, then VERIFY, then KEEP IN STOCK; within each by Planned Cost descending
    const actionWeight = { order: 1, verify: 2, instock: 3 };
    items.sort((a, b) => {
      if (actionWeight[a.actionKey] !== actionWeight[b.actionKey]) {
        return actionWeight[a.actionKey] - actionWeight[b.actionKey];
      }
      return b.plannedCost - a.plannedCost;
    });

    return items;
  }

  // ==========================================================================
  // RENDERING ALL 5 MODULES OF THE AI TREND & SLAB PLANNER TAB
  // ==========================================================================
  function populateTargetDropdown(readinessUnits) {
    const sel = document.getElementById('plTargetSelect');
    if (!sel) return;
    const equips = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];

    const activeCount = readinessUnits.filter(u => !u.retired).length;
    let html = `<option value="ALL">All Active Fleet (${activeCount} Units)</option>`;
    html += `<optgroup label="By Equipment Category (Whole Unit Group)">`;
    equips.forEach(eq => {
      const cnt = readinessUnits.filter(u => !u.retired && u.equipment === eq).length;
      if (cnt > 0) html += `<option value="EQ::${esc(eq)}">${esc(eq)} — All ${cnt} Active ${cnt === 1 ? 'Unit' : 'Units'}</option>`;
    });
    html += `</optgroup><optgroup label="By Individual M/C Serial Number">`;
    readinessUnits.filter(u => !u.retired).forEach(u => {
      html += `<option value="MC::${esc(u.mc)}">${esc(u.mc)} (${esc(u.custNo)}) — ${esc(u.equipment)} • Next ${esc(u.nextSlabLabel)}</option>`;
    });
    html += `</optgroup>`;

    sel.innerHTML = html;
    sel.value = plState.targetKey;
  }

  function resolveTargetUnits(readinessUnits) {
    const active = readinessUnits.filter(u => !u.retired);
    if (plState.targetKey === 'ALL') return active;
    if (plState.targetKey.startsWith('EQ::')) {
      const eq = plState.targetKey.slice(4);
      const list = active.filter(u => u.equipment === eq);
      return list.length ? list : active;
    }
    if (plState.targetKey.startsWith('MC::')) {
      const mc = plState.targetKey.slice(4);
      const list = active.filter(u => u.mc === mc);
      return list.length ? list : active;
    }
    return active;
  }

  function renderReadinessBoard(readinessUnits) {
    const tbody = document.getElementById('tbodyPlannerReadiness');
    if (!tbody) return;

    // Filter readiness board by global dashboard filter (sidebar/top pills) if active
    const visibleUnits = readinessUnits.filter(u => {
      if (plState.dashCohort !== 'ALL' && u.fleetCohort !== plState.dashCohort) return false;
      if (plState.dashMc !== 'ALL' && u.mc !== plState.dashMc) return false;
      if (plState.dashEquipment !== 'ALL' && u.equipment !== plState.dashEquipment) return false;
      return true;
    }).sort((a, b) => {
      if (a.retired !== b.retired) return a.retired ? 1 : -1;
      return a.remainingHrs - b.remainingHrs;
    });

    const selectedMcs = new Set(resolveTargetUnits(readinessUnits).map(u => u.mc));

    tbody.innerHTML = visibleUnits.map(u => {
      const isSelected = !u.retired && selectedMcs.has(u.mc) && plState.targetKey === `MC::${u.mc}`;
      const badgeClass = u.urgency === 'imminent' ? 'pl-badge-imminent'
        : (u.urgency === 'plan' ? 'pl-badge-plan'
          : (u.urgency === 'retired' ? 'badge-neutral' : 'pl-badge-monitor'));
      const barColor = u.urgency === 'imminent' ? '#ef4444'
        : (u.urgency === 'plan' ? '#f59e0b' : '#1d6ff2');

      return `
        <tr data-pl-mc="${esc(u.mc)}" class="${u.retired ? 'pl-row-retired' : 'pl-row-clickable'} ${isSelected ? 'pl-row-selected' : ''}">
          <td>
            <strong>${esc(u.mc)}</strong>
            <div style="font-size:10px;color:var(--text-muted);">${esc(u.custNo)}</div>
          </td>
          <td>
            <div style="font-weight:600;">${esc(u.equipment)}</div>
            <div style="font-size:10px;color:var(--text-muted);">${esc(u.model)} (${fmtNum(u.step)} HMR)</div>
          </td>
          <td class="num">
            <strong>${fmtNum(u.currentSmr)}</strong>
            <div style="font-size:10px;color:var(--text-muted);">${esc(u.currentSlabLabel)}</div>
          </td>
          <td>
            <span class="badge badge-blue">${esc(u.nextSlabLabel)}</span>
            <div style="font-size:10px;color:var(--text-muted);">${esc(u.nextInterval)}</div>
          </td>
          <td style="min-width:130px;">
            <div style="display:flex;justify-content:space-between;font-size:10.5px;font-weight:700;margin-bottom:3px;">
              <span>${u.retired ? '—' : u.progressPct.toFixed(0) + '%'}</span>
              <span style="color:var(--text-muted);">${u.retired ? 'Inactive' : fmtNum(u.remainingHrs) + ' hrs left'}</span>
            </div>
            <div class="pl-progress-track">
              <div class="pl-progress-fill" style="width:${u.retired ? 0 : u.progressPct.toFixed(1)}%; background:${barColor};"></div>
            </div>
          </td>
          <td style="white-space:nowrap; font-weight:600;">${esc(u.etaLabel)}</td>
          <td>
            ${u.peersInNextSlab.length
              ? `<span class="badge badge-green" title="Real peer data available"><i class="fa-solid fa-check"></i> ${esc(u.peersInNextSlab.join(', '))}</span>`
              : `<span class="badge badge-neutral">Rate Curve</span>`}
          </td>
          <td><span class="badge ${badgeClass}">${esc(u.urgencyLabel)}</span></td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr.pl-row-clickable').forEach(tr => {
      tr.addEventListener('click', () => {
        const mc = tr.getAttribute('data-pl-mc');
        plState.targetKey = `MC::${mc}`;
        const sel = document.getElementById('plTargetSelect');
        if (sel) sel.value = plState.targetKey;
        renderPlanner();
      });
    });
  }

  function renderForecastKpis(unitPredictions, umcItems) {
    const kpiBox = document.getElementById('plForecastKpis');
    if (!kpiBox) return;

    const totalCapBudget = unitPredictions.reduce((s, p) => s + p.predCapBudget, 0);
    const totalPredFmc = unitPredictions.reduce((s, p) => s + p.predFmc, 0);
    const totalPredNonCap = unitPredictions.reduce((s, p) => s + p.predNonCap, 0);
    const totalPredGet = unitPredictions.reduce((s, p) => s + p.predGet, 0);
    const netGap = totalCapBudget - totalPredFmc;
    const utilPct = totalCapBudget > 0 ? (totalPredFmc / totalCapBudget) * 100 : 0;

    const orderItems = umcItems.filter(i => i.actionKey === 'order');
    const verifyItems = umcItems.filter(i => i.actionKey === 'verify');
    const orderCost = orderItems.reduce((s, i) => s + i.orderCost, 0);

    const peerCount = unitPredictions.filter(p => p.peerMcs.length > 0).length;
    const methodBadge = document.getElementById('plMethodBadge');
    if (methodBadge) {
      methodBadge.textContent = unitPredictions.length === 1
        ? `${unitPredictions[0].unit.mc} → ${unitPredictions[0].targetSlabLabel} • ${unitPredictions[0].method}`
        : `${unitPredictions.length} Active Units (+${plState.slabAhead} Slab) • ${peerCount} Peer-Benchmarked`;
    }

    kpiBox.innerHTML = `
      <div class="pl-kpi-card pl-accent-green">
        <div class="pl-kpi-top"><span>Predicted CAP Fund</span><i class="fa-solid fa-vault"></i></div>
        <div class="pl-kpi-val">${fmtCur(totalCapBudget)}</div>
        <div class="pl-kpi-sub">Contractual Rate × Parity <strong>${plState.parity.toFixed(2)}×</strong></div>
      </div>
      <div class="pl-kpi-card pl-accent-blue">
        <div class="pl-kpi-top"><span>Predicted FMC Spend</span><i class="fa-solid fa-chart-line"></i></div>
        <div class="pl-kpi-val">${fmtCur(totalPredFmc)}</div>
        <div class="pl-kpi-sub">Projected Util: <strong>${utilPct.toFixed(1)}%</strong> • Non-Cap ${fmtCur(totalPredNonCap)} • GET ${fmtCur(totalPredGet)}</div>
      </div>
      <div class="pl-kpi-card ${netGap >= 0 ? 'pl-accent-green' : 'pl-accent-red'}">
        <div class="pl-kpi-top"><span>Projected CAP Variance</span><i class="fa-solid fa-scale-balanced"></i></div>
        <div class="pl-kpi-val" style="color:${netGap >= 0 ? '#059669' : '#dc2626'};">${netGap >= 0 ? '+' : ''}${fmtCur(netGap)}</div>
        <div class="pl-kpi-sub">${netGap >= 0 ? 'Expected Next-Slab Surplus' : 'Contingency Reserve Recommended'}</div>
      </div>
      <div class="pl-kpi-card pl-accent-amber">
        <div class="pl-kpi-top"><span>Spares Procurement Action</span><i class="fa-solid fa-cart-shopping"></i></div>
        <div class="pl-kpi-val">${orderItems.length} Order • ${verifyItems.length} Verify</div>
        <div class="pl-kpi-sub">Est. Shortage PO Value: <strong>${fmtCur(orderCost)}</strong> (+${plState.safetyBufferPct}% buffer)</div>
      </div>
    `;
  }

  function renderUmcTable(umcItems) {
    const orderCnt = umcItems.filter(i => i.actionKey === 'order').length;
    const verifyCnt = umcItems.filter(i => i.actionKey === 'verify').length;
    const stockCnt = umcItems.filter(i => i.actionKey === 'instock').length;

    const setPillCount = (action, label) => {
      const btn = document.querySelector(`#plUmcActionPills .seg-btn[data-plact="${action}"]`);
      if (btn) btn.textContent = label;
    };
    setPillCount('ALL', `All UMCs (${umcItems.length})`);
    setPillCount('order', `Order Now (${orderCnt})`);
    setPillCount('verify', `Verify Stock (${verifyCnt})`);
    setPillCount('instock', `Keep In Stock (${stockCnt})`);

    const lifeLookup = {};
    (getData().materialLife || []).forEach(ml => { lifeLookup[ml.material] = ml; });

    const filtered = umcItems.filter(i => {
      if (plState.umcActionFilter !== 'ALL' && i.actionKey !== plState.umcActionFilter) return false;
      if (plState.umcSearch) {
        const umcCode = lifeLookup[i.material]?.umc_no || '';
        const hay = `${i.material} ${umcCode} ${i.description} ${i.category} ${i.basis} ${i.machines}`.toLowerCase();
        if (!hay.includes(plState.umcSearch)) return false;
      }
      return true;
    });

    const tbody = document.getElementById('tbodyPlannerUmc');
    if (!tbody) return;
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:22px; color:var(--text-muted);">No predicted UMCs match the active filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.slice(0, 150).map(item => {
      const catBadge = item.category === 'GET' ? 'badge-purple'
        : (item.category === 'NON-Cap Consumption' ? 'badge-amber' : 'badge-blue');
      const basisBadge = item.priorityRank === 1 ? 'badge-green'
        : (item.priorityRank === 2 ? 'badge-blue' : 'badge-neutral');
      const actBadge = item.actionKey === 'order' ? 'pl-act-order'
        : (item.actionKey === 'verify' ? 'pl-act-verify' : 'pl-act-stock');
      const vmiDisplay = item.vmiAvail === null
        ? `<span style="color:var(--text-muted); font-size:11px;">Unmapped</span>`
        : `<strong style="color:${item.vmiAvail < item.predictedQty ? '#dc2626' : '#059669'};">${fmtNum(item.vmiAvail)}</strong>`;
      const ml = lifeLookup[item.material];
      const sapUmc = ml?.umc_no ? `<div style="font-size:9.5px;color:#059669;font-weight:700;">UMC: ${esc(ml.umc_no)}</div>` : '';
      const lifeHint = ml
        ? `<div style="font-size:10px;color:var(--brand-blue);font-weight:600;margin-top:2px;"><i class="fa-solid fa-heart-pulse"></i> Life: ${Math.round(ml.avg_life_days)}d (${fmtNum(ml.avg_life_hmr, 0)} HMR) • ${esc(ml.sub_category)}</div>`
        : '';

      return `
        <tr>
          <td>
            <strong>${esc(item.material)}</strong>
            ${sapUmc}
            <div style="font-size:10px;color:var(--text-muted);">${esc(item.machines)}</div>
          </td>
          <td>
            <div style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;" title="${esc(item.description)}">${esc(item.description)}</div>
            ${lifeHint}
          </td>
          <td><span class="badge ${catBadge}">${item.category === 'NON-Cap Consumption' ? 'NON-FMC' : (item.category === 'Cap Consumption' ? 'FMC' : esc(item.category))}</span></td>
          <td><span class="badge ${basisBadge}">${esc(item.basis)}</span></td>
          <td class="num" style="font-weight:700;">${fmtNum(item.predictedQty)}</td>
          <td class="num">${vmiDisplay}</td>
          <td class="num" style="font-weight:800; color:${item.netOrderQty > 0 ? '#dc2626' : '#059669'};">${item.netOrderQty > 0 ? fmtNum(item.netOrderQty) : '0'}</td>
          <td class="num" style="font-weight:700;">${fmtCur(item.plannedCost)}</td>
          <td><span class="badge ${actBadge}">${esc(item.actionLabel)}</span></td>
        </tr>
      `;
    }).join('');
  }

  // ==========================================================================
  // MODULE D — EQUIPMENT-WISE YEARLY & SLAB (+FORECAST) TREND CHARTS
  // ==========================================================================
  function renderTrendCharts(unitPredictions) {
    const data = getData();
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];
    const targetMcs = new Set(unitPredictions.map(p => p.unit.mc));
    const uniqueEquips = [...new Set(unitPredictions.map(p => p.unit.equipment))];
    const scopeLabel = plState.targetKey === 'ALL'
      ? 'All Fleet (By Equipment Type)'
      : (uniqueEquips.length === 1 ? `${uniqueEquips[0]} (${unitPredictions.map(p => p.unit.mc).join(', ')})` : 'Selected Fleet');

    const titleYr = document.getElementById('plYearlyChartTitle');
    if (titleYr) titleYr.textContent = `Yearly Trend (YEAR 1 → YEAR 12) — ${scopeLabel}`;
    const titleSl = document.getElementById('plSlabChartTitle');
    if (titleSl) titleSl.textContent = `Slab-Wise Trend + Predicted Next Slab — ${scopeLabel}`;

    // ---- Chart 1: Yearly Multi-Series Trend ----
    const yrCanvas = document.getElementById('chartPlannerYearlyTrend');
    if (yrCanvas && window.Chart) {
      if (plState.charts.yearly) plState.charts.yearly.destroy();

      const allYears = [...new Set([
        ...yw.filter(r => targetMcs.has(r.mc)).map(r => r.year),
        ...cc.filter(r => targetMcs.has(r.mc)).map(r => r.year)
      ].filter(y => y && y !== 'Unassigned'))].sort((a, b) => yearNum(a) - yearNum(b));

      // Group series by M/C if 1 equipment type (or <=6 units), else group by Equipment Type
      const groupByMc = unitPredictions.length <= 6;
      const seriesKeys = groupByMc
        ? unitPredictions.map(p => p.unit.mc)
        : ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'].filter(e => uniqueEquips.includes(e));

      const datasets = seriesKeys.map((key, idx) => {
        const vals = allYears.map(yr => {
          const ywRows = yw.filter(r => r.year === yr && (groupByMc ? r.mc === key : (r.equipment === key && targetMcs.has(r.mc))));
          const ccRows = cc.filter(r => r.year === yr && (groupByMc ? r.mc === key : (r.equipment === key && targetMcs.has(r.mc))));
          const cap = ywRows.reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
          const hrs = ywRows.reduce((s, r) => s + (Number(r.run_hrs) || 0), 0);
          const fmc = ccRows.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
          const total = ccRows.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);

          if (plState.yearlyMetric === 'cap') return Number((cap / 1e6).toFixed(2));
          if (plState.yearlyMetric === 'total') return Number((total / 1e6).toFixed(2));
          if (plState.yearlyMetric === 'hrs') return Math.round(hrs);
          if (plState.yearlyMetric === 'variance') return Number(((cap - fmc) / 1e6).toFixed(2));
          return Number((fmc / 1e6).toFixed(2));
        });
        const color = PALETTE[idx % PALETTE.length];
        return {
          label: key,
          data: vals,
          borderColor: color,
          backgroundColor: color + '22',
          borderWidth: 2.2,
          tension: 0.3,
          pointRadius: 3,
          pointHoverRadius: 5.5
        };
      });

      const isHrs = plState.yearlyMetric === 'hrs';
      plState.charts.yearly = new Chart(yrCanvas.getContext('2d'), {
        type: 'line',
        data: { labels: allYears, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => isHrs
                  ? `${ctx.dataset.label}: ${fmtNum(ctx.raw)} Hrs`
                  : `${ctx.dataset.label}: ₹${ctx.raw.toFixed(2)}M`
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10.5 } } },
            y: {
              grid: { color: gridColor() },
              ticks: { callback: v => isHrs ? `${fmtNum(v)}h` : `₹${v}M`, font: { size: 10.5 } }
            }
          }
        }
      });
    }

    // ---- Chart 2: Slab-Wise Historical + Predicted Next-Slab Trajectory ----
    const slCanvas = document.getElementById('chartPlannerSlabTrend');
    if (slCanvas && window.Chart) {
      if (plState.charts.slab) plState.charts.slab.destroy();

      const histSlabs = [...new Set([
        ...yw.filter(r => targetMcs.has(r.mc)).map(r => r.slab),
        ...cc.filter(r => targetMcs.has(r.mc)).map(r => r.slab)
      ].filter(s => s && s !== 'Unassigned'))].sort((a, b) => slabNum(a) - slabNum(b));

      const predLabel = unitPredictions.length === 1
        ? `${unitPredictions[0].targetSlabLabel} (Pred.)`
        : `Next Slab (+${plState.slabAhead} Pred.)`;
      const labels = [...histSlabs, predLabel];

      const predCapSum = unitPredictions.reduce((s, p) => s + p.predCapBudget, 0) / 1e6;
      const predFmcSum = unitPredictions.reduce((s, p) => s + p.predFmc, 0) / 1e6;
      const predNonCapSum = unitPredictions.reduce((s, p) => s + p.predNonCap, 0) / 1e6;
      const predGetSum = unitPredictions.reduce((s, p) => s + p.predGet, 0) / 1e6;

      let datasets = [];
      if (plState.slabTrendMode === 'category') {
        const capSeries = histSlabs.map(sl => Number((yw.filter(r => targetMcs.has(r.mc) && r.slab === sl).reduce((s, r) => s + (Number(r.cap_value) || 0), 0) / 1e6).toFixed(2)));
        const fmcSeries = histSlabs.map(sl => Number((cc.filter(r => targetMcs.has(r.mc) && r.slab === sl && r.category === 'Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / 1e6).toFixed(2)));
        const nonCapSeries = histSlabs.map(sl => Number((cc.filter(r => targetMcs.has(r.mc) && r.slab === sl && r.category === 'NON-Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / 1e6).toFixed(2)));
        const getSeries = histSlabs.map(sl => Number((cc.filter(r => targetMcs.has(r.mc) && r.slab === sl && r.category === 'GET').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0) / 1e6).toFixed(2)));

        capSeries.push(Number(predCapSum.toFixed(2)));
        fmcSeries.push(Number(predFmcSum.toFixed(2)));
        nonCapSeries.push(Number(predNonCapSum.toFixed(2)));
        getSeries.push(Number(predGetSum.toFixed(2)));

        const dashedForecastSegment = {
          borderDash: ctx => (ctx.p1DataIndex === labels.length - 1 ? [6, 5] : undefined)
        };

        datasets = [
          {
            label: 'CAP Fund (Solid=Actual, Dashed=Pred.)',
            data: capSeries,
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.10)',
            borderWidth: 2.4,
            tension: 0.25,
            pointRadius: capSeries.map((_, i) => i === labels.length - 1 ? 6.5 : 3.5),
            pointStyle: capSeries.map((_, i) => i === labels.length - 1 ? 'rectRot' : 'circle'),
            segment: dashedForecastSegment
          },
          {
            label: 'FMC Spend (Predicted Extension)',
            data: fmcSeries,
            borderColor: '#1d6ff2',
            backgroundColor: 'rgba(29, 111, 242, 0.10)',
            borderWidth: 2.5,
            tension: 0.25,
            pointRadius: fmcSeries.map((_, i) => i === labels.length - 1 ? 6.5 : 3.5),
            pointStyle: fmcSeries.map((_, i) => i === labels.length - 1 ? 'rectRot' : 'circle'),
            segment: dashedForecastSegment
          },
          {
            label: 'Non-Cap Spend',
            data: nonCapSeries,
            borderColor: '#f59e0b',
            borderWidth: 1.8,
            tension: 0.25,
            pointRadius: 3,
            segment: dashedForecastSegment
          },
          {
            label: 'GET Spend',
            data: getSeries,
            borderColor: '#8b5cf6',
            borderWidth: 1.8,
            tension: 0.25,
            pointRadius: 3,
            segment: dashedForecastSegment
          }
        ];
      } else {
        // Unit-Wise Slab Comparison (overlays each machine across slabs + its predicted next slab)
        const groupByMc = unitPredictions.length <= 6;
        const keys = groupByMc
          ? unitPredictions.map(p => p.unit.mc)
          : ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'].filter(e => uniqueEquips.includes(e));

        datasets = keys.map((key, idx) => {
          const vals = histSlabs.map(sl => {
            const sum = cc.filter(r => r.slab === sl && r.category === 'Cap Consumption' && (groupByMc ? r.mc === key : (r.equipment === key && targetMcs.has(r.mc))))
              .reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
            return sum > 0 ? Number((sum / 1e6).toFixed(2)) : null;
          });
          const predVal = groupByMc
            ? (unitPredictions.find(p => p.unit.mc === key)?.predFmc || 0) / 1e6
            : unitPredictions.filter(p => p.unit.equipment === key).reduce((s, p) => s + p.predFmc, 0) / 1e6;
          vals.push(Number(predVal.toFixed(2)));
          const color = PALETTE[idx % PALETTE.length];
          return {
            label: `${key} (FMC)`,
            data: vals,
            borderColor: color,
            borderWidth: 2.2,
            tension: 0.25,
            spanGaps: true,
            pointRadius: vals.map((_, i) => i === labels.length - 1 ? 6 : 3),
            segment: { borderDash: ctx => (ctx.p1DataIndex === labels.length - 1 ? [6, 4] : undefined) }
          };
        });
      }

      plState.charts.slab = new Chart(slCanvas.getContext('2d'), {
        type: 'line',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => ctx.raw !== null ? `${ctx.dataset.label}: ₹${ctx.raw.toFixed(2)}M` : null
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 600 } } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `₹${v}M`, font: { size: 10.5 } }
            }
          }
        }
      });
    }
  }

  // ==========================================================================
  // MODULE E — GEMINI AI STRATEGIC SLAB PLANNER BRIEF (LIVE STREAMING + FALLBACK)
  // ==========================================================================
  function renderLocalBriefHtml(plan) {
    const { unitPredictions, umcItems } = plan;
    const totalCap = unitPredictions.reduce((s, p) => s + p.predCapBudget, 0);
    const totalFmc = unitPredictions.reduce((s, p) => s + p.predFmc, 0);
    const gap = totalCap - totalFmc;
    const orderTop = umcItems.filter(i => i.actionKey === 'order').slice(0, 5);
    const verifyTop = umcItems.filter(i => i.actionKey === 'verify').slice(0, 3);
    const imminent = unitPredictions.filter(p => p.unit.remainingHrs <= 500);

    return `
      <div class="pl-brief-grid">
        <div class="pl-brief-callout ${gap < 0 ? 'danger' : 'success'}">
          <strong>${gap < 0 ? 'Budget Overrun Watch' : 'Projected CAP Headroom'}:</strong>
          Across <strong>${unitPredictions.length} ${unitPredictions.length === 1 ? 'unit (' + esc(unitPredictions[0].unit.mc) + ')' : 'active units'}</strong>
          (+${plState.slabAhead} slab at parity ${plState.parity.toFixed(2)}×), predicted CAP Fund is <strong>${fmtCur(totalCap)}</strong> vs.
          predicted FMC consumption of <strong>${fmtCur(totalFmc)}</strong> (${gap >= 0 ? 'Surplus ' : 'Reserve Needed '}${fmtCur(Math.abs(gap))}).
        </div>
        <div class="pl-brief-callout info">
          <strong>Priority Procurement (${orderTop.length} Immediate Shortages):</strong>
          ${orderTop.length
            ? orderTop.map(i => `<code>${esc(i.material)}</code> (${esc(i.description.slice(0, 28))}: order <strong>${i.netOrderQty}</strong>, ${fmtCur(i.orderCost)})`).join(' • ')
            : 'All mapped VMI items for this scope have sufficient stock on hand.'}
          ${verifyTop.length ? `<div style="margin-top:5px;"><strong>Unmapped VMI to Pre-Verify:</strong> ${verifyTop.map(i => `<code>${esc(i.material)}</code> (${i.predictedQty} qty)`).join(', ')}.</div>` : ''}
        </div>
        ${imminent.length ? `
          <div class="pl-brief-callout warn">
            <strong>Imminent Slab Crossings (&lt;500 HMR):</strong>
            ${imminent.map(p => `<strong>${esc(p.unit.mc)}</strong> (${fmtNum(p.unit.remainingHrs)} hrs to ${esc(p.targetSlabLabel)}, ETA ${esc(p.unit.etaLabel)})`).join(' • ')}.
          </div>
        ` : ''}
      </div>
    `;
  }

  function formatSimpleMarkdown(md) {
    return esc(md)
      .replace(/```widget[\s\S]*?```/g, '')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/^### (.+)$/gm, '<h4 style="margin:10px 0 4px;font-size:13px;color:var(--brand-blue);">$1</h4>')
      .replace(/^## (.+)$/gm, '<h4 style="margin:10px 0 4px;font-size:13.5px;color:var(--brand-blue);">$1</h4>')
      .replace(/^- (.+)$/gm, '<li style="margin:3px 0;">$1</li>')
      .replace(/\n{2,}/g, '<br><br>')
      .replace(/\n/g, '<br>');
  }

  async function generateGeminiPlanningBrief() {
    if (plState.aiBriefRunning || !plState.lastPlan) return;
    plState.aiBriefRunning = true;

    const btn = document.getElementById('btnGenerateAiBrief');
    const body = document.getElementById('plAiBriefBody');
    const status = document.getElementById('plAiBriefStatus');
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Streaming Gemini Brief...`;
    }
    if (status) status.textContent = 'Live Gemini AI • Streaming';
    if (body) body.innerHTML = `<div style="color:var(--text-muted); font-size:12.5px;"><i class="fa-solid fa-sparkles"></i> Synthesizing next-slab forecast, peer benchmarks, and VMI shortage priorities...</div>`;

    const plan = plState.lastPlan;
    const compactPacket = {
      scope: plState.targetKey,
      slabAhead: plState.slabAhead,
      projectedParity: plState.parity,
      safetyBufferPct: plState.safetyBufferPct,
      units: plan.unitPredictions.map(p => ({
        mc: p.unit.mc,
        equipment: p.unit.equipment,
        model: p.unit.model,
        currentSmr: p.unit.currentSmr,
        remainingHrsToNext: p.unit.remainingHrs,
        eta: p.unit.etaLabel,
        targetSlab: p.targetSlabLabel,
        method: p.method,
        predCapBudget: Math.round(p.predCapBudget),
        predFmc: Math.round(p.predFmc),
        predNonCap: Math.round(p.predNonCap),
        predGet: Math.round(p.predGet),
        predGap: Math.round(p.predNetGap)
      })),
      topOrderNowUmcs: plan.umcItems.filter(i => i.actionKey === 'order').slice(0, 8).map(i => ({
        umc: i.material, desc: i.description, cat: i.category, basis: i.basis,
        predQty: i.predictedQty, vmiAvail: i.vmiAvail, orderQty: i.netOrderQty, orderCost: Math.round(i.orderCost)
      })),
      topKeepInStockUmcs: plan.umcItems.filter(i => i.actionKey === 'instock').slice(0, 5).map(i => ({
        umc: i.material, desc: i.description, predQty: i.predictedQty, vmiAvail: i.vmiAvail
      }))
    };

    const prompt = `Write a sharp, executive 3-section Next-Slab Strategic Maintenance & Procurement Brief (plain Markdown only, NO \`\`\`widget blocks) based strictly on the provided planning forecast packet:
1. **Budget & Overrun Risk** (exact predicted CAP Fund vs FMC/Non-Cap/GET and contingency reserve)
2. **Immediate Procurement & Stock Strategy** (exact top UMCs to ORDER NOW vs KEEP IN STOCK, with quantities and costs)
3. **Peer-Machine Lessons & Timeline** (upcoming slab crossing ETAs and peer benchmark takeaways).
Keep it concise (<= 220 words) with exact ₹ figures.`;

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          context: { activeView: 'planner', planningForecastPacket: compactPacket }
        })
      });

      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let accText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const obj = JSON.parse(payload);
            if (obj.delta) {
              accText += obj.delta;
              if (body) body.innerHTML = `<div class="pl-ai-stream-prose">${formatSimpleMarkdown(accText)}</div>`;
            }
          } catch (_) {}
        }
      }

      if (!accText.trim()) throw new Error('Empty stream');
      if (status) status.textContent = 'Gemini AI Brief • Live Verified';
    } catch (err) {
      if (status) status.textContent = 'Instant Local Brief (Offline Fallback)';
      if (body) body.innerHTML = renderLocalBriefHtml(plan);
    } finally {
      plState.aiBriefRunning = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> Generate AI Planning Brief`;
      }
    }
  }

  // ==========================================================================
  // CONTROLS & ORCHESTRATION
  // ==========================================================================
  function initControlsOnce(readinessUnits) {
    if (plState.initialized) return;
    plState.initialized = true;

    populateTargetDropdown(readinessUnits);

    document.getElementById('plTargetSelect')?.addEventListener('change', (e) => {
      plState.targetKey = e.target.value;
      renderPlanner();
    });

    document.getElementById('plSlabHorizon')?.addEventListener('change', (e) => {
      plState.slabAhead = Number(e.target.value) || 1;
      renderPlanner();
    });

    document.getElementById('plParity')?.addEventListener('input', (e) => {
      plState.parity = Number(e.target.value) || 2.09;
      const lbl = document.getElementById('plParityVal');
      if (lbl) lbl.textContent = `${plState.parity.toFixed(2)}× (₹${(plState.parity * 42).toFixed(1)})`;
      renderPlanner();
    });

    document.getElementById('plSafetyBuffer')?.addEventListener('input', (e) => {
      plState.safetyBufferPct = Number(e.target.value) || 0;
      const lbl = document.getElementById('plSafetyVal');
      if (lbl) lbl.textContent = `+${plState.safetyBufferPct}%`;
      renderPlanner();
    });

    document.getElementById('plCategoryFocus')?.addEventListener('change', (e) => {
      plState.categoryFocus = e.target.value;
      renderPlanner();
    });

    document.querySelectorAll('#plUmcActionPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        plState.umcActionFilter = btn.getAttribute('data-plact');
        document.querySelectorAll('#plUmcActionPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        if (plState.lastPlan) renderUmcTable(plState.lastPlan.umcItems);
      });
    });

    document.getElementById('plUmcSearch')?.addEventListener('input', (e) => {
      plState.umcSearch = e.target.value.trim().toLowerCase();
      if (plState.lastPlan) renderUmcTable(plState.lastPlan.umcItems);
    });

    document.querySelectorAll('#plYearlyMetricPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        plState.yearlyMetric = btn.getAttribute('data-plm');
        document.querySelectorAll('#plYearlyMetricPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        if (plState.lastPlan) renderTrendCharts(plState.lastPlan.unitPredictions);
      });
    });

    document.querySelectorAll('#plSlabTrendModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        plState.slabTrendMode = btn.getAttribute('data-plsm');
        document.querySelectorAll('#plSlabTrendModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        if (plState.lastPlan) renderTrendCharts(plState.lastPlan.unitPredictions);
      });
    });

    document.getElementById('btnExportPlannerCsv')?.addEventListener('click', () => {
      if (!plState.lastPlan) return;
      const headers = [
        'UMC / Material', 'Description', 'Spend Category', 'Prediction Basis',
        'Target Machines', 'Target Slab', 'Predicted Qty', 'VMI Available',
        'Net Order Qty (Shortage)', 'Est Unit Rate (INR)', 'Planned Cost (INR)',
        'Shortage Order Cost (INR)', 'Planning Action'
      ];
      const rows = plState.lastPlan.umcItems.map(i => [
        i.material, i.description, i.category, i.basis, i.machines, i.targetSlabs,
        i.predictedQty, i.vmiAvail === null ? 'UNMAPPED' : i.vmiAvail,
        i.netOrderQty, i.unitRate.toFixed(2), i.plannedCost.toFixed(2),
        i.orderCost.toFixed(2), i.actionLabel
      ]);
      const csv = [
        headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KIM_NextSlab_Procurement_Plan_${plState.targetKey.replace(/[^A-Za-z0-9_-]/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    document.getElementById('btnGenerateAiBrief')?.addEventListener('click', generateGeminiPlanningBrief);

    document.getElementById('btnOpenBriefInChat')?.addEventListener('click', () => {
      const fab = document.getElementById('kimChatFab') || document.getElementById('btnAskKimAi');
      if (fab) fab.click();
      const input = document.getElementById('kimChatInput');
      if (input && plState.lastPlan) {
        const label = plState.targetKey.replace('MC::', '').replace('EQ::', '');
        input.value = `Give me a detailed next-slab procurement plan and UMC order list for ${label === 'ALL' ? 'all active fleet units' : label}`;
        input.focus();
      }
    });
  }

  function renderPlanner() {
    const panel = document.getElementById('view-planner');
    if (!panel) return;

    const readinessUnits = computeReadinessBoard();
    initControlsOnce(readinessUnits);

    const targetUnits = resolveTargetUnits(readinessUnits);
    const unitPredictions = targetUnits.map(u => predictForUnit(u, plState.slabAhead, plState.parity, plState.safetyBufferPct));
    const umcItems = buildUmcProcurementPlan(unitPredictions, plState.categoryFocus, plState.safetyBufferPct);

    plState.lastPlan = { readinessUnits, unitPredictions, umcItems };

    renderReadinessBoard(readinessUnits);
    renderForecastKpis(unitPredictions, umcItems);
    renderUmcTable(umcItems);
    renderTrendCharts(unitPredictions);

    // Populate instant local executive brief summary whenever scope changes (unless Gemini is actively streaming)
    if (!plState.aiBriefRunning) {
      const body = document.getElementById('plAiBriefBody');
      const status = document.getElementById('plAiBriefStatus');
      if (body) body.innerHTML = renderLocalBriefHtml(plState.lastPlan);
      if (status) status.textContent = 'Instant Local Brief • Click "Generate AI Planning Brief" for Gemini Deep Analysis';
    }
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    plState.currencyMode = dashState.currencyMode || 'M';
    plState.darkMode = Boolean(dashState.darkMode);

    const prevCoh = plState.dashCohort;
    const prevEq = plState.dashEquipment;
    const prevMc = plState.dashMc;
    plState.dashCohort = dashState.fleetCohort || 'ALL';
    plState.dashEquipment = dashState.equipment || 'ALL';
    plState.dashMc = dashState.mc || 'ALL';

    if (plState.dashCohort !== prevCoh || plState.dashMc !== prevMc || plState.dashEquipment !== prevEq) {
      if (plState.dashMc !== 'ALL' && plState.dashMc !== '60243') {
        plState.targetKey = `MC::${plState.dashMc}`;
      } else if (plState.dashEquipment !== 'ALL') {
        plState.targetKey = `EQ::${plState.dashEquipment}`;
      } else {
        plState.targetKey = 'ALL';
      }
      const sel = document.getElementById('plTargetSelect');
      if (sel) sel.value = plState.targetKey;
    }

    if (dashState.activeView === 'planner' || dashState.activeView === 'all') {
      renderPlanner();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(plState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  // Grounded context helper exposed to KIM AI Copilot (recon_query_engine.js)
  function getCopilotPlanningContext(scope = {}) {
    const readiness = computeReadinessBoard();
    let targets = readiness.filter(u => !u.retired);
    if (scope.mc && scope.mc !== 'ALL') {
      const m = targets.filter(u => u.mc === scope.mc);
      if (m.length) targets = m;
    } else if (scope.equipment && scope.equipment !== 'ALL') {
      const e = targets.filter(u => u.equipment === scope.equipment);
      if (e.length) targets = e;
    }
    const preds = targets.map(u => predictForUnit(u, 1, 2.09, 10));
    const umcs = buildUmcProcurementPlan(preds, 'ALL', 10);
    return {
      imminentCrossings: readiness
        .filter(u => !u.retired && u.remainingHrs <= 1500)
        .sort((a, b) => a.remainingHrs - b.remainingHrs)
        .map(u => ({
          mc: u.mc, equipment: u.equipment, currentSmr: u.currentSmr,
          nextSlab: u.nextSlabLabel, remainingHrs: u.remainingHrs, eta: u.etaLabel, peers: u.peersInNextSlab
        })),
      nextSlabForecasts: preds.map(p => ({
        mc: p.unit.mc, equipment: p.unit.equipment, model: p.unit.model,
        targetSlab: p.targetSlabLabel, interval: p.targetInterval,
        method: p.method, predCapBudget: Math.round(p.predCapBudget),
        predFmc: Math.round(p.predFmc), predNonCap: Math.round(p.predNonCap),
        predGet: Math.round(p.predGet), predGap: Math.round(p.predNetGap)
      })),
      topOrderNowUmcs: umcs.filter(i => i.actionKey === 'order').slice(0, 12).map(i => ({
        umc: i.material, desc: i.description, cat: i.category, basis: i.basis,
        predQty: i.predictedQty, vmiAvail: i.vmiAvail, orderQty: i.netOrderQty,
        orderCost: Math.round(i.orderCost)
      })),
      keepInStockCount: umcs.filter(i => i.actionKey === 'instock').length,
      verifyStockCount: umcs.filter(i => i.actionKey === 'verify').length
    };
  }

  window.KIM_TREND_PLANNER = {
    CONTRACT_SLAB_RATES,
    renderPlanner,
    syncFromDashboard,
    onViewActivated: () => { renderPlanner(); resizeCharts(); },
    resizeCharts,
    getCopilotPlanningContext
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
