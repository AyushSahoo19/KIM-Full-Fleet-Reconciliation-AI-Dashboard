// ============================================================================
// KIM CAP STUDIO — CLEAN EXECUTIVE REDESIGN (5 CORE TABS + KIM AI + VOICE)
// Zero text clutter, exact 21-unit & 3-pillar ABP v2.0 single source of truth,
// unified Back/Forward/Prev-Next modal navigation, AI Plan Generator & .xlsx.
// ============================================================================

(function () {
  const DATA = window.RECON_DATA || { fleetMeta: [], yearwiseCapValue: [], capConsumption: [], materialLife: [] };
  const EQ_ORDER = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
  const EQ_SHORT = { 'DUMPER': 'Dumper', 'TRACK DOZER': 'Track Dozer', 'WHEEL LOADER': 'Wheel Loader', 'WHEEL DOZER': 'Wheel Dozer', 'GRADER': 'Grader', 'WATER SPRINKLER': 'Sprinkler' };
  const VIEW_TITLES = {
    overview: 'Overview',
    analytics: 'Slab & Year',
    'part-life': 'Part Life',
    'fleet-consumption': 'Fleet Consumption',
    abp: 'ABP Planner',
    whiteboard: 'Visual Whiteboard',
    'ai-chat': 'KIM AI Chat'
  };

  const st = {
    view: 'overview',
    history: ['overview'],
    histIdx: 0,
    cohort: 'ALL',
    equipment: 'ALL',
    mc: 'ALL',
    year: 'ALL',
    slab: 'ALL',
    curMode: 'M',
    // Tab-specific states
    ovCapBreakMode: 'fleet',
    ovTrendMode: 'year',
    ovSlabMode: 'combo',
    ovUnitMetric: 'cap_vs_fmc',
    ovUnitTrend: 'fmc',
    ovMatrixMode: 'summary',
    syMode: 'slab',
    syShowTable: false,
    syShowHmr: false,
    syDistMode: 'bar',
    sySelectedSlab: null,
    syMatSearch: '',
    syHmrSearch: '',
    syHmrUnit: 'hmr',
    pleMaterial: null,
    pleUnit: 'hmr',
    pleSearch: '',
    fcSubMode: 'slabs',
    fcShowTable: false,
    fcSelectedMc: 'ALL',
    fcCompSlab: 'ALL',
    fcBmUnit: 'hmr',
    fcBmSearch: '',
    // ABP Planner states
    abpHorizon: '12m_abp',
    abpModel: 'bom_hybrid',
    abpPace: 100,
    abpFx: 100,
    abpRightMode: 'slab',
    abpProcAction: 'ALL',
    abpProcCat: 'ALL',
    abpProcDrv: 'ALL',
    abpProcSearch: '',
    abpLastRes: null,
    abpAiPlanText: '',
    abpAiBusy: false,
    // Charts registry
    charts: {},
    // Unified Modal stack
    mStack: [],
    mIdx: -1,
    // Slide-Over Slab Drawer
    drSlab: null,
    drMc: 'ALL',
    drFleet: 'DUMPER',
    // AI Chat + Voice
    sessions: [],
    activeSid: null,
    aiStreaming: false,
    aiAbort: null,
    aiCharts: [],
    voice: {
      stt: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
      tts: Boolean('speechSynthesis' in window),
      listening: false,
      speaking: false,
      speakingKey: null,
      autoSpeak: false,
      lang: 'en-IN',
      rec: null
    }
  };

  // ==================== FORMATTERS & HELPERS ====================
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const slabNum = (s) => { const m = String(s || '').match(/(\d+)/); return m ? parseInt(m[1], 10) : 999; };
  const yearNum = (y) => { const m = String(y || '').match(/(\d+)/); return m ? parseInt(m[1], 10) : 999; };
  const fmtNum = (v, d = 0) => (Number(v) || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });

  function fmtCur(val) {
    const n = Number(val) || 0;
    const sign = n < 0 ? '-' : '';
    const a = Math.abs(n);
    if (st.curMode === 'INR') {
      if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
      if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(2)} L`;
      return `${sign}₹${a.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    }
    if (a >= 1e6) return `${sign}₹${(a / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(1)}K`;
    return `${sign}₹${a.toFixed(0)}`;
  }

  function destroyChart(key) {
    if (st.charts[key]) {
      try { st.charts[key].destroy(); } catch (_) {}
      delete st.charts[key];
    }
  }

  function getScopedFleet() {
    return (DATA.fleetMeta || []).filter(u => {
      if (st.cohort !== 'ALL' && u.fleet_cohort !== st.cohort) return false;
      if (st.equipment !== 'ALL' && u.equipment !== st.equipment) return false;
      if (st.mc !== 'ALL' && u.mc !== st.mc) return false;
      return true;
    });
  }

  function getScopedData() {
    const fleet = getScopedFleet();
    const mcSet = new Set(fleet.map(u => u.mc));
    const isAllFleet = st.cohort === 'ALL' && st.equipment === 'ALL' && st.mc === 'ALL';
    const yw = (DATA.yearwiseCapValue || []).filter(r => {
      if (!isAllFleet && !mcSet.has(r.mc)) return false;
      if (st.year !== 'ALL' && r.year !== st.year) return false;
      if (st.slab !== 'ALL' && r.slab !== st.slab) return false;
      return true;
    });
    const cc = (DATA.capConsumption || []).filter(r => {
      if (!isAllFleet && !mcSet.has(r.mc)) return false;
      if (st.year !== 'ALL' && r.year !== st.year) return false;
      if (st.slab !== 'ALL' && r.slab !== st.slab) return false;
      return true;
    });
    const capFund = yw.reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
    const runHrs = yw.reduce((s, r) => s + (Number(r.run_hrs) || 0), 0);
    let fmc = 0, nonCap = 0, get = 0;
    cc.forEach(r => {
      const v = Number(r.total_consumption) || 0;
      if (r.category === 'Cap Consumption') fmc += v;
      else if (r.category === 'GET') get += v;
      else nonCap += v;
    });
    const total = fmc + nonCap + get;
    const net = capFund - fmc;
    const utilPct = capFund > 0 ? (fmc / capFund) * 100 : 0;
    return { fleet, mcSet, yw, cc, capFund, runHrs, fmc, nonCap, get, total, net, utilPct };
  }

  function getAbpResult(overrides = {}) {
    if (!window.KIM_ABP_FORECAST?.runEngineForScope) return null;
    return window.KIM_ABP_FORECAST.runEngineForScope({
      fleet: overrides.fleet !== undefined ? overrides.fleet : st.equipment,
      cohort: overrides.cohort !== undefined ? overrides.cohort : st.cohort,
      mc: overrides.mc !== undefined ? overrides.mc : st.mc,
      horizon: overrides.horizon || st.abpHorizon,
      burnMode: overrides.burnMode || st.abpModel,
      runHrsPct: overrides.runHrsPct || st.abpPace,
      fxPct: overrides.fxPct || st.abpFx,
      procSpendCat: overrides.procSpendCat || st.abpProcCat,
      procDriver: overrides.procDriver || st.abpProcDrv,
      procAction: overrides.procAction || st.abpProcAction,
      procSearch: overrides.procSearch !== undefined ? overrides.procSearch : st.abpProcSearch
    });
  }

  // ==================== NAVIGATION & FILTER BAR ====================
  function syncHistoryBtns() {
    const b = document.getElementById('btnStBack');
    const f = document.getElementById('btnStForward');
    if (b) {
      b.disabled = st.histIdx <= 0;
      b.title = st.histIdx > 0 ? `Back to ${VIEW_TITLES[st.history[st.histIdx - 1]]}` : 'Back';
    }
    if (f) {
      f.disabled = st.histIdx >= st.history.length - 1;
      f.title = st.histIdx < st.history.length - 1 ? `Forward to ${VIEW_TITLES[st.history[st.histIdx + 1]]}` : 'Forward';
    }
  }

  function switchView(viewId, fromHist = false) {
    if (!VIEW_TITLES[viewId]) return;
    if (!fromHist && st.history[st.histIdx] !== viewId) {
      st.history = st.history.slice(0, st.histIdx + 1);
      st.history.push(viewId);
      st.histIdx = st.history.length - 1;
    }
    st.view = viewId;
    syncHistoryBtns();

    document.querySelectorAll('.st-nav-item[data-stview]').forEach(btn =>
      btn.classList.toggle('active', btn.getAttribute('data-stview') === viewId)
    );
    document.querySelectorAll('.st-view').forEach(p =>
      p.classList.toggle('active', p.id === `stView-${viewId}`)
    );
    const titleEl = document.getElementById('stPageTitle');
    if (titleEl) titleEl.textContent = VIEW_TITLES[viewId];

    const filterBar = document.getElementById('stGlobalFilterBar');
    if (filterBar) filterBar.style.display = viewId === 'ai-chat' ? 'none' : 'flex';

    // Close mobile sidebar after selection
    document.getElementById('stShell')?.classList.remove('mobile-open');

    renderActiveView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderFilterBar() {
    const cohortFleet = (DATA.fleetMeta || []).filter(u => st.cohort === 'ALL' || u.fleet_cohort === st.cohort);
    const eqCounts = {};
    cohortFleet.forEach(u => { eqCounts[u.equipment] = (eqCounts[u.equipment] || 0) + 1; });

    const eqWrap = document.getElementById('stEquipPills');
    if (eqWrap) {
      const pills = [{ key: 'ALL', lbl: `All (${cohortFleet.length})` }];
      EQ_ORDER.forEach(eq => { if (eqCounts[eq]) pills.push({ key: eq, lbl: `${EQ_SHORT[eq]} (${eqCounts[eq]})` }); });
      eqWrap.innerHTML = pills.map(p =>
        `<button type="button" class="st-eq-pill ${st.equipment === p.key ? 'active' : ''}" data-steq="${esc(p.key)}">${esc(p.lbl)}</button>`
      ).join('');
      eqWrap.querySelectorAll('.st-eq-pill').forEach(btn => {
        btn.addEventListener('click', () => {
          st.equipment = btn.getAttribute('data-steq') || 'ALL';
          st.mc = 'ALL';
          st.fcSelectedMc = 'ALL';
          renderFilterBar();
          renderActiveView();
        });
      });
    }

    const eqFleet = cohortFleet.filter(u => st.equipment === 'ALL' || u.equipment === st.equipment);
    const mcSel = document.getElementById('stMcSelect');
    if (mcSel) {
      mcSel.innerHTML = `<option value="ALL">All Machines (${eqFleet.length})</option>` +
        eqFleet.map(u => `<option value="${esc(u.mc)}">${esc(u.mc)} • ${esc(EQ_SHORT[u.equipment] || u.equipment)} (${u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})</option>`).join('');
      if (st.mc !== 'ALL' && !eqFleet.some(u => u.mc === st.mc)) st.mc = 'ALL';
      mcSel.value = st.mc;
    }

    const yrSel = document.getElementById('stYearSelect');
    if (yrSel && yrSel.options.length <= 1) {
      const yrs = Array.from(new Set((DATA.yearwiseCapValue || []).map(r => r.year).filter(Boolean))).sort((a, b) => yearNum(a) - yearNum(b));
      yrSel.innerHTML = `<option value="ALL">All Years</option>` + yrs.map(y => `<option value="${esc(y)}">${esc(y)}</option>`).join('');
    }
    if (yrSel) yrSel.value = st.year;

    const slSel = document.getElementById('stSlabSelect');
    if (slSel && slSel.options.length <= 1) {
      const sls = Array.from(new Set((DATA.yearwiseCapValue || []).map(r => r.slab).filter(s => s && s !== 'Unassigned'))).sort((a, b) => slabNum(a) - slabNum(b));
      slSel.innerHTML = `<option value="ALL">All Slabs</option>` + sls.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
    }
    if (slSel) slSel.value = st.slab;

    const badge = document.getElementById('stScopeBadge');
    if (badge) {
      const parts = [];
      if (st.mc !== 'ALL') parts.push(`M/C ${st.mc}`);
      else if (st.equipment !== 'ALL') parts.push(EQ_SHORT[st.equipment] || st.equipment);
      else parts.push(st.cohort === 'ALL' ? 'All 21 Units' : st.cohort);
      if (st.year !== 'ALL') parts.push(st.year);
      if (st.slab !== 'ALL') parts.push(st.slab);
      badge.textContent = parts.join(' • ');
    }

    const navCnt = document.getElementById('navCntOverview');
    if (navCnt) navCnt.textContent = getScopedFleet().length;
  }

  function renderActiveView() {
    if (st.view === 'overview') renderOverview();
    else if (st.view === 'analytics') renderSlabAndYear();
    else if (st.view === 'part-life') renderPartLife();
    else if (st.view === 'fleet-consumption') renderFleetConsumption();
    else if (st.view === 'abp') renderAbpPlanner();
    else if (st.view === 'whiteboard') window.KIM_STUDIO_WHITEBOARD?.render();
    else if (st.view === 'ai-chat') renderAiChat();
  }

  // ==================== TAB 1: OVERVIEW (EXACT CLASSIC SEQUENCE & UNIFORM DONUTS) ====================
  function renderOverview() {
    const d = getScopedData();
    const isSurplus = d.net >= 0;
    const totalParity = d.yw.reduce((s, r) => s + (Number(r.parity) || 0), 0);
    const activeUnitsCount = new Set(d.yw.map(r => r.mc).filter(Boolean)).size || d.fleet.length;
    const capSharePct = d.total > 0 ? (d.fmc / d.total) * 100 : 0;

    // Row 0: Hero Summary Banner + Year & Slab Sparkline Bars
    const hvCap = document.getElementById('stHeroCapVal');
    const hsCap = document.getElementById('stHeroCapSub');
    const hvCons = document.getElementById('stHeroCapCons');
    const hsCons = document.getElementById('stHeroConsSub');
    if (hvCap) hvCap.textContent = fmtCur(d.capFund);
    if (hsCap) hsCap.textContent = `${fmtNum(Math.round(d.runHrs))} Run Hrs • ${activeUnitsCount} Active Units`;
    if (hvCons) hvCons.textContent = fmtCur(d.fmc);
    if (hsCons) hsCons.textContent = `Total ${fmtCur(d.total)} • FMC Gap ${fmtCur(d.net)}`;

    const byYearVal = {};
    d.yw.forEach(r => { if (r.year && r.year !== 'Unassigned') byYearVal[r.year] = (byYearVal[r.year] || 0) + (Number(r.cap_value) || 0); });
    const sparkYrs = Object.keys(byYearVal).sort((a, b) => yearNum(a) - yearNum(b));
    const maxYVal = Math.max(1, ...Object.values(byYearVal));
    const spCapEl = document.getElementById('stSparkCapValue');
    if (spCapEl) {
      spCapEl.innerHTML = sparkYrs.map(y => {
        const val = byYearVal[y] || 0;
        const h = Math.max(8, Math.round((val / maxYVal) * 44));
        return `<div class="st-spark-col" title="${esc(y)}: ${fmtCur(val)}"><div class="st-spark-bar" style="height:${h}px;"></div><span class="st-spark-lbl">${esc(y.replace('YEAR ', 'Y'))}</span></div>`;
      }).join('');
    }

    const bySlabTot = {};
    d.cc.forEach(r => { if (r.slab && r.slab !== 'Unassigned') bySlabTot[r.slab] = (bySlabTot[r.slab] || 0) + (Number(r.total_consumption) || 0); });
    const sparkSls = Object.keys(bySlabTot).sort((a, b) => slabNum(a) - slabNum(b));
    const maxSVal = Math.max(1, ...Object.values(bySlabTot));
    const spConsEl = document.getElementById('stSparkCapCons');
    if (spConsEl) {
      spConsEl.innerHTML = sparkSls.map(s => {
        const val = bySlabTot[s] || 0;
        const h = Math.max(8, Math.round((val / maxSVal) * 44));
        return `<div class="st-spark-col" title="${esc(s)}: ${fmtCur(val)}"><div class="st-spark-bar" style="height:${h}px;"></div><span class="st-spark-lbl">${esc(s.replace('SLAB ', 'S'))}</span></div>`;
      }).join('');
    }

    // Row 1: 4 Primary KPIs (Exact Classic Sequence)
    document.getElementById('stOverviewKpis').innerHTML = `
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot green"></span>Total CAP Value (Allocated)</span>
        <div class="st-kpi-value">${fmtCur(d.capFund)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge green">Parity Σ ${totalParity.toFixed(1)}</span><span class="st-badge neutral">${fmtNum(Math.round(d.runHrs))} hrs</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot amber"></span>Total CAP Consumption</span>
        <div class="st-kpi-value">${fmtCur(d.fmc)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge blue">${capSharePct.toFixed(1)}% of Total Spend (FMC)</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot red"></span>Total Spend (Cap + Non-Cap + GET)</span>
        <div class="st-kpi-value">${fmtCur(d.total)}</div>
        <div class="st-kpi-sub-row">
          <span class="st-badge amber">NC ${fmtCur(d.nonCap)}</span>
          <span class="st-badge red">GET ${fmtCur(d.get)}</span>
        </div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot ${isSurplus ? 'green' : 'red'}"></span>Net CAP Variance</span>
        <div class="st-kpi-value" style="color:${isSurplus ? 'var(--green)' : 'var(--red)'};">${fmtCur(d.net)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge ${isSurplus ? 'green' : 'red'}">${d.utilPct.toFixed(1)}% FMC Util. (${isSurplus ? 'Surplus' : 'Overrun'})</span></div>
      </div>
    `;

    // Row 2 Left Donut: CAP Value Breakdown (Exact Classic Format: Center Total + Clean % Legend)
    const capPalette = ['#10B981', '#0A84FF', '#F59E0B', '#8B5CF6', '#06B6D4', '#F0715E', '#EC4899', '#64748B'];
    const useSlab = st.ovCapBreakMode === 'slab' || st.mc !== 'ALL';
    const isByMc = !useSlab && st.equipment !== 'ALL';
    const capSubEl = document.getElementById('stOvCapDonutSub');
    if (capSubEl) {
      capSubEl.textContent = useSlab
        ? 'Allocated CAP Fund by Contractual HMR Slab'
        : (isByMc ? `Allocated CAP Fund by ${EQ_SHORT[st.equipment] || st.equipment} Unit` : 'Allocated CAP Fund by Equipment Fleet');
    }
    const capCenEl = document.getElementById('stOvCapCenter');
    if (capCenEl) capCenEl.textContent = fmtCur(d.capFund);

    const capBuckets = {};
    d.yw.forEach(r => {
      const val = Number(r.cap_value) || 0;
      if (val <= 0) return;
      const k = useSlab ? (r.slab || 'SLAB 1') : (isByMc ? (r.mc || 'Unknown') : (r.equipment || 'OTHER'));
      capBuckets[k] = (capBuckets[k] || 0) + val;
    });
    let capEntries = Object.entries(capBuckets).map(([rawKey, value]) => ({
      rawKey,
      label: (!useSlab && !isByMc) ? (EQ_SHORT[rawKey] || rawKey) : rawKey,
      value
    }));
    if (useSlab) capEntries.sort((a, b) => slabNum(a.rawKey) - slabNum(b.rawKey));
    else capEntries.sort((a, b) => b.value - a.value);

    let capDisp = capEntries;
    if (capEntries.length > 6) {
      const top5 = capEntries.slice(0, 5);
      const restVal = capEntries.slice(5).reduce((s, e) => s + e.value, 0);
      capDisp = [...top5, { rawKey: 'OTHERS', label: `Others (${capEntries.length - 5})`, value: restVal, isOther: true }];
    }
    const capTot = d.capFund > 0 ? d.capFund : capDisp.reduce((s, e) => s + e.value, 0);

    destroyChart('ovCapDonut');
    const cCapDon = document.getElementById('stChartOvCapDonut');
    if (cCapDon && window.Chart) {
      st.charts.ovCapDonut = new Chart(cCapDon.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: capDisp.map(e => e.label),
          datasets: [{
            data: capDisp.map(e => Math.round(e.value)),
            backgroundColor: capDisp.map((_, i) => capPalette[i % capPalette.length]),
            borderWidth: 3.5,
            borderColor: '#FFFFFF',
            hoverOffset: 4,
            cutout: '73%'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const picked = capDisp[els[0].index];
            if (!picked || picked.isOther) return;
            if (!useSlab && !isByMc) { st.equipment = st.equipment === picked.rawKey ? 'ALL' : picked.rawKey; st.mc = 'ALL'; renderFilterBar(); renderActiveView(); }
            else if (isByMc) { st.mc = st.mc === picked.rawKey ? 'ALL' : picked.rawKey; renderFilterBar(); renderActiveView(); }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#141625', padding: 10, cornerRadius: 10,
              callbacks: {
                label: c => {
                  const pct = capTot > 0 ? ((c.raw / capTot) * 100).toFixed(1) : '0.0';
                  return ` ${c.label}: ${fmtCur(c.raw)} (${pct}%)`;
                }
              }
            }
          }
        }
      });
    }

    const capLegEl = document.getElementById('stOvCapLegend');
    if (capLegEl) {
      capLegEl.innerHTML = capDisp.length ? capDisp.map((e, i) => {
        const pct = capTot > 0 ? ((e.value / capTot) * 100).toFixed(1) : '0.0';
        const col = capPalette[i % capPalette.length];
        return `
          <div class="st-legend-row">
            <span class="st-legend-left"><span class="st-legend-dot" style="background:${col};"></span>${esc(e.label)}</span>
            <span class="st-legend-val">${fmtCur(e.value)} <span class="st-legend-pct">(${pct}%)</span></span>
          </div>`;
      }).join('') : `<div class="st-legend-row"><span class="st-legend-left">No CAP Value in scope</span><span class="st-legend-val">₹0</span></div>`;
    }

    // Row 2 Middle Donut: Spend by Category (Identical Uniform Size + Center Total + Clean % Legend)
    const catCenEl = document.getElementById('stOvCatCenter');
    if (catCenEl) catCenEl.textContent = fmtCur(d.total);
    const fmcPct = d.total > 0 ? ((d.fmc / d.total) * 100).toFixed(1) : '0.0';
    const ncPct = d.total > 0 ? ((d.nonCap / d.total) * 100).toFixed(1) : '0.0';
    const getPct = d.total > 0 ? ((d.get / d.total) * 100).toFixed(1) : '0.0';

    destroyChart('ovCatDonut');
    const cCatDon = document.getElementById('stChartOvCatDonut');
    if (cCatDon && window.Chart) {
      st.charts.ovCatDonut = new Chart(cCatDon.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: ['Cap Consumption (FMC)', 'Non-Cap (NON-FMC)', 'GET Spend'],
          datasets: [{
            data: [Math.round(d.fmc), Math.round(d.nonCap), Math.round(d.get)],
            backgroundColor: ['#0A84FF', '#F0715E', '#F59E0B'],
            borderWidth: 3.5,
            borderColor: '#FFFFFF',
            hoverOffset: 4,
            cutout: '73%'
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: '#141625', padding: 10, cornerRadius: 10,
              callbacks: {
                label: c => {
                  const pct = d.total > 0 ? ((c.raw / d.total) * 100).toFixed(1) : '0.0';
                  return ` ${c.label}: ${fmtCur(c.raw)} (${pct}%)`;
                }
              }
            }
          }
        }
      });
    }

    const catLegEl = document.getElementById('stOvCatLegend');
    if (catLegEl) {
      catLegEl.innerHTML = `
        <div class="st-legend-row">
          <span class="st-legend-left"><span class="st-legend-dot" style="background:#0A84FF;"></span>Cap Consumption (FMC)</span>
          <span class="st-legend-val">${fmtCur(d.fmc)} <span class="st-legend-pct">(${fmcPct}%)</span></span>
        </div>
        <div class="st-legend-row">
          <span class="st-legend-left"><span class="st-legend-dot" style="background:#F0715E;"></span>Non-Cap (NON-FMC)</span>
          <span class="st-legend-val">${fmtCur(d.nonCap)} <span class="st-legend-pct">(${ncPct}%)</span></span>
        </div>
        <div class="st-legend-row">
          <span class="st-legend-left"><span class="st-legend-dot" style="background:#F59E0B;"></span>GET (Ground Engaging)</span>
          <span class="st-legend-val">${fmtCur(d.get)} <span class="st-legend-pct">(${getPct}%)</span></span>
        </div>
        <div class="st-legend-row">
          <span class="st-legend-left"><span class="st-legend-dot" style="background:#10B981;"></span>Allocated CAP Fund</span>
          <span class="st-legend-val" style="color:var(--green);">${fmtCur(d.capFund)}</span>
        </div>
      `;
    }

    // Shared Slab Reconciliation rows (used by Spline & Row 3 Slab Comparison)
    const bySl = {};
    d.yw.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!bySl[r.slab]) bySl[r.slab] = { key: r.slab, fund: 0, fmc: 0, nonCap: 0, get: 0 };
      bySl[r.slab].fund += Number(r.cap_value) || 0;
    });
    d.cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!bySl[r.slab]) bySl[r.slab] = { key: r.slab, fund: 0, fmc: 0, nonCap: 0, get: 0 };
      const v = Number(r.total_consumption) || 0;
      if (r.category === 'Cap Consumption') bySl[r.slab].fmc += v;
      else if (r.category === 'GET') bySl[r.slab].get += v;
      else bySl[r.slab].nonCap += v;
    });
    const slRows = Object.values(bySl).sort((a, b) => slabNum(a.key) - slabNum(b.key));

    // Row 2 Right Card: Smooth Multi-Series CAP Value vs. CAP Consumption Trend (Year-wise | Slab-wise | Cumulative)
    let spLabels = [], sCapVal = [], sCapCons = [], sNonCap = [], sGet = [];
    if (st.ovTrendMode === 'slab') {
      spLabels = slRows.map(r => r.key);
      sCapVal = slRows.map(r => Math.round(r.fund));
      sCapCons = slRows.map(r => Math.round(r.fmc));
      sNonCap = slRows.map(r => Math.round(r.nonCap));
      sGet = slRows.map(r => Math.round(r.get));
    } else {
      const byYr = {};
      d.yw.forEach(r => {
        if (!r.year || r.year === 'Unassigned') return;
        if (!byYr[r.year]) byYr[r.year] = { key: r.year, fund: 0, fmc: 0, nonCap: 0, get: 0 };
        byYr[r.year].fund += Number(r.cap_value) || 0;
      });
      d.cc.forEach(r => {
        if (!r.year || r.year === 'Unassigned') return;
        if (!byYr[r.year]) byYr[r.year] = { key: r.year, fund: 0, fmc: 0, nonCap: 0, get: 0 };
        const v = Number(r.total_consumption) || 0;
        if (r.category === 'Cap Consumption') byYr[r.year].fmc += v;
        else if (r.category === 'GET') byYr[r.year].get += v;
        else byYr[r.year].nonCap += v;
      });
      const yrRows = Object.values(byYr).sort((a, b) => yearNum(a.key) - yearNum(b.key));
      spLabels = yrRows.map(r => r.key);
      let cV = 0, cF = 0, cN = 0, cG = 0;
      yrRows.forEach(r => {
        if (st.ovTrendMode === 'cumulative') {
          cV += r.fund; cF += r.fmc; cN += r.nonCap; cG += r.get;
          sCapVal.push(Math.round(cV)); sCapCons.push(Math.round(cF)); sNonCap.push(Math.round(cN)); sGet.push(Math.round(cG));
        } else {
          sCapVal.push(Math.round(r.fund)); sCapCons.push(Math.round(r.fmc)); sNonCap.push(Math.round(r.nonCap)); sGet.push(Math.round(r.get));
        }
      });
    }

    destroyChart('ovSpline');
    const cSpline = document.getElementById('stChartOvSpline');
    if (cSpline && window.Chart) {
      const spDs = [
        { label: 'CAP Value (Fund)', data: sCapVal, borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.08)', borderWidth: 2.5, tension: 0.35, fill: true, pointRadius: 3.5, pointBackgroundColor: '#FFFFFF' },
        { label: 'CAP Consumption (FMC)', data: sCapCons, borderColor: '#F0715E', backgroundColor: 'rgba(240,113,94,0.07)', borderWidth: 2.5, tension: 0.35, fill: true, pointRadius: 3.5, pointBackgroundColor: '#FFFFFF' },
        { label: 'Non-Cap Spend', data: sNonCap, borderColor: '#0A84FF', borderDash: [4, 4], borderWidth: 1.8, tension: 0.35, fill: false, pointRadius: 2.5 }
      ];
      if (sGet.some(v => v > 0)) {
        spDs.push({ label: 'GET Spend', data: sGet, borderColor: '#F59E0B', borderDash: [3, 3], borderWidth: 1.8, tension: 0.35, fill: false, pointRadius: 2.5 });
      }
      st.charts.ovSpline = new Chart(cSpline.getContext('2d'), {
        type: 'line',
        data: { labels: spLabels, datasets: spDs },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const k = spLabels[els[0].index];
            if (k) openStudioModal({ type: 'period', ctx: { kind: st.ovTrendMode === 'slab' ? 'hist_slab' : 'hist_year', key: k, label: k } });
          },
          plugins: {
            legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5, weight: 600 } } },
            tooltip: { backgroundColor: '#141625', padding: 10, cornerRadius: 10, callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } }
          },
          scales: {
            x: { grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 10.5, weight: 600 } } },
            y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', font: { size: 10.5 }, callback: v => fmtCur(v) } }
          }
        }
      });
    }

    // Row 3: Slab-wise CAP Value vs. CAP Consumption — Bar Comparison & Trend (Bar+Trend | Bars Only | Net Variance)
    const worstSlab = [...slRows].sort((a, b) => (a.fund - a.fmc) - (b.fund - b.fmc))[0];
    const hlBadge = document.getElementById('stOvSlabHighlight');
    if (hlBadge && worstSlab) {
      const wVar = worstSlab.fund - worstSlab.fmc;
      hlBadge.textContent = wVar < 0 ? `Peak Overrun: ${worstSlab.key} (${fmtCur(wVar)})` : `Highest Surplus: ${worstSlab.key} (${fmtCur(wVar)})`;
      hlBadge.className = `st-badge ${wVar < 0 ? 'red' : 'green'}`;
    }

    destroyChart('ovSlabCompare');
    const cSlabCmp = document.getElementById('stChartOvSlabCompare');
    if (cSlabCmp && window.Chart) {
      const vars = slRows.map(r => Math.round(r.fund - r.fmc));
      let scDs = [];
      if (st.ovSlabMode === 'variance') {
        scDs = [
          { type: 'bar', label: 'Net CAP Balance (Fund − FMC)', data: vars, backgroundColor: vars.map(v => v >= 0 ? '#10B981' : '#F0715E'), borderRadius: 6, barPercentage: 0.55 },
          { type: 'line', label: 'Variance Trend', data: vars, borderColor: '#141625', borderWidth: 2.2, tension: 0.32, pointRadius: 4, pointBackgroundColor: '#FFFFFF', fill: false }
        ];
      } else {
        scDs = [
          { type: 'bar', label: 'CAP Value (Allocated Fund)', data: slRows.map(r => Math.round(r.fund)), backgroundColor: '#10B981', borderRadius: 6, barPercentage: 0.72 },
          { type: 'bar', label: 'CAP Consumption (FMC)', data: slRows.map(r => Math.round(r.fmc)), backgroundColor: '#0A84FF', borderRadius: 6, barPercentage: 0.72 }
        ];
        if (st.ovSlabMode === 'combo') {
          scDs.push({ type: 'line', label: 'Net CAP Variance', data: vars, borderColor: '#F0715E', borderWidth: 2.4, tension: 0.32, pointRadius: 4, pointBackgroundColor: '#FFFFFF', fill: false });
        }
      }
      st.charts.ovSlabCompare = new Chart(cSlabCmp.getContext('2d'), {
        type: 'bar',
        data: { labels: slRows.map(r => r.key), datasets: scDs },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const r = slRows[els[0].index];
            if (r) openStudioModal({ type: 'period', ctx: { kind: 'hist_slab', key: r.key, label: r.key } });
          },
          plugins: {
            legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11.5, weight: 600 } } },
            tooltip: { backgroundColor: '#141625', padding: 10, cornerRadius: 10, callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } }
          },
          scales: {
            x: { grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 11, weight: 600 } } },
            y: { grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', font: { size: 11 }, callback: v => fmtCur(v) } }
          }
        }
      });
    }

    // Row 4 & 5: Unit-wise Aggregation (with per-slab Fund, FMC & Total)
    const unitRows = d.fleet.map(u => {
      const uYw = d.yw.filter(r => r.mc === u.mc);
      const uCc = d.cc.filter(r => r.mc === u.mc);
      const hrs = uYw.reduce((s, r) => s + (Number(r.run_hrs) || 0), 0);
      const fund = uYw.reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
      let fmc = 0, nonCap = 0, get = 0;
      const slFmc = {}, slFund = {}, slTot = {};
      uYw.forEach(r => {
        if (r.slab && r.slab !== 'Unassigned') slFund[r.slab] = (slFund[r.slab] || 0) + (Number(r.cap_value) || 0);
      });
      uCc.forEach(r => {
        const v = Number(r.total_consumption) || 0;
        if (r.slab && r.slab !== 'Unassigned') slTot[r.slab] = (slTot[r.slab] || 0) + v;
        if (r.category === 'Cap Consumption') {
          fmc += v;
          if (r.slab && r.slab !== 'Unassigned') slFmc[r.slab] = (slFmc[r.slab] || 0) + v;
        } else if (r.category === 'GET') get += v;
        else nonCap += v;
      });
      const peakEntry = Object.entries(slFmc).sort((a, b) => b[1] - a[1])[0];
      return { u, hrs, fund, fmc, nonCap, get, total: fmc + nonCap + get, net: fund - fmc, slFmc, slFund, slTot, peakSlab: peakEntry ? peakEntry[0] : '—', peakVal: peakEntry ? peakEntry[1] : 0 };
    });

    const scopeLabel = st.equipment !== 'ALL' ? (EQ_SHORT[st.equipment] || st.equipment) : 'Fleet';
    const cmpTitle = document.getElementById('stOvUnitCompTitle');
    if (cmpTitle) cmpTitle.textContent = `${scopeLabel} — M/C Serial Number Comparison`;
    const trdTitle = document.getElementById('stOvUnitTrendTitle');
    if (trdTitle) trdTitle.textContent = `${scopeLabel} — Slab-wise Trends Across M/C Serial Numbers`;

    // Row 4 Left: M/C Serial Number Comparison (CAP vs FMC | Net Balance | Run Hrs)
    destroyChart('ovUnitComp');
    const cUnitCmp = document.getElementById('stChartOvUnitComp');
    if (cUnitCmp && window.Chart) {
      const sortedU = [...unitRows].sort((a, b) => st.ovUnitMetric === 'run_hrs' ? b.hrs - a.hrs : (st.ovUnitMetric === 'variance' ? a.net - b.net : b.fmc - a.fmc));
      const isHrs = st.ovUnitMetric === 'run_hrs';
      const uDs = isHrs
        ? [{ label: 'Run Hours', data: sortedU.map(x => Math.round(x.hrs)), backgroundColor: '#8B5CF6', borderRadius: 5 }]
        : (st.ovUnitMetric === 'variance'
          ? [{ label: 'Net CAP Balance', data: sortedU.map(x => Math.round(x.net)), backgroundColor: sortedU.map(x => x.net >= 0 ? '#10B981' : '#F0715E'), borderRadius: 5 }]
          : [
            { label: 'CAP Fund', data: sortedU.map(x => Math.round(x.fund)), backgroundColor: '#10B981', borderRadius: 5 },
            { label: 'FMC Spend', data: sortedU.map(x => Math.round(x.fmc)), backgroundColor: '#0A84FF', borderRadius: 5 }
          ]);
      st.charts.ovUnitComp = new Chart(cUnitCmp.getContext('2d'), {
        type: 'bar',
        data: { labels: sortedU.map(x => x.u.mc), datasets: uDs },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const mc = sortedU[els[0].index]?.u.mc;
            if (mc && mc !== '60243') openStudioModal({ type: 'machine', mc });
          },
          plugins: {
            legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } },
            tooltip: { backgroundColor: '#141625', callbacks: { label: c => ` ${c.dataset.label}: ${isHrs ? `${fmtNum(c.raw)} hrs` : fmtCur(c.raw)}` } }
          },
          scales: {
            x: { grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 10.5, weight: 600 } } },
            y: { grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', callback: v => isHrs ? `${fmtNum(v)}h` : fmtCur(v) } }
          }
        }
      });
    }

    // Row 4 Right: Slab-wise Trends Across M/C Serial Numbers (FMC | CAP Fund | Variance | Total)
    destroyChart('ovUnitSlabs');
    const cUnitSl = document.getElementById('stChartOvUnitSlabs');
    if (cUnitSl && window.Chart) {
      const palette = ['#0A84FF', '#10B981', '#F0715E', '#8B5CF6', '#F59E0B', '#0EA5E9', '#EC4899', '#14B8A6', '#6366F1', '#D97706'];
      const slKeys = slRows.map(r => r.key);
      const lineUnits = (st.equipment !== 'ALL' ? unitRows : [...unitRows].sort((a, b) => b.fmc - a.fmc).slice(0, 6)).filter(x => x.u.mc !== '60243');
      st.charts.ovUnitSlabs = new Chart(cUnitSl.getContext('2d'), {
        type: 'line',
        data: {
          labels: slKeys,
          datasets: lineUnits.map((x, idx) => ({
            label: x.u.mc,
            data: slKeys.map(k => {
              if (st.ovUnitTrend === 'cap_value') return Math.round(x.slFund[k] || 0);
              if (st.ovUnitTrend === 'variance') return Math.round((x.slFund[k] || 0) - (x.slFmc[k] || 0));
              if (st.ovUnitTrend === 'total_spend') return Math.round(x.slTot[k] || 0);
              return Math.round(x.slFmc[k] || 0);
            }),
            borderColor: palette[idx % palette.length],
            backgroundColor: palette[idx % palette.length],
            borderWidth: 2,
            tension: 0.32,
            pointRadius: 3,
            fill: false
          }))
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5, weight: 600 } } },
            tooltip: { backgroundColor: '#141625', callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } }
          },
          scales: {
            x: { grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 10.5, weight: 600 } } },
            y: { grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', callback: v => fmtCur(v) } }
          }
        }
      });
    }

    // Row 5: M/C Serial Number Performance & Slab Consumption Matrix (Unit Summary | Slab FMC | Slab CAP)
    const uCnt = document.getElementById('stOvUnitCount');
    if (uCnt) uCnt.textContent = `${d.fleet.length} Unit${d.fleet.length === 1 ? '' : 's'}`;
    const thead = document.getElementById('stTheadOvUnits');
    const tbody = document.getElementById('stTbodyOvUnits');
    const tfoot = document.getElementById('stTfootOvUnits');
    const slKeys = slRows.map(r => r.key);
    const sortedMatrix = [...unitRows].sort((a, b) => a.net - b.net);

    if (thead && tbody && tfoot) {
      if (st.ovMatrixMode === 'summary') {
        thead.innerHTML = `<tr><th>M/C Sl. No. &amp; Fleet</th><th class="num">Run Hrs</th><th class="num">CAP Fund</th><th class="num">FMC Spend</th><th class="num">Non-Cap</th><th class="num">GET</th><th class="num">Net Balance</th><th>Peak Slab</th></tr>`;
        tbody.innerHTML = sortedMatrix.map(x => `
          <tr class="clickable" data-ovmc="${esc(x.u.mc)}">
            <td>
              <strong>${esc(x.u.mc)}</strong>
              <span class="st-badge ${x.u.fleet_cohort === 'New Fleet' ? 'green' : 'neutral'}" style="margin-left:4px;font-size:10px;">${x.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</span>
              ${x.u.mc === '60243' ? '<span class="st-badge amber" style="margin-left:4px;font-size:10px;">Retired</span>' : ''}
              <div style="font-size:11px;color:var(--ink-muted);">${esc(EQ_SHORT[x.u.equipment] || x.u.equipment)} • ${esc(x.u.model)}</div>
            </td>
            <td class="num">${fmtNum(Math.round(x.hrs))}</td>
            <td class="num" style="color:var(--green);font-weight:700;">${fmtCur(x.fund)}</td>
            <td class="num" style="color:var(--accent);font-weight:700;">${fmtCur(x.fmc)}</td>
            <td class="num">${fmtCur(x.nonCap)}</td>
            <td class="num">${fmtCur(x.get)}</td>
            <td class="num"><span class="st-badge ${x.net >= 0 ? 'green' : 'red'}">${fmtCur(x.net)}</span></td>
            <td><span class="st-badge blue">${esc(x.peakSlab)}</span>${x.peakVal > 0 ? `<div style="font-size:10.5px;color:var(--ink-muted);margin-top:2px;">${fmtCur(x.peakVal)}</div>` : ''}</td>
          </tr>`).join('');
        tfoot.innerHTML = `<tr style="background:var(--surface-muted);font-weight:800;"><td>Fleet Total (${d.fleet.length} Units)</td><td class="num">${fmtNum(Math.round(d.runHrs))}</td><td class="num" style="color:var(--green);">${fmtCur(d.capFund)}</td><td class="num" style="color:var(--accent);">${fmtCur(d.fmc)}</td><td class="num">${fmtCur(d.nonCap)}</td><td class="num">${fmtCur(d.get)}</td><td class="num" style="color:${d.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(d.net)}</td><td>—</td></tr>`;
      } else {
        const isFmcM = st.ovMatrixMode === 'slab_fmc';
        thead.innerHTML = `<tr><th>M/C Sl. No.</th>${slKeys.map(k => `<th class="num">${esc(k)}</th>`).join('')}<th class="num">Total</th></tr>`;
        tbody.innerHTML = sortedMatrix.map(x => {
          const src = isFmcM ? x.slFmc : x.slFund;
          const tot = isFmcM ? x.fmc : x.fund;
          return `
            <tr class="clickable" data-ovmc="${esc(x.u.mc)}">
              <td><strong>${esc(x.u.mc)}</strong> <span style="font-size:11px;color:var(--ink-muted);">${esc(EQ_SHORT[x.u.equipment] || x.u.equipment)}</span></td>
              ${slKeys.map(k => `<td class="num">${src[k] ? fmtCur(src[k]) : '<span style="color:var(--ink-muted);">—</span>'}</td>`).join('')}
              <td class="num"><strong>${fmtCur(tot)}</strong></td>
            </tr>`;
        }).join('');
        tfoot.innerHTML = `<tr style="background:var(--surface-muted);font-weight:800;"><td>Total</td>${slKeys.map(k => `<td class="num">${fmtCur(isFmcM ? (bySl[k]?.fmc || 0) : (bySl[k]?.fund || 0))}</td>`).join('')}<td class="num">${fmtCur(isFmcM ? d.fmc : d.capFund)}</td></tr>`;
      }
      tbody.querySelectorAll('tr[data-ovmc]').forEach(tr => {
        tr.addEventListener('click', () => {
          const mc = tr.getAttribute('data-ovmc');
          if (mc === '60243') { st.mc = mc; renderFilterBar(); renderActiveView(); }
          else openStudioModal({ type: 'machine', mc });
        });
      });
    }
  }

  // ==================== TAB 2: SLAB & YEAR (1-TO-1 CLASSIC ORGANIZATION) ====================
  function renderSlabAndYear() {
    const d = getScopedData();
    const isSlab = st.syMode === 'slab';

    const paneSlab = document.getElementById('stSyPaneSlab');
    const paneYear = document.getElementById('stSyPaneYear');
    if (paneSlab) paneSlab.style.display = isSlab ? 'flex' : 'none';
    if (paneYear) paneYear.style.display = isSlab ? 'none' : 'flex';

    const btnTbl = document.getElementById('btnStSyTableToggle');
    const btnHmr = document.getElementById('btnStSyHmrToggle');
    if (btnTbl) { btnTbl.style.display = isSlab ? 'inline-flex' : 'none'; btnTbl.classList.toggle('active', st.syShowTable); }
    if (btnHmr) { btnHmr.style.display = isSlab ? 'inline-flex' : 'none'; btnHmr.classList.toggle('active', st.syShowHmr); }

    const buildRows = (byYrMode) => {
      const m = {};
      d.yw.forEach(r => {
        const k = byYrMode ? r.year : r.slab;
        if (!k || k === 'Unassigned') return;
        if (!m[k]) m[k] = { key: k, hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0, rateSum: 0, paritySum: 0 };
        const hrs = Number(r.run_hrs) || 0;
        m[k].hrs += hrs;
        m[k].fund += Number(r.cap_value) || 0;
        m[k].rateSum += (Number(r.cost_hr_num) || 0) * hrs;
        m[k].paritySum += (Number(r.parity) || 1) * hrs;
      });
      d.cc.forEach(r => {
        const k = byYrMode ? r.year : r.slab;
        if (!k || k === 'Unassigned') return;
        if (!m[k]) m[k] = { key: k, hrs: 0, fund: 0, fmc: 0, nonCap: 0, get: 0, rateSum: 0, paritySum: 0 };
        const v = Number(r.total_consumption) || 0;
        if (r.category === 'Cap Consumption') m[k].fmc += v;
        else if (r.category === 'GET') m[k].get += v;
        else m[k].nonCap += v;
      });
      return Object.values(m).sort((a, b) => byYrMode ? yearNum(a.key) - yearNum(b.key) : slabNum(a.key) - slabNum(b.key));
    };

    const slabRows = buildRows(false);
    const yearRows = buildRows(true);
    const activeRows = isSlab ? slabRows : yearRows;
    const peak = [...activeRows].sort((a, b) => (b.fmc + b.nonCap + b.get) - (a.fmc + a.nonCap + a.get))[0];

    document.getElementById('stSyKpis').innerHTML = `
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot blue"></span>Periods Covered</span>
        <div class="st-kpi-value">${activeRows.length} ${isSlab ? 'Slabs' : 'Years'}</div>
        <div class="st-kpi-sub-row"><span class="st-badge neutral">${fmtNum(Math.round(d.runHrs))} hrs</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot red"></span>Peak Spend ${isSlab ? 'Slab' : 'Year'}</span>
        <div class="st-kpi-value">${peak ? esc(peak.key) : '—'}</div>
        <div class="st-kpi-sub-row"><span class="st-badge red">${peak ? fmtCur(peak.fmc + peak.nonCap + peak.get) : '—'}</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot green"></span>CAP Fund</span>
        <div class="st-kpi-value">${fmtCur(d.capFund)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge green">Allocated</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot blue"></span>FMC Spend</span>
        <div class="st-kpi-value">${fmtCur(d.fmc)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge blue">${d.utilPct.toFixed(1)}% util.</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot ${d.net >= 0 ? 'green' : 'red'}"></span>Net Balance</span>
        <div class="st-kpi-value" style="color:${d.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(d.net)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge ${d.net >= 0 ? 'green' : 'red'}">${d.net >= 0 ? 'Surplus' : 'Overrun'}</span></div>
      </div>
    `;

    if (isSlab) {
      // Main Slab Stacked Chart + CAP Fund Line
      destroyChart('syMain');
      const c = document.getElementById('stChartSyMain');
      if (c && window.Chart) {
        st.charts.syMain = new Chart(c.getContext('2d'), {
          type: 'bar',
          data: {
            labels: slabRows.map(r => r.key),
            datasets: [
              { label: 'CAP (FMC)', data: slabRows.map(r => Math.round(r.fmc)), backgroundColor: '#0A84FF', borderRadius: 5, stack: 's' },
              { label: 'Non-Cap', data: slabRows.map(r => Math.round(r.nonCap)), backgroundColor: '#F59E0B', borderRadius: 5, stack: 's' },
              { label: 'GET', data: slabRows.map(r => Math.round(r.get)), backgroundColor: '#F0715E', borderRadius: 5, stack: 's' },
              { label: 'CAP Fund', data: slabRows.map(r => Math.round(r.fund)), type: 'line', borderColor: '#10B981', borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#FFFFFF', fill: false }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const r = slabRows[els[0].index];
              if (r) { st.sySelectedSlab = r.key; renderSlabDrill(d, slabRows); }
            },
            plugins: {
              legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, weight: 600 } } },
              tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } }
            },
            scales: {
              x: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 11, weight: 600 } } },
              y: { stacked: true, beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', callback: v => fmtCur(v) } }
            }
          }
        });
      }

      // Toggleable Calculation Table
      const calcWrap = document.getElementById('stSyCalcWrap');
      if (calcWrap) calcWrap.style.display = st.syShowTable ? 'block' : 'none';
      const tbodyC = document.getElementById('stTbodySyCalc');
      if (tbodyC) {
        tbodyC.innerHTML = slabRows.map(r => {
          const net = r.fund - r.fmc;
          return `<tr><td><strong>${esc(r.key)}</strong></td><td class="num">${fmtNum(Math.round(r.hrs))}</td><td class="num">${fmtCur(r.fund)}</td><td class="num">${fmtCur(r.fmc)}</td><td class="num">${fmtCur(r.nonCap)}</td><td class="num">${fmtCur(r.get)}</td><td class="num"><span class="st-badge ${net >= 0 ? 'green' : 'red'}">${fmtCur(net)}</span></td></tr>`;
        }).join('');
      }

      renderSlabDrill(d, slabRows);

      // Toggleable HMR Life Matrix
      const hmrCard = document.getElementById('stSyHmrCard');
      if (hmrCard) hmrCard.style.display = st.syShowHmr ? 'block' : 'none';
      if (st.syShowHmr) renderSyHmrMatrix(d);
    } else {
      // Year-wise CAP Calculation Pane
      destroyChart('syYear');
      const cy = document.getElementById('stChartSyYear');
      if (cy && window.Chart) {
        st.charts.syYear = new Chart(cy.getContext('2d'), {
          type: 'bar',
          data: {
            labels: yearRows.map(r => r.key),
            datasets: [
              { label: 'CAP (FMC)', data: yearRows.map(r => Math.round(r.fmc)), backgroundColor: '#0A84FF', borderRadius: 5, stack: 'y' },
              { label: 'Non-Cap', data: yearRows.map(r => Math.round(r.nonCap)), backgroundColor: '#F59E0B', borderRadius: 5, stack: 'y' },
              { label: 'GET', data: yearRows.map(r => Math.round(r.get)), backgroundColor: '#F0715E', borderRadius: 5, stack: 'y' },
              { label: 'CAP Fund', data: yearRows.map(r => Math.round(r.fund)), type: 'line', borderColor: '#10B981', borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: '#FFFFFF', fill: false }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const r = yearRows[els[0].index];
              if (r) openStudioModal({ type: 'period', ctx: { kind: 'hist_year', key: r.key, label: r.key } });
            },
            plugins: {
              legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, weight: 600 } } },
              tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } }
            },
            scales: {
              x: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 11, weight: 600 } } },
              y: { stacked: true, beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', callback: v => fmtCur(v) } }
            }
          }
        });
      }

      const tbodyY = document.getElementById('stTbodySyYearMatrix');
      if (tbodyY) {
        tbodyY.innerHTML = yearRows.map(r => {
          const avgRate = r.hrs > 0 ? r.rateSum / r.hrs : 0;
          const avgParity = r.hrs > 0 ? r.paritySum / r.hrs : 1;
          const net = r.fund - r.fmc;
          const util = r.fund > 0 ? (r.fmc / r.fund) * 100 : 0;
          return `
            <tr class="clickable" data-syyr="${esc(r.key)}">
              <td><strong>${esc(r.key)}</strong></td>
              <td class="num">${fmtNum(Math.round(r.hrs))}</td>
              <td class="num">₹${fmtNum(Math.round(avgRate))}</td>
              <td class="num">${avgParity.toFixed(2)}×</td>
              <td class="num" style="color:var(--green);font-weight:700;">${fmtCur(r.fund)}</td>
              <td class="num" style="color:var(--accent);font-weight:700;">${fmtCur(r.fmc)}</td>
              <td class="num">${fmtCur(r.nonCap)}</td>
              <td class="num">${fmtCur(r.get)}</td>
              <td class="num"><span class="st-badge ${net >= 0 ? 'green' : 'red'}">${fmtCur(net)}</span></td>
              <td class="num"><strong>${util.toFixed(1)}%</strong></td>
            </tr>`;
        }).join('');
        tbodyY.querySelectorAll('tr[data-syyr]').forEach(tr => {
          tr.addEventListener('click', () => {
            const y = tr.getAttribute('data-syyr');
            openStudioModal({ type: 'period', ctx: { kind: 'hist_year', key: y, label: y } });
          });
        });
      }
    }
  }

  function renderSlabDrill(d, slabRowsArg) {
    const slabMap = {};
    d.cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!slabMap[r.slab]) slabMap[r.slab] = { key: r.slab, fmc: 0, nonCap: 0, get: 0, total: 0, lines: 0 };
      const v = Number(r.total_consumption) || 0;
      if (r.category === 'Cap Consumption') slabMap[r.slab].fmc += v;
      else if (r.category === 'GET') slabMap[r.slab].get += v;
      else slabMap[r.slab].nonCap += v;
      slabMap[r.slab].total += v;
      slabMap[r.slab].lines += 1;
    });
    const slabList = Object.values(slabMap).sort((a, b) => slabNum(a.key) - slabNum(b.key));
    if (!st.sySelectedSlab || !slabMap[st.sySelectedSlab]) {
      st.sySelectedSlab = slabList.length ? [...slabList].sort((a, b) => b.total - a.total)[0].key : null;
    }

    const sel = st.sySelectedSlab;
    const badge = document.getElementById('stSySelBadge');
    if (badge) badge.textContent = sel ? `Selected: ${sel}` : 'No Slab';
    const title = document.getElementById('stSyDrillTitle');
    if (title) title.textContent = sel ? `${sel} Breakdown` : 'Slab Breakdown';

    // Left Chart: Slab Distribution (Horizontal Stacked Bar OR Donut)
    destroyChart('syDist');
    const cDist = document.getElementById('stChartSyDist');
    if (cDist && window.Chart) {
      const palette = ['#0A84FF', '#10B981', '#8B5CF6', '#F59E0B', '#F0715E', '#0EA5E9', '#EC4899', '#14B8A6', '#6366F1'];
      if (st.syDistMode === 'donut') {
        st.charts.syDist = new Chart(cDist.getContext('2d'), {
          type: 'doughnut',
          data: {
            labels: slabList.map(x => x.key),
            datasets: [{ data: slabList.map(x => Math.round(x.total)), backgroundColor: slabList.map((_, i) => palette[i % palette.length]), borderWidth: 3, borderColor: '#FFFFFF', cutout: '60%' }]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const k = slabList[els[0].index]?.key;
              if (k) { st.sySelectedSlab = k; renderSlabDrill(d, slabRowsArg); }
            },
            plugins: {
              legend: { position: 'right', labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5, weight: 600 } } },
              tooltip: { backgroundColor: '#141625', callbacks: { label: c => ` ${c.label}: ${fmtCur(c.raw)}` } }
            }
          }
        });
      } else {
        st.charts.syDist = new Chart(cDist.getContext('2d'), {
          type: 'bar',
          data: {
            labels: slabList.map(x => x.key),
            datasets: [
              { label: 'CAP (FMC)', data: slabList.map(x => Math.round(x.fmc)), backgroundColor: slabList.map(x => x.key === sel ? '#0066D6' : '#0A84FF'), borderRadius: 4, stack: 'd' },
              { label: 'Non-Cap', data: slabList.map(x => Math.round(x.nonCap)), backgroundColor: '#F59E0B', borderRadius: 4, stack: 'd' },
              { label: 'GET', data: slabList.map(x => Math.round(x.get)), backgroundColor: '#F0715E', borderRadius: 4, stack: 'd' }
            ]
          },
          options: {
            indexAxis: 'y', responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const k = slabList[els[0].index]?.key;
              if (k) { st.sySelectedSlab = k; renderSlabDrill(d, slabRowsArg); }
            },
            plugins: {
              legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5, weight: 600 } } },
              tooltip: { backgroundColor: '#141625', callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } }
            },
            scales: {
              x: { stacked: true, beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', callback: v => fmtCur(v) } },
              y: { stacked: true, grid: { display: false }, border: { display: false }, ticks: { color: '#5B6474', font: { size: 11, weight: 600 } } }
            }
          }
        });
      }
    }

    // Right Chart: Selected Slab Spare Sub-Category Breakdown
    const slabRows = sel ? d.cc.filter(r => r.slab === sel) : [];
    const scMap = {};
    slabRows.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      scMap[sc] = (scMap[sc] || 0) + (Number(r.total_consumption) || 0);
    });
    const scList = Object.entries(scMap).sort((a, b) => b[1] - a[1]);

    destroyChart('sySubCat');
    const cSc = document.getElementById('stChartSySubCat');
    if (cSc && window.Chart) {
      const scCols = ['#0A84FF', '#F59E0B', '#F0715E', '#10B981', '#8B5CF6'];
      st.charts.sySubCat = new Chart(cSc.getContext('2d'), {
        type: 'bar',
        data: {
          labels: scList.map(x => x[0]),
          datasets: [{ data: scList.map(x => Math.round(x[1])), backgroundColor: scList.map((_, i) => scCols[i % scCols.length]), borderRadius: 5 }]
        },
        options: {
          indexAxis: 'y', responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { backgroundColor: '#141625', callbacks: { label: c => ` ${fmtCur(c.raw)}` } } },
          scales: {
            x: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { color: '#8B95A5', font: { size: 10 }, callback: v => fmtCur(v) } },
            y: { grid: { display: false }, border: { display: false }, ticks: { color: '#141625', font: { size: 11, weight: 600 } } }
          }
        }
      });
    }

    // Materials Table (Click -> Part Life)
    const mlMap = {};
    (DATA.materialLife || []).forEach(m => { mlMap[m.material] = m; });
    const matMap = {};
    slabRows.forEach(r => {
      const k = r.material || 'UNKNOWN';
      if (!matMap[k]) matMap[k] = { mat: k, umc: r.umc_no || '', desc: r.description || k, sc: r.sub_category || 'Maintenance Consumable', qty: 0, spend: 0 };
      if (!matMap[k].umc && r.umc_no) matMap[k].umc = r.umc_no;
      matMap[k].qty += Number(r.qty) || 0;
      matMap[k].spend += Number(r.total_consumption) || 0;
    });
    const q = (st.syMatSearch || '').toLowerCase();
    const mats = Object.values(matMap)
      .filter(m => !q || `${m.mat} ${m.umc} ${m.desc} ${m.sc}`.toLowerCase().includes(q))
      .sort((a, b) => b.spend - a.spend)
      .slice(0, 60);

    const tbody = document.getElementById('stTbodySyMats');
    if (tbody) {
      tbody.innerHTML = mats.map(m => {
        const life = mlMap[m.mat]?.avg_life_hmr;
        return `
          <tr class="clickable" data-symat="${esc(m.mat)}" title="Click to inspect ${esc(m.mat)} in Part Life">
            <td>
              <strong style="color:var(--accent);">${esc(m.mat)}</strong>
              ${m.umc ? `<span class="st-badge green" style="margin-left:5px;font-size:10px;">${esc(m.umc)}</span>` : ''}
              <div style="font-size:11px;color:var(--ink-muted);max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.desc)}</div>
            </td>
            <td style="font-size:11.5px;">${esc(m.sc)}</td>
            <td class="num">${fmtNum(m.qty)}</td>
            <td class="num"><strong>${fmtCur(m.spend)}</strong></td>
            <td class="num">${life ? `${fmtNum(Math.round(life))}h` : '—'}</td>
          </tr>`;
      }).join('');
      tbody.querySelectorAll('tr[data-symat]').forEach(tr => {
        tr.addEventListener('click', () => openPartLifeFor(tr.getAttribute('data-symat')));
      });
    }
  }

  function renderSyHmrMatrix(d) {
    const q = (st.syHmrSearch || '').trim().toLowerCase();
    const isHmr = st.syHmrUnit === 'hmr';
    const unitLbl = isHmr ? 'hrs' : 'days';
    const candidates = (DATA.materialLife || []).filter(m =>
      m.avg_life_hmr > 0 &&
      (m.machines || []).some(x => d.mcSet.has(x.mc)) &&
      (!q || `${m.material} ${m.umc_no || ''} ${m.description || ''}`.toLowerCase().includes(q))
    ).sort((a, b) => (b.total_spend || 0) - (a.total_spend || 0)).slice(0, 12);

    destroyChart('syHmrBench');
    const cv = document.getElementById('stChartSyHmrBench');
    if (cv && window.Chart) {
      st.charts.syHmrBench = new Chart(cv.getContext('2d'), {
        type: 'bar',
        data: {
          labels: candidates.map(m => m.material),
          datasets: [
            { label: `Highest (${unitLbl})`, data: candidates.map(m => Math.round(isHmr ? (m.max_life_hmr || m.avg_life_hmr || 0) : ((m.max_life_hmr || m.avg_life_hmr || 0) / 9))), backgroundColor: '#10B981', borderRadius: 4 },
            { label: `Average (${unitLbl})`, data: candidates.map(m => Math.round(isHmr ? (m.avg_life_hmr || 0) : (m.avg_life_days || 0))), backgroundColor: '#0A84FF', borderRadius: 4 },
            { label: `Lowest (${unitLbl})`, data: candidates.map(m => Math.round(isHmr ? (m.min_life_hmr || m.avg_life_hmr || 0) : ((m.min_life_hmr || m.avg_life_hmr || 0) / 9))), backgroundColor: '#F0715E', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const m = candidates[els[0].index];
            if (m) openPartLifeFor(m.material);
          },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625' } },
          scales: { x: { grid: { display: false }, border: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false } } }
        }
      });
    }
  }

  // ==================== TAB 3: PART LIFE ====================
  function openPartLifeFor(matCode) {
    st.pleMaterial = matCode;
    st.pleSearch = '';
    const inp = document.getElementById('stPleSearch');
    if (inp) inp.value = '';
    switchView('part-life');
  }

  function renderPartLife() {
    const fleet = getScopedFleet();
    const mcSet = new Set(fleet.map(u => u.mc));
    const q = (st.pleSearch || '').trim().toLowerCase();

    let list = (DATA.materialLife || []).filter(m => {
      const mcs = (m.machines || []).filter(x => mcSet.has(x.mc));
      if (!mcs.length) return false;
      if (q && !`${m.material} ${m.umc_no || ''} ${m.description || ''} ${m.sub_category || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    list.sort((a, b) => ((b.life_basis === 'Exact HMR' ? 1 : 0) - (a.life_basis === 'Exact HMR' ? 1 : 0)) || ((b.machines?.length || 0) - (a.machines?.length || 0)) || ((b.total_spend || 0) - (a.total_spend || 0)));

    const sel = document.getElementById('stPleSelect');
    if (sel) {
      sel.innerHTML = list.slice(0, 120).map(m =>
        `<option value="${esc(m.material)}">${esc(m.material)}${m.umc_no ? ` (${m.umc_no})` : ''} — ${esc((m.description || '').slice(0, 34))}</option>`
      ).join('');
      if (!st.pleMaterial || !list.some(m => m.material === st.pleMaterial)) {
        st.pleMaterial = list[0]?.material || null;
      }
      if (st.pleMaterial) sel.value = st.pleMaterial;
    }

    const item = list.find(m => m.material === st.pleMaterial) || list[0];
    if (!item) {
      document.getElementById('stPleKpis').innerHTML = `<div class="st-kpi-cell" style="grid-column:1/-1;">No matching tracked parts in active scope.</div>`;
      return;
    }

    const isHmr = st.pleUnit === 'hmr';
    const unitLbl = isHmr ? 'hrs' : 'days';
    const mcList = (item.machines || []).filter(x => mcSet.has(x.mc)).map(x => {
      const h = Number(x.mc_avg_hmr ?? x.avg_life_hmr) || 0;
      const dy = Number(x.mc_avg_days ?? x.avg_life_days) || (h > 0 && x.daily_hrs > 0 ? h / x.daily_hrs : 0);
      return { ...x, _hmr: h, _days: dy, val: Math.round(isHmr ? h : dy) };
    }).sort((a, b) => b.val - a.val);

    const validVals = mcList.map(x => x.val).filter(v => v > 0);
    const highVal = validVals.length ? Math.max(...validVals) : Math.round(isHmr ? (item.max_life_hmr || item.avg_life_hmr || 0) : (item.avg_life_days || 0));
    const lowVal = validVals.length ? Math.min(...validVals) : Math.round(isHmr ? (item.min_life_hmr || item.avg_life_hmr || 0) : (item.avg_life_days || 0));
    const avgVal = validVals.length ? Math.round(validVals.reduce((a, b) => a + b, 0) / validVals.length) : Math.round(isHmr ? (item.avg_life_hmr || 0) : (item.avg_life_days || 0));
    const bestMc = mcList.find(x => x.val === highVal)?.mc || '—';

    const basisBadge = document.getElementById('stPleBasisBadge');
    if (basisBadge) basisBadge.textContent = item.life_basis || 'Tracked';

    document.getElementById('stPleKpis').innerHTML = `
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot blue"></span>Selected Part</span>
        <div class="st-kpi-value" style="font-size:17px;">${esc(item.material)}</div>
        <div class="st-kpi-sub-row">${item.umc_no ? `<span class="st-badge green">UMC ${esc(item.umc_no)}</span>` : '<span class="st-badge neutral">OEM Code</span>'}</div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot green"></span>Highest Benchmark</span>
        <div class="st-kpi-value" style="color:var(--green);">${highVal > 0 ? `${fmtNum(highVal)} ${unitLbl}` : '—'}</div>
        <div class="st-kpi-sub-row"><span class="st-badge green">Best: ${esc(bestMc)}</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot blue"></span>Fleet Avg Life</span>
        <div class="st-kpi-value">${avgVal > 0 ? `${fmtNum(avgVal)} ${unitLbl}` : '—'}</div>
        <div class="st-kpi-sub-row"><span class="st-badge blue">${mcList.length} machines</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot red"></span>Lowest Observed</span>
        <div class="st-kpi-value" style="color:var(--coral);">${lowVal > 0 ? `${fmtNum(lowVal)} ${unitLbl}` : '—'}</div>
        <div class="st-kpi-sub-row"><span class="st-badge red">Watchlist</span></div>
      </div>
      <div class="st-kpi-cell">
        <span class="st-kpi-label"><span class="st-dot amber"></span>Total Spend &amp; VMI</span>
        <div class="st-kpi-value">${fmtCur(item.total_spend || 0)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge neutral">VMI: ${item.vmi_avail != null ? fmtNum(item.vmi_avail) : 'Unmapped'}</span></div>
      </div>
    `;

    // Machine-to-Machine Life Chart
    destroyChart('pleMc');
    const c1 = document.getElementById('stChartPleMc');
    if (c1 && window.Chart) {
      const plotMcs = mcList.filter(x => x.val > 0);
      st.charts.pleMc = new Chart(c1.getContext('2d'), {
        type: 'bar',
        data: {
          labels: plotMcs.map(x => x.mc),
          datasets: [
            { label: `Avg Life (${unitLbl})`, data: plotMcs.map(x => x.val), backgroundColor: plotMcs.map(x => x.val === highVal ? '#10B981' : (x.val === lowVal ? '#F0715E' : '#0A84FF')), borderRadius: 6 },
            { label: 'Fleet Avg', data: plotMcs.map(() => avgVal), type: 'line', borderColor: '#141625', borderDash: [5, 4], borderWidth: 2, pointRadius: 0, fill: false }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625' } },
          scales: { x: { grid: { display: false }, border: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false } } }
        }
      });
    }

    // Slab-wise Life Progression Chart + Chronological Replacement History (using effective_hmr & inv_date)
    const allPartPos = (DATA.capConsumption || []).filter(r => r.material === item.material && mcSet.has(r.mc));
    const poLines = allPartPos.filter(r => Number(r.effective_hmr) > 0);
    const byMcPo = {};
    poLines.forEach(r => { if (!byMcPo[r.mc]) byMcPo[r.mc] = []; byMcPo[r.mc].push(r); });
    const slabAcc = {};
    const histRows = [];
    Object.values(byMcPo).forEach(arr => {
      arr.sort((a, b) => (Number(a.effective_hmr) || 0) - (Number(b.effective_hmr) || 0));
      let prevHmr = null;
      arr.forEach((r) => {
        const hmr = Number(r.effective_hmr) || 0;
        let interval = null;
        if (prevHmr !== null) {
          const diff = hmr - prevHmr;
          if (diff >= 50) {
            interval = isHmr ? diff : Math.round(diff / 9);
            if (r.slab && r.slab !== 'Unassigned') {
              if (!slabAcc[r.slab]) slabAcc[r.slab] = [];
              slabAcc[r.slab].push(interval);
            }
          }
        }
        prevHmr = hmr;
        histRows.push({ date: r.inv_date || '—', mc: r.mc, slab: r.slab || '—', hmr, interval, qty: Number(r.qty) || 0, spend: Number(r.total_consumption) || 0 });
      });
    });
    const slabKeys = Object.keys(slabAcc).sort((a, b) => slabNum(a) - slabNum(b));

    destroyChart('pleSlab');
    const c2 = document.getElementById('stChartPleSlab');
    if (c2 && window.Chart) {
      st.charts.pleSlab = new Chart(c2.getContext('2d'), {
        type: 'bar',
        data: {
          labels: slabKeys.length ? slabKeys : ['Fleet Avg'],
          datasets: [{
            label: `Avg Life (${unitLbl})`,
            data: slabKeys.length ? slabKeys.map(k => Math.round(slabAcc[k].reduce((a, b) => a + b, 0) / slabAcc[k].length)) : [avgVal],
            backgroundColor: '#8B5CF6',
            borderRadius: 6
          }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { backgroundColor: '#141625' } },
          scales: { x: { grid: { display: false }, border: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false } } }
        }
      });
    }

    // Machine-Wise Consumption Spend & Quantity (Dual-Axis Chart)
    const sqMap = {};
    allPartPos.forEach(r => {
      if (!sqMap[r.mc]) sqMap[r.mc] = { mc: r.mc, spend: 0, qty: 0 };
      sqMap[r.mc].spend += Number(r.total_consumption) || 0;
      sqMap[r.mc].qty += Number(r.qty) || 0;
    });
    const sqList = Object.values(sqMap).sort((a, b) => b.spend - a.spend);
    destroyChart('pleSpendQty');
    const cSq = document.getElementById('stChartPleSpendQty');
    if (cSq && window.Chart) {
      st.charts.pleSpendQty = new Chart(cSq.getContext('2d'), {
        type: 'bar',
        data: {
          labels: sqList.map(x => x.mc),
          datasets: [
            { label: 'Spend (₹)', data: sqList.map(x => Math.round(x.spend)), backgroundColor: '#0A84FF', borderRadius: 5, yAxisID: 'y' },
            { label: 'Qty', data: sqList.map(x => x.qty), type: 'line', borderColor: '#F59E0B', backgroundColor: '#F59E0B', borderWidth: 2.2, pointRadius: 4, yAxisID: 'y1', fill: false }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625' } },
          scales: {
            x: { grid: { display: false }, border: { display: false } },
            y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { callback: v => fmtCur(v) } },
            y1: { position: 'right', beginAtZero: true, grid: { display: false }, border: { display: false } }
          }
        }
      });
    }

    // Machine Lifecycle Table
    const tbody = document.getElementById('stTbodyPleMc');
    if (tbody) {
      tbody.innerHTML = mcList.map(m => `
        <tr class="clickable" data-plemc="${esc(m.mc)}">
          <td><strong>${esc(m.mc)}</strong> <span style="color:var(--ink-muted);font-size:11px;">${esc(EQ_SHORT[m.equipment] || m.equipment)}</span></td>
          <td class="num"><strong>${m._hmr ? `${fmtNum(Math.round(m._hmr))}h` : '—'}</strong></td>
          <td class="num">${m._days ? `${fmtNum(Math.round(m._days))}d` : '—'}</td>
          <td class="num">${fmtNum(m.events_count || 0)}</td>
          <td class="num">${m.elapsed_hmr != null ? `${fmtNum(Math.round(m.elapsed_hmr))}h` : '—'}</td>
          <td><span class="st-badge ${m.status === 'overdue' ? 'red' : (m.status === 'dormant' ? 'neutral' : 'green')}">${esc(m.status || 'healthy')}</span></td>
        </tr>`).join('');
      tbody.querySelectorAll('tr[data-plemc]').forEach(tr => {
        tr.addEventListener('click', () => openStudioModal({ type: 'machine', mc: tr.getAttribute('data-plemc') }));
      });
    }

    // Chronological Replacement History Table
    histRows.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const hCnt = document.getElementById('stPleHistCount');
    if (hCnt) hCnt.textContent = `${histRows.length} Events`;
    const hBody = document.getElementById('stTbodyPleHist');
    if (hBody) {
      hBody.innerHTML = histRows.slice(0, 80).map(h => `
        <tr class="clickable" data-histmc="${esc(h.mc)}">
          <td>${esc(String(h.date).slice(0, 10))}</td>
          <td><strong>${esc(h.mc)}</strong></td>
          <td><span class="st-badge blue">${esc(h.slab)}</span></td>
          <td class="num">${fmtNum(Math.round(h.hmr))} hrs</td>
          <td class="num">${h.interval ? `<strong style="color:var(--green);">${fmtNum(Math.round(h.interval))} ${unitLbl}</strong>` : '<span style="color:var(--ink-muted);">Initial</span>'}</td>
          <td class="num">${fmtNum(h.qty)}</td>
          <td class="num"><strong>${fmtCur(h.spend)}</strong></td>
        </tr>`).join('');
      hBody.querySelectorAll('tr[data-histmc]').forEach(tr => {
        tr.addEventListener('click', () => openStudioModal({ type: 'machine', mc: tr.getAttribute('data-histmc') }));
      });
    }
  }

  // ==================== TAB 4: FLEET CONSUMPTION (1-TO-1 CLASSIC ORGANIZATION) ====================
  function renderFleetConsumption() {
    const d = getScopedData();
    const uniqueUmcs = new Set(d.cc.map(r => r.material).filter(Boolean)).size;
    const isSlabs = st.fcSubMode === 'slabs';

    const paneSlabs = document.getElementById('stFcPaneSlabs');
    const paneBench = document.getElementById('stFcPaneBench');
    if (paneSlabs) paneSlabs.style.display = isSlabs ? 'flex' : 'none';
    if (paneBench) paneBench.style.display = isSlabs ? 'none' : 'flex';
    const btnTbl = document.getElementById('btnStFcTableToggle');
    if (btnTbl) { btnTbl.style.display = isSlabs ? 'inline-flex' : 'none'; btnTbl.classList.toggle('active', st.fcShowTable); }

    document.getElementById('stFcKpis').innerHTML = `
      <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot violet"></span>Fleet Total Spend</span><div class="st-kpi-value">${fmtCur(d.total)}</div><div class="st-kpi-sub-row"><span class="st-badge neutral">${d.fleet.length} units</span></div></div>
      <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot blue"></span>CAP (FMC)</span><div class="st-kpi-value">${fmtCur(d.fmc)}</div><div class="st-kpi-sub-row"><span class="st-badge blue">${d.total > 0 ? ((d.fmc / d.total) * 100).toFixed(1) : '0.0'}%</span></div></div>
      <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot amber"></span>Non-Cap</span><div class="st-kpi-value">${fmtCur(d.nonCap)}</div><div class="st-kpi-sub-row"><span class="st-badge amber">${d.total > 0 ? ((d.nonCap / d.total) * 100).toFixed(1) : '0.0'}%</span></div></div>
      <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot red"></span>GET Spend</span><div class="st-kpi-value">${fmtCur(d.get)}</div><div class="st-kpi-sub-row"><span class="st-badge red">${d.total > 0 ? ((d.get / d.total) * 100).toFixed(1) : '0.0'}%</span></div></div>
      <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot green"></span>Unique Spares</span><div class="st-kpi-value">${fmtNum(uniqueUmcs)}</div><div class="st-kpi-sub-row"><span class="st-badge green">${fmtNum(d.cc.length)} PO lines</span></div></div>
    `;

    if (isSlabs) {
      // Machine Chips for Overall Slab Breakdown
      const chipsEl = document.getElementById('stFcMcChips');
      if (chipsEl) {
        if (st.fcSelectedMc !== 'ALL' && !d.fleet.some(u => u.mc === st.fcSelectedMc)) st.fcSelectedMc = 'ALL';
        const chips = [{ key: 'ALL', lbl: `All Units (${d.fleet.length})` }, ...d.fleet.map(u => ({ key: u.mc, lbl: `${u.mc} (${u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'})` }))];
        chipsEl.innerHTML = chips.map(c => `<button type="button" class="st-chip ${st.fcSelectedMc === c.key ? 'active' : ''}" data-fcmc="${esc(c.key)}">${esc(c.lbl)}</button>`).join('');
        chipsEl.querySelectorAll('.st-chip').forEach(btn => {
          btn.addEventListener('click', () => { st.fcSelectedMc = btn.getAttribute('data-fcmc') || 'ALL'; renderFleetConsumption(); });
        });
      }

      const mcLines = st.fcSelectedMc === 'ALL' ? d.cc : d.cc.filter(r => r.mc === st.fcSelectedMc);
      const slMap = {};
      mcLines.forEach(r => {
        if (!r.slab || r.slab === 'Unassigned') return;
        if (!slMap[r.slab]) slMap[r.slab] = { slab: r.slab, fmc: 0, nonCap: 0, get: 0 };
        const v = Number(r.total_consumption) || 0;
        if (r.category === 'Cap Consumption') slMap[r.slab].fmc += v;
        else if (r.category === 'GET') slMap[r.slab].get += v;
        else slMap[r.slab].nonCap += v;
      });
      const slRows = Object.values(slMap).sort((a, b) => slabNum(a.slab) - slabNum(b.slab));

      destroyChart('fcSlab');
      const c1 = document.getElementById('stChartFcSlab');
      if (c1 && window.Chart) {
        st.charts.fcSlab = new Chart(c1.getContext('2d'), {
          type: 'bar',
          data: {
            labels: slRows.map(r => r.slab),
            datasets: [
              { label: 'CAP (FMC)', data: slRows.map(r => Math.round(r.fmc)), backgroundColor: '#0A84FF', borderRadius: 5, stack: 's' },
              { label: 'Non-Cap', data: slRows.map(r => Math.round(r.nonCap)), backgroundColor: '#F59E0B', borderRadius: 5, stack: 's' },
              { label: 'GET', data: slRows.map(r => Math.round(r.get)), backgroundColor: '#F0715E', borderRadius: 5, stack: 's' }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const sl = slRows[els[0].index]?.slab;
              if (sl) openSlabDrawer(st.equipment === 'ALL' ? 'ALL' : st.equipment, st.fcSelectedMc, sl);
            },
            plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } } },
            scales: { x: { stacked: true, grid: { display: false }, border: { display: false } }, y: { stacked: true, beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { callback: v => fmtCur(v) } } }
          }
        });
      }

      // Toggleable Overall Table
      const ovWrap = document.getElementById('stFcOverallTableWrap');
      if (ovWrap) ovWrap.style.display = st.fcShowTable ? 'block' : 'none';
      const ovBody = document.getElementById('stTbodyFcOverall');
      if (ovBody) {
        ovBody.innerHTML = slRows.map(r => `<tr><td><strong>${esc(r.slab)}</strong></td><td class="num">${fmtCur(r.fmc)}</td><td class="num">${fmtCur(r.nonCap)}</td><td class="num">${fmtCur(r.get)}</td><td class="num"><strong>${fmtCur(r.fmc + r.nonCap + r.get)}</strong></td></tr>`).join('');
      }

      // Machine-to-Machine Comparison with Slab Filter
      const compSel = document.getElementById('stFcCompSlab');
      const allSlabs = Array.from(new Set(d.cc.map(r => r.slab).filter(s => s && s !== 'Unassigned'))).sort((a, b) => slabNum(a) - slabNum(b));
      if (compSel) {
        compSel.innerHTML = `<option value="ALL">All Slabs Combined</option>` + allSlabs.map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
        if (st.fcCompSlab !== 'ALL' && !allSlabs.includes(st.fcCompSlab)) st.fcCompSlab = 'ALL';
        compSel.value = st.fcCompSlab;
      }

      const compLines = st.fcCompSlab === 'ALL' ? d.cc : d.cc.filter(r => r.slab === st.fcCompSlab);
      const mcComp = d.fleet.map(u => {
        let fmc = 0, nonCap = 0, get = 0;
        const slCnt = {};
        compLines.filter(r => r.mc === u.mc).forEach(r => {
          const v = Number(r.total_consumption) || 0;
          if (r.category === 'Cap Consumption') fmc += v;
          else if (r.category === 'GET') get += v;
          else nonCap += v;
          if (r.slab && r.slab !== 'Unassigned') slCnt[r.slab] = (slCnt[r.slab] || 0) + v;
        });
        const topSl = Object.entries(slCnt).sort((a, b) => b[1] - a[1])[0]?.[0] || (allSlabs[0] || 'SLAB 1');
        return { u, mc: u.mc, eq: u.equipment, fmc, nonCap, get, total: fmc + nonCap + get, topSl };
      });

      destroyChart('fcComp');
      const c2 = document.getElementById('stChartFcComp');
      if (c2 && window.Chart) {
        st.charts.fcComp = new Chart(c2.getContext('2d'), {
          type: 'bar',
          data: {
            labels: mcComp.map(x => x.mc),
            datasets: [
              { label: 'CAP (FMC)', data: mcComp.map(x => Math.round(x.fmc)), backgroundColor: '#0A84FF', borderRadius: 5, stack: 'm' },
              { label: 'Non-Cap', data: mcComp.map(x => Math.round(x.nonCap)), backgroundColor: '#F59E0B', borderRadius: 5, stack: 'm' },
              { label: 'GET', data: mcComp.map(x => Math.round(x.get)), backgroundColor: '#F0715E', borderRadius: 5, stack: 'm' }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const row = mcComp[els[0].index];
              if (row) openSlabDrawer(row.eq, row.mc, st.fcCompSlab === 'ALL' ? row.topSl : st.fcCompSlab);
            },
            plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } } },
            scales: { x: { stacked: true, grid: { display: false }, border: { display: false } }, y: { stacked: true, beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { callback: v => fmtCur(v) } } }
          }
        });
      }

      // Individual Equipment Slab Breakdown Cards
      const cardsEl = document.getElementById('stFcEquipCards');
      if (cardsEl) {
        cardsEl.innerHTML = mcComp.map(x => `
          <div class="st-equip-mini-card" data-eqcardmc="${esc(x.mc)}" data-eqcardeq="${esc(x.eq)}" data-eqcardsl="${esc(x.topSl)}">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div>
                <strong style="font-size:13.5px;">${esc(x.mc)}</strong>
                <span class="st-badge ${x.u.fleet_cohort === 'New Fleet' ? 'green' : 'neutral'}" style="margin-left:4px;font-size:10px;">${x.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</span>
              </div>
              <span class="st-badge blue" style="font-size:10px;">Peak ${esc(x.topSl)}</span>
            </div>
            <div style="font-size:11.5px;color:var(--ink-muted);">${esc(EQ_SHORT[x.eq] || x.eq)} • ${esc(x.u.model)}</div>
            <div style="font-size:17px;font-weight:800;color:var(--ink);" class="tnum">${fmtCur(x.total)}</div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;font-size:10.5px;">
              <span class="st-badge blue">CAP ${fmtCur(x.fmc)}</span>
              <span class="st-badge amber">NC ${fmtCur(x.nonCap)}</span>
              <span class="st-badge red">GET ${fmtCur(x.get)}</span>
            </div>
          </div>`).join('');
        cardsEl.querySelectorAll('.st-equip-mini-card').forEach(el => {
          el.addEventListener('click', () => openSlabDrawer(el.getAttribute('data-eqcardeq'), el.getAttribute('data-eqcardmc'), el.getAttribute('data-eqcardsl')));
        });
      }
    } else {
      // Pane B: Material Life Benchmarking (Highest vs Average vs Lowest)
      const isHmr = st.fcBmUnit === 'hmr';
      const unitLbl = isHmr ? 'hrs' : 'days';
      const q = (st.fcBmSearch || '').trim().toLowerCase();

      const tracked = (DATA.materialLife || []).filter(m =>
        m.avg_life_hmr > 0 &&
        (m.machines || []).some(x => d.mcSet.has(x.mc)) &&
        (!q || `${m.material} ${m.umc_no || ''} ${m.description || ''} ${m.sub_category || ''}`.toLowerCase().includes(q))
      ).map(m => {
        const scMcs = (m.machines || []).filter(x => d.mcSet.has(x.mc) && (Number(isHmr ? (x.mc_avg_hmr ?? x.avg_life_hmr) : (x.mc_avg_days ?? x.avg_life_days)) || 0) > 0);
        const vals = scMcs.map(x => Math.round(Number(isHmr ? (x.mc_avg_hmr ?? x.avg_life_hmr) : (x.mc_avg_days ?? x.avg_life_days)) || 0));
        const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : Math.round(isHmr ? m.avg_life_hmr : m.avg_life_days);
        const high = vals.length ? Math.max(...vals) : Math.round(isHmr ? (m.max_life_hmr || avg) : (m.max_life_hmr ? m.max_life_hmr / 9 : avg));
        const low = vals.length ? Math.min(...vals) : Math.round(isHmr ? (m.min_life_hmr || avg) : (m.min_life_hmr ? m.min_life_hmr / 9 : avg));
        return { m, low, avg, high };
      }).sort((a, b) => (b.m.total_spend || 0) - (a.m.total_spend || 0));

      const top15 = tracked.slice(0, 15);
      destroyChart('fcBench');
      const cBm = document.getElementById('stChartFcBench');
      if (cBm && window.Chart) {
        st.charts.fcBench = new Chart(cBm.getContext('2d'), {
          type: 'bar',
          data: {
            labels: top15.map(x => x.m.material),
            datasets: [
              { label: `Highest Benchmark (${unitLbl})`, data: top15.map(x => x.high), backgroundColor: '#10B981', borderRadius: 4 },
              { label: `Fleet Average (${unitLbl})`, data: top15.map(x => x.avg), backgroundColor: '#0A84FF', borderRadius: 4 },
              { label: `Lowest Observed (${unitLbl})`, data: top15.map(x => x.low), backgroundColor: '#F0715E', borderRadius: 4 }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const hit = top15[els[0].index];
              if (hit) openPartLifeFor(hit.m.material);
            },
            plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625' } },
            scales: { x: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 10.5 } } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false } } }
          }
        });
      }

      const bmBody = document.getElementById('stTbodyFcBench');
      if (bmBody) {
        bmBody.innerHTML = tracked.slice(0, 100).map(x => `
          <tr class="clickable" data-bmmat="${esc(x.m.material)}">
            <td>
              <strong style="color:var(--accent);">${esc(x.m.material)}</strong>
              ${x.m.umc_no ? `<span class="st-badge green" style="margin-left:4px;font-size:10px;">${esc(x.m.umc_no)}</span>` : ''}
              <div style="font-size:11px;color:var(--ink-muted);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(x.m.description || '')}</div>
            </td>
            <td style="font-size:11.5px;">${esc(x.m.sub_category || 'Maintenance Consumable')}</td>
            <td class="num" style="color:var(--coral);font-weight:700;">${fmtNum(x.low)} ${unitLbl}</td>
            <td class="num" style="color:var(--accent);font-weight:700;">${fmtNum(x.avg)} ${unitLbl}</td>
            <td class="num" style="color:var(--green);font-weight:800;">${fmtNum(x.high)} ${unitLbl}</td>
            <td class="num"><strong>${fmtCur(x.m.total_spend || 0)}</strong></td>
          </tr>`).join('');
        bmBody.querySelectorAll('tr[data-bmmat]').forEach(tr => {
          tr.addEventListener('click', () => openPartLifeFor(tr.getAttribute('data-bmmat')));
        });
      }
    }
  }

  // Slide-Over Slab Drawer (with Prev/Next Slab navigation)
  function openSlabDrawer(fleet, mc, slab) {
    st.drFleet = fleet;
    st.drMc = mc;
    st.drSlab = slab;
    renderSlabDrawer();
    document.getElementById('stDrawerBackdrop')?.classList.add('open');
    document.getElementById('stDrawer')?.classList.add('open');
    document.getElementById('stDrawer')?.setAttribute('aria-hidden', 'false');
  }

  function closeSlabDrawer() {
    destroyChart('drSubChart');
    document.getElementById('stDrawerBackdrop')?.classList.remove('open');
    document.getElementById('stDrawer')?.classList.remove('open');
    document.getElementById('stDrawer')?.setAttribute('aria-hidden', 'true');
  }

  function renderSlabDrawer() {
    destroyChart('drSubChart');
    const d = getScopedData();
    const scopeLines = d.cc.filter(r => {
      if (st.drMc !== 'ALL' && r.mc !== st.drMc) return false;
      if (st.drFleet !== 'ALL' && r.equipment !== st.drFleet) return false;
      return r.slab && r.slab !== 'Unassigned';
    });
    const availSlabs = Array.from(new Set(scopeLines.map(r => r.slab))).sort((a, b) => slabNum(a) - slabNum(b));
    if (availSlabs.length && !availSlabs.includes(st.drSlab)) st.drSlab = availSlabs[0];
    const sIdx = availSlabs.indexOf(st.drSlab);
    const prevS = sIdx > 0 ? availSlabs[sIdx - 1] : null;
    const nextS = sIdx >= 0 && sIdx < availSlabs.length - 1 ? availSlabs[sIdx + 1] : null;

    const scopeLbl = st.drMc !== 'ALL' ? `M/C ${st.drMc}` : (st.drFleet === 'ALL' ? 'All Fleets' : EQ_SHORT[st.drFleet] || st.drFleet);
    document.getElementById('stDrawerTitle').textContent = `${scopeLbl} — ${st.drSlab}`;

    const nav = document.getElementById('stDrawerNav');
    if (nav) {
      nav.innerHTML = `
        <div class="st-mnav-grp">
          <button type="button" class="st-mnav-btn" id="btnDrPrevS" ${prevS ? '' : 'disabled'}><i class="fa-solid fa-chevron-left"></i> ${prevS || 'Prev'}</button>
          <span class="st-badge neutral">${esc(st.drSlab)} (${sIdx + 1}/${Math.max(1, availSlabs.length)})</span>
          <button type="button" class="st-mnav-btn" id="btnDrNextS" ${nextS ? '' : 'disabled'}>${nextS || 'Next'} <i class="fa-solid fa-chevron-right"></i></button>
        </div>
        <button type="button" class="st-mnav-btn" id="btnDrCloseBack"><i class="fa-solid fa-arrow-left"></i> Back</button>
      `;
      nav.querySelector('#btnDrPrevS')?.addEventListener('click', () => { if (prevS) { st.drSlab = prevS; renderSlabDrawer(); } });
      nav.querySelector('#btnDrNextS')?.addEventListener('click', () => { if (nextS) { st.drSlab = nextS; renderSlabDrawer(); } });
      nav.querySelector('#btnDrCloseBack')?.addEventListener('click', closeSlabDrawer);
    }

    const slabRows = scopeLines.filter(r => r.slab === st.drSlab);
    const tot = slabRows.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const scMap = {};
    const matMap = {};
    slabRows.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      scMap[sc] = (scMap[sc] || 0) + (Number(r.total_consumption) || 0);
      const k = r.material || 'UNKNOWN';
      if (!matMap[k]) matMap[k] = { mat: k, umc: r.umc_no || '', desc: r.description || k, sc, qty: 0, spend: 0 };
      if (!matMap[k].umc && r.umc_no) matMap[k].umc = r.umc_no;
      matMap[k].qty += Number(r.qty) || 0;
      matMap[k].spend += Number(r.total_consumption) || 0;
    });
    const scList = Object.entries(scMap).sort((a, b) => b[1] - a[1]);
    const matList = Object.values(matMap).sort((a, b) => b.spend - a.spend).slice(0, 60);

    const body = document.getElementById('stDrawerBody');
    body.innerHTML = `
      <div class="st-w-kpis">
        <div class="st-w-kpi"><div class="st-kpi-label">Slab Spend</div><div style="font-size:18px;font-weight:800;margin-top:3px;" class="tnum">${fmtCur(tot)}</div></div>
        <div class="st-w-kpi"><div class="st-kpi-label">PO Lines</div><div style="font-size:18px;font-weight:800;margin-top:3px;" class="tnum">${fmtNum(slabRows.length)}</div></div>
        <div class="st-w-kpi"><div class="st-kpi-label">Unique Parts</div><div style="font-size:18px;font-weight:800;margin-top:3px;" class="tnum">${fmtNum(Object.keys(matMap).length)}</div></div>
      </div>
      <div style="height:170px;"><canvas id="stDrSubChart"></canvas></div>
      <div class="st-table-wrap" style="flex:1; min-height:240px;">
        <table class="st-table">
          <thead><tr><th>Part No. / SAP UMC</th><th>Sub-Cat</th><th class="num">Qty</th><th class="num">Spend</th></tr></thead>
          <tbody>
            ${matList.map(m => `
              <tr class="clickable" data-drmat="${esc(m.mat)}">
                <td><strong style="color:var(--accent);">${esc(m.mat)}</strong> ${m.umc ? `<span class="st-badge green" style="font-size:10px;">${esc(m.umc)}</span>` : ''}<div style="font-size:11px;color:var(--ink-muted);max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(m.desc)}</div></td>
                <td style="font-size:11px;">${esc(m.sc)}</td>
                <td class="num">${fmtNum(m.qty)}</td>
                <td class="num"><strong>${fmtCur(m.spend)}</strong></td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>
    `;
    body.querySelectorAll('tr[data-drmat]').forEach(tr => {
      tr.addEventListener('click', () => { closeSlabDrawer(); openPartLifeFor(tr.getAttribute('data-drmat')); });
    });
    requestAnimationFrame(() => {
      const cv = document.getElementById('stDrSubChart');
      if (cv && window.Chart && scList.length) {
        const cols = ['#0A84FF', '#F59E0B', '#F0715E', '#10B981', '#8B5CF6'];
        st.charts.drSubChart = new Chart(cv.getContext('2d'), {
          type: 'bar',
          data: { labels: scList.map(x => x[0]), datasets: [{ data: scList.map(x => Math.round(x[1])), backgroundColor: scList.map((_, i) => cols[i % cols.length]), borderRadius: 5 }] },
          options: {
            indexAxis: 'y', responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { backgroundColor: '#141625', callbacks: { label: c => ` ${fmtCur(c.raw)}` } } },
            scales: { x: { beginAtZero: true, grid: { color: '#EEF2F7' }, ticks: { callback: v => fmtCur(v), font: { size: 10 } } }, y: { grid: { display: false }, ticks: { font: { size: 11, weight: 600 } } } }
          }
        });
      }
    });
  }

  // ==================== TAB 5: ABP PLANNER ====================
  function renderAbpPlanner() {
    const res = getAbpResult();
    if (!res) return;
    st.abpLastRes = res;

    const navBadge = document.getElementById('navCntAbp');
    if (navBadge) navBadge.textContent = res.procSummary.allOrderNowCount;
    const matchChip = document.getElementById('stAbpMatchChip');
    if (matchChip) matchChip.textContent = `${res.overallFundMatchPct.toFixed(1)}%`;
    const yrBadge = document.getElementById('stAbpYrBadge');
    if (yrBadge) yrBadge.textContent = `${res.overallFundMatchPct.toFixed(1)}% match`;
    const paceBadge = document.getElementById('stAbpPaceBadge');
    if (paceBadge) paceBadge.textContent = `Pace ${st.abpPace}% • FX ${st.abpFx}%`;

    const utilPct = res.abpTotals.fund > 0 ? (res.abpTotals.fmc / res.abpTotals.fund) * 100 : 0;
    const isSurp = res.abpTotals.net >= 0;
    const hLbl = st.abpHorizon === 'next_slab' ? 'Next Slab' : (st.abpHorizon === '6m_h1' ? '6M H1' : '12M ABP');

    document.getElementById('stAbpKpis').innerHTML = `
      <div class="st-kpi-cell clickable" id="stAbpKpiFund">
        <span class="st-kpi-label"><span class="st-dot green"></span>CAP Fund (${hLbl})</span>
        <div class="st-kpi-value">${fmtCur(res.abpTotals.fund)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge green">${fmtNum(Math.round(res.abpTotals.hrs))} hrs ↗</span></div>
      </div>
      <div class="st-kpi-cell clickable" id="stAbpKpiFmc">
        <span class="st-kpi-label"><span class="st-dot blue"></span>Pred. FMC Spend</span>
        <div class="st-kpi-value" style="color:var(--accent);">${fmtCur(res.abpTotals.fmc)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge blue">${utilPct.toFixed(1)}% util. • Inspect ↗</span></div>
      </div>
      <div class="st-kpi-cell clickable" id="stAbpKpiNcGet">
        <span class="st-kpi-label"><span class="st-dot amber"></span>Non-Cap &amp; GET</span>
        <div class="st-kpi-value">${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}</div>
        <div class="st-kpi-sub-row">
          <button type="button" class="st-badge amber btn-pill" id="stBtnCatNc">NC ${fmtCur(res.abpTotals.nonCap)} ↗</button>
          <button type="button" class="st-badge red btn-pill" id="stBtnCatGet">GET ${fmtCur(res.abpTotals.get)} ↗</button>
        </div>
      </div>
      <div class="st-kpi-cell clickable" id="stAbpKpiNet">
        <span class="st-kpi-label"><span class="st-dot ${isSurp ? 'green' : 'red'}"></span>Projected Net CAP</span>
        <div class="st-kpi-value" style="color:${isSurp ? 'var(--green)' : 'var(--red)'};">${fmtCur(res.abpTotals.net)}</div>
        <div class="st-kpi-sub-row"><span class="st-badge ${isSurp ? 'green' : 'red'}">${isSurp ? 'Surplus' : 'Overrun'} • BOM ${fmtCur(res.bomTotals.total)}</span></div>
      </div>
      <div class="st-kpi-cell clickable" id="stAbpKpiOrder">
        <span class="st-kpi-label"><span class="st-dot red"></span>VMI Procurement</span>
        <div class="st-kpi-value">${fmtNum(res.procSummary.allOrderNowCount)} ORDER</div>
        <div class="st-kpi-sub-row"><span class="st-badge red">${fmtNum(res.procSummary.allProcCount)} parts • ${fmtCur(res.procSummary.allNetOrderCost)} ↓</span></div>
      </div>
    `;
    document.getElementById('stAbpKpiFund')?.addEventListener('click', () => openStudioModal({ type: 'period', ctx: { kind: 'projected_year', label: `Next Year ABP (${hLbl})` } }));
    document.getElementById('stAbpKpiFmc')?.addEventListener('click', () => openStudioModal({ type: 'category', catMode: 'Cap Consumption' }));
    document.getElementById('stBtnCatNc')?.addEventListener('click', (e) => { e.stopPropagation(); openStudioModal({ type: 'category', catMode: 'NON-Cap Consumption' }); });
    document.getElementById('stBtnCatGet')?.addEventListener('click', (e) => { e.stopPropagation(); openStudioModal({ type: 'category', catMode: 'GET' }); });
    document.getElementById('stAbpKpiNcGet')?.addEventListener('click', () => openStudioModal({ type: 'category', catMode: 'NON_CAP_GET' }));
    document.getElementById('stAbpKpiNet')?.addEventListener('click', () => openStudioModal({ type: 'category', catMode: 'ALL' }));
    document.getElementById('stAbpKpiOrder')?.addEventListener('click', () => document.getElementById('stAbpProcCard')?.scrollIntoView({ behavior: 'smooth' }));

    // Chart 1: Yearly Historical + Next Year ABP with Engine Formula Match Lines (1-to-1 Classic Parity)
    const nextYrNum = res.yearlyHistory.length ? yearNum(res.yearlyHistory[res.yearlyHistory.length - 1].key) + 1 : 13;
    const nextLbl = st.abpHorizon === 'next_slab' ? 'NEXT SLAB' : `ABP (Y${nextYrNum})`;
    const yrLabels = [...res.yearlyHistory.map(r => r.key), nextLbl];
    destroyChart('abpYr');
    const c1 = document.getElementById('stChartAbpYr');
    if (c1 && window.Chart) {
      st.charts.abpYr = new Chart(c1.getContext('2d'), {
        type: 'bar',
        data: {
          labels: yrLabels,
          datasets: [
            { label: 'CAP Fund', data: [...res.yearlyHistory.map(r => Math.round(r.actFund)), Math.round(res.abpTotals.fund)], backgroundColor: yrLabels.map((_, i) => i === yrLabels.length - 1 ? '#059669' : '#10B981'), borderRadius: 5 },
            { label: 'FMC Spend', data: [...res.yearlyHistory.map(r => Math.round(r.actFmc)), Math.round(res.abpTotals.fmc)], backgroundColor: yrLabels.map((_, i) => i === yrLabels.length - 1 ? '#F59E0B' : '#0A84FF'), borderRadius: 5 },
            { label: 'Engine Fund Match', data: [...res.yearlyHistory.map(r => Math.round(r.predFund)), Math.round(res.abpTotals.fund)], type: 'line', borderColor: '#047857', borderDash: [5, 4], borderWidth: 2, pointRadius: 3, fill: false },
            { label: 'Engine FMC Match', data: [...res.yearlyHistory.map(r => Math.round(r.predFmc)), Math.round(res.abpTotals.fmc)], type: 'line', borderColor: '#F0715E', borderWidth: 2, pointRadius: 3, fill: false }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const i = els[0].index;
            if (i === yrLabels.length - 1) openStudioModal({ type: 'period', ctx: { kind: 'projected_year', label: `${nextLbl} (${hLbl})` } });
            else if (res.yearlyHistory[i]) openStudioModal({ type: 'period', ctx: { kind: 'hist_year', key: res.yearlyHistory[i].key, label: res.yearlyHistory[i].key } });
          },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5 } } }, tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } } },
          scales: { x: { grid: { display: false }, border: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { callback: v => fmtCur(v) } } }
        }
      });
    }

    // Chart 2: Slab Trend + CAP Fund Line OR Fleet Split (clickable!)
    destroyChart('abpSl');
    const c2 = document.getElementById('stChartAbpSl');
    const rTitle = document.getElementById('stAbpRightTitle');
    if (c2 && window.Chart) {
      if (st.abpRightMode === 'fleet') {
        if (rTitle) rTitle.textContent = 'Fleet-Wise ABP Budget Split';
        const fl = res.fleetSummary;
        st.charts.abpSl = new Chart(c2.getContext('2d'), {
          type: 'bar',
          data: {
            labels: fl.map(f => EQ_SHORT[f.equipment] || f.equipment),
            datasets: [
              { label: 'CAP Fund', data: fl.map(f => Math.round(f.fund)), backgroundColor: '#10B981', borderRadius: 5 },
              { label: 'FMC Spend', data: fl.map(f => Math.round(f.fmc)), backgroundColor: '#0A84FF', borderRadius: 5 },
              { label: 'Non-Cap + GET', data: fl.map(f => Math.round(f.nonCap + f.get)), backgroundColor: '#F0715E', borderRadius: 5 }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const f = fl[els[0].index];
              if (f) openStudioModal({ type: 'period', ctx: { kind: 'projected_fleet', key: f.equipment, label: `${EQ_SHORT[f.equipment] || f.equipment} Fleet (${hLbl})` } });
            },
            plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 8 } }, tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } } },
            scales: { x: { grid: { display: false }, border: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { callback: v => fmtCur(v) } } }
          }
        });
      } else {
        if (rTitle) rTitle.textContent = 'Slab Trend → Upcoming Plan';
        const slLabels = [...res.slabHistory.map(r => r.key), 'Upcoming Plan'];
        st.charts.abpSl = new Chart(c2.getContext('2d'), {
          type: 'bar',
          data: {
            labels: slLabels,
            datasets: [
              { label: 'CAP (FMC)', data: [...res.slabHistory.map(r => Math.round(r.actFmc)), Math.round(res.abpTotals.fmc)], backgroundColor: '#0A84FF', borderRadius: 5, stack: 's' },
              { label: 'Non-Cap', data: [...res.slabHistory.map(r => Math.round(r.actNonCap)), Math.round(res.abpTotals.nonCap)], backgroundColor: '#F59E0B', borderRadius: 5, stack: 's' },
              { label: 'GET', data: [...res.slabHistory.map(r => Math.round(r.actGet)), Math.round(res.abpTotals.get)], backgroundColor: '#F0715E', borderRadius: 5, stack: 's' },
              { label: 'Allocated / Proj. Fund', data: [...res.slabHistory.map(r => Math.round(r.actFund)), Math.round(res.abpTotals.fund)], type: 'line', borderColor: '#10B981', borderWidth: 2.3, pointRadius: 3.5, pointBackgroundColor: '#FFFFFF', fill: false }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
            onClick: (_e, els) => {
              if (!els.length) return;
              const i = els[0].index;
              if (i === slLabels.length - 1) openStudioModal({ type: 'period', ctx: { kind: 'projected_slab', label: `Upcoming Slab Plan (${hLbl})` } });
              else if (res.slabHistory[i]) openStudioModal({ type: 'period', ctx: { kind: 'hist_slab', key: res.slabHistory[i].key, label: res.slabHistory[i].key } });
            },
            plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5 } } }, tooltip: { backgroundColor: '#141625', callbacks: { label: x => ` ${x.dataset.label}: ${fmtCur(x.raw)}` } } },
            scales: { x: { stacked: true, grid: { display: false }, border: { display: false } }, y: { stacked: true, beginAtZero: true, grid: { color: '#EEF2F7' }, border: { display: false }, ticks: { callback: v => fmtCur(v) } } }
          }
        });
      }
    }

    // Fleet Cards
    const fcEl = document.getElementById('stAbpFleetCards');
    if (fcEl) {
      fcEl.innerHTML = res.fleetSummary.map(f => `
        <button type="button" class="st-fleet-card ${st.equipment === f.equipment ? 'active' : ''}" data-abpf="${esc(f.equipment)}">
          <div style="display:flex;justify-content:space-between;font-size:12px;">
            <strong>${esc(EQ_SHORT[f.equipment] || f.equipment)}</strong>
            <span style="color:var(--ink-muted);">${f.activeUnits}u</span>
          </div>
          <div style="display:flex;justify-content:space-between;align-items:baseline;">
            <strong class="tnum" style="font-size:15px;color:var(--accent);">${fmtCur(f.fmc)}</strong>
            <span class="tnum" style="font-size:11.5px;font-weight:700;color:${f.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(f.net)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--ink-muted);">
            <span>Fund ${fmtCur(f.fund)}</span>
            <span style="color:${f.orderNowCount > 0 ? 'var(--red)' : 'var(--green)'};font-weight:700;">${f.orderNowCount} order</span>
          </div>
        </button>`).join('');
      fcEl.querySelectorAll('.st-fleet-card').forEach(btn => {
        btn.addEventListener('click', () => {
          const eq = btn.getAttribute('data-abpf');
          st.equipment = st.equipment === eq ? 'ALL' : eq;
          st.mc = 'ALL';
          renderFilterBar();
          renderAbpPlanner();
        });
      });
    }

    // Machine Schedule Table
    const mcBody = document.getElementById('stTbodyAbpMc');
    if (mcBody) {
      mcBody.innerHTML = res.machinePlans.map(p => `
        <tr class="${p.isRetired ? '' : 'clickable'}" data-abpmc="${esc(p.u.mc)}" style="${p.isRetired ? 'opacity:0.55;' : ''}">
          <td><strong>${esc(p.u.mc)}</strong> <span class="st-badge ${p.u.fleet_cohort === 'New Fleet' ? 'green' : 'neutral'}" style="font-size:10px;">${p.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</span><div style="font-size:11px;color:var(--ink-muted);">${esc(EQ_SHORT[p.u.equipment] || p.u.equipment)}</div></td>
          <td><span class="st-badge neutral">${esc(p.curSlab)}</span> → <span class="st-badge blue">${esc(p.nextSlab)}</span><div style="font-size:10.5px;color:var(--ink-muted);margin-top:2px;">${p.isRetired ? 'Retired Jul 2017' : `${fmtNum(p.hrsToNext)}h (~${fmtNum(p.daysToNext)}d)`}</div></td>
          <td><strong>${fmtNum(p.projHrs)} hrs</strong><div style="font-size:10.5px;color:var(--ink-muted);">${p.isRetired ? 'Excluded' : p.segments.map(s => `${s.slab}: ${fmtNum(s.hrs)}h`).join(' + ')}</div></td>
          <td class="num" style="color:var(--green);font-weight:700;">${fmtCur(p.projFund)}</td>
          <td class="num" style="color:var(--accent);font-weight:700;">${fmtCur(p.projFmc)}</td>
          <td class="num">${fmtCur(p.projNonCap + p.projGet)}</td>
          <td class="num"><span class="st-badge ${p.projNet >= 0 ? 'green' : 'red'}">${fmtCur(p.projNet)}</span></td>
        </tr>`).join('');
      mcBody.querySelectorAll('tr.clickable[data-abpmc]').forEach(tr => {
        tr.addEventListener('click', () => openStudioModal({ type: 'machine', mc: tr.getAttribute('data-abpmc') }));
      });
    }

    // Procurement VMI Pills & Table
    const vmiPills = document.getElementById('stAbpVmiPills');
    if (vmiPills) {
      const defs = [
        { k: 'ALL', lbl: `All (${res.actionCounts.ALL})` },
        { k: 'ORDER NOW', lbl: `ORDER NOW (${res.actionCounts['ORDER NOW']})` },
        { k: 'VERIFY STOCK', lbl: `Verify (${res.actionCounts['VERIFY STOCK']})` },
        { k: 'IN STOCK', lbl: `In Stock (${res.actionCounts['IN STOCK']})` }
      ];
      vmiPills.innerHTML = defs.map(x => `<button type="button" class="st-chip ${st.abpProcAction === x.k ? 'active' : ''}" data-vact="${esc(x.k)}">${esc(x.lbl)}</button>`).join('');
      vmiPills.querySelectorAll('.st-chip').forEach(b => b.addEventListener('click', () => { st.abpProcAction = b.getAttribute('data-vact'); renderAbpPlanner(); }));
    }

    const pBody = document.getElementById('stTbodyAbpProc');
    if (pBody) {
      pBody.innerHTML = res.procRows.slice(0, 150).map(r => {
        const actTone = r.action === 'ORDER NOW' ? 'red' : (r.action === 'VERIFY STOCK' ? 'amber' : 'green');
        return `
          <tr class="clickable" data-abpmat="${esc(r.material)}">
            <td>
              <strong style="color:var(--accent);">${esc(r.material)}</strong>
              ${r.umcNo ? `<span class="st-badge green" style="margin-left:4px;font-size:10px;">${esc(r.umcNo)}</span>` : ''}
              <div style="font-size:11px;color:var(--ink-muted);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.description)}</div>
            </td>
            <td style="font-size:11.5px;"><strong>${r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'Non-Cap')}</strong><div style="color:var(--ink-muted);font-size:10.5px;">${esc(r.subCat)}</div></td>
            <td style="font-size:11.5px;"><span class="st-badge ${r.primaryDriver.includes('Life') ? 'green' : 'blue'}" style="font-size:10px;">${esc(r.primaryDriver)}</span><div style="font-size:10.5px;color:var(--ink-muted);margin-top:2px;">${esc(r.slabsTxt)}</div></td>
            <td class="num">${r.avgHmr > 0 ? `<strong>${fmtNum(Math.round(r.avgHmr))}h</strong>` : '—'}</td>
            <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
            <td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td>
            <td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td>
            <td class="num"><strong style="color:${r.netOrder > 0 ? 'var(--red)' : 'var(--green)'};">${fmtNum(r.netOrder)}</strong><div style="font-size:10.5px;color:var(--ink-muted);">${fmtCur(r.estOrderCost)}</div></td>
            <td><span class="st-badge ${actTone}">${esc(r.action)}</span></td>
          </tr>`;
      }).join('');
      pBody.querySelectorAll('tr[data-abpmat]').forEach(tr => {
        tr.addEventListener('click', () => openStudioModal({ type: 'material', mat: tr.getAttribute('data-abpmat') }));
      });
    }
  }

  // ==================== UNIFIED MODAL NAVIGATION (BACK / FORWARD / BREADCRUMBS / PREV-NEXT) ====================
  function openStudioModal(entry, opts = {}) {
    if (opts.replace && st.mIdx >= 0) {
      st.mStack[st.mIdx] = entry;
    } else if (!opts.fromHist) {
      const isOpen = document.getElementById('stModalBackdrop')?.classList.contains('open');
      if (!isOpen || st.mIdx < 0) { st.mStack = [entry]; st.mIdx = 0; }
      else { st.mStack = st.mStack.slice(0, st.mIdx + 1); st.mStack.push(entry); st.mIdx = st.mStack.length - 1; }
    }
    renderStudioModal(st.mStack[st.mIdx]);
    document.getElementById('stModalBackdrop')?.classList.add('open');
    document.getElementById('stModalBackdrop')?.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeStudioModal() {
    document.getElementById('stModalBackdrop')?.classList.remove('open');
    document.getElementById('stModalBackdrop')?.setAttribute('aria-hidden', 'true');
    st.mStack = [];
    st.mIdx = -1;
    destroyChart('modalChart');
    document.body.style.overflow = '';
  }

  function modalLabel(e) {
    if (!e) return '';
    if (e.type === 'machine') return `M/C ${e.mc}`;
    if (e.type === 'material') return e.mat;
    if (e.type === 'category') return e.catMode === 'Cap Consumption' ? 'FMC (CAP)' : (e.catMode === 'NON-Cap Consumption' ? 'Non-Cap' : (e.catMode === 'NON_CAP_GET' ? 'Non-Cap+GET' : e.catMode));
    if (e.type === 'period') return e.ctx?.label || 'Period';
    if (e.type === 'history') return e.tab === 'assumptions' ? 'Assumptions' : 'History & Match';
    if (e.type === 'whatif') return 'What-If';
    if (e.type === 'aiplan') return 'AI Plan';
    return 'Details';
  }

  function getModalSiblings(e, res) {
    if (e.type === 'machine') {
      const list = (res.activePlans || []).map(p => p.u.mc);
      const i = list.indexOf(e.mc);
      if (i === -1 || list.length <= 1) return null;
      return { lbl: 'Machine', pos: `${i + 1}/${list.length}`, prev: i > 0 ? { type: 'machine', mc: list[i - 1] } : null, next: i < list.length - 1 ? { type: 'machine', mc: list[i + 1] } : null };
    }
    if (e.type === 'material') {
      const list = (res.allBomItems || []).map(r => r.material);
      const i = list.indexOf(e.mat);
      if (i === -1 || list.length <= 1) return null;
      return { lbl: 'Part', pos: `${i + 1}/${list.length}`, prev: i > 0 ? { type: 'material', mat: list[i - 1] } : null, next: i < list.length - 1 ? { type: 'material', mat: list[i + 1] } : null };
    }
    if (e.type === 'category') {
      const cats = ['Cap Consumption', 'NON-Cap Consumption', 'GET', 'NON_CAP_GET', 'ALL'];
      const i = cats.indexOf(e.catMode);
      return { lbl: 'Category', pos: `${i + 1}/${cats.length}`, prev: i > 0 ? { type: 'category', catMode: cats[i - 1] } : null, next: i < cats.length - 1 ? { type: 'category', catMode: cats[i + 1] } : null };
    }
    if (e.type === 'period' && (e.ctx?.kind === 'hist_slab' || e.ctx?.kind === 'projected_slab')) {
      const list = [...res.slabHistory.map(r => ({ kind: 'hist_slab', key: r.key, label: r.key })), { kind: 'projected_slab', label: 'Upcoming Slab Plan' }];
      const i = e.ctx.kind === 'projected_slab' ? list.length - 1 : list.findIndex(x => x.key === e.ctx.key);
      if (i === -1) return null;
      return { lbl: 'Slab', pos: `${i + 1}/${list.length}`, prev: i > 0 ? { type: 'period', ctx: list[i - 1] } : null, next: i < list.length - 1 ? { type: 'period', ctx: list[i + 1] } : null };
    }
    if (e.type === 'period' && (e.ctx?.kind === 'hist_year' || e.ctx?.kind === 'projected_year')) {
      const list = [...res.yearlyHistory.map(r => ({ kind: 'hist_year', key: r.key, label: r.key })), { kind: 'projected_year', label: 'Next Year ABP' }];
      const i = e.ctx.kind === 'projected_year' ? list.length - 1 : list.findIndex(x => x.key === e.ctx.key);
      if (i === -1) return null;
      return { lbl: 'Year', pos: `${i + 1}/${list.length}`, prev: i > 0 ? { type: 'period', ctx: list[i - 1] } : null, next: i < list.length - 1 ? { type: 'period', ctx: list[i + 1] } : null };
    }
    return null;
  }

  function renderStudioModal(entry) {
    const res = st.abpLastRes || getAbpResult();
    if (!res || !entry) return;
    destroyChart('modalChart');

    const eye = document.getElementById('stModalEyebrow');
    const title = document.getElementById('stModalTitle');
    const headAct = document.getElementById('stModalHeadActions');
    const navBar = document.getElementById('stModalNavBar');
    const body = document.getElementById('stModalBody');

    // Unified Back / Forward / Breadcrumb / Prev-Next / Quick-Jump Bar
    const canBack = st.mIdx > 0;
    const canFwd = st.mIdx < st.mStack.length - 1;
    const sib = getModalSiblings(entry, res);
    const startI = Math.max(0, st.mIdx - 2);
    const crumbs = [`<button type="button" class="st-crumb" data-mclose="1"><i class="fa-solid fa-house" style="font-size:10px;"></i> Studio</button>`];
    for (let i = startI; i <= st.mIdx; i++) {
      crumbs.push(`<span style="color:var(--ink-muted);">›</span><button type="button" class="st-crumb ${i === st.mIdx ? 'cur' : ''}" data-mjump="${i}">${esc(modalLabel(st.mStack[i]))}</button>`);
    }

    navBar.innerHTML = `
      <div class="st-mnav-grp">
        <button type="button" class="st-mnav-btn" id="btnMBack" ${canBack ? '' : 'disabled'}><i class="fa-solid fa-arrow-left"></i> Back</button>
        <button type="button" class="st-mnav-btn" id="btnMFwd" ${canFwd ? '' : 'disabled'}>Forward <i class="fa-solid fa-arrow-right"></i></button>
        <div style="display:inline-flex;align-items:center;gap:3px;margin-left:4px;">${crumbs.join('')}</div>
      </div>
      ${sib ? `
        <div class="st-mnav-grp">
          <button type="button" class="st-mnav-btn" id="btnMPrev" ${sib.prev ? '' : 'disabled'}><i class="fa-solid fa-chevron-left"></i> Prev ${sib.lbl}</button>
          <span class="st-badge neutral">${sib.pos}</span>
          <button type="button" class="st-mnav-btn" id="btnMNext" ${sib.next ? '' : 'disabled'}>Next ${sib.lbl} <i class="fa-solid fa-chevron-right"></i></button>
        </div>` : ''}
      <div class="st-mnav-grp">
        <button type="button" class="st-mnav-btn ${entry.type === 'category' ? 'active' : ''}" data-mq="category">FMC/GET</button>
        <button type="button" class="st-mnav-btn ${entry.type === 'history' ? 'active' : ''}" data-mq="history">History</button>
        <button type="button" class="st-mnav-btn ${entry.type === 'whatif' ? 'active' : ''}" data-mq="whatif">What-If</button>
        <button type="button" class="st-mnav-btn ${entry.type === 'aiplan' ? 'active' : ''}" data-mq="aiplan">AI Plan</button>
      </div>
    `;

    navBar.querySelector('#btnMBack')?.addEventListener('click', () => { if (st.mIdx > 0) { st.mIdx--; renderStudioModal(st.mStack[st.mIdx]); } });
    navBar.querySelector('#btnMFwd')?.addEventListener('click', () => { if (st.mIdx < st.mStack.length - 1) { st.mIdx++; renderStudioModal(st.mStack[st.mIdx]); } });
    navBar.querySelector('[data-mclose="1"]')?.addEventListener('click', closeStudioModal);
    navBar.querySelectorAll('[data-mjump]').forEach(b => b.addEventListener('click', () => { const i = Number(b.getAttribute('data-mjump')); if (i !== st.mIdx) { st.mIdx = i; renderStudioModal(st.mStack[i]); } }));
    if (sib) {
      navBar.querySelector('#btnMPrev')?.addEventListener('click', () => { if (sib.prev) openStudioModal(sib.prev, { replace: true }); });
      navBar.querySelector('#btnMNext')?.addEventListener('click', () => { if (sib.next) openStudioModal(sib.next, { replace: true }); });
    }
    navBar.querySelectorAll('[data-mq]').forEach(b => b.addEventListener('click', () => {
      const q = b.getAttribute('data-mq');
      if (q === entry.type) return;
      if (q === 'category') openStudioModal({ type: 'category', catMode: 'Cap Consumption' });
      else if (q === 'history') openStudioModal({ type: 'history', tab: 'history', cat: 'cap_fmc', mode: 'year' });
      else if (q === 'whatif') openStudioModal({ type: 'whatif' });
      else if (q === 'aiplan') openStudioModal({ type: 'aiplan' });
    }));

    const closeBtnHtml = `<button type="button" class="st-icon-ghost" id="btnStModalClose" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>`;

    // ---- MODAL A: MACHINE BREAKDOWN ----
    if (entry.type === 'machine') {
      const mRes = getAbpResult({ fleet: 'ALL', cohort: 'ALL', mc: entry.mc, procAction: 'ALL', procSpendCat: 'ALL', procDriver: 'ALL', procSearch: '' });
      const plan = mRes?.machinePlans?.find(p => p.u.mc === entry.mc);
      if (!plan) return;
      eye.textContent = 'Machine ABP & Spare BOM';
      title.textContent = `${plan.u.mc} (${plan.u.cust_no}) — ${EQ_SHORT[plan.u.equipment] || plan.u.equipment} • ${plan.u.fleet_cohort}`;
      headAct.innerHTML = `<button type="button" class="st-btn-green" id="btnMcXlsx"><i class="fa-solid fa-file-excel"></i> Export Machine</button>${closeBtnHtml}`;
      headAct.querySelector('#btnMcXlsx')?.addEventListener('click', () => window.KIM_ABP_FORECAST.exportWorkbookForScope(mRes, `Machine_${entry.mc}`));

      const parts = mRes.allBomItems || [];
      body.innerHTML = `
        <div class="st-card st-kpi-strip" style="padding:14px 4px;">
          <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot blue"></span>Slab Split</span><div class="st-kpi-value" style="font-size:17px;">${esc(plan.curSlab)} → ${esc(plan.nextSlab)}</div><span class="st-badge neutral">${fmtNum(plan.projHrs)} hrs</span></div>
          <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot green"></span>CAP Fund</span><div class="st-kpi-value" style="color:var(--green);">${fmtCur(mRes.abpTotals.fund)}</div><span class="st-badge green">Parity ${plan.effParity.toFixed(2)}×</span></div>
          <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot blue"></span>FMC Spend</span><div class="st-kpi-value" style="color:var(--accent);">${fmtCur(mRes.abpTotals.fmc)}</div><span class="st-badge blue">NC+GET ${fmtCur(mRes.abpTotals.nonCap + mRes.abpTotals.get)}</span></div>
          <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot ${mRes.abpTotals.net >= 0 ? 'green' : 'red'}"></span>Net CAP</span><div class="st-kpi-value" style="color:${mRes.abpTotals.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(mRes.abpTotals.net)}</div><span class="st-badge ${mRes.abpTotals.net >= 0 ? 'green' : 'red'}">${mRes.abpTotals.net >= 0 ? 'Surplus' : 'Overrun'}</span></div>
          <div class="st-kpi-cell"><span class="st-kpi-label"><span class="st-dot red"></span>Materials</span><div class="st-kpi-value">${fmtNum(parts.length)} Parts</div><span class="st-badge red">Order ${fmtCur(mRes.procSummary.allNetOrderCost)}</span></div>
        </div>
        <div class="st-table-wrap" style="max-height:360px;">
          <table class="st-table">
            <thead><tr><th>Part No. / SAP UMC</th><th>Type</th><th>Driver</th><th class="num">HMR Life</th><th class="num">Qty</th><th class="num">Spend</th><th class="num">VMI</th><th class="num">Order</th><th>Action</th></tr></thead>
            <tbody>
              ${parts.slice(0, 100).map(r => `
                <tr class="clickable" data-openmat="${esc(r.material)}">
                  <td><strong style="color:var(--accent);">${esc(r.material)}</strong> ${r.umcNo ? `<span class="st-badge green" style="font-size:10px;">${esc(r.umcNo)}</span>` : ''}<div style="font-size:11px;color:var(--ink-muted);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(r.description)}</div></td>
                  <td>${r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'Non-Cap')}</td>
                  <td style="font-size:11px;">${esc(r.primaryDriver)}</td>
                  <td class="num">${r.avgHmr > 0 ? `${fmtNum(Math.round(r.avgHmr))}h` : '—'}</td>
                  <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
                  <td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td>
                  <td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td>
                  <td class="num"><strong>${fmtNum(r.netOrder)}</strong></td>
                  <td><span class="st-badge ${r.action === 'ORDER NOW' ? 'red' : (r.action === 'VERIFY STOCK' ? 'amber' : 'green')}">${esc(r.action)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`;
      body.querySelectorAll('tr[data-openmat]').forEach(tr => tr.addEventListener('click', () => openStudioModal({ type: 'material', mat: tr.getAttribute('data-openmat') })));
    }

    // ---- MODAL B: MATERIAL DETAIL ----
    else if (entry.type === 'material') {
      const item = res.allBomItems.find(r => r.material === entry.mat);
      if (!item) return;
      const ml = (DATA.materialLife || []).find(m => m.material === entry.mat);
      eye.textContent = 'Material Lifecycle & VMI Demand';
      title.textContent = `${item.material}${item.umcNo ? ` (UMC ${item.umcNo})` : ''} — ${item.description}`;
      headAct.innerHTML = `<button type="button" class="st-btn-primary sm" id="btnMatGoLife"><i class="fa-solid fa-heart-pulse"></i> Open Part Life</button>${closeBtnHtml}`;
      headAct.querySelector('#btnMatGoLife')?.addEventListener('click', () => { closeStudioModal(); openPartLifeFor(entry.mat); });

      body.innerHTML = `
        <div class="st-w-kpis">
          <div class="st-w-kpi"><div class="st-kpi-label">ABP Qty &amp; Spend</div><div style="font-size:18px;font-weight:800;color:var(--accent);">${fmtNum(item.plannedQty)} • ${fmtCur(item.totalPlannedVal)}</div><div style="font-size:11px;color:var(--ink-muted);">${esc(item.primaryDriver)} • ${esc(item.slabsTxt)}</div></div>
          <div class="st-w-kpi"><div class="st-kpi-label">VMI Stock → Net Order</div><div style="font-size:18px;font-weight:800;color:${item.netOrder > 0 ? 'var(--red)' : 'var(--green)'};">${item.vmiAvail === null ? 'Unmapped' : fmtNum(item.vmiAvail)} → ${fmtNum(item.netOrder)}</div><div style="font-size:11px;color:var(--ink-muted);">Order Cost: ${fmtCur(item.estOrderCost)}</div></div>
          <div class="st-w-kpi"><div class="st-kpi-label">Exact HMR Life</div><div style="font-size:18px;font-weight:800;color:var(--green);">${item.avgHmr > 0 ? `${fmtNum(Math.round(item.avgHmr))} hrs` : 'Single Event'}</div><div style="font-size:11px;color:var(--ink-muted);">${item.highHmr > 0 ? `Benchmark High: ${fmtNum(Math.round(item.highHmr))}h` : '—'}</div></div>
        </div>
        <div>
          <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Required by ${item.unitsCount} Machine(s) — click to inspect machine:</div>
          <div class="st-chip-row">${(item.targetUnitsList || []).map(mc => `<button type="button" class="st-chip" data-openmc="${esc(mc)}">${esc(mc)} ↗</button>`).join('')}</div>
        </div>
        ${ml?.machines?.length ? `
          <div class="st-table-wrap" style="max-height:260px;">
            <table class="st-table">
              <thead><tr><th>Machine</th><th>Equipment</th><th class="num">Avg HMR</th><th class="num">Avg Days</th><th class="num">Events</th><th>Status</th></tr></thead>
              <tbody>
                ${ml.machines.slice(0, 12).map(m => `
                  <tr class="clickable" data-openmc="${esc(m.mc)}">
                    <td><strong style="color:var(--accent);">${esc(m.mc)}</strong></td>
                    <td>${esc(EQ_SHORT[m.equipment] || m.equipment)}</td>
                    <td class="num">${(m.mc_avg_hmr ?? m.avg_life_hmr) ? `${fmtNum(Math.round(m.mc_avg_hmr ?? m.avg_life_hmr))}h` : '—'}</td>
                    <td class="num">${(m.mc_avg_days ?? m.avg_life_days) ? `${fmtNum(Math.round(m.mc_avg_days ?? m.avg_life_days))}d` : '—'}</td>
                    <td class="num">${fmtNum(m.events_count || 0)}</td>
                    <td><span class="st-badge ${m.status === 'overdue' ? 'red' : (m.status === 'dormant' ? 'neutral' : 'green')}">${esc(m.status || 'healthy')}</span></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : ''}`;
      body.querySelectorAll('[data-openmc]').forEach(el => el.addEventListener('click', () => openStudioModal({ type: 'machine', mc: el.getAttribute('data-openmc') })));
    }

    // ---- MODAL C: SPEND CATEGORY BREAKDOWN (FMC / NON-CAP / GET) ----
    else if (entry.type === 'category') {
      const mode = entry.catMode || 'Cap Consumption';
      const matchCat = (c) => mode === 'ALL' ? true : (mode === 'NON_CAP_GET' ? (c === 'NON-Cap Consumption' || c === 'GET') : c === mode);
      const items = res.allBomItems.filter(r => matchCat(r.spendCat));
      const spend = items.reduce((s, r) => s + r.totalPlannedVal, 0);
      const ordCnt = items.filter(r => r.action === 'ORDER NOW').length;
      const ordCost = items.reduce((s, r) => s + r.estOrderCost, 0);

      const mcMap = {};
      res.activePlans.forEach(p => { mcMap[p.u.mc] = { mc: p.u.mc, eq: p.u.equipment, spend: 0, parts: 0 }; });
      const slMap = {};
      items.forEach(it => {
        const totR = it.rawQtyTotal || 1;
        Object.entries(it.byMc || {}).forEach(([mc, rq]) => { if (mcMap[mc]) { mcMap[mc].spend += it.totalPlannedVal * (rq / totR); mcMap[mc].parts += 1; } });
        Object.entries(it.bySlab || {}).forEach(([sl, rq]) => { if (!slMap[sl]) slMap[sl] = { slab: sl, spend: 0, parts: 0 }; slMap[sl].spend += it.totalPlannedVal * (rq / totR); slMap[sl].parts += 1; });
      });
      const mcList = Object.values(mcMap).filter(x => x.spend > 0).sort((a, b) => b.spend - a.spend);
      const slList = Object.values(slMap).sort((a, b) => slabNum(a.slab) - slabNum(b.slab));

      eye.textContent = 'Spend Category Breakdown';
      title.textContent = `${modalLabel(entry)} — Machine, Slab & Material VMI`;
      headAct.innerHTML = closeBtnHtml;

      body.innerHTML = `
        <div class="st-w-kpis">
          <div class="st-w-kpi"><div class="st-kpi-label">${esc(modalLabel(entry))}</div><div style="font-size:19px;font-weight:800;color:var(--accent);">${fmtCur(spend)}</div></div>
          <div class="st-w-kpi"><div class="st-kpi-label">Machines Impacted</div><div style="font-size:19px;font-weight:800;">${mcList.length} Units</div></div>
          <div class="st-w-kpi"><div class="st-kpi-label">Planned Parts</div><div style="font-size:19px;font-weight:800;">${fmtNum(items.length)}</div></div>
          <div class="st-w-kpi"><div class="st-kpi-label">ORDER NOW</div><div style="font-size:19px;font-weight:800;color:var(--red);">${ordCnt} (${fmtCur(ordCost)})</div></div>
        </div>
        <div class="st-grid-2">
          <div>
            <div style="height:185px;margin-bottom:8px;"><canvas id="stModalChartCanvas"></canvas></div>
            <div class="st-table-wrap" style="max-height:170px;">
              <table class="st-table">
                <thead><tr><th>Machine</th><th class="num">Parts</th><th class="num">Spend</th></tr></thead>
                <tbody>${mcList.map(m => `<tr class="clickable" data-openmc="${esc(m.mc)}"><td><strong>${esc(m.mc)}</strong> <span style="color:var(--ink-muted);font-size:11px;">${esc(EQ_SHORT[m.eq] || m.eq)}</span></td><td class="num">${m.parts}</td><td class="num"><strong>${fmtCur(m.spend)}</strong></td></tr>`).join('')}</tbody>
              </table>
            </div>
          </div>
          <div class="st-table-wrap" style="max-height:360px;">
            <table class="st-table">
              <thead><tr><th>Projected Slab</th><th class="num">Parts</th><th class="num">Spend</th></tr></thead>
              <tbody>${slList.map(s => `<tr><td><span class="st-badge blue">${esc(s.slab)}</span></td><td class="num">${s.parts}</td><td class="num"><strong>${fmtCur(s.spend)}</strong></td></tr>`).join('')}</tbody>
            </table>
          </div>
        </div>
        <div class="st-table-wrap" style="max-height:240px;">
          <table class="st-table">
            <thead><tr><th>Part No. / SAP UMC</th><th>Driver &amp; Slabs</th><th class="num">Qty</th><th class="num">Spend</th><th class="num">VMI</th><th>Action</th></tr></thead>
            <tbody>${items.slice(0, 80).map(r => `<tr class="clickable" data-openmat="${esc(r.material)}"><td><strong style="color:var(--accent);">${esc(r.material)}</strong> ${r.umcNo ? `<span class="st-badge green" style="font-size:10px;">${esc(r.umcNo)}</span>` : ''}<div style="font-size:11px;color:var(--ink-muted);">${esc(r.description)}</div></td><td style="font-size:11px;">${esc(r.primaryDriver)} • ${esc(r.slabsTxt)}</td><td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td><td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td><td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td><td><span class="st-badge ${r.action === 'ORDER NOW' ? 'red' : (r.action === 'VERIFY STOCK' ? 'amber' : 'green')}">${esc(r.action)}</span></td></tr>`).join('')}</tbody>
          </table>
        </div>`;
      body.querySelectorAll('[data-openmc]').forEach(el => el.addEventListener('click', () => openStudioModal({ type: 'machine', mc: el.getAttribute('data-openmc') })));
      body.querySelectorAll('[data-openmat]').forEach(el => el.addEventListener('click', () => openStudioModal({ type: 'material', mat: el.getAttribute('data-openmat') })));
      requestAnimationFrame(() => {
        const cv = document.getElementById('stModalChartCanvas');
        if (cv && window.Chart) {
          const top = mcList.slice(0, 10);
          st.charts.modalChart = new Chart(cv.getContext('2d'), {
            type: 'bar',
            data: { labels: top.map(x => x.mc), datasets: [{ data: top.map(x => Math.round(x.spend)), backgroundColor: mode === 'GET' ? '#F0715E' : (mode === 'NON-Cap Consumption' ? '#F59E0B' : '#0A84FF'), borderRadius: 5 }] },
            options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { backgroundColor: '#141625', callbacks: { label: c => fmtCur(c.raw) } } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, ticks: { callback: v => fmtCur(v) } } } }
          });
        }
      });
    }

    // ---- MODAL D: PERIOD / GRAPH BAR DRILL-DOWN ----
    else if (entry.type === 'period') {
      const ctx = entry.ctx;
      const isProj = ctx.kind.startsWith('projected_');
      eye.textContent = isProj ? 'Projected Plan Breakdown' : 'Historical Actual vs. Engine Breakdown';
      title.textContent = ctx.label;
      headAct.innerHTML = closeBtnHtml;

      if (isProj) {
        const eqF = ctx.kind === 'projected_fleet' ? ctx.key : null;
        const plans = eqF ? res.activePlans.filter(p => p.u.equipment === eqF) : res.activePlans;
        const mcSet = new Set(plans.map(p => p.u.mc));
        const items = res.allBomItems.filter(r => !eqF || r.targetUnitsList.some(mc => mcSet.has(mc)));
        const fund = plans.reduce((s, p) => s + p.projFund, 0);
        const fmc = items.filter(r => r.spendCat === 'Cap Consumption').reduce((s, r) => s + r.totalPlannedVal, 0);
        const nc = items.filter(r => r.spendCat === 'NON-Cap Consumption').reduce((s, r) => s + r.totalPlannedVal, 0);
        const gt = items.filter(r => r.spendCat === 'GET').reduce((s, r) => s + r.totalPlannedVal, 0);
        body.innerHTML = `
          <div class="st-w-kpis">
            <div class="st-w-kpi"><div class="st-kpi-label">CAP Fund</div><div style="font-size:18px;font-weight:800;color:var(--green);">${fmtCur(fund)}</div></div>
            <div class="st-w-kpi"><div class="st-kpi-label">FMC Spend</div><div style="font-size:18px;font-weight:800;color:var(--accent);">${fmtCur(fmc)}</div></div>
            <div class="st-w-kpi"><div class="st-kpi-label">Non-Cap &amp; GET</div><div style="font-size:18px;font-weight:800;">${fmtCur(nc + gt)}</div></div>
            <div class="st-w-kpi"><div class="st-kpi-label">Planned Parts</div><div style="font-size:18px;font-weight:800;">${fmtNum(items.length)}</div></div>
          </div>
          <div class="st-table-wrap" style="max-height:210px;">
            <table class="st-table">
              <thead><tr><th>Machine</th><th>Slab Split</th><th class="num">CAP Fund</th><th class="num">FMC</th><th class="num">Net</th></tr></thead>
              <tbody>${plans.map(p => `<tr class="clickable" data-openmc="${esc(p.u.mc)}"><td><strong>${esc(p.u.mc)}</strong> <span style="color:var(--ink-muted);font-size:11px;">${esc(EQ_SHORT[p.u.equipment])}</span></td><td style="font-size:11px;">${p.segments.map(s => `${s.slab}:${fmtNum(s.hrs)}h`).join(' + ')}</td><td class="num">${fmtCur(p.projFund)}</td><td class="num"><strong>${fmtCur(p.projFmc)}</strong></td><td class="num"><span class="st-badge ${p.projNet >= 0 ? 'green' : 'red'}">${fmtCur(p.projNet)}</span></td></tr>`).join('')}</tbody>
            </table>
          </div>
          <div class="st-table-wrap" style="max-height:240px;">
            <table class="st-table">
              <thead><tr><th>Part No. / SAP UMC</th><th>Type</th><th>Driver</th><th class="num">Qty</th><th class="num">Spend</th><th>Action</th></tr></thead>
              <tbody>${items.slice(0, 80).map(r => `<tr class="clickable" data-openmat="${esc(r.material)}"><td><strong style="color:var(--accent);">${esc(r.material)}</strong> ${r.umcNo ? `<span class="st-badge green" style="font-size:10px;">${esc(r.umcNo)}</span>` : ''}<div style="font-size:11px;color:var(--ink-muted);">${esc(r.description)}</div></td><td>${r.spendCat === 'Cap Consumption' ? 'CAP' : (r.spendCat === 'GET' ? 'GET' : 'Non-Cap')}</td><td style="font-size:11px;">${esc(r.primaryDriver)}</td><td class="num">${fmtNum(r.plannedQty)}</td><td class="num"><strong>${fmtCur(r.totalPlannedVal)}</strong></td><td><span class="st-badge ${r.action === 'ORDER NOW' ? 'red' : (r.action === 'VERIFY STOCK' ? 'amber' : 'green')}">${esc(r.action)}</span></td></tr>`).join('')}</tbody>
            </table>
          </div>`;
        body.querySelectorAll('[data-openmc]').forEach(el => el.addEventListener('click', () => openStudioModal({ type: 'machine', mc: el.getAttribute('data-openmc') })));
        body.querySelectorAll('[data-openmat]').forEach(el => el.addEventListener('click', () => openStudioModal({ type: 'material', mat: el.getAttribute('data-openmat') })));
      } else {
        const isYr = ctx.kind === 'hist_year';
        const bt = (isYr ? res.yearlyHistory : res.slabHistory).find(r => r.key === ctx.key);
        const mcSet = new Set(res.targetFleet.map(u => u.mc));
        const ccRows = (DATA.capConsumption || []).filter(r => mcSet.has(r.mc) && (isYr ? r.year === ctx.key : r.slab === ctx.key));
        const matAgg = {};
        ccRows.forEach(r => {
          const k = r.material || 'UNKNOWN';
          if (!matAgg[k]) matAgg[k] = { mat: k, umc: r.umc_no || '', desc: r.description || k, cat: r.category, qty: 0, spend: 0 };
          if (!matAgg[k].umc && r.umc_no) matAgg[k].umc = r.umc_no;
          matAgg[k].qty += Number(r.qty) || 0;
          matAgg[k].spend += Number(r.total_consumption) || 0;
        });
        const mats = Object.values(matAgg).sort((a, b) => b.spend - a.spend).slice(0, 80);
        body.innerHTML = `
          ${bt ? `
            <div class="st-w-kpis">
              <div class="st-w-kpi"><div class="st-kpi-label">CAP Fund</div><div style="font-size:18px;font-weight:800;color:var(--green);">${fmtCur(bt.actFund)}</div><span class="st-badge green">${bt.fundAcc.toFixed(1)}% match</span></div>
              <div class="st-w-kpi"><div class="st-kpi-label">FMC Spend</div><div style="font-size:18px;font-weight:800;color:var(--accent);">${fmtCur(bt.actFmc)}</div><span class="st-badge blue">${bt.spendAcc.toFixed(1)}% match</span></div>
              <div class="st-w-kpi"><div class="st-kpi-label">Non-Cap</div><div style="font-size:18px;font-weight:800;">${fmtCur(bt.actNonCap)}</div><span class="st-badge amber">${bt.nonCapAcc.toFixed(1)}% match</span></div>
              <div class="st-w-kpi"><div class="st-kpi-label">GET Spend</div><div style="font-size:18px;font-weight:800;">${fmtCur(bt.actGet)}</div><span class="st-badge red">${bt.getAcc.toFixed(1)}% match</span></div>
            </div>` : ''}
          <div class="st-table-wrap" style="max-height:360px;">
            <table class="st-table">
              <thead><tr><th>Part No. / SAP UMC</th><th>Category</th><th class="num">Qty</th><th class="num">Actual Spend</th></tr></thead>
              <tbody>${mats.map(m => `<tr class="clickable" data-golife="${esc(m.mat)}"><td><strong style="color:var(--accent);">${esc(m.mat)}</strong> ${m.umc ? `<span class="st-badge green" style="font-size:10px;">${esc(m.umc)}</span>` : ''}<div style="font-size:11px;color:var(--ink-muted);">${esc(m.desc)}</div></td><td>${m.cat === 'Cap Consumption' ? 'CAP' : (m.cat === 'GET' ? 'GET' : 'Non-Cap')}</td><td class="num">${fmtNum(m.qty)}</td><td class="num"><strong>${fmtCur(m.spend)}</strong></td></tr>`).join('')}</tbody>
            </table>
          </div>`;
        body.querySelectorAll('tr[data-golife]').forEach(tr => tr.addEventListener('click', () => { closeStudioModal(); openPartLifeFor(tr.getAttribute('data-golife')); }));
      }
    }

    // ---- MODAL E: HISTORY & ALL-CATEGORY MATCH + FUTURE ASSUMPTIONS ----
    else if (entry.type === 'history') {
      const tab = entry.tab || 'history';
      const cat = entry.cat || 'cap_fmc';
      const mode = entry.mode || 'year';
      const rows = mode === 'slab' ? res.slabHistory : res.yearlyHistory;
      eye.textContent = 'All-Category Validation & Forward Assumptions';
      title.textContent = tab === 'assumptions' ? 'Future Fleet & Machine Assumptions' : 'Historical Actuals vs. Engine Match (CAP, FMC, Non-Cap & GET)';
      headAct.innerHTML = `
        <div class="st-seg">
          <button type="button" class="st-seg-btn ${tab === 'history' ? 'active' : ''}" data-htab="history">Historical Match</button>
          <button type="button" class="st-seg-btn ${tab === 'assumptions' ? 'active' : ''}" data-htab="assumptions">Future Assumptions</button>
        </div>${closeBtnHtml}`;
      headAct.querySelectorAll('[data-htab]').forEach(b => b.addEventListener('click', () => openStudioModal({ ...entry, tab: b.getAttribute('data-htab') }, { replace: true })));

      if (tab === 'assumptions') {
        body.innerHTML = `
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <span class="st-badge blue">Pace ${st.abpPace}%</span>
            <span class="st-badge green">FX ${st.abpFx}% (Old 2.09× • New 1.16×)</span>
            <span class="st-badge neutral">Retired 60243 Excluded</span>
          </div>
          <div class="st-table-wrap" style="max-height:420px;">
            <table class="st-table">
              <thead><tr><th>Machine</th><th>Cohort</th><th class="num">12M Pace</th><th class="num">Proj. Hrs</th><th>Slab Split</th><th class="num">Rate ₹/Hr</th><th class="num">FMC Burn%</th><th class="num">NC ₹/Hr</th><th class="num">GET ₹/Hr</th></tr></thead>
              <tbody>${res.machinePlans.map(p => `<tr><td><strong>${esc(p.u.mc)}</strong> <span style="color:var(--ink-muted);font-size:11px;">${esc(EQ_SHORT[p.u.equipment])}</span></td><td>${p.u.fleet_cohort === 'New Fleet' ? 'New' : 'Old'}</td><td class="num">${fmtNum(Math.round(p.baseAnnual || 0))}</td><td class="num"><strong>${fmtNum(p.projHrs)}</strong></td><td style="font-size:11px;">${p.isRetired ? 'Excluded' : p.segments.map(s => `${s.slab}:${fmtNum(s.hrs)}h`).join(' + ')}</td><td class="num">₹${fmtNum(Math.round(p.avgCostHr || 0))}</td><td class="num">${((p.avgBurnRatio || 0) * 100).toFixed(1)}%</td><td class="num">₹${fmtNum(Math.round(p.avgNonCapPerHr || 0))}</td><td class="num">₹${fmtNum(Math.round(p.avgGetPerHr || 0))}</td></tr>`).join('')}</tbody>
            </table>
          </div>`;
      } else {
        const badgeTone = (v) => v >= 90 ? 'green' : (v >= 75 ? 'amber' : 'red');
        let theadHtml = '', tbodyHtml = '', tfootHtml = '';

        if (cat === 'non_cap' || cat === 'get') {
          const isGet = cat === 'get';
          const lbl = isGet ? 'GET' : 'Non-Cap';
          theadHtml = `<tr><th>Period</th><th class="num">Run Hrs</th><th class="num">Act. ${lbl}</th><th class="num">Eng. ${lbl}</th><th class="num">Variance</th><th class="num">${lbl} Match</th></tr>`;
          tbodyHtml = rows.map(r => {
            const act = isGet ? r.actGet : r.actNonCap;
            const pred = isGet ? r.predGet : r.predNonCap;
            const acc = isGet ? r.getAcc : r.nonCapAcc;
            return `<tr class="clickable" data-hper="${esc(r.key)}"><td><strong>${esc(r.key)}</strong></td><td class="num">${fmtNum(Math.round(r.runHrs || 0))}</td><td class="num">${fmtCur(act)}</td><td class="num"><strong>${fmtCur(pred)}</strong></td><td class="num">${fmtCur(act - pred)}</td><td class="num"><span class="st-badge ${badgeTone(acc)}">${acc.toFixed(1)}%</span></td></tr>`;
          }).join('');
          const tH = rows.reduce((s, r) => s + (Number(r.runHrs) || 0), 0);
          const tA = rows.reduce((s, r) => s + (isGet ? r.actGet : r.actNonCap), 0);
          const tP = rows.reduce((s, r) => s + (isGet ? r.predGet : r.predNonCap), 0);
          const ov = isGet ? res.overallGetMatchPct : res.overallNonCapMatchPct;
          tfootHtml = `<tr><td>Total</td><td class="num">${fmtNum(Math.round(tH))}</td><td class="num">${fmtCur(tA)}</td><td class="num">${fmtCur(tP)}</td><td class="num">${fmtCur(tA - tP)}</td><td class="num"><span class="st-badge blue">${ov.toFixed(1)}%</span></td></tr>`;
        } else if (cat === 'all') {
          theadHtml = `<tr><th>Period</th><th class="num">Act. FMC</th><th class="num">Act. Non-Cap</th><th class="num">Act. GET</th><th class="num">Act. Total</th><th class="num">Eng. Total</th><th class="num">Total Match</th></tr>`;
          tbodyHtml = rows.map(r => `<tr class="clickable" data-hper="${esc(r.key)}"><td><strong>${esc(r.key)}</strong></td><td class="num">${fmtCur(r.actFmc)}</td><td class="num">${fmtCur(r.actNonCap)}</td><td class="num">${fmtCur(r.actGet)}</td><td class="num"><strong>${fmtCur(r.actTotal)}</strong></td><td class="num"><strong>${fmtCur(r.predTotal)}</strong></td><td class="num"><span class="st-badge ${badgeTone(r.totalAcc)}">${r.totalAcc.toFixed(1)}%</span></td></tr>`).join('');
          const tF = rows.reduce((s, r) => s + r.actFmc, 0);
          const tN = rows.reduce((s, r) => s + r.actNonCap, 0);
          const tG = rows.reduce((s, r) => s + r.actGet, 0);
          const tAT = rows.reduce((s, r) => s + r.actTotal, 0);
          const tPT = rows.reduce((s, r) => s + r.predTotal, 0);
          tfootHtml = `<tr><td>Total</td><td class="num">${fmtCur(tF)}</td><td class="num">${fmtCur(tN)}</td><td class="num">${fmtCur(tG)}</td><td class="num">${fmtCur(tAT)}</td><td class="num">${fmtCur(tPT)}</td><td class="num"><span class="st-badge green">${res.overallTotalMatchPct.toFixed(1)}%</span></td></tr>`;
        } else {
          theadHtml = `<tr><th>Period</th><th class="num">Run Hrs</th><th class="num">Act. Fund</th><th class="num">Eng. Fund</th><th class="num">Fund Match</th><th class="num">Act. FMC</th><th class="num">Eng. FMC</th><th class="num">FMC Match</th></tr>`;
          tbodyHtml = rows.map(r => `<tr class="clickable" data-hper="${esc(r.key)}"><td><strong>${esc(r.key)}</strong></td><td class="num">${fmtNum(Math.round(r.runHrs || 0))}</td><td class="num">${fmtCur(r.actFund)}</td><td class="num"><strong>${fmtCur(r.predFund)}</strong></td><td class="num"><span class="st-badge ${badgeTone(r.fundAcc)}">${r.fundAcc.toFixed(1)}%</span></td><td class="num">${fmtCur(r.actFmc)}</td><td class="num"><strong>${fmtCur(r.predFmc)}</strong></td><td class="num"><span class="st-badge ${badgeTone(r.spendAcc)}">${r.spendAcc.toFixed(1)}%</span></td></tr>`).join('');
          const tHrs = rows.reduce((s, r) => s + (Number(r.runHrs) || 0), 0);
          const tAF = rows.reduce((s, r) => s + r.actFund, 0);
          const tPF = rows.reduce((s, r) => s + r.predFund, 0);
          const tAC = rows.reduce((s, r) => s + r.actFmc, 0);
          const tPC = rows.reduce((s, r) => s + r.predFmc, 0);
          tfootHtml = `<tr><td>Total</td><td class="num">${fmtNum(Math.round(tHrs))}</td><td class="num">${fmtCur(tAF)}</td><td class="num">${fmtCur(tPF)}</td><td class="num"><span class="st-badge green">${res.overallFundMatchPct.toFixed(1)}%</span></td><td class="num">${fmtCur(tAC)}</td><td class="num">${fmtCur(tPC)}</td><td class="num"><span class="st-badge blue">${res.overallSpendMatchPct.toFixed(1)}%</span></td></tr>`;
        }

        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center;">
            <div class="st-seg">
              <button type="button" class="st-seg-btn ${cat === 'cap_fmc' ? 'active' : ''}" data-hcat="cap_fmc">CAP &amp; FMC</button>
              <button type="button" class="st-seg-btn ${cat === 'non_cap' ? 'active' : ''}" data-hcat="non_cap">Non-Cap</button>
              <button type="button" class="st-seg-btn ${cat === 'get' ? 'active' : ''}" data-hcat="get">GET</button>
              <button type="button" class="st-seg-btn ${cat === 'all' ? 'active' : ''}" data-hcat="all">All Spend</button>
            </div>
            <div class="st-seg">
              <button type="button" class="st-seg-btn ${mode === 'year' ? 'active' : ''}" data-hmode="year">Year-wise (Y1–Y12)</button>
              <button type="button" class="st-seg-btn ${mode === 'slab' ? 'active' : ''}" data-hmode="slab">Slab-wise (S1–S9)</button>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <span class="st-badge green">CAP Fund: ${res.overallFundMatchPct.toFixed(2)}%</span>
            <span class="st-badge blue">FMC: ${res.overallSpendMatchPct.toFixed(2)}%</span>
            <span class="st-badge amber">Non-Cap: ${res.overallNonCapMatchPct.toFixed(2)}%</span>
            <span class="st-badge red">GET: ${res.overallGetMatchPct.toFixed(2)}%</span>
            <span class="st-badge neutral">All Total: ${res.overallTotalMatchPct.toFixed(2)}%</span>
          </div>
          <div class="st-grid-2">
            <div style="height:310px; min-width:0;"><canvas id="stModalChartCanvas"></canvas></div>
            <div style="min-width:0; display:flex; flex-direction:column;">
              <div class="st-hscroll-bar">
                <span><i class="fa-solid fa-arrows-left-right" style="margin-right:4px;"></i>Slide table left / right for all columns</span>
                <div class="st-hscroll-btns">
                  <button type="button" class="st-mnav-btn" id="btnHistScrollL" title="Scroll left"><i class="fa-solid fa-chevron-left"></i></button>
                  <button type="button" class="st-mnav-btn" id="btnHistScrollR" title="Scroll right"><i class="fa-solid fa-chevron-right"></i></button>
                </div>
              </div>
              <div class="st-table-wrap" id="stHistTableWrap" style="max-height:282px;">
                <table class="st-table st-table-wide">
                  <thead>${theadHtml}</thead>
                  <tbody>${tbodyHtml}</tbody>
                  <tfoot>${tfootHtml}</tfoot>
                </table>
              </div>
            </div>
          </div>`;
        body.querySelectorAll('[data-hcat]').forEach(b => b.addEventListener('click', () => openStudioModal({ ...entry, cat: b.getAttribute('data-hcat') }, { replace: true })));
        body.querySelectorAll('[data-hmode]').forEach(b => b.addEventListener('click', () => openStudioModal({ ...entry, mode: b.getAttribute('data-hmode') }, { replace: true })));
        const hWrap = body.querySelector('#stHistTableWrap');
        body.querySelector('#btnHistScrollL')?.addEventListener('click', () => hWrap?.scrollBy({ left: -220, behavior: 'smooth' }));
        body.querySelector('#btnHistScrollR')?.addEventListener('click', () => hWrap?.scrollBy({ left: 220, behavior: 'smooth' }));
        body.querySelectorAll('tr[data-hper]').forEach(tr => tr.addEventListener('click', () => {
          const k = tr.getAttribute('data-hper');
          openStudioModal({ type: 'period', ctx: { kind: mode === 'slab' ? 'hist_slab' : 'hist_year', key: k, label: k } });
        }));
        requestAnimationFrame(() => {
          const cv = document.getElementById('stModalChartCanvas');
          if (cv && window.Chart) {
            const ds = cat === 'non_cap'
              ? [{ label: 'Actual Non-Cap', data: rows.map(r => Math.round(r.actNonCap)), backgroundColor: '#F59E0B', borderRadius: 4 }, { label: 'Engine Non-Cap', data: rows.map(r => Math.round(r.predNonCap)), backgroundColor: 'rgba(245,158,11,0.35)', borderRadius: 4 }]
              : (cat === 'get'
                ? [{ label: 'Actual GET', data: rows.map(r => Math.round(r.actGet)), backgroundColor: '#F0715E', borderRadius: 4 }, { label: 'Engine GET', data: rows.map(r => Math.round(r.predGet)), backgroundColor: 'rgba(240,113,94,0.35)', borderRadius: 4 }]
                : (cat === 'all'
                  ? [{ label: 'Actual Total', data: rows.map(r => Math.round(r.actTotal)), backgroundColor: '#8B5CF6', borderRadius: 4 }, { label: 'Engine Total', data: rows.map(r => Math.round(r.predTotal)), backgroundColor: 'rgba(139,92,246,0.35)', borderRadius: 4 }]
                  : [{ label: 'Actual Fund', data: rows.map(r => Math.round(r.actFund)), backgroundColor: '#10B981', borderRadius: 4 }, { label: 'Engine Fund', data: rows.map(r => Math.round(r.predFund)), backgroundColor: 'rgba(16,185,129,0.35)', borderRadius: 4 }, { label: 'Actual FMC', data: rows.map(r => Math.round(r.actFmc)), backgroundColor: '#0A84FF', borderRadius: 4 }, { label: 'Engine FMC', data: rows.map(r => Math.round(r.predFmc)), backgroundColor: 'rgba(10,132,255,0.35)', borderRadius: 4 }]));
            st.charts.modalChart = new Chart(cv.getContext('2d'), {
              type: 'bar', data: { labels: rows.map(r => r.key), datasets: ds },
              options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8 } } }, scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: '#EEF2F7' }, ticks: { callback: v => fmtCur(v) } } } }
            });
          }
        });
      }
    }

    // ---- MODAL F: WHAT-IF SIMULATOR ----
    else if (entry.type === 'whatif') {
      eye.textContent = 'Live Scenario Controls';
      title.textContent = 'What-If Operating Pace & USD Parity Simulator';
      headAct.innerHTML = closeBtnHtml;
      body.innerHTML = `
        <div class="st-grid-2">
          <div class="st-w-kpi" style="padding:16px;">
            <div style="display:flex;justify-content:space-between;font-weight:700;margin-bottom:8px;"><span>ABP Run-Hours Pace</span><strong id="stWiPaceVal" style="color:var(--accent);">${st.abpPace}%</strong></div>
            <input type="range" id="stWiPace" min="60" max="140" step="5" value="${st.abpPace}" style="width:100%;accent-color:var(--accent);" />
            <div style="font-size:11.5px;color:var(--ink-muted);margin-top:6px;">Scale projected annual hours from 60% to 140%</div>
          </div>
          <div class="st-w-kpi" style="padding:16px;">
            <div style="display:flex;justify-content:space-between;font-weight:700;margin-bottom:8px;"><span>USD Parity / FX Multiplier</span><strong id="stWiFxVal" style="color:var(--green);">${st.abpFx}%</strong></div>
            <input type="range" id="stWiFx" min="85" max="125" step="1" value="${st.abpFx}" style="width:100%;accent-color:var(--green);" />
            <div style="font-size:11.5px;color:var(--ink-muted);margin-top:6px;">Stress-test USD/INR parity against CAP Fund</div>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="st-badge blue" id="stWiPreview">Fund ${fmtCur(res.abpTotals.fund)} • FMC ${fmtCur(res.abpTotals.fmc)} • Net ${fmtCur(res.abpTotals.net)}</span>
          <button type="button" class="st-btn-ghost sm" id="btnStWiReset"><i class="fa-solid fa-rotate-left"></i> Reset to 100%</button>
        </div>`;
      const updateWi = () => {
        if (st.view === 'abp') renderAbpPlanner();
        const r = getAbpResult();
        st.abpLastRes = r;
        const pv = document.getElementById('stWiPreview');
        if (pv && r) pv.textContent = `Fund ${fmtCur(r.abpTotals.fund)} • FMC ${fmtCur(r.abpTotals.fmc)} • Net ${fmtCur(r.abpTotals.net)}`;
      };
      body.querySelector('#stWiPace')?.addEventListener('input', (e) => { st.abpPace = Number(e.target.value); document.getElementById('stWiPaceVal').textContent = `${st.abpPace}%`; updateWi(); });
      body.querySelector('#stWiFx')?.addEventListener('input', (e) => { st.abpFx = Number(e.target.value); document.getElementById('stWiFxVal').textContent = `${st.abpFx}%`; updateWi(); });
      body.querySelector('#btnStWiReset')?.addEventListener('click', () => { st.abpPace = 100; st.abpFx = 100; openStudioModal({ type: 'whatif' }, { replace: true }); updateWi(); });
    }

    // ---- MODAL G: AI REALISTIC ABP PLAN GENERATOR ----
    else if (entry.type === 'aiplan') {
      eye.textContent = 'AI Realistic ABP Generator';
      title.textContent = 'Generate Realistic Next-Year & Next-Slab Execution Plan';
      headAct.innerHTML = `<button type="button" class="st-btn-green" id="btnAiXlsx"><i class="fa-solid fa-file-excel"></i> Export Excel + AI</button>${closeBtnHtml}`;
      headAct.querySelector('#btnAiXlsx')?.addEventListener('click', () => window.KIM_ABP_FORECAST.exportWorkbookForScope(res, st.equipment === 'ALL' ? 'Full_KIM_Fleet' : st.equipment, st.abpAiPlanText));

      body.innerHTML = `
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <select id="stAiStance" class="st-select">
            <option value="Balanced Realistic ABP">Balanced Realistic ABP</option>
            <option value="Strict CAP Budget Guardrail">Strict CAP Budget Guardrail</option>
            <option value="Zero-Downtime High Availability">Zero-Downtime High Availability</option>
          </select>
          <input type="text" id="stAiGoal" class="st-search-input" style="flex:1;min-width:220px;height:32px;padding-left:12px;font-size:12px;" placeholder="Optional focus (e.g., Monsoon readiness, HD785-7 overhauls)..." />
          <button type="button" class="st-btn-primary sm" id="btnRunStAiPlan"><i class="fa-solid fa-bolt"></i> Generate Plan</button>
        </div>
        <div class="st-ai-prose" id="stAiPlanOut" style="padding:14px 16px;border-radius:12px;background:var(--surface-muted);border:1px solid var(--border);min-height:240px;max-height:420px;overflow-y:auto;">
          ${st.abpAiPlanText ? renderMd(st.abpAiPlanText) : '<p style="color:var(--ink-muted);text-align:center;margin:60px 0;">Click <strong>Generate Plan</strong> to stream a realistic quarterly ABP &amp; procurement plan grounded in your live 3-pillar BOM.</p>'}
        </div>`;
      body.querySelector('#btnRunStAiPlan')?.addEventListener('click', () => runStudioAiPlan(res));
    }

    headAct.querySelector('#btnStModalClose')?.addEventListener('click', closeStudioModal);
  }

  async function runStudioAiPlan(res) {
    if (st.abpAiBusy) return;
    st.abpAiBusy = true;
    const btn = document.getElementById('btnRunStAiPlan');
    const out = document.getElementById('stAiPlanOut');
    const stance = document.getElementById('stAiStance')?.value || 'Balanced Realistic ABP';
    const goal = (document.getElementById('stAiGoal')?.value || '').trim();
    if (btn) { btn.disabled = true; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Generating...`; }
    if (out) out.innerHTML = `<p style="color:var(--ink-muted);">Generating realistic quarterly ABP &amp; VMI execution plan...</p>`;

    const prompt = `Generate a concise, realistic Next-Year ABP & Next-Slab Execution Plan (clean Markdown only, NO \`\`\`widget JSON fences) for Tata Steel KIM (${res.activePlans.length} active units, CAP Fund ${fmtCur(res.abpTotals.fund)}, BOM FMC ${fmtCur(res.abpTotals.fmc)}, Non-Cap ${fmtCur(res.abpTotals.nonCap)}, GET ${fmtCur(res.abpTotals.get)}, Net ${fmtCur(res.abpTotals.net)}, ${res.procSummary.allOrderNowCount} ORDER NOW parts totaling ${fmtCur(res.procSummary.allNetOrderCost)}). Strategy: ${stance}${goal ? `. Focus: ${goal}` : ''}. Include: 1) Executive Realism Summary, 2) Q1–Q4 Phased Cashflow & Maintenance Schedule, 3) Priority SAP UMC Procurement Actions, 4) Cost Optimization Levers.`;

    let text = '';
    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: prompt }],
          context: { abpContext: window.KIM_ABP_FORECAST.getCopilotAbpContext({ equipment: st.equipment, fleetCohort: st.cohort, mc: st.mc }) }
        })
      });
      if (!resp.ok || !resp.body) throw new Error('offline');
      const reader = resp.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const l of lines) {
          const t = l.trim();
          if (!t.startsWith('data:')) continue;
          try {
            const ev = JSON.parse(t.slice(5).trim());
            if (ev.delta) {
              text += ev.delta;
              if (out) out.innerHTML = renderMd(text.replace(/```widget[\s\S]*?```/g, ''));
            }
          } catch (_) {}
        }
      }
      text = text.replace(/```widget[\s\S]*?```/g, '').trim();
      if (!text) throw new Error('empty');
    } catch (_) {
      const topOrders = res.allBomItems.filter(r => r.action === 'ORDER NOW').slice(0, 8);
      text = `### Realistic ABP Plan (${stance})\n- **CAP Fund:** ${fmtCur(res.abpTotals.fund)} | **BOM FMC:** ${fmtCur(res.abpTotals.fmc)} | **Net CAP:** ${fmtCur(res.abpTotals.net)}\n- **Q1 (28%):** Release PRs for ${res.procSummary.allOrderNowCount} urgent VMI deficit parts (${fmtCur(res.procSummary.allNetOrderCost)}).\n- **Q2–Q3 (48%):** Execute Exact-HMR preventive replacements (${res.procSummary.lifeDriverCount} tracked parts) & scheduled slab transitions.\n- **Q4 (24%):** Reconcile VMI & pre-book long-lead recon assemblies.\n#### Top Priority Orders\n` +
        topOrders.map((r, i) => `${i + 1}. **${r.material}**${r.umcNo ? ` (UMC ${r.umcNo})` : ''} — Order ${r.netOrder} (${fmtCur(r.estOrderCost)})`).join('\n');
    } finally {
      st.abpAiBusy = false;
      st.abpAiPlanText = text;
      if (btn) { btn.disabled = false; btn.innerHTML = `<i class="fa-solid fa-bolt"></i> Regenerate`; }
      if (out) out.innerHTML = renderMd(text);
    }
  }

  // ==================== TAB 6: KIM AI CHAT + TWO-WAY VOICE ====================
  const AI_STARTERS = [
    { tag: 'ABP Budget', text: 'Walk me through next year’s 12M ABP CAP Fund, BOM FMC spend, and top ORDER NOW spares.' },
    { tag: 'Exact HMR Life', text: 'Which spares have the shortest Exact HMR life across our Dumpers?' },
    { tag: 'Old vs New Fleet', text: 'Compare our 13 Old Fleet units against the 8 New Fleet units on Net CAP balance.' },
    { tag: 'SAP UMC & VMI', text: 'Show the top 10 costliest spares with Tata Steel SAP UMC numbers and VMI shortfalls.' },
    { tag: 'Slab Overruns', text: 'Which slabs drive the largest CAP overruns and what spare sub-categories cause them?' },
    { tag: 'Dumper Audit', text: 'Compare all 10 HD785-7 Dumpers on CAP Fund, FMC Spend, and next-slab readiness.' }
  ];

  function renderMd(md) {
    if (!md) return '';
    let h = esc(md);
    h = h.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>').replace(/^###\s+(.+)$/gm, '<h3>$1</h3>').replace(/^##\s+(.+)$/gm, '<h3>$1</h3>');
    h = h.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>');
    const lines = h.split('\n');
    let out = '', ul = false, ol = false;
    const cl = () => { if (ul) { out += '</ul>'; ul = false; } if (ol) { out += '</ol>'; ol = false; } };
    for (const raw of lines) {
      const l = raw.trim();
      if (!l) { cl(); continue; }
      if (l.startsWith('<h3') || l.startsWith('<h4')) { cl(); out += l; }
      else if (/^[-*_]{3,}$/.test(l)) { cl(); out += '<hr style="border:none;border-top:1px solid var(--border);margin:8px 0;" />'; }
      else if (/^[-*•]\s+/.test(l)) { if (ol) { out += '</ol>'; ol = false; } if (!ul) { out += '<ul>'; ul = true; } out += `<li>${l.replace(/^[-*•]\s+/, '')}</li>`; }
      else if (/^\d+\.\s+/.test(l)) { if (ul) { out += '</ul>'; ul = false; } if (!ol) { out += '<ol>'; ol = true; } out += `<li>${l.replace(/^\d+\.\s+/, '')}</li>`; }
      else { cl(); out += `<p>${l}</p>`; }
    }
    cl();
    return out;
  }

  function loadAiSessions() {
    try {
      const raw = localStorage.getItem('kim_studio_ai_sessions_v1');
      const arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr) && arr.length) { st.sessions = arr; st.activeSid = arr[0].id; return; }
    } catch (_) {}
    createAiSession(false);
  }

  function saveAiSessions() {
    try { localStorage.setItem('kim_studio_ai_sessions_v1', JSON.stringify(st.sessions.slice(0, 20))); } catch (_) {}
  }

  function createAiSession(doRender = true) {
    const s = { id: 'st_' + Date.now().toString(36), title: 'New Conversation', messages: [] };
    st.sessions.unshift(s);
    st.activeSid = s.id;
    saveAiSessions();
    if (doRender) renderAiChat();
    return s;
  }

  function activeSession() {
    return st.sessions.find(s => s.id === st.activeSid) || createAiSession(false);
  }

  function speakText(msg, key) {
    if (!st.voice.tts) return;
    if (st.voice.speaking && st.voice.speakingKey === key) {
      window.speechSynthesis.cancel();
      st.voice.speaking = false;
      st.voice.speakingKey = null;
      renderAiChat();
      return;
    }
    window.speechSynthesis.cancel();
    const raw = (msg.content || msg.structured?.markdown || '').replace(/```widget[\s\S]*?```/g, ' ').replace(/[*#`]/g, '').replace(/₹\s?([\d,.]+)M/gi, '$1 million rupees').slice(0, 850);
    if (!raw.trim()) return;
    const u = new SpeechSynthesisUtterance(raw);
    u.lang = st.voice.lang;
    u.onend = u.onerror = () => { st.voice.speaking = false; st.voice.speakingKey = null; renderAiChat(); };
    st.voice.speaking = true;
    st.voice.speakingKey = key;
    window.speechSynthesis.speak(u);
    renderAiChat();
  }

  function toggleVoiceMic() {
    if (st.voice.listening) { try { st.voice.rec?.stop(); } catch (_) {} st.voice.listening = false; updateVoiceBar(); return; }
    if (!st.voice.stt) { updateVoiceBar('Voice input requires Chrome, Edge, or Safari.'); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = st.voice.lang;
    rec.interimResults = true;
    st.voice.rec = rec;
    let finalTxt = '';
    rec.onstart = () => { st.voice.listening = true; updateVoiceBar('Listening… speak naturally'); };
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalTxt += e.results[i][0].transcript;
        else interim += e.results[i][0].transcript;
      }
      const inp = document.getElementById('stAiInput');
      if (inp) inp.value = (finalTxt + ' ' + interim).trim();
      updateVoiceBar(`Listening: ${(finalTxt + ' ' + interim).trim()}`);
    };
    rec.onend = () => {
      st.voice.listening = false;
      updateVoiceBar();
      const inp = document.getElementById('stAiInput');
      if (inp && inp.value.trim() && st.voice.autoSpeak) sendAiMessage(inp.value.trim());
    };
    rec.onerror = () => { st.voice.listening = false; updateVoiceBar(); };
    rec.start();
  }

  function updateVoiceBar(msg = '') {
    const mic = document.getElementById('btnStMic');
    if (mic) mic.classList.toggle('listening', st.voice.listening);
    const bar = document.getElementById('stVoiceBanner');
    if (!bar) return;
    if (msg) {
      bar.style.display = 'flex';
      bar.innerHTML = `<span class="st-badge ${st.voice.listening ? 'red' : 'blue'}" style="padding:6px 12px;">${esc(msg)}</span>`;
    } else {
      bar.style.display = 'none';
      bar.innerHTML = '';
    }
  }

  function parseWidgets(raw) {
    const segs = [];
    const rx = /```widget\s*([\s\S]*?)```/g;
    let last = 0, m;
    while ((m = rx.exec(raw)) !== null) {
      if (raw.slice(last, m.index).trim()) segs.push({ kind: 'prose', text: raw.slice(last, m.index).trim() });
      try { segs.push({ kind: 'widget', data: JSON.parse(m[1].trim()) }); } catch (_) {}
      last = rx.lastIndex;
    }
    const tail = raw.slice(last);
    if (tail.indexOf('```widget') === -1 && tail.trim()) segs.push({ kind: 'prose', text: tail.trim() });
    return segs;
  }

  function renderAiChat() {
    st.aiCharts.forEach(c => { try { c.destroy(); } catch (_) {} });
    st.aiCharts = [];
    const s = activeSession();
    const tEl = document.getElementById('stAiChatTitle');
    if (tEl) tEl.textContent = s.title || 'KIM AI Copilot';

    const listEl = document.getElementById('stAiThreadList');
    if (listEl) {
      listEl.innerHTML = st.sessions.map(th => `
        <button type="button" class="st-ai-thread-btn ${th.id === st.activeSid ? 'active' : ''}" data-sid="${th.id}">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(th.title)}</span>
          <span style="font-size:10px;opacity:0.65;">${th.messages.length}</span>
        </button>`).join('');
      listEl.querySelectorAll('.st-ai-thread-btn').forEach(b => b.addEventListener('click', () => { st.activeSid = b.getAttribute('data-sid'); renderAiChat(); }));
    }

    const stream = document.getElementById('stAiStream');
    if (!stream) return;

    if (!s.messages.length) {
      stream.innerHTML = `
        <div style="margin:auto;text-align:center;max-width:760px;">
          <div style="width:48px;height:48px;margin:0 auto 12px;border-radius:14px;background:var(--accent-soft);color:var(--accent);display:flex;align-items:center;justify-content:center;font-size:20px;"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
          <h2 style="margin:0 0 6px;font-size:22px;letter-spacing:-0.02em;">Ask KIM AI Copilot</h2>
          <p style="margin:0 0 18px;font-size:13px;color:var(--ink-secondary);">Grounded in 21 units, 448 Exact-HMR materials, SAP UMC codes &amp; v2.0 ABP Engine.</p>
          <div class="st-ai-starter-grid">
            ${AI_STARTERS.map((sp, i) => `<button type="button" class="st-ai-starter" data-sp="${i}"><span class="st-badge blue" style="align-self:flex-start;">${esc(sp.tag)}</span><span style="font-size:12px;color:var(--ink);font-weight:600;">${esc(sp.text)}</span></button>`).join('')}
          </div>
        </div>`;
      stream.querySelectorAll('[data-sp]').forEach(b => b.addEventListener('click', () => sendAiMessage(AI_STARTERS[Number(b.getAttribute('data-sp'))].text)));
      return;
    }

    stream.innerHTML = '';
    const chartQueue = [];

    s.messages.forEach((msg, idx) => {
      const row = document.createElement('div');
      row.className = `st-ai-msg ${msg.role}`;
      if (msg.role === 'user') {
        row.innerHTML = `<div class="st-ai-bubble-user">${esc(msg.content)}</div>`;
      } else {
        const av = document.createElement('div');
        av.className = 'st-ai-avatar';
        av.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i>`;
        const body = document.createElement('div');
        body.className = 'st-ai-bubble-bot';

        if (msg.pending && !msg.content) {
          body.innerHTML = `<span class="st-badge blue">Thinking…</span>`;
        } else {
          const segs = msg.structured ? [{ kind: 'prose', text: msg.structured.markdown }, ...(msg.structured.widgets || []).map(w => ({ kind: 'widget', data: w })), ...(msg.structured.followUps?.length ? [{ kind: 'widget', data: { type: 'followups', items: msg.structured.followUps } }] : [])] : parseWidgets(msg.content || '');
          segs.forEach(seg => {
            if (seg.kind === 'prose') {
              const p = document.createElement('div');
              p.innerHTML = renderMd(seg.text);
              body.appendChild(p);
            } else if (seg.kind === 'widget') {
              const w = seg.data;
              if (w?.type === 'kpi_grid' && Array.isArray(w.items)) {
                const g = document.createElement('div');
                g.className = 'st-w-kpis';
                g.innerHTML = w.items.map(it => `<div class="st-w-kpi"><div class="st-kpi-label">${esc(it.label)}</div><div style="font-size:16px;font-weight:800;margin-top:2px;" class="tnum">${esc(it.value)}</div><div style="font-size:11px;color:var(--ink-muted);">${esc(it.sub || '')}</div></div>`).join('');
                body.appendChild(g);
              } else if (w?.type === 'table' && Array.isArray(w.columns)) {
                const t = document.createElement('div');
                t.className = 'st-table-wrap';
                t.innerHTML = `<table class="st-table"><thead><tr>${w.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${(w.rows || []).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
                body.appendChild(t);
              } else if (w?.type === 'chart' && Array.isArray(w.labels)) {
                const cid = 'st_aic_' + Math.random().toString(36).slice(2, 8);
                const cbox = document.createElement('div');
                cbox.className = 'st-w-chart';
                cbox.innerHTML = `<div style="font-size:12px;font-weight:700;margin-bottom:8px;">${esc(w.title || 'Chart')}</div><div style="height:200px;"><canvas id="${cid}"></canvas></div>`;
                chartQueue.push({ cid, w });
                body.appendChild(cbox);
              } else if (w?.type === 'callout') {
                const co = document.createElement('div');
                co.style.cssText = 'padding:10px 14px;border-radius:12px;background:var(--accent-soft);border-left:3px solid var(--accent);font-size:12.5px;';
                co.innerHTML = `<strong>${esc(w.title || 'Insight')}</strong><div>${renderMd(w.body || '')}</div>`;
                body.appendChild(co);
              } else if (w?.type === 'followups' && Array.isArray(w.items)) {
                const fw = document.createElement('div');
                fw.className = 'st-chip-row';
                w.items.forEach(q => {
                  const b = document.createElement('button');
                  b.type = 'button';
                  b.className = 'st-chip';
                  b.textContent = q;
                  b.addEventListener('click', () => sendAiMessage(q));
                  fw.appendChild(b);
                });
                body.appendChild(fw);
              }
            }
          });
        }

        if (!msg.pending) {
          const key = `${s.id}_${idx}`;
          const isSp = st.voice.speaking && st.voice.speakingKey === key;
          const tools = document.createElement('div');
          tools.style.cssText = 'display:flex;gap:8px;align-items:center;margin-top:2px;';
          tools.innerHTML = `
            <button type="button" class="st-mnav-btn" data-act="copy"><i class="fa-regular fa-copy"></i> Copy</button>
            <button type="button" class="st-mnav-btn ${isSp ? 'active' : ''}" data-act="speak"><i class="fa-solid ${isSp ? 'fa-stop' : 'fa-volume-high'}"></i> ${isSp ? 'Stop' : 'Listen'}</button>
            <span style="margin-left:auto;font-size:11px;color:var(--ink-muted);">${esc(msg.model || 'Verified Data')}</span>`;
          tools.querySelector('[data-act="copy"]')?.addEventListener('click', (e) => {
            navigator.clipboard?.writeText((msg.content || msg.structured?.markdown || '').replace(/```widget[\s\S]*?```/g, '').trim());
            e.currentTarget.textContent = 'Copied';
          });
          tools.querySelector('[data-act="speak"]')?.addEventListener('click', () => speakText(msg, key));
          body.appendChild(tools);
        }

        row.appendChild(av);
        row.appendChild(body);
      }
      stream.appendChild(row);
    });

    chartQueue.forEach(({ cid, w }) => {
      const cv = document.getElementById(cid);
      if (!cv || !window.Chart) return;
      const ch = new Chart(cv.getContext('2d'), {
        type: w.chartType === 'line' ? 'line' : (w.chartType === 'doughnut' ? 'doughnut' : 'bar'),
        data: { labels: w.labels, datasets: (w.datasets || []).map((ds, i) => ({ label: ds.label, data: ds.data, backgroundColor: ds.color || ['#0A84FF', '#10B981', '#F0715E'][i % 3], borderColor: ds.color || '#0A84FF', borderRadius: 5 })) },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top' } }, scales: w.chartType === 'doughnut' ? {} : { y: { beginAtZero: true, ticks: { callback: v => w.unit === 'hrs' ? `${v}h` : fmtCur(v) } } } }
      });
      st.aiCharts.push(ch);
    });
    stream.scrollTop = stream.scrollHeight;
  }

  async function sendAiMessage(raw) {
    const text = String(raw || '').trim();
    if (!text) return;
    if (st.aiStreaming) { st.aiAbort?.abort(); st.aiStreaming = false; return; }
    const inp = document.getElementById('stAiInput');
    if (inp) inp.value = '';

    const s = activeSession();
    if (!s.messages.length) s.title = text.length > 36 ? text.slice(0, 36) + '…' : text;
    s.messages.push({ role: 'user', content: text });
    const bot = { role: 'assistant', content: '', pending: true, model: '' };
    s.messages.push(bot);
    const msgIdx = s.messages.length - 1;
    st.aiStreaming = true;
    renderAiChat();

    const activeState = { fleetCohort: st.cohort, equipment: st.equipment, mc: st.mc, year: st.year, slab: st.slab, category: 'ALL', currencyMode: st.curMode, activeView: st.view };
    const grounded = window.KIM_QUERY_ENGINE ? window.KIM_QUERY_ENGINE.buildGroundedPayload(text, activeState) : {};

    try {
      const ctrl = new AbortController();
      st.aiAbort = ctrl;
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          messages: s.messages.slice(0, -1).slice(-8).map(m => ({ role: m.role, content: m.content || m.structured?.markdown || '' })),
          context: { digest: grounded.digest, activeDashboardState: grounded.activeDashboardState, targetedQueryData: grounded.targetedQueryData }
        })
      });
      if (!res.ok || !res.body) throw new Error('offline');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '', lastTs = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const l of lines) {
          const t = l.trim();
          if (!t.startsWith('data:')) continue;
          try {
            const ev = JSON.parse(t.slice(5).trim());
            if (ev.delta) {
              bot.content += ev.delta;
              if (performance.now() - lastTs > 90) {
                lastTs = performance.now();
                const lastBot = document.querySelector('#stAiStream .st-ai-msg.assistant:last-child .st-ai-bubble-bot');
                if (lastBot) lastBot.innerHTML = renderMd(bot.content.replace(/```widget[\s\S]*?```/g, ''));
                const sc = document.getElementById('stAiStream');
                if (sc) sc.scrollTop = sc.scrollHeight;
              }
            } else if (ev.done) bot.model = ev.model || 'Gemini Live';
          } catch (_) {}
        }
      }
      bot.pending = false;
      if (!bot.content.trim()) throw new Error('empty');
    } catch (_) {
      bot.structured = window.KIM_QUERY_ENGINE ? window.KIM_QUERY_ENGINE.buildOfflineVisualAnswer(text, activeState) : { markdown: 'AI service unavailable.', widgets: [] };
      bot.content = '';
      bot.pending = false;
      bot.model = 'Local Engine';
    } finally {
      st.aiStreaming = false;
      st.aiAbort = null;
      saveAiSessions();
      renderAiChat();
      if (st.voice.autoSpeak) speakText(bot, `${s.id}_${msgIdx}`);
    }
  }

  // ==================== EVENT WIRING ====================
  function bindEvents() {
    document.querySelectorAll('.st-nav-item[data-stview]').forEach(btn =>
      btn.addEventListener('click', () => switchView(btn.getAttribute('data-stview')))
    );
    document.getElementById('btnStBack')?.addEventListener('click', () => { if (st.histIdx > 0) { st.histIdx--; switchView(st.history[st.histIdx], true); } });
    document.getElementById('btnStForward')?.addEventListener('click', () => { if (st.histIdx < st.history.length - 1) { st.histIdx++; switchView(st.history[st.histIdx], true); } });
    document.getElementById('btnStMenu')?.addEventListener('click', () => {
      const sh = document.getElementById('stShell');
      if (window.innerWidth <= 900) sh?.classList.toggle('mobile-open');
      else sh?.classList.toggle('sidebar-hidden');
    });
    document.getElementById('btnStCloseSide')?.addEventListener('click', () => {
      const sh = document.getElementById('stShell');
      sh?.classList.remove('mobile-open');
      if (window.innerWidth > 900) sh?.classList.add('sidebar-hidden');
    });

    document.getElementById('btnStAskAi')?.addEventListener('click', () => switchView('ai-chat'));
    document.getElementById('btnStCurrency')?.addEventListener('click', () => {
      st.curMode = st.curMode === 'M' ? 'INR' : 'M';
      document.getElementById('stCurLbl').textContent = st.curMode === 'M' ? '₹M' : '₹Cr';
      renderActiveView();
    });

    // Global Search (jump to Machine or Part Life on Enter)
    document.getElementById('stGlobalSearch')?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const q = e.target.value.trim().toLowerCase();
      if (!q) return;
      const hitMc = (DATA.fleetMeta || []).find(u => u.mc.toLowerCase() === q || (u.cust_no || '').toLowerCase() === q);
      if (hitMc) { st.mc = hitMc.mc; renderFilterBar(); renderActiveView(); return; }
      const hitMat = (DATA.materialLife || []).find(m => `${m.material} ${m.umc_no || ''} ${m.description || ''}`.toLowerCase().includes(q));
      if (hitMat) { openPartLifeFor(hitMat.material); return; }
    });

    // Global Filters
    document.querySelectorAll('#stCohortSeg .st-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        st.cohort = btn.getAttribute('data-coh');
        st.mc = 'ALL';
        document.querySelectorAll('#stCohortSeg .st-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderFilterBar();
        renderActiveView();
      });
    });
    document.getElementById('stMcSelect')?.addEventListener('change', (e) => { st.mc = e.target.value; renderFilterBar(); renderActiveView(); });
    document.getElementById('stYearSelect')?.addEventListener('change', (e) => { st.year = e.target.value; renderFilterBar(); renderActiveView(); });
    document.getElementById('stSlabSelect')?.addEventListener('change', (e) => { st.slab = e.target.value; renderFilterBar(); renderActiveView(); });
    document.getElementById('btnStReset')?.addEventListener('click', () => {
      st.cohort = 'ALL'; st.equipment = 'ALL'; st.mc = 'ALL'; st.year = 'ALL'; st.slab = 'ALL'; st.fcSelectedMc = 'ALL';
      document.querySelectorAll('#stCohortSeg .st-seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-coh') === 'ALL'));
      renderFilterBar();
      renderActiveView();
    });

    // Overview toggles (1-to-1 Classic Controls)
    document.querySelectorAll('#stOvCapBreakSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.ovCapBreakMode = b.getAttribute('data-cvmode'); document.querySelectorAll('#stOvCapBreakSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderOverview(); }));
    document.querySelectorAll('#stOvSplineSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.ovTrendMode = b.getAttribute('data-trmode'); document.querySelectorAll('#stOvSplineSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderOverview(); }));
    document.querySelectorAll('#stOvSlabModeSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.ovSlabMode = b.getAttribute('data-slmode'); document.querySelectorAll('#stOvSlabModeSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderOverview(); }));
    document.querySelectorAll('#stOvUnitMetricSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.ovUnitMetric = b.getAttribute('data-um'); document.querySelectorAll('#stOvUnitMetricSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderOverview(); }));
    document.querySelectorAll('#stOvUnitTrendSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.ovUnitTrend = b.getAttribute('data-ut'); document.querySelectorAll('#stOvUnitTrendSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderOverview(); }));
    document.querySelectorAll('#stOvMatrixModeSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.ovMatrixMode = b.getAttribute('data-mm'); document.querySelectorAll('#stOvMatrixModeSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderOverview(); }));

    // Slab & Year toggles
    document.querySelectorAll('#stSyModeSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.syMode = b.getAttribute('data-symode'); document.querySelectorAll('#stSyModeSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderSlabAndYear(); }));
    document.getElementById('btnStSyTableToggle')?.addEventListener('click', () => { st.syShowTable = !st.syShowTable; renderSlabAndYear(); });
    document.getElementById('btnStSyHmrToggle')?.addEventListener('click', () => { st.syShowHmr = !st.syShowHmr; renderSlabAndYear(); });
    document.querySelectorAll('#stSyDistSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.syDistMode = b.getAttribute('data-sydist'); document.querySelectorAll('#stSyDistSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderSlabDrill(getScopedData()); }));
    document.getElementById('stSyMatSearch')?.addEventListener('input', (e) => { st.syMatSearch = e.target.value; renderSlabDrill(getScopedData()); });
    document.getElementById('stSyHmrSearch')?.addEventListener('input', (e) => { st.syHmrSearch = e.target.value; renderSyHmrMatrix(getScopedData()); });
    document.querySelectorAll('#stSyHmrUnitSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.syHmrUnit = b.getAttribute('data-syhmru'); document.querySelectorAll('#stSyHmrUnitSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderSyHmrMatrix(getScopedData()); }));

    // Part Life controls
    document.getElementById('stPleSearch')?.addEventListener('input', (e) => { st.pleSearch = e.target.value; renderPartLife(); });
    document.getElementById('stPleSelect')?.addEventListener('change', (e) => { st.pleMaterial = e.target.value; renderPartLife(); });
    document.querySelectorAll('#stPleUnitSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.pleUnit = b.getAttribute('data-pleu'); document.querySelectorAll('#stPleUnitSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderPartLife(); }));

    // Fleet Consumption controls
    document.querySelectorAll('#stFcSubSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.fcSubMode = b.getAttribute('data-fcsub'); document.querySelectorAll('#stFcSubSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderFleetConsumption(); }));
    document.getElementById('btnStFcTableToggle')?.addEventListener('click', () => { st.fcShowTable = !st.fcShowTable; renderFleetConsumption(); });
    document.getElementById('btnStFcOpenDrawer')?.addEventListener('click', () => openSlabDrawer(st.equipment, st.fcSelectedMc, 'SLAB 4'));
    document.getElementById('stFcCompSlab')?.addEventListener('change', (e) => { st.fcCompSlab = e.target.value; renderFleetConsumption(); });
    document.querySelectorAll('#stFcBmUnitSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.fcBmUnit = b.getAttribute('data-fcbmu'); document.querySelectorAll('#stFcBmUnitSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderFleetConsumption(); }));
    document.getElementById('stFcBmSearch')?.addEventListener('input', (e) => { st.fcBmSearch = e.target.value; renderFleetConsumption(); });
    document.getElementById('btnStDrawerClose')?.addEventListener('click', closeSlabDrawer);
    document.getElementById('stDrawerBackdrop')?.addEventListener('click', closeSlabDrawer);

    // ABP Planner controls
    document.getElementById('stAbpHorizon')?.addEventListener('change', (e) => { st.abpHorizon = e.target.value; renderAbpPlanner(); });
    document.getElementById('stAbpModel')?.addEventListener('change', (e) => { st.abpModel = e.target.value; renderAbpPlanner(); });
    document.querySelectorAll('#stAbpRightSeg .st-seg-btn').forEach(b => b.addEventListener('click', () => { st.abpRightMode = b.getAttribute('data-abpr'); document.querySelectorAll('#stAbpRightSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === b)); renderAbpPlanner(); }));
    document.getElementById('stAbpProcCat')?.addEventListener('change', (e) => { st.abpProcCat = e.target.value; renderAbpPlanner(); });
    document.getElementById('stAbpProcDrv')?.addEventListener('change', (e) => { st.abpProcDrv = e.target.value; renderAbpPlanner(); });
    document.getElementById('stAbpProcSearch')?.addEventListener('input', (e) => { st.abpProcSearch = e.target.value.trim(); renderAbpPlanner(); });

    document.getElementById('btnStAiPlan')?.addEventListener('click', () => openStudioModal({ type: 'aiplan' }));
    document.getElementById('btnStHistory')?.addEventListener('click', () => openStudioModal({ type: 'history', tab: 'history', cat: 'cap_fmc', mode: 'year' }));
    document.getElementById('btnStWhatIf')?.addEventListener('click', () => openStudioModal({ type: 'whatif' }));
    document.getElementById('stAbpPaceBadge')?.addEventListener('click', () => openStudioModal({ type: 'whatif' }));

    const doExcel = () => {
      const r = st.abpLastRes || getAbpResult();
      if (r && window.KIM_ABP_FORECAST?.exportWorkbookForScope) {
        window.KIM_ABP_FORECAST.exportWorkbookForScope(r, st.equipment === 'ALL' ? 'Full_KIM_Fleet' : st.equipment, st.abpAiPlanText);
      }
    };
    document.getElementById('btnStExportExcel')?.addEventListener('click', doExcel);
    document.getElementById('btnSideQuickExcel')?.addEventListener('click', doExcel);

    // Modal backdrop & Esc
    document.getElementById('stModalBackdrop')?.addEventListener('click', (e) => { if (e.target.id === 'stModalBackdrop') closeStudioModal(); });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeStudioModal(); closeSlabDrawer(); }
      else if (e.altKey && e.key === 'ArrowLeft' && st.mIdx > 0) { e.preventDefault(); st.mIdx--; renderStudioModal(st.mStack[st.mIdx]); }
      else if (e.altKey && e.key === 'ArrowRight' && st.mIdx < st.mStack.length - 1) { e.preventDefault(); st.mIdx++; renderStudioModal(st.mStack[st.mIdx]); }
    });

    // AI Chat & Voice
    document.getElementById('btnStAiNew')?.addEventListener('click', () => createAiSession(true));
    document.getElementById('btnStSend')?.addEventListener('click', () => sendAiMessage(document.getElementById('stAiInput')?.value));
    document.getElementById('stAiInput')?.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAiMessage(e.target.value); } });
    document.getElementById('btnStMic')?.addEventListener('click', toggleVoiceMic);
    document.getElementById('stVoiceLang')?.addEventListener('change', (e) => { st.voice.lang = e.target.value; });
    document.getElementById('btnStAutoSpeak')?.addEventListener('click', (e) => {
      st.voice.autoSpeak = !st.voice.autoSpeak;
      e.currentTarget.innerHTML = st.voice.autoSpeak ? '<i class="fa-solid fa-volume-high"></i> <span>Voice On</span>' : '<i class="fa-solid fa-volume-xmark"></i> <span>Voice Off</span>';
    });
  }

  // Clean Read-Only + Modal Navigation Bridge for Modular Studio Views (Whiteboard)
  window.__KIM_STUDIO_BRIDGE = {
    DATA,
    EQ_ORDER,
    EQ_SHORT,
    state: st,
    esc,
    slabNum,
    yearNum,
    fmtNum,
    fmtCur,
    getScopedFleet,
    getScopedData,
    getAbpResult,
    openStudioModal,
    openPartLifeFor,
    openSlabDrawer,
    switchView,
    setEquipmentFilter: (eq) => { st.equipment = st.equipment === eq ? 'ALL' : eq; st.mc = 'ALL'; renderFilterBar(); renderActiveView(); },
    setAbpHorizon: (h) => { st.abpHorizon = h; const el = document.getElementById('stAbpHorizon'); if (el) el.value = h; if (st.view === 'whiteboard') window.KIM_STUDIO_WHITEBOARD?.render(); else renderAbpPlanner(); },
    exportAbpExcel: () => {
      const r = st.abpLastRes || getAbpResult();
      if (r && window.KIM_ABP_FORECAST?.exportWorkbookForScope) {
        window.KIM_ABP_FORECAST.exportWorkbookForScope(r, st.equipment === 'ALL' ? 'Full_KIM_Fleet' : st.equipment, st.abpAiPlanText);
      }
    }
  };

  window.addEventListener('DOMContentLoaded', () => {
    loadAiSessions();
    bindEvents();
    renderFilterBar();
    renderOverview();
    // Pre-populate ABP badge count
    const abpRes = getAbpResult();
    if (abpRes) {
      st.abpLastRes = abpRes;
      const b = document.getElementById('navCntAbp');
      if (b) b.textContent = abpRes.procSummary.allOrderNowCount;
    }
  });
})();
