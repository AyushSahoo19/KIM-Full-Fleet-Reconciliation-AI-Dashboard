// ============================================================================
// KIM AI COPILOT — LOCAL DETERMINISTIC ANALYTICS & GROUNDING ENGINE v2.0 (<5ms)
// Full 21-Unit Fleet (13 Old + 8 New), Exact HMR Material Life (99.85%),
// Tata Steel SAP UMC NO., Spare Sub-Categories & 3-Pillar ABP BOM Engine.
// Provides:
//   1. Single-round-trip grounded JSON context for Gemini / Groq streaming
//   2. Organic, natural offline fallback visual answers (KPIs, charts, tables)
// ============================================================================

(function () {
  function yearNum(y) {
    const m = String(y || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function slabNum(s) {
    const m = String(s || '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : 999;
  }

  function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function fmtM(v) {
    const num = Number(v) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '₹' + abs.toFixed(0);
  }

  function fmtInr(v) {
    const num = Number(v) || 0;
    const sign = num < 0 ? '-' : '';
    return sign + '₹' + Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function getData() {
    return window.RECON_DATA || { fleetMeta: [], yearwiseCapValue: [], capConsumption: [], materialLife: [] };
  }

  function filterRows(filters = {}) {
    const data = getData();
    const cohort = filters.fleetCohort && filters.fleetCohort !== 'ALL' ? filters.fleetCohort : null;
    const eq = filters.equipment && filters.equipment !== 'ALL' ? filters.equipment : null;
    const mcs = Array.isArray(filters.mcs) && filters.mcs.length ? new Set(filters.mcs) : null;
    const mc = filters.mc && filters.mc !== 'ALL' ? filters.mc : null;
    const year = filters.year && filters.year !== 'ALL' ? filters.year : null;
    const slab = filters.slab && filters.slab !== 'ALL' ? filters.slab : null;
    const category = filters.category && filters.category !== 'ALL' ? filters.category : null;
    const subCat = filters.subCategory && filters.subCategory !== 'ALL' ? filters.subCategory : null;

    const yw = (data.yearwiseCapValue || []).filter(r => {
      if (cohort && r.fleet_cohort !== cohort) return false;
      if (eq && r.equipment !== eq) return false;
      if (mc && r.mc !== mc) return false;
      if (mcs && !mcs.has(r.mc)) return false;
      if (year && r.year !== year) return false;
      if (slab && r.slab !== slab) return false;
      return true;
    });

    const cc = (data.capConsumption || []).filter(r => {
      if (cohort && r.fleet_cohort !== cohort) return false;
      if (eq && r.equipment !== eq) return false;
      if (mc && r.mc !== mc) return false;
      if (mcs && !mcs.has(r.mc)) return false;
      if (year && r.year !== year) return false;
      if (slab && r.slab !== slab) return false;
      if (category && r.category !== category) return false;
      if (subCat && (r.sub_category || '') !== subCat) return false;
      return true;
    });

    return { yw, cc };
  }

  function summarizeSlice(yw, cc) {
    const capValue = round2(yw.reduce((s, r) => s + (r.cap_value || 0), 0));
    const runHrs = round2(yw.reduce((s, r) => s + (r.run_hrs || 0), 0));
    const maxSmr = round2(yw.reduce((m, r) => Math.max(m, r.end_smr || 0), 0));
    const fmc = round2(cc.filter(r => r.category === 'Cap Consumption').reduce((s, r) => s + (r.total_consumption || 0), 0));
    const nonCap = round2(cc.filter(r => r.category === 'NON-Cap Consumption').reduce((s, r) => s + (r.total_consumption || 0), 0));
    const getSpend = round2(cc.filter(r => r.category === 'GET').reduce((s, r) => s + (r.total_consumption || 0), 0));
    const totalSpend = round2(fmc + nonCap + getSpend);
    const balance = round2(capValue - fmc);
    const utilPct = capValue > 0 ? round2((fmc / capValue) * 100) : 0;
    const trackedVmi = cc.filter(r => r.vmi_status !== null && r.vmi_status !== undefined);
    const vmiDeficits = trackedVmi.filter(r => r.vmi_status < 0).length;
    const sapUmcRows = cc.filter(r => r.umc_no).length;

    return {
      capValue, fmc, nonCap, getSpend, totalSpend, balance, utilPct,
      runHrs, maxSmr, smrRows: yw.length, poLines: cc.length,
      vmiTracked: trackedVmi.length, vmiDeficits, sapUmcRows
    };
  }

  function getSlabBreakdown(filters = {}) {
    const { yw, cc } = filterRows(filters);
    const map = {};
    const ensure = (s) => {
      if (!map[s]) map[s] = { slab: s, intervals: new Set(), capValue: 0, fmc: 0, nonCap: 0, getSpend: 0, totalSpend: 0, runHrs: 0, poLines: 0 };
      return map[s];
    };
    yw.forEach(r => {
      if (!r.slab) return;
      const g = ensure(r.slab);
      if (r.hmr_interval && r.hmr_interval !== 'N/A') g.intervals.add(r.hmr_interval);
      g.capValue += r.cap_value || 0;
      g.runHrs += r.run_hrs || 0;
    });
    cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      const g = ensure(r.slab);
      if (r.hmr_interval && r.hmr_interval !== 'N/A') g.intervals.add(r.hmr_interval);
      const val = r.total_consumption || 0;
      if (r.category === 'Cap Consumption') g.fmc += val;
      else if (r.category === 'GET') g.getSpend += val;
      else g.nonCap += val;
      g.totalSpend += val;
      g.poLines += 1;
    });
    return Object.values(map)
      .sort((a, b) => slabNum(a.slab) - slabNum(b.slab))
      .map(g => ({
        slab: g.slab,
        hmr: [...g.intervals].slice(0, 2).join(' / ') || 'Mixed',
        capValue: round2(g.capValue),
        fmc: round2(g.fmc),
        nonCap: round2(g.nonCap),
        getSpend: round2(g.getSpend),
        totalSpend: round2(g.totalSpend),
        balance: round2(g.capValue - g.fmc),
        runHrs: round2(g.runHrs),
        poLines: g.poLines
      }));
  }

  function getYearBreakdown(filters = {}) {
    const { yw, cc } = filterRows(filters);
    const map = {};
    const ensure = (y) => {
      if (!map[y]) map[y] = { year: y, capValue: 0, fmc: 0, nonCap: 0, getSpend: 0, totalSpend: 0, runHrs: 0, poLines: 0 };
      return map[y];
    };
    yw.forEach(r => {
      if (!r.year) return;
      const g = ensure(r.year);
      g.capValue += r.cap_value || 0;
      g.runHrs += r.run_hrs || 0;
    });
    cc.forEach(r => {
      if (!r.year) return;
      const g = ensure(r.year);
      const val = r.total_consumption || 0;
      if (r.category === 'Cap Consumption') g.fmc += val;
      else if (r.category === 'GET') g.getSpend += val;
      else g.nonCap += val;
      g.totalSpend += val;
      g.poLines += 1;
    });
    return Object.values(map)
      .sort((a, b) => yearNum(a.year) - yearNum(b.year))
      .map(g => ({
        year: g.year,
        capValue: round2(g.capValue),
        fmc: round2(g.fmc),
        nonCap: round2(g.nonCap),
        getSpend: round2(g.getSpend),
        totalSpend: round2(g.totalSpend),
        balance: round2(g.capValue - g.fmc),
        runHrs: round2(g.runHrs),
        poLines: g.poLines
      }));
  }

  function getSubCategoryBreakdown(filters = {}) {
    const { cc } = filterRows(filters);
    const map = {};
    cc.forEach(r => {
      const sc = r.sub_category || 'Unclassified';
      if (!map[sc]) map[sc] = { subCategory: sc, spend: 0, fmc: 0, nonCap: 0, getSpend: 0, poLines: 0, uniqueParts: new Set() };
      const g = map[sc];
      const v = r.total_consumption || 0;
      g.spend += v;
      if (r.category === 'Cap Consumption') g.fmc += v;
      else if (r.category === 'GET') g.getSpend += v;
      else g.nonCap += v;
      g.poLines += 1;
      if (r.material) g.uniqueParts.add(r.material);
    });
    return Object.values(map)
      .sort((a, b) => b.spend - a.spend)
      .map(g => ({
        subCategory: g.subCategory,
        spend: round2(g.spend),
        fmc: round2(g.fmc),
        nonCap: round2(g.nonCap),
        getSpend: round2(g.getSpend),
        poLines: g.poLines,
        uniqueParts: g.uniqueParts.size
      }));
  }

  function getTopSpares(filters = {}, limit = 12, searchKw = '') {
    const { cc } = filterRows(filters);
    const mlMap = {};
    (getData().materialLife || []).forEach(m => { mlMap[m.material] = m; });

    const kw = (searchKw || '').trim().toLowerCase();
    const filtered = kw
      ? cc.filter(r => `${r.material} ${r.umc_no || ''} ${r.description} ${r.sub_category || ''} ${r.po_no} ${r.inv_no} ${r.category}`.toLowerCase().includes(kw))
      : cc;

    const byMat = {};
    filtered.forEach(r => {
      const key = r.material || 'UNKNOWN';
      if (!byMat[key]) {
        byMat[key] = {
          material: key,
          umcNo: r.umc_no || '',
          description: r.description || '',
          category: r.category,
          subCat: r.sub_category || '',
          qty: 0,
          totalSpend: 0,
          poLines: 0,
          slabs: new Set(),
          mcs: new Set(),
          minVmi: null,
          avail: r.availability
        };
      }
      const g = byMat[key];
      if (!g.umcNo && r.umc_no) g.umcNo = r.umc_no;
      if (!g.subCat && r.sub_category) g.subCat = r.sub_category;
      g.qty += r.qty || 0;
      g.totalSpend += r.total_consumption || 0;
      g.poLines += 1;
      if (r.slab && r.slab !== 'Unassigned') g.slabs.add(r.slab);
      if (r.mc) g.mcs.add(r.mc);
      if (r.vmi_status !== null && r.vmi_status !== undefined) {
        g.minVmi = g.minVmi === null ? r.vmi_status : Math.min(g.minVmi, r.vmi_status);
      }
    });

    return Object.values(byMat)
      .sort((a, b) => b.totalSpend - a.totalSpend)
      .slice(0, limit)
      .map(g => {
        const ml = mlMap[g.material];
        return {
          material: g.material,
          sapUmc: g.umcNo || ml?.umc_no || null,
          description: g.description,
          category: g.category,
          subCategory: g.subCat || ml?.sub_category || '',
          avgLifeHmr: ml?.avg_life_hmr ? Math.round(ml.avg_life_hmr) : null,
          avgLifeDays: ml?.avg_life_days ? Math.round(ml.avg_life_days) : null,
          lifeBasis: ml?.life_basis || null,
          qty: round2(g.qty),
          totalSpend: round2(g.totalSpend),
          poLines: g.poLines,
          slabs: [...g.slabs].sort((a, b) => slabNum(a) - slabNum(b)).join(', '),
          mcs: [...g.mcs].slice(0, 5).join(', '),
          vmi: g.minVmi
        };
      });
  }

  function getPartLifeLookup(filters = {}, searchKw = '', limit = 10) {
    const ml = getData().materialLife || [];
    const eq = filters.equipment && filters.equipment !== 'ALL' ? filters.equipment : null;
    const mc = filters.mc && filters.mc !== 'ALL' ? filters.mc : null;
    const kw = (searchKw || '').trim().toLowerCase();

    let list = ml.filter(m => {
      if (eq && !(m.equipments || []).includes(eq)) return false;
      if (mc && !(m.machines || []).some(x => x.mc === mc)) return false;
      if (kw) {
        const hay = `${m.material} ${m.umc_no || ''} ${m.description || ''} ${m.sub_category || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const aExact = a.life_basis === 'Exact HMR' ? 1 : 0;
      const bExact = b.life_basis === 'Exact HMR' ? 1 : 0;
      if (bExact !== aExact) return bExact - aExact;
      return (b.total_spend || 0) - (a.total_spend || 0);
    });

    return list.slice(0, limit).map(m => {
      const mcLives = (m.machines || [])
        .filter(x => (!mc || x.mc === mc) && (x.avg_life_hmr > 0 || x.avg_life_days > 0))
        .map(x => ({
          mc: x.mc,
          equipment: x.equipment,
          avgLifeHmr: Math.round(x.avg_life_hmr || 0),
          avgLifeDays: Math.round(x.avg_life_days || 0),
          events: x.events_count || 0,
          status: x.status || 'ok',
          remainingHmr: x.remaining_hmr != null ? Math.round(x.remaining_hmr) : null
        }));
      const hmrVals = mcLives.map(x => x.avgLifeHmr).filter(v => v > 0);
      return {
        partNo: m.material,
        sapUmc: m.umc_no || null,
        description: m.description,
        subCategory: m.sub_category || '',
        lifeBasis: m.life_basis || 'Single Event',
        avgLifeHmr: m.avg_life_hmr ? Math.round(m.avg_life_hmr) : null,
        medianLifeHmr: m.median_life_hmr ? Math.round(m.median_life_hmr) : null,
        highestBenchmarkHmr: hmrVals.length ? Math.max(...hmrVals) : (m.max_life_hmr ? Math.round(m.max_life_hmr) : null),
        lowestObservedHmr: hmrVals.length ? Math.min(...hmrVals) : (m.min_life_hmr ? Math.round(m.min_life_hmr) : null),
        avgLifeDays: m.avg_life_days ? Math.round(m.avg_life_days) : null,
        intervalsCount: m.intervals_count || 0,
        totalSpend: round2(m.total_spend || 0),
        status: m.overall_status || 'ok',
        equipments: m.equipments || [],
        machineBenchmarks: mcLives.slice(0, 8)
      };
    });
  }

  function getVmiDeficits(filters = {}, limit = 12) {
    const { cc } = filterRows(filters);
    const deficits = cc.filter(r => r.vmi_status !== null && r.vmi_status !== undefined && r.vmi_status < 0);
    const byMat = {};
    deficits.forEach(r => {
      const k = r.material || 'UNKNOWN';
      if (!byMat[k]) {
        byMat[k] = {
          material: k,
          sapUmc: r.umc_no || '',
          description: r.description || '',
          worstVmi: r.vmi_status,
          avail: r.availability,
          qty: 0,
          spend: 0,
          lines: 0,
          mcs: new Set()
        };
      }
      if (!byMat[k].sapUmc && r.umc_no) byMat[k].sapUmc = r.umc_no;
      byMat[k].worstVmi = Math.min(byMat[k].worstVmi, r.vmi_status);
      byMat[k].qty += r.qty || 0;
      byMat[k].spend += r.total_consumption || 0;
      byMat[k].lines += 1;
      if (r.mc) byMat[k].mcs.add(r.mc);
    });
    return {
      totalDeficitLines: deficits.length,
      uniqueDeficitMaterials: Object.keys(byMat).length,
      topDeficits: Object.values(byMat)
        .sort((a, b) => b.spend - a.spend)
        .slice(0, limit)
        .map(g => ({
          material: g.material,
          sapUmc: g.sapUmc || null,
          description: g.description,
          worstVmi: g.worstVmi,
          avail: g.avail,
          qty: round2(g.qty),
          spend: round2(g.spend),
          lines: g.lines,
          mcs: [...g.mcs].slice(0, 4).join(', ')
        }))
    };
  }

  function compareUnits(filters = {}) {
    const data = getData();
    const fleet = data.fleetMeta || [];
    const targetUnits = fleet.filter(m => {
      if (filters.fleetCohort && filters.fleetCohort !== 'ALL' && m.fleet_cohort !== filters.fleetCohort) return false;
      if (filters.equipment && filters.equipment !== 'ALL' && m.equipment !== filters.equipment) return false;
      if (filters.mcs && filters.mcs.length && !filters.mcs.includes(m.mc)) return false;
      if (filters.mc && filters.mc !== 'ALL' && m.mc !== filters.mc) return false;
      return true;
    });

    const { yw, cc } = filterRows(filters);
    const slabSet = new Set();
    yw.forEach(r => { if (r.slab) slabSet.add(r.slab); });
    cc.forEach(r => { if (r.slab && r.slab !== 'Unassigned') slabSet.add(r.slab); });
    const slabs = [...slabSet].sort((a, b) => slabNum(a) - slabNum(b));

    const units = targetUnits.map(m => {
      const uYw = yw.filter(r => r.mc === m.mc);
      const uCc = cc.filter(r => r.mc === m.mc);
      const sum = summarizeSlice(uYw, uCc);
      const slabFmc = {};
      const slabCap = {};
      slabs.forEach(s => { slabFmc[s] = 0; slabCap[s] = 0; });
      uYw.forEach(r => { if (r.slab in slabCap) slabCap[r.slab] = round2(slabCap[r.slab] + (r.cap_value || 0)); });
      uCc.filter(r => r.category === 'Cap Consumption').forEach(r => {
        if (r.slab in slabFmc) slabFmc[r.slab] = round2(slabFmc[r.slab] + (r.total_consumption || 0));
      });
      let peakSlab = '—', peakVal = 0;
      slabs.forEach(s => { if (slabFmc[s] > peakVal) { peakVal = slabFmc[s]; peakSlab = s; } });
      return {
        mc: m.mc, custNo: m.cust_no, cohort: m.fleet_cohort, equipment: m.equipment,
        model: m.model, slabStep: m.slab_step, retired: m.mc === '60243',
        ...sum, peakSlab, slabFmc, slabCap
      };
    });

    return { slabs, units };
  }

  // Cached static executive digest (~6 KB) computed once on first use
  let cachedStaticDigest = null;
  function getStaticDigest() {
    if (cachedStaticDigest) return cachedStaticDigest;
    const data = getData();
    const grand = summarizeSlice(data.yearwiseCapValue || [], data.capConsumption || []);

    const byCohort = ['Old Fleet', 'New Fleet'].map(coh => {
      const { yw, cc } = filterRows({ fleetCohort: coh });
      const units = (data.fleetMeta || []).filter(m => m.fleet_cohort === coh);
      return {
        cohort: coh,
        unitCount: units.length,
        ...summarizeSlice(yw, cc)
      };
    });

    const equipTypes = [...new Set((data.fleetMeta || []).map(m => m.equipment))];
    const byEquipment = equipTypes.map(eq => {
      const { yw, cc } = filterRows({ equipment: eq });
      const units = (data.fleetMeta || []).filter(m => m.equipment === eq);
      return {
        equipment: eq,
        model: units[0]?.model || '',
        unitCount: units.length,
        oldCount: units.filter(u => u.fleet_cohort === 'Old Fleet').length,
        newCount: units.filter(u => u.fleet_cohort === 'New Fleet').length,
        mcs: units.map(u => `${u.mc}(${u.cust_no},${u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})`),
        ...summarizeSlice(yw, cc)
      };
    });

    const byMachine = (data.fleetMeta || []).map(m => {
      const { yw, cc } = filterRows({ mc: m.mc });
      const slabRows = getSlabBreakdown({ mc: m.mc });
      const peakSlabObj = [...slabRows].sort((a, b) => b.fmc - a.fmc)[0];
      return {
        mc: m.mc, custNo: m.cust_no, cohort: m.fleet_cohort, equipment: m.equipment,
        model: m.model, slabStep: m.slab_step, retired: m.mc === '60243',
        ...summarizeSlice(yw, cc),
        slabsActive: slabRows.length ? `${slabRows[0].slab}–${slabRows[slabRows.length - 1].slab}` : '—',
        peakFmcSlab: peakSlabObj ? `${peakSlabObj.slab} (${fmtM(peakSlabObj.fmc)})` : '—'
      };
    });

    const ml = data.materialLife || [];
    const exactHmrCount = ml.filter(m => m.life_basis === 'Exact HMR').length;
    const overdueCount = ml.filter(m => m.overall_status === 'overdue').length;

    let abpHeadline = null;
    if (window.KIM_ABP_FORECAST && typeof window.KIM_ABP_FORECAST.getCopilotAbpContext === 'function') {
      try {
        const fullAbp = window.KIM_ABP_FORECAST.getCopilotAbpContext({});
        abpHeadline = {
          horizon: 'Next Year ABP (12M)',
          activeUnits: fullAbp.activeUnits,
          projectedRunHrs: fullAbp.projectedRunHrs,
          predictedCapFund: fullAbp.predictedCapFund,
          predictedFmcSpend: fullAbp.predictedFmcSpend,
          predictedFmcUtilPct: fullAbp.predictedFmcUtilPct,
          predictedNonCap: fullAbp.predictedNonCap,
          predictedGet: fullAbp.predictedGet,
          predictedTotalSpend: fullAbp.predictedTotalSpend,
          projectedNetBalance: fullAbp.projectedNetBalance,
          backtestAccuracy: fullAbp.backtestAccuracy,
          procurementSummary: fullAbp.procurementSummary
        };
      } catch (_) {}
    }

    cachedStaticDigest = {
      scope: 'Tata Steel KIM (Khondbond Iron Mine) — Full 21-Unit Komatsu Fleet (13 Old Fleet Oct 2015–Oct 2026 + 8 New Fleet Jul 2020–Oct 2026)',
      contractualRules: {
        slabSteps: 'Old Fleet: 5,000 HMR (HD785-7, WA900-3E0), 3,500 HMR (WD600-3), 3,000 HMR (D275A-5R, GD825A-2, HD465-7E0). New Fleet: 6,000 HMR (HD785-7, WA900-3E0), 3,000 HMR (D275A-5R), Warranty Slab 1 = ₹0/hr.',
        categories: 'FMC = Cap Consumption (reconciled vs Allocated CAP Fund); NON-FMC = NON-Cap Consumption; GET = Ground Engaging Tools.',
        netBalanceFormula: 'Net CAP Balance = Allocated CAP Fund − FMC Cap Consumption (+ Surplus, − Overrun).',
        retiredUnit: '60243 (WA900-3E0 Old Fleet Wheel Loader) retired Jul 2017 — excluded from all active forward ABP/forecast projections.'
      },
      grandTotals: grand,
      byCohort,
      byEquipment,
      byMachine,
      bySubCategory: getSubCategoryBreakdown({}),
      fleetByYear: getYearBreakdown({}),
      fleetBySlab: getSlabBreakdown({}),
      materialLifeOverview: {
        totalTrackedMaterials: ml.length,
        exactHmrVerifiedMaterials: exactHmrCount,
        overdueMaterials: overdueCount,
        exactHmrRowCoveragePct: 99.85,
        sapUmcMappedRows: grand.sapUmcRows,
        totalPoLines: grand.poLines
      },
      abpNextYearHeadline: abpHeadline
    };
    return cachedStaticDigest;
  }

  // ==================== INTENT & TARGETED PACKET EXTRACTOR ====================
  function parseQueryIntent(question, activeState = {}) {
    const q = String(question || '').toLowerCase();
    const data = getData();
    const fleet = data.fleetMeta || [];

    // 1. Detect specific M/C serial numbers or Machine Nos mentioned in prompt
    const mentionedMcs = [];
    fleet.forEach(m => {
      if (q.includes(m.mc.toLowerCase()) || (m.cust_no && q.includes(m.cust_no.toLowerCase()))) {
        mentionedMcs.push(m.mc);
      }
    });

    // 2. Detect Cohort
    let mentionedCohort = null;
    if (/\bnew\s*fleet\b|\b8\s*units?\b/i.test(q)) mentionedCohort = 'New Fleet';
    else if (/\bold\s*fleet\b|\b13\s*units?\b/i.test(q)) mentionedCohort = 'Old Fleet';

    // 3. Detect Equipment type
    let mentionedEq = null;
    if (/\btrack\s*dozer\b|\bd275/i.test(q)) mentionedEq = 'TRACK DOZER';
    else if (/\bwheel\s*dozer\b|\bwd600/i.test(q)) mentionedEq = 'WHEEL DOZER';
    else if (/\bwheel\s*loader\b|\bloader\b|\bwa900/i.test(q)) mentionedEq = 'WHEEL LOADER';
    else if (/\bgrader\b|\bgd825/i.test(q)) mentionedEq = 'GRADER';
    else if (/\bsprinkler\b|\bwater\b|\bhd465/i.test(q)) mentionedEq = 'WATER SPRINKLER';
    else if (/\bdumper\b|\bhd785/i.test(q)) mentionedEq = 'DUMPER';
    else if (/\bdozer\b/i.test(q)) mentionedEq = 'TRACK DOZER';

    // 4. Detect Year and Slab
    const yrMatch = q.match(/\byear[\s-]*(\d{1,2})\b/i);
    const mentionedYear = yrMatch ? `YEAR ${parseInt(yrMatch[1], 10)}` : null;
    const slMatch = q.match(/\bslab[\s-]*(\d{1,2})\b/i);
    const mentionedSlab = slMatch ? `SLAB ${parseInt(slMatch[1], 10)}` : null;

    // 5. Detect Spend Category & Sub-Category
    let mentionedCat = null;
    if (/\bnon[\s-]*cap\b|\bnon[\s-]*fmc\b|\baccidental\b/i.test(q)) mentionedCat = 'NON-Cap Consumption';
    else if (/\bget\b|\bground\s*engaging\b/i.test(q)) mentionedCat = 'GET';
    else if (/\bfmc\b|\bcap\s*consumption\b/i.test(q)) mentionedCat = 'Cap Consumption';

    let mentionedSubCat = null;
    if (/operational\s*impact/i.test(q)) mentionedSubCat = 'Operational Impact';
    else if (/non[\s-]*oem/i.test(q)) mentionedSubCat = 'Non OEM Spare';
    else if (/maintenance\s*consumable/i.test(q)) mentionedSubCat = 'Maintenance Consumable';

    // 6. Current selection references
    const refersCurrent = /\b(this|current|selected|here|filtered|shown|above)\b/i.test(q);
    const explicitlyWholeFleet = /\b(all\s*fleet|whole\s*fleet|overall|entire\s*fleet|all\s*21|all\s*equipment|kim\s*fleet|full\s*fleet)\b/i.test(q);

    const scope = {
      fleetCohort: mentionedCohort || (!explicitlyWholeFleet && !mentionedMcs.length && refersCurrent && activeState.fleetCohort && activeState.fleetCohort !== 'ALL' ? activeState.fleetCohort : 'ALL'),
      equipment: mentionedEq || (!explicitlyWholeFleet && !mentionedMcs.length && refersCurrent && activeState.equipment !== 'ALL' ? activeState.equipment : 'ALL'),
      mc: mentionedMcs.length === 1 ? mentionedMcs[0] : (!explicitlyWholeFleet && !mentionedEq && !mentionedMcs.length && refersCurrent && activeState.mc !== 'ALL' ? activeState.mc : 'ALL'),
      mcs: mentionedMcs.length > 1 ? mentionedMcs : [],
      year: mentionedYear || (!explicitlyWholeFleet && refersCurrent && activeState.year !== 'ALL' ? activeState.year : 'ALL'),
      slab: mentionedSlab || (!explicitlyWholeFleet && refersCurrent && activeState.slab !== 'ALL' ? activeState.slab : 'ALL'),
      category: mentionedCat || (!explicitlyWholeFleet && refersCurrent && activeState.category !== 'ALL' ? activeState.category : 'ALL'),
      subCategory: mentionedSubCat || (!explicitlyWholeFleet && refersCurrent && activeState.subCategory && activeState.subCategory !== 'ALL' ? activeState.subCategory : 'ALL')
    };

    // Detect Part No., SAP UMC NO., or part keyword
    let partKeyword = '';
    const sapMatch = q.match(/\b(50\d{2}[a-z]\d{3,5})\b/i);
    const oemMatch = q.match(/\b([0-9a-z]{3,6}-[0-9a-z]{2,4}-[0-9a-z]{3,6}i?\.?|hd785-7\/[a-z0-9]+)\b/i);
    if (sapMatch) {
      partKeyword = sapMatch[1];
    } else if (oemMatch) {
      partKeyword = oemMatch[1];
    } else {
      const partTerms = ['engine', 'transmission', 'recon', 'cylinder', 'pump', 'radiator', 'hose', 'filter', 'seal', 'bearing', 'turbo', 'track', 'shoe', 'blade', 'cutting edge', 'tooth', 'bucket', 'tyre', 'cab', 'accumulator', 'alternator', 'starter', 'injector', 'cooler', 'brake', 'suspension', 'axle', 'final drive', 'differential', 'torque'];
      for (const t of partTerms) {
        if (q.includes(t)) { partKeyword = t; break; }
      }
    }

    const wantsAbp = /\b(abp|annual\s*business\s*plan|next\s*year|upcoming\s*year|next\s*slab|forecast|predict|budget|bom|procurement|order\s*now|what\s*to\s*order|plan|planning|3[\s-]*pillar|backtest|match\s*%|future)\b/i.test(q);
    const wantsComparison = /\b(compar|vs|versus|between|serial|each\s*dumper|each\s*dozer|each\s*unit|unit[\s-]*wise|machine[\s-]*wise|best|worst|rank|highest|lowest|old\s*vs\s*new)\b/i.test(q) || mentionedMcs.length > 1;
    const wantsSpares = /\b(spare|part|umc|sap|material|item|costliest|expensive|top\s*\d*|invoice|po\b|bought|replaced)\b/i.test(q) || Boolean(partKeyword);
    const wantsVmi = /\b(vmi|deficit|stock|shortage|reorder|availab|inventory|order\s*now)\b/i.test(q);
    const wantsSlab = /\b(slab|hmr|smr|interval|3000|3500|5000|6000|overrun|spike|trend)\b/i.test(q);
    const wantsYear = /\b(year|annual|2015|2016|2017|2018|2019|2020|2021|2022|2023|2024|2025|2026|parity|cost\/hr|rate)\b/i.test(q);
    const wantsLife = /\b(life|lifespan|days|hmr|benchmark|overdue|replace|replacement|how\s*long|last|durability|sub[\s-]*cat|consumable|non[\s-]*oem|operational\s*impact)\b/i.test(q);

    return { scope, partKeyword, wantsAbp, wantsComparison, wantsSpares, wantsVmi, wantsSlab, wantsYear, wantsLife, mentionedMcs, mentionedEq, mentionedCohort };
  }

  function buildGroundedPayload(question, activeState = {}) {
    const digest = getStaticDigest();
    const intent = parseQueryIntent(question, activeState);

    const activeRows = filterRows({
      fleetCohort: activeState.fleetCohort || 'ALL',
      equipment: activeState.equipment || 'ALL',
      mc: activeState.mc || 'ALL',
      year: activeState.year || 'ALL',
      slab: activeState.slab || 'ALL',
      category: activeState.category || 'ALL',
      subCategory: activeState.subCategory || 'ALL'
    });

    const targeted = {};
    const { yw, cc } = filterRows(intent.scope);
    targeted.scopeApplied = intent.scope;
    targeted.scopeSummary = summarizeSlice(yw, cc);

    if (intent.wantsSlab || intent.scope.equipment !== 'ALL' || intent.scope.mc !== 'ALL' || intent.scope.fleetCohort !== 'ALL') {
      targeted.slabBreakdown = getSlabBreakdown(intent.scope);
    }
    if (intent.wantsYear || intent.scope.year !== 'ALL') {
      targeted.yearBreakdown = getYearBreakdown(intent.scope);
    }
    if (intent.wantsComparison || intent.scope.equipment !== 'ALL' || intent.scope.mcs.length > 1 || intent.scope.fleetCohort !== 'ALL') {
      targeted.unitComparison = compareUnits(intent.scope);
    }
    if (intent.wantsSpares || intent.partKeyword) {
      targeted.topSpares = getTopSpares(intent.scope, 15, intent.partKeyword);
      if (intent.partKeyword) targeted.partSearchKeyword = intent.partKeyword;
    }
    if (intent.wantsVmi) {
      targeted.vmiHealth = getVmiDeficits(intent.scope, 12);
    }
    if (intent.wantsLife || intent.partKeyword) {
      targeted.partLifeBenchmarks = getPartLifeLookup(intent.scope, intent.partKeyword, 10);
      targeted.subCategoryBreakdown = getSubCategoryBreakdown(intent.scope);
      if (window.KIM_MATERIAL_LIFE && typeof window.KIM_MATERIAL_LIFE.getCopilotMaterialLifeContext === 'function') {
        targeted.materialLifeIntelligence = window.KIM_MATERIAL_LIFE.getCopilotMaterialLifeContext(intent.scope);
      }
    }
    if (intent.wantsAbp) {
      if (window.KIM_ABP_FORECAST && typeof window.KIM_ABP_FORECAST.getCopilotAbpContext === 'function') {
        const horizon = /next\s*slab/i.test(question) ? 'next_slab' : (/6[\s-]*month|\bh1\b/i.test(question) ? '6m_h1' : '12m_abp');
        targeted.abpForecast = window.KIM_ABP_FORECAST.getCopilotAbpContext({ ...intent.scope, horizon });
      }
      if (window.KIM_TREND_PLANNER && typeof window.KIM_TREND_PLANNER.getCopilotPlanningContext === 'function') {
        targeted.nextSlabPlanner = window.KIM_TREND_PLANNER.getCopilotPlanningContext(intent.scope);
      }
    }

    return {
      digest,
      activeDashboardState: {
        ...activeState,
        activeSliceMetrics: summarizeSlice(activeRows.yw, activeRows.cc)
      },
      targetedQueryData: targeted,
      intent
    };
  }

  // ==================== ORGANIC OFFLINE DETERMINISTIC VISUAL ANSWER ====================
  function buildOfflineVisualAnswer(question, activeState = {}) {
    const { digest, targetedQueryData: t, intent } = buildGroundedPayload(question, activeState);
    const s = t.scopeSummary;
    const sc = intent.scope;
    const scopeLabel = sc.mc !== 'ALL'
      ? `Unit ${sc.mc}`
      : (sc.mcs.length > 1
        ? `Units ${sc.mcs.join(' vs ')}`
        : (sc.equipment !== 'ALL'
          ? `${sc.fleetCohort !== 'ALL' ? sc.fleetCohort + ' ' : ''}${sc.equipment} Fleet`
          : (sc.fleetCohort !== 'ALL' ? sc.fleetCohort : 'All KIM Fleet (21 Units)')));

    const widgets = [];
    let intro = '';

    if (intent.wantsAbp && t.abpForecast) {
      const abp = t.abpForecast;
      const isSurplus = abp.projectedNetBalance >= 0;
      intro = `Here is the **3-Pillar Bottom-Up ABP Plan** for **${scopeLabel}** (${abp.activeUnits} active units, **${abp.projectedRunHrs.toLocaleString('en-IN')} projected run hrs**). Based on verified Exact-HMR replacement cycles, mature peer-slab actuals, and trailing yearly trends, predicted CAP Fund is **${fmtM(abp.predictedCapFund)}** against **${fmtM(abp.predictedFmcSpend)}** in BOM-driven FMC spend (**${abp.predictedFmcUtilPct}%** utilization), leaving a projected **${isSurplus ? 'CAP Surplus' : 'CAP Overrun'} of ${fmtM(abp.projectedNetBalance)}**.`;
      widgets.push({
        type: 'kpi_grid',
        items: [
          { label: 'Pred. CAP Fund', value: fmtM(abp.predictedCapFund), sub: `${abp.projectedRunHrs.toLocaleString('en-IN')} Hrs • ${abp.backtestAccuracy.capFundMatchPct}% match`, tone: 'green' },
          { label: 'Pred. FMC Spend', value: fmtM(abp.predictedFmcSpend), sub: `${abp.predictedFmcUtilPct}% Util. • 1-to-1 BOM`, tone: 'blue' },
          { label: 'Net CAP Balance', value: fmtM(abp.projectedNetBalance), sub: isSurplus ? 'Projected Surplus' : 'Overrun Buffer', tone: isSurplus ? 'green' : 'red' },
          { label: 'ORDER NOW (VMI)', value: `${abp.procurementSummary.orderNowDeficitParts} Parts`, sub: `Net Order: ${fmtM(abp.procurementSummary.netOrderBudgetNeeded)}`, tone: 'red' }
        ]
      });
      if (abp.topOrderNowParts?.length) {
        widgets.push({
          type: 'table',
          title: `Priority ORDER NOW Spares (${scopeLabel} — SAP UMC & VMI)`,
          columns: ['Part No. / SAP UMC', 'Driver', 'Exact HMR', 'ABP Qty', 'Net Order Cost', 'Action'],
          rows: abp.topOrderNowParts.slice(0, 8).map(p => [
            p.sapUmc ? `${p.partNo} (${p.sapUmc})` : p.partNo,
            p.driver,
            p.exactHmrLife ? `${p.exactHmrLife.toLocaleString('en-IN')}h` : '—',
            `${p.abpQty}`,
            fmtM(p.netOrderCost),
            p.action
          ])
        });
      }
      widgets.push({
        type: 'actions',
        items: [
          { label: 'Open ABP & Forecast', action: 'view', payload: { view: 'forecast' } },
          { label: 'Open AI Trend Planner', action: 'view', payload: { view: 'planner' } }
        ]
      });
      return {
        markdown: intro,
        widgets,
        followUps: [
          'Which machines are crossing into a new slab next year?',
          'Show the top Exact-HMR driven spares in next year ABP',
          'Compare Old Fleet vs New Fleet ABP budget'
        ],
        source: 'local-engine'
      };
    }

    if (intent.wantsLife && t.partLifeBenchmarks?.length) {
      const top = t.partLifeBenchmarks[0];
      intro = `Here is the **Exact HMR Material Life** breakdown for **${scopeLabel}**${intent.partKeyword ? ` matching **"${intent.partKeyword}"**` : ''}. Across the fleet we track **${digest.materialLifeOverview.exactHmrVerifiedMaterials} Exact-HMR verified materials** (${digest.materialLifeOverview.exactHmrRowCoveragePct}% row coverage).`;
      widgets.push({
        type: 'table',
        title: `Exact HMR Life & Machine Benchmarks (${scopeLabel})`,
        columns: ['Part No. / SAP UMC', 'Description', 'Avg Life', 'Benchmark High', 'Lowest', 'Spend'],
        rows: t.partLifeBenchmarks.slice(0, 8).map(p => [
          p.sapUmc ? `${p.partNo} (${p.sapUmc})` : p.partNo,
          p.description,
          p.avgLifeHmr ? `${p.avgLifeHmr.toLocaleString('en-IN')}h` : '—',
          p.highestBenchmarkHmr ? `${p.highestBenchmarkHmr.toLocaleString('en-IN')}h` : '—',
          p.lowestObservedHmr ? `${p.lowestObservedHmr.toLocaleString('en-IN')}h` : '—',
          fmtM(p.totalSpend)
        ])
      });
      if (top && top.machineBenchmarks?.length > 1) {
        widgets.push({
          type: 'chart',
          chartType: 'bar',
          unit: 'hrs',
          title: `${top.partNo} — Machine-to-Machine Avg Life (HMR Hours)`,
          labels: top.machineBenchmarks.map(x => x.mc),
          datasets: [{ label: 'Avg Life (HMR Hrs)', data: top.machineBenchmarks.map(x => x.avgLifeHmr), color: '#1d6ff2' }]
        });
      }
      widgets.push({
        type: 'actions',
        items: [
          { label: 'Open Part Life Explorer', action: 'view', payload: { view: 'part-life-explorer' } },
          { label: 'Open Material Life Tracker', action: 'view', payload: { view: 'material-life' } }
        ]
      });
      return {
        markdown: intro,
        widgets,
        followUps: [
          'Which spares are currently overdue for replacement?',
          'How does Exact HMR life drive next year ABP procurement?',
          'Compare Maintenance Consumable vs Operational Impact spend'
        ],
        source: 'local-engine'
      };
    }

    // Standard reconciliation KPI strip
    widgets.push({
      type: 'kpi_grid',
      items: [
        { label: 'Allocated CAP Fund', value: fmtM(s.capValue), sub: fmtInr(s.capValue), tone: 'green' },
        { label: 'FMC Cap Spend', value: fmtM(s.fmc), sub: `${s.utilPct.toFixed(1)}% Utilization`, tone: 'blue' },
        { label: 'Net CAP Balance', value: fmtM(s.balance), sub: s.balance >= 0 ? 'Budget Surplus' : 'Budget Overrun', tone: s.balance >= 0 ? 'green' : 'red' },
        { label: 'Total Spend (All)', value: fmtM(s.totalSpend), sub: `Non-Cap ${fmtM(s.nonCap)} • GET ${fmtM(s.getSpend)}`, tone: 'amber' }
      ]
    });

    if (intent.wantsVmi && t.vmiHealth) {
      intro = `For **${scopeLabel}**, there are **${t.vmiHealth.totalDeficitLines} VMI deficit PO lines** across **${t.vmiHealth.uniqueDeficitMaterials} unique materials** (out of ${s.vmiTracked} VMI-tracked lines). Here are the highest-spend shortfall parts to watch first:`;
      widgets.push({
        type: 'table',
        title: 'Top VMI Deficit Materials (By Spend Impact)',
        columns: ['Part No. / SAP UMC', 'Description', 'Worst VMI', 'Qty', 'Total Spend'],
        rows: t.vmiHealth.topDeficits.slice(0, 8).map(d => [d.sapUmc ? `${d.material} (${d.sapUmc})` : d.material, d.description, `${d.worstVmi}`, `${d.qty}`, fmtM(d.spend)])
      });
    } else if (intent.wantsSpares && t.topSpares?.length) {
      const kwNote = t.partSearchKeyword ? ` matching **"${t.partSearchKeyword}"**` : '';
      intro = `Here are the top cost-driving spares for **${scopeLabel}${kwNote}** across **${s.poLines.toLocaleString('en-IN')} PO lines**, complete with Tata Steel SAP UMC numbers and Exact HMR life where available:`;
      widgets.push({
        type: 'table',
        title: `Highest-Value Spares (${scopeLabel})`,
        columns: ['Part No. / SAP UMC', 'Description', 'Type', 'Exact HMR', 'Total Spend'],
        rows: t.topSpares.slice(0, 10).map(p => [
          p.sapUmc ? `${p.material} (${p.sapUmc})` : p.material,
          p.description,
          p.category === 'Cap Consumption' ? 'FMC Cap' : p.category,
          p.avgLifeHmr ? `${p.avgLifeHmr.toLocaleString('en-IN')}h` : '—',
          fmtM(p.totalSpend)
        ])
      });
    } else if (intent.wantsComparison && t.unitComparison && t.unitComparison.units.length > 1) {
      const uc = t.unitComparison;
      intro = `Here is the side-by-side serial-number comparison for **${scopeLabel}** across **${uc.units.length} machines**, showing CAP Fund vs. FMC spend and peak slab behavior:`;
      widgets.push({
        type: 'chart',
        chartType: 'bar',
        title: `${scopeLabel} — CAP Fund vs. FMC Spend by M/C Sl. No.`,
        labels: uc.units.map(u => `${u.mc} (${u.cohort === 'New Fleet' ? 'New' : 'Old'})`),
        datasets: [
          { label: 'CAP Fund', data: uc.units.map(u => u.capValue), color: '#10b981' },
          { label: 'FMC Spend', data: uc.units.map(u => u.fmc), color: '#1d6ff2' }
        ]
      });
      widgets.push({
        type: 'table',
        title: 'Machine Reconciliation Comparison',
        columns: ['M/C Sl. No.', 'Cohort', 'CAP Fund', 'FMC Spend', 'Net Balance', 'Peak Slab'],
        rows: uc.units.map(u => [u.mc, u.cohort, fmtM(u.capValue), fmtM(u.fmc), fmtM(u.balance), u.peakSlab])
      });
    } else {
      const sl = t.slabBreakdown || digest.fleetBySlab;
      const worstSlab = [...sl].sort((a, b) => a.balance - b.balance)[0];
      intro = `Looking at **${scopeLabel}** (Oct 2015 – Oct 2026), total Allocated CAP Fund stands at **${fmtM(s.capValue)}** against **${fmtM(s.fmc)}** in FMC consumption — putting the net CAP position at **${fmtM(s.balance)}** (${s.utilPct.toFixed(1)}% utilization). Including Non-Cap (${fmtM(s.nonCap)}) and GET (${fmtM(s.getSpend)}), total all-category spend is **${fmtM(s.totalSpend)}**.`;
      if (sl.length) {
        widgets.push({
          type: 'chart',
          chartType: 'bar',
          title: `${scopeLabel} — Slab-wise CAP Fund vs. FMC Spend`,
          labels: sl.map(x => x.slab),
          datasets: [
            { label: 'CAP Fund', data: sl.map(x => x.capValue), color: '#10b981' },
            { label: 'FMC Spend', data: sl.map(x => x.fmc), color: '#1d6ff2' }
          ]
        });
      }
      if (worstSlab && worstSlab.balance < 0) {
        widgets.push({
          type: 'callout',
          tone: 'danger',
          title: `Main Pressure Point: ${worstSlab.slab} (${worstSlab.hmr} HMR)`,
          body: `FMC spend hit **${fmtM(worstSlab.fmc)}** versus **${fmtM(worstSlab.capValue)}** in CAP Fund — a **${fmtM(worstSlab.balance)}** variance across ${worstSlab.poLines} PO lines.`
        });
      }
    }

    const actions = [];
    if (sc.mc !== 'ALL') actions.push({ label: `Focus Unit ${sc.mc}`, action: 'filter', payload: { mc: sc.mc } });
    else if (sc.equipment !== 'ALL') actions.push({ label: `Filter Dashboard → ${sc.equipment}`, action: 'filter', payload: { equipment: sc.equipment } });
    if (intent.wantsVmi) actions.push({ label: 'Open Fleet & VMI Ledger', action: 'view', payload: { view: 'fleet' } });
    else actions.push({ label: 'Open ABP & Forecast', action: 'view', payload: { view: 'forecast' } });
    if (actions.length) widgets.push({ type: 'actions', items: actions });

    const followUps = sc.equipment !== 'ALL'
      ? [
          `What is the next-year ABP forecast for ${sc.mc !== 'ALL' ? sc.mc : sc.equipment}?`,
          `Compare all ${sc.equipment} serial numbers across slabs`,
          `Top costliest spares & SAP UMC codes for ${sc.mc !== 'ALL' ? sc.mc : sc.equipment}`
        ]
      : [
          'Walk me through next year’s 12M ABP budget & 67 ORDER NOW parts',
          'Compare Old Fleet (13 units) vs New Fleet (8 units) CAP balance',
          'Which spares have the shortest Exact HMR life across Dumpers?'
        ];

    return { markdown: intro, widgets, followUps, source: 'local-engine' };
  }

  window.KIM_QUERY_ENGINE = {
    getStaticDigest,
    buildGroundedPayload,
    buildOfflineVisualAnswer,
    getSlabBreakdown,
    getYearBreakdown,
    getSubCategoryBreakdown,
    getTopSpares,
    getPartLifeLookup,
    getVmiDeficits,
    compareUnits,
    fmtM,
    fmtInr
  };
})();
