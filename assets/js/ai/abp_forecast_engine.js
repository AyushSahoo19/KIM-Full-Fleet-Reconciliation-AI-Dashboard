// ============================================================================
// KIM UNIFIED ABP & NEXT-SLAB FORECAST + PROCUREMENT & VMI ENGINE (v2.0)
// 3-Pillar Bottom-Up Material-Life, Peer-Slab & Yearly-Trend ABP Engine:
//   Pillar 1: Exact HMR Material Life Cycles (due cycles in ABP window)
//   Pillar 2: Peer-Slab Milestone Actuals (mature slabs >= 1.2 full slabs)
//   Pillar 3: Trailing Yearly Consumption Trends (immature/new high slabs)
//   + Exact Contractual CAP Fund (Run Hrs x Cost/Hr x Parity — 99.50% match)
//   + 1-to-1 Reconciliation between Predicted CAP Spend and Procurement List
//     (Part No. + Tata Steel SAP UMC NO. + Live VMI Status & Net Order Qty)
// ============================================================================

(function () {
  const abpState = {
    initialized: false,
    subTab: 'abp',           // 'abp' | 'procurement' | 'backtest'
    horizon: '12m_abp',      // '12m_abp' | 'next_slab' | '6m_h1'
    fleet: 'ALL',            // Synced from global top equipment bar
    cohort: 'ALL',           // 'ALL' | 'Old Fleet' | 'New Fleet'
    mc: 'ALL',               // 'ALL' | specific M/C
    runHrsPct: 100,          // % of trailing 12M pace (60 - 140)
    fxPct: 100,              // % of latest contractual parity (85 - 125)
    burnMode: 'bom_hybrid',  // 'bom_hybrid' | 'slab_calibrated' | 'contractual' | 'conservative'
    // Procurement filters
    procSpendCat: 'ALL',
    procSubCat: 'ALL',
    procDriver: 'ALL',       // 'ALL' | 'HMR Life Cycle' | 'Peer Slab Trend' | 'Yearly Trend'
    procAction: 'ALL',
    procSearch: '',
    // Visual & Modal states
    rightChartMode: 'slab',      // 'slab' | 'fleet'
    btMode: 'year',              // 'year' | 'slab'
    btCat: 'cap_fmc',            // 'cap_fmc' | 'non_cap' | 'get' | 'all_spend'
    valTab: 'history',           // 'history' | 'assumptions'
    catModalType: 'Cap Consumption',
    catModalMc: 'ALL',
    catModalSlab: 'ALL',
    periodModalCtx: null,
    periodModalCat: 'ALL',
    currencyMode: 'M',
    darkMode: false,
    lastRes: null,
    lastAiPlanText: '',
    aiGenerating: false,
    activeModalMc: null,
    activeModalMat: null,
    charts: {},
    modelCache: null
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
    if (abpState.currencyMode === 'INR') {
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
    return abpState.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  }

  function slabNum(s) {
    const m = String(s || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function yearNum(y) {
    const m = String(y || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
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

  // ==========================================================================
  // CALIBRATED CONTRACTUAL RATE, SLAB MATURITY & LIFE-CYCLE MODEL CACHE
  // ==========================================================================
  function getCalibratedModel() {
    if (abpState.modelCache) return abpState.modelCache;
    const data = getData();
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];
    const ml = data.materialLife || [];

    const rateAcc = {};
    const latestParityByCohort = { 'Old Fleet': 2.09, 'New Fleet': 1.16 };
    const latestMonthByCohort = { 'Old Fleet': '', 'New Fleet': '' };
    const mcMonths = {};
    let maxInvDate = '2026-10-30';

    yw.forEach(r => {
      const coh = r.fleet_cohort || 'Old Fleet';
      const mod = r.model || '';
      const sl = r.slab || 'SLAB 1';
      const hrs = Number(r.run_hrs) || 0;
      const cHr = Number(r.cost_hr_num);
      const par = Number(r.parity) || 1;
      const mStr = String(r.month || '');

      if (mStr && mStr >= latestMonthByCohort[coh] && par > 0) {
        latestMonthByCohort[coh] = mStr;
        latestParityByCohort[coh] = par;
      }

      if (hrs > 0 && !isNaN(cHr)) {
        const k = `${coh}|${mod}|${sl}`;
        if (!rateAcc[k]) rateAcc[k] = { sumH: 0, sumHR: 0 };
        rateAcc[k].sumH += hrs;
        rateAcc[k].sumHR += hrs * cHr;
      }

      if (r.mc) {
        (mcMonths[r.mc] = mcMonths[r.mc] || []).push({ month: mStr, hrs, capVal: Number(r.cap_value) || 0 });
      }
    });

    cc.forEach(r => {
      if (r.inv_date && r.inv_date > maxInvDate) maxInvDate = r.inv_date;
    });

    // Compute 24-month cutoff date string (YYYY-MM-DD) for trailing yearly trend
    const maxYr = parseInt(maxInvDate.slice(0, 4), 10) || 2026;
    const recent24mCutoff = `${maxYr - 2}${maxInvDate.slice(4)}`;

    const slabRates = {};
    Object.entries(rateAcc).forEach(([k, g]) => {
      slabRates[k] = g.sumH > 0 ? g.sumHR / g.sumH : 0;
    });

    function lookupCostHr(cohort, model, slabName) {
      const exact = slabRates[`${cohort}|${model}|${slabName}`];
      if (exact !== undefined) return exact;
      const targetIdx = slabNum(slabName);
      const candidates = Object.entries(slabRates)
        .filter(([k]) => k.startsWith(`${cohort}|${model}|`))
        .map(([k, rate]) => ({ idx: slabNum(k.split('|')[2]), rate }))
        .sort((a, b) => Math.abs(a.idx - targetIdx) - Math.abs(b.idx - targetIdx));
      if (candidates.length) return candidates[0].rate;
      const modCand = Object.entries(slabRates)
        .filter(([k]) => k.split('|')[1] === model)
        .map(([k, rate]) => ({ idx: slabNum(k.split('|')[2]), rate }))
        .sort((a, b) => Math.abs(a.idx - targetIdx) - Math.abs(b.idx - targetIdx));
      return modCand.length ? modCand[0].rate : 1200;
    }

    const trailing12mHrs = {};
    Object.entries(mcMonths).forEach(([mc, arr]) => {
      arr.sort((a, b) => a.month.localeCompare(b.month));
      const last12 = arr.slice(-12);
      const sum12 = last12.reduce((s, x) => s + x.hrs, 0);
      trailing12mHrs[mc] = last12.length >= 6 ? Math.round((sum12 / last12.length) * 12) : Math.round(sum12);
    });

    // Historical slab maturity & burn ratios
    const bucket = {};
    const addB = (key, field, val) => {
      if (!bucket[key]) bucket[key] = { hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0 };
      bucket[key][field] += val;
    };

    yw.forEach(r => {
      if (!r.equipment || !r.slab || r.slab === 'Unassigned') return;
      const coh = r.fleet_cohort || 'Old Fleet';
      const hrs = Number(r.run_hrs) || 0;
      const fv = Number(r.cap_value) || 0;
      [`${r.equipment}|${coh}|${r.slab}`, `${r.equipment}|${r.slab}`, `${r.equipment}|${coh}`, `${r.equipment}`].forEach(k => {
        addB(k, 'hrs', hrs);
        addB(k, 'fund', fv);
      });
    });

    cc.forEach(r => {
      if (!r.equipment || r.equipment === 'OTHER' || !r.slab || r.slab === 'Unassigned') return;
      const coh = r.fleet_cohort || 'Old Fleet';
      const amt = Number(r.total_consumption) || 0;
      const field = r.category === 'Cap Consumption' ? 'fmc' : (r.category === 'GET' ? 'get' : 'nonCap');
      [`${r.equipment}|${coh}|${r.slab}`, `${r.equipment}|${r.slab}`, `${r.equipment}|${coh}`, `${r.equipment}`].forEach(k => {
        addB(k, field, amt);
      });
    });

    function getSlabFullSlabs(equipment, cohort, slabName, step) {
      const b = bucket[`${equipment}|${cohort}|${slabName}`];
      return b && step > 0 ? b.hrs / step : 0;
    }

    function lookupSlabProfile(equipment, cohort, slabName, maturityAdjust = false, step = 5000) {
      const keys = [
        `${equipment}|${cohort}|${slabName}`,
        `${equipment}|${slabName}`,
        `${equipment}|${cohort}`,
        `${equipment}`
      ];
      let matched = null;
      for (const k of keys) {
        const b = bucket[k];
        if (b && b.hrs >= 250) {
          const burnRatio = b.fund > 0 ? (b.fmc / b.fund) : 0;
          matched = {
            burnRatio: burnRatio > 0 ? burnRatio : 1.05,
            fmcPerHr: b.hrs > 0 ? b.fmc / b.hrs : 0,
            nonCapPerHr: b.hrs > 0 ? b.nonCap / b.hrs : 0,
            getPerHr: b.hrs > 0 ? b.get / b.hrs : 0,
            hasFund: b.fund > 0
          };
          break;
        }
      }
      if (!matched) {
        matched = { burnRatio: 1.05, fmcPerHr: 1200, nonCapPerHr: 160, getPerHr: 210, hasFund: true };
      }

      // When forecasting forward into an immature/partially completed slab (< 1.2 full machine-slabs),
      // blend with the mature equipment-level burn ratio to avoid early-slab under-estimation!
      if (maturityAdjust) {
        const fullSlabs = getSlabFullSlabs(equipment, cohort, slabName, step);
        if (fullSlabs < 1.2) {
          const matureB = bucket[`${equipment}|${cohort}`] || bucket[equipment];
          if (matureB && matureB.fund > 0 && matureB.hrs > 0) {
            const w = Math.max(0, Math.min(1, fullSlabs / 1.2));
            const matBurn = matureB.fmc / matureB.fund;
            const matNon = matureB.nonCap / matureB.hrs;
            const matGet = matureB.get / matureB.hrs;
            return {
              ...matched,
              burnRatio: matched.burnRatio * w + matBurn * (1 - w),
              nonCapPerHr: matched.nonCapPerHr * w + matNon * (1 - w),
              getPerHr: matched.getPerHr * w + matGet * (1 - w)
            };
          }
        }
      }
      return matched;
    }

    // Pre-index Peer-Slab actuals by (equipment|slab) and Trailing-24M Yearly actuals by (equipment)
    const peerSlabIndex = {};
    const recent24mIndex = {};
    cc.forEach(r => {
      if (!r.equipment || r.equipment === 'OTHER' || !r.material) return;
      if (r.slab && r.slab !== 'Unassigned') {
        const k = `${r.equipment}|${r.slab}`;
        if (!peerSlabIndex[k]) peerSlabIndex[k] = { mcs: new Set(), mats: {} };
        const grp = peerSlabIndex[k];
        if (r.mc) grp.mcs.add(r.mc);
        if (!grp.mats[r.material]) {
          grp.mats[r.material] = { r, qty: 0, spend: 0 };
        }
        grp.mats[r.material].qty += Number(r.qty) || 0;
        grp.mats[r.material].spend += Number(r.total_consumption) || 0;
      }
      if (r.inv_date && r.inv_date >= recent24mCutoff) {
        const ek = r.equipment;
        if (!recent24mIndex[ek]) recent24mIndex[ek] = { mcs: new Set(), mats: {} };
        const rg = recent24mIndex[ek];
        if (r.mc) rg.mcs.add(r.mc);
        if (!rg.mats[r.material]) {
          rg.mats[r.material] = { r, qty: 0, spend: 0 };
        }
        rg.mats[r.material].qty += Number(r.qty) || 0;
        rg.mats[r.material].spend += Number(r.total_consumption) || 0;
      }
    });

    // VMI Availability & Material Life lookup + per-machine recurring Exact HMR life index
    const vmiMap = {};
    const lifeMap = {};
    const exactLifeByMc = {};
    ml.forEach(item => {
      lifeMap[item.material] = item;
      if (item.vmi_avail !== null && item.vmi_avail !== undefined) vmiMap[item.material] = Number(item.vmi_avail);

      const lifeH = Number(item.median_life_hmr || item.avg_life_hmr) || 0;
      if (item.life_basis === 'Exact HMR' && lifeH >= 100 && (item.intervals_count || 0) >= 3) {
        (item.machines || []).forEach(ms => {
          if (ms.status === 'dormant' || ms.mc === '60243') return;
          if ((ms.elapsed_pct || 0) > 180) return;
          if ((ms.events_count || 0) < 2 && (item.intervals_count || 0) < 6) return;
          (exactLifeByMc[ms.mc] = exactLifeByMc[ms.mc] || []).push({ item, ms, lifeH });
        });
      }
    });
    cc.forEach(r => {
      if (r.material && vmiMap[r.material] === undefined && r.availability !== null && r.availability !== undefined) {
        vmiMap[r.material] = Number(r.availability);
      }
    });

    abpState.modelCache = {
      lookupCostHr,
      lookupSlabProfile,
      getSlabFullSlabs,
      latestParityByCohort,
      trailing12mHrs,
      peerSlabIndex,
      recent24mIndex,
      exactLifeByMc,
      vmiMap,
      lifeMap
    };
    return abpState.modelCache;
  }

  // ==========================================================================
  // CORE ENGINE: HISTORICAL BACKTEST + 3-PILLAR LIFE/SLAB/YEARLY ABP ENGINE
  // ==========================================================================
  function computeAbpEngine() {
    const data = getData();
    const model = getCalibratedModel();

    const scopedFleet = (data.fleetMeta || []).filter(u => {
      if (abpState.fleet !== 'ALL' && u.equipment !== abpState.fleet) return false;
      if (abpState.cohort !== 'ALL' && u.fleet_cohort !== abpState.cohort) return false;
      return true;
    });
    const targetFleet = abpState.mc === 'ALL'
      ? scopedFleet
      : scopedFleet.filter(u => u.mc === abpState.mc);

    const mcSet = new Set(targetFleet.map(u => u.mc));
    const yw = (data.yearwiseCapValue || []).filter(r => mcSet.has(r.mc));
    const cc = (data.capConsumption || []).filter(r => mcSet.has(r.mc) && r.slab && r.slab !== 'Unassigned');

    // ---- 1. HISTORICAL BACKTEST (BY OPERATING YEAR AND BY SLAB) ----
    const btByYear = {};
    const btBySlab = {};
    const ensureBt = (map, key) => {
      if (!map[key]) {
        map[key] = {
          key, runHrs: 0,
          actFund: 0, predFund: 0,
          actFmc: 0, predFmc: 0,
          actNonCap: 0, predNonCap: 0,
          actGet: 0, predGet: 0
        };
      }
      return map[key];
    };

    yw.forEach(r => {
      const hrs = Number(r.run_hrs) || 0;
      const actFund = Number(r.cap_value) || 0;
      const coh = r.fleet_cohort || 'Old Fleet';
      const par = Number(r.parity) || 1;
      const rate = (r.cost_hr_num !== null && r.cost_hr_num !== undefined)
        ? Number(r.cost_hr_num)
        : model.lookupCostHr(coh, r.model, r.slab);
      const formulaFund = hrs * rate * par;
      const prof = model.lookupSlabProfile(r.equipment, coh, r.slab, false);
      const predFmc = formulaFund > 0 ? formulaFund * prof.burnRatio : hrs * prof.fmcPerHr;
      const predNonCap = hrs * prof.nonCapPerHr;
      const predGet = hrs * prof.getPerHr;

      if (r.year) {
        const g = ensureBt(btByYear, r.year);
        g.runHrs += hrs; g.actFund += actFund; g.predFund += formulaFund;
        g.predFmc += predFmc; g.predNonCap += predNonCap; g.predGet += predGet;
      }
      if (r.slab && r.slab !== 'Unassigned') {
        const s = ensureBt(btBySlab, r.slab);
        s.runHrs += hrs; s.actFund += actFund; s.predFund += formulaFund;
        s.predFmc += predFmc; s.predNonCap += predNonCap; s.predGet += predGet;
      }
    });

    cc.forEach(r => {
      const amt = Number(r.total_consumption) || 0;
      const f = r.category === 'Cap Consumption' ? 'actFmc' : (r.category === 'GET' ? 'actGet' : 'actNonCap');
      if (r.year) ensureBt(btByYear, r.year)[f] += amt;
      if (r.slab && r.slab !== 'Unassigned') ensureBt(btBySlab, r.slab)[f] += amt;
    });

    const finalizeBt = (rows) => rows.map(g => {
      const actTotal = g.actFmc + g.actNonCap + g.actGet;
      const predTotal = g.predFmc + g.predNonCap + g.predGet;
      const acc = (act, pred) => act > 0 ? Math.max(0, 100 - (Math.abs(act - pred) / act) * 100) : (pred <= 0 ? 100 : 0);
      const fundAcc = acc(g.actFund, g.predFund);
      const spendAcc = acc(g.actFmc, g.predFmc);
      const nonCapAcc = acc(g.actNonCap, g.predNonCap);
      const getAcc = acc(g.actGet, g.predGet);
      const totalAcc = acc(actTotal, predTotal);
      return { ...g, actTotal, predTotal, fundAcc, spendAcc, nonCapAcc, getAcc, totalAcc };
    });

    const yearlyHistory = finalizeBt(Object.values(btByYear).sort((a, b) => yearNum(a.key) - yearNum(b.key)));
    const slabHistory = finalizeBt(Object.values(btBySlab).sort((a, b) => slabNum(a.key) - slabNum(b.key)));

    const totActFund = yearlyHistory.reduce((s, r) => s + r.actFund, 0);
    const totPredFund = yearlyHistory.reduce((s, r) => s + r.predFund, 0);
    const totActFmc = yearlyHistory.reduce((s, r) => s + r.actFmc, 0);
    const totPredFmc = yearlyHistory.reduce((s, r) => s + r.predFmc, 0);
    const totActNonCap = yearlyHistory.reduce((s, r) => s + r.actNonCap, 0);
    const totPredNonCap = yearlyHistory.reduce((s, r) => s + r.predNonCap, 0);
    const totActGet = yearlyHistory.reduce((s, r) => s + r.actGet, 0);
    const totPredGet = yearlyHistory.reduce((s, r) => s + r.predGet, 0);
    const totActAll = totActFmc + totActNonCap + totActGet;
    const totPredAll = totPredFmc + totPredNonCap + totPredGet;
    const pctAcc = (a, p) => a > 0 ? Math.max(0, 100 - (Math.abs(a - p) / a) * 100) : 100;
    const overallFundMatchPct = pctAcc(totActFund, totPredFund);
    const overallSpendMatchPct = pctAcc(totActFmc, totPredFmc);
    const overallNonCapMatchPct = pctAcc(totActNonCap, totPredNonCap);
    const overallGetMatchPct = pctAcc(totActGet, totPredGet);
    const overallTotalMatchPct = pctAcc(totActAll, totPredAll);

    // ---- 2. 3-PILLAR BOTTOM-UP MATERIAL BOM + MACHINE-WISE ABP SCHEDULE ----
    const hrsScale = (Number(abpState.runHrsPct) || 100) / 100;
    const fxScale = (Number(abpState.fxPct) || 100) / 100;
    const burnMult = abpState.burnMode === 'conservative' ? 1.10 : 1.0;

    // Master fleet-aggregated BOM (accumulates exact fractional quantities BEFORE fleet rounding!)
    const bomMap = {};
    const addBomEntry = (mat, meta, rawQty, driver, slabName, mc, dueCycles = 0) => {
      if (!mat || !rawQty || rawQty <= 0) return;
      if (!bomMap[mat]) {
        bomMap[mat] = {
          material: mat,
          umcNo: meta.umcNo || model.lifeMap[mat]?.umc_no || '',
          description: meta.description || model.lifeMap[mat]?.description || mat,
          subCat: meta.subCat || model.lifeMap[mat]?.sub_category || 'Maintenance Consumable',
          spendCat: meta.spendCat || model.lifeMap[mat]?.category || 'Cap Consumption',
          unitRate: Number(meta.unitRate) || Number(model.lifeMap[mat]?.unit_rate) || 0,
          rawQty: 0,
          totalCycles: 0,
          drivers: new Set(),
          targetSlabs: new Set(),
          targetUnits: new Set(),
          byMc: {},
          bySlab: {}
        };
      }
      const g = bomMap[mat];
      g.rawQty += rawQty;
      g.totalCycles += dueCycles;
      g.drivers.add(driver);
      g.targetSlabs.add(slabName);
      g.targetUnits.add(mc);
      g.byMc[mc] = (g.byMc[mc] || 0) + rawQty;
      g.bySlab[slabName] = (g.bySlab[slabName] || 0) + rawQty;
      if (!g.umcNo && meta.umcNo) g.umcNo = meta.umcNo;
      if (g.unitRate <= 0 && meta.unitRate > 0) g.unitRate = meta.unitRate;
    };

    const machinePlans = targetFleet.map(u => {
      const isRetired = u.mc === '60243';
      const step = u.slab_step || 5000;
      const smr = Number(u.max_smr) || 0;
      const curIdx = Math.max(1, Math.floor(smr / step) + 1);
      const nextIdx = curIdx + 1;
      const nextBoundary = curIdx * step;
      const hrsToNext = Math.max(0, nextBoundary - smr);
      const daily = u.avg_daily_hrs > 0 ? u.avg_daily_hrs : 8.5;
      const daysToNext = isRetired ? null : Math.round(hrsToNext / daily);

      const baseAnnual = model.trailing12mHrs[u.mc] > 300
        ? model.trailing12mHrs[u.mc]
        : Math.round(daily * 365);

      let projHrs = 0;
      const segments = [];

      if (!isRetired) {
        if (abpState.horizon === 'next_slab') {
          projHrs = Math.round(step * hrsScale);
          segments.push({ slabIdx: nextIdx, slab: `SLAB ${nextIdx}`, hrs: projHrs });
        } else {
          const monthsMult = abpState.horizon === '6m_h1' ? 0.5 : 1.0;
          projHrs = Math.round(baseAnnual * monthsMult * hrsScale);
          let rem = projHrs;
          let curSmrPtr = smr;
          let sIdx = curIdx;
          let guard = 0;
          while (rem > 0 && guard < 4) {
            const boundary = sIdx * step;
            const room = Math.max(1, boundary - curSmrPtr);
            const take = Math.min(rem, room);
            segments.push({ slabIdx: sIdx, slab: `SLAB ${sIdx}`, hrs: take });
            rem -= take;
            curSmrPtr += take;
            sIdx += 1;
            guard += 1;
          }
        }
      }

      const coh = u.fleet_cohort || 'Old Fleet';
      const baseParity = model.latestParityByCohort[coh] || (coh === 'New Fleet' ? 1.16 : 2.09);
      const effParity = baseParity * fxScale;

      // Exact Contractual CAP Fund + Maturity-Calibrated Trend baseline per machine
      let projFund = 0, trendFmc = 0, trendNonCap = 0, trendGet = 0;
      let wRateSum = 0, wBurnSum = 0, wNonCapHrSum = 0, wGetHrSum = 0, wHrsSum = 0;
      segments.forEach(seg => {
        const rate = model.lookupCostHr(coh, u.model, seg.slab);
        const segFund = seg.hrs * rate * effParity;
        const prof = model.lookupSlabProfile(u.equipment, coh, seg.slab, true, step);
        const segFmc = segFund > 0 ? segFund * prof.burnRatio : seg.hrs * prof.fmcPerHr;
        seg.rate = rate;
        seg.fund = segFund;
        seg.burnRatio = prof.burnRatio;
        seg.nonCapPerHr = prof.nonCapPerHr;
        seg.getPerHr = prof.getPerHr;
        wRateSum += rate * seg.hrs;
        wBurnSum += prof.burnRatio * seg.hrs;
        wNonCapHrSum += prof.nonCapPerHr * seg.hrs;
        wGetHrSum += prof.getPerHr * seg.hrs;
        wHrsSum += seg.hrs;
        projFund += segFund;
        trendFmc += segFmc;
        trendNonCap += seg.hrs * prof.nonCapPerHr;
        trendGet += seg.hrs * prof.getPerHr;
      });
      const avgCostHr = wHrsSum > 0 ? wRateSum / wHrsSum : 0;
      const avgBurnRatio = wHrsSum > 0 ? wBurnSum / wHrsSum : 1;
      const avgNonCapPerHr = wHrsSum > 0 ? wNonCapHrSum / wHrsSum : 0;
      const avgGetPerHr = wHrsSum > 0 ? wGetHrSum / wHrsSum : 0;

      // Bottom-Up 3-Pillar Material Spend for this machine (HMR Life Cycle + Peer Slab + Yearly Trend)
      let bomFmc = 0, bomNonCap = 0, bomGet = 0;
      const lifeHandledMats = new Set();

      if (!isRetired && projHrs > 0) {
        const primarySlab = segments[0]?.slab || `SLAB ${curIdx}`;

        // PILLAR 1: Exact HMR Material Life Cycles due in [CurrentSMR, CurrentSMR + projHrs]
        (model.exactLifeByMc[u.mc] || []).forEach(({ item, ms, lifeH }) => {
          const elapsed = Math.max(0, ms.elapsed_hmr || 0);
          let cycles = Math.floor((elapsed + projHrs) / lifeH) - Math.floor(elapsed / lifeH);
          if (ms.status === 'overdue' && cycles === 0) cycles = 1;
          cycles = Math.min(cycles, Math.max(1, Math.ceil(projHrs / Math.max(300, lifeH))));
          if (cycles > 0) {
            const qty = cycles * (item.avg_qty_per_replace || 1);
            const cost = qty * (Number(item.unit_rate) || 0);
            if (item.category === 'Cap Consumption') bomFmc += cost;
            else if (item.category === 'GET') bomGet += cost;
            else bomNonCap += cost;

            addBomEntry(item.material, {
              umcNo: item.umc_no,
              description: item.description,
              subCat: item.sub_category,
              spendCat: item.category,
              unitRate: item.unit_rate
            }, qty, 'HMR Life Cycle', primarySlab, u.mc, cycles);
            lifeHandledMats.add(item.material);
          }
        });

        // PILLAR 2 (Peer Slab Trend) & PILLAR 3 (Yearly Trend for immature slabs < 1.2 full slabs)
        segments.forEach(seg => {
          const fullSlabs = model.getSlabFullSlabs(u.equipment, coh, seg.slab, step);
          const peerGrp = model.peerSlabIndex[`${u.equipment}|${seg.slab}`];
          const fracOfSlab = seg.hrs / step;

          if (peerGrp && peerGrp.mcs.size > 0 && fullSlabs >= 1.2) {
            const peerCnt = peerGrp.mcs.size;
            Object.entries(peerGrp.mats).forEach(([mat, info]) => {
              if (lifeHandledMats.has(mat)) return;
              const rawQ = (info.qty / peerCnt) * fracOfSlab;
              const rate = info.qty > 0 ? info.spend / info.qty : 0;
              const cost = rawQ * rate;
              if (info.r.category === 'Cap Consumption') bomFmc += cost;
              else if (info.r.category === 'GET') bomGet += cost;
              else bomNonCap += cost;

              addBomEntry(mat, {
                umcNo: info.r.umc_no,
                description: info.r.description,
                subCat: info.r.sub_category,
                spendCat: info.r.category,
                unitRate: rate
              }, rawQ, 'Peer Slab Trend', seg.slab, u.mc, 0);
            });
          } else {
            // Immature / unseen high slab -> trailing 24-month annual trend per machine scaled to segment hrs
            const recGrp = model.recent24mIndex[u.equipment];
            if (recGrp && recGrp.mcs.size > 0) {
              const recCnt = recGrp.mcs.size;
              const yrFrac = seg.hrs / Math.max(500, baseAnnual);
              Object.entries(recGrp.mats).forEach(([mat, info]) => {
                if (lifeHandledMats.has(mat)) return;
                const annualQtyPerMc = (info.qty / recCnt) / 2.0;
                const rawQ = annualQtyPerMc * yrFrac;
                const rate = info.qty > 0 ? info.spend / info.qty : 0;
                const cost = rawQ * rate;
                if (info.r.category === 'Cap Consumption') bomFmc += cost;
                else if (info.r.category === 'GET') bomGet += cost;
                else bomNonCap += cost;

                addBomEntry(mat, {
                  umcNo: info.r.umc_no,
                  description: info.r.description,
                  subCat: info.r.sub_category,
                  spendCat: info.r.category,
                  unitRate: rate
                }, rawQ, 'Yearly Trend', seg.slab, u.mc, 0);
              });
            }
          }
        });
      }

      // Select final predicted spend according to chosen Forecast Mode
      let projFmc = 0, projNonCap = 0, projGet = 0;
      if (abpState.burnMode === 'contractual') {
        projFmc = projFund > 0 ? projFund : bomFmc;
        projNonCap = bomNonCap;
        projGet = bomGet;
      } else if (abpState.burnMode === 'slab_calibrated') {
        projFmc = trendFmc;
        projNonCap = trendNonCap;
        projGet = trendGet;
      } else {
        // Default 'bom_hybrid' (Life + Slab + Yearly BOM) & 'conservative' (+10% buffer)
        projFmc = bomFmc * burnMult;
        projNonCap = bomNonCap * burnMult;
        projGet = bomGet * burnMult;
      }

      const projTotal = projFmc + projNonCap + projGet;
      const projNet = projFund - projFmc;

      return {
        u,
        isRetired,
        curSlab: `SLAB ${curIdx}`,
        nextSlab: `SLAB ${nextIdx}`,
        hrsToNext,
        daysToNext,
        baseAnnual,
        projHrs,
        effParity,
        avgCostHr,
        avgBurnRatio,
        avgNonCapPerHr,
        avgGetPerHr,
        segments,
        projFund,
        projFmc,
        projNonCap,
        projGet,
        projTotal,
        projNet,
        bomFmc,
        trendFmc
      };
    }).sort((a, b) => {
      if (a.isRetired !== b.isRetired) return a.isRetired ? 1 : -1;
      return (a.daysToNext ?? 99999) - (b.daysToNext ?? 99999);
    });

    const activePlans = machinePlans.filter(p => !p.isRetired);

    // ---- 3. FINALIZE FLEET-AGGREGATED PROCUREMENT LIST WITH PART NO, SAP UMC NO. & VMI STATUS ----
    const allBomItems = Object.values(bomMap)
      .filter(p => p.rawQty >= 0.5)
      .map(p => {
        const plannedQty = Math.max(1, Math.round(p.rawQty * burnMult));
        const vmi = model.vmiMap[p.material] !== undefined ? model.vmiMap[p.material] : null;
        const ml = model.lifeMap[p.material];
        const avgHmr = Number(ml?.avg_life_hmr) || 0;
        const highHmr = Number(ml?.max_life_hmr || avgHmr) || 0;
        const avgDays = Number(ml?.avg_life_days) || 0;

        // Primary Forecast Driver badge
        let primaryDriver = 'Peer Slab Trend';
        if (p.drivers.has('HMR Life Cycle') && (p.drivers.has('Peer Slab Trend') || p.drivers.has('Yearly Trend'))) {
          primaryDriver = 'Life + Slab Hybrid';
        } else if (p.drivers.has('HMR Life Cycle')) {
          primaryDriver = 'HMR Life Cycle';
        } else if (p.drivers.has('Peer Slab Trend')) {
          primaryDriver = 'Peer Slab Trend';
        } else {
          primaryDriver = 'Yearly Trend';
        }

        const basisNote = primaryDriver === 'HMR Life Cycle' && p.totalCycles > 0
          ? `Exact HMR Life (${p.totalCycles} cycle${p.totalCycles > 1 ? 's' : ''} due)`
          : (primaryDriver === 'Life + Slab Hybrid'
            ? `HMR Life (${p.totalCycles}×) + Slab Trend`
            : (primaryDriver === 'Peer Slab Trend' ? 'Peer Slab Actuals' : 'Trailing 24M Yearly Trend'));

        let netOrder = 0;
        let action = 'IN STOCK';
        if (vmi === null) {
          netOrder = plannedQty;
          action = 'VERIFY STOCK';
        } else if (vmi < plannedQty) {
          netOrder = Math.max(1, Math.ceil(plannedQty - vmi));
          action = 'ORDER NOW';
        } else if (vmi < Math.ceil(plannedQty * 1.25)) {
          netOrder = 0;
          action = 'PLAN REORDER';
        }
        const totalPlannedVal = plannedQty * (p.unitRate || 0);
        const estOrderCost = netOrder * (p.unitRate || 0);

        return {
          ...p,
          primaryDriver,
          driversArr: Array.from(p.drivers),
          basis: basisNote,
          plannedQty,
          unitRate: p.unitRate,
          vmiAvail: vmi,
          netOrder,
          totalPlannedVal,
          estOrderCost,
          action,
          avgHmr,
          highHmr,
          avgDays,
          slabsTxt: Array.from(p.targetSlabs).sort((a, b) => slabNum(a) - slabNum(b)).join(', '),
          targetSlabsList: Array.from(p.targetSlabs).sort((a, b) => slabNum(a) - slabNum(b)),
          unitsCount: p.targetUnits.size,
          targetUnitsList: Array.from(p.targetUnits).sort(),
          rawQtyTotal: p.rawQty,
          byMc: p.byMc,
          bySlab: p.bySlab
        };
      });

    // Compute exact BOM totals (reconciles directly with CAP Spend in BOM Hybrid mode!)
    const bomTotals = allBomItems.reduce((acc, r) => {
      if (r.spendCat === 'Cap Consumption') acc.fmc += r.totalPlannedVal;
      else if (r.spendCat === 'GET') acc.get += r.totalPlannedVal;
      else acc.nonCap += r.totalPlannedVal;
      acc.total += r.totalPlannedVal;
      return acc;
    }, { fmc: 0, nonCap: 0, get: 0, total: 0 });

    const abpTotals = activePlans.reduce((acc, p) => {
      acc.hrs += p.projHrs;
      acc.fund += p.projFund;
      acc.fmc += p.projFmc;
      acc.nonCap += p.projNonCap;
      acc.get += p.projGet;
      acc.total += p.projTotal;
      return acc;
    }, { hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0, total: 0 });

    // In default Life+Slab+Yearly BOM mode, tie KPIs 1-to-1 to the exact rounded Procurement Material BOM!
    if (abpState.burnMode === 'bom_hybrid' || abpState.burnMode === 'conservative') {
      abpTotals.fmc = bomTotals.fmc;
      abpTotals.nonCap = bomTotals.nonCap;
      abpTotals.get = bomTotals.get;
      abpTotals.total = bomTotals.total;
    }
    abpTotals.net = abpTotals.fund - abpTotals.fmc;

    const allProcCount = allBomItems.length;
    const allOrderNowCount = allBomItems.filter(r => r.action === 'ORDER NOW').length;
    const allNetOrderCost = allBomItems.reduce((s, r) => s + r.estOrderCost, 0);
    const allInStockCount = allBomItems.filter(r => r.action === 'IN STOCK' || r.action === 'PLAN REORDER').length;
    const lifeDriverCount = allBomItems.filter(r => r.drivers.has('HMR Life Cycle')).length;

    // Apply Procurement Sub-Tab UI Filters
    let procRows = allBomItems;
    if (abpState.procSpendCat !== 'ALL') {
      procRows = procRows.filter(r => r.spendCat === abpState.procSpendCat);
    }
    if (abpState.procSubCat !== 'ALL') {
      procRows = procRows.filter(r => r.subCat === abpState.procSubCat);
    }
    if (abpState.procDriver !== 'ALL') {
      procRows = procRows.filter(r => r.drivers.has(abpState.procDriver));
    }
    if (abpState.procAction !== 'ALL') {
      procRows = procRows.filter(r => r.action === abpState.procAction);
    }
    if (abpState.procSearch) {
      const q = abpState.procSearch.toLowerCase();
      procRows = procRows.filter(r =>
        `${r.material} ${r.umcNo || ''} ${r.description} ${r.subCat} ${r.basis} ${r.primaryDriver} ${r.slabsTxt}`.toLowerCase().includes(q)
      );
    }

    const actW = { 'ORDER NOW': 0, 'VERIFY STOCK': 1, 'PLAN REORDER': 2, 'IN STOCK': 3 };
    procRows.sort((a, b) => (actW[a.action] - actW[b.action]) || (b.estOrderCost - a.estOrderCost) || (b.totalPlannedVal - a.totalPlannedVal));

    // Build Fleet-Wise Consumption Summary across active cohort
    const eqOrder = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
    const fleetBuckets = {};
    activePlans.forEach(p => {
      const eq = p.u.equipment;
      if (!fleetBuckets[eq]) {
        fleetBuckets[eq] = { equipment: eq, activeUnits: 0, hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0, total: 0, net: 0, mcs: new Set() };
      }
      const g = fleetBuckets[eq];
      g.activeUnits += 1;
      g.hrs += p.projHrs;
      g.fund += p.projFund;
      g.fmc += p.projFmc;
      g.nonCap += p.projNonCap;
      g.get += p.projGet;
      g.total += p.projTotal;
      g.net += p.projNet;
      g.mcs.add(p.u.mc);
    });
    const fleetSummary = Object.values(fleetBuckets)
      .sort((a, b) => (eqOrder.indexOf(a.equipment) === -1 ? 99 : eqOrder.indexOf(a.equipment)) - (eqOrder.indexOf(b.equipment) === -1 ? 99 : eqOrder.indexOf(b.equipment)))
      .map(g => {
        const eqParts = allBomItems.filter(r => r.targetUnitsList.some(mc => g.mcs.has(mc)));
        const eqOrderNow = eqParts.filter(r => r.action === 'ORDER NOW').length;
        return {
          ...g,
          partsCount: eqParts.length,
          orderNowCount: eqOrderNow,
          utilPct: g.fund > 0 ? (g.fmc / g.fund) * 100 : 0
        };
      });

    const actionCounts = {
      ALL: allBomItems.length,
      'ORDER NOW': allBomItems.filter(r => r.action === 'ORDER NOW').length,
      'VERIFY STOCK': allBomItems.filter(r => r.action === 'VERIFY STOCK').length,
      'PLAN REORDER': allBomItems.filter(r => r.action === 'PLAN REORDER').length,
      'IN STOCK': allBomItems.filter(r => r.action === 'IN STOCK').length
    };

    return {
      scopedFleet,
      targetFleet,
      activePlans,
      machinePlans,
      fleetSummary,
      abpTotals,
      bomTotals,
      yearlyHistory,
      slabHistory,
      overallFundMatchPct,
      overallSpendMatchPct,
      overallNonCapMatchPct,
      overallGetMatchPct,
      overallTotalMatchPct,
      allBomItems,
      procRows,
      actionCounts,
      procSummary: { allProcCount, allOrderNowCount, allNetOrderCost, allInStockCount, lifeDriverCount }
    };
  }

  // ==========================================================================
  // UNIFIED MODAL NAVIGATION ENGINE (BACK / FORWARD / BREADCRUMBS / PREV-NEXT)
  // ==========================================================================
  const ALL_ABP_MODALS = [
    'abpMachineModal', 'abpMaterialModal', 'abpValidationModal',
    'abpWhatIfModal', 'abpAiGenModal', 'abpCategoryModal', 'abpPeriodModal'
  ];
  const modalNav = { stack: [], idx: -1 };

  function hideAllModalEls() {
    ALL_ABP_MODALS.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.classList.remove('open');
        el.setAttribute('aria-hidden', 'true');
      }
    });
  }

  function openAbpModal(id) {
    hideAllModalEls();
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    el.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeAbpModal() {
    hideAllModalEls();
    modalNav.stack = [];
    modalNav.idx = -1;
    document.body.style.overflow = '';
  }

  function modalIdForType(type) {
    const map = {
      machine: 'abpMachineModal',
      material: 'abpMaterialModal',
      validation: 'abpValidationModal',
      whatif: 'abpWhatIfModal',
      aigen: 'abpAiGenModal',
      category: 'abpCategoryModal',
      period: 'abpPeriodModal'
    };
    return map[type] || '';
  }

  function shortCatLabel(mode) {
    if (mode === 'Cap Consumption') return 'FMC (CAP)';
    if (mode === 'NON-Cap Consumption') return 'Non-Cap';
    if (mode === 'GET') return 'GET';
    if (mode === 'NON_CAP_GET') return 'Non-Cap + GET';
    return 'All Spend';
  }

  function entryDisplayLabel(e) {
    if (!e) return '';
    if (e.type === 'machine') return `Machine ${e.mc}`;
    if (e.type === 'material') return e.mat;
    if (e.type === 'category') return shortCatLabel(e.catMode);
    if (e.type === 'period') return e.ctx?.label || 'Period';
    if (e.type === 'validation') return e.valTab === 'assumptions' ? 'Future Assumptions' : 'History & Match';
    if (e.type === 'whatif') return 'What-If Simulator';
    if (e.type === 'aigen') return 'AI Realistic Plan';
    return 'Details';
  }

  function getSiblingContext(entry) {
    const res = abpState.lastRes || computeAbpEngine();
    if (!entry) return null;

    if (entry.type === 'machine') {
      const list = (res.activePlans || []).map(p => p.u.mc);
      const idx = list.indexOf(entry.mc);
      if (list.length <= 1 || idx === -1) return null;
      return {
        label: 'Machine',
        posText: `${idx + 1} / ${list.length}`,
        prev: idx > 0 ? { type: 'machine', mc: list[idx - 1] } : null,
        next: idx < list.length - 1 ? { type: 'machine', mc: list[idx + 1] } : null
      };
    }

    if (entry.type === 'material') {
      const list = (res.procRows?.length ? res.procRows : res.allBomItems || []).map(r => r.material);
      const idx = list.indexOf(entry.mat);
      if (list.length <= 1 || idx === -1) return null;
      return {
        label: 'Part',
        posText: `${idx + 1} / ${list.length}`,
        prev: idx > 0 ? { type: 'material', mat: list[idx - 1] } : null,
        next: idx < list.length - 1 ? { type: 'material', mat: list[idx + 1] } : null
      };
    }

    if (entry.type === 'category') {
      const cats = ['Cap Consumption', 'NON-Cap Consumption', 'GET', 'NON_CAP_GET', 'ALL'];
      const idx = cats.indexOf(entry.catMode);
      return {
        label: 'Category',
        posText: `${idx + 1} / ${cats.length}`,
        prev: idx > 0 ? { type: 'category', catMode: cats[idx - 1] } : null,
        next: idx < cats.length - 1 ? { type: 'category', catMode: cats[idx + 1] } : null
      };
    }

    if (entry.type === 'period' && entry.ctx) {
      const k = entry.ctx.kind;
      const horizonLbl = getHorizonLabel();
      if (k === 'hist_year' || k === 'projected_year') {
        const nextYrNum = res.yearlyHistory.length ? yearNum(res.yearlyHistory[res.yearlyHistory.length - 1].key) + 1 : 13;
        const nextLbl = abpState.horizon === 'next_slab' ? 'NEXT SLAB' : `ABP (Y${nextYrNum})`;
        const list = [
          ...res.yearlyHistory.map(r => ({ kind: 'hist_year', key: r.key, label: r.key })),
          { kind: 'projected_year', label: `${nextLbl} (${horizonLbl})` }
        ];
        const idx = k === 'projected_year' ? list.length - 1 : list.findIndex(x => x.key === entry.ctx.key);
        if (idx === -1) return null;
        return {
          label: 'Year',
          posText: `${list[idx].key || nextLbl} (${idx + 1}/${list.length})`,
          prev: idx > 0 ? { type: 'period', ctx: list[idx - 1] } : null,
          next: idx < list.length - 1 ? { type: 'period', ctx: list[idx + 1] } : null
        };
      }
      if (k === 'hist_slab' || k === 'projected_slab') {
        const dominantNext = res.activePlans.length
          ? Object.entries(res.activePlans.reduce((a, p) => { a[p.nextSlab] = (a[p.nextSlab] || 0) + 1; return a; }, {}))
            .sort((a, b) => b[1] - a[1])[0][0]
          : 'NEXT SLAB';
        const list = [
          ...res.slabHistory.map(r => ({ kind: 'hist_slab', key: r.key, label: r.key })),
          { kind: 'projected_slab', label: `${dominantNext} (Plan) — ${horizonLbl}` }
        ];
        const idx = k === 'projected_slab' ? list.length - 1 : list.findIndex(x => x.key === entry.ctx.key);
        if (idx === -1) return null;
        return {
          label: 'Slab',
          posText: `${list[idx].key || 'Next Plan'} (${idx + 1}/${list.length})`,
          prev: idx > 0 ? { type: 'period', ctx: list[idx - 1] } : null,
          next: idx < list.length - 1 ? { type: 'period', ctx: list[idx + 1] } : null
        };
      }
      if (k === 'projected_fleet') {
        const list = (res.fleetSummary || []).map(f => ({ kind: 'projected_fleet', key: f.equipment, label: `${f.equipment} Fleet (${horizonLbl})` }));
        const idx = list.findIndex(x => x.key === entry.ctx.key);
        if (idx === -1 || list.length <= 1) return null;
        return {
          label: 'Fleet',
          posText: `${idx + 1} / ${list.length}`,
          prev: idx > 0 ? { type: 'period', ctx: list[idx - 1] } : null,
          next: idx < list.length - 1 ? { type: 'period', ctx: list[idx + 1] } : null
        };
      }
    }

    if (entry.type === 'validation') {
      const isHist = (entry.valTab || 'history') === 'history';
      return {
        label: 'Section',
        posText: isHist ? '1 / 2' : '2 / 2',
        prev: !isHist ? { type: 'validation', valTab: 'history', btCat: abpState.btCat, btMode: abpState.btMode } : null,
        next: isHist ? { type: 'validation', valTab: 'assumptions', btCat: abpState.btCat, btMode: abpState.btMode } : null
      };
    }
    return null;
  }

  function renderModalNavBar(modalId, entry) {
    const backdrop = document.getElementById(modalId);
    const modal = backdrop?.querySelector('.abp-modal');
    const head = modal?.querySelector('.abp-modal-head');
    if (!modal || !head) return;

    let bar = modal.querySelector('.abp-modal-nav-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'abp-modal-nav-bar';
      head.insertAdjacentElement('afterend', bar);
    }

    const canBack = modalNav.idx > 0;
    const canFwd = modalNav.idx < modalNav.stack.length - 1;
    const backLbl = canBack ? entryDisplayLabel(modalNav.stack[modalNav.idx - 1]) : '';
    const fwdLbl = canFwd ? entryDisplayLabel(modalNav.stack[modalNav.idx + 1]) : '';

    // Build compact breadcrumb trail (show ABP Planner + last 3 crumbs up to current idx)
    const startIdx = Math.max(0, modalNav.idx - 2);
    const crumbsHtml = [
      `<button type="button" class="abp-mnav-crumb" data-mnav-close="1" title="Return to main ABP Planner"><i class="fa-solid fa-house" style="font-size:9.5px;"></i> ABP</button>`
    ];
    if (startIdx > 0) crumbsHtml.push(`<span>› …</span>`);
    for (let i = startIdx; i <= modalNav.idx; i++) {
      const lbl = entryDisplayLabel(modalNav.stack[i]);
      const isCur = i === modalNav.idx;
      crumbsHtml.push(`<span>›</span><button type="button" class="abp-mnav-crumb ${isCur ? 'current' : ''}" data-mnav-jump="${i}" ${isCur ? 'disabled' : ''} title="${esc(lbl)}">${esc(lbl)}</button>`);
    }

    const sib = getSiblingContext(entry);
    const centerHtml = sib ? `
      <div class="abp-mnav-center">
        <button type="button" class="abp-mnav-btn" data-mnav-sib="prev" ${sib.prev ? '' : 'disabled'} title="Previous ${esc(sib.label)} ([)">
          <i class="fa-solid fa-chevron-left"></i> Prev ${esc(sib.label)}
        </button>
        <span class="abp-mnav-pos">${esc(sib.posText)}</span>
        <button type="button" class="abp-mnav-btn" data-mnav-sib="next" ${sib.next ? '' : 'disabled'} title="Next ${esc(sib.label)} (])">
          Next ${esc(sib.label)} <i class="fa-solid fa-chevron-right"></i>
        </button>
      </div>
    ` : '';

    const quickItems = [
      { type: 'category', icon: 'fa-chart-pie', label: 'FMC/GET', entry: { type: 'category', catMode: 'Cap Consumption' } },
      { type: 'validation', icon: 'fa-chart-area', label: 'History', entry: { type: 'validation', valTab: 'history', btCat: abpState.btCat, btMode: abpState.btMode } },
      { type: 'whatif', icon: 'fa-sliders', label: 'What-If', entry: { type: 'whatif' } },
      { type: 'aigen', icon: 'fa-wand-magic-sparkles', label: 'AI Plan', entry: { type: 'aigen' } }
    ];

    bar.innerHTML = `
      <div class="abp-mnav-left">
        <button type="button" class="abp-mnav-btn" data-mnav-dir="back" ${canBack ? '' : 'disabled'} title="${canBack ? 'Back to ' + esc(backLbl) + ' (Alt+←)' : 'No previous view'}">
          <i class="fa-solid fa-arrow-left"></i> Back
        </button>
        <button type="button" class="abp-mnav-btn" data-mnav-dir="fwd" ${canFwd ? '' : 'disabled'} title="${canFwd ? 'Forward to ' + esc(fwdLbl) + ' (Alt+→)' : 'No forward view'}">
          Forward <i class="fa-solid fa-arrow-right"></i>
        </button>
        <div class="abp-mnav-crumbs">${crumbsHtml.join('')}</div>
      </div>
      ${centerHtml}
      <div class="abp-mnav-right">
        ${quickItems.map(q => `
          <button type="button" class="abp-mnav-btn ${entry.type === q.type ? 'active' : ''}" data-mnav-quick="${q.type}" title="Switch to ${q.label}">
            <i class="fa-solid ${q.icon}"></i> ${q.label}
          </button>
        `).join('')}
      </div>
    `;

    bar.querySelector('[data-mnav-dir="back"]')?.addEventListener('click', modalNavBack);
    bar.querySelector('[data-mnav-dir="fwd"]')?.addEventListener('click', modalNavForward);
    bar.querySelector('[data-mnav-close="1"]')?.addEventListener('click', closeAbpModal);
    bar.querySelectorAll('[data-mnav-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetIdx = Number(btn.getAttribute('data-mnav-jump'));
        if (Number.isFinite(targetIdx) && targetIdx >= 0 && targetIdx < modalNav.stack.length && targetIdx !== modalNav.idx) {
          modalNav.idx = targetIdx;
          renderModalEntry(modalNav.stack[modalNav.idx]);
        }
      });
    });
    if (sib) {
      bar.querySelector('[data-mnav-sib="prev"]')?.addEventListener('click', () => { if (sib.prev) navigateModal(sib.prev, { replace: true }); });
      bar.querySelector('[data-mnav-sib="next"]')?.addEventListener('click', () => { if (sib.next) navigateModal(sib.next, { replace: true }); });
    }
    bar.querySelectorAll('[data-mnav-quick]').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = btn.getAttribute('data-mnav-quick');
        const q = quickItems.find(x => x.type === t);
        if (q && entry.type !== q.type) navigateModal(q.entry);
      });
    });
  }

  function modalNavBack() {
    if (modalNav.idx > 0) {
      modalNav.idx -= 1;
      renderModalEntry(modalNav.stack[modalNav.idx]);
    }
  }

  function modalNavForward() {
    if (modalNav.idx < modalNav.stack.length - 1) {
      modalNav.idx += 1;
      renderModalEntry(modalNav.stack[modalNav.idx]);
    }
  }

  function navigateModal(entry, opts = {}) {
    if (!entry || !entry.type) return;
    if (opts.replace && modalNav.idx >= 0) {
      modalNav.stack[modalNav.idx] = entry;
    } else if (!opts.fromHistory) {
      const anyOpen = ALL_ABP_MODALS.some(id => document.getElementById(id)?.classList.contains('open'));
      if (!anyOpen || modalNav.idx < 0) {
        modalNav.stack = [entry];
        modalNav.idx = 0;
      } else {
        modalNav.stack = modalNav.stack.slice(0, modalNav.idx + 1);
        modalNav.stack.push(entry);
        if (modalNav.stack.length > 25) modalNav.stack.shift();
        modalNav.idx = modalNav.stack.length - 1;
      }
    }
    renderModalEntry(entry);
  }

  function renderModalEntry(entry) {
    if (!entry) return;
    if (entry.type === 'machine') {
      renderMachineModalContent(entry.mc);
      openAbpModal('abpMachineModal');
    } else if (entry.type === 'material') {
      renderMaterialModalContent(entry.mat);
      openAbpModal('abpMaterialModal');
    } else if (entry.type === 'category') {
      abpState.catModalType = entry.catMode || 'Cap Consumption';
      abpState.catModalMc = 'ALL';
      abpState.catModalSlab = 'ALL';
      document.querySelectorAll('#abpCatModalPills .seg-btn').forEach(b =>
        b.classList.toggle('active', b.getAttribute('data-abpcatm') === abpState.catModalType)
      );
      openAbpModal('abpCategoryModal');
      renderCategoryModal();
    } else if (entry.type === 'period') {
      abpState.periodModalCtx = entry.ctx;
      abpState.periodModalCat = entry.catFilter || 'ALL';
      document.querySelectorAll('#abpPerCatPills .seg-btn').forEach(b =>
        b.classList.toggle('active', b.getAttribute('data-abppercat') === abpState.periodModalCat)
      );
      openAbpModal('abpPeriodModal');
      renderPeriodModal();
    } else if (entry.type === 'validation') {
      abpState.valTab = entry.valTab || 'history';
      if (entry.btCat) abpState.btCat = entry.btCat;
      if (entry.btMode) abpState.btMode = entry.btMode;
      document.querySelectorAll('#abpValViewTabs .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-abpvaltab') === abpState.valTab));
      document.querySelectorAll('#abpBtCatPills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-abpbtcat') === abpState.btCat));
      document.querySelectorAll('#abpBacktestPills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-abpbt') === abpState.btMode));
      openAbpModal('abpValidationModal');
      renderAbpBacktestTab(abpState.lastRes || computeAbpEngine());
      requestAnimationFrame(() => abpState.charts.backtest?.resize?.());
    } else if (entry.type === 'whatif') {
      openAbpModal('abpWhatIfModal');
    } else if (entry.type === 'aigen') {
      renderAiGenScopeStrip();
      openAbpModal('abpAiGenModal');
    }
    const mid = modalIdForType(entry.type);
    if (mid) renderModalNavBar(mid, entry);
  }

  function renderAiMarkdown(md) {
    if (!md) return '';
    let html = esc(md);
    html = html.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^##\s+(.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    const lines = html.split('\n');
    let out = '', inUl = false, inOl = false;
    const closeL = () => {
      if (inUl) { out += '</ul>'; inUl = false; }
      if (inOl) { out += '</ol>'; inOl = false; }
    };
    for (const raw of lines) {
      const l = raw.trim();
      if (!l) { closeL(); continue; }
      if (l.startsWith('<h3') || l.startsWith('<h4')) { closeL(); out += l; }
      else if (/^[-*_]{3,}$/.test(l)) { closeL(); out += '<hr style="border:none;border-top:1px solid var(--border-light);margin:8px 0;" />'; }
      else if (/^[-*•]\s+/.test(l)) {
        if (inOl) { out += '</ol>'; inOl = false; }
        if (!inUl) { out += '<ul>'; inUl = true; }
        out += `<li>${l.replace(/^[-*•]\s+/, '')}</li>`;
      } else if (/^\d+\.\s+/.test(l)) {
        if (inUl) { out += '</ul>'; inUl = false; }
        if (!inOl) { out += '<ol>'; inOl = true; }
        out += `<li>${l.replace(/^\d+\.\s+/, '')}</li>`;
      } else {
        closeL();
        out += `<p style="margin:5px 0;">${l}</p>`;
      }
    }
    closeL();
    return out;
  }

  function getHorizonLabel() {
    return abpState.horizon === 'next_slab'
      ? 'Full Next Upcoming Slab'
      : (abpState.horizon === '6m_h1' ? '6-Month H1 Plan' : 'Next Year ABP (12M)');
  }

  function getModeLabel() {
    return abpState.burnMode === 'bom_hybrid'
      ? '3-Pillar Life + Slab + Yearly BOM'
      : (abpState.burnMode === 'slab_calibrated' ? 'Maturity Slab Trend'
        : (abpState.burnMode === 'contractual' ? '100% CAP Ceiling' : 'Conservative BOM (+10%)'));
  }

  // ==========================================================================
  // RENDER UNIFIED SINGLE-PAGE ABP PLANNER STUDIO
  // ==========================================================================
  function render() {
    const panel = document.getElementById('view-forecast');
    if (!panel) return;
    initControlsOnce();

    const res = computeAbpEngine();
    abpState.lastRes = res;

    // 1. Quick Fleet Pills (always built from active cohort so user can switch fleet in 1 click)
    const pillsHost = document.getElementById('abpFleetPills');
    if (pillsHost) {
      const fleetAll = (getData().fleetMeta || []).filter(u =>
        u.mc !== '60243' && (abpState.cohort === 'ALL' || u.fleet_cohort === abpState.cohort)
      );
      const eqOrder = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
      const shortNames = { 'DUMPER': 'Dumper', 'TRACK DOZER': 'Track Dozer', 'WHEEL LOADER': 'Wheel Loader', 'WHEEL DOZER': 'Wheel Dozer', 'GRADER': 'Grader', 'WATER SPRINKLER': 'Sprinkler' };
      const counts = {};
      fleetAll.forEach(u => { counts[u.equipment] = (counts[u.equipment] || 0) + 1; });

      const pillDefs = [{ key: 'ALL', label: 'All Fleet', cnt: fleetAll.length }];
      eqOrder.forEach(eq => {
        if (counts[eq]) pillDefs.push({ key: eq, label: shortNames[eq] || eq, cnt: counts[eq] });
      });
      pillsHost.innerHTML = pillDefs.map(p => `
        <button type="button" class="abp-fleet-pill ${abpState.fleet === p.key ? 'active' : ''}" data-abpfleet="${esc(p.key)}">
          <span>${esc(p.label)}</span><span class="pill-cnt">(${p.cnt})</span>
        </button>
      `).join('');
      pillsHost.querySelectorAll('.abp-fleet-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          abpState.fleet = btn.getAttribute('data-abpfleet') || 'ALL';
          abpState.mc = 'ALL';
          render();
        });
      });
    }

    // 2. Machine dropdown
    const mcSel = document.getElementById('abpMcFilter');
    if (mcSel) {
      const activeList = res.scopedFleet.filter(u => u.mc !== '60243');
      mcSel.innerHTML = `<option value="ALL">All Active Machines (${activeList.length})</option>` +
        activeList.map(u => `<option value="${esc(u.mc)}">${esc(u.mc)} — ${esc(u.equipment)} (${u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})</option>`).join('');
      if (abpState.mc !== 'ALL' && !activeList.some(u => u.mc === abpState.mc)) abpState.mc = 'ALL';
      mcSel.value = abpState.mc;
    }

    // 3. Header badges & live assumption chip
    const matchPill = document.getElementById('abpHeaderMatchPill');
    if (matchPill) matchPill.textContent = `${res.overallFundMatchPct.toFixed(1)}%`;

    const isModified = abpState.runHrsPct !== 100 || abpState.fxPct !== 100;
    const wiBadge = document.getElementById('abpWhatIfBadge');
    if (wiBadge) wiBadge.style.display = isModified ? 'inline-block' : 'none';
    const liveAssump = document.getElementById('abpLiveAssumptionChip');
    if (liveAssump) {
      liveAssump.innerHTML = `<i class="fa-solid fa-gauge"></i> Pace <strong>${abpState.runHrsPct}%</strong> • FX <strong>${abpState.fxPct}%</strong>`;
    }
    const scopePill = document.getElementById('abpScopePill');
    if (scopePill) {
      const scopeTxt = abpState.mc !== 'ALL'
        ? `Machine ${abpState.mc}`
        : (abpState.fleet !== 'ALL' ? `${abpState.fleet} Fleet` : 'All Fleet');
      scopePill.textContent = `${scopeTxt} • ${res.activePlans.length} Active Unit${res.activePlans.length === 1 ? '' : 's'}`;
    }

    const horizonLbl = getHorizonLabel();
    const modeTag = abpState.burnMode === 'bom_hybrid'
      ? '1-to-1 BOM Driven'
      : (abpState.burnMode === 'slab_calibrated' ? 'Maturity Slab Trend'
        : (abpState.burnMode === 'contractual' ? '100% CAP Ceiling' : 'Conservative +10%'));

    // 4. 5 Executive ABP KPIs (Clickable for Category & Period Breakdowns!)
    const kpiEl = document.getElementById('abpKpiGrid');
    if (kpiEl) {
      const utilPct = res.abpTotals.fund > 0 ? (res.abpTotals.fmc / res.abpTotals.fund) * 100 : 0;
      const isSurplus = res.abpTotals.net >= 0;
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-green abp-kpi-clickable" id="abpKpiFundCard" title="Click to inspect full projected ABP breakdown across machines, slabs & materials">
          <div class="pl-kpi-top"><span>Predicted CAP Fund (${esc(horizonLbl)})</span><i class="fa-solid fa-sack-dollar"></i></div>
          <div class="pl-kpi-val" style="color:#059669;">${fmtCur(res.abpTotals.fund)}</div>
          <div class="pl-kpi-sub">${fmtNum(res.abpTotals.hrs)} Run Hrs • ${res.activePlans.length} unit(s) • <strong>${res.overallFundMatchPct.toFixed(1)}%</strong> match ↗</div>
        </div>
        <div class="pl-kpi-card pl-accent-blue abp-kpi-clickable" id="abpKpiFmcCard" title="Click to open FMC (CAP) machine-wise, slab-wise & material VMI breakdown">
          <div class="pl-kpi-top"><span>Predicted CAP Spend (FMC)</span><i class="fa-solid fa-bolt"></i></div>
          <div class="pl-kpi-val" style="color:var(--brand-blue);">${fmtCur(res.abpTotals.fmc)}</div>
          <div class="pl-kpi-sub">${utilPct.toFixed(1)}% util. • <strong>${esc(modeTag)}</strong> • <span style="color:var(--brand-blue);font-weight:700;">Inspect FMC ↗</span></div>
        </div>
        <div class="pl-kpi-card pl-accent-amber abp-kpi-clickable" id="abpKpiNonCapGetCard" title="Click to inspect Non-Cap & GET breakdown by machine, slab & material">
          <div class="pl-kpi-top"><span>Predicted Non-Cap &amp; GET</span><i class="fa-solid fa-wrench"></i></div>
          <div class="pl-kpi-val">${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}</div>
          <div class="abp-kpi-mini-pills">
            <button type="button" class="abp-kpi-mini-pill" id="abpBtnDrillNonCap">Non-Cap ${fmtCur(res.abpTotals.nonCap)} ↗</button>
            <button type="button" class="abp-kpi-mini-pill" id="abpBtnDrillGet">GET ${fmtCur(res.abpTotals.get)} ↗</button>
          </div>
        </div>
        <div class="pl-kpi-card ${isSurplus ? 'pl-accent-green' : 'pl-accent-red'} abp-kpi-clickable" id="abpKpiNetCard" title="Click to inspect All-Category spend & net CAP balance breakdown">
          <div class="pl-kpi-top"><span>Projected Net CAP Balance</span><i class="fa-solid fa-scale-unbalanced"></i></div>
          <div class="pl-kpi-val" style="color:${isSurplus ? '#059669' : '#dc2626'};">${fmtCur(res.abpTotals.net)}</div>
          <div class="pl-kpi-sub">${isSurplus ? 'Projected CAP Surplus' : 'Projected CAP Overrun Buffer'} • All BOM ${fmtCur(res.abpTotals.total)} ↗</div>
        </div>
        <div class="pl-kpi-card pl-accent-red abp-kpi-clickable" id="abpKpiJumpProc" title="Jump to Materials & VMI Procurement Plan below">
          <div class="pl-kpi-top"><span>Procurement &amp; VMI Action</span><i class="fa-solid fa-boxes-packing"></i></div>
          <div class="pl-kpi-val">${fmtNum(res.procSummary.allOrderNowCount)} ORDER NOW</div>
          <div class="pl-kpi-sub">${fmtNum(res.procSummary.allProcCount)} Parts • Net Order: <strong>${fmtCur(res.procSummary.allNetOrderCost)}</strong> ↓</div>
        </div>
      `;
      document.getElementById('abpKpiFundCard')?.addEventListener('click', () => openPeriodModal({ kind: 'projected_year', label: horizonLbl }));
      document.getElementById('abpKpiFmcCard')?.addEventListener('click', () => openCategoryModal('Cap Consumption'));
      document.getElementById('abpBtnDrillNonCap')?.addEventListener('click', (e) => { e.stopPropagation(); openCategoryModal('NON-Cap Consumption'); });
      document.getElementById('abpBtnDrillGet')?.addEventListener('click', (e) => { e.stopPropagation(); openCategoryModal('GET'); });
      document.getElementById('abpKpiNonCapGetCard')?.addEventListener('click', () => openCategoryModal('NON_CAP_GET'));
      document.getElementById('abpKpiNetCard')?.addEventListener('click', () => openCategoryModal('ALL'));
      document.getElementById('abpKpiJumpProc')?.addEventListener('click', () => {
        document.getElementById('abpProcurementSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }

    // 5. Render ALL linked sections directly on one cohesive page (Zero tab switching!)
    renderAbpChartsAndSchedule(res, horizonLbl);
    renderAbpProcurementSection(res);

    // Keep Validation modal fresh if currently open
    if (document.getElementById('abpValidationModal')?.classList.contains('open')) {
      renderAbpBacktestTab(res);
    }
  }

  function renderAbpChartsAndSchedule(res, horizonLbl) {
    // CHART 1: Yearly Historical Actuals + Engine Match + Next Year ABP Forecast
    const yrCanvas = document.getElementById('chartAbpYearlyTrend');
    if (yrCanvas && window.Chart) {
      if (abpState.charts.yearlyTrend) abpState.charts.yearlyTrend.destroy();
      const nextYrNum = res.yearlyHistory.length ? yearNum(res.yearlyHistory[res.yearlyHistory.length - 1].key) + 1 : 13;
      const nextLbl = abpState.horizon === 'next_slab' ? 'NEXT SLAB' : `ABP (Y${nextYrNum})`;

      const labels = [...res.yearlyHistory.map(r => r.key), nextLbl];
      const actFundData = [...res.yearlyHistory.map(r => Math.round(r.actFund)), null];
      const actFmcData = [...res.yearlyHistory.map(r => Math.round(r.actFmc)), null];
      const engineMatchFund = [...res.yearlyHistory.map(r => Math.round(r.predFund)), Math.round(res.abpTotals.fund)];
      const engineMatchFmc = [...res.yearlyHistory.map(r => Math.round(r.predFmc)), Math.round(res.abpTotals.fmc)];
      const abpFundBar = [...res.yearlyHistory.map(() => null), Math.round(res.abpTotals.fund)];
      const abpFmcBar = [...res.yearlyHistory.map(() => null), Math.round(res.abpTotals.fmc)];

      const matchBadge = document.getElementById('abpYearlyMatchBadge');
      if (matchBadge) matchBadge.textContent = `Formula Match: ${res.overallFundMatchPct.toFixed(1)}%`;

      abpState.charts.yearlyTrend = new Chart(yrCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Actual CAP Fund', data: actFundData, backgroundColor: 'rgba(16, 185, 129, 0.78)', borderRadius: 4 },
            { label: 'Actual FMC Spend', data: actFmcData, backgroundColor: 'rgba(29, 111, 242, 0.80)', borderRadius: 4 },
            { label: `${nextLbl} CAP Fund`, data: abpFundBar, backgroundColor: 'rgba(5, 150, 105, 0.95)', borderColor: '#047857', borderWidth: 2, borderRadius: 5 },
            { label: `${nextLbl} Pred. FMC`, data: abpFmcBar, backgroundColor: 'rgba(245, 158, 11, 0.95)', borderColor: '#d97706', borderWidth: 2, borderRadius: 5 },
            {
              label: 'Engine Formula Fund (Match)',
              data: engineMatchFund,
              type: 'line',
              borderColor: '#059669',
              borderDash: [5, 4],
              borderWidth: 2,
              pointRadius: 3,
              fill: false
            },
            {
              label: 'Engine Pred. FMC (Match)',
              data: engineMatchFmc,
              type: 'line',
              borderColor: '#ef4444',
              borderWidth: 2.2,
              pointRadius: 3,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onHover: (evt, els) => { evt.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_evt, els) => {
            if (!els.length) return;
            const idx = els[0].index;
            if (idx === labels.length - 1) {
              openPeriodModal({ kind: 'projected_year', label: `${nextLbl} (${horizonLbl})` });
            } else if (res.yearlyHistory[idx]) {
              openPeriodModal({ kind: 'hist_year', key: res.yearlyHistory[idx].key, label: res.yearlyHistory[idx].key });
            }
          },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}` } }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });
    }

    // CHART 2: Toggle between Slab Trend -> Next Slab AND Fleet-Wise Consumption Split
    const slCanvas = document.getElementById('chartAbpSlabTrend');
    const rTitle = document.getElementById('abpRightChartTitle');
    const rSub = document.getElementById('abpRightChartSub');
    if (slCanvas && window.Chart) {
      if (abpState.charts.slabTrend) abpState.charts.slabTrend.destroy();

      if (abpState.rightChartMode === 'fleet') {
        if (rTitle) rTitle.innerHTML = `<i class="fa-solid fa-truck-moving" style="color:#10b981;"></i> Fleet-Wise ABP Consumption Plan (CAP Fund vs Spend)`;
        if (rSub) rSub.textContent = `Click any fleet bar to inspect machine-wise, slab-wise & material VMI breakdown (${horizonLbl})`;
        const fl = res.fleetSummary;
        abpState.charts.slabTrend = new Chart(slCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: fl.map(f => f.equipment),
            datasets: [
              { label: 'Pred. CAP Fund', data: fl.map(f => Math.round(f.fund)), backgroundColor: 'rgba(16, 185, 129, 0.85)', borderRadius: 4 },
              { label: 'Pred. FMC Spend', data: fl.map(f => Math.round(f.fmc)), backgroundColor: 'rgba(29, 111, 242, 0.88)', borderRadius: 4 },
              { label: 'Non-Cap + GET', data: fl.map(f => Math.round(f.nonCap + f.get)), backgroundColor: 'rgba(245, 158, 11, 0.85)', borderRadius: 4 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            onHover: (evt, els) => { evt.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_evt, els) => {
              if (!els.length) return;
              const f = fl[els[0].index];
              if (f) openPeriodModal({ kind: 'projected_fleet', key: f.equipment, label: `${f.equipment} Fleet (${horizonLbl})` });
            },
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
              tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}` } }
            },
            scales: {
              x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
              y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
            }
          }
        });
      } else {
        if (rTitle) rTitle.innerHTML = `<i class="fa-solid fa-layer-group" style="color:#10b981;"></i> Slab-Wise Trend → Upcoming Slab Plan`;
        if (rSub) rSub.textContent = `Click any historical slab or upcoming plan bar to inspect FMC, Non-Cap, GET & material VMI breakdown`;
        const dominantNext = res.activePlans.length
          ? Object.entries(res.activePlans.reduce((a, p) => { a[p.nextSlab] = (a[p.nextSlab] || 0) + 1; return a; }, {}))
            .sort((a, b) => b[1] - a[1])[0][0]
          : 'NEXT SLAB';
        const nextSlabLbl = `${dominantNext} (Plan)`;

        const labels = [...res.slabHistory.map(r => r.key), nextSlabLbl];
        const capBars = [...res.slabHistory.map(r => Math.round(r.actFmc)), Math.round(res.abpTotals.fmc)];
        const nonBars = [...res.slabHistory.map(r => Math.round(r.actNonCap)), Math.round(res.abpTotals.nonCap)];
        const getBars = [...res.slabHistory.map(r => Math.round(r.actGet)), Math.round(res.abpTotals.get)];
        const fundLine = [...res.slabHistory.map(r => Math.round(r.actFund)), Math.round(res.abpTotals.fund)];

        abpState.charts.slabTrend = new Chart(slCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: 'CAP (FMC)',
                data: capBars,
                backgroundColor: capBars.map((_, i) => i === capBars.length - 1 ? 'rgba(16, 185, 129, 0.90)' : 'rgba(29, 111, 242, 0.86)'),
                borderRadius: 4,
                stack: 'spend'
              },
              { label: 'NON-CAP', data: nonBars, backgroundColor: 'rgba(245, 158, 11, 0.86)', borderRadius: 4, stack: 'spend' },
              { label: 'GET', data: getBars, backgroundColor: 'rgba(239, 68, 68, 0.82)', borderRadius: 4, stack: 'spend' },
              {
                label: 'Allocated / Projected CAP Fund',
                data: fundLine,
                type: 'line',
                borderColor: '#059669',
                borderDash: [5, 4],
                borderWidth: 2.2,
                pointRadius: 3.5,
                fill: false
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            onHover: (evt, els) => { evt.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_evt, els) => {
              if (!els.length) return;
              const idx = els[0].index;
              if (idx === labels.length - 1) {
                openPeriodModal({ kind: 'projected_slab', label: `${nextSlabLbl} — ${horizonLbl}` });
              } else if (res.slabHistory[idx]) {
                openPeriodModal({ kind: 'hist_slab', key: res.slabHistory[idx].key, label: res.slabHistory[idx].key });
              }
            },
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
              tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}` } }
            },
            scales: {
              x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
              y: { stacked: true, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
            }
          }
        });
      }
    }

    // INTERACTIVE FLEET-WISE SUMMARY CARDS
    const fcGrid = document.getElementById('abpFleetCardsGrid');
    if (fcGrid) {
      if (res.fleetSummary.length <= 1 && abpState.fleet !== 'ALL') {
        fcGrid.innerHTML = res.fleetSummary.map(f => `
          <button type="button" class="abp-fleet-card active" data-abp-fcard="${esc(f.equipment)}" title="Click to show all fleets">
            <div class="abp-fc-top"><span class="abp-fc-name">${esc(f.equipment)} (Active Filter)</span><span class="abp-fc-units">${f.activeUnits} unit${f.activeUnits === 1 ? '' : 's'} • Reset ×</span></div>
            <div class="abp-fc-metrics">
              <span class="abp-fc-fmc">FMC ${fmtCur(f.fmc)}</span>
              <span class="abp-fc-net" style="color:${f.net >= 0 ? '#059669' : '#dc2626'};">Net ${fmtCur(f.net)}</span>
            </div>
            <div class="abp-fc-sub"><span>Fund: ${fmtCur(f.fund)} • ${fmtNum(f.hrs)}h</span><span style="color:#dc2626;font-weight:700;">${f.orderNowCount} ORDER NOW</span></div>
          </button>
        `).join('');
      } else {
        fcGrid.innerHTML = res.fleetSummary.map(f => `
          <button type="button" class="abp-fleet-card ${abpState.fleet === f.equipment ? 'active' : ''}" data-abp-fcard="${esc(f.equipment)}" title="Click to filter entire ABP & Procurement Plan to ${esc(f.equipment)}">
            <div class="abp-fc-top"><span class="abp-fc-name">${esc(f.equipment)}</span><span class="abp-fc-units">${f.activeUnits} unit${f.activeUnits === 1 ? '' : 's'}</span></div>
            <div class="abp-fc-metrics">
              <span class="abp-fc-fmc">${fmtCur(f.fmc)}</span>
              <span class="abp-fc-net" style="color:${f.net >= 0 ? '#059669' : '#dc2626'};">${f.net >= 0 ? '+' : ''}${fmtCur(f.net)}</span>
            </div>
            <div class="abp-fc-sub"><span>Fund ${fmtCur(f.fund)}</span><span style="color:${f.orderNowCount > 0 ? '#dc2626' : '#059669'};font-weight:700;">${f.orderNowCount} order</span></div>
          </button>
        `).join('');
      }
      fcGrid.querySelectorAll('.abp-fleet-card').forEach(card => {
        card.addEventListener('click', () => {
          const eq = card.getAttribute('data-abp-fcard');
          abpState.fleet = abpState.fleet === eq ? 'ALL' : eq;
          abpState.mc = 'ALL';
          render();
        });
      });
    }

    // TABLE: Machine-Wise Next-Year ABP & Slab Progression Schedule (Click to open Pop-Up!)
    const tbody = document.getElementById('tbodyAbpMachinePlan');
    const tfoot = document.getElementById('tfootAbpMachinePlan');
    if (tbody) {
      tbody.innerHTML = res.machinePlans.map(p => {
        const cohCls = p.u.fleet_cohort === 'New Fleet' ? 'badge-green' : 'badge-neutral';
        const netCls = p.projNet >= 0 ? 'badge-green' : 'badge-red';
        const segSummary = p.isRetired
          ? 'Excluded from active projection'
          : p.segments.map(s => `${s.slab}: ${fmtNum(s.hrs)}h`).join(' + ');
        const isSel = abpState.mc === p.u.mc ? 'row-selected' : '';

        return `
          <tr class="${p.isRetired ? 'pl-row-retired' : 'clickable'} ${isSel}" data-abp-mc="${esc(p.u.mc)}" title="${p.isRetired ? 'Retired Jul 2017' : 'Click to inspect ' + p.u.mc + ' slab plan & spare parts pop-up'}">
            <td>
              <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                <strong>${esc(p.u.mc)}</strong>
                <span class="badge ${cohCls}" style="font-size:8.5px;padding:0 5px;">${p.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</span>
                ${p.isRetired ? '<span class="badge badge-neutral" style="font-size:8.5px;padding:0 5px;">Retired (Jul 2017)</span>' : ''}
              </div>
              <div style="font-size:10px;color:var(--text-muted);">${esc(p.u.equipment)} • ${esc(p.u.model)}</div>
            </td>
            <td>
              <span class="badge badge-neutral" style="font-size:9.5px;">${esc(p.curSlab)}</span>
              <i class="fa-solid fa-arrow-right" style="font-size:9px;margin:0 3px;color:var(--text-muted);"></i>
              <span class="badge badge-blue" style="font-size:9.5px;">${esc(p.nextSlab)}</span>
              <div style="font-size:9.5px;color:var(--text-muted);margin-top:2px;">${p.isRetired ? '—' : `${fmtNum(p.hrsToNext)} hrs left (~${fmtNum(p.daysToNext)}d)`}</div>
            </td>
            <td style="font-size:10.5px;">
              <strong>${fmtNum(p.projHrs)} Hrs</strong>
              <div style="font-size:9.5px;color:var(--text-muted);">${esc(segSummary)}</div>
            </td>
            <td class="num" style="white-space:nowrap;"><strong style="color:#059669;">${fmtCur(p.projFund)}</strong></td>
            <td class="num" style="white-space:nowrap;"><strong style="color:var(--brand-blue);">${fmtCur(p.projFmc)}</strong></td>
            <td class="num" style="white-space:nowrap;" title="Non-Cap: ${fmtCur(p.projNonCap)} | GET: ${fmtCur(p.projGet)}">${fmtCur(p.projNonCap + p.projGet)}</td>
            <td class="num" style="white-space:nowrap;"><span class="badge ${netCls}">${fmtCur(p.projNet)}</span></td>
            <td style="text-align:right;">
              ${p.isRetired ? '<span style="font-size:10px;color:var(--text-muted);">Retired</span>' : `<button type="button" class="abp-inspect-btn" data-inspect-mc="${esc(p.u.mc)}"><i class="fa-solid fa-up-right-from-square"></i> Inspect</button>`}
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('tr.clickable[data-abp-mc]').forEach(tr => {
        tr.addEventListener('click', () => {
          const mc = tr.getAttribute('data-abp-mc');
          if (mc) openMachineModal(mc);
        });
      });
    }

    if (tfoot) {
      const totNetCls = res.abpTotals.net >= 0 ? 'badge-green' : 'badge-red';
      tfoot.innerHTML = `
        <tr>
          <td><strong>Total (${res.activePlans.length} Active Units)</strong></td>
          <td>—</td>
          <td><strong>${fmtNum(res.abpTotals.hrs)} Hrs</strong></td>
          <td class="num"><strong style="color:#059669;">${fmtCur(res.abpTotals.fund)}</strong></td>
          <td class="num"><strong style="color:var(--brand-blue);">${fmtCur(res.abpTotals.fmc)}</strong></td>
          <td class="num"><strong>${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}</strong></td>
          <td class="num"><span class="badge ${totNetCls}">${fmtCur(res.abpTotals.net)}</span></td>
          <td></td>
        </tr>
      `;
    }
  }

  function renderAbpProcurementSection(res) {
    // Update quick action pills with live counts
    const pills = document.querySelectorAll('#abpActionPills .abp-act-pill');
    const lblMap = { ALL: 'All Parts', 'ORDER NOW': 'ORDER NOW', 'VERIFY STOCK': 'VERIFY STOCK', 'PLAN REORDER': 'PLAN REORDER', 'IN STOCK': 'IN STOCK' };
    pills.forEach(btn => {
      const k = btn.getAttribute('data-abpact');
      btn.classList.toggle('active', abpState.procAction === k);
      const cnt = res.actionCounts?.[k] ?? 0;
      btn.textContent = `${lblMap[k] || k} (${fmtNum(cnt)})`;
    });

    const microStrip = document.getElementById('abpProcMicroStrip');
    if (microStrip) {
      const shownOrderCost = res.procRows.reduce((s, r) => s + r.estOrderCost, 0);
      const shownPlannedVal = res.procRows.reduce((s, r) => s + r.totalPlannedVal, 0);
      const shownOrderNow = res.procRows.filter(r => r.action === 'ORDER NOW').length;
      const shownSap = res.procRows.filter(r => r.umcNo).length;
      microStrip.innerHTML = `
        <span class="abp-micro-pill">BOM: <strong>${fmtCur(shownPlannedVal)}</strong> (${fmtNum(res.procRows.length)} Parts)</span>
        <span class="abp-micro-pill danger">ORDER NOW: <strong>${fmtNum(shownOrderNow)}</strong></span>
        <span class="abp-micro-pill">SAP UMC: <strong>${fmtNum(shownSap)}/${fmtNum(res.procRows.length)}</strong></span>
        <span class="abp-micro-pill success">Net Order: <strong>${fmtCur(shownOrderCost)}</strong></span>
      `;
    }

    const tbody = document.getElementById('tbodyAbpProcurement');
    if (tbody) {
      if (!res.procRows.length) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text-muted);">No planned materials match the selected filters.</td></tr>`;
      } else {
        tbody.innerHTML = res.procRows.slice(0, 200).map(r => {
          const actCls = r.action === 'ORDER NOW' ? 'pl-act-order'
            : (r.action === 'VERIFY STOCK' ? 'pl-act-verify'
              : (r.action === 'PLAN REORDER' ? 'badge-blue' : 'badge-green'));
          const catBadge = r.spendCat === 'GET' ? 'pl-act-order'
            : (r.spendCat === 'NON-Cap Consumption' ? 'pl-act-verify' : 'badge-blue');
          const catShort = r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'NON-CAP');
          const drvCls = r.primaryDriver.includes('Life') ? 'badge-green'
            : (r.primaryDriver === 'Peer Slab Trend' ? 'badge-blue' : 'badge-neutral');
          const vmiTxt = r.vmiAvail === null ? '<span style="color:var(--text-muted);">Unmapped</span>' : `<strong>${fmtNum(r.vmiAvail)}</strong>`;
          const lifeTxt = r.avgHmr > 0
            ? `<strong>${fmtNum(Math.round(r.avgHmr))}h</strong><div style="font-size:9.5px;color:#059669;">High: ${fmtNum(Math.round(r.highHmr))}h</div>`
            : '<span style="color:var(--text-muted);">—</span>';

          return `
            <tr class="clickable" data-abp-openmat="${esc(r.material)}" title="Click to inspect ${esc(r.material)} lifecycle, machine demand & VMI pop-up">
              <td>
                <div style="display:flex;align-items:center;gap:4px;">
                  <strong style="color:var(--brand-blue);font-size:11.5px;">${esc(r.material)}</strong>
                  <i class="fa-solid fa-circle-info" style="font-size:9.5px;color:var(--brand-blue);opacity:0.7;"></i>
                </div>
                ${r.umcNo ? `<div style="font-size:9.5px;color:#059669;font-weight:700;">UMC: ${esc(r.umcNo)}</div>` : ''}
                <div style="max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;color:var(--text-secondary);" title="${esc(r.description)}">${esc(r.description)}</div>
              </td>
              <td>
                <div style="font-size:10px;font-weight:700;">${esc(r.subCat)}</div>
                <span class="badge ${catBadge}" style="font-size:8.5px;padding:0 5px;">${catShort}</span>
              </td>
              <td>
                <span class="badge ${drvCls}" style="font-size:8.5px;padding:0 5px;">${esc(r.primaryDriver)}</span>
                <div style="font-size:9.5px;color:var(--text-muted);margin-top:2px;">${esc(r.unitsCount)} unit${r.unitsCount === 1 ? '' : 's'} • ${esc(r.slabsTxt)}</div>
              </td>
              <td class="num" style="white-space:nowrap;">${lifeTxt}</td>
              <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
              <td class="num" style="white-space:nowrap;"><strong>${fmtCur(r.totalPlannedVal)}</strong></td>
              <td class="num">${vmiTxt}</td>
              <td class="num" style="white-space:nowrap;">
                <strong style="color:${r.netOrder > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.netOrder)}</strong>
                <div style="font-size:9.5px;color:var(--text-secondary);">${fmtCur(r.estOrderCost)}</div>
              </td>
              <td><span class="badge ${actCls}" style="font-size:9.5px;">${esc(r.action)}</span></td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('tr[data-abp-openmat]').forEach(tr => {
          tr.addEventListener('click', () => {
            const mat = tr.getAttribute('data-abp-openmat');
            if (mat) openMaterialModal(mat);
          });
        });
      }
    }
  }

  // ==========================================================================
  // POP-UP 1: MACHINE-SPECIFIC ABP & MATERIALS BREAKDOWN
  // ==========================================================================
  function computeSingleMachineRes(mc) {
    const snap = { fleet: abpState.fleet, cohort: abpState.cohort, mc: abpState.mc, procSpendCat: abpState.procSpendCat, procSubCat: abpState.procSubCat, procDriver: abpState.procDriver, procAction: abpState.procAction, procSearch: abpState.procSearch };
    try {
      abpState.fleet = 'ALL';
      abpState.cohort = 'ALL';
      abpState.mc = mc;
      abpState.procSpendCat = 'ALL';
      abpState.procSubCat = 'ALL';
      abpState.procDriver = 'ALL';
      abpState.procAction = 'ALL';
      abpState.procSearch = '';
      return computeAbpEngine();
    } finally {
      Object.assign(abpState, snap);
    }
  }

  function openMachineModal(mc) {
    navigateModal({ type: 'machine', mc });
  }

  function renderMachineModalContent(mc) {
    abpState.activeModalMc = mc;
    const mRes = computeSingleMachineRes(mc);
    const plan = mRes.machinePlans.find(p => p.u.mc === mc);
    if (!plan) return;

    const titleEl = document.getElementById('abpMcModalTitle');
    if (titleEl) titleEl.textContent = `${plan.u.mc} (${plan.u.cust_no}) — ${plan.u.equipment} • ${plan.u.model} (${plan.u.fleet_cohort})`;

    const bodyEl = document.getElementById('abpMcModalBody');
    if (bodyEl) {
      const segBadges = plan.segments.map(s => `<span class="badge badge-blue">${esc(s.slab)}: ${fmtNum(s.hrs)} Hrs (Fund ${fmtCur(s.fund)})</span>`).join(' ');
      const parts = mRes.allBomItems || [];
      const orderNowCnt = parts.filter(r => r.action === 'ORDER NOW').length;
      bodyEl.innerHTML = `
        <div class="abp-modal-kpi-strip">
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">Slab Progression</div>
            <div class="abp-modal-kpi-val" style="font-size:15px;">${esc(plan.curSlab)} → ${esc(plan.nextSlab)}</div>
            <div class="abp-modal-kpi-sub">${fmtNum(plan.hrsToNext)} hrs left (~${fmtNum(plan.daysToNext)} days)</div>
          </div>
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">Predicted CAP Fund</div>
            <div class="abp-modal-kpi-val" style="color:#059669;">${fmtCur(mRes.abpTotals.fund)}</div>
            <div class="abp-modal-kpi-sub">${fmtNum(plan.projHrs)} ABP Hrs • Parity ${plan.effParity.toFixed(2)}×</div>
          </div>
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">Predicted FMC Spend</div>
            <div class="abp-modal-kpi-val" style="color:var(--brand-blue);">${fmtCur(mRes.abpTotals.fmc)}</div>
            <div class="abp-modal-kpi-sub">Non-Cap ${fmtCur(mRes.abpTotals.nonCap)} • GET ${fmtCur(mRes.abpTotals.get)}</div>
          </div>
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">Projected Net CAP</div>
            <div class="abp-modal-kpi-val" style="color:${mRes.abpTotals.net >= 0 ? '#059669' : '#dc2626'};">${fmtCur(mRes.abpTotals.net)}</div>
            <div class="abp-modal-kpi-sub">${fmtNum(parts.length)} Parts • ${orderNowCnt} ORDER NOW</div>
          </div>
        </div>
        <div style="margin-bottom:12px; display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
          <span style="font-size:11px; font-weight:700; color:var(--text-muted);">Slab Split:</span> ${segBadges}
        </div>
        <div style="font-size:12.5px; font-weight:800; margin-bottom:6px; color:var(--text-primary);">
          Planned Spares &amp; Materials for ${esc(mc)} (${parts.length} Items • Net Order: ${fmtCur(mRes.procSummary.allNetOrderCost)}) — <span style="font-weight:500;font-size:11px;color:var(--text-muted);">Click any material to inspect lifecycle</span>
        </div>
        <div class="table-box" style="max-height:340px; overflow:auto;">
          <table class="clean-table pl-compact-table">
            <thead>
              <tr>
                <th>Part No. / SAP UMC</th>
                <th>Type</th>
                <th>Driver</th>
                <th class="num">Exact HMR</th>
                <th class="num">Qty</th>
                <th class="num">ABP Spend</th>
                <th class="num">VMI</th>
                <th class="num">Net Order</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${parts.slice(0, 100).map(r => {
                const actCls = r.action === 'ORDER NOW' ? 'pl-act-order' : (r.action === 'VERIFY STOCK' ? 'pl-act-verify' : 'badge-green');
                return `
                  <tr class="clickable" data-mc-openmat="${esc(r.material)}" title="Click to inspect ${esc(r.material)} lifecycle & VMI">
                    <td>
                      <strong style="color:var(--brand-blue);">${esc(r.material)}</strong>
                      ${r.umcNo ? `<span style="font-size:9.5px;color:#059669;font-weight:700;margin-left:5px;">UMC: ${esc(r.umcNo)}</span>` : ''}
                      <div style="font-size:10px;color:var(--text-secondary);max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.description)}</div>
                    </td>
                    <td><span class="badge badge-neutral" style="font-size:9px;">${r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'NON-CAP')}</span></td>
                    <td><span style="font-size:10px;font-weight:600;">${esc(r.primaryDriver)}</span></td>
                    <td class="num">${r.avgHmr > 0 ? `${fmtNum(Math.round(r.avgHmr))}h` : '—'}</td>
                    <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
                    <td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td>
                    <td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td>
                    <td class="num"><strong style="color:${r.netOrder > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.netOrder)}</strong> (${fmtCur(r.estOrderCost)})</td>
                    <td><span class="badge ${actCls}" style="font-size:9px;">${esc(r.action)}</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
      bodyEl.querySelectorAll('tr[data-mc-openmat]').forEach(tr => {
        tr.addEventListener('click', () => openMaterialModal(tr.getAttribute('data-mc-openmat')));
      });
    }
  }

  // ==========================================================================
  // POP-UP 2: MATERIAL LIFECYCLE, VMI & MACHINE DEMAND
  // ==========================================================================
  function openMaterialModal(matCode) {
    navigateModal({ type: 'material', mat: matCode });
  }

  function renderMaterialModalContent(matCode) {
    const res = abpState.lastRes;
    const item = res?.allBomItems?.find(r => r.material === matCode) || res?.procRows?.find(r => r.material === matCode);
    if (!item) return;
    abpState.activeModalMat = matCode;

    const ml = (getData().materialLife || []).find(m => m.material === matCode);
    const titleEl = document.getElementById('abpMatModalTitle');
    if (titleEl) titleEl.textContent = `${item.material}${item.umcNo ? ` (SAP UMC: ${item.umcNo})` : ''} — ${item.description}`;

    const bodyEl = document.getElementById('abpMatModalBody');
    if (bodyEl) {
      const actCls = item.action === 'ORDER NOW' ? 'pl-act-order' : (item.action === 'VERIFY STOCK' ? 'pl-act-verify' : 'badge-green');
      const mcRows = (ml?.machines || []).slice(0, 12);
      bodyEl.innerHTML = `
        <div class="abp-modal-kpi-strip">
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">ABP Planned Qty &amp; Spend</div>
            <div class="abp-modal-kpi-val" style="color:var(--brand-blue);">${fmtNum(item.plannedQty)} Qty • ${fmtCur(item.totalPlannedVal)}</div>
            <div class="abp-modal-kpi-sub">Unit Rate: ${fmtCur(item.unitRate)} • ${esc(item.primaryDriver)}</div>
          </div>
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">VMI Stock &amp; Net Order</div>
            <div class="abp-modal-kpi-val" style="color:${item.netOrder > 0 ? '#dc2626' : '#059669'};">${item.vmiAvail === null ? 'Unmapped' : fmtNum(item.vmiAvail)} Avail → Order ${fmtNum(item.netOrder)}</div>
            <div class="abp-modal-kpi-sub">Est. Order Cost: ${fmtCur(item.estOrderCost)} • <span class="badge ${actCls}" style="font-size:9px;">${esc(item.action)}</span></div>
          </div>
          <div class="abp-modal-kpi">
            <div class="abp-modal-kpi-lbl">Exact HMR Life Benchmark</div>
            <div class="abp-modal-kpi-val" style="color:#059669;">${item.avgHmr > 0 ? `${fmtNum(Math.round(item.avgHmr))} hrs` : 'Single Event'}</div>
            <div class="abp-modal-kpi-sub">${item.highHmr > 0 ? `Benchmark High: ${fmtNum(Math.round(item.highHmr))}h • ~${fmtNum(Math.round(item.avgDays))} days` : 'Insufficient repeat intervals'}</div>
          </div>
        </div>
        <div style="margin-bottom:10px; font-size:12px;">
          <strong>Required by ${item.unitsCount} Machine(s) in this ABP</strong> <span style="font-size:11px;color:var(--text-muted);">(click any machine to inspect its plan):</span>
          <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:5px;">
            ${item.targetUnitsList.map(mc => `<button type="button" class="abp-drill-chip" data-mat-openmc="${esc(mc)}">${esc(mc)} ↗</button>`).join('')}
          </div>
        </div>
        <div style="font-size:11.5px; color:var(--text-secondary); margin-bottom:10px;">
          <strong>Category:</strong> ${esc(item.spendCat)} (${esc(item.subCat)}) &nbsp;|&nbsp;
          <strong>Target Slabs:</strong> ${esc(item.slabsTxt || '—')} &nbsp;|&nbsp;
          <strong>Forecast Basis:</strong> ${esc(item.basis)}
        </div>
        ${mcRows.length ? `
          <div style="font-size:12px; font-weight:800; margin-bottom:6px;">Historical Machine-Wise Lifecycle Performance (click any row to inspect machine)</div>
          <div class="table-box" style="max-height:220px; overflow:auto;">
            <table class="clean-table pl-compact-table">
              <thead>
                <tr><th>Machine</th><th>Equipment</th><th class="num">Avg Life (HMR)</th><th class="num">Avg Days</th><th class="num">Events</th><th>Status</th></tr>
              </thead>
              <tbody>
                ${mcRows.map(m => `
                  <tr class="clickable" data-mat-openmc="${esc(m.mc)}">
                    <td><strong style="color:var(--brand-blue);">${esc(m.mc)}</strong></td>
                    <td>${esc(m.equipment)}</td>
                    <td class="num">${m.avg_life_hmr ? `${fmtNum(Math.round(m.avg_life_hmr))}h` : '—'}</td>
                    <td class="num">${m.avg_life_days ? `${fmtNum(Math.round(m.avg_life_days))}d` : '—'}</td>
                    <td class="num">${fmtNum(m.events_count || 0)}</td>
                    <td><span class="badge ${m.status === 'overdue' ? 'badge-red' : 'badge-green'}" style="font-size:9px;">${esc(m.status || 'ok')}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        ` : ''}
      `;
      bodyEl.querySelectorAll('[data-mat-openmc]').forEach(el => {
        el.addEventListener('click', () => openMachineModal(el.getAttribute('data-mat-openmc')));
      });
    }
  }

  // ==========================================================================
  // POP-UP 5: AI REALISTIC ABP PLAN GENERATOR (LIVE GEMINI + LOCAL FALLBACK)
  // ==========================================================================
  function renderAiGenScopeStrip() {
    const res = abpState.lastRes || computeAbpEngine();
    const strip = document.getElementById('abpAiScopeStrip');
    if (strip) {
      const scopeName = abpState.mc !== 'ALL' ? `Machine ${abpState.mc}` : (abpState.fleet !== 'ALL' ? `${abpState.fleet} Fleet` : 'Full KIM Fleet');
      strip.innerHTML = `
        <span class="abp-micro-pill">Scope: <strong>${esc(scopeName)} (${res.activePlans.length} Units)</strong></span>
        <span class="abp-micro-pill">Horizon: <strong>${esc(getHorizonLabel())}</strong></span>
        <span class="abp-micro-pill success">CAP Fund: <strong>${fmtCur(res.abpTotals.fund)}</strong></span>
        <span class="abp-micro-pill">BOM FMC: <strong>${fmtCur(res.abpTotals.fmc)}</strong></span>
        <span class="abp-micro-pill danger">ORDER NOW: <strong>${fmtNum(res.procSummary.allOrderNowCount)} Parts (${fmtCur(res.procSummary.allNetOrderCost)})</strong></span>
      `;
    }
  }

  function openAiGenModal() {
    navigateModal({ type: 'aigen' });
  }

  function buildLocalRealisticPlan(res, stance, customGoal) {
    const scopeName = abpState.mc !== 'ALL' ? `Machine ${abpState.mc}` : (abpState.fleet !== 'ALL' ? `${abpState.fleet} Fleet` : 'Full KIM Fleet (20 Active Units)');
    const utilPct = res.abpTotals.fund > 0 ? ((res.abpTotals.fmc / res.abpTotals.fund) * 100).toFixed(1) : '0.0';
    const soonest = [...res.activePlans].sort((a, b) => (a.daysToNext || 9999) - (b.daysToNext || 9999)).slice(0, 6);
    const urgentOrders = (res.allBomItems || []).filter(r => r.action === 'ORDER NOW').slice(0, 10);
    const q1 = res.abpTotals.total * 0.28, q2 = res.abpTotals.total * 0.22, q3 = res.abpTotals.total * 0.26, q4 = res.abpTotals.total * 0.24;

    return [
      `### Executive Realistic ABP Plan — ${scopeName} (${getHorizonLabel()})`,
      `**Strategy:** ${stance} | **Model:** ${getModeLabel()} (Pace ${abpState.runHrsPct}%, FX ${abpState.fxPct}%)${customGoal ? ` | **Goal:** ${customGoal}` : ''}`,
      ``,
      `#### 1. Financial Realism & CAP Guardrail Assessment`,
      `- **Predicted CAP Fund:** **${fmtCur(res.abpTotals.fund)}** across **${fmtNum(res.abpTotals.hrs)} projected run hours** (verified at **${res.overallFundMatchPct.toFixed(2)}%** historical formula accuracy).`,
      `- **1-to-1 BOM CAP Spend (FMC):** **${fmtCur(res.abpTotals.fmc)}** (**${utilPct}%** utilization), driven by **${res.procSummary.lifeDriverCount} Exact-HMR recurring parts** plus mature peer-slab & trailing yearly consumption.`,
      `- **Non-Cap & GET Budget:** **${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}** (Non-Cap ${fmtCur(res.abpTotals.nonCap)} + GET ${fmtCur(res.abpTotals.get)}) → **Total All-Category BOM: ${fmtCur(res.abpTotals.total)}**.`,
      `- **Projected Net CAP Position:** **${fmtCur(res.abpTotals.net)}** (${res.abpTotals.net >= 0 ? 'Healthy projected CAP surplus — maintain discipline on major recon assemblies' : 'Overrun risk detected — trigger executive cost control & recon rebuild reviews'}).`,
      ``,
      `#### 2. Recommended Quarterly Execution & Cashflow Phasing (Q1–Q4)`,
      `- **Q1 (Pre-Slab Readiness — 28% | ${fmtCur(q1)}):** Immediately release PRs for urgent \`ORDER NOW\` VMI shortfalls and stage major assemblies ahead of imminent slab crossings.`,
      `- **Q2 (Monsoon / Routine PM — 22% | ${fmtCur(q2)}):** Focus on Exact-HMR preventive consumables, seals, hoses, and undercarriage GET wear parts.`,
      `- **Q3 (Peak Overhaul Window — 26% | ${fmtCur(q3)}):** Execute scheduled mid-year slab transition overhauls and audit Non-OEM / Operational Impact leakage.`,
      `- **Q4 (Year-End Reconciliation — 24% | ${fmtCur(q4)}):** Reconcile VMI inventory against actual run hours and pre-book long-lead Komatsu spares for next operating year.`,
      ``,
      `#### 3. Imminent Slab Crossings to Prepare First`,
      ...soonest.map(p => `- **${p.u.mc} (${p.u.equipment}, ${p.u.fleet_cohort}):** ${p.curSlab} → **${p.nextSlab}** in **${fmtNum(p.hrsToNext)} hrs (~${fmtNum(p.daysToNext)} days)** | ABP Fund ${fmtCur(p.projFund)} vs FMC ${fmtCur(p.projFmc)}.`),
      ``,
      `#### 4. Top Priority Procurement & VMI Orders (Action Immediately)`,
      ...(urgentOrders.length
        ? urgentOrders.map((r, i) => `${i + 1}. **${r.material}**${r.umcNo ? ` (SAP UMC: \`${r.umcNo}\`)` : ''} — ${r.description} | **Order Qty: ${r.netOrder}** (ABP ${r.plannedQty}, VMI ${r.vmiAvail ?? 0}) | **Est. Cost: ${fmtCur(r.estOrderCost)}** | Driver: *${r.primaryDriver}*${r.avgHmr ? ` (${Math.round(r.avgHmr)}h life)` : ''}.`)
        : ['- No urgent VMI deficits detected in the current scope; monitor `VERIFY STOCK` items for New Fleet SKUs.']),
      ``,
      `#### 5. Practical Realism & Cost-Control Recommendations`,
      `- **Convert Operational Impact to Preventive PM:** Review top Non-Cap / Operational Impact lines quarterly to prevent unplanned hose, radiator, and cylinder failures.`,
      `- **Lock Long-Lead Recon Assemblies Early:** Engine & transmission recon assemblies dominate top BOM spend — confirm Komatsu/L&T lead times 90 days ahead of slab entry.`,
      `- **Close VMI Mapping Gaps:** Audit unmapped \`VERIFY STOCK\` SKUs (especially New Fleet SAP UMCs) in Tata Steel SAP before raising duplicate POs.`
    ].join('\n');
  }

  async function runAiRealisticPlanGenerator() {
    if (abpState.aiGenerating) return;
    const res = abpState.lastRes || computeAbpEngine();
    const stanceEl = document.getElementById('abpAiStance');
    const goalEl = document.getElementById('abpAiGoal');
    const outEl = document.getElementById('abpAiOutput');
    const footEl = document.getElementById('abpAiFooter');
    const statusEl = document.getElementById('abpAiStatusTxt');
    const btn = document.getElementById('btnRunAbpAiGen');

    const stanceLabel = stanceEl?.options[stanceEl.selectedIndex]?.text || 'Balanced Realistic ABP';
    const customGoal = (goalEl?.value || '').trim();
    const scopeName = abpState.mc !== 'ALL' ? `Machine ${abpState.mc}` : (abpState.fleet !== 'ALL' ? `${abpState.fleet} Fleet` : 'Full KIM Fleet (20 Active Units)');

    abpState.aiGenerating = true;
    if (btn) { btn.disabled = true; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Generating Plan…`; }
    if (outEl) {
      outEl.innerHTML = `<div class="kim-ai-thinking" style="padding:24px;"><span class="kim-ai-dots"><span></span><span></span><span></span></span><span>Building a realistic ${esc(getHorizonLabel())} execution &amp; procurement plan for ${esc(scopeName)}…</span></div>`;
    }
    if (footEl) footEl.style.display = 'none';

    const compactContext = {
      scope: scopeName,
      horizon: getHorizonLabel(),
      model: getModeLabel(),
      assumptions: { runHrsPacePct: abpState.runHrsPct, fxParityPct: abpState.fxPct },
      strategy: stanceLabel,
      customGoal: customGoal || 'None',
      totals: {
        activeUnits: res.activePlans.length,
        projectedRunHrs: Math.round(res.abpTotals.hrs),
        predictedCapFund: Math.round(res.abpTotals.fund),
        predictedFmcSpend: Math.round(res.abpTotals.fmc),
        predictedNonCap: Math.round(res.abpTotals.nonCap),
        predictedGet: Math.round(res.abpTotals.get),
        predictedTotalBom: Math.round(res.abpTotals.total),
        projectedNetCapBalance: Math.round(res.abpTotals.net),
        capFundMatchPct: Number(res.overallFundMatchPct.toFixed(2)),
        fmcMatchPct: Number(res.overallSpendMatchPct.toFixed(2))
      },
      fleetSplit: res.fleetSummary.map(f => ({
        equipment: f.equipment, units: f.activeUnits, hrs: Math.round(f.hrs),
        fund: Math.round(f.fund), fmc: Math.round(f.fmc), nonCapGet: Math.round(f.nonCap + f.get),
        net: Math.round(f.net), orderNowParts: f.orderNowCount
      })),
      imminentSlabCrossings: [...res.activePlans]
        .sort((a, b) => (a.daysToNext || 9999) - (b.daysToNext || 9999))
        .slice(0, 8)
        .map(p => ({ mc: p.u.mc, equipment: p.u.equipment, cohort: p.u.fleet_cohort, curSlab: p.curSlab, nextSlab: p.nextSlab, hrsToNext: Math.round(p.hrsToNext), daysToNext: p.daysToNext, projHrs: Math.round(p.projHrs), fund: Math.round(p.projFund), fmc: Math.round(p.projFmc), net: Math.round(p.projNet) })),
      topOrderNowParts: (res.allBomItems || []).filter(r => r.action === 'ORDER NOW').slice(0, 14).map(r => ({
        partNo: r.material, sapUmc: r.umcNo || null, desc: r.description, spendCat: r.spendCat, subCat: r.subCat,
        driver: r.primaryDriver, exactHmr: Math.round(r.avgHmr || 0), abpQty: r.plannedQty, vmiAvail: r.vmiAvail,
        netOrder: r.netOrder, netOrderCost: Math.round(r.estOrderCost), units: r.targetUnitsList.slice(0, 5)
      })),
      procurementStats: res.procSummary
    };

    const userPrompt = `Act as Tata Steel KIM's Senior Heavy-Mining Maintenance & ABP Planning Head. Generate a **crisp, realistic, board-ready ${getHorizonLabel()} Execution & Procurement Plan** for **${scopeName}** using the strategy **"${stanceLabel}"**${customGoal ? ` with special focus on: "${customGoal}"` : ''}.
IMPORTANT FORMAT INSTRUCTION: Output clean, well-structured Markdown headings and bullet points ONLY (do NOT output \`\`\`widget JSON code fences). Include:
1. **Executive Realism Summary** (CAP Fund vs BOM FMC utilization, net balance, key risk/opportunity)
2. **Quarterly Phased Spend & Maintenance Schedule (Q1–Q4)** tied to the imminent slab crossings
3. **Priority Procurement & VMI Action Plan** (cite exact Part No., SAP UMC NO., Net Order Qty, Cost & Exact HMR life)
4. **Fleet / Machine-Specific Watchlist & Cost-Optimization Levers** (practical mining steps to protect CAP surplus & availability).`;

    let fullText = '';
    let usedSource = 'Gemini Live Realistic Engine';

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: userPrompt }],
          context: { abpStudioPlanContext: compactContext }
        })
      });
      if (!resp.ok || !resp.body) throw new Error(`HTTP ${resp.status}`);
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let lastTs = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          try {
            const evt = JSON.parse(line.slice(5).trim());
            if (evt.delta) {
              fullText += evt.delta;
              const now = performance.now();
              if (now - lastTs > 75) {
                lastTs = now;
                const cleaned = fullText.replace(/```widget[\s\S]*?```/g, '').trim();
                if (outEl) { outEl.innerHTML = renderAiMarkdown(cleaned); outEl.scrollTop = outEl.scrollHeight; }
              }
            } else if (evt.done && evt.model) {
              usedSource = `Generated live via ${evt.model}`;
            } else if (evt.error && !fullText) {
              throw new Error(evt.error);
            }
          } catch (_) {}
        }
      }
      fullText = fullText.replace(/```widget[\s\S]*?```/g, '').trim();
      if (!fullText) throw new Error('Empty stream');
    } catch (_) {
      fullText = buildLocalRealisticPlan(res, stanceLabel, customGoal);
      usedSource = 'Generated via Instant Deterministic ABP Planner';
    } finally {
      abpState.aiGenerating = false;
      abpState.lastAiPlanText = fullText;
      if (btn) { btn.disabled = false; btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Regenerate Plan`; }
      if (outEl) outEl.innerHTML = renderAiMarkdown(fullText);
      if (statusEl) statusEl.textContent = `${usedSource} • Ready for Excel Export`;
      if (footEl) footEl.style.display = 'flex';
    }
  }

  // ==========================================================================
  // MULTI-SHEET EXCEL (.XLSX) WORKBOOK GENERATOR (FULL ANALYSIS + AI PLAN)
  // ==========================================================================
  function autoFitSheet(ws, aoa) {
    const colWidths = [];
    aoa.forEach(row => {
      (row || []).forEach((cell, i) => {
        const len = String(cell ?? '').length;
        colWidths[i] = Math.min(48, Math.max(colWidths[i] || 10, len + 3));
      });
    });
    ws['!cols'] = colWidths.map(w => ({ wch: w }));
  }

  function exportAbpExcelWorkbook(customRes = null, scopeTag = null, includeAi = false) {
    const res = customRes || abpState.lastRes || computeAbpEngine();
    const horizonLbl = getHorizonLabel();
    const scopeName = scopeTag || (abpState.mc !== 'ALL' ? `Machine_${abpState.mc}` : (abpState.fleet !== 'ALL' ? abpState.fleet.replace(/\s+/g, '_') : 'Full_KIM_Fleet'));
    const dateStamp = new Date().toISOString().slice(0, 10);
    const utilPct = res.abpTotals.fund > 0 ? Number(((res.abpTotals.fmc / res.abpTotals.fund) * 100).toFixed(2)) : 0;

    // Sheet 1: Executive Summary
    const s1 = [
      ['TATA STEEL KIM — UNIFIED ABP & NEXT-SLAB PLANNING WORKBOOK'],
      ['Generated On', new Date().toLocaleString('en-IN'), 'Scope', scopeName.replace(/_/g, ' ')],
      ['Planning Horizon', horizonLbl, 'Forecast Model', getModeLabel()],
      ['Run-Hours Pace', `${abpState.runHrsPct}%`, 'USD FX Parity Multiplier', `${abpState.fxPct}%`],
      [],
      ['EXECUTIVE FINANCIAL & PROCUREMENT SUMMARY', 'VALUE (INR)', 'FORMATTED', 'NOTES'],
      ['Active Planned Machines', res.activePlans.length, `${res.activePlans.length} Units`, 'Excludes retired unit 60243 (Jul 2017)'],
      ['Projected Operating Run Hours', Math.round(res.abpTotals.hrs), `${fmtNum(res.abpTotals.hrs)} Hrs`, 'Exact contractual slab-boundary split'],
      ['Predicted Contractual CAP Fund', Number(res.abpTotals.fund.toFixed(2)), fmtCur(res.abpTotals.fund), `${res.overallFundMatchPct.toFixed(2)}% Historical Formula Match`],
      ['Predicted CAP Spend (FMC)', Number(res.abpTotals.fmc.toFixed(2)), fmtCur(res.abpTotals.fmc), `${utilPct}% Utilization • ${res.overallSpendMatchPct.toFixed(2)}% Historical Match`],
      ['Predicted NON-CAP (NON-FMC) Spend', Number(res.abpTotals.nonCap.toFixed(2)), fmtCur(res.abpTotals.nonCap), 'Accidental / Operational Impact / Improvements'],
      ['Predicted GET Spend', Number(res.abpTotals.get.toFixed(2)), fmtCur(res.abpTotals.get), 'Ground Engaging Tools'],
      ['Total All-Category Planned Spend (BOM)', Number(res.abpTotals.total.toFixed(2)), fmtCur(res.abpTotals.total), '1-to-1 reconciled to Procurement_Materials_BOM'],
      ['Projected Net CAP Balance', Number(res.abpTotals.net.toFixed(2)), fmtCur(res.abpTotals.net), res.abpTotals.net >= 0 ? 'Projected CAP Surplus' : 'Projected CAP Overrun Buffer'],
      [],
      ['PROCUREMENT & VMI ACTION SUMMARY', 'COUNT / VALUE', 'NOTES'],
      ['Total Planned Spares / Materials', res.procSummary.allProcCount, `${res.procSummary.lifeDriverCount} driven by Exact HMR Life Cycles`],
      ['ORDER NOW (VMI Deficit Parts)', res.procSummary.allOrderNowCount, 'VMI stock below projected ABP requirement'],
      ['VERIFY STOCK (Unmapped SKUs)', res.actionCounts?.['VERIFY STOCK'] || 0, 'Verify physical store / SAP stock before PR'],
      ['PLAN REORDER (Low Buffer)', res.actionCounts?.['PLAN REORDER'] || 0, 'Adequate now, monitor buffer'],
      ['IN STOCK (Sufficient VMI)', res.actionCounts?.['IN STOCK'] || 0, 'Stock >= 1.25x ABP requirement'],
      ['Net Procurement Order Budget Needed (INR)', Number(res.procSummary.allNetOrderCost.toFixed(2)), fmtCur(res.procSummary.allNetOrderCost)]
    ];

    // Sheet 2: Fleet-Wise Consumption Plan
    const s2 = [
      ['Equipment Fleet', 'Active Units', 'Projected Run Hrs', 'Pred. CAP Fund (INR)', 'Pred. FMC Spend (INR)', 'Pred. Non-Cap (INR)', 'Pred. GET (INR)', 'Pred. Total Spend (INR)', 'Projected Net CAP (INR)', 'CAP Util. %', 'Planned Parts', 'ORDER NOW Parts'],
      ...res.fleetSummary.map(f => [
        f.equipment, f.activeUnits, Math.round(f.hrs), Number(f.fund.toFixed(2)), Number(f.fmc.toFixed(2)),
        Number(f.nonCap.toFixed(2)), Number(f.get.toFixed(2)), Number(f.total.toFixed(2)), Number(f.net.toFixed(2)),
        Number(f.utilPct.toFixed(2)), f.partsCount, f.orderNowCount
      ])
    ];

    // Sheet 3: Machine-Wise ABP Plan
    const s3 = [
      ['M/C Sl. No.', 'Machine No.', 'Equipment', 'Model', 'Fleet Cohort', 'Status', 'Current Slab', 'Next Slab', 'Hrs to Next Slab', 'Est. Days', 'Projected ABP Hrs', 'Slab Split Breakdown', 'Parity Factor', 'Pred. CAP Fund (INR)', 'Pred. FMC Spend (INR)', 'Pred. Non-Cap (INR)', 'Pred. GET (INR)', 'Pred. Total Spend (INR)', 'Projected Net Balance (INR)'],
      ...res.machinePlans.map(p => [
        p.u.mc, p.u.cust_no, p.u.equipment, p.u.model, p.u.fleet_cohort, p.isRetired ? 'Retired (Jul 2017)' : 'Active',
        p.curSlab, p.nextSlab, Math.round(p.hrsToNext || 0), p.isRetired ? 'Retired' : p.daysToNext,
        Math.round(p.projHrs || 0), p.isRetired ? 'Excluded' : p.segments.map(s => `${s.slab}: ${Math.round(s.hrs)}h`).join(' + '),
        Number((p.effParity || 0).toFixed(2)), Number(p.projFund.toFixed(2)), Number(p.projFmc.toFixed(2)),
        Number(p.projNonCap.toFixed(2)), Number(p.projGet.toFixed(2)), Number(p.projTotal.toFixed(2)), Number(p.projNet.toFixed(2))
      ])
    ];

    // Sheet 4: Full Procurement Materials BOM
    const allItems = res.allBomItems || res.procRows || [];
    const bomHeader = ['Part No.', 'Tata Steel SAP UMC NO.', 'Material Description', 'Spare Sub-Category', 'Spend Type', 'Forecast Driver', 'Target Slabs', 'Machines Requiring Part', 'Unit Count', 'Basis', 'Exact HMR Avg Life', 'Benchmark High HMR', 'Avg Life (Days)', 'ABP Planned Qty', 'Hist. Unit Rate (INR)', 'ABP Planned Spend (INR)', 'VMI Avail.', 'Net Order Qty', 'Net Order Cost (INR)', 'VMI Action'];
    const mapBomRow = (r) => [
      r.material, r.umcNo || '', r.description, r.subCat, r.spendCat, r.primaryDriver,
      r.slabsTxt, (r.targetUnitsList || []).join(', '), r.unitsCount, r.basis,
      Math.round(r.avgHmr || 0), Math.round(r.highHmr || 0), Math.round(r.avgDays || 0),
      r.plannedQty, Number((r.unitRate || 0).toFixed(2)), Number(r.totalPlannedVal.toFixed(2)),
      r.vmiAvail === null ? 'UNMAPPED' : r.vmiAvail, r.netOrder, Number(r.estOrderCost.toFixed(2)), r.action
    ];
    const s4 = [bomHeader, ...allItems.map(mapBomRow)];

    // Sheet 5: Priority ORDER NOW & VERIFY STOCK
    const priorityItems = allItems
      .filter(r => r.action === 'ORDER NOW' || r.action === 'VERIFY STOCK')
      .sort((a, b) => (a.action === 'ORDER NOW' ? 0 : 1) - (b.action === 'ORDER NOW' ? 0 : 1) || b.estOrderCost - a.estOrderCost);
    const s5 = [bomHeader, ...priorityItems.map(mapBomRow)];

    // Sheet 6: Historical Validation (Years + Slabs — CAP Fund, FMC, Non-Cap, GET & All-Category Total)
    const btHead = ['Period', 'Run Hrs', 'Actual CAP Fund', 'Engine CAP Fund', 'Fund Match %', 'Actual FMC', 'Engine FMC', 'FMC Match %', 'Actual Non-Cap', 'Engine Non-Cap', 'Non-Cap Match %', 'Actual GET', 'Engine GET', 'GET Match %', 'Actual Total', 'Engine Total', 'Total Match %'];
    const mapBt = (r) => [
      r.key, Math.round(r.runHrs),
      Number(r.actFund.toFixed(2)), Number(r.predFund.toFixed(2)), Number(r.fundAcc.toFixed(2)),
      Number(r.actFmc.toFixed(2)), Number(r.predFmc.toFixed(2)), Number(r.spendAcc.toFixed(2)),
      Number(r.actNonCap.toFixed(2)), Number(r.predNonCap.toFixed(2)), Number((r.nonCapAcc ?? 0).toFixed(2)),
      Number(r.actGet.toFixed(2)), Number(r.predGet.toFixed(2)), Number((r.getAcc ?? 0).toFixed(2)),
      Number(r.actTotal.toFixed(2)), Number(r.predTotal.toFixed(2)), Number((r.totalAcc ?? 0).toFixed(2))
    ];
    const s6 = [
      ['HISTORICAL VALIDATION — YEAR-WISE ACTUAL VS. ENGINE MATCH (ALL CATEGORIES)'],
      btHead,
      ...res.yearlyHistory.map(mapBt),
      [],
      ['HISTORICAL VALIDATION — SLAB-WISE ACTUAL VS. ENGINE MATCH (ALL CATEGORIES)'],
      btHead,
      ...res.slabHistory.map(mapBt)
    ];

    // Sheet 7: Future Assumptions (Fleet-Wise & Machine-Wise)
    const s7 = [
      ['FUTURE PLANNING ASSUMPTIONS — GLOBAL PARAMETERS'],
      ['Horizon', horizonLbl, 'Forecast Model', getModeLabel(), 'Run-Hours Pace', `${abpState.runHrsPct}%`, 'USD FX Parity Multiplier', `${abpState.fxPct}%`],
      [],
      ['MACHINE-WISE FUTURE ASSUMPTIONS'],
      ['M/C Sl. No.', 'Equipment', 'Cohort', 'Status', 'Trailing 12M Hrs', 'Projected ABP Hrs', 'Slab Split', 'Effective Parity', 'Avg Rate (INR/Hr)', 'Calibrated FMC Burn %', 'Calibrated Non-Cap INR/Hr', 'Calibrated GET INR/Hr'],
      ...res.machinePlans.map(p => [
        p.u.mc, p.u.equipment, p.u.fleet_cohort, p.isRetired ? 'Retired (Jul 2017)' : 'Active',
        Math.round(p.baseAnnual || 0), Math.round(p.projHrs || 0),
        p.isRetired ? 'Excluded' : p.segments.map(s => `${s.slab}: ${Math.round(s.hrs)}h`).join(' + '),
        Number((p.effParity || 0).toFixed(2)), Number((p.avgCostHr || 0).toFixed(2)),
        Number(((p.avgBurnRatio || 0) * 100).toFixed(1)), Number((p.avgNonCapPerHr || 0).toFixed(2)), Number((p.avgGetPerHr || 0).toFixed(2))
      ])
    ];

    if (window.XLSX && window.XLSX.utils) {
      const wb = window.XLSX.utils.book_new();
      const addSheet = (name, aoa) => {
        const ws = window.XLSX.utils.aoa_to_sheet(aoa);
        autoFitSheet(ws, aoa);
        window.XLSX.utils.book_append_sheet(wb, ws, name);
      };
      addSheet('Executive_Summary', s1);
      addSheet('Fleet_Wise_Plan', s2);
      addSheet('Machine_Wise_Plan', s3);
      addSheet('Procurement_Materials_BOM', s4);
      addSheet('Priority_ORDER_NOW', s5);
      addSheet('Historical_Validation', s6);
      addSheet('Future_Assumptions', s7);

      if (includeAi && abpState.lastAiPlanText) {
        const aiLines = abpState.lastAiPlanText.split('\n').map(l => [l.replace(/\*\*/g, '').replace(/^#+\s*/, '')]);
        addSheet('AI_Realistic_Plan', [['AI-GENERATED REALISTIC ABP EXECUTION PLAN'], [], ...aiLines]);
      }

      window.XLSX.writeFile(wb, `TataSteel_KIM_ABP_Plan_${scopeName}_${abpState.horizon}_${dateStamp}.xlsx`);
    } else {
      // Offline fallback to CSV if SheetJS CDN unavailable
      downloadCsv(`TataSteel_KIM_ABP_Procurement_BOM_${scopeName}_${dateStamp}.csv`, bomHeader, allItems.map(mapBomRow));
    }
  }

  // ==========================================================================
  // POP-UP 6: SPEND CATEGORY BREAKDOWN (FMC / NON-CAP / GET / ALL)
  // ==========================================================================
  function matchSpendCategory(itemCat, mode) {
    if (mode === 'ALL') return true;
    if (mode === 'NON_CAP_GET') return itemCat === 'NON-Cap Consumption' || itemCat === 'GET';
    return itemCat === mode;
  }

  function catDisplayName(mode) {
    if (mode === 'Cap Consumption') return 'CAP Spend (FMC)';
    if (mode === 'NON-Cap Consumption') return 'NON-Cap Spend (NON-FMC)';
    if (mode === 'GET') return 'GET Spend (Ground Engaging Tools)';
    if (mode === 'NON_CAP_GET') return 'Non-Cap + GET Combined';
    return 'All Spend Categories (FMC + Non-Cap + GET)';
  }

  function openCategoryModal(catMode = 'Cap Consumption') {
    navigateModal({ type: 'category', catMode });
  }

  function renderCategoryModal() {
    const res = abpState.lastRes || computeAbpEngine();
    const mode = abpState.catModalType;
    const titleEl = document.getElementById('abpCatModalTitle');
    if (titleEl) titleEl.textContent = `${catDisplayName(mode)} — ${getHorizonLabel()}`;

    const catItems = (res.allBomItems || []).filter(r => matchSpendCategory(r.spendCat, mode));
    const catTotalSpend = catItems.reduce((s, r) => s + r.totalPlannedVal, 0);
    const sharePct = res.bomTotals.total > 0 ? (catTotalSpend / res.bomTotals.total) * 100 : 0;
    const orderNowCnt = catItems.filter(r => r.action === 'ORDER NOW').length;
    const netOrderCost = catItems.reduce((s, r) => s + r.estOrderCost, 0);

    // 1. Machine-Wise Breakdown for this category
    const mcMap = {};
    res.activePlans.forEach(p => {
      mcMap[p.u.mc] = {
        mc: p.u.mc, equipment: p.u.equipment, cohort: p.u.fleet_cohort,
        slabs: p.segments.map(s => s.slab).join(', '),
        hrs: p.projHrs,
        spend: 0, parts: 0, orderNow: 0
      };
    });
    catItems.forEach(item => {
      const totRaw = item.rawQtyTotal || 1;
      Object.entries(item.byMc || {}).forEach(([mc, rq]) => {
        if (!mcMap[mc]) return;
        const share = rq / totRaw;
        mcMap[mc].spend += item.totalPlannedVal * share;
        mcMap[mc].parts += 1;
        if (item.action === 'ORDER NOW') mcMap[mc].orderNow += 1;
      });
    });
    const mcList = Object.values(mcMap).filter(m => m.spend > 0 || m.parts > 0).sort((a, b) => b.spend - a.spend);

    // 2. Slab-Wise Breakdown for this category
    const slabMap = {};
    catItems.forEach(item => {
      const totRaw = item.rawQtyTotal || 1;
      Object.entries(item.bySlab || {}).forEach(([sl, rq]) => {
        if (!slabMap[sl]) slabMap[sl] = { slab: sl, spend: 0, parts: 0, orderNow: 0, netOrderCost: 0, units: new Set() };
        const share = rq / totRaw;
        slabMap[sl].spend += item.totalPlannedVal * share;
        slabMap[sl].netOrderCost += item.estOrderCost * share;
        slabMap[sl].parts += 1;
        if (item.action === 'ORDER NOW') slabMap[sl].orderNow += 1;
        (item.targetUnitsList || []).forEach(u => slabMap[sl].units.add(u));
      });
    });
    const slabList = Object.values(slabMap).sort((a, b) => slabNum(a.slab) - slabNum(b.slab));

    // 3. Filter materials list by clicked machine or slab inside modal
    let shownItems = catItems;
    if (abpState.catModalMc !== 'ALL') {
      shownItems = shownItems.filter(r => r.targetUnitsList.includes(abpState.catModalMc));
    }
    if (abpState.catModalSlab !== 'ALL') {
      shownItems = shownItems.filter(r => (r.targetSlabsList || []).includes(abpState.catModalSlab));
    }

    const bodyEl = document.getElementById('abpCatModalBody');
    if (!bodyEl) return;
    if (abpState.charts.catMc) {
      try { abpState.charts.catMc.destroy(); } catch (_) {}
      abpState.charts.catMc = null;
    }

    const filterChips = [];
    if (abpState.catModalMc !== 'ALL') filterChips.push(`<button type="button" class="abp-drill-chip" id="clrCatMc">Machine: ${esc(abpState.catModalMc)} ×</button>`);
    if (abpState.catModalSlab !== 'ALL') filterChips.push(`<button type="button" class="abp-drill-chip" id="clrCatSlab">Slab: ${esc(abpState.catModalSlab)} ×</button>`);

    bodyEl.innerHTML = `
      <div class="abp-modal-kpi-strip">
        <div class="abp-modal-kpi">
          <div class="abp-modal-kpi-lbl">${esc(catDisplayName(mode))}</div>
          <div class="abp-modal-kpi-val" style="color:var(--brand-blue);">${fmtCur(catTotalSpend)}</div>
          <div class="abp-modal-kpi-sub">${sharePct.toFixed(1)}% of Total Predicted BOM (${fmtCur(res.bomTotals.total)})</div>
        </div>
        <div class="abp-modal-kpi">
          <div class="abp-modal-kpi-lbl">Machines Impacted</div>
          <div class="abp-modal-kpi-val">${fmtNum(mcList.length)} Active Units</div>
          <div class="abp-modal-kpi-sub">Across ${slabList.length} upcoming target slab(s)</div>
        </div>
        <div class="abp-modal-kpi">
          <div class="abp-modal-kpi-lbl">Planned Materials</div>
          <div class="abp-modal-kpi-val">${fmtNum(catItems.length)} Parts</div>
          <div class="abp-modal-kpi-sub">${fmtNum(catItems.filter(r => r.drivers.has('HMR Life Cycle')).length)} Exact-HMR driven</div>
        </div>
        <div class="abp-modal-kpi">
          <div class="abp-modal-kpi-lbl">VMI Procurement Action</div>
          <div class="abp-modal-kpi-val" style="color:#dc2626;">${fmtNum(orderNowCnt)} ORDER NOW</div>
          <div class="abp-modal-kpi-sub">Net Order Budget: <strong>${fmtCur(netOrderCost)}</strong></div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:12px;">
        <div class="card" style="box-shadow:none; margin:0;">
          <div class="card-head" style="padding-bottom:6px;">
            <div>
              <div class="card-title" style="font-size:13px;"><i class="fa-solid fa-truck-monster" style="color:var(--brand-blue);"></i> Machine-Wise Consumption Breakdown</div>
              <div class="card-subtitle">Click any machine row to filter materials below</div>
            </div>
          </div>
          <div style="height:175px; margin-bottom:8px;"><canvas id="chartAbpCatMc"></canvas></div>
          <div class="table-box" style="max-height:175px; overflow:auto;">
            <table class="clean-table pl-compact-table">
              <thead><tr><th>Machine &amp; Fleet</th><th>Target Slabs</th><th class="num">Parts</th><th class="num">Pred. Spend</th><th class="num">Order</th></tr></thead>
              <tbody>
                ${mcList.map(m => `
                  <tr class="clickable ${abpState.catModalMc === m.mc ? 'row-selected' : ''}" data-catmc="${esc(m.mc)}">
                    <td><strong>${esc(m.mc)}</strong> <span style="font-size:10px;color:var(--text-muted);">${esc(m.equipment)}</span></td>
                    <td style="font-size:10px;">${esc(m.slabs)}</td>
                    <td class="num">${fmtNum(m.parts)}</td>
                    <td class="num"><strong>${fmtCur(m.spend)}</strong></td>
                    <td class="num"><span class="badge ${m.orderNow > 0 ? 'badge-red' : 'badge-green'}" style="font-size:9px;">${m.orderNow}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card" style="box-shadow:none; margin:0;">
          <div class="card-head" style="padding-bottom:6px;">
            <div>
              <div class="card-title" style="font-size:13px;"><i class="fa-solid fa-layer-group" style="color:#10b981;"></i> Slab-Wise Consumption &amp; VMI Breakdown</div>
              <div class="card-subtitle">Click any slab row to inspect materials due in that slab</div>
            </div>
          </div>
          <div class="table-box" style="max-height:360px; overflow:auto;">
            <table class="clean-table pl-compact-table">
              <thead><tr><th>Projected Slab</th><th class="num">Units</th><th class="num">Materials</th><th class="num">Pred. Spend</th><th class="num">ORDER NOW</th><th class="num">Net Order</th></tr></thead>
              <tbody>
                ${slabList.map(s => `
                  <tr class="clickable ${abpState.catModalSlab === s.slab ? 'row-selected' : ''}" data-catslab="${esc(s.slab)}">
                    <td><span class="badge badge-blue" style="font-size:10px;">${esc(s.slab)}</span></td>
                    <td class="num">${s.units.size}</td>
                    <td class="num">${fmtNum(s.parts)}</td>
                    <td class="num"><strong>${fmtCur(s.spend)}</strong></td>
                    <td class="num"><span class="badge ${s.orderNow > 0 ? 'badge-red' : 'badge-green'}" style="font-size:9px;">${s.orderNow}</span></td>
                    <td class="num">${fmtCur(s.netOrderCost)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="abp-drill-filter-row">
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
          <strong style="font-size:12.5px;"><i class="fa-solid fa-boxes-packing" style="color:#10b981;"></i> Materials to be Consumed &amp; Ordered (${fmtNum(shownItems.length)} Parts)</strong>
          ${filterChips.join('')}
        </div>
        <span style="font-size:11px; color:var(--text-muted);">Click any material row for lifecycle &amp; machine details</span>
      </div>
      <div class="table-box" style="max-height:280px; overflow:auto;">
        <table class="clean-table pl-compact-table">
          <thead>
            <tr><th>Part No. / SAP UMC</th><th>Sub-Cat</th><th>Driver &amp; Slabs</th><th class="num">Exact HMR</th><th class="num">ABP Qty</th><th class="num">ABP Spend</th><th class="num">VMI</th><th class="num">Net Order</th><th>Action</th></tr>
          </thead>
          <tbody>
            ${shownItems.slice(0, 120).map(r => {
              const actCls = r.action === 'ORDER NOW' ? 'pl-act-order' : (r.action === 'VERIFY STOCK' ? 'pl-act-verify' : 'badge-green');
              return `
                <tr class="clickable" data-catmat="${esc(r.material)}">
                  <td>
                    <strong style="color:var(--brand-blue);">${esc(r.material)}</strong>
                    ${r.umcNo ? `<span style="font-size:9.5px;color:#059669;font-weight:700;margin-left:5px;">UMC: ${esc(r.umcNo)}</span>` : ''}
                    <div style="font-size:10px;color:var(--text-secondary);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.description)}</div>
                  </td>
                  <td style="font-size:10px;">${esc(r.subCat)}</td>
                  <td style="font-size:10px;"><strong>${esc(r.primaryDriver)}</strong><div style="color:var(--text-muted);">${esc(r.slabsTxt)}</div></td>
                  <td class="num">${r.avgHmr > 0 ? `${fmtNum(Math.round(r.avgHmr))}h` : '—'}</td>
                  <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
                  <td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td>
                  <td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td>
                  <td class="num"><strong style="color:${r.netOrder > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.netOrder)}</strong> (${fmtCur(r.estOrderCost)})</td>
                  <td><span class="badge ${actCls}" style="font-size:9px;">${esc(r.action)}</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    // Render compact Machine Bar Chart inside Category Modal (after layout)
    requestAnimationFrame(() => {
      const mcCanvas = document.getElementById('chartAbpCatMc');
      if (mcCanvas && window.Chart) {
        if (abpState.charts.catMc) {
          try { abpState.charts.catMc.destroy(); } catch (_) {}
          abpState.charts.catMc = null;
        }
        const topMcs = mcList.slice(0, 12);
        abpState.charts.catMc = new Chart(mcCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels: topMcs.map(m => m.mc),
            datasets: [{ label: catDisplayName(mode), data: topMcs.map(m => Math.round(m.spend)), backgroundColor: mode === 'GET' ? 'rgba(239, 68, 68, 0.82)' : (mode === 'NON-Cap Consumption' ? 'rgba(245, 158, 11, 0.85)' : 'rgba(29, 111, 242, 0.85)'), borderRadius: 4 }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmtCur(c.raw) } } },
            scales: { x: { grid: { display: false }, ticks: { font: { size: 9.5, weight: 700 } } }, y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 9.5 } } } }
          }
        });
      }
    });

    bodyEl.querySelectorAll('tr[data-catmc]').forEach(tr => tr.addEventListener('click', () => {
      const mc = tr.getAttribute('data-catmc');
      abpState.catModalMc = abpState.catModalMc === mc ? 'ALL' : mc;
      renderCategoryModal();
    }));
    bodyEl.querySelectorAll('tr[data-catslab]').forEach(tr => tr.addEventListener('click', () => {
      const sl = tr.getAttribute('data-catslab');
      abpState.catModalSlab = abpState.catModalSlab === sl ? 'ALL' : sl;
      renderCategoryModal();
    }));
    bodyEl.querySelector('#clrCatMc')?.addEventListener('click', () => { abpState.catModalMc = 'ALL'; renderCategoryModal(); });
    bodyEl.querySelector('#clrCatSlab')?.addEventListener('click', () => { abpState.catModalSlab = 'ALL'; renderCategoryModal(); });
    bodyEl.querySelectorAll('tr[data-catmat]').forEach(tr => tr.addEventListener('click', () => openMaterialModal(tr.getAttribute('data-catmat'))));
  }

  // ==========================================================================
  // POP-UP 7: INTERACTIVE GRAPH BAR DRILL-DOWN (YEAR / SLAB / FLEET — HIST OR PROJ)
  // ==========================================================================
  function openPeriodModal(ctx) {
    navigateModal({ type: 'period', ctx, catFilter: 'ALL' });
  }

  function renderPeriodModal() {
    const ctx = abpState.periodModalCtx;
    const res = abpState.lastRes || computeAbpEngine();
    if (!ctx) return;

    const isProjected = ctx.kind.startsWith('projected_');
    const catFilter = abpState.periodModalCat;
    const eyeEl = document.getElementById('abpPerModalEyebrow');
    const titleEl = document.getElementById('abpPerModalTitle');
    const bodyEl = document.getElementById('abpPerModalBody');
    if (!bodyEl) return;

    if (eyeEl) {
      eyeEl.innerHTML = isProjected
        ? `<i class="fa-solid fa-wand-magic-sparkles"></i> Projected Plan Breakdown — Machine, Slab &amp; Material VMI`
        : `<i class="fa-solid fa-clock-rotate-left"></i> Historical Actual vs. Engine Match — Machine &amp; Material Breakdown`;
    }
    if (titleEl) titleEl.textContent = `${ctx.label} — Full Consumption & VMI Drill-Down`;

    if (isProjected) {
      // Optionally scope to single fleet if clicked on Fleet Split bar
      const eqFilter = ctx.kind === 'projected_fleet' ? ctx.key : null;
      const plans = eqFilter ? res.activePlans.filter(p => p.u.equipment === eqFilter) : res.activePlans;
      const mcSet = new Set(plans.map(p => p.u.mc));
      const allItems = (res.allBomItems || []).filter(r => !eqFilter || r.targetUnitsList.some(mc => mcSet.has(mc)));
      const shownItems = allItems.filter(r => matchSpendCategory(r.spendCat, catFilter));

      const fund = plans.reduce((s, p) => s + p.projFund, 0);
      const fmc = allItems.filter(r => r.spendCat === 'Cap Consumption').reduce((s, r) => s + r.totalPlannedVal, 0);
      const nonCap = allItems.filter(r => r.spendCat === 'NON-Cap Consumption').reduce((s, r) => s + r.totalPlannedVal, 0);
      const getSp = allItems.filter(r => r.spendCat === 'GET').reduce((s, r) => s + r.totalPlannedVal, 0);
      const shownSpend = shownItems.reduce((s, r) => s + r.totalPlannedVal, 0);
      const shownOrderNow = shownItems.filter(r => r.action === 'ORDER NOW').length;
      const shownOrderCost = shownItems.reduce((s, r) => s + r.estOrderCost, 0);

      // Projected Slab Breakdown
      const slabMap = {};
      shownItems.forEach(item => {
        const totRaw = item.rawQtyTotal || 1;
        Object.entries(item.bySlab || {}).forEach(([sl, rq]) => {
          if (!slabMap[sl]) slabMap[sl] = { slab: sl, fmc: 0, nonCap: 0, get: 0, total: 0, parts: 0, orderNow: 0 };
          const sh = rq / totRaw;
          const v = item.totalPlannedVal * sh;
          if (item.spendCat === 'Cap Consumption') slabMap[sl].fmc += v;
          else if (item.spendCat === 'GET') slabMap[sl].get += v;
          else slabMap[sl].nonCap += v;
          slabMap[sl].total += v;
          slabMap[sl].parts += 1;
          if (item.action === 'ORDER NOW') slabMap[sl].orderNow += 1;
        });
      });
      const slabs = Object.values(slabMap).sort((a, b) => slabNum(a.slab) - slabNum(b.slab));

      bodyEl.innerHTML = `
        <div class="abp-modal-kpi-strip">
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">Projected CAP Fund</div><div class="abp-modal-kpi-val" style="color:#059669;">${fmtCur(fund)}</div><div class="abp-modal-kpi-sub">${plans.length} Active Units</div></div>
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">FMC (CAP) Spend</div><div class="abp-modal-kpi-val" style="color:var(--brand-blue);">${fmtCur(fmc)}</div><div class="abp-modal-kpi-sub">${fund > 0 ? ((fmc / fund) * 100).toFixed(1) : '0.0'}% CAP Util.</div></div>
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">Non-Cap &amp; GET</div><div class="abp-modal-kpi-val">${fmtCur(nonCap + getSp)}</div><div class="abp-modal-kpi-sub">Non-Cap ${fmtCur(nonCap)} • GET ${fmtCur(getSp)}</div></div>
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">Selected View BOM</div><div class="abp-modal-kpi-val" style="color:#dc2626;">${fmtNum(shownOrderNow)} ORDER NOW</div><div class="abp-modal-kpi-sub">${fmtNum(shownItems.length)} Parts (${fmtCur(shownSpend)}) • Order ${fmtCur(shownOrderCost)}</div></div>
        </div>

        <div class="grid-2" style="margin-bottom:12px;">
          <div class="table-box" style="max-height:220px; overflow:auto;">
            <table class="clean-table pl-compact-table">
              <thead><tr><th>Machine &amp; Fleet</th><th>Slab Split</th><th class="num">CAP Fund</th><th class="num">FMC</th><th class="num">Non-Cap+GET</th></tr></thead>
              <tbody>
                ${plans.map(p => `
                  <tr class="clickable" data-permc="${esc(p.u.mc)}">
                    <td><strong>${esc(p.u.mc)}</strong> <span style="font-size:10px;color:var(--text-muted);">${esc(p.u.equipment)}</span></td>
                    <td style="font-size:10px;">${p.segments.map(s => `${s.slab}:${fmtNum(s.hrs)}h`).join(' + ')}</td>
                    <td class="num" style="color:#059669;">${fmtCur(p.projFund)}</td>
                    <td class="num" style="color:var(--brand-blue);"><strong>${fmtCur(p.projFmc)}</strong></td>
                    <td class="num">${fmtCur(p.projNonCap + p.projGet)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="table-box" style="max-height:220px; overflow:auto;">
            <table class="clean-table pl-compact-table">
              <thead><tr><th>Projected Slab</th><th class="num">FMC</th><th class="num">Non-Cap</th><th class="num">GET</th><th class="num">Parts</th><th class="num">ORDER NOW</th></tr></thead>
              <tbody>
                ${slabs.map(s => `
                  <tr>
                    <td><span class="badge badge-blue" style="font-size:10px;">${esc(s.slab)}</span></td>
                    <td class="num">${fmtCur(s.fmc)}</td>
                    <td class="num">${fmtCur(s.nonCap)}</td>
                    <td class="num">${fmtCur(s.get)}</td>
                    <td class="num">${fmtNum(s.parts)}</td>
                    <td class="num"><span class="badge ${s.orderNow > 0 ? 'badge-red' : 'badge-green'}" style="font-size:9px;">${s.orderNow}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div style="font-size:12.5px; font-weight:800; margin-bottom:6px;">Projected Materials to be Consumed &amp; VMI Status (${fmtNum(shownItems.length)} Parts)</div>
        <div class="table-box" style="max-height:270px; overflow:auto;">
          <table class="clean-table pl-compact-table">
            <thead><tr><th>Part No. / SAP UMC</th><th>Type</th><th>Driver &amp; Slabs</th><th class="num">Exact HMR</th><th class="num">ABP Qty</th><th class="num">ABP Spend</th><th class="num">VMI</th><th class="num">Net Order</th><th>VMI Action</th></tr></thead>
            <tbody>
              ${shownItems.slice(0, 120).map(r => {
                const actCls = r.action === 'ORDER NOW' ? 'pl-act-order' : (r.action === 'VERIFY STOCK' ? 'pl-act-verify' : 'badge-green');
                return `
                  <tr class="clickable" data-permat="${esc(r.material)}">
                    <td>
                      <strong style="color:var(--brand-blue);">${esc(r.material)}</strong>
                      ${r.umcNo ? `<span style="font-size:9.5px;color:#059669;font-weight:700;margin-left:5px;">UMC: ${esc(r.umcNo)}</span>` : ''}
                      <div style="font-size:10px;color:var(--text-secondary);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.description)}</div>
                    </td>
                    <td><span class="badge badge-neutral" style="font-size:9px;">${r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'NON-CAP')}</span></td>
                    <td style="font-size:10px;"><strong>${esc(r.primaryDriver)}</strong> • ${esc(r.slabsTxt)}</td>
                    <td class="num">${r.avgHmr > 0 ? `${fmtNum(Math.round(r.avgHmr))}h` : '—'}</td>
                    <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
                    <td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td>
                    <td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td>
                    <td class="num"><strong style="color:${r.netOrder > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.netOrder)}</strong> (${fmtCur(r.estOrderCost)})</td>
                    <td><span class="badge ${actCls}" style="font-size:9px;">${esc(r.action)}</span></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
      bodyEl.querySelectorAll('tr[data-permc]').forEach(tr => tr.addEventListener('click', () => openMachineModal(tr.getAttribute('data-permc'))));
      bodyEl.querySelectorAll('tr[data-permat]').forEach(tr => tr.addEventListener('click', () => openMaterialModal(tr.getAttribute('data-permat'))));
      return;
    }

    // HISTORICAL BAR CLICKED (YEAR 1–12 or SLAB 1–9)
    const isYr = ctx.kind === 'hist_year';
    const btRow = (isYr ? res.yearlyHistory : res.slabHistory).find(r => r.key === ctx.key);
    const mcSet = new Set(res.targetFleet.map(u => u.mc));
    const data = getData();
    const model = getCalibratedModel();
    const ywRows = (data.yearwiseCapValue || []).filter(r => mcSet.has(r.mc) && (isYr ? r.year === ctx.key : r.slab === ctx.key));
    const ccRows = (data.capConsumption || []).filter(r => mcSet.has(r.mc) && (isYr ? r.year === ctx.key : r.slab === ctx.key) && matchSpendCategory(r.category, catFilter));

    // Historical Machine Breakdown
    const mcAgg = {};
    ywRows.forEach(r => {
      if (!mcAgg[r.mc]) mcAgg[r.mc] = { mc: r.mc, eq: r.equipment, hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0 };
      mcAgg[r.mc].hrs += Number(r.run_hrs) || 0;
      mcAgg[r.mc].fund += Number(r.cap_value) || 0;
    });
    ccRows.forEach(r => {
      if (!mcAgg[r.mc]) mcAgg[r.mc] = { mc: r.mc, eq: r.equipment, hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0 };
      const v = Number(r.total_consumption) || 0;
      if (r.category === 'Cap Consumption') mcAgg[r.mc].fmc += v;
      else if (r.category === 'GET') mcAgg[r.mc].get += v;
      else mcAgg[r.mc].nonCap += v;
    });
    const mcRows = Object.values(mcAgg).sort((a, b) => (b.fmc + b.nonCap + b.get) - (a.fmc + a.nonCap + a.get));

    // Historical Material Breakdown
    const matAgg = {};
    ccRows.forEach(r => {
      const k = r.material || 'UNKNOWN';
      if (!matAgg[k]) matAgg[k] = { material: k, umcNo: r.umc_no || '', desc: r.description || k, cat: r.category, subCat: r.sub_category || '', qty: 0, spend: 0, mcs: new Set() };
      const g = matAgg[k];
      if (!g.umcNo && r.umc_no) g.umcNo = r.umc_no;
      g.qty += Number(r.qty) || 0;
      g.spend += Number(r.total_consumption) || 0;
      if (r.mc) g.mcs.add(r.mc);
    });
    const matRows = Object.values(matAgg).sort((a, b) => b.spend - a.spend);

    bodyEl.innerHTML = `
      ${btRow ? `
        <div class="abp-modal-kpi-strip">
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">CAP Fund (Act vs Eng)</div><div class="abp-modal-kpi-val" style="color:#059669;">${fmtCur(btRow.actFund)}</div><div class="abp-modal-kpi-sub">Eng ${fmtCur(btRow.predFund)} • <strong>${btRow.fundAcc.toFixed(1)}%</strong> match</div></div>
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">FMC Spend (Act vs Eng)</div><div class="abp-modal-kpi-val" style="color:var(--brand-blue);">${fmtCur(btRow.actFmc)}</div><div class="abp-modal-kpi-sub">Eng ${fmtCur(btRow.predFmc)} • <strong>${btRow.spendAcc.toFixed(1)}%</strong> match</div></div>
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">Non-Cap (Act vs Eng)</div><div class="abp-modal-kpi-val">${fmtCur(btRow.actNonCap)}</div><div class="abp-modal-kpi-sub">Eng ${fmtCur(btRow.predNonCap)} • <strong>${btRow.nonCapAcc.toFixed(1)}%</strong> match</div></div>
          <div class="abp-modal-kpi"><div class="abp-modal-kpi-lbl">GET Spend (Act vs Eng)</div><div class="abp-modal-kpi-val">${fmtCur(btRow.actGet)}</div><div class="abp-modal-kpi-sub">Eng ${fmtCur(btRow.predGet)} • <strong>${btRow.getAcc.toFixed(1)}%</strong> match</div></div>
        </div>
      ` : ''}

      <div style="font-size:12.5px; font-weight:800; margin-bottom:6px;">Machine-Wise Actual Consumption in ${esc(ctx.label)} (${mcRows.length} Units)</div>
      <div class="table-box" style="max-height:200px; overflow:auto; margin-bottom:12px;">
        <table class="clean-table pl-compact-table">
          <thead><tr><th>Machine</th><th>Equipment</th><th class="num">Run Hrs</th><th class="num">CAP Fund</th><th class="num">FMC</th><th class="num">Non-Cap</th><th class="num">GET</th></tr></thead>
          <tbody>
            ${mcRows.map(m => `
              <tr>
                <td><strong>${esc(m.mc)}</strong></td>
                <td>${esc(m.eq)}</td>
                <td class="num">${fmtNum(m.hrs)}</td>
                <td class="num" style="color:#059669;">${fmtCur(m.fund)}</td>
                <td class="num" style="color:var(--brand-blue);"><strong>${fmtCur(m.fmc)}</strong></td>
                <td class="num">${fmtCur(m.nonCap)}</td>
                <td class="num">${fmtCur(m.get)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>

      <div style="font-size:12.5px; font-weight:800; margin-bottom:6px;">Materials Consumed in ${esc(ctx.label)} (${fmtNum(matRows.length)} Unique Materials)</div>
      <div class="table-box" style="max-height:260px; overflow:auto;">
        <table class="clean-table pl-compact-table">
          <thead><tr><th>Part No. / SAP UMC</th><th>Type / Sub-Cat</th><th>Machines</th><th class="num">Qty</th><th class="num">Actual Spend</th><th class="num">Live VMI Avail.</th></tr></thead>
          <tbody>
            ${matRows.slice(0, 100).map(m => {
              const vmi = model.vmiMap[m.material];
              return `
                <tr>
                  <td>
                    <strong style="color:var(--brand-blue);">${esc(m.material)}</strong>
                    ${m.umcNo ? `<span style="font-size:9.5px;color:#059669;font-weight:700;margin-left:5px;">UMC: ${esc(m.umcNo)}</span>` : ''}
                    <div style="font-size:10px;color:var(--text-secondary);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.desc)}</div>
                  </td>
                  <td style="font-size:10px;"><strong>${m.cat === 'Cap Consumption' ? 'CAP' : (m.cat === 'GET' ? 'GET' : 'NON-CAP')}</strong> • ${esc(m.subCat)}</td>
                  <td style="font-size:10px;">${Array.from(m.mcs).slice(0, 4).join(', ')}${m.mcs.size > 4 ? ` +${m.mcs.size - 4}` : ''}</td>
                  <td class="num"><strong>${fmtNum(m.qty)}</strong></td>
                  <td class="num"><strong>${fmtCur(m.spend)}</strong></td>
                  <td class="num">${vmi !== undefined ? `<strong>${fmtNum(vmi)}</strong>` : '<span style="color:var(--text-muted);">Unmapped</span>'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // ==========================================================================
  // UPGRADED POP-UP 3: ALL-CATEGORY HISTORICAL MATCH + FUTURE ASSUMPTIONS
  // ==========================================================================
  function renderAbpBacktestTab(res) {
    const paneHist = document.getElementById('abpValPaneHistory');
    const paneAssump = document.getElementById('abpValPaneAssumptions');
    if (paneHist) paneHist.style.display = abpState.valTab === 'history' ? 'block' : 'none';
    if (paneAssump) paneAssump.style.display = abpState.valTab === 'assumptions' ? 'block' : 'none';

    if (abpState.valTab === 'assumptions') {
      renderFutureAssumptions(res);
      return;
    }

    const rows = abpState.btMode === 'slab' ? res.slabHistory : res.yearlyHistory;
    const cat = abpState.btCat || 'cap_fmc';

    const summaryEl = document.getElementById('abpBacktestSummary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="ml-mf-stat-chip">CAP Fund: <strong style="color:#059669;">${res.overallFundMatchPct.toFixed(2)}%</strong></span>
        <span class="ml-mf-stat-chip">FMC Spend: <strong style="color:var(--brand-blue);">${res.overallSpendMatchPct.toFixed(2)}%</strong></span>
        <span class="ml-mf-stat-chip">Non-Cap: <strong style="color:#d97706;">${res.overallNonCapMatchPct.toFixed(2)}%</strong></span>
        <span class="ml-mf-stat-chip">GET Spend: <strong style="color:#dc2626;">${res.overallGetMatchPct.toFixed(2)}%</strong></span>
        <span class="ml-mf-stat-chip">All-Category Total: <strong style="color:#7c3aed;">${res.overallTotalMatchPct.toFixed(2)}%</strong></span>
      `;
    }

    const canvas = document.getElementById('chartAbpBacktest');
    if (canvas && window.Chart) {
      if (abpState.charts.backtest) abpState.charts.backtest.destroy();
      let datasets = [];
      if (cat === 'non_cap') {
        datasets = [
          { label: 'Actual Non-Cap Spend', data: rows.map(r => Math.round(r.actNonCap)), backgroundColor: 'rgba(245, 158, 11, 0.85)', borderRadius: 4 },
          { label: 'Engine Pred. Non-Cap', data: rows.map(r => Math.round(r.predNonCap)), backgroundColor: 'rgba(217, 119, 6, 0.35)', borderColor: '#d97706', borderWidth: 1.8, borderRadius: 4 }
        ];
      } else if (cat === 'get') {
        datasets = [
          { label: 'Actual GET Spend', data: rows.map(r => Math.round(r.actGet)), backgroundColor: 'rgba(239, 68, 68, 0.85)', borderRadius: 4 },
          { label: 'Engine Pred. GET', data: rows.map(r => Math.round(r.predGet)), backgroundColor: 'rgba(220, 38, 38, 0.35)', borderColor: '#dc2626', borderWidth: 1.8, borderRadius: 4 }
        ];
      } else if (cat === 'all_spend') {
        datasets = [
          { label: 'Actual Total Spend (All)', data: rows.map(r => Math.round(r.actTotal)), backgroundColor: 'rgba(124, 58, 237, 0.82)', borderRadius: 4 },
          { label: 'Engine Pred. Total (All)', data: rows.map(r => Math.round(r.predTotal)), backgroundColor: 'rgba(29, 111, 242, 0.42)', borderColor: '#1d6ff2', borderWidth: 1.8, borderRadius: 4 },
          { label: 'Actual CAP Fund', data: rows.map(r => Math.round(r.actFund)), type: 'line', borderColor: '#059669', borderDash: [5, 4], borderWidth: 2, pointRadius: 3, fill: false }
        ];
      } else {
        datasets = [
          { label: 'Actual CAP Fund', data: rows.map(r => Math.round(r.actFund)), backgroundColor: 'rgba(16, 185, 129, 0.80)', borderRadius: 4 },
          { label: 'Engine Formula CAP Fund', data: rows.map(r => Math.round(r.predFund)), backgroundColor: 'rgba(5, 150, 105, 0.40)', borderColor: '#059669', borderWidth: 1.5, borderRadius: 4 },
          { label: 'Actual FMC Spend', data: rows.map(r => Math.round(r.actFmc)), backgroundColor: 'rgba(29, 111, 242, 0.82)', borderRadius: 4 },
          { label: 'Engine Predicted FMC', data: rows.map(r => Math.round(r.predFmc)), backgroundColor: 'rgba(245, 158, 11, 0.72)', borderRadius: 4 }
        ];
      }

      abpState.charts.backtest = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: { labels: rows.map(r => r.key), datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: { callbacks: { label: c => `${c.dataset.label}: ${fmtCur(c.raw)}` } }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });
    }

    const thead = document.getElementById('theadAbpBacktest');
    const tbody = document.getElementById('tbodyAbpBacktest');
    const tfoot = document.getElementById('tfootAbpBacktest');
    const badgeCls = (v) => v >= 90 ? 'badge-green' : (v >= 75 ? 'pl-act-verify' : 'badge-red');

    if (cat === 'non_cap' || cat === 'get') {
      const isGet = cat === 'get';
      const lbl = isGet ? 'GET' : 'Non-Cap';
      if (thead) thead.innerHTML = `<tr><th>Period</th><th class="num">Run Hrs</th><th class="num">Act. ${lbl}</th><th class="num">Eng. ${lbl}</th><th class="num">Variance</th><th class="num">${lbl} Match</th></tr>`;
      if (tbody) {
        tbody.innerHTML = rows.map(r => {
          const act = isGet ? r.actGet : r.actNonCap;
          const pred = isGet ? r.predGet : r.predNonCap;
          const acc = isGet ? r.getAcc : r.nonCapAcc;
          return `
            <tr>
              <td><strong>${esc(r.key)}</strong></td>
              <td class="num">${fmtNum(r.runHrs)}</td>
              <td class="num">${fmtCur(act)}</td>
              <td class="num"><strong>${fmtCur(pred)}</strong></td>
              <td class="num">${fmtCur(act - pred)}</td>
              <td class="num"><span class="badge ${badgeCls(acc)}" style="font-size:9.5px;">${acc.toFixed(1)}%</span></td>
            </tr>`;
        }).join('');
      }
      if (tfoot) {
        const tH = rows.reduce((s, r) => s + r.runHrs, 0);
        const tA = rows.reduce((s, r) => s + (isGet ? r.actGet : r.actNonCap), 0);
        const tP = rows.reduce((s, r) => s + (isGet ? r.predGet : r.predNonCap), 0);
        const ov = isGet ? res.overallGetMatchPct : res.overallNonCapMatchPct;
        tfoot.innerHTML = `<tr><td><strong>Total</strong></td><td class="num"><strong>${fmtNum(tH)}</strong></td><td class="num"><strong>${fmtCur(tA)}</strong></td><td class="num"><strong>${fmtCur(tP)}</strong></td><td class="num"><strong>${fmtCur(tA - tP)}</strong></td><td class="num"><span class="badge badge-blue">${ov.toFixed(1)}%</span></td></tr>`;
      }
    } else if (cat === 'all_spend') {
      if (thead) thead.innerHTML = `<tr><th>Period</th><th class="num">Act. FMC</th><th class="num">Act. Non-Cap</th><th class="num">Act. GET</th><th class="num">Act. Total</th><th class="num">Eng. Total</th><th class="num">Total Match</th></tr>`;
      if (tbody) {
        tbody.innerHTML = rows.map(r => `
          <tr>
            <td><strong>${esc(r.key)}</strong></td>
            <td class="num">${fmtCur(r.actFmc)}</td>
            <td class="num">${fmtCur(r.actNonCap)}</td>
            <td class="num">${fmtCur(r.actGet)}</td>
            <td class="num"><strong>${fmtCur(r.actTotal)}</strong></td>
            <td class="num"><strong>${fmtCur(r.predTotal)}</strong></td>
            <td class="num"><span class="badge ${badgeCls(r.totalAcc)}" style="font-size:9.5px;">${r.totalAcc.toFixed(1)}%</span></td>
          </tr>`).join('');
      }
      if (tfoot) {
        const tF = rows.reduce((s, r) => s + r.actFmc, 0);
        const tN = rows.reduce((s, r) => s + r.actNonCap, 0);
        const tG = rows.reduce((s, r) => s + r.actGet, 0);
        const tAT = rows.reduce((s, r) => s + r.actTotal, 0);
        const tPT = rows.reduce((s, r) => s + r.predTotal, 0);
        tfoot.innerHTML = `<tr><td><strong>Total</strong></td><td class="num"><strong>${fmtCur(tF)}</strong></td><td class="num"><strong>${fmtCur(tN)}</strong></td><td class="num"><strong>${fmtCur(tG)}</strong></td><td class="num"><strong>${fmtCur(tAT)}</strong></td><td class="num"><strong>${fmtCur(tPT)}</strong></td><td class="num"><span class="badge badge-green">${res.overallTotalMatchPct.toFixed(1)}%</span></td></tr>`;
      }
    } else {
      if (thead) thead.innerHTML = `<tr><th>Period</th><th class="num">Run Hrs</th><th class="num">Act. Fund</th><th class="num">Eng. Fund</th><th class="num">Fund Match</th><th class="num">Act. FMC</th><th class="num">Eng. FMC</th><th class="num">FMC Match</th></tr>`;
      if (tbody) {
        tbody.innerHTML = rows.map(r => `
          <tr>
            <td><strong>${esc(r.key)}</strong></td>
            <td class="num">${fmtNum(r.runHrs)}</td>
            <td class="num">${fmtCur(r.actFund)}</td>
            <td class="num"><strong>${fmtCur(r.predFund)}</strong></td>
            <td class="num"><span class="badge ${badgeCls(r.fundAcc)}" style="font-size:9.5px;">${r.fundAcc.toFixed(1)}%</span></td>
            <td class="num">${fmtCur(r.actFmc)}</td>
            <td class="num"><strong>${fmtCur(r.predFmc)}</strong></td>
            <td class="num"><span class="badge ${badgeCls(r.spendAcc)}" style="font-size:9.5px;">${r.spendAcc.toFixed(1)}%</span></td>
          </tr>`).join('');
      }
      if (tfoot) {
        const tHrs = rows.reduce((s, r) => s + r.runHrs, 0);
        const tAF = rows.reduce((s, r) => s + r.actFund, 0);
        const tPF = rows.reduce((s, r) => s + r.predFund, 0);
        const tAC = rows.reduce((s, r) => s + r.actFmc, 0);
        const tPC = rows.reduce((s, r) => s + r.predFmc, 0);
        tfoot.innerHTML = `
          <tr>
            <td><strong>Total</strong></td>
            <td class="num"><strong>${fmtNum(tHrs)}</strong></td>
            <td class="num"><strong>${fmtCur(tAF)}</strong></td>
            <td class="num"><strong>${fmtCur(tPF)}</strong></td>
            <td class="num"><span class="badge badge-green">${res.overallFundMatchPct.toFixed(1)}%</span></td>
            <td class="num"><strong>${fmtCur(tAC)}</strong></td>
            <td class="num"><strong>${fmtCur(tPC)}</strong></td>
            <td class="num"><span class="badge badge-blue">${res.overallSpendMatchPct.toFixed(1)}%</span></td>
          </tr>`;
      }
    }
  }

  function renderFutureAssumptions(res) {
    const banner = document.getElementById('abpAssumpBanner');
    if (banner) {
      banner.innerHTML = `
        <span class="ml-mf-stat-chip">Horizon: <strong>${esc(getHorizonLabel())}</strong></span>
        <span class="ml-mf-stat-chip">Model: <strong>${esc(getModeLabel())}</strong></span>
        <span class="ml-mf-stat-chip">Run-Hours Pace: <strong style="color:var(--brand-blue);">${abpState.runHrsPct}%</strong></span>
        <span class="ml-mf-stat-chip">USD Parity FX: <strong style="color:#059669;">${abpState.fxPct}%</strong> (Old 2.09× • New 1.16×)</span>
        <span class="ml-mf-stat-chip">Retired Unit: <strong>60243 Excluded</strong></span>
      `;
    }

    const fBody = document.getElementById('tbodyAbpFleetAssump');
    if (fBody) {
      fBody.innerHTML = res.fleetSummary.map(f => {
        const eqPlans = res.activePlans.filter(p => p.u.equipment === f.equipment);
        const avgPace = eqPlans.length ? eqPlans.reduce((s, p) => s + (p.baseAnnual || 0), 0) / eqPlans.length : 0;
        const avgRate = eqPlans.length ? eqPlans.reduce((s, p) => s + (p.avgCostHr || 0), 0) / eqPlans.length : 0;
        const avgBurn = eqPlans.length ? (eqPlans.reduce((s, p) => s + (p.avgBurnRatio || 0), 0) / eqPlans.length) * 100 : 0;
        const avgNC = eqPlans.length ? eqPlans.reduce((s, p) => s + (p.avgNonCapPerHr || 0), 0) / eqPlans.length : 0;
        const avgG = eqPlans.length ? eqPlans.reduce((s, p) => s + (p.avgGetPerHr || 0), 0) / eqPlans.length : 0;
        const domNext = eqPlans.length ? Object.entries(eqPlans.reduce((a, p) => { a[p.nextSlab] = (a[p.nextSlab] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1])[0][0] : '—';
        return `
          <tr>
            <td><strong>${esc(f.equipment)}</strong></td>
            <td class="num">${f.activeUnits}</td>
            <td class="num">${fmtNum(Math.round(avgPace))} h</td>
            <td class="num">₹${fmtNum(Math.round(avgRate))}</td>
            <td class="num"><span class="badge badge-blue" style="font-size:9.5px;">${avgBurn.toFixed(1)}%</span></td>
            <td class="num">₹${fmtNum(Math.round(avgNC))}</td>
            <td class="num">₹${fmtNum(Math.round(avgG))}</td>
            <td><span class="badge badge-neutral" style="font-size:9.5px;">${esc(domNext)}</span></td>
          </tr>`;
      }).join('');
    }

    const mBody = document.getElementById('tbodyAbpMachineAssump');
    if (mBody) {
      mBody.innerHTML = res.machinePlans.map(p => `
        <tr class="${p.isRetired ? 'pl-row-retired' : ''}">
          <td><strong>${esc(p.u.mc)}</strong> <span style="font-size:10px;color:var(--text-muted);">${esc(p.u.equipment)}</span></td>
          <td><span class="badge ${p.u.fleet_cohort === 'New Fleet' ? 'badge-green' : 'badge-neutral'}" style="font-size:9px;">${p.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</span></td>
          <td class="num">${fmtNum(Math.round(p.baseAnnual || 0))}</td>
          <td class="num"><strong>${fmtNum(Math.round(p.projHrs || 0))}</strong></td>
          <td style="font-size:10px;">${p.isRetired ? 'Excluded (Retired Jul 2017)' : p.segments.map(s => `${s.slab}: ${fmtNum(s.hrs)}h`).join(' + ')}</td>
          <td class="num">${(p.effParity || 0).toFixed(2)}×</td>
          <td class="num">₹${fmtNum(Math.round(p.avgCostHr || 0))}</td>
          <td class="num">${((p.avgBurnRatio || 0) * 100).toFixed(1)}%</td>
          <td class="num">₹${fmtNum(Math.round(p.avgNonCapPerHr || 0))}</td>
          <td class="num">₹${fmtNum(Math.round(p.avgGetPerHr || 0))}</td>
        </tr>`).join('');
    }
  }

  function initControlsOnce() {
    if (abpState.initialized) return;
    abpState.initialized = true;

    // Right chart toggle (Slab Trend vs Fleet Split)
    document.querySelectorAll('#abpRightChartToggle .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.rightChartMode = btn.getAttribute('data-abprchart') || 'slab';
        document.querySelectorAll('#abpRightChartToggle .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        render();
      });
    });

    // Quick VMI Action Pills
    document.querySelectorAll('#abpActionPills .abp-act-pill').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.procAction = btn.getAttribute('data-abpact') || 'ALL';
        render();
      });
    });

    // Core filters
    document.getElementById('abpHorizonFilter')?.addEventListener('change', (e) => { abpState.horizon = e.target.value; render(); });
    document.getElementById('abpCohortFilter')?.addEventListener('change', (e) => { abpState.cohort = e.target.value; abpState.mc = 'ALL'; render(); });
    document.getElementById('abpMcFilter')?.addEventListener('change', (e) => { abpState.mc = e.target.value; render(); });
    document.getElementById('abpBurnMode')?.addEventListener('change', (e) => { abpState.burnMode = e.target.value; render(); });

    // What-If Sliders (live-update main canvas behind modal)
    document.getElementById('abpRunHrsPct')?.addEventListener('input', (e) => {
      abpState.runHrsPct = Number(e.target.value) || 100;
      const lbl = document.getElementById('abpRunHrsPctLbl');
      if (lbl) lbl.textContent = `${abpState.runHrsPct}%`;
      render();
    });
    document.getElementById('abpFxPct')?.addEventListener('input', (e) => {
      abpState.fxPct = Number(e.target.value) || 100;
      const lbl = document.getElementById('abpFxPctLbl');
      if (lbl) lbl.textContent = `${abpState.fxPct}%`;
      render();
    });
    document.getElementById('btnResetWhatIfSliders')?.addEventListener('click', () => {
      abpState.runHrsPct = 100;
      abpState.fxPct = 100;
      const rEl = document.getElementById('abpRunHrsPct'); if (rEl) rEl.value = 100;
      const fEl = document.getElementById('abpFxPct'); if (fEl) fEl.value = 100;
      const l1 = document.getElementById('abpRunHrsPctLbl'); if (l1) l1.textContent = '100%';
      const l2 = document.getElementById('abpFxPctLbl'); if (l2) l2.textContent = '100%';
      render();
    });

    // Reset all ABP Studio controls
    document.getElementById('btnResetAbp')?.addEventListener('click', () => {
      abpState.horizon = '12m_abp';
      abpState.fleet = 'ALL';
      abpState.cohort = 'ALL';
      abpState.mc = 'ALL';
      abpState.runHrsPct = 100;
      abpState.fxPct = 100;
      abpState.burnMode = 'bom_hybrid';
      abpState.procSpendCat = 'ALL';
      abpState.procSubCat = 'ALL';
      abpState.procDriver = 'ALL';
      abpState.procAction = 'ALL';
      abpState.procSearch = '';
      const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setV('abpHorizonFilter', '12m_abp');
      setV('abpCohortFilter', 'ALL');
      setV('abpMcFilter', 'ALL');
      setV('abpBurnMode', 'bom_hybrid');
      setV('abpRunHrsPct', 100);
      setV('abpFxPct', 100);
      setV('abpProcSpendCat', 'ALL');
      setV('abpProcSubCat', 'ALL');
      setV('abpProcDriver', 'ALL');
      setV('abpProcSearch', '');
      const l1 = document.getElementById('abpRunHrsPctLbl'); if (l1) l1.textContent = '100%';
      const l2 = document.getElementById('abpFxPctLbl'); if (l2) l2.textContent = '100%';
      render();
    });

    // Procurement inline filters
    document.getElementById('abpProcSpendCat')?.addEventListener('change', (e) => { abpState.procSpendCat = e.target.value; render(); });
    document.getElementById('abpProcSubCat')?.addEventListener('change', (e) => { abpState.procSubCat = e.target.value; render(); });
    document.getElementById('abpProcDriver')?.addEventListener('change', (e) => { abpState.procDriver = e.target.value; render(); });
    document.getElementById('abpProcSearch')?.addEventListener('input', (e) => { abpState.procSearch = e.target.value.trim(); render(); });

    // Pop-Up Triggers (all routed through unified modalNav stack!)
    document.getElementById('btnOpenAbpValidation')?.addEventListener('click', () => {
      navigateModal({ type: 'validation', valTab: abpState.valTab || 'history', btCat: abpState.btCat, btMode: abpState.btMode });
    });
    document.getElementById('btnOpenAbpWhatIf')?.addEventListener('click', () => navigateModal({ type: 'whatif' }));
    document.getElementById('abpLiveAssumptionChip')?.addEventListener('click', () => navigateModal({ type: 'whatif' }));
    document.getElementById('btnOpenAbpAiGen')?.addEventListener('click', openAiGenModal);

    // Backtest Year/Slab, Category & Future Assumptions toggles inside Validation Pop-Up
    document.querySelectorAll('#abpValViewTabs .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const vt = btn.getAttribute('data-abpvaltab') || 'history';
        navigateModal({ type: 'validation', valTab: vt, btCat: abpState.btCat, btMode: abpState.btMode }, { replace: true });
      });
    });
    document.querySelectorAll('#abpBtCatPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.btCat = btn.getAttribute('data-abpbtcat') || 'cap_fmc';
        document.querySelectorAll('#abpBtCatPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderAbpBacktestTab(abpState.lastRes || computeAbpEngine());
      });
    });
    document.querySelectorAll('#abpBacktestPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.btMode = btn.getAttribute('data-abpbt') || 'year';
        document.querySelectorAll('#abpBacktestPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderAbpBacktestTab(abpState.lastRes || computeAbpEngine());
      });
    });

    // Category Breakdown Modal switcher pills (update current modalNav entry cleanly)
    document.querySelectorAll('#abpCatModalPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const cm = btn.getAttribute('data-abpcatm') || 'Cap Consumption';
        navigateModal({ type: 'category', catMode: cm }, { replace: true });
      });
    });

    // Period / Graph Bar Drill-Down Modal category pills
    document.querySelectorAll('#abpPerCatPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.periodModalCat = btn.getAttribute('data-abppercat') || 'ALL';
        document.querySelectorAll('#abpPerCatPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderPeriodModal();
      });
    });

    // Machine Pop-Up Actions
    document.getElementById('btnAbpMcFocus')?.addEventListener('click', () => {
      if (abpState.activeModalMc) {
        abpState.mc = abpState.activeModalMc;
        closeAbpModal();
        render();
      }
    });
    document.getElementById('btnAbpMcExportExcel')?.addEventListener('click', () => {
      if (abpState.activeModalMc) {
        const mRes = computeSingleMachineRes(abpState.activeModalMc);
        exportAbpExcelWorkbook(mRes, `Machine_${abpState.activeModalMc}`, false);
      }
    });

    // Material Pop-Up Action -> Jump to Part Life Explorer
    document.getElementById('btnAbpMatOpenLife')?.addEventListener('click', () => {
      if (abpState.activeModalMat && window.KIM_PART_LIFE) {
        closeAbpModal();
        window.KIM_PART_LIFE.openMaterial(abpState.activeModalMat, 'forecast');
      }
    });

    // AI Realistic Plan Generator Actions
    document.getElementById('btnRunAbpAiGen')?.addEventListener('click', runAiRealisticPlanGenerator);
    document.getElementById('btnCopyAbpAiPlan')?.addEventListener('click', (e) => {
      if (!abpState.lastAiPlanText) return;
      navigator.clipboard?.writeText(abpState.lastAiPlanText);
      const b = e.currentTarget;
      b.innerHTML = `<i class="fa-solid fa-check"></i> Copied`;
      setTimeout(() => { b.innerHTML = `<i class="fa-regular fa-copy"></i> Copy Plan`; }, 1500);
    });
    document.getElementById('btnExportAbpWithAi')?.addEventListener('click', () => exportAbpExcelWorkbook(null, null, true));

    // Main Multi-Sheet Excel Export Button
    document.getElementById('btnExportAbpExcel')?.addEventListener('click', () => exportAbpExcelWorkbook(null, null, Boolean(abpState.lastAiPlanText)));

    // Modal Close Buttons, Backdrop Click & Keyboard Navigation (Esc, Alt+Left/Right, [ / ])
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => closeAbpModal());
    });
    document.querySelectorAll('.abp-modal-backdrop').forEach(bd => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) closeAbpModal();
      });
    });
    window.addEventListener('keydown', (e) => {
      if (modalNav.idx < 0) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      if (e.key === 'Escape') {
        closeAbpModal();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        modalNavBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        modalNavForward();
      } else if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
        if (e.key === '[') {
          const sib = getSiblingContext(modalNav.stack[modalNav.idx]);
          if (sib?.prev) navigateModal(sib.prev, { replace: true });
        } else if (e.key === ']') {
          const sib = getSiblingContext(modalNav.stack[modalNav.idx]);
          if (sib?.next) navigateModal(sib.next, { replace: true });
        }
      }
    });
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    abpState.currencyMode = dashState.currencyMode || 'M';
    abpState.darkMode = Boolean(dashState.darkMode);
    if (dashState.equipment !== abpState.fleet) {
      abpState.fleet = dashState.equipment || 'ALL';
      abpState.mc = 'ALL';
    }
    if (dashState.fleetCohort && dashState.fleetCohort !== abpState.cohort) {
      abpState.cohort = dashState.fleetCohort;
      const cEl = document.getElementById('abpCohortFilter');
      if (cEl) cEl.value = abpState.cohort;
    }
    if (dashState.mc && dashState.mc !== 'ALL') {
      abpState.mc = dashState.mc;
    }
    if (dashState.activeView === 'forecast' || dashState.activeView === 'all') {
      render();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(abpState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  function getCopilotAbpContext(scope = {}) {
    const snap = {
      fleet: abpState.fleet,
      cohort: abpState.cohort,
      mc: abpState.mc,
      horizon: abpState.horizon,
      burnMode: abpState.burnMode,
      runHrsPct: abpState.runHrsPct,
      fxPct: abpState.fxPct,
      procSpendCat: abpState.procSpendCat,
      procSubCat: abpState.procSubCat,
      procDriver: abpState.procDriver,
      procAction: abpState.procAction,
      procSearch: abpState.procSearch
    };
    try {
      abpState.fleet = scope.equipment && scope.equipment !== 'ALL' ? scope.equipment : 'ALL';
      abpState.cohort = scope.fleetCohort && scope.fleetCohort !== 'ALL' ? scope.fleetCohort : 'ALL';
      abpState.mc = scope.mc && scope.mc !== 'ALL' ? scope.mc : 'ALL';
      abpState.horizon = scope.horizon || '12m_abp';
      abpState.burnMode = scope.burnMode || 'bom_hybrid';
      abpState.runHrsPct = 100;
      abpState.fxPct = 100;
      abpState.procSpendCat = 'ALL';
      abpState.procSubCat = 'ALL';
      abpState.procDriver = 'ALL';
      abpState.procAction = 'ALL';
      abpState.procSearch = '';

      const res = computeAbpEngine();
      const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
      const utilPct = res.abpTotals.fund > 0 ? round2((res.abpTotals.fmc / res.abpTotals.fund) * 100) : 0;
      const sapCovered = res.procRows.filter(r => r.umcNo).length;

      return {
        horizon: abpState.horizon,
        model: '3-Pillar Life + Slab + Yearly Bottom-Up BOM (v2.0)',
        activeUnits: res.activePlans.length,
        projectedRunHrs: Math.round(res.abpTotals.hrs),
        predictedCapFund: round2(res.abpTotals.fund),
        predictedFmcSpend: round2(res.abpTotals.fmc),
        predictedFmcUtilPct: utilPct,
        predictedNonCap: round2(res.abpTotals.nonCap),
        predictedGet: round2(res.abpTotals.get),
        predictedTotalSpend: round2(res.abpTotals.total),
        projectedNetBalance: round2(res.abpTotals.net),
        backtestAccuracy: {
          capFundMatchPct: round2(res.overallFundMatchPct),
          fmcSpendMatchPct: round2(res.overallSpendMatchPct)
        },
        procurementSummary: {
          totalPlannedParts: res.procSummary.allProcCount,
          exactHmrLifeDrivenParts: res.procSummary.lifeDriverCount,
          orderNowDeficitParts: res.procSummary.allOrderNowCount,
          inStockParts: res.procSummary.allInStockCount,
          sapUmcCoveredParts: sapCovered,
          totalBomValue: round2(res.bomTotals.total),
          netOrderBudgetNeeded: round2(res.procSummary.allNetOrderCost)
        },
        topOrderNowParts: res.procRows
          .filter(r => r.action === 'ORDER NOW')
          .slice(0, 12)
          .map(r => ({
            partNo: r.material,
            sapUmc: r.umcNo || null,
            description: r.description,
            spendType: r.spendCat,
            subCat: r.subCat,
            driver: r.primaryDriver,
            slabs: r.slabsTxt,
            exactHmrLife: Math.round(r.avgHmr || 0),
            abpQty: r.plannedQty,
            abpSpend: round2(r.totalPlannedVal),
            vmiAvail: r.vmiAvail,
            netOrderQty: r.netOrder,
            netOrderCost: round2(r.estOrderCost),
            action: r.action
          })),
        topBomSpendParts: [...res.procRows]
          .sort((a, b) => b.totalPlannedVal - a.totalPlannedVal)
          .slice(0, 10)
          .map(r => ({
            partNo: r.material,
            sapUmc: r.umcNo || null,
            description: r.description,
            driver: r.primaryDriver,
            exactHmrLife: Math.round(r.avgHmr || 0),
            abpQty: r.plannedQty,
            abpSpend: round2(r.totalPlannedVal),
            vmiAvail: r.vmiAvail,
            netOrderQty: r.netOrder,
            action: r.action
          })),
        machineSchedule: res.machinePlans.map(p => ({
          mc: p.u.mc,
          custNo: p.u.cust_no,
          equipment: p.u.equipment,
          cohort: p.u.fleet_cohort,
          retired: p.u.mc === '60243',
          curSlab: p.curSlab,
          nextSlab: p.nextSlab,
          hrsToNext: Math.round(p.hrsToNext || 0),
          daysToNext: p.daysToNext,
          projHrs: Math.round(p.projHrs || 0),
          predCapFund: round2(p.projFund),
          predFmc: round2(p.projFmc),
          predNonCap: round2(p.projNonCap),
          predGet: round2(p.projGet),
          predNet: round2(p.projNet)
        }))
      };
    } finally {
      Object.assign(abpState, snap);
    }
  }

  function runEngineForScope(opts = {}) {
    const snap = {
      fleet: abpState.fleet,
      cohort: abpState.cohort,
      mc: abpState.mc,
      horizon: abpState.horizon,
      burnMode: abpState.burnMode,
      runHrsPct: abpState.runHrsPct,
      fxPct: abpState.fxPct,
      procSpendCat: abpState.procSpendCat,
      procSubCat: abpState.procSubCat,
      procDriver: abpState.procDriver,
      procAction: abpState.procAction,
      procSearch: abpState.procSearch
    };
    try {
      if (opts.fleet !== undefined) abpState.fleet = opts.fleet;
      if (opts.cohort !== undefined) abpState.cohort = opts.cohort;
      if (opts.mc !== undefined) abpState.mc = opts.mc;
      if (opts.horizon !== undefined) abpState.horizon = opts.horizon;
      if (opts.burnMode !== undefined) abpState.burnMode = opts.burnMode;
      if (opts.runHrsPct !== undefined) abpState.runHrsPct = opts.runHrsPct;
      if (opts.fxPct !== undefined) abpState.fxPct = opts.fxPct;
      abpState.procSpendCat = opts.procSpendCat || 'ALL';
      abpState.procSubCat = opts.procSubCat || 'ALL';
      abpState.procDriver = opts.procDriver || 'ALL';
      abpState.procAction = opts.procAction || 'ALL';
      abpState.procSearch = opts.procSearch || '';
      return computeAbpEngine();
    } finally {
      Object.assign(abpState, snap);
    }
  }

  function exportWorkbookForScope(res, scopeTag, aiText = '') {
    const prevAi = abpState.lastAiPlanText;
    if (aiText) abpState.lastAiPlanText = aiText;
    try {
      exportAbpExcelWorkbook(res, scopeTag, Boolean(aiText));
    } finally {
      abpState.lastAiPlanText = prevAi;
    }
  }

  window.KIM_ABP_FORECAST = {
    render,
    syncFromDashboard,
    onViewActivated: () => { render(); resizeCharts(); },
    resizeCharts,
    getCopilotAbpContext,
    runEngineForScope,
    exportWorkbookForScope
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
