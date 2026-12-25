// ============================================================================
// KIM UNIFIED ABP & NEXT-SLAB FORECAST + PROCUREMENT & VMI ENGINE (v1.0)
// Combines CAP Forecast + Procurement & VMI into an Annual Business Plan (ABP)
// & Upcoming Slab Engine with:
//   1. Exact Contractual Formula Backtest (Run Hrs x Cost/Hr x Parity) matching
//      historical Years (YEAR 1-12) & Slabs (SLAB 1-9)
//   2. Per-Machine Slab-Boundary Simulation for Next Year ABP & Upcoming Slab
//   3. Actionable ABP Procurement List with Live VMI Availability & Order Qty
// ============================================================================

(function () {
  const abpState = {
    initialized: false,
    subTab: 'abp',           // 'abp' | 'procurement' | 'backtest'
    horizon: '12m_abp',      // '12m_abp' | 'next_slab' | '6m_h1'
    fleet: 'ALL',            // Synced from global top equipment bar
    cohort: 'ALL',           // 'ALL' | 'Old Fleet' | 'New Fleet'
    mc: 'ALL',               // 'ALL' | specific M/C
    runHrsPct: 100,          // % of trailing 12M pace (50 - 150)
    fxPct: 100,              // % of latest contractual parity (80 - 130)
    burnMode: 'calibrated',  // 'calibrated' | 'contractual' | 'conservative'
    // Procurement sub-tab filters
    procSpendCat: 'ALL',
    procSubCat: 'ALL',
    procAction: 'ALL',
    procSearch: '',
    // Backtest view toggle
    btMode: 'year',          // 'year' | 'slab'
    currencyMode: 'M',
    darkMode: false,
    lastAbpCsvRows: [],
    lastProcCsvRows: [],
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
  // CALIBRATED CONTRACTUAL RATE & BURN-RATIO ENGINE (BUILT FROM HISTORICAL DATA)
  // ==========================================================================
  function getCalibratedModel() {
    if (abpState.modelCache) return abpState.modelCache;
    const data = getData();
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];
    const ml = data.materialLife || [];

    // 1. Contractual Cost/Hr lookup: (cohort|model|slab) -> weighted avg cost/hr
    const rateAcc = {};
    const latestParityByCohort = { 'Old Fleet': 2.09, 'New Fleet': 1.16 };
    const latestMonthByCohort = { 'Old Fleet': '', 'New Fleet': '' };

    // Track per-machine trailing 12-month run hours
    const mcMonths = {};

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
        if (!rateAcc[k]) rateAcc[k] = { sumH: 0, sumHR: 0, slabIdx: slabNum(sl) };
        rateAcc[k].sumH += hrs;
        rateAcc[k].sumHR += hrs * cHr;
      }

      if (r.mc) {
        (mcMonths[r.mc] = mcMonths[r.mc] || []).push({ month: mStr, hrs, capVal: Number(r.cap_value) || 0 });
      }
    });

    const slabRates = {};
    Object.entries(rateAcc).forEach(([k, g]) => {
      slabRates[k] = g.sumH > 0 ? g.sumHR / g.sumH : 0;
    });

    // Helper: lookup contractual rate for (cohort, model, slabName), falling back to nearest highest observed slab
    function lookupCostHr(cohort, model, slabName) {
      const exact = slabRates[`${cohort}|${model}|${slabName}`];
      if (exact !== undefined) return exact;
      const targetIdx = slabNum(slabName);
      // Search same cohort & model for nearest slab
      const candidates = Object.entries(slabRates)
        .filter(([k]) => k.startsWith(`${cohort}|${model}|`))
        .map(([k, rate]) => ({ idx: slabNum(k.split('|')[2]), rate }))
        .sort((a, b) => Math.abs(a.idx - targetIdx) - Math.abs(b.idx - targetIdx));
      if (candidates.length) return candidates[0].rate;
      // Fallback: same model across other cohort
      const modCand = Object.entries(slabRates)
        .filter(([k]) => k.split('|')[1] === model)
        .map(([k, rate]) => ({ idx: slabNum(k.split('|')[2]), rate }))
        .sort((a, b) => Math.abs(a.idx - targetIdx) - Math.abs(b.idx - targetIdx));
      return modCand.length ? modCand[0].rate : 1200;
    }

    // 2. Trailing 12-month actual Run Hrs per machine
    const trailing12mHrs = {};
    Object.entries(mcMonths).forEach(([mc, arr]) => {
      arr.sort((a, b) => a.month.localeCompare(b.month));
      const last12 = arr.slice(-12);
      const sum12 = last12.reduce((s, x) => s + x.hrs, 0);
      trailing12mHrs[mc] = last12.length >= 6 ? Math.round((sum12 / last12.length) * 12) : Math.round(sum12);
    });

    // 3. Historical Burn Ratios & Per-Hr Non-Cap / GET Rates per (equipment|cohort|slab), (equipment|slab), (equipment)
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

    function lookupSlabProfile(equipment, cohort, slabName) {
      const keys = [
        `${equipment}|${cohort}|${slabName}`,
        `${equipment}|${slabName}`,
        `${equipment}|${cohort}`,
        `${equipment}`
      ];
      for (const k of keys) {
        const b = bucket[k];
        if (b && b.hrs >= 250) {
          const burnRatio = b.fund > 0 ? (b.fmc / b.fund) : 0;
          return {
            burnRatio: burnRatio > 0 ? burnRatio : 1.05,
            fmcPerHr: b.hrs > 0 ? b.fmc / b.hrs : 0,
            nonCapPerHr: b.hrs > 0 ? b.nonCap / b.hrs : 0,
            getPerHr: b.hrs > 0 ? b.get / b.hrs : 0,
            hasFund: b.fund > 0
          };
        }
      }
      return { burnRatio: 1.15, fmcPerHr: 1200, nonCapPerHr: 180, getPerHr: 220, hasFund: true };
    }

    // 4. VMI Availability & Material Life lookup
    const vmiMap = {};
    const lifeMap = {};
    ml.forEach(item => {
      lifeMap[item.material] = item;
      if (item.vmi_avail !== null && item.vmi_avail !== undefined) vmiMap[item.material] = Number(item.vmi_avail);
    });
    cc.forEach(r => {
      if (r.material && vmiMap[r.material] === undefined && r.availability !== null && r.availability !== undefined) {
        vmiMap[r.material] = Number(r.availability);
      }
    });

    abpState.modelCache = {
      lookupCostHr,
      lookupSlabProfile,
      latestParityByCohort,
      trailing12mHrs,
      vmiMap,
      lifeMap
    };
    return abpState.modelCache;
  }

  // ==========================================================================
  // CORE ENGINE: BACKTEST PREVIOUS YEARS/SLABS + PROJECT NEXT YEAR ABP & SLAB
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
      // Exact contractual formula: Run Hrs x Cost/Hr x Parity
      const rate = (r.cost_hr_num !== null && r.cost_hr_num !== undefined)
        ? Number(r.cost_hr_num)
        : model.lookupCostHr(coh, r.model, r.slab);
      const formulaFund = hrs * rate * par;
      const prof = model.lookupSlabProfile(r.equipment, coh, r.slab);
      const predFmc = formulaFund > 0 ? formulaFund * prof.burnRatio : hrs * prof.fmcPerHr;
      const predNonCap = hrs * prof.nonCapPerHr;
      const predGet = hrs * prof.getPerHr;

      if (r.year) {
        const g = ensureBt(btByYear, r.year);
        g.runHrs += hrs;
        g.actFund += actFund;
        g.predFund += formulaFund;
        g.predFmc += predFmc;
        g.predNonCap += predNonCap;
        g.predGet += predGet;
      }
      if (r.slab && r.slab !== 'Unassigned') {
        const s = ensureBt(btBySlab, r.slab);
        s.runHrs += hrs;
        s.actFund += actFund;
        s.predFund += formulaFund;
        s.predFmc += predFmc;
        s.predNonCap += predNonCap;
        s.predGet += predGet;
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
      const fundAcc = g.actFund > 0 ? Math.max(0, 100 - (Math.abs(g.actFund - g.predFund) / g.actFund) * 100) : 100;
      const spendAcc = g.actFmc > 0 ? Math.max(0, 100 - (Math.abs(g.actFmc - g.predFmc) / g.actFmc) * 100) : 100;
      return { ...g, actTotal, predTotal, fundAcc, spendAcc };
    });

    const yearlyHistory = finalizeBt(Object.values(btByYear).sort((a, b) => yearNum(a.key) - yearNum(b.key)));
    const slabHistory = finalizeBt(Object.values(btBySlab).sort((a, b) => slabNum(a.key) - slabNum(b.key)));

    const totActFund = yearlyHistory.reduce((s, r) => s + r.actFund, 0);
    const totPredFund = yearlyHistory.reduce((s, r) => s + r.predFund, 0);
    const totActFmc = yearlyHistory.reduce((s, r) => s + r.actFmc, 0);
    const totPredFmc = yearlyHistory.reduce((s, r) => s + r.predFmc, 0);
    const overallFundMatchPct = totActFund > 0 ? Math.max(0, 100 - (Math.abs(totActFund - totPredFund) / totActFund) * 100) : 100;
    const overallSpendMatchPct = totActFmc > 0 ? Math.max(0, 100 - (Math.abs(totActFmc - totPredFmc) / totActFmc) * 100) : 100;

    // ---- 2. NEXT YEAR ABP / UPCOMING SLAB PROJECTION PER MACHINE ----
    const hrsScale = (Number(abpState.runHrsPct) || 100) / 100;
    const fxScale = (Number(abpState.fxPct) || 100) / 100;
    const burnMult = abpState.burnMode === 'conservative' ? 1.10 : 1.0;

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
      const segments = []; // [{ slabIdx, slab, hrs }]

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

      let projFund = 0, projFmc = 0, projNonCap = 0, projGet = 0;
      segments.forEach(seg => {
        const rate = model.lookupCostHr(coh, u.model, seg.slab);
        const segFund = seg.hrs * rate * effParity;
        const prof = model.lookupSlabProfile(u.equipment, coh, seg.slab);
        let segFmc = 0;
        if (abpState.burnMode === 'contractual') {
          segFmc = segFund > 0 ? segFund : seg.hrs * prof.fmcPerHr;
        } else {
          segFmc = (segFund > 0 ? segFund * prof.burnRatio : seg.hrs * prof.fmcPerHr) * burnMult;
        }
        const segNonCap = seg.hrs * prof.nonCapPerHr * burnMult;
        const segGet = seg.hrs * prof.getPerHr * burnMult;
        seg.rate = rate;
        seg.fund = segFund;
        seg.fmc = segFmc;
        seg.nonCap = segNonCap;
        seg.get = segGet;

        projFund += segFund;
        projFmc += segFmc;
        projNonCap += segNonCap;
        projGet += segGet;
      });

      const projTotal = projFmc + projNonCap + projGet;
      const projNet = projFund - projFmc;

      return {
        u,
        isRetired,
        curSlab: `SLAB ${curIdx}`,
        nextSlab: `SLAB ${nextIdx}`,
        hrsToNext,
        daysToNext,
        projHrs,
        effParity,
        segments,
        projFund,
        projFmc,
        projNonCap,
        projGet,
        projTotal,
        projNet
      };
    }).sort((a, b) => {
      if (a.isRetired !== b.isRetired) return a.isRetired ? 1 : -1;
      return (a.daysToNext ?? 99999) - (b.daysToNext ?? 99999);
    });

    const activePlans = machinePlans.filter(p => !p.isRetired);
    const abpTotals = activePlans.reduce((acc, p) => {
      acc.hrs += p.projHrs;
      acc.fund += p.projFund;
      acc.fmc += p.projFmc;
      acc.nonCap += p.projNonCap;
      acc.get += p.projGet;
      acc.total += p.projTotal;
      return acc;
    }, { hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0, total: 0 });
    abpTotals.net = abpTotals.fund - abpTotals.fmc;

    // ---- 3. ABP PROCUREMENT LIST & LIVE VMI AVAILABILITY ----
    const allCc = data.capConsumption || [];
    const planMap = {};

    activePlans.forEach(mp => {
      const eq = mp.u.equipment;
      const step = mp.u.slab_step || 5000;
      mp.segments.forEach(seg => {
        const fracOfSlab = Math.max(0.15, seg.hrs / step);
        const peerLines = allCc.filter(r =>
          r.equipment === eq && r.slab === seg.slab &&
          (abpState.procSpendCat === 'ALL' || r.category === abpState.procSpendCat)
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
            // Scale peer slab average quantity by exact ABP hours share in that slab
            const rawQty = (g.qty / peerMcs.size) * fracOfSlab;
            if (rawQty < 0.35) return; // skip ultra-rare fractional noise when horizon is tiny
            const addQty = Math.max(1, Math.round(rawQty));
            const avgRate = g.qty > 0 ? g.spend / g.qty : 0;
            if (!planMap[mat]) {
              planMap[mat] = {
                material: mat,
                umcNo: g.r.umc_no || model.lifeMap[mat]?.umc_no || '',
                description: g.r.description || mat,
                subCat: g.r.sub_category || 'Maintenance Consumable',
                mechCat: g.r.material_category || 'General & Other Spares',
                spendCat: g.r.category || 'Cap Consumption',
                basis: `Peer ${seg.slab} (${peerMcs.size} unit${peerMcs.size > 1 ? 's' : ''})`,
                plannedQty: 0,
                unitRate: avgRate,
                targetSlabs: new Set(),
                targetUnits: new Set()
              };
            }
            planMap[mat].plannedQty += addQty;
            planMap[mat].targetSlabs.add(seg.slab);
            planMap[mat].targetUnits.add(mp.u.mc);
          });
        } else {
          // Fallback: recurring spares from machine's own prior slabs scaled by fracOfSlab
          const ownLines = allCc.filter(r =>
            r.mc === mp.u.mc && r.slab && r.slab !== 'Unassigned' &&
            (abpState.procSpendCat === 'ALL' || r.category === abpState.procSpendCat)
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
            if (g.slabs.size < 2) return;
            const addQty = Math.max(1, Math.round((g.qty / g.slabs.size) * fracOfSlab));
            const rate = g.qty > 0 ? g.spend / g.qty : 0;
            if (!planMap[mat]) {
              planMap[mat] = {
                material: mat,
                umcNo: g.r.umc_no || model.lifeMap[mat]?.umc_no || '',
                description: g.r.description || mat,
                subCat: g.r.sub_category || 'Maintenance Consumable',
                mechCat: g.r.material_category || 'General & Other Spares',
                spendCat: g.r.category || 'Cap Consumption',
                basis: `Recurring (${g.slabs.size} prior slabs)`,
                plannedQty: 0,
                unitRate: rate,
                targetSlabs: new Set(),
                targetUnits: new Set()
              };
            }
            planMap[mat].plannedQty += addQty;
            planMap[mat].targetSlabs.add(seg.slab);
            planMap[mat].targetUnits.add(mp.u.mc);
          });
        }
      });
    });

    let procRows = Object.values(planMap).map(p => {
      const vmi = model.vmiMap[p.material] !== undefined ? model.vmiMap[p.material] : null;
      const ml = model.lifeMap[p.material];
      const avgHmr = Number(ml?.avg_life_hmr) || 0;
      const highHmr = Number(ml?.max_life_hmr || avgHmr) || 0;
      const avgDays = Number(ml?.avg_life_days) || 0;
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
      const estOrderCost = netOrder * (p.unitRate || 0);
      const totalPlannedVal = p.plannedQty * (p.unitRate || 0);
      return {
        ...p,
        vmiAvail: vmi,
        netOrder,
        estOrderCost,
        totalPlannedVal,
        action,
        avgHmr,
        highHmr,
        avgDays,
        slabsTxt: Array.from(p.targetSlabs).sort((a, b) => slabNum(a) - slabNum(b)).join(', '),
        unitsCount: p.targetUnits.size
      };
    });

    const allProcCount = procRows.length;
    const allOrderNowCount = procRows.filter(r => r.action === 'ORDER NOW').length;
    const allNetOrderCost = procRows.reduce((s, r) => s + r.estOrderCost, 0);
    const allInStockCount = procRows.filter(r => r.action === 'IN STOCK' || r.action === 'PLAN REORDER').length;

    if (abpState.procSubCat !== 'ALL') {
      procRows = procRows.filter(r => r.subCat === abpState.procSubCat);
    }
    if (abpState.procAction !== 'ALL') {
      procRows = procRows.filter(r => r.action === abpState.procAction);
    }
    if (abpState.procSearch) {
      const q = abpState.procSearch.toLowerCase();
      procRows = procRows.filter(r => `${r.material} ${r.umcNo || ''} ${r.description} ${r.subCat} ${r.basis} ${r.slabsTxt}`.toLowerCase().includes(q));
    }

    const actW = { 'ORDER NOW': 0, 'VERIFY STOCK': 1, 'PLAN REORDER': 2, 'IN STOCK': 3 };
    procRows.sort((a, b) => (actW[a.action] - actW[b.action]) || (b.estOrderCost - a.estOrderCost) || (b.totalPlannedVal - a.totalPlannedVal));

    return {
      scopedFleet,
      targetFleet,
      activePlans,
      machinePlans,
      abpTotals,
      yearlyHistory,
      slabHistory,
      overallFundMatchPct,
      overallSpendMatchPct,
      procRows,
      procSummary: { allProcCount, allOrderNowCount, allNetOrderCost, allInStockCount }
    };
  }

  // ==========================================================================
  // RENDER UNIFIED ABP & FORECAST WORKSPACE
  // ==========================================================================
  function render() {
    const panel = document.getElementById('view-forecast');
    if (!panel) return;
    initControlsOnce();

    const res = computeAbpEngine();

    // Populate Target Machine Dropdown
    const mcSel = document.getElementById('abpMcFilter');
    if (mcSel) {
      const activeList = res.scopedFleet.filter(u => u.mc !== '60243');
      mcSel.innerHTML = `<option value="ALL">All Active Units (${activeList.length})</option>` +
        activeList.map(u => `<option value="${esc(u.mc)}">${esc(u.mc)} — ${esc(u.equipment)} (${u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})</option>`).join('');
      if (abpState.mc !== 'ALL' && !activeList.some(u => u.mc === abpState.mc)) abpState.mc = 'ALL';
      mcSel.value = abpState.mc;
    }

    // Populate export caches
    abpState.lastAbpCsvRows = res.machinePlans.map(p => [
      p.u.mc, p.u.equipment, p.u.model, p.u.fleet_cohort, p.curSlab, p.nextSlab,
      p.hrsToNext, p.daysToNext ?? 'Retired', p.projHrs, p.effParity.toFixed(2),
      p.projFund.toFixed(2), p.projFmc.toFixed(2), p.projNonCap.toFixed(2), p.projGet.toFixed(2),
      p.projTotal.toFixed(2), p.projNet.toFixed(2)
    ]);

    abpState.lastProcCsvRows = res.procRows.map(r => [
      r.material, r.description, r.subCat, r.spendCat, r.slabsTxt, r.unitsCount,
      r.basis, Math.round(r.avgHmr), Math.round(r.highHmr), Math.round(r.avgDays),
      r.plannedQty, r.vmiAvail === null ? 'UNMAPPED' : r.vmiAvail, r.netOrder, r.estOrderCost.toFixed(2), r.action
    ]);

    // Update Horizon badge
    const horizonLbl = abpState.horizon === 'next_slab'
      ? 'Full Next Upcoming Slab'
      : (abpState.horizon === '6m_h1' ? '6-Month H1 Plan' : 'Next Year ABP (12M)');

    // 5 Executive ABP KPIs
    const kpiEl = document.getElementById('abpKpiGrid');
    if (kpiEl) {
      const utilPct = res.abpTotals.fund > 0 ? (res.abpTotals.fmc / res.abpTotals.fund) * 100 : 0;
      const isSurplus = res.abpTotals.net >= 0;
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Predicted CAP Fund (${esc(horizonLbl)})</span><i class="fa-solid fa-sack-dollar"></i></div>
          <div class="pl-kpi-val" style="color:#059669;">${fmtCur(res.abpTotals.fund)}</div>
          <div class="pl-kpi-sub">${fmtNum(res.abpTotals.hrs)} Run Hrs across ${res.activePlans.length} active unit(s) • <strong>${res.overallFundMatchPct.toFixed(1)}%</strong> formula match</div>
        </div>
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Predicted CAP Spend (FMC)</span><i class="fa-solid fa-bolt"></i></div>
          <div class="pl-kpi-val" style="color:var(--brand-blue);">${fmtCur(res.abpTotals.fmc)}</div>
          <div class="pl-kpi-sub">${utilPct.toFixed(1)}% projected FMC utilization • <strong>${res.overallSpendMatchPct.toFixed(1)}%</strong> backtest match</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>Predicted Non-Cap &amp; GET</span><i class="fa-solid fa-wrench"></i></div>
          <div class="pl-kpi-val">${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}</div>
          <div class="pl-kpi-sub">Non-Cap ${fmtCur(res.abpTotals.nonCap)} • GET ${fmtCur(res.abpTotals.get)} • All: <strong>${fmtCur(res.abpTotals.total)}</strong></div>
        </div>
        <div class="pl-kpi-card ${isSurplus ? 'pl-accent-green' : 'pl-accent-red'}">
          <div class="pl-kpi-top"><span>Projected Net CAP Balance</span><i class="fa-solid fa-scale-unbalanced"></i></div>
          <div class="pl-kpi-val" style="color:${isSurplus ? '#059669' : '#dc2626'};">${fmtCur(res.abpTotals.net)}</div>
          <div class="pl-kpi-sub">${isSurplus ? 'Projected CAP Surplus' : 'Projected CAP Overrun Buffer Needed'}</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>Procurement &amp; VMI Plan</span><i class="fa-solid fa-boxes-packing"></i></div>
          <div class="pl-kpi-val">${fmtNum(res.procSummary.allOrderNowCount)} ORDER NOW</div>
          <div class="pl-kpi-sub">${fmtNum(res.procSummary.allProcCount)} UMCs planned • Net Order: <strong>${fmtCur(res.procSummary.allNetOrderCost)}</strong></div>
        </div>
      `;
    }

    if (abpState.subTab === 'abp') {
      renderAbpChartsAndSchedule(res, horizonLbl);
    } else if (abpState.subTab === 'procurement') {
      renderAbpProcurementTab(res);
    } else if (abpState.subTab === 'backtest') {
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
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}`
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });
    }

    // CHART 2: Previous Slabs Trend + Engine Match -> Next Upcoming Slab Forecast
    const slCanvas = document.getElementById('chartAbpSlabTrend');
    if (slCanvas && window.Chart) {
      if (abpState.charts.slabTrend) abpState.charts.slabTrend.destroy();
      const dominantNext = res.activePlans.length
        ? Object.entries(res.activePlans.reduce((a, p) => { a[p.nextSlab] = (a[p.nextSlab] || 0) + 1; return a; }, {}))
          .sort((a, b) => b[1] - a[1])[0][0]
        : 'NEXT SLAB';
      const nextSlabLbl = `${dominantNext} (Plan)`;

      const sBadge = document.getElementById('abpSlabForecastBadge');
      if (sBadge) sBadge.textContent = `${horizonLbl}: ${dominantNext}`;

      const labels = [...res.slabHistory.map(r => r.key), nextSlabLbl];
      const capBars = [...res.slabHistory.map(r => Math.round(r.actFmc)), Math.round(res.abpTotals.fmc)];
      const nonBars = [...res.slabHistory.map(r => Math.round(r.actNonCap)), Math.round(res.abpTotals.nonCap)];
      const getBars = [...res.slabHistory.map(r => Math.round(r.actGet)), Math.round(res.abpTotals.get)];
      const fundLine = [...res.slabHistory.map(r => Math.round(r.actFund)), Math.round(res.abpTotals.fund)];
      const matchTotalLine = [...res.slabHistory.map(r => Math.round(r.predTotal)), Math.round(res.abpTotals.total)];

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
            {
              label: 'NON-CAP',
              data: nonBars,
              backgroundColor: 'rgba(245, 158, 11, 0.86)',
              borderRadius: 4,
              stack: 'spend'
            },
            {
              label: 'GET',
              data: getBars,
              backgroundColor: 'rgba(239, 68, 68, 0.82)',
              borderRadius: 4,
              stack: 'spend'
            },
            {
              label: 'Allocated / Projected CAP Fund',
              data: fundLine,
              type: 'line',
              borderColor: '#059669',
              borderDash: [5, 4],
              borderWidth: 2.2,
              pointRadius: 3.5,
              fill: false
            },
            {
              label: 'Engine Calibrated Total',
              data: matchTotalLine,
              type: 'line',
              borderColor: '#8b5cf6',
              borderWidth: 2,
              pointRadius: 3,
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
                label: ctx => `${ctx.dataset.label}: ${fmtCur(ctx.raw)}`
              }
            }
          },
          scales: {
            x: { stacked: true, grid: { display: false }, ticks: { font: { size: 10, weight: 700 } } },
            y: { stacked: true, beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }
          }
        }
      });
    }

    // TABLE: Machine-Wise Next-Year ABP & Slab Progression Schedule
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
          <tr class="${p.isRetired ? 'pl-row-retired' : 'clickable'} ${isSel}" data-abp-mc="${esc(p.u.mc)}" title="${p.isRetired ? 'Retired Jul 2017' : 'Click to focus ABP & Procurement plan on ' + p.u.mc}">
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
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('tr.clickable[data-abp-mc]').forEach(tr => {
        tr.addEventListener('click', () => {
          const mc = tr.getAttribute('data-abp-mc');
          abpState.mc = abpState.mc === mc ? 'ALL' : mc;
          render();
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
        </tr>
      `;
    }
  }

  function renderAbpProcurementTab(res) {
    const cntBadge = document.getElementById('abpProcCountBadge');
    if (cntBadge) cntBadge.textContent = `${fmtNum(res.procRows.length)} Planned UMCs`;

    const kpiStrip = document.getElementById('abpProcKpis');
    if (kpiStrip) {
      const shownOrderCost = res.procRows.reduce((s, r) => s + r.estOrderCost, 0);
      const shownPlannedVal = res.procRows.reduce((s, r) => s + r.totalPlannedVal, 0);
      const shownOrderNow = res.procRows.filter(r => r.action === 'ORDER NOW').length;
      const shownVerify = res.procRows.filter(r => r.action === 'VERIFY STOCK').length;
      kpiStrip.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Gross ABP Spare Requirement</span><i class="fa-solid fa-boxes-stacked"></i></div>
          <div class="pl-kpi-val">${fmtCur(shownPlannedVal)}</div>
          <div class="pl-kpi-sub">${fmtNum(res.procRows.length)} UMCs matched to ABP slabs</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>ORDER NOW (VMI Deficit)</span><i class="fa-solid fa-triangle-exclamation"></i></div>
          <div class="pl-kpi-val" style="color:#dc2626;">${fmtNum(shownOrderNow)} Parts</div>
          <div class="pl-kpi-sub">VMI stock below projected ABP qty</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>VERIFY STOCK (Unmapped VMI)</span><i class="fa-solid fa-clipboard-question"></i></div>
          <div class="pl-kpi-val">${fmtNum(shownVerify)} Parts</div>
          <div class="pl-kpi-sub">New Fleet / unmapped UMCs to check in store</div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Net Procurement Budget Needed</span><i class="fa-solid fa-cart-shopping"></i></div>
          <div class="pl-kpi-val" style="color:#059669;">${fmtCur(shownOrderCost)}</div>
          <div class="pl-kpi-sub">Net order qty after deducting VMI stock</div>
        </div>
      `;
    }

    const tbody = document.getElementById('tbodyAbpProcurement');
    if (tbody) {
      if (!res.procRows.length) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text-muted);">No planned materials match the selected filters.</td></tr>`;
      } else {
        tbody.innerHTML = res.procRows.slice(0, 150).map(r => {
          const actCls = r.action === 'ORDER NOW' ? 'pl-act-order'
            : (r.action === 'VERIFY STOCK' ? 'pl-act-verify'
              : (r.action === 'PLAN REORDER' ? 'badge-blue' : 'badge-green'));
          const catBadge = r.spendCat === 'GET' ? 'pl-act-order'
            : (r.spendCat === 'NON-Cap Consumption' ? 'pl-act-verify' : 'badge-blue');
          const catShort = r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'NON-CAP');
          const vmiTxt = r.vmiAvail === null ? '<span style="color:var(--text-muted);">Unmapped</span>' : `<strong>${fmtNum(r.vmiAvail)}</strong>`;
          const lifeTxt = r.avgHmr > 0
            ? `<strong>${fmtNum(Math.round(r.avgHmr))}h</strong><div style="font-size:9.5px;color:#059669;">High: ${fmtNum(Math.round(r.highHmr))}h</div>`
            : '<span style="color:var(--text-muted);">—</span>';

          return `
            <tr class="clickable" data-abp-openmat="${esc(r.material)}" title="Click to inspect ${esc(r.material)} machine-wise life in Part Life tab">
              <td>
                <div style="display:flex;align-items:center;gap:4px;">
                  <strong style="color:var(--brand-blue);font-size:11.5px;">${esc(r.material)}</strong>
                  <i class="fa-solid fa-arrow-up-right-from-square" style="font-size:9px;color:var(--brand-blue);opacity:0.75;"></i>
                </div>
                ${r.umcNo ? `<div style="font-size:9.5px;color:#059669;font-weight:700;">UMC: ${esc(r.umcNo)}</div>` : ''}
                <div style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10.5px;color:var(--text-secondary);" title="${esc(r.description)}">${esc(r.description)}</div>
              </td>
              <td>
                <div style="font-size:10.5px;font-weight:700;">${esc(r.subCat)}</div>
                <span class="badge ${catBadge}" style="font-size:8.5px;padding:0 5px;">${catShort}</span>
              </td>
              <td>
                <div style="font-size:10.5px;font-weight:600;">${esc(r.basis)}</div>
                <div style="font-size:9.5px;color:var(--text-muted);">${esc(r.slabsTxt)} (${r.unitsCount} M/C)</div>
              </td>
              <td class="num" style="white-space:nowrap;">${lifeTxt}</td>
              <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
              <td class="num">${vmiTxt}</td>
              <td class="num"><strong style="color:${r.netOrder > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.netOrder)}</strong></td>
              <td class="num" style="white-space:nowrap;"><strong>${fmtCur(r.estOrderCost)}</strong></td>
              <td><span class="badge ${actCls}" style="font-size:9.5px;">${esc(r.action)}</span></td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('tr[data-abp-openmat]').forEach(tr => {
          tr.addEventListener('click', () => {
            const mat = tr.getAttribute('data-abp-openmat');
            if (mat && window.KIM_PART_LIFE) {
              window.KIM_PART_LIFE.openMaterial(mat, 'forecast');
            }
          });
        });
      }
    }
  }

  function renderAbpBacktestTab(res) {
    const rows = abpState.btMode === 'slab' ? res.slabHistory : res.yearlyHistory;
    const isSlab = abpState.btMode === 'slab';

    const summaryEl = document.getElementById('abpBacktestSummary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <span class="ml-mf-stat-chip">CAP Fund Formula Match: <strong style="color:#059669;">${res.overallFundMatchPct.toFixed(2)}%</strong></span>
        <span class="ml-mf-stat-chip">FMC Spend Backtest Match: <strong style="color:var(--brand-blue);">${res.overallSpendMatchPct.toFixed(2)}%</strong></span>
        <span class="ml-mf-stat-chip">Periods Verified: <strong>${rows.length} ${isSlab ? 'Slabs' : 'Years'}</strong></span>
      `;
    }

    const canvas = document.getElementById('chartAbpBacktest');
    if (canvas && window.Chart) {
      if (abpState.charts.backtest) abpState.charts.backtest.destroy();
      abpState.charts.backtest = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: rows.map(r => r.key),
          datasets: [
            { label: 'Actual CAP Fund', data: rows.map(r => Math.round(r.actFund)), backgroundColor: 'rgba(16, 185, 129, 0.80)', borderRadius: 4 },
            { label: 'Engine Formula CAP Fund', data: rows.map(r => Math.round(r.predFund)), backgroundColor: 'rgba(5, 150, 105, 0.40)', borderColor: '#059669', borderWidth: 1.5, borderRadius: 4 },
            { label: 'Actual FMC Spend', data: rows.map(r => Math.round(r.actFmc)), backgroundColor: 'rgba(29, 111, 242, 0.82)', borderRadius: 4 },
            { label: 'Engine Predicted FMC', data: rows.map(r => Math.round(r.predFmc)), backgroundColor: 'rgba(245, 158, 11, 0.72)', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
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

    const tbody = document.getElementById('tbodyAbpBacktest');
    const tfoot = document.getElementById('tfootAbpBacktest');
    if (tbody) {
      tbody.innerHTML = rows.map(r => {
        const fCls = r.fundAcc >= 95 ? 'badge-green' : (r.fundAcc >= 85 ? 'pl-act-verify' : 'badge-red');
        const sCls = r.spendAcc >= 85 ? 'badge-green' : (r.spendAcc >= 70 ? 'pl-act-verify' : 'badge-red');
        return `
          <tr>
            <td><strong>${esc(r.key)}</strong></td>
            <td class="num">${fmtNum(r.runHrs)}</td>
            <td class="num">${fmtCur(r.actFund)}</td>
            <td class="num"><strong>${fmtCur(r.predFund)}</strong></td>
            <td class="num"><span class="badge ${fCls}" style="font-size:9.5px;">${r.fundAcc.toFixed(1)}%</span></td>
            <td class="num">${fmtCur(r.actFmc)}</td>
            <td class="num"><strong>${fmtCur(r.predFmc)}</strong></td>
            <td class="num"><span class="badge ${sCls}" style="font-size:9.5px;">${r.spendAcc.toFixed(1)}%</span></td>
          </tr>
        `;
      }).join('');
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
        </tr>
      `;
    }
  }

  function initControlsOnce() {
    if (abpState.initialized) return;
    abpState.initialized = true;

    // Internal Sub-Tabs (Next Year ABP | Procurement & VMI | Engine Backtest & What-If)
    document.querySelectorAll('#abpSubTabs .fc-subtab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.subTab = btn.getAttribute('data-abpsub') || 'abp';
        document.querySelectorAll('#abpSubTabs .fc-subtab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('#view-forecast .fc-subpanel').forEach(p =>
          p.classList.toggle('active', p.id === `abpSub-${abpState.subTab}`)
        );
        render();
        resizeCharts();
      });
    });

    // ABP Scenario Controls
    document.getElementById('abpHorizonFilter')?.addEventListener('change', (e) => { abpState.horizon = e.target.value; render(); });
    document.getElementById('abpCohortFilter')?.addEventListener('change', (e) => { abpState.cohort = e.target.value; abpState.mc = 'ALL'; render(); });
    document.getElementById('abpMcFilter')?.addEventListener('change', (e) => { abpState.mc = e.target.value; render(); });
    document.getElementById('abpBurnMode')?.addEventListener('change', (e) => { abpState.burnMode = e.target.value; render(); });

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

    document.getElementById('btnResetAbp')?.addEventListener('click', () => {
      abpState.horizon = '12m_abp';
      abpState.cohort = 'ALL';
      abpState.mc = 'ALL';
      abpState.runHrsPct = 100;
      abpState.fxPct = 100;
      abpState.burnMode = 'calibrated';
      abpState.procSpendCat = 'ALL';
      abpState.procSubCat = 'ALL';
      abpState.procAction = 'ALL';
      abpState.procSearch = '';
      const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
      setV('abpHorizonFilter', '12m_abp');
      setV('abpCohortFilter', 'ALL');
      setV('abpMcFilter', 'ALL');
      setV('abpBurnMode', 'calibrated');
      setV('abpRunHrsPct', 100);
      setV('abpFxPct', 100);
      setV('abpProcSpendCat', 'ALL');
      setV('abpProcSubCat', 'ALL');
      setV('abpProcAction', 'ALL');
      setV('abpProcSearch', '');
      const l1 = document.getElementById('abpRunHrsPctLbl'); if (l1) l1.textContent = '100%';
      const l2 = document.getElementById('abpFxPctLbl'); if (l2) l2.textContent = '100%';
      render();
    });

    // Procurement Filters
    document.getElementById('abpProcSpendCat')?.addEventListener('change', (e) => { abpState.procSpendCat = e.target.value; render(); });
    document.getElementById('abpProcSubCat')?.addEventListener('change', (e) => { abpState.procSubCat = e.target.value; render(); });
    document.getElementById('abpProcAction')?.addEventListener('change', (e) => { abpState.procAction = e.target.value; render(); });
    document.getElementById('abpProcSearch')?.addEventListener('input', (e) => { abpState.procSearch = e.target.value.trim(); render(); });

    // Backtest Year vs Slab Toggle
    document.querySelectorAll('#abpBacktestPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        abpState.btMode = btn.getAttribute('data-abpbt') || 'year';
        document.querySelectorAll('#abpBacktestPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        render();
      });
    });

    // Exports
    document.getElementById('btnExportAbpCsv')?.addEventListener('click', () => {
      if (abpState.subTab === 'procurement') {
        downloadCsv(
          `KIM_ABP_Procurement_VMI_Plan_${abpState.fleet.replace(/\s+/g, '_')}_${abpState.horizon}.csv`,
          ['UMC', 'Description', 'Sub-Category', 'Spend Type', 'Target Slabs', 'Units', 'Basis', 'Avg Life (HMR)', 'High Life (HMR)', 'Avg Life (Days)', 'Planned Qty', 'VMI Avail', 'Net Order Qty', 'Est. Order Cost (INR)', 'VMI Action'],
          abpState.lastProcCsvRows
        );
      } else {
        downloadCsv(
          `KIM_ABP_Next_Year_Budget_Plan_${abpState.fleet.replace(/\s+/g, '_')}_${abpState.horizon}.csv`,
          ['M/C Sl. No.', 'Equipment', 'Model', 'Cohort', 'Current Slab', 'Next Slab', 'Hrs to Next', 'Est. Days', 'Projected ABP Hrs', 'Parity Factor', 'Pred. CAP Fund (INR)', 'Pred. FMC Spend (INR)', 'Pred. Non-Cap (INR)', 'Pred. GET (INR)', 'Pred. Total Spend (INR)', 'Projected Net Balance (INR)'],
          abpState.lastAbpCsvRows
        );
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

  window.KIM_ABP_FORECAST = {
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
