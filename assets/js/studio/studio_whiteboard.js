// ============================================================================
// KIM CAP STUDIO — CLEAR 5-STAGE RELATIONAL WHITEBOARD (8 FOCUSED CARDS)
// Clean left-to-right non-crossing data lineage:
//   Stage 1: 01 CAP Fund & Fleet
//   Stage 2: 02 CAP Consumption & Total Spend
//   Stage 3: 03 Slab Breakdown  +  04 Fleet & Machine Breakdown
//   Stage 4: 05 Materials in Slab  +  06 Part Life Analysis
//   Stage 5: 07 Next Year & Slab ABP  +  08 Upcoming Slabs & VMI Orders
// Full two-finger laptop trackpad sliding, pinch/Ctrl+wheel zoom, & card drag.
// ============================================================================

(function () {
  const STAGES = [
    { x: 40,   w: 360, tone: 't-green',  label: 'Stage 1 • Budget & Fleet',   tag: 'Source' },
    { x: 480,  w: 390, tone: 't-blue',   label: 'Stage 2 • Spend & Recon',    tag: 'Ledger' },
    { x: 950,  w: 400, tone: 't-blue',   label: 'Stage 3 • Slabs & Machines', tag: 'Breakdown' },
    { x: 1430, w: 410, tone: 't-amber',  label: 'Stage 4 • Materials & Life', tag: 'HMR Engine' },
    { x: 1920, w: 420, tone: 't-violet', label: 'Stage 5 • ABP Plan & VMI',   tag: 'Forecast' }
  ];

  // Clean 2-row x 5-column non-overlapping pipeline (ZERO crossing lines!)
  const DEFAULT_LAYOUT = {
    'cap-fund':         { step: '01', x: 40,   y: 66,  w: 360, tone: 'green'  },
    'total-spend':      { step: '02', x: 480,  y: 66,  w: 390, tone: 'blue'   },
    'slab-breakdown':   { step: '03', x: 950,  y: 66,  w: 400, tone: 'blue'   },
    'fleet-machine':    { step: '04', x: 950,  y: 470, w: 400, tone: 'blue'   },
    'slab-materials':   { step: '05', x: 1430, y: 66,  w: 410, tone: 'amber'  },
    'part-life':        { step: '06', x: 1430, y: 495, w: 410, tone: 'amber'  },
    'abp-planner':      { step: '07', x: 1920, y: 66,  w: 420, tone: 'violet' },
    'abp-vmi':          { step: '08', x: 1920, y: 505, w: 420, tone: 'violet' }
  };

  // Only 8 crisp, strictly sequential, non-crossing arrows!
  const EDGES = [
    { from: 'cap-fund',       to: 'total-spend',    label: 'CAP Fund',     color: '#10B981' },
    { from: 'total-spend',    to: 'slab-breakdown', label: 'By Slab',      color: '#0A84FF' },
    { from: 'total-spend',    to: 'fleet-machine',  label: 'By Machine',   color: '#0A84FF' },
    { from: 'slab-breakdown', to: 'slab-materials', label: 'Active Slab',  color: '#F59E0B' },
    { from: 'slab-materials', to: 'part-life',      label: 'Selected Part',color: '#F59E0B' },
    { from: 'fleet-machine',  to: 'part-life',      label: 'Machine Life', color: '#0A84FF' },
    { from: 'part-life',      to: 'abp-planner',    label: 'HMR → ABP',    color: '#8B5CF6' },
    { from: 'abp-planner',    to: 'abp-vmi',        label: 'BOM → VMI',    color: '#8B5CF6' }
  ];

  const wb = {
    inited: false,
    positions: {},
    scale: 0.78,
    tx: 22,
    ty: 14,
    selectedNode: null,
    selectedSlab: null,
    selectedMat: null,
    lifeTab: 'mc',      // 'mc' | 'slab' | 'fleet'
    lifeUnit: 'hmr',    // 'hmr' | 'days'
    abpChartTab: 'year',// 'year' | 'slab'
    vmiTab: 'vmi',      // 'vmi' | 'machines'
    vmiFilter: 'ALL',
    charts: {},
    panning: false,
    panStart: null,
    dragging: null,
    touchState: null,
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

  function fitToNodes(nodeIds = null, animate = true, maxScale = 0.96) {
    const vp = document.getElementById('wbViewport');
    if (!vp) return;
    const ids = nodeIds && nodeIds.length ? nodeIds : Object.keys(DEFAULT_LAYOUT);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach(id => {
      const p = wb.positions[id] || DEFAULT_LAYOUT[id];
      const el = document.querySelector(`.wb-node[data-wbid="${id}"]`);
      const w = el ? el.offsetWidth : p.w;
      const h = el ? el.offsetHeight : 380;
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y - 52); // include stage header above
      maxX = Math.max(maxX, p.x + w);
      maxY = Math.max(maxY, p.y + h);
    });
    if (!isFinite(minX)) return;
    const pad = 28;
    const vw = vp.clientWidth || 1100;
    const vh = vp.clientHeight || 600;
    const bw = Math.max(300, (maxX - minX) + pad * 2);
    const bh = Math.max(300, (maxY - minY) + pad * 2);
    const nextScale = Math.max(0.36, Math.min(maxScale, Math.min(vw / bw, vh / bh)));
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
      const fh = fromEl ? fromEl.offsetHeight : 360;
      const tw = toEl ? toEl.offsetWidth : tp.w;
      const th = toEl ? toEl.offsetHeight : 360;

      const sameCol = Math.abs(fp.x - tp.x) < 120;
      let x1, y1, x2, y2, dPath, mx, my;
      if (sameCol) {
        x1 = fp.x + fw / 2;
        y1 = fp.y < tp.y ? fp.y + fh : fp.y;
        x2 = tp.x + tw / 2;
        y2 = fp.y < tp.y ? tp.y : tp.y + th;
        const dy = Math.max(24, Math.abs(y2 - y1) * 0.45);
        const dir = fp.y < tp.y ? 1 : -1;
        dPath = `M ${x1} ${y1} C ${x1} ${y1 + dy * dir}, ${x2} ${y2 - dy * dir}, ${x2} ${y2}`;
        mx = (x1 + x2) / 2;
        my = (y1 + y2) / 2;
      } else {
        const goRight = (tp.x + tw / 2) >= (fp.x + fw / 2);
        x1 = goRight ? (fp.x + fw) : fp.x;
        y1 = fp.y + Math.min(fh * 0.42, 165);
        x2 = goRight ? tp.x : (tp.x + tw);
        y2 = tp.y + Math.min(th * 0.42, 165);
        const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
        const c1x = goRight ? x1 + dx : x1 - dx;
        const c2x = goRight ? x2 - dx : x2 + dx;
        dPath = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
        mx = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
        my = 0.5 * y1 + 0.5 * y2;
      }

      const isActive = Boolean(sel && (e.from === sel || e.to === sel));
      const isDim = Boolean(sel && !isActive);
      const cls = `wb-edge-path${isActive ? ' active' : ''}${isDim ? ' dimmed' : ''}`;
      const mk = `url(#wbArr_${e.color.replace('#', '')})`;
      const lblW = Math.max(58, e.label.length * 6.4 + 14);

      return `
        <g>
          <path d="${dPath}" stroke="${e.color}" class="${cls}" marker-end="${mk}" />
          <g style="opacity:${isDim ? 0.16 : 0.98};">
            <rect x="${mx - lblW / 2}" y="${my - 10}" width="${lblW}" height="20" class="wb-edge-label-bg" />
            <text x="${mx}" y="${my}" class="wb-edge-label-txt">${e.label}</text>
          </g>
        </g>`;
    }).join('');

    svg.innerHTML = defs + items;
  }

  // ==================== BUILD CLEAR 8-NODE PIPELINE ====================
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

    // 1. Slab aggregates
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
    const slRows = Object.values(bySl).sort((a, b2) => b.slabNum(a.key) - b.slabNum(b2.key));
    if (!wb.selectedSlab || !bySl[wb.selectedSlab]) {
      const peak = [...slRows].sort((a, b2) => (b2.fmc + b2.nonCap + b2.get) - (a.fmc + a.nonCap + a.get))[0];
      wb.selectedSlab = peak ? peak.key : (slRows[0]?.key || 'SLAB 4');
    }

    // 2. Materials in active slab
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

    // 3. Part Life list & active part
    const trackedList = (b.DATA.materialLife || [])
      .filter(m => (m.machines || []).some(x => d.mcSet.has(x.mc)) && (Number(m.avg_life_hmr) || 0) > 0)
      .sort((a, b2) => ((b2.life_basis === 'Exact HMR' ? 1 : 0) - (a.life_basis === 'Exact HMR' ? 1 : 0)) || ((b2.total_spend || 0) - (a.total_spend || 0)));
    if (!wb.selectedMat || !mlByMat[wb.selectedMat]) {
      const firstTracked = slabMats.find(x => mlByMat[x.mat]?.avg_life_hmr > 0);
      wb.selectedMat = firstTracked?.mat || trackedList[0]?.material || null;
    }
    const activeLifeItem = mlByMat[wb.selectedMat] || trackedList[0] || null;

    // 4. Equipment & Machine aggregates
    const eqMap = {};
    d.fleet.forEach(u => { if (!eqMap[u.equipment]) eqMap[u.equipment] = { eq: u.equipment, units: 0, fund: 0 }; eqMap[u.equipment].units += 1; });
    d.yw.forEach(r => { if (eqMap[r.equipment]) eqMap[r.equipment].fund += Number(r.cap_value) || 0; });
    const eqList = Object.values(eqMap).sort((a, b2) => b2.fund - a.fund);

    const unitRows = d.fleet.map(u => {
      const fund = d.yw.filter(r => r.mc === u.mc).reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
      const fmc = d.cc.filter(r => r.mc === u.mc && r.category === 'Cap Consumption').reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
      return { u, fund, fmc, net: fund - fmc };
    }).sort((a, b2) => b2.fmc - a.fmc);

    const oldCnt = d.fleet.filter(u => u.fleet_cohort !== 'New Fleet').length;
    const newCnt = d.fleet.filter(u => u.fleet_cohort === 'New Fleet').length;
    const fmcPct = d.total > 0 ? ((d.fmc / d.total) * 100).toFixed(1) : '0.0';
    const ncPct = d.total > 0 ? ((d.nonCap / d.total) * 100).toFixed(1) : '0.0';
    const getPct = d.total > 0 ? ((d.get / d.total) * 100).toFixed(1) : '0.0';

    const stageHeadersHtml = STAGES.map(s =>
      `<div class="wb-stage-header ${s.tone}" style="left:${s.x}px; width:${s.w}px;"><span>${s.label}</span><span style="opacity:0.65;font-size:9.5px;">${s.tag}</span></div>`
    ).join('');

    const nodeShell = (id, title, sub, bodyHtml, headBtnHtml = '') => {
      const cfg = DEFAULT_LAYOUT[id];
      const pos = wb.positions[id] || cfg;
      return `
        <article class="wb-node tone-${cfg.tone}" data-wbid="${id}" style="left:${pos.x}px; top:${pos.y}px; width:${pos.w}px;">
          <span class="wb-port in" aria-hidden="true"></span>
          <span class="wb-port out" aria-hidden="true"></span>
          <header class="wb-node-head" data-wbdrag="${id}">
            <div style="display:flex;gap:8px;align-items:flex-start;min-width:0;">
              <span class="wb-step-num">${cfg.step}</span>
              <div style="min-width:0;">
                <h3 class="wb-node-title">${title}</h3>
                ${sub ? `<div class="wb-node-sub">${sub}</div>` : ''}
              </div>
            </div>
            <div style="display:flex;gap:4px;align-items:center;flex-shrink:0;">${headBtnHtml}</div>
          </header>
          <div class="wb-node-body">${bodyHtml}</div>
        </article>`;
    };

    // 01: CAP FUND & FLEET
    const n1 = nodeShell(
      'cap-fund', 'CAP Fund & Fleet Master', `${d.fleet.length} Units (${oldCnt} Old • ${newCnt} New) • Run Hrs × ₹/Hr × Parity`,
      `
        <div class="wb-kpi-grid">
          <div class="wb-kpi"><span class="wb-kpi-lbl">Allocated CAP Fund</span><div class="wb-kpi-val" style="color:var(--green);">${fmtCur(d.capFund)}</div><div class="wb-kpi-sub">${fmtNum(d.yw.length)} SMR rows</div></div>
          <div class="wb-kpi"><span class="wb-kpi-lbl">Cumulative Run Hrs</span><div class="wb-kpi-val">${fmtNum(Math.round(d.runHrs))}</div><div class="wb-kpi-sub">Active Fleet SMR</div></div>
        </div>
        <div class="wb-chip-bar">
          ${eqList.map(x => `<button type="button" class="wb-chip ${b.state.equipment === x.eq ? 'active' : ''}" data-wbeq="${esc(x.eq)}">${esc(b.EQ_SHORT[x.eq] || x.eq)} (${x.units})</button>`).join('')}
        </div>
        <div class="wb-chart-box"><canvas id="wbChartCapFund"></canvas></div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="overview" title="Open Overview">Overview ↗</button>`
    );

    // 02: CAP CONSUMPTION & TOTAL SPEND
    const n2 = nodeShell(
      'total-spend', 'CAP Consumption & Total Spend', `${fmtNum(d.cc.length)} PO Lines • Click category to inspect breakdown`,
      `
        <div class="wb-kpi-grid">
          <div class="wb-kpi clickable" data-wbcat="Cap Consumption"><span class="wb-kpi-lbl">CAP (FMC) Spend</span><div class="wb-kpi-val" style="color:var(--accent);">${fmtCur(d.fmc)}</div><div class="wb-kpi-sub">${fmcPct}% of Total ↗</div></div>
          <div class="wb-kpi clickable" data-wbcat="ALL"><span class="wb-kpi-lbl">Net CAP Variance</span><div class="wb-kpi-val" style="color:${d.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(d.net)}</div><div class="wb-kpi-sub">${d.utilPct.toFixed(1)}% util. ↗</div></div>
          <div class="wb-kpi clickable" data-wbcat="NON-Cap Consumption"><span class="wb-kpi-lbl">Non-Cap Spend</span><div class="wb-kpi-val" style="color:var(--amber);">${fmtCur(d.nonCap)}</div><div class="wb-kpi-sub">${ncPct}% share ↗</div></div>
          <div class="wb-kpi clickable" data-wbcat="GET"><span class="wb-kpi-lbl">GET Spend</span><div class="wb-kpi-val" style="color:var(--coral);">${fmtCur(d.get)}</div><div class="wb-kpi-sub">${getPct}% share ↗</div></div>
        </div>
        <div class="wb-chart-box"><canvas id="wbChartReconSpline"></canvas></div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="overview">↗</button>`
    );

    // 03: SLAB BREAKDOWN (SLAB 1–9)
    const n3 = nodeShell(
      'slab-breakdown', 'Slab Breakdown (SLAB 1–9)', 'Click any slab chip or bar to load its Materials →',
      `
        <div class="wb-chip-bar">
          ${slRows.map(r => `<button type="button" class="wb-chip ${wb.selectedSlab === r.key ? 'active' : ''}" data-wbslab="${esc(r.key)}">${esc(r.key)}</button>`).join('')}
        </div>
        <div class="wb-chart-box"><canvas id="wbChartSlabStack"></canvas></div>`,
      `<button type="button" class="st-mnav-btn" id="btnWbOpenSlabDr">Drawer</button>`
    );

    // 04: FLEET & MACHINE BREAKDOWN
    const n4 = nodeShell(
      'fleet-machine', 'Fleet & Machine Breakdown', 'Click any machine row to inspect its ABP & BOM',
      `
        <div class="wb-chart-box sm"><canvas id="wbChartMcComp"></canvas></div>
        <div class="wb-mini-table-wrap">
          <table class="wb-mini-table">
            <thead><tr><th>M/C &amp; Fleet</th><th class="num">Fund</th><th class="num">FMC</th><th class="num">Net</th></tr></thead>
            <tbody>
              ${unitRows.slice(0, 14).map(x => `
                <tr class="clickable" data-wbmc="${esc(x.u.mc)}">
                  <td><strong>${esc(x.u.mc)}</strong> <span style="color:var(--ink-muted);font-size:10px;">${esc(b.EQ_SHORT[x.u.equipment] || x.u.equipment)}</span></td>
                  <td class="num" style="color:var(--green);">${fmtCur(x.fund)}</td>
                  <td class="num" style="color:var(--accent);">${fmtCur(x.fmc)}</td>
                  <td class="num" style="color:${x.net >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700;">${fmtCur(x.net)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="fleet-consumption">↗</button>`
    );

    // 05: MATERIALS IN SELECTED SLAB
    const n5 = nodeShell(
      'slab-materials', `Materials Used in ${esc(wb.selectedSlab)}`, `${slabMats.length} parts • Click any material to inspect Part Life ↓`,
      `
        <div class="wb-chart-box sm"><canvas id="wbChartSubCat"></canvas></div>
        <div class="wb-mini-table-wrap">
          <table class="wb-mini-table">
            <thead><tr><th>Part / SAP UMC</th><th>Sub-Cat</th><th class="num">Qty</th><th class="num">Spend</th></tr></thead>
            <tbody>
              ${slabMats.slice(0, 16).map(m => `
                <tr class="clickable ${wb.selectedMat === m.mat ? 'selected-row' : ''}" data-wbmat="${esc(m.mat)}">
                  <td><strong style="color:var(--accent);">${esc(m.mat)}</strong>${m.umc ? `<div style="font-size:9.5px;color:var(--green);">${esc(m.umc)}</div>` : ''}</td>
                  <td style="font-size:10px;color:var(--ink-secondary);">${esc(m.sc.split(' ')[0])}</td>
                  <td class="num">${fmtNum(m.qty)}</td>
                  <td class="num"><strong>${fmtCur(m.spend)}</strong></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`,
      `<button type="button" class="st-mnav-btn" data-wbnav="analytics">Slab Tab ↗</button>`
    );

    // 06: PART LIFE ANALYSIS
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

    const n6 = nodeShell(
      'part-life', activeLifeItem ? `Part Life: ${esc(activeLifeItem.material)}` : 'Part Life Analysis',
      activeLifeItem ? `${activeLifeItem.umc_no ? `UMC ${esc(activeLifeItem.umc_no)} • ` : ''}${esc((activeLifeItem.description || '').slice(0, 38))}` : 'Machine, Slab & Fleet benchmarks',
      `
        <div style="display:flex;gap:6px;align-items:center;">
          <select id="wbLifeMatSel" class="st-select" style="flex:1;height:28px;font-size:11px;">
            ${trackedList.slice(0, 80).map(m => `<option value="${esc(m.material)}" ${m.material === wb.selectedMat ? 'selected' : ''}>${esc(m.material)}${m.umc_no ? ` (${m.umc_no})` : ''}</option>`).join('')}
          </select>
          <div class="st-seg">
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
        <div class="wb-chart-box sm"><canvas id="wbChartPartLife"></canvas></div>`,
      `<button type="button" class="st-mnav-btn" id="btnWbOpenPartLife">Full View ↗</button>`
    );

    // 07: NEXT YEAR & SLAB ABP PLANNER
    const curHor = b.state.abpHorizon || '12m_abp';
    const n7 = nodeShell(
      'abp-planner', 'Next Year & Slab ABP Planner',
      res ? `Match ${res.overallFundMatchPct.toFixed(1)}% Fund / ${res.overallSpendMatchPct.toFixed(1)}% FMC • Click KPIs or bars` : '',
      res ? `
        <div class="wb-chip-bar">
          <button type="button" class="wb-chip ${curHor === '12m_abp' ? 'active' : ''}" data-wbhor="12m_abp">12M ABP</button>
          <button type="button" class="wb-chip ${curHor === 'next_slab' ? 'active' : ''}" data-wbhor="next_slab">Next Slab</button>
          <button type="button" class="wb-chip ${curHor === '6m_h1' ? 'active' : ''}" data-wbhor="6m_h1">6M H1</button>
          <button type="button" class="wb-chip" id="btnWbOpenHist" style="margin-left:auto;">History</button>
          <button type="button" class="wb-chip" id="btnWbWhatIf">What-If</button>
          <button type="button" class="wb-chip" id="btnWbAiPlan">AI Plan</button>
          <button type="button" class="wb-chip" id="btnWbExcel" style="color:var(--green);border-color:#A7F3D0;">.xlsx</button>
        </div>
        <div class="wb-kpi-grid">
          <div class="wb-kpi clickable" data-wbabpkpi="fund"><span class="wb-kpi-lbl">ABP CAP Fund</span><div class="wb-kpi-val" style="color:var(--green);">${fmtCur(res.abpTotals.fund)}</div><div class="wb-kpi-sub">${fmtNum(Math.round(res.abpTotals.hrs))} hrs ↗</div></div>
          <div class="wb-kpi clickable" data-wbabpkpi="fmc"><span class="wb-kpi-lbl">Pred. BOM FMC</span><div class="wb-kpi-val" style="color:var(--accent);">${fmtCur(res.abpTotals.fmc)}</div><div class="wb-kpi-sub">${res.abpTotals.fund > 0 ? ((res.abpTotals.fmc / res.abpTotals.fund) * 100).toFixed(1) : '0'}% util. ↗</div></div>
          <div class="wb-kpi clickable" data-wbabpkpi="ncget"><span class="wb-kpi-lbl">Non-Cap &amp; GET</span><div class="wb-kpi-val">${fmtCur(res.abpTotals.nonCap + res.abpTotals.get)}</div><div class="wb-kpi-sub">NC ${fmtCur(res.abpTotals.nonCap)} • GET ${fmtCur(res.abpTotals.get)} ↗</div></div>
          <div class="wb-kpi clickable" data-wbabpkpi="net"><span class="wb-kpi-lbl">Projected Net CAP</span><div class="wb-kpi-val" style="color:${res.abpTotals.net >= 0 ? 'var(--green)' : 'var(--red)'};">${fmtCur(res.abpTotals.net)}</div><div class="wb-kpi-sub">${res.abpTotals.net >= 0 ? 'Surplus' : 'Overrun'} ↗</div></div>
        </div>
        <div class="wb-chip-bar">
          <button type="button" class="wb-chip ${wb.abpChartTab === 'year' ? 'active' : ''}" data-wbabpch="year">Year Trend → ABP</button>
          <button type="button" class="wb-chip ${wb.abpChartTab === 'slab' ? 'active' : ''}" data-wbabpch="slab">Slab Trend → Next</button>
        </div>
        <div class="wb-chart-box sm"><canvas id="wbChartAbpMain"></canvas></div>` : '',
      `<button type="button" class="st-mnav-btn" data-wbnav="abp">ABP Tab ↗</button>`
    );

    // 08: UPCOMING SLABS & VMI ORDER LIST
    const vmiRows = res ? res.allBomItems.filter(r => wb.vmiFilter === 'ALL' || r.action === wb.vmiFilter) : [];
    const n8 = nodeShell(
      'abp-vmi', 'Upcoming Slabs & VMI Orders',
      res ? `${res.procSummary.allOrderNowCount} ORDER NOW (${fmtCur(res.procSummary.allNetOrderCost)}) • Click rows for BOM` : '',
      res ? `
        <div class="wb-chip-bar">
          <button type="button" class="wb-chip ${wb.vmiTab === 'vmi' ? 'active' : ''}" data-wbvtab="vmi">VMI BOM (${res.actionCounts.ALL})</button>
          <button type="button" class="wb-chip ${wb.vmiTab === 'machines' ? 'active' : ''}" data-wbvtab="machines">Machine Slabs (${res.activePlans.length})</button>
          ${wb.vmiTab === 'vmi' ? `<button type="button" class="wb-chip ${wb.vmiFilter === 'ORDER NOW' ? 'active' : ''}" data-wbvf="${wb.vmiFilter === 'ORDER NOW' ? 'ALL' : 'ORDER NOW'}" style="margin-left:auto;">ORDER NOW (${res.actionCounts['ORDER NOW']})</button>` : ''}
        </div>
        ${wb.vmiTab === 'vmi' ? `
          <div class="wb-mini-table-wrap" style="max-height:230px;">
            <table class="wb-mini-table">
              <thead><tr><th>Part / SAP UMC</th><th class="num">HMR</th><th class="num">Qty</th><th class="num">VMI</th><th class="num">Order</th><th>Action</th></tr></thead>
              <tbody>
                ${vmiRows.slice(0, 32).map(r => `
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
          </div>` : `
          <div class="wb-mini-table-wrap" style="max-height:230px;">
            <table class="wb-mini-table">
              <thead><tr><th>M/C</th><th>Slab Split</th><th class="num">Fund</th><th class="num">FMC</th><th class="num">Net</th></tr></thead>
              <tbody>
                ${res.activePlans.map(p => `
                  <tr class="clickable" data-wbmc="${esc(p.u.mc)}">
                    <td><strong>${esc(p.u.mc)}</strong></td>
                    <td style="font-size:10px;color:var(--ink-secondary);">${esc(p.curSlab)} → <strong style="color:var(--accent);">${esc(p.nextSlab)}</strong></td>
                    <td class="num" style="color:var(--green);">${fmtCur(p.projFund)}</td>
                    <td class="num" style="color:var(--accent);">${fmtCur(p.projFmc)}</td>
                    <td class="num" style="color:${p.projNet >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700;">${fmtCur(p.projNet)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>`}` : '',
      `<button type="button" class="st-mnav-btn" data-wbnav="abp">↗</button>`
    );

    layer.innerHTML = stageHeadersHtml + n1 + n2 + n3 + n4 + n5 + n6 + n7 + n8;

    bindNodeEvents(layer);
    renderNodeCharts(d, res, eqList, slRows, scList, unitRows, activeLifeItem, plMcs, trackedList);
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

    // 1. CAP Fund Donut
    const c1 = document.getElementById('wbChartCapFund');
    if (c1) {
      wb.charts.capFund = new Chart(c1.getContext('2d'), {
        type: 'doughnut',
        data: {
          labels: eqList.map(x => b.EQ_SHORT[x.eq] || x.eq),
          datasets: [{ data: eqList.map(x => Math.round(x.fund)), backgroundColor: ['#10B981', '#0A84FF', '#F59E0B', '#8B5CF6', '#06B6D4', '#F0715E'], borderWidth: 2, borderColor: '#FFFFFF', cutout: '65%' }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { usePointStyle: true, boxWidth: 6, font: { size: 10 } } }, tooltip: { callbacks: { label: c => ` ${c.label}: ${fmtCur(c.raw)}` } } } }
      });
    }

    // 2. Recon Spline (Year 1-12)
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

    // 3. Slab Stacked Bar + Fund Line
    const c3 = document.getElementById('wbChartSlabStack');
    if (c3) {
      wb.charts.slabStack = new Chart(c3.getContext('2d'), {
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
          onClick: (_e, els) => { if (els.length && slRows[els[0].index]) { wb.selectedSlab = slRows[els[0].index].key; render(); } },
          plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } }, tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${fmtCur(c.raw)}` } } },
          scales: { x: { stacked: true, ...baseScales.x }, y: { stacked: true, ...baseScales.y } }
        }
      });
    }

    // 4. Machine Fund vs FMC
    const c4 = document.getElementById('wbChartMcComp');
    if (c4) {
      const topU = unitRows.slice(0, 8);
      wb.charts.mcComp = new Chart(c4.getContext('2d'), {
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

    // 5. Spare Sub-Category Bar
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

    // 6. Part Life 3-Mode Chart
    const c6 = document.getElementById('wbChartPartLife');
    if (c6 && activeLifeItem) {
      const isHmr = wb.lifeUnit === 'hmr';
      const uLbl = isHmr ? 'hrs' : 'days';
      if (wb.lifeTab === 'fleet') {
        const topF = trackedList.slice(0, 7);
        wb.charts.partLife = new Chart(c6.getContext('2d'), {
          type: 'bar',
          data: {
            labels: topF.map(m => m.material.slice(0, 10)),
            datasets: [
              { label: 'High', data: topF.map(m => Math.round(isHmr ? (m.max_life_hmr || m.avg_life_hmr || 0) : ((m.max_life_hmr || m.avg_life_hmr || 0) / 9))), backgroundColor: '#10B981', borderRadius: 3 },
              { label: 'Avg', data: topF.map(m => Math.round(isHmr ? (m.avg_life_hmr || 0) : (m.avg_life_days || 0))), backgroundColor: '#0A84FF', borderRadius: 3 },
              { label: 'Low', data: topF.map(m => Math.round(isHmr ? (m.min_life_hmr || m.avg_life_hmr || 0) : ((m.min_life_hmr || m.avg_life_hmr || 0) / 9))), backgroundColor: '#F0715E', borderRadius: 3 }
            ]
          },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'top', align: 'end', labels: { usePointStyle: true, boxWidth: 6, font: { size: 9.5 } } } }, scales: { x: baseScales.x, y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 } } } } }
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
        wb.charts.partLife = new Chart(c6.getContext('2d'), {
          type: 'bar',
          data: { labels: slK.length ? slK : ['Fleet Avg'], datasets: [{ label: `Life (${uLbl})`, data: slK.length ? slK.map(k => Math.round(slAcc[k].reduce((s, v) => s + v, 0) / slAcc[k].length)) : [Math.round(isHmr ? activeLifeItem.avg_life_hmr : activeLifeItem.avg_life_days)], backgroundColor: '#8B5CF6', borderRadius: 4 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: baseScales.x, y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 } } } } }
        });
      } else {
        const plot = plMcs.slice(0, 12);
        const maxV = plot.length ? plot[0].val : 0;
        const minV = plot.length ? plot[plot.length - 1].val : 0;
        wb.charts.partLife = new Chart(c6.getContext('2d'), {
          type: 'bar',
          data: { labels: plot.map(x => x.mc), datasets: [{ label: `Life (${uLbl})`, data: plot.map(x => x.val), backgroundColor: plot.map(x => x.val === maxV ? '#10B981' : (x.val === minV ? '#F0715E' : '#0A84FF')), borderRadius: 4 }] },
          options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: baseScales.x, y: { beginAtZero: true, grid: { color: '#F1F5F9' }, border: { display: false }, ticks: { font: { size: 9.5 } } } } }
        });
      }
    }

    // 7. ABP Planner Chart (Year Trend OR Slab Trend)
    const c7 = document.getElementById('wbChartAbpMain');
    if (c7 && res) {
      if (wb.abpChartTab === 'slab') {
        const slL = [...res.slabHistory.map(r => r.key.replace('SLAB ', 'S')), 'Next Plan'];
        wb.charts.abpMain = new Chart(c7.getContext('2d'), {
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
      } else {
        const nextLbl = b.state.abpHorizon === 'next_slab' ? 'NEXT SLAB' : 'ABP Y13';
        const histSlice = res.yearlyHistory.slice(-6);
        const lbls = [...histSlice.map(r => r.key.replace('YEAR ', 'Y')), nextLbl];
        wb.charts.abpMain = new Chart(c7.getContext('2d'), {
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
    }
  }

  function bindNodeEvents(layer) {
    const b = B();

    layer.querySelectorAll('.wb-node').forEach(nodeEl => {
      const id = nodeEl.getAttribute('data-wbid');
      nodeEl.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        if (wb.selectedNode !== id) { wb.selectedNode = id; updateNodeSelectionStyles(); }
      });
    });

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

    layer.querySelectorAll('[data-wbnav]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); b.switchView(btn.getAttribute('data-wbnav')); })
    );
    layer.querySelectorAll('[data-wbeq]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); b.setEquipmentFilter(btn.getAttribute('data-wbeq')); })
    );
    layer.querySelectorAll('[data-wbcat]').forEach(el =>
      el.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'category', catMode: el.getAttribute('data-wbcat') }); })
    );
    layer.querySelectorAll('[data-wbslab]').forEach(btn =>
      btn.addEventListener('click', (e) => { e.stopPropagation(); wb.selectedSlab = btn.getAttribute('data-wbslab'); render(); })
    );
    layer.querySelector('#btnWbOpenSlabDr')?.addEventListener('click', (e) => {
      e.stopPropagation();
      b.openSlabDrawer(b.state.equipment || 'ALL', b.state.mc || 'ALL', wb.selectedSlab || 'SLAB 4');
    });
    layer.querySelectorAll('[data-wbmat]').forEach(tr =>
      tr.addEventListener('click', (e) => { e.stopPropagation(); wb.selectedMat = tr.getAttribute('data-wbmat'); wb.selectedNode = 'part-life'; render(); })
    );
    layer.querySelectorAll('[data-wbmc]').forEach(tr =>
      tr.addEventListener('click', (e) => {
        e.stopPropagation();
        const mc = tr.getAttribute('data-wbmc');
        if (mc && mc !== '60243') b.openStudioModal({ type: 'machine', mc });
      })
    );

    layer.querySelector('#wbLifeMatSel')?.addEventListener('change', (e) => { wb.selectedMat = e.target.value; render(); });
    layer.querySelectorAll('[data-wblu]').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); wb.lifeUnit = btn.getAttribute('data-wblu'); render(); }));
    layer.querySelectorAll('[data-wblt]').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); wb.lifeTab = btn.getAttribute('data-wblt'); render(); }));
    layer.querySelector('#btnWbOpenPartLife')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (wb.selectedMat) b.openPartLifeFor(wb.selectedMat); else b.switchView('part-life');
    });

    layer.querySelectorAll('[data-wbhor]').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); b.setAbpHorizon(btn.getAttribute('data-wbhor')); }));
    layer.querySelectorAll('[data-wbabpch]').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); wb.abpChartTab = btn.getAttribute('data-wbabpch'); render(); }));
    layer.querySelector('#btnWbOpenHist')?.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'history', tab: 'history', cat: 'cap_fmc', mode: 'year' }); });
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

    layer.querySelectorAll('[data-wbvtab]').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); wb.vmiTab = btn.getAttribute('data-wbvtab'); render(); }));
    layer.querySelectorAll('[data-wbvf]').forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); wb.vmiFilter = btn.getAttribute('data-wbvf'); render(); }));
    layer.querySelectorAll('[data-wbabpmat]').forEach(tr =>
      tr.addEventListener('click', (e) => { e.stopPropagation(); b.openStudioModal({ type: 'material', mat: tr.getAttribute('data-wbabpmat') }); })
    );
  }

  // ==================== TWO-FINGER TRACKPAD SLIDE + PINCH ZOOM + DRAG ====================
  function initControls() {
    wb.inited = true;
    resetPositions();

    const vp = document.getElementById('wbViewport');
    if (vp) {
      // Mouse click-drag pan on empty canvas
      vp.addEventListener('mousedown', (e) => {
        if (e.target.closest('.wb-node')) return;
        wb.selectedNode = null;
        updateNodeSelectionStyles();
        wb.panning = true;
        vp.classList.add('panning');
        wb.panStart = { x: e.clientX, y: e.clientY, tx: wb.tx, ty: wb.ty };
      });

      // Laptop Touchpad Two-Finger Gesture:
      // - Normal two-finger swipe (!ctrlKey && !metaKey) => SLIDE / PAN smoothly in X & Y!
      // - Pinch-to-zoom on touchpad (ctrlKey || metaKey) => ZOOM smoothly toward cursor!
      vp.addEventListener('wheel', (e) => {
        const inTable = e.target.closest('.wb-mini-table-wrap');
        // Allow vertical scrolling inside a node's mini-table, while horizontal swipe still slides canvas
        if (inTable && !e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
          const canScrollY = inTable.scrollHeight > inTable.clientHeight + 2;
          if (canScrollY) return;
        }
        e.preventDefault();

        if (e.ctrlKey || e.metaKey) {
          // Trackpad pinch-to-zoom or Ctrl+Wheel zoom
          const rect = vp.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          const zoomDelta = Math.exp(-e.deltaY * 0.008);
          const nextScale = Math.max(0.34, Math.min(1.35, wb.scale * zoomDelta));
          const ratio = nextScale / wb.scale;
          wb.tx = Math.round(mx - (mx - wb.tx) * ratio);
          wb.ty = Math.round(my - (my - wb.ty) * ratio);
          wb.scale = nextScale;
          applyTransform(false);
        } else {
          // Smooth two-finger touchpad pan (horizontal + vertical)
          const mult = e.deltaMode === 1 ? 26 : 1.0;
          const dx = (e.shiftKey && e.deltaX === 0) ? e.deltaY * mult : e.deltaX * mult;
          const dy = (e.shiftKey && e.deltaX === 0) ? 0 : e.deltaY * mult;
          wb.tx = Math.round(wb.tx - dx);
          wb.ty = Math.round(wb.ty - dy);
          applyTransform(false);
        }
      }, { passive: false });

      // Touchscreen 1-finger / 2-finger pan + pinch support
      vp.addEventListener('touchstart', (e) => {
        if (e.target.closest('.wb-mini-table-wrap')) return;
        if (e.touches.length === 2) {
          const [t1, t2] = e.touches;
          wb.touchState = {
            mode: 'pinch',
            cx: (t1.clientX + t2.clientX) / 2,
            cy: (t1.clientY + t2.clientY) / 2,
            dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
            tx: wb.tx, ty: wb.ty, scale: wb.scale
          };
        } else if (e.touches.length === 1 && !e.target.closest('.wb-node')) {
          wb.touchState = { mode: 'pan', cx: e.touches[0].clientX, cy: e.touches[0].clientY, tx: wb.tx, ty: wb.ty };
        }
      }, { passive: true });

      vp.addEventListener('touchmove', (e) => {
        if (!wb.touchState) return;
        e.preventDefault();
        if (wb.touchState.mode === 'pinch' && e.touches.length === 2) {
          const [t1, t2] = e.touches;
          const ncx = (t1.clientX + t2.clientX) / 2;
          const ncy = (t1.clientY + t2.clientY) / 2;
          const ndist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          const nextScale = Math.max(0.34, Math.min(1.35, wb.touchState.scale * (ndist / Math.max(10, wb.touchState.dist))));
          wb.scale = nextScale;
          wb.tx = Math.round(wb.touchState.tx + (ncx - wb.touchState.cx));
          wb.ty = Math.round(wb.touchState.ty + (ncy - wb.touchState.cy));
          applyTransform(false);
        } else if (wb.touchState.mode === 'pan' && e.touches.length === 1) {
          wb.tx = Math.round(wb.touchState.tx + (e.touches[0].clientX - wb.touchState.cx));
          wb.ty = Math.round(wb.touchState.ty + (e.touches[0].clientY - wb.touchState.cy));
          applyTransform(false);
        }
      }, { passive: false });

      vp.addEventListener('touchend', () => { wb.touchState = null; });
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
      if (wb.dragging) { wb.dragging.nodeEl.classList.remove('dragging'); wb.dragging = null; drawEdges(); }
      if (wb.panning) { wb.panning = false; document.getElementById('wbViewport')?.classList.remove('panning'); }
    });

    const zoomStep = (mult) => {
      const v = document.getElementById('wbViewport');
      const cx = (v?.clientWidth || 1000) / 2;
      const cy = (v?.clientHeight || 600) / 2;
      const ns = Math.max(0.34, Math.min(1.35, wb.scale * mult));
      const r = ns / wb.scale;
      wb.tx = Math.round(cx - (cx - wb.tx) * r);
      wb.ty = Math.round(cy - (cy - wb.ty) * r);
      wb.scale = ns;
      applyTransform(true);
    };
    document.getElementById('btnWbZoomIn')?.addEventListener('click', () => zoomStep(1.16));
    document.getElementById('btnWbZoomOut')?.addEventListener('click', () => zoomStep(0.86));
    document.getElementById('btnWbFit')?.addEventListener('click', () => fitToNodes(null, true, 0.92));
    document.getElementById('btnWbReset')?.addEventListener('click', () => {
      resetPositions();
      wb.selectedNode = null;
      render();
      requestAnimationFrame(() => fitToNodes(['cap-fund', 'total-spend', 'slab-breakdown'], true, 0.84));
    });

    const FOCUS_GROUPS = {
      start: ['cap-fund', 'total-spend', 'slab-breakdown'],
      mid: ['slab-breakdown', 'fleet-machine', 'slab-materials', 'part-life'],
      abp: ['part-life', 'abp-planner', 'abp-vmi'],
      all: null
    };
    document.querySelectorAll('#wbFocusSeg .st-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-wbfocus') || 'start';
        document.querySelectorAll('#wbFocusSeg .st-seg-btn').forEach(x => x.classList.toggle('active', x === btn));
        fitToNodes(FOCUS_GROUPS[key], true, key === 'all' ? 0.92 : 0.84);
      });
    });

    // Open directly on Stage 1–3 at crisp, readable ~75-82% scale (ready to two-finger slide right!)
    requestAnimationFrame(() => setTimeout(() => fitToNodes(FOCUS_GROUPS.start, false, 0.82), 60));
  }

  window.KIM_STUDIO_WHITEBOARD = {
    render,
    fitToNodes
  };
})();
