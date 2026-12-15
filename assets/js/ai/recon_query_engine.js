// ============================================================================
// KIM AI COPILOT — LOCAL DETERMINISTIC ANALYTICS & GROUNDING ENGINE (<5ms)
// Computes exact paisa-level rollups from window.RECON_DATA for both:
//   1. Single-round-trip grounded context injection to Gemini / Groq streaming
//   2. Instant offline fallback visual answers (KPI cards, charts, tables)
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
    return window.RECON_DATA || { fleetMeta: [], yearwiseCapValue: [], capConsumption: [] };
  }

  function filterRows(filters = {}) {
    const data = getData();
    const eq = filters.equipment && filters.equipment !== 'ALL' ? filters.equipment : null;
    const mcs = Array.isArray(filters.mcs) && filters.mcs.length ? new Set(filters.mcs) : null;
    const mc = filters.mc && filters.mc !== 'ALL' ? filters.mc : null;
    const year = filters.year && filters.year !== 'ALL' ? filters.year : null;
    const slab = filters.slab && filters.slab !== 'ALL' ? filters.slab : null;
    const category = filters.category && filters.category !== 'ALL' ? filters.category : null;

    const yw = data.yearwiseCapValue.filter(r => {
      if (eq && r.equipment !== eq) return false;
      if (mc && r.mc !== mc) return false;
      if (mcs && !mcs.has(r.mc)) return false;
      if (year && r.year !== year) return false;
      if (slab && r.slab !== slab) return false;
      return true;
    });

    const cc = data.capConsumption.filter(r => {
      if (eq && r.equipment !== eq) return false;
      if (mc && r.mc !== mc) return false;
      if (mcs && !mcs.has(r.mc)) return false;
      if (year && r.year !== year) return false;
      if (slab && r.slab !== slab) return false;
      if (category && r.category !== category) return false;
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

    return {
      capValue, fmc, nonCap, getSpend, totalSpend, balance, utilPct,
      runHrs, maxSmr, smrRows: yw.length, poLines: cc.length,
      vmiTracked: trackedVmi.length, vmiDeficits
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

  function getTopSpares(filters = {}, limit = 12, searchKw = '') {
    const { cc } = filterRows(filters);
    const kw = (searchKw || '').trim().toLowerCase();
    const filtered = kw
      ? cc.filter(r => `${r.material} ${r.description} ${r.po_no} ${r.inv_no} ${r.category}`.toLowerCase().includes(kw))
      : cc;

    const byMat = {};
    filtered.forEach(r => {
      const key = r.material || 'UNKNOWN';
      if (!byMat[key]) {
        byMat[key] = {
          material: key,
          description: r.description || '',
          category: r.category,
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
      .map(g => ({
        material: g.material,
        description: g.description,
        category: g.category,
        qty: round2(g.qty),
        totalSpend: round2(g.totalSpend),
        poLines: g.poLines,
        slabs: [...g.slabs].sort((a, b) => slabNum(a) - slabNum(b)).join(', '),
        mcs: [...g.mcs].slice(0, 4).join(', '),
        vmi: g.minVmi
      }));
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
          description: r.description || '',
          worstVmi: r.vmi_status,
          avail: r.availability,
          qty: 0,
          spend: 0,
          lines: 0,
          mcs: new Set()
        };
      }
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
        mc: m.mc, custNo: m.cust_no, equipment: m.equipment, model: m.model, slabStep: m.slab_step,
        ...sum, peakSlab, slabFmc, slabCap
      };
    });

    return { slabs, units };
  }

  // Cached static executive digest (~3.5 KB) computed once on first use
  let cachedStaticDigest = null;
  function getStaticDigest() {
    if (cachedStaticDigest) return cachedStaticDigest;
    const data = getData();
    const grand = summarizeSlice(data.yearwiseCapValue, data.capConsumption);

    const equipTypes = [...new Set((data.fleetMeta || []).map(m => m.equipment))];
    const byEquipment = equipTypes.map(eq => {
      const { yw, cc } = filterRows({ equipment: eq });
      const units = (data.fleetMeta || []).filter(m => m.equipment === eq);
      return {
        equipment: eq,
        model: units[0]?.model || '',
        slabStep: units[0]?.slab_step || 0,
        unitCount: units.length,
        mcs: units.map(u => `${u.mc}(${u.cust_no})`),
        ...summarizeSlice(yw, cc)
      };
    });

    const byMachine = (data.fleetMeta || []).map(m => {
      const { yw, cc } = filterRows({ mc: m.mc });
      const slabRows = getSlabBreakdown({ mc: m.mc });
      const peakSlabObj = [...slabRows].sort((a, b) => b.fmc - a.fmc)[0];
      return {
        mc: m.mc, custNo: m.cust_no, equipment: m.equipment, model: m.model, slabStep: m.slab_step,
        ...summarizeSlice(yw, cc),
        slabsActive: slabRows.length ? `${slabRows[0].slab}–${slabRows[slabRows.length - 1].slab}` : '—',
        peakFmcSlab: peakSlabObj ? `${peakSlabObj.slab} (${fmtM(peakSlabObj.fmc)})` : '—'
      };
    });

    cachedStaticDigest = {
      scope: 'Tata Steel KIM (Khondbond Iron Mine) — Komatsu Old Fleet CAP Reconciliation (Oct 2015 – Oct 2026, YEAR 1–YEAR 12)',
      contractualRules: {
        slabSteps: 'HD785-7 Dumper & WA900-3E0 Wheel Loader = 5,000 HMR; WD600-3 Wheel Dozer = 3,500 HMR; D275A-5R Track Dozer, GD825A-2 Grader & HD465-7E0 Water Sprinkler = 3,000 HMR',
        categories: 'FMC = Cap Consumption (reconciled against Allocated CAP Fund); NON-FMC = NON-Cap Consumption (Accidental/Improvements); GET = Ground Engaging Tools (separate category)',
        netBalanceFormula: 'Net CAP Balance = Allocated CAP Value (Fund) - FMC Cap Consumption (positive = Surplus, negative = Overrun)',
        capValueFormula: 'Monthly CAP Value = Run Hrs × Contractual Cost/Hr × USD Parity Factor (base 1 USD = Rs. 42)',
        nonFleetNote: '8 Non-FMC/GET invoice lines belong to non-fleet items (45309 D275A-5R GET ₹1.58M, Reclaimer ₹0.35M, Excavator ₹0.75M, Improvement ₹0.37M) included in Grand Total Spend.'
      },
      grandTotals: grand,
      byEquipment,
      byMachine,
      fleetByYear: getYearBreakdown({}),
      fleetBySlab: getSlabBreakdown({})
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

    // 2. Detect equipment type mentioned in prompt
    let mentionedEq = null;
    if (/\btrack\s*dozer\b|\bd275/i.test(q)) mentionedEq = 'TRACK DOZER';
    else if (/\bwheel\s*dozer\b|\bwd600/i.test(q)) mentionedEq = 'WHEEL DOZER';
    else if (/\bwheel\s*loader\b|\bloader\b|\bwa900/i.test(q)) mentionedEq = 'WHEEL LOADER';
    else if (/\bgrader\b|\bgd825/i.test(q)) mentionedEq = 'GRADER';
    else if (/\bsprinkler\b|\bwater\b|\bhd465/i.test(q)) mentionedEq = 'WATER SPRINKLER';
    else if (/\bdumper\b|\bhd785/i.test(q)) mentionedEq = 'DUMPER';
    else if (/\bdozer\b/i.test(q)) mentionedEq = 'TRACK DOZER';

    // 3. Detect Year and Slab
    const yrMatch = q.match(/\byear[\s-]*(\d{1,2})\b/i);
    const mentionedYear = yrMatch ? `YEAR ${parseInt(yrMatch[1], 10)}` : null;
    const slMatch = q.match(/\bslab[\s-]*(\d{1,2})\b/i);
    const mentionedSlab = slMatch ? `SLAB ${parseInt(slMatch[1], 10)}` : null;

    // 4. Detect Spend Category
    let mentionedCat = null;
    if (/\bnon[\s-]*cap\b|\bnon[\s-]*fmc\b|\baccidental\b/i.test(q)) mentionedCat = 'NON-Cap Consumption';
    else if (/\bget\b|\bground\s*engaging\b/i.test(q)) mentionedCat = 'GET';
    else if (/\bfmc\b|\bcap\s*consumption\b/i.test(q)) mentionedCat = 'Cap Consumption';

    // 5. Check if user is referring to current dashboard selection ("this", "current", "selected", "here")
    const refersCurrent = /\b(this|current|selected|here|filtered|shown|above)\b/i.test(q);
    const explicitlyWholeFleet = /\b(all\s*fleet|whole\s*fleet|overall|entire\s*fleet|all\s*13|all\s*equipment|kim\s*fleet)\b/i.test(q);

    // Resolve effective filter scope for targeted deep-dive packet
    const scope = {
      equipment: mentionedEq || (!explicitlyWholeFleet && !mentionedMcs.length && refersCurrent && activeState.equipment !== 'ALL' ? activeState.equipment : 'ALL'),
      mc: mentionedMcs.length === 1 ? mentionedMcs[0] : (!explicitlyWholeFleet && !mentionedEq && !mentionedMcs.length && refersCurrent && activeState.mc !== 'ALL' ? activeState.mc : 'ALL'),
      mcs: mentionedMcs.length > 1 ? mentionedMcs : [],
      year: mentionedYear || (!explicitlyWholeFleet && refersCurrent && activeState.year !== 'ALL' ? activeState.year : 'ALL'),
      slab: mentionedSlab || (!explicitlyWholeFleet && refersCurrent && activeState.slab !== 'ALL' ? activeState.slab : 'ALL'),
      category: mentionedCat || (!explicitlyWholeFleet && refersCurrent && activeState.category !== 'ALL' ? activeState.category : 'ALL')
    };

    // Detect part / spare search keyword
    let partKeyword = '';
    const partTerms = ['engine', 'transmission', 'recon', 'cylinder', 'pump', 'radiator', 'hose', 'filter', 'seal', 'bearing', 'turbo', 'track', 'shoe', 'blade', 'cutting edge', 'tooth', 'bucket', 'tyre', 'cab', 'accumulator', 'alternator', 'starter', 'injector', 'cooler', 'brake', 'suspension', 'axle', 'final drive', 'differential', 'torque'];
    for (const t of partTerms) {
      if (q.includes(t)) { partKeyword = t; break; }
    }
    const umcMatch = q.match(/\b([0-9a-z]{3,5}-[0-9a-z]{2,4}-[0-9a-z]{4,6}i?\.?)\b/i);
    if (umcMatch) partKeyword = umcMatch[1];

    const wantsComparison = /\b(compar|vs|versus|between|serial|each\s*dumper|each\s*dozer|each\s*unit|unit[\s-]*wise|machine[\s-]*wise|best|worst|rank|highest|lowest)\b/i.test(q) || mentionedMcs.length > 1;
    const wantsSpares = /\b(spare|part|umc|material|item|costliest|expensive|top\s*\d*|invoice|po\b|bought|replaced)\b/i.test(q) || Boolean(partKeyword);
    const wantsVmi = /\b(vmi|deficit|stock|shortage|reorder|availab|inventory)\b/i.test(q);
    const wantsSlab = /\b(slab|hmr|smr|interval|3000|3500|5000|overrun|spike|trend)\b/i.test(q);
    const wantsYear = /\b(year|annual|2015|2016|2017|2018|2019|2020|2021|2022|2023|2024|2025|2026|parity|cost\/hr|rate)\b/i.test(q);
    const wantsForecast = /\b(forecast|predict|future|next\s*slab|upcoming|budget|buffer|contingency|plan|order|procure|keep\s*in\s*stock|eta|countdown)\b/i.test(q);
    const wantsLife = /\b(life|lifespan|days|hmr|overdue|replace|replacement|sub[\s-]*cat|consumable|non[\s-]*oem|operational\s*impact|new\s*fleet|old\s*fleet|cohort)\b/i.test(q);

    return { scope, partKeyword, wantsComparison, wantsSpares, wantsVmi, wantsSlab, wantsYear, wantsForecast, wantsLife, mentionedMcs, mentionedEq };
  }

  function buildGroundedPayload(question, activeState = {}) {
    const digest = getStaticDigest();
    const intent = parseQueryIntent(question, activeState);

    // Always include active dashboard view summary
    const activeRows = filterRows({
      equipment: activeState.equipment || 'ALL',
      mc: activeState.mc || 'ALL',
      year: activeState.year || 'ALL',
      slab: activeState.slab || 'ALL',
      category: activeState.category || 'ALL'
    });

    const targeted = {};
    const { yw, cc } = filterRows(intent.scope);
    targeted.scopeApplied = intent.scope;
    targeted.scopeSummary = summarizeSlice(yw, cc);

    if (intent.wantsSlab || intent.scope.equipment !== 'ALL' || intent.scope.mc !== 'ALL') {
      targeted.slabBreakdown = getSlabBreakdown(intent.scope);
    }
    if (intent.wantsYear || intent.scope.year !== 'ALL') {
      targeted.yearBreakdown = getYearBreakdown(intent.scope);
    }
    if (intent.wantsComparison || intent.scope.equipment !== 'ALL' || intent.scope.mcs.length > 1) {
      targeted.unitComparison = compareUnits(intent.scope);
    }
    if (intent.wantsSpares || intent.partKeyword) {
      targeted.topSpares = getTopSpares(intent.scope, 15, intent.partKeyword);
      if (intent.partKeyword) targeted.partSearchKeyword = intent.partKeyword;
    }
    if (intent.wantsVmi) {
      targeted.vmiHealth = getVmiDeficits(intent.scope, 12);
    }
    if (intent.wantsLife || intent.wantsVmi || intent.wantsForecast) {
      if (window.KIM_MATERIAL_LIFE && typeof window.KIM_MATERIAL_LIFE.getCopilotMaterialLifeContext === 'function') {
        targeted.materialLifeIntelligence = window.KIM_MATERIAL_LIFE.getCopilotMaterialLifeContext(intent.scope);
      }
    }
    if (intent.wantsForecast) {
      if (window.KIM_TREND_PLANNER && typeof window.KIM_TREND_PLANNER.getCopilotPlanningContext === 'function') {
        targeted.nextSlabPlan = window.KIM_TREND_PLANNER.getCopilotPlanningContext(intent.scope);
      }
      const targetMc = intent.scope.mc !== 'ALL'
        ? intent.scope.mc
        : (intent.scope.equipment !== 'ALL'
          ? (getData().fleetMeta.find(m => m.equipment === intent.scope.equipment)?.mc || 'N10706')
          : (activeState.mc !== 'ALL' ? activeState.mc : 'N10706'));
      const m = getData().fleetMeta.find(x => x.mc === targetMc);
      const uYw = getData().yearwiseCapValue.filter(r => r.mc === targetMc);
      const latest = uYw[uYw.length - 1];
      const uSum = summarizeSlice(uYw, getData().capConsumption.filter(r => r.mc === targetMc));
      if (m && latest) {
        const projBudget = round2(m.slab_step * (latest.cost_hr_num || 1329) * (latest.parity || 2.09));
        const projSpend = round2(projBudget * ((uSum.utilPct || 100) / 100));
        targeted.forecastProjection = {
          mc: m.mc, custNo: m.cust_no, equipment: m.equipment, model: m.model,
          slabStep: m.slab_step, latestRate: latest.cost_hr_num, latestParity: latest.parity,
          historicalBurnPct: uSum.utilPct, projectedCapBudget: projBudget,
          projectedFmcSpend: projSpend, projectedGap: round2(projBudget - projSpend)
        };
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

  // ==================== INSTANT OFFLINE DETERMINISTIC VISUAL ANSWER ====================
  function buildOfflineVisualAnswer(question, activeState = {}) {
    const { digest, targetedQueryData: t, intent } = buildGroundedPayload(question, activeState);
    const s = t.scopeSummary;
    const sc = intent.scope;
    const scopeLabel = sc.mc !== 'ALL'
      ? `Unit ${sc.mc}`
      : (sc.mcs.length > 1
        ? `Units ${sc.mcs.join(' vs ')}`
        : (sc.equipment !== 'ALL' ? `${sc.equipment} Fleet` : 'All KIM Fleet (13 Units)'));

    const widgets = [];
    let intro = '';

    // Always lead with crisp KPI grid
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
      intro = `**VMI Stock Health for ${scopeLabel}** — Found **${t.vmiHealth.totalDeficitLines} stock deficit PO lines** across **${t.vmiHealth.uniqueDeficitMaterials} unique UMC materials** (out of ${s.vmiTracked} VMI-tracked lines).`;
      widgets.push({
        type: 'table',
        title: 'Top VMI Deficit Materials (By Spend Impact)',
        columns: ['Material / UMC', 'Description', 'Worst VMI', 'Qty', 'Total Spend'],
        rows: t.vmiHealth.topDeficits.slice(0, 8).map(d => [d.material, d.description, `${d.worstVmi}`, `${d.qty}`, fmtM(d.spend)])
      });
    } else if (intent.wantsSpares && t.topSpares && t.topSpares.length) {
      const kwNote = t.partSearchKeyword ? ` matching **"${t.partSearchKeyword}"**` : '';
      intro = `**Top Cost-Driver Spares for ${scopeLabel}${kwNote}** — Ranked by total invoice value without tax across **${s.poLines.toLocaleString('en-IN')} PO lines**.`;
      widgets.push({
        type: 'table',
        title: `Highest-Value UMC Spares (${scopeLabel})`,
        columns: ['UMC / Material', 'Product Description', 'Category', 'Qty', 'Total Spend'],
        rows: t.topSpares.slice(0, 10).map(p => [p.material, p.description, p.category === 'Cap Consumption' ? 'FMC Cap' : p.category, `${p.qty}`, fmtM(p.totalSpend)])
      });
    } else if (intent.wantsComparison && t.unitComparison && t.unitComparison.units.length > 1) {
      const uc = t.unitComparison;
      intro = `**M/C Serial Number Comparison for ${scopeLabel}** — Side-by-side CAP Fund vs. FMC Consumption and contractual slab trends across **${uc.units.length} units**.`;
      widgets.push({
        type: 'chart',
        chartType: 'bar',
        title: `${scopeLabel} — CAP Fund vs. FMC Spend by M/C Sl. No.`,
        labels: uc.units.map(u => `${u.mc} (${u.custNo})`),
        datasets: [
          { label: 'CAP Fund', data: uc.units.map(u => u.capValue), color: '#10b981' },
          { label: 'FMC Spend', data: uc.units.map(u => u.fmc), color: '#1d6ff2' }
        ]
      });
      if (uc.slabs.length > 1 && uc.units.length <= 6) {
        const colors = ['#1d6ff2', '#10b981', '#ef5350', '#f59e0b', '#8b5cf6', '#06b6d4'];
        widgets.push({
          type: 'chart',
          chartType: 'line',
          title: `${scopeLabel} — Slab-wise FMC Spend Trends`,
          labels: uc.slabs,
          datasets: uc.units.map((u, i) => ({
            label: u.mc,
            data: uc.slabs.map(sl => u.slabFmc[sl] || 0),
            color: colors[i % colors.length]
          }))
        });
      }
      widgets.push({
        type: 'table',
        title: 'Serial Number Reconciliation Summary',
        columns: ['M/C Sl. No.', 'Machine No.', 'CAP Fund', 'FMC Spend', 'Net Balance', 'Peak Slab'],
        rows: uc.units.map(u => [u.mc, u.custNo, fmtM(u.capValue), fmtM(u.fmc), fmtM(u.balance), u.peakSlab])
      });
    } else if (intent.wantsForecast && t.forecastProjection) {
      const fp = t.forecastProjection;
      intro = `**Next-Slab CAP Forecast for ${fp.equipment} ${fp.mc} (${fp.custNo})** — Projected at contractual **${fp.slabStep.toLocaleString('en-IN')} HMR** step, latest rate **₹${fp.latestRate}/Hr**, parity **${fp.latestParity}**, and historical burn ratio **${fp.historicalBurnPct.toFixed(1)}%**.`;
      widgets.push({
        type: 'callout',
        tone: fp.projectedGap >= 0 ? 'success' : 'warning',
        title: fp.projectedGap >= 0 ? 'Projected Next-Slab Surplus' : 'Contingency Buffer Recommended',
        body: `Projected CAP Budget: **${fmtM(fp.projectedCapBudget)}** vs. Predicted FMC Spend: **${fmtM(fp.projectedFmcSpend)}** → Projected Gap: **${fmtM(fp.projectedGap)}**.`
      });
    } else {
      const sl = t.slabBreakdown || digest.fleetBySlab;
      const worstSlab = [...sl].sort((a, b) => a.balance - b.balance)[0];
      intro = `**Executive Reconciliation Summary — ${scopeLabel}** (Oct 2015 – Oct 2026). Allocated CAP Fund is **${fmtM(s.capValue)}** against **${fmtM(s.fmc)}** FMC consumption, resulting in a net **${s.balance >= 0 ? 'Surplus' : 'Overrun'} of ${fmtM(s.balance)}** (${s.utilPct.toFixed(1)}% utilization).`;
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
          title: `Peak Overrun Slab: ${worstSlab.slab} (${worstSlab.hmr} HMR)`,
          body: `FMC spend reached **${fmtM(worstSlab.fmc)}** against **${fmtM(worstSlab.capValue)}** CAP Fund (variance **${fmtM(worstSlab.balance)}** across ${worstSlab.poLines} PO lines).`
        });
      }
    }

    // Add interactive dashboard sync actions
    const actions = [];
    if (sc.mc !== 'ALL') {
      actions.push({ label: `Focus Unit ${sc.mc}`, action: 'filter', payload: { mc: sc.mc } });
    } else if (sc.equipment !== 'ALL') {
      actions.push({ label: `Filter Dashboard → ${sc.equipment}`, action: 'filter', payload: { equipment: sc.equipment } });
    }
    if (intent.wantsVmi) actions.push({ label: 'Open Fleet & VMI Ledger', action: 'view', payload: { view: 'fleet' } });
    else if (intent.wantsForecast) actions.push({ label: 'Open AI Trend & Slab Planner', action: 'view', payload: { view: 'planner' } });
    else actions.push({ label: 'Open Slab & Year Analysis', action: 'view', payload: { view: 'analytics' } });

    if (actions.length) widgets.push({ type: 'actions', items: actions });

    const followUps = sc.equipment !== 'ALL'
      ? [
          `Compare all ${sc.equipment} serial numbers slab by slab`,
          `Top 10 costliest spares for ${sc.mc !== 'ALL' ? sc.mc : sc.equipment}`,
          `Show VMI stock deficits for ${sc.mc !== 'ALL' ? sc.mc : sc.equipment}`
        ]
      : [
          'Compare all 4 HD785-7 dumpers across slabs',
          'Which equipment type has the worst CAP overrun?',
          'Top 10 highest-spend UMC spares across the whole fleet'
        ];

    return {
      markdown: intro,
      widgets,
      followUps,
      source: 'local-engine'
    };
  }

  window.KIM_QUERY_ENGINE = {
    getStaticDigest,
    buildGroundedPayload,
    buildOfflineVisualAnswer,
    getSlabBreakdown,
    getYearBreakdown,
    getTopSpares,
    getVmiDeficits,
    compareUnits,
    fmtM,
    fmtInr
  };
})();
