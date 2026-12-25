// ============================================================================
// KIM CAP STUDIO — VISUAL RELATIONAL DATA WHITEBOARD
// Infinite draggable, pannable, zoomable database-style knowledge canvas
// connecting CAP Fund -> CAP Consumption -> Total Spend -> Slab & Machine
// Breakdowns -> Slab Materials -> Part Life -> Historical Match -> ABP & VMI.
// ============================================================================

(function () {
  const DEFAULT_LAYOUT = {
    'fleet-register':   { x: 40,   y: 40,  w: 340, tone: 'green',  group: 'budget' },
    'cap-fund':         { x: 40,   y: 410, w: 340, tone: 'green',  group: 'budget' },
    'recon-hub':        { x: 455,  y: 40,  w: 380, tone: 'blue',   group: 'spend'  },
    'total-spend':      { x: 455,  y: 455, w: 380, tone: 'blue',   group: 'spend'  },
    'slab-breakdown':   { x: 910,  y: 40,   w: 400, tone: 'blue',   group: 'spend'  },
    'subcat-materials': { x: 910,  y: 445,  w: 400, tone: 'amber',  group: 'life'   },
    'fleet-machine':    { x: 910,  y: 995,  w: 400, tone: 'blue',   group: 'spend'  },
    'part-life':        { x: 1385, y: 40,   w: 420, tone: 'amber',  group: 'life'   },
    'hist-match':       { x: 1385, y: 560,  w: 420, tone: 'green',  group: 'abp'    },
    'abp-year':         { x: 1880, y: 40,   w: 420, tone: 'violet', group: 'abp'    },
    'abp-slab':         { x: 1880, y: 525,  w: 420, tone: 'violet', group: 'abp'    },
    'abp-vmi':          { x: 1880, y: 995,  w: 420, tone: 'violet', group: 'abp'    }
  };

  const EDGES = [
    { from: 'fleet-register',   to: 'cap-fund',         label: '1:N Units',     color: '#10B981' },
    { from: 'fleet-register',   to: 'recon-hub',        label: 'Fleet Scope',   color: '#10B981' },
    { from: 'cap-fund',         to: 'recon-hub',        label: 'CAP Fund',      color: '#10B981' },
    { from: 'recon-hub',        to: 'total-spend',      label: 'FMC Share',     color: '#0A84FF' },
    { from: 'recon-hub',        to: 'slab-breakdown',   label: 'Slab Split',    color: '#0A84FF' },
    { from: 'total-spend',      to: 'slab-breakdown',   label: 'CAP/NC/GET',    color: '#0A84FF' },
    { from: 'total-spend',      to: 'subcat-materials', label: '8,409 POs',     color: '#F59E0B' },
    { from: 'total-spend',      to: 'fleet-machine',    label: 'Unit Spend',    color: '#0A84FF' },
    { from: 'slab-breakdown',   to: 'subcat-materials', label: 'Linked Slab',   color: '#F59E0B' },
    { from: 'subcat-materials', to: 'part-life',        label: 'UMC → Life',    color: '#F59E0B' },
    { from: 'fleet-machine',    to: 'part-life',        label: 'M/C Life',      color: '#F59E0B' },
    { from: 'recon-hub',        to: 'hist-match',       label: 'Backtest',      color: '#10B981' },
    { from: 'part-life',        to: 'abp-year',         label: 'Pillar 1: HMR', color: '#8B5CF6' },
    { from: 'hist-match',       to: 'abp-year',         label: '99.5% Calib.',  color: '#10B981' },
    { from: 'abp-year',         to: 'abp-slab',         label: 'Next Slabs',    color: '#8B5CF6' },
    { from: 'abp-slab',         to: 'abp-vmi',          label: 'BOM → VMI',     color: '#8B5CF6' },
    { from: 'part-life',        to: 'abp-vmi',          label: 'Due Cycles',    color: '#F59E0B' }
  ];

  const wb = {
    inited: false,
    positions: {},
    scale: 0.76,
    tx: 22,
    ty: 18,
    selectedNode: null,
    selectedSlab: null,
    selectedMat: null,
    lifeTab: 'mc',      // 'mc' | 'slab' | 'fleet'
    lifeUnit: 'hmr',    // 'hmr' | 'days'
    vmiFilter: 'ALL',   // 'ALL' | 'ORDER NOW' | 'VERIFY STOCK' | 'IN STOCK'
    charts: {},
    panning: false,
    panStart: null,
    dragging: null,
    rafEdge: null
  };

  function B() {
    return window.__KIM_STUDIO_BRIDGE;
  }

  function destroyWbCharts() {
    Object.keys(wb.charts).forEach(k => {
      try { wb.charts[k].destroy(); } catch (_) {}
      delete wb.charts[k];
    });
  }

  function resetPositions() {
    wb.positions = {};
    Object.entries(DEFAULT_LAYOUT).forEach(([id, cfg]) => {
      wb.positions[id] = { x: cfg.x, y: cfg.y, w: cfg.w };
    });
  }

  function applyTransform(animate = false) {
    const world = document.getElementById('wbWorld');
    if (!world) return;
    world.style.transition = animate ? 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    world.style.transform = `translate(${wb.tx}px, ${wb.ty}px) scale(${wb.scale})`;
    const zEl = document.getElementById('wbZoomPct');
    if (zEl) zEl.textContent = `${Math.round(wb.scale * 100)}%`;
  }

  function fitToNodes(nodeIds = null, animate = true) {
    const vp = document.getElementById('wbViewport');
    if (!vp) return;
    const ids = nodeIds && nodeIds.length ? nodeIds : Object.keys(DEFAULT_LAYOUT);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach(id => {
      const p = wb.positions[id] || DEFAULT_LAYOUT[id];
      const el = document.querySelector(`.wb-node[data-wbid="${id}"]`);
      const w = el ? el.offsetWidth : p.w;
      const h = el ? el.offsetHeight : 360;
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + w);
      maxY = Math.max(maxY, p.y + h);
    });
    if (!isFinite(minX)) return;
    const pad = 42;
    const vw = vp.clientWidth || 1100;
    const vh = vp.clientHeight || 620;
    const bw = Math.max(300, (maxX - minX) + pad * 2);
    const bh = Math.max(300, (maxY - minY) + pad * 2);
    const nextScale = Math.max(0.28, Math.min(1.02, Math.min(vw / bw, vh / bh)));
    wb.scale = nextScale;
    wb.tx = Math.round((vw - (maxX - minX) * nextScale) / 2 - minX * nextScale);
    wb.ty = Math.round((vh - (maxY - minY) * nextScale) / 2 - minY * nextScale);
    applyTransform(animate);
  }

  function scheduleEdgeDraw() {
    if (wb.rafEdge) return;
    wb.rafEdge = requestAnimationFrame(() => {
      wb.rafEdge = null;
      drawEdges();
    });
  }

  function getConnectedSet(nodeId) {
    if (!nodeId) return null;
    const set = new Set([nodeId]);
    EDGES.forEach(e => {
      if (e.from === nodeId) set.add(e.to);
      if (e.to === nodeId) set.add(e.from);
    });
    return set;
  }

  function updateNodeSelectionStyles() {
    const conn = getConnectedSet(wb.selectedNode);
    document.querySelectorAll('.wb-node').forEach(el => {
      const id = el.getAttribute('data-wbid');
      el.classList.toggle('is-selected', Boolean(wb.selectedNode && id === wb.selectedNode));
      el.classList.toggle('is-connected', Boolean(conn && id !== wb.selectedNode && conn.has(id)));
      el.classList.toggle('is-dimmed', Boolean(conn && !conn.has(id)));
    });
    drawEdges();
  }

  function drawEdges() {
    const svg = document.getElementById('wbEdgesSvg');
    if (!svg) return;
    const sel = wb.selectedNode;

    // Build arrowhead markers once per color
    const colors = Array.from(new Set(EDGES.map(e => e.color)));
    const defs = `<defs>${colors.map(c => {
      const id = 'wbArr_' + c.replace('#', '');
      return `<marker id="${id}" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth"><path d="M 0 1 L 7 4 L 0 7 z" fill="${c}" /></marker>`;
    }).join('')}</defs>`;

    const items = EDGES.map(e => {
      const fromEl = document.querySelector(`.wb-node[data-wbid="${e.from}"]`);
      const toEl = document.querySelector(`.wb-node[data-wbid="${e.to}"]`);
      const fp = wb.positions[e.from];
      const tp = wb.positions[e.to];
      if (!fp || !tp) return '';
      const fw = fromEl ? fromEl.offsetWidth : fp.w;
      const fh = fromEl ? fromEl.offsetHeight : 340;
      const tw = toEl ? toEl.offsetWidth : tp.w;
      const th = toEl ? toEl.offsetHeight : 340;

      // Connect right-center to left-center (or bottom-to-top if vertically stacked in same column!)
      const sameCol = Math.abs(fp.x - tp.x) < 120;
      let x1, y1, x2, y2, dPath, mx, my;
      if (sameCol) {
        x1 = fp.x + fw / 2;
        y1 = fp.y < tp.y ? fp.y + fh : fp.y;
        x2 = tp.x + tw / 2;
        y2 = fp.y < tp.y ? tp.y : tp.y + th;
        const dy = Math.max(40, Math.abs(y2 - y1) * 0.45);
        const dir = fp.y < tp.y ? 1 : -1;
        dPath = `M ${x1} ${y1} C ${x1} ${y1 + dy * dir}, ${x2} ${y2 - dy * dir}, ${x2} ${y2}`;
        mx = (x1 + x2) / 2;
        my = (y1 + y2) / 2;
      } else {
        const goRight = (tp.x + tw / 2) >= (fp.x + fw / 2);
        x1 = goRight ? (fp.x + fw) : fp.x;
        y1 = fp.y + Math.min(fh * 0.46, 170);
        x2 = goRight ? tp.x : (tp.x + tw);
        y2 = tp.y + Math.min(th * 0.46, 170);
        const dx = Math.max(55, Math.abs(x2 - x1) * 0.42);
        const c1x = goRight ? x1 + dx : x1 - dx;
        const c2x = goRight ? x2 - dx : x2 + dx;
        dPath = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
        // Cubic Bezier midpoint at t=0.5
        mx = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
        my = 0.5 * y1 + 0.5 * y2;
      }

      const isActive = Boolean(sel && (e.from === sel || e.to === sel));
      const isDim = Boolean(sel && !isActive);
      const cls = `wb-edge-path${isActive ? ' active' : ''}${isDim ? ' dimmed' : ''}`;
      const mk = `url(#wbArr_${e.color.replace('#', '')})`;
      const lblW = Math.max(54, e.label.length * 6.3 + 14);

      return `
        <g>
          <path d="${dPath}" stroke="${e.color}" class="${cls}" marker-end="${mk}" />
          <g style="opacity:${isDim ? 0.16 : 0.96};">
            <rect x="${mx - lblW / 2}" y="${my - 9.5}" width="${lblW}" height="19" class="wb-edge-label-bg" />
            <text x="${mx}" y="${my}" class="wb-edge-label-txt">${e.label}</text>
          </g>
        </g>`;
    }).join('');

    svg.innerHTML = defs + items;
  }

  // ==================== BUILD ALL 12 LIVE DATABASE NODES ====================
  function render() {
    const b = B();
    if (!b) return;
    if (!wb.inited) initControls();
    if (!Object.keys(wb.positions).length) resetPositions();

    destroyWbCharts();
    const layer = document.getElementById('wbNodesLayer');
    if (!layer) return;

    const d = b.getScopedData();
    const res = b.getAbpResult();
    const esc = b.esc;
    const fmtCur = b.fmtCur;
    const fmtNum = b.fmtNum;

    // 1. Pre-compute slab breakdown & auto-select active slab
    const bySl = {};
    d.yw.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!bySl[r.slab]) bySl[r.slab] = { key: r.slab, fund: 0, fmc: 0, nonCap: 0, get: 0, hrs: 0 };
      bySl[r.slab].fund += Number(r.cap_value) || 0;
      bySl[r.slab].hrs += Number(r.run_hrs) || 0;
    });
    d.cc.forEach(r => {
      if (!r.slab || r.slab === 'Unassigned') return;
      if (!bySl[r.slab]) bySl[r.slab] = { key: r.slab, fund: 0, fmc: 0, nonCap: 0, get: 0, hrs: 0 };
      const v = Number(r.total_consumption) || 0;
      if (r.category === 'Cap Consumption') bySl[r.slab].fmc += v;
      else if (r.category === 'GET') bySl[r.slab].get += v;
      else bySl[r.slab].nonCap += v;
    });
    const slRows = Object.values(bySl).sort((a, b2) => b.slabNum(a.key) - b.slabNum(b2.key));
    if (!wb.selectedSlab || !bySl[wb.selectedSlab]) {
      const peak = [...slRows].sort((a, b2) => (b2.fmc + b2.nonCap + b2.get) - (a.fmc + a.nonCap + a.get))[0];
      wb.selectedSlab = peak ? peak.key : (slRows[0]?.key || 'SLAB 4');
    }

    // 2. Materials inside selected slab
    const slabLines = d.cc.filter(r => r.slab === wb.selectedSlab);
    const scMap = {};
    const matMap = {};
    const mlByMat = {};
    (b.DATA.materialLife || []).forEach(m => { mlByMat[m.material] = m; });
    slabLines.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      scMap[sc] = (scMap[sc] || 0) + (Number(r.total_consumption) || 0);
      const k = r.material || 'UNKNOWN';
      if (!matMap[k]) matMap[k] = { mat: k, umc: r.umc_no || '', desc: r.description || k, sc, qty: 0, spend: 0 };
      if (!matMap[k].umc && r.umc_no) matMap[k].umc = r.umc_no;
      matMap[k].qty += Number(r.qty) || 0;
      matMap[k].spend += Number(r.total_consumption) || 0;
    });
    const scList = Object.entries(scMap).sort((a, b2) => b2[1] - a[1]);
    const slabMats = Object.values(matMap).sort((a, b2) => b2.spend - a.spend);

    // 3. Tracked Part Life list & active part
    const trackedList = (b.DATA.materialLife || [])
      .filter(m => (m.machines || []).some(x => d.mcSet.has(x.mc)) && (Number(m.avg_life_hmr) || 0) > 0)
      .sort((a, b2) => ((b2.life_basis === 'Exact HMR' ? 1 : 0) - (a.life_basis === 'Exact HMR' ? 1 : 0)) || ((b2.total_spend || 0) - (a.total_spend || 0)));
    if (!wb.selectedMat || !mlByMat[wb.selectedMat]) {
      const firstTrackedInSlab = slabMats.find(x => mlByMat[x.mat]?.avg_life_hmr > 0);
      wb.selectedMat = firstTrackedInSlab?.mat || trackedList[0]?.material || null;
    }
    const activeLifeItem = mlByMat[wb.selectedMat] || trackedList[0] || null;

    // 4. Equipment & Unit aggregates
    const eqMap = {};
    d.fleet.forEach(u => { if (!eqMap[u.equipment]) eqMap[u.equipment] = { eq: u.equipment, units: 0, fund: 0, fmc: 0 }; eqMap[u.equipment].units += 1; });
    d.yw.forEach(r => { if (eqMap[r.equipment]) eqMap[r.equipment].fund += Number(r.cap_value) || 0; });
    d.cc.forEach(r => { if (eqMap[r.equipment] && r.category === 'Cap Consumption') eqMap[r.equipment].fmc += Number(r.total_consumption) || 0; });
    const eqList = Object.values(eqMap).sort((a, b2) => b2.fund - a.fund);

    const unitRows = d.fleet.map(u => {
      const fund = d.yw.filter(r => r.mc === u.mc).reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
      const fmc = d.cc.filter(r => r.mc === u.mc && r.category === 'Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
      return { u, fund, fmc, net: fund - fmc };
    }).sort((a, b2) => b2.fmc - a.fmc);

    const oldCnt = d.fleet.filter(u => u.fleet_cohort !== 'New Fleet').length;
    const newCnt = d.fleet.filter(u => u.fleet_cohort === 'New Fleet').length;
    const totalParity = d.yw.reduce((s, r) => s + (Number(r.parity) || 0), 0);
    const fmcPct = d.total > 0 ? ((d.fmc / d.total) * 100).toFixed(1) : '0.0';
    const ncPct = d.total > 0 ? ((d.nonCap / d.total) * 100).toFixed(1) : '0.0';
    const getPct = d.total > 0 ? ((d.get / d.total) * 100).toFixed(1) : '0.0';

    // Helper to build a floating node shell
    const nodeShell = (id, dbTag, title, sub, bodyHtml, headBtnHtml = '') => {
      const cfg = DEFAULT_LAYOUT[id];
      const pos = wb.positions[id] || cfg;
      return `
        <article class="wb-node tone-${cfg.tone}" data-wbid="${id}" style="left:${pos.x}px; top:${pos.y}px; width:${pos.w}px;">
          <span class="wb-port in" aria-hidden="true"></span>
          <span class="wb-port out" aria-hidden="true"></span>
          <header class="wb-node-head" data-wbdrag="${id}">
            <div style="min-width:0;">
              <span class="wb-db-tag"><i class="fa-solid fa-database" style="font-size:8.5px;"></i> ${dbTag}</span>
              <h3 class="wb-node-title">${title}</h3>
              ${sub ? `<div class="wb-node-sub">${sub}</div>` : ''}
            </div>
            <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">${headBtnHtml}</div>
          </header>
          <div class="wb-node-body">${bodyHtml}</div>
        </article>`;
    };

    // ---- BUILD ALL 12 NODES HTML ----
    // 1. FLEET MASTER
    const n1 = nodeShell(
      'fleet-register', 'DB: FLEET_MASTER', 'Fleet Register & Cohorts',
      'Komatsu HEMM Asset Master • Khondbond Iron Mine',
      `
        <div class="wb-kpi-grid">
          <div class="wb-kpi"><span class="wb-kpi-lbl">Active Fleet</span><div class="wb-kpi-val">${d.fleet.length} Units</div><div class="wb-kpi-sub">${oldCnt} Old • ${newCnt} New</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">Cumulative SMR</span><div class="wb-kpi-val">${fmtNum(Math.round(d.runHrs))}</div><div class="wb-kpi-sub">Run Hours Logged</div></div>
        </div>
        <div class="wb-chip-bar">
          ${eqList.map(x => `<button type="button" class="wb-chip ${b.state.equipment === x.eq ? 'active' : ''}" data-wbeq="${esc(x.eq)}">${esc(b.EQ_SHORT[x.eq] || x.eq)} (${x.units})</button>`).join('')}
        </div>
        <div class="wb-schema-keys">
          <span class="wb-pk">PK mc</span><span class="wb-pk">equipment</span><span class="wb-pk">slab_step</span><span class="wb-pk">60243: Retired</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="overview" title="Open Overview">↗</button>`
    );

    // 2. CAP FUND ENGINE
    const n2 = nodeShell(
      'cap-fund', 'DB: CAP_FUND_ENGINE', 'Allocated CAP Fund',
      'Formula: Run Hrs × Contractual ₹/Hr × USD Parity',
      `
        <div class="wb-kpi-grid">
          <div class="wb-kpi"><span class="wb-kpi-lbl">Total CAP Fund</span><div class="wb-kpi-val" style="color:var(--green);">${fmtCur(d.capFund)}</div><div class="wb-kpi-sub">${fmtNum(d.yw.length)} SMR rows</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">Cumulative Parity</span><div class="wb-kpi-val">Σ ${totalParity.toFixed(1)}</div><div class="wb-kpi-sub">Old 2.09× • New 1.16×</div></div>
        </div>
        <div class="wb-chart-box sm"><canvas id="wbChartCapFund"></canvas></div>
        <div class="wb-schema-keys">
          <span class="wb-pk fk">FK mc</span><span class="wb-pk">year</span><span class="wb-pk">slab</span><span class="wb-pk">cap_value</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="analytics" title="Open Slab & Year">↗</button>`
    );

    // 3. RECONCILIATION HUB
    const n3 = nodeShell(
      'recon-hub', 'HUB: RECONCILIATION', 'CAP Fund vs. CAP Consumption',
      'Click any year point on spline to inspect historical breakdown',
      `
        <div class="wb-kpi-grid cols-3">
          <div class="wb-kpi"><span class="wb-kpi-lbl">CAP Fund</span><div class="wb-kpi-val" style="color:var(--green);">${fmtCur(d.capFund)}</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">FMC Spend</span><div class="wb-kpi-val" style="color:var(--accent);">${fmtCur(d.fmc)}</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">Net Balance</span><div class="wb-kpi-val" style="color:${d.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(d.net)}</div><div class="wb-kpi-sub">${d.utilPct.toFixed(1)}% util.</div></div>
        </div>
        <div class="wb-chart-box"><canvas id="wbChartReconSpline"></canvas></div>
        <div class="wb-schema-keys">
          <span class="wb-pk fk">FK cap_value</span><span class="wb-pk fk">FK fmc_spend</span><span class="wb-pk">net_variance</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="overview" title="Open Overview">↗</button>`
    );

    // 4. TOTAL SPEND LEDGER
    const n4 = nodeShell(
      'total-spend', 'DB: TOTAL_SPEND_LEDGER', 'Total Spend & Category Split',
      'Click CAP / Non-Cap / GET boxes to inspect machine & material BOM',
      `
        <div class="wb-kpi-grid">
          <div class="wb-kpi clickable" data-wbcat="ALL"><span class="wb-kpi-lbl">Total All Spend</span><div class="wb-kpi-val">${fmtCur(d.total)}</div><div class="wb-kpi-sub">${fmtNum(d.cc.length)} PO Lines ↗</div></div>
          <div class="wb-kpi clickable" data-wbcat="Cap Consumption"><span class="wb-kpi-lbl">CAP (FMC)</span><div class="wb-kpi-val" style="color:var(--accent);">${fmtCur(d.fmc)}</div><div class="wb-kpi-sub">${fmcPct}% share ↗</div></div>
          <div class="wb-kpi clickable" data-wbcat="NON-Cap Consumption"><span class="wb-kpi-lbl">Non-Cap</span><div class="wb-kpi-val" style="color:var(--amber);">${fmtCur(d.nonCap)}</div><div class="wb-kpi-sub">${ncPct}% share ↗</div></div>
          <div class="wb-kpi clickable" data-wbcat="GET"><span class="wb-kpi-lbl">GET Spend</span><div class="wb-kpi-val" style="color:var(--coral);">${fmtCur(d.get)}</div><div class="wb-kpi-sub">${getPct}% share ↗</div></div>
        </div>
        <div class="wb-chart-box sm"><canvas id="wbChartSpendCat"></canvas></div>
        <div class="wb-schema-keys">
          <span class="wb-pk">PK po_line</span><span class="wb-pk fk">FK slab</span><span class="wb-pk fk">FK material</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="fleet-consumption" title="Open Fleet Consumption">↗</button>`
    );

    // 5. SLAB CONSUMPTION NODE
    const n5 = nodeShell(
      'slab-breakdown', 'DB: SLAB_CONSUMPTION', 'Slab-Wise CAP, Non-Cap & GET',
      'Click any slab chip or bar to update linked Materials & Sub-Cat node',
      `
        <div class="wb-chip-bar">
          ${slRows.map(r => `<button type="button" class="wb-chip ${wb.selectedSlab === r.key ? 'active' : ''}" data-wbslab="${esc(r.key)}">${esc(r.key)}</button>`).join('')}
        </div>
        <div class="wb-chart-box"><canvas id="wbChartSlabStack"></canvas></div>
        <div class="wb-schema-keys">
          <span class="wb-pk">PK slab</span><span class="wb-pk">Active: ${esc(wb.selectedSlab)}</span><span class="wb-pk fk">→ SLAB_MATERIALS</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" id="btnWbOpenSlabDr" title="Open Slab Drawer">Drawer</button>`
    );

    // 6. SLAB MATERIALS & SUB-CATEGORY NODE (DYNAMICALLY LINKED TO SELECTED SLAB!)
    const n6 = nodeShell(
      'subcat-materials', `DB: SLAB_MATERIALS [${esc(wb.selectedSlab)}]`, `Materials Used in ${esc(wb.selectedSlab)}`,
      'Click any material row to trace its Part Life Analysis →',
      `
        <div class="wb-chart-box sm"><canvas id="wbChartSubCat"></canvas></div>
        <div class="wb-mini-table-wrap">
          <table class="wb-mini-table">
            <thead><tr><th>Part / SAP UMC</th><th>Sub-Cat</th><th class="num">Qty</th><th class="num">Spend</th></tr></thead>
            <tbody>
              ${slabMats.slice(0, 18).map(m => `
                <tr class="clickable ${wb.selectedMat === m.mat ? 'selected-row' : ''}" data-wbmat="${esc(m.mat)}">
                  <td><strong style="color:var(--accent);">${esc(m.mat)}</strong>${m.umc ? `<div style="font-size:9.5px;color:var(--green);">${esc(m.umc)}</div>` : ''}</td>
                  <td style="font-size:10px;color:var(--ink-secondary);">${esc(m.sc.split(' ')[0])}</td>
                  <td class="num">${fmtNum(m.qty)}</td>
                  <td class="num"><strong>${fmtCur(m.spend)}</strong></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        <div class="wb-schema-keys">
          <span class="wb-pk fk">FK slab=${esc(wb.selectedSlab)}</span><span class="wb-pk">${slabMats.length} parts</span><span class="wb-pk fk">→ PART_LIFE</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="analytics" title="Open Slab & Year">↗</button>`
    );

    // 7. FLEET & MACHINE MATRIX NODE
    const n7 = nodeShell(
      'fleet-machine', 'DB: MACHINE_MATRIX', 'Fleet & Machine-Wise Comparison',
      'Click any machine row to inspect its ABP & exact spare BOM',
      `
        <div class="wb-chart-box sm"><canvas id="wbChartMcComp"></canvas></div>
        <div class="wb-mini-table-wrap">
          <table class="wb-mini-table">
            <thead><tr><th>M/C &amp; Fleet</th><th class="num">Fund</th><th class="num">FMC</th><th class="num">Net</th></tr></thead>
            <tbody>
              ${unitRows.slice(0, 16).map(x => `
                <tr class="clickable" data-wbmc="${esc(x.u.mc)}">
                  <td><strong>${esc(x.u.mc)}</strong> <span style="color:var(--ink-muted);font-size:10px;">${esc(b.EQ_SHORT[x.u.equipment] || x.u.equipment)}</span></td>
                  <td class="num" style="color:var(--green);">${fmtCur(x.fund)}</td>
                  <td class="num" style="color:var(--accent);">${fmtCur(x.fmc)}</td>
                  <td class="num" style="color:${x.net >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700;">${fmtCur(x.net)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="fleet-consumption" title="Open Fleet Consumption">↗</button>`
    );

    // 8. PART LIFE ANALYSIS NODE (DYNAMICALLY LINKED TO SELECTED MATERIAL!)
    const isHmr = wb.lifeUnit === 'hmr';
    const uLbl = isHmr ? 'hrs' : 'days';
    let plHigh = 0, plAvg = 0, plLow = 0, plMcs = [];
    if (activeLifeItem) {
      plMcs = (activeLifeItem.machines || []).filter(x => d.mcSet.has(x.mc)).map(x => {
        const h = Number(x.mc_avg_hmr ?? x.avg_life_hmr) || 0;
        const dy = Number(x.mc_avg_days ?? x.avg_life_days) || (h > 0 && x.daily_hrs > 0 ? h / x.daily_hrs : 0);
        return { ...x, val: Math.round(isHmr ? h : dy) };
      }).filter(x => x.val > 0).sort((a, b2) => b2.val - a.val);
      const vals = plMcs.map(x => x.val);
      plHigh = vals.length ? Math.max(...vals) : Math.round(isHmr ? (activeLifeItem.max_life_hmr || activeLifeItem.avg_life_hmr || 0) : (activeLifeItem.avg_life_days || 0));
      plLow = vals.length ? Math.min(...vals) : Math.round(isHmr ? (activeLifeItem.min_life_hmr || activeLifeItem.avg_life_hmr || 0) : (activeLifeItem.avg_life_days || 0));
      plAvg = vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : Math.round(isHmr ? (activeLifeItem.avg_life_hmr || 0) : (activeLifeItem.avg_life_days || 0));
    }

    const n8 = nodeShell(
      'part-life', 'DB: PART_LIFE_ENGINE',
      activeLifeItem ? `Part Life: ${esc(activeLifeItem.material)}` : 'Part Life Analysis',
      activeLifeItem ? `${activeLifeItem.umc_no ? `UMC ${esc(activeLifeItem.umc_no)} • ` : ''}${esc((activeLifeItem.description || '').slice(0, 42))}` : 'Select a tracked material',
      `
        <div style="display:flex;gap:6px;align-items:center;">
          <select id="wbLifeMatSel" class="st-select" style="flex:1;height:28px;font-size:11px;">
            ${trackedList.slice(0, 80).map(m => `<option value="${esc(m.material)}" ${m.material === wb.selectedMat ? 'selected' : ''}>${esc(m.material)}${m.umc_no ? ` (${m.umc_no})` : ''}</option>`).join('')}
          </select>
          <div class="st-seg" id="wbLifeUnitSeg">
            <button type="button" class="st-seg-btn ${isHmr ? 'active' : ''}" data-wblu="hmr" style="padding:3px 7px;font-size:10px;">HMR</button>
            <button type="button" class="st-seg-btn ${!isHmr ? 'active' : ''}" data-wblu="days" style="padding:3px 7px;font-size:10px;">Days</button>
          </div>
        </div>
        <div class="wb-kpi-grid cols-3">
          <div class="wb-kpi"><span class="wb-kpi-lbl">Highest</span><div class="wb-kpi-val" style="color:var(--green);">${plHigh ? `${fmtNum(plHigh)} ${uLbl}` : '—'}</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">Fleet Avg</span><div class="wb-kpi-val" style="color:var(--accent);">${plAvg ? `${fmtNum(plAvg)} ${uLbl}` : '—'}</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">Lowest</span><div class="wb-kpi-val" style="color:var(--coral);">${plLow ? `${fmtNum(plLow)} ${uLbl}` : '—'}</div></div>
        </div>
        <div class="wb-chip-bar" id="wbLifeTabBar">
          <button type="button" class="wb-chip ${wb.lifeTab === 'mc' ? 'active' : ''}" data-wblt="mc">Machine-wise</button>
          <button type="button" class="wb-chip ${wb.lifeTab === 'slab' ? 'active' : ''}" data-wblt="slab">Slab-wise</button>
          <button type="button" class="wb-chip ${wb.lifeTab === 'fleet' ? 'active' : ''}" data-wblt="fleet">Fleet Benchmark</button>
        </div>
        <div class="wb-chart-box"><canvas id="wbChartPartLife"></canvas></div>
        <div class="wb-schema-keys">
          <span class="wb-pk">448 Tracked</span><span class="wb-pk">VMI: ${activeLifeItem?.vmi_avail != null ? fmtNum(activeLifeItem.vmi_avail) : 'Unmapped'}</span><span class="wb-pk fk">→ ABP_ENGINE</span>
        </div>`,
      `<button type="button" class="st-mnav-btn" id="btnWbOpenPartLife" title="Open full Part Life Explorer">Full View ↗</button>`
    );

    // 9. HISTORICAL ENGINE MATCH NODE
    const n9 = nodeShell(
      'hist-match', 'AUDIT: ENGINE_BACKTEST', 'Historical Actuals vs. Engine Match',
      'Validated across CAP Fund, FMC, Non-Cap & GET (Y1–Y12)',
      res ? `
        <div class="wb-chip-bar">
          <span class="st-badge green">Fund ${res.overallFundMatchPct.toFixed(1)}%</span>
          <span class="st-badge blue">FMC ${res.overallSpendMatchPct.toFixed(1)}%</span>
          <span class="st-badge amber">NC ${res.overallNonCapMatchPct.toFixed(0)}%</span>
          <span class="st-badge red">GET ${res.overallGetMatchPct.toFixed(0)}%</span>
        </div>
        <div class="wb-chart-box"><canvas id="wbChartHistMatch"></canvas></div>
        <div class="wb-schema-keys">
          <span class="wb-pk">All Match: ${res.overallTotalMatchPct.toFixed(2)}%</span><span class="wb-pk fk">→ NEXT_YEAR_ABP</span>
        </div>` : `<div style="font-size:12px;color:var(--ink-muted);">Engine unavailable</div>`,
      `<button type="button" class="st-mnav-btn" id="btnWbOpenHist" title="Open full scrollable 8-col History & Assumptions">8-Col Table ↗</button>`
    );

    // 10. NEXT YEAR ABP PLANNER NODE
    const curHor = b.state.abpHorizon || '12m_abp';
    const n10 = nodeShell(
      'abp-year', 'PLAN: NEXT_YEAR_ABP', 'Next Year ABP & Budget Plan',
      'Click any KPI or chart bar for complete machine & BOM breakdown',
      res ? `
        <div class="wb-chip-bar" id="wbAbpHorBar">
          <button type="button" class="wb-chip ${curHor === '12m_abp' ? 'active' : ''}" data-wbhor="12m_abp">12M ABP</button>
          <button type="button" class="wb-chip ${curHor === 'next_slab' ? 'active' : ''}" data-wbhor="next_slab">Next Slab</button>
          <button type="button" class="wb-chip ${curHor === '6m_h1' ? 'active' : ''}" data-wbhor="6m_h1">6M H1</button>
          <button type="button" class="wb-chip" id="btnWbWhatIf" style="margin-left:auto;">What-If</button>
          <button type="button" class="wb-chip" id="btnWbAiPlan">AI Plan</button>
          <button type="button" class="wb-chip" id="btnWbExcel" style="color:var(--green);border-color:#A7F3D0;">.xlsx</button>
        </div>
        <div class="wb-kpi-grid">
          <div class="wb-kpi clickable" data-wbabpkpi="fund"><span class="wb-kpi-lbl">ABP CAP Fund</span><div class="wb-kpi-val" style="color:var(--green);">${fmtCur(res.abpTotals.fund)}</div><div class="wb-kpi-sub">${fmtNum(Math.round(res.abpTotals.hrs))} hrs ↗</div></div>
          <div class="wb-kpi clickable" data-wbabpkpi="fmc"><span class="wb-kpi-lbl">Pred. BOM FMC</span><div class="wb-kpi-val" style="color:var(--accent);">${fmtCur(res.abpTotals.fmc)}</div><div class="wb-kpi-sub">${res.abpTotals.fund > 0 ? ((res.abpTotals.fmc / res.abpTotals.fund) * 100).toFixed(1) : '0'}% util. ↗</div></div>
          <div class="wb-kpi clickable" data-wbabpkpi="ncget"><span class="wb-kpi-lbl">Non-Cap &amp; GET</span><div class="wb-kpi-val">${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}</div><div class="wb-kpi-sub">NC ${fmtCur(res.abpTotals.nonCap)} • GET ${fmtCur(res.abpTotals.get)} ↗</div></div>
          <div class="wb-kpi clickable" data-wbabpkpi="net"><span class="wb-kpi-lbl">Projected Net CAP</span><div class="wb-kpi-val" style="color:${res.abpTotals.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(res.abpTotals.net)}</div><div class="wb-kpi-sub">${res.abpTotals.net >= 0 ? 'Surplus' : 'Overrun'} ↗</div></div>
        </div>
        <div class="wb-chart-box sm"><canvas id="wbChartAbpYr"></canvas></div>` : '',
      `<button type="button" class="st-mnav-btn" data-wbnav="abp" title="Open full ABP Planner Tab">ABP Tab ↗</button>`
    );

    // 11. UPCOMING SLABS & MACHINES NODE
    const n11 = nodeShell(
      'abp-slab', 'PLAN: UPCOMING_SLABS', 'Upcoming Slab Trend & Machines',
      'Click any slab bar or machine row for exact spare BOM',
      res ? `
        <div class="wb-chart-box sm"><canvas id="wbChartAbpSl"></canvas></div>
        <div class="wb-mini-table-wrap">
          <table class="wb-mini-table">
            <thead><tr><th>M/C</th><th>Slab Split</th><th class="num">Fund</th><th class="num">FMC</th><th class="num">Net</th></tr></thead>
            <tbody>
              ${res.activePlans.slice(0, 14).map(p => `
                <tr class="clickable" data-wbmc="${esc(p.u.mc)}">
                  <td><strong>${esc(p.u.mc)}</strong></td>
                  <td style="font-size:10px;color:var(--ink-secondary);">${esc(p.curSlab)} → <strong style="color:var(--accent);">${esc(p.nextSlab)}</strong></td>
                  <td class="num" style="color:var(--green);">${fmtCur(p.projFund)}</td>
                  <td class="num" style="color:var(--accent);">${fmtCur(p.projFmc)}</td>
                  <td class="num" style="color:${p.projNet >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700;">${fmtCur(p.projNet)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '',
      `<button type="button" class="st-mnav-btn" data-wbnav="abp" title="Open ABP Planner">↗</button>`
    );

    // 12. VMI PROCUREMENT & ORDER LIST NODE
    const vmiRows = res ? res.allBomItems.filter(r => wb.vmiFilter === 'ALL' || r.action === wb.vmiFilter) : [];
    const n12 = nodeShell(
      'abp-vmi', 'PROC: VMI_ORDER_LIST', 'VMI Stock & Procurement BOM',
      res ? `${fmtNum(res.procSummary.allProcCount)} planned parts • Net Order ${fmtCur(res.procSummary.allNetOrderCost)}` : '',
      res ? `
        <div class="wb-chip-bar" id="wbVmiFilterBar">
          <button type="button" class="wb-chip ${wb.vmiFilter === 'ALL' ? 'active' : ''}" data-wbvf="ALL">All (${res.actionCounts.ALL})</button>
          <button type="button" class="wb-chip ${wb.vmiFilter === 'ORDER NOW' ? 'active' : ''}" data-wbvf="ORDER NOW">ORDER NOW (${res.actionCounts['ORDER NOW']})</button>
          <button type="button" class="wb-chip ${wb.vmiFilter === 'VERIFY STOCK' ? 'active' : ''}" data-wbvf="VERIFY STOCK">Verify (${res.actionCounts['VERIFY STOCK']})</button>
          <button type="button" class="wb-chip ${wb.vmiFilter === 'IN STOCK' ? 'active' : ''}" data-wbvf="IN STOCK">In Stock (${res.actionCounts['IN STOCK']})</button>
        </div>
        <div class="wb-mini-table-wrap" style="max-height:210px;">
          <table class="wb-mini-table">
            <thead><tr><th>Part / SAP UMC</th><th class="num">HMR</th><th class="num">Qty</th><th class="num">VMI</th><th class="num">Order</th><th>Action</th></tr></thead>
            <tbody>
              ${vmiRows.slice(0, 35).map(r => `
                <tr class="clickable" data-wbabpmat="${esc(r.material)}">
                  <td><strong style="color:var(--accent);">${esc(r.material)}</strong>${r.umcNo ? `<div style="font-size:9.5px;color:var(--green);">${esc(r.umcNo)}</div>` : ''}</td>
                  <td class="num">${r.avgHmr > 0 ? `${fmtNum(Math.round(r.avgHmr))}h` : '—'}</td>
                  <td class="num"><strong>${fmtNum(r.plannedQty)}</strong></td>
                  <td class="num">${r.vmiAvail === null ? '—' : fmtNum(r.vmiAvail)}</td>
                  <td class="num" style="color:${r.netOrder > 0 ? 'var(--red)' : 'var(--green)'};font-weight:700;">${fmtNum(r.netOrder)}</td>
                  <td><span class="st-badge ${r.action === 'ORDER NOW' ? 'red' : (r.action === 'VERIFY STOCK' ? 'amber' : 'green')}" style="font-size:9.5px;padding:1px 6px;">${r.action === 'ORDER NOW' ? 'ORDER' : (r.action === 'VERIFY STOCK' ? 'VERIFY' : 'OK')}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>` : '',
      `<button type="button" class="st-mnav-btn" data-wbnav="abp" title="Open ABP Procurement">↗</button>`
    );

    layer.innerHTML = n1 + n2 + n3 + n4 + n5 + n6 + n7 + n8 + n9 + n10 + n11 + n12;

    // Bind node interactions & drag handles
    bindNodeEvents(layer, d, res);
    // Render all 9 live Chart.js canvases inside the nodes
    renderNodeCharts(d, res, eqList, slRows, scList, unitRows, activeLifeItem, plMcs, trackedList);
    // Draw connecting Bezier SVG edges & apply highlight (re-measure post-layout for exact ports)
    updateNodeSelectionStyles();
    applyTransform(false);
    requestAnimationFrame(() => drawEdges());
  }

  function renderNodeCharts(d, res, eqList, slRows, scList, unitRows, activeLifeItem, plMcs, trackedList) {
    if (!window.Chart) return;
    const b = B();
    const fmtCur = b.fmtCur;
    const baseScales = {
      x: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 9.5 }, color: '#64748B' } },
      y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 }, color: '#94A3B8', callback: v => fmtCur(v) } }
    };

    // Chart 1: CAP Fund Donut
    const c1 = document.getElementById('wbChartCapFund');
    if (c1) {
      wb.charts.capFund = new Chart(c1.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: eqList.map(x => b.EQ_SHORT[x.eq] || x.eq),
          datasets: [{ data: eqList.map(x => Math.round(x.fund)), backgroundColor: ['#10B981', '#0A84FF', '#F59E0B', '#8B5CF6', '#06B6D4', '#F0715E'], borderWidth: 2, borderColor: '#FFFFFF', cutout: '64%' }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'right', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.label}: ${fmtCur(c.raw)}` } } }
        }
      });
    }

    // Chart 2: Recon Spline (Year 1-12)
    const byYr = {};
    d.yw.forEach(r => { if (r.year && r.year !== 'Unassigned') { if (!byYr[r.year]) byYr[r.year] = { key: r.year, fund: 0, fmc: 0 }; byYr[r.year].fund += Number(r.cap_value) || 0; } });
    d.cc.forEach(r => { if (r.year && r.year !== 'Unassigned' && r.category === 'Cap Consumption') { if (!byYr[r.year]) byYr[r.year] = { key: r.year, fund: 0, fmc: 0 }; byYr[r.year].fmc += Number(r.total_consumption) || 0; } });
    const yrRows = Object.values(byYr).sort((a, b2) => b.yearNum(a.key) - b.yearNum(b2.key));
    const c2 = document.getElementById('wbChartReconSpline');
    if (c2) {
      wb.charts.reconSpline = new Chart(c2.getContext('2d'), {
        type: 'line',
        data: {
          labels: yrRows.map(r => r.key.replace('YEAR ', 'Y')),
          datasets: [
            { label: 'CAP Fund', data: yrRows.map(r => Math.round(r.fund)), borderColor: '#10B981', backgroundColor: 'rgba(16,185,129,0.09)', fill: true, tension: 0.35, borderWidth: 2, pointRadius: 2.5 },
            { label: 'FMC Spend', data: yrRows.map(r => Math.round(r.fmc)), borderColor: '#0A84FF', backgroundColor: 'rgba(10,132,255,0.08)', fill: true, tension: 0.35, borderWidth: 2, pointRadius: 2.5 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onClick: (_e, els) => { if (els.length && yrRows[els[0].index]) b.openStudioModal({ type: 'period', ctx: { kind: 'hist_year', key: yrRows[els[0].index].key, label: yrRows[els[0].index].key } }); },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: baseScales
        }
      });
    }

    // Chart 3: Total Spend Category Donut
    const c3 = document.getElementById('wbChartSpendCat');
    if (c3) {
      wb.charts.spendCat = new Chart(c3.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: ['CAP (FMC)', 'Non-Cap', 'GET'],
          datasets: [{ data: [Math.round(d.fmc), Math.round(d.nonCap), Math.round(d.get)], backgroundColor: ['#0A84FF', '#F59E0B', '#F0715E'], borderWidth: 2, borderColor: '#FFFFFF', cutout: '64%' }]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'right', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.label}: ${fmtCur(c.raw)}` } } }
        }
      });
    }

    // Chart 4: Slab Stacked + Fund Line (clickable -> updates linked Materials node!)
    const c4 = document.getElementById('wbChartSlabStack');
    if (c4) {
      wb.charts.slabStack = new Chart(c4.getContext('2d'), {
        type: 'bar',
        data: {
          labels: slRows.map(r => r.key.replace('SLAB ', 'S')),
          datasets: [
            { label: 'FMC', data: slRows.map(r => Math.round(r.fmc)), backgroundColor: slRows.map(r => r.key === wb.selectedSlab ? '#0066D6' : '#0A84FF'), borderRadius: 4, stack: 's' },
            { label: 'NC', data: slRows.map(r => Math.round(r.nonCap)), backgroundColor: '#F59E0B', borderRadius: 4, stack: 's' },
            { label: 'GET', data: slRows.map(r => Math.round(r.get)), backgroundColor: '#F0715E', borderRadius: 4, stack: 's' },
            { label: 'Fund', data: slRows.map(r => Math.round(r.fund)), type: 'line', borderColor: '#10B981', borderWidth: 2, pointRadius: 2.5, fill: false }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const hit = slRows[els[0].index];
            if (hit) { wb.selectedSlab = hit.key; render(); }
          },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: { x: { stacked: true, ...baseScales.x }, y: { stacked: true, ...baseScales.y } }
        }
      });
    }

    // Chart 5: Selected Slab Spare Sub-Category Horizontal Bar
    const c5 = document.getElementById('wbChartSubCat');
    if (c5) {
      const cols = ['#0A84FF', '#F59E0B', '#F0715E', '#10B981', '#8B5CF6'];
      wb.charts.subCat = new Chart(c5.getContext('2d'), {
        type: 'bar',
        data: { labels: scList.map(x => x[0]), datasets: [{ data: scList.map(x => Math.round(x[1])), backgroundColor: scList.map((_, i) => cols[i % cols.length]), borderRadius: 4 }] },
        options: {
          indexAxis: 'y', responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => ` ${fmtCur(c.raw)}` } } },
          scales: { x: baseScales.y, y: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 9.5, weight: 600 }, color: '#141625' } } }
        }
      });
    }

    // Chart 6: Machine-Wise Fund vs FMC
    const c6 = document.getElementById('wbChartMcComp');
    if (c6) {
      const topU = unitRows.slice(0, 8);
      wb.charts.mcComp = new Chart(c6.getContext('2d'), {
        type: 'bar',
        data: {
          labels: topU.map(x => x.u.mc),
          datasets: [
            { label: 'Fund', data: topU.map(x => Math.round(x.fund)), backgroundColor: '#10B981', borderRadius: 4 },
            { label: 'FMC', data: topU.map(x => Math.round(x.fmc)), backgroundColor: '#0A84FF', borderRadius: 4 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onClick: (_e, els) => { if (els.length && topU[els[0].index] && topU[els[0].index].u.mc !== '60243') b.openStudioModal({ type: 'machine', mc: topU[els[0].index].u.mc }); },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: baseScales
        }
      });
    }

    // Chart 7: Part Life 3-Mode Chart (Machine-wise | Slab-wise | Fleet Benchmark)
    const c7 = document.getElementById('wbChartPartLife');
    if (c7 && activeLifeItem) {
      const isHmr = wb.lifeUnit === 'hmr';
      const uLbl = isHmr ? 'hrs' : 'days';
      if (wb.lifeTab === 'fleet') {
        const topF = trackedList.slice(0, 8);
        wb.charts.partLife = new Chart(c7.getContext('2d'), {
          type: 'bar',
          data: {
            labels: topF.map(m => m.material.slice(0, 10)),
            datasets: [
              { label: 'High', data: topF.map(m => Math.round(isHmr ? (m.max_life_hmr || m.avg_life_hmr || 0) : ((m.max_life_hmr || m.avg_life_hmr || 0) / 9))), backgroundColor: '#10B981', borderRadius: 3 },
              { label: 'Avg', data: topF.map(m => Math.round(isHmr ? (m.avg_life_hmr || 0) : (m.avg_life_days || 0))), backgroundColor: '#0A84FF', borderRadius: 3 },
              { label: 'Low', data: topF.map(m => Math.round(isHmr ? (m.min_life_hmr || m.avg_life_hmr || 0) : ((m.min_life_hmr || m.avg_life_hmr || 0) / 9))), backgroundColor: '#F0715E', borderRadius: 3 }
            ]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } } },
            scales: { x: baseScales.x, y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 } } } }
          }
        });
      } else if (wb.lifeTab === 'slab') {
        const poLines = (b.DATA.capConsumption || []).filter(r => r.material === activeLifeItem.material && d.mcSet.has(r.mc) && Number(r.effective_hmr) > 0);
        const byMcPo = {};
        poLines.forEach(r => { if (!byMcPo[r.mc]) byMcPo[r.mc] = []; byMcPo[r.mc].push(r); });
        const slAcc = {};
        Object.values(byMcPo).forEach(arr => {
          arr.sort((a, b2) => (Number(a.effective_hmr) || 0) - (Number(b2.effective_hmr) || 0));
          for (let i = 1; i < arr.length; i++) {
            const diff = (Number(arr[i].effective_hmr) || 0) - (Number(arr[i - 1].effective_hmr) || 0);
            if (diff >= 50 && arr[i].slab && arr[i].slab !== 'Unassigned') {
              if (!slAcc[arr[i].slab]) slAcc[arr[i].slab] = [];
              slAcc[arr[i].slab].push(isHmr ? diff : Math.round(diff / 9));
            }
          }
        });
        const slK = Object.keys(slAcc).sort((a, b2) => b.slabNum(a) - b.slabNum(b2));
        wb.charts.partLife = new Chart(c7.getContext('2d'), {
          type: 'bar',
          data: {
            labels: slK.length ? slK : ['Fleet Avg'],
            datasets: [{ label: `Life (${uLbl})`, data: slK.length ? slK.map(k => Math.round(slAcc[k].reduce((s, v) => s + v, 0) / slAcc[k].length)) : [Math.round(isHmr ? activeLifeItem.avg_life_hmr : activeLifeItem.avg_life_days)], backgroundColor: '#8B5CF6', borderRadius: 4 }]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: baseScales.x, y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 } } } }
          }
        });
      } else {
        const plot = plMcs.slice(0, 12);
        const maxV = plot.length ? plot[0].val : 0;
        const minV = plot.length ? plot[plot.length - 1].val : 0;
        wb.charts.partLife = new Chart(c7.getContext('2d'), {
          type: 'bar',
          data: {
            labels: plot.map(x => x.mc),
            datasets: [{ label: `Life (${uLbl})`, data: plot.map(x => x.val), backgroundColor: plot.map(x => x.val === maxV ? '#10B981' : (x.val === minV ? '#F0715E' : '#0A84FF')), borderRadius: 4 }]
          },
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: baseScales.x, y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 } } } }
          }
        });
      }
    }

    if (!res) return;

    // Chart 8: Historical Match (Actual vs Engine)
    const c8 = document.getElementById('wbChartHistMatch');
    if (c8) {
      wb.charts.histMatch = new Chart(c8.getContext('2d'), {
        type: 'bar',
        data: {
          labels: res.yearlyHistory.map(r => r.key.replace('YEAR ', 'Y')),
          datasets: [
            { label: 'Act. FMC', data: res.yearlyHistory.map(r => Math.round(r.actFmc)), backgroundColor: '#0A84FF', borderRadius: 3 },
            { label: 'Eng. FMC', data: res.yearlyHistory.map(r => Math.round(r.predFmc)), backgroundColor: 'rgba(10,132,255,0.34)', borderRadius: 3 },
            { label: 'Eng. Fund', data: res.yearlyHistory.map(r => Math.round(r.predFund)), type: 'line', borderColor: '#10B981', borderWidth: 2, pointRadius: 2, fill: false }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: baseScales
        }
      });
    }

    // Chart 9: Next Year ABP Chart (clickable!)
    const c9 = document.getElementById('wbChartAbpYr');
    if (c9) {
      const nextLbl = b.state.abpHorizon === 'next_slab' ? 'NEXT SLAB' : 'ABP Y13';
      const lbls = [...res.yearlyHistory.slice(-6).map(r => r.key.replace('YEAR ', 'Y')), nextLbl];
      const histSlice = res.yearlyHistory.slice(-6);
      wb.charts.abpYr = new Chart(c9.getContext('2d'), {
        type: 'bar',
        data: {
          labels: lbls,
          datasets: [
            { label: 'CAP Fund', data: [...histSlice.map(r => Math.round(r.actFund)), Math.round(res.abpTotals.fund)], backgroundColor: lbls.map((_, i) => i === lbls.length - 1 ? '#059669' : '#10B981'), borderRadius: 4 },
            { label: 'FMC Spend', data: [...histSlice.map(r => Math.round(r.actFmc)), Math.round(res.abpTotals.fmc)], backgroundColor: lbls.map((_, i) => i === lbls.length - 1 ? '#F59E0B' : '#0A84FF'), borderRadius: 4 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const i = els[0].index;
            if (i === lbls.length - 1) b.openStudioModal({ type: 'period', ctx: { kind: 'projected_year', label: `Next Year ABP (${nextLbl})` } });
            else if (histSlice[i]) b.openStudioModal({ type: 'period', ctx: { kind: 'hist_year', key: histSlice[i].key, label: histSlice[i].key } });
          },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: baseScales
        }
      });
    }

    // Chart 10: Upcoming Slab Plan Chart (clickable!)
    const c10 = document.getElementById('wbChartAbpSl');
    if (c10) {
      const slL = [...res.slabHistory.map(r => r.key.replace('SLAB ', 'S')), 'Next Plan'];
      wb.charts.abpSl = new Chart(c10.getContext('2d'), {
        type: 'bar',
        data: {
          labels: slL,
          datasets: [
            { label: 'FMC', data: [...res.slabHistory.map(r => Math.round(r.actFmc)), Math.round(res.abpTotals.fmc)], backgroundColor: '#0A84FF', borderRadius: 3, stack: 's' },
            { label: 'NC', data: [...res.slabHistory.map(r => Math.round(r.actNonCap)), Math.round(res.abpTotals.nonCap)], backgroundColor: '#F59E0B', borderRadius: 3, stack: 's' },
            { label: 'GET', data: [...res.slabHistory.map(r => Math.round(r.actGet)), Math.round(res.abpTotals.get)], backgroundColor: '#F0715E', borderRadius: 3, stack: 's' },
            { label: 'Fund', data: [...res.slabHistory.map(r => Math.round(r.actFund)), Math.round(res.abpTotals.fund)], type: 'line', borderColor: '#10B981', borderWidth: 2, pointRadius: 2.5, fill: false }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          onHover: (e, els) => { e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
          onClick: (_e, els) => {
            if (!els.length) return;
            const i = els[0].index;
            if (i === slL.length - 1) b.openStudioModal({ type: 'period', ctx: { kind: 'projected_slab', label: 'Upcoming Slab Plan' } });
            else if (res.slabHistory[i]) b.openStudioModal({ type: 'period', ctx: { kind: 'hist_slab', key: res.slabHistory[i].key, label: res.slabHistory[i].key } });
          },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: { x: { stacked: true, ...baseScales.x }, y: { stacked: true, ...baseScales.y } }
        }
      });
    }
  }

  function bindNodeEvents(layer, _d, _res) {
    const b = B();

    // Prevent inner table/control clicks from triggering viewport pan
    layer.querySelectorAll('.wb-node').forEach(nodeEl => {
      const id = nodeEl.getAttribute('data-wbid');
      nodeEl.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        if (wb.selectedNode !== id) {
          wb.selectedNode = id;
          updateNodeSelectionStyles();
        }
      });
    });

    // Drag each node by its header
    layer.querySelectorAll('[data-wbdrag]').forEach(headEl => {
      headEl.addEventListener('mousedown', (e) => {
        if (e.target.closest('button, select, input')) return;
        e.preventDefault();
        e.stopPropagation();
        const id = headEl.getAttribute('data-wbdrag');
        const nodeEl = headEl.closest('.wb-node');
        const p = wb.positions[id];
        if (!p || !nodeEl) return;
        wb.selectedNode = id;
        updateNodeSelectionStyles();
        nodeEl.classList.add('dragging');
        wb.dragging = { id, nodeEl, startX: e.clientX, startY: e.clientY, origX: p.x, origY: p.y };
      });
    });

    // Prevent wheel inside scrollable node tables from zooming the whiteboard
    layer.querySelectorAll('.wb-mini-table-wrap').forEach(tw => {
      tw.addEventListener('wheel', (e) => { e.stopPropagation(); }, { passive: true });
    });

    // Direct tab navigation buttons
    layer.querySelectorAll('[data-wbnav]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); b.switchView(btn.getAttribute('data-wbnav')); })
    );

    // Fleet equipment chips (live filter whole whiteboard)
    layer.querySelectorAll('[data-wbeq]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); b.setEquipmentFilter(btn.getAttribute('data-wbeq')); })
    );

    // Total Spend clickable Category KPIs
    layer.querySelectorAll('[data-wbcat]').forEach(el =>
      el.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'category', catMode: el.getAttribute('data-wbcat') }); })
    );

    // Slab selection chips (live-updates linked Slab Materials node!)
    layer.querySelectorAll('[data-wbslab]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); wb.selectedSlab = btn.getAttribute('data-wbslab'); render(); })
    );
    layer.querySelector('#btnWbOpenSlabDr')?.addEventListener('click', (e) => {
      e.stopPropagation();
      b.openSlabDrawer(b.state.equipment || 'ALL', b.state.mc || 'ALL', wb.selectedSlab || 'SLAB 4');
    });

    // Material row click -> live-updates linked Part Life Analysis node!
    layer.querySelectorAll('[data-wbmat]').forEach(tr =>
      tr.addEventListener('click', (e) => { e.stopPropagation(); wb.selectedMat = tr.getAttribute('data-wbmat'); wb.selectedNode = 'part-life'; render(); })
    );

    // Machine row click -> opens Machine ABP & Spare BOM Modal
    layer.querySelectorAll('[data-wbmc]').forEach(tr =>
      tr.addEventListener('click', (e) => {
        e.stopPropagation();
        const mc = tr.getAttribute('data-wbmc');
        if (mc && mc !== '60243') b.openStudioModal({ type: 'machine', mc });
      })
    );

    // Part Life controls inside node
    layer.querySelector('#wbLifeMatSel')?.addEventListener('change', (e) => { wb.selectedMat = e.target.value; render(); });
    layer.querySelectorAll('[data-wblu]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); wb.lifeUnit = btn.getAttribute('data-wblu'); render(); })
    );
    layer.querySelectorAll('[data-wblt]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); wb.lifeTab = btn.getAttribute('data-wblt'); render(); })
    );
    layer.querySelector('#btnWbOpenPartLife')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (wb.selectedMat) b.openPartLifeFor(wb.selectedMat);
      else b.switchView('part-life');
    });

    // Historical Match modal button
    layer.querySelector('#btnWbOpenHist')?.addEventListener('click', (e) => {
      e.stopPropagation();
      b.openStudioModal({ type: 'history', tab: 'history', cat: 'cap_fmc', mode: 'year' });
    });

    // ABP Planner controls inside node
    layer.querySelectorAll('[data-wbhor]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); b.setAbpHorizon(btn.getAttribute('data-wbhor')); })
    );
    layer.querySelector('#btnWbWhatIf')?.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'whatif' }); });
    layer.querySelector('#btnWbAiPlan')?.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'aiplan' }); });
    layer.querySelector('#btnWbExcel')?.addEventListener('click', (e) => { e.stopPropagation(); b.exportAbpExcel(); });

    layer.querySelectorAll('[data-wbabpkpi]').forEach(el =>
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const k = el.getAttribute('data-wbabpkpi');
        if (k === 'fund') b.openStudioModal({ type: 'period', ctx: { kind: 'projected_year', label: 'Next Year ABP Plan' } });
        else if (k === 'fmc') b.openStudioModal({ type: 'category', catMode: 'Cap Consumption' });
        else if (k === 'ncget') b.openStudioModal({ type: 'category', catMode: 'NON_CAP_GET' });
        else b.openStudioModal({ type: 'category', catMode: 'ALL' });
      })
    );

    // VMI filter pills & BOM material modal
    layer.querySelectorAll('[data-wbvf]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); wb.vmiFilter = btn.getAttribute('data-wbvf'); render(); })
    );
    layer.querySelectorAll('[data-wbabpmat]').forEach(tr =>
      tr.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'material', mat: tr.getAttribute('data-wbabpmat') }); })
    );
  }

  // ==================== VIEWPORT PAN, ZOOM, DRAG & TOOLBAR CONTROLS ====================
  function initControls() {
    wb.inited = true;
    resetPositions();

    const vp = document.getElementById('wbViewport');
    if (vp) {
      vp.addEventListener('mousedown', (e) => {
        if (e.target.closest('.wb-node')) return;
        wb.selectedNode = null;
        updateNodeSelectionStyles();
        wb.panning = true;
        vp.classList.add('panning');
        wb.panStart = { x: e.clientX, y: e.clientY, tx: wb.tx, ty: wb.ty };
      });

      vp.addEventListener('wheel', (e) => {
        if (e.target.closest('.wb-mini-table-wrap')) return;
        e.preventDefault();
        const rect = vp.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        const factor = e.deltaY < 0 ? 1.09 : 0.92;
        const nextScale = Math.max(0.35, Math.min(1.35, wb.scale * factor));
        const ratio = nextScale / wb.scale;
        wb.tx = mx - (mx - wb.tx) * ratio;
        wb.ty = my - (my - wb.ty) * ratio;
        wb.scale = nextScale;
        applyTransform(false);
      }, { passive: false });
    }

    window.addEventListener('mousemove', (e) => {
      if (wb.dragging) {
        const dx = (e.clientX - wb.dragging.startX) / wb.scale;
        const dy = (e.clientY - wb.dragging.startY) / wb.scale;
        const nx = Math.round(wb.dragging.origX + dx);
        const ny = Math.round(wb.dragging.origY + dy);
        wb.positions[wb.dragging.id].x = nx;
        wb.positions[wb.dragging.id].y = ny;
        wb.dragging.nodeEl.style.left = `${nx}px`;
        wb.dragging.nodeEl.style.top = `${ny}px`;
        scheduleEdgeDraw();
      } else if (wb.panning && wb.panStart) {
        wb.tx = Math.round(wb.panStart.tx + (e.clientX - wb.panStart.x));
        wb.ty = Math.round(wb.panStart.ty + (e.clientY - wb.panStart.y));
        applyTransform(false);
      }
    });

    window.addEventListener('mouseup', () => {
      if (wb.dragging) {
        wb.dragging.nodeEl.classList.remove('dragging');
        wb.dragging = null;
        drawEdges();
      }
      if (wb.panning) {
        wb.panning = false;
        document.getElementById('wbViewport')?.classList.remove('panning');
      }
    });

    // Zoom toolbar buttons
    const zoomStep = (mult) => {
      const v = document.getElementById('wbViewport');
      const cx = (v?.clientWidth || 1000) / 2;
      const cy = (v?.clientHeight || 600) / 2;
      const ns = Math.max(0.35, Math.min(1.35, wb.scale * mult));
      const r = ns / wb.scale;
      wb.tx = Math.round(cx - (cx - wb.tx) * r);
      wb.ty = Math.round(cy - (cy - wb.ty) * r);
      wb.scale = ns;
      applyTransform(true);
    };
    document.getElementById('btnWbZoomIn')?.addEventListener('click', () => zoomStep(1.16));
    document.getElementById('btnWbZoomOut')?.addEventListener('click', () => zoomStep(0.86));
    document.getElementById('btnWbFit')?.addEventListener('click', () => fitToNodes(null, true));
    document.getElementById('btnWbReset')?.addEventListener('click', () => {
      resetPositions();
      wb.selectedNode = null;
      render();
      requestAnimationFrame(() => fitToNodes(null, true));
    });

    // Flow Focus Presets
    const FOCUS_GROUPS = {
      all: null,
      budget: ['fleet-register', 'cap-fund', 'recon-hub'],
      spend: ['recon-hub', 'total-spend', 'slab-breakdown', 'fleet-machine'],
      life: ['slab-breakdown', 'subcat-materials', 'part-life'],
      abp: ['hist-match', 'abp-year', 'abp-slab', 'abp-vmi']
    };
    document.querySelectorAll('#wbFocusSeg .st-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-wbfocus') || 'all';
        document.querySelectorAll('#wbFocusSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === btn));
        fitToNodes(FOCUS_GROUPS[key], true);
      });
    });

    // Initial fit on first render
    requestAnimationFrame(() => setTimeout(() => fitToNodes(null, false), 60));
  }

  window.KIM_STUDIO_WHITEBOARD = {
    render,
    fitToNodes
  };
})();
