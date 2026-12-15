// ============================================================================
// KIM ENTERPRISE ANALYTICS SUITE — ISOLATED SHELL & SHARED HELPERS
// Strictly read-only consumer of window.RECON_DATA. Zero edits to app.js.
// ============================================================================

(function () {
  // Official 10-Slab Contractual GST/ED-Excluded Base Rates (Rs/Hr, 80% Tata Steel share)
  // Extracted verbatim from Fund backup calculation (Cols P..AH)
  const CONTRACT_SLAB_RATES = {
    'HD785-7':   { step: 5000, rates: [109.33, 288.89, 843.56, 1430.22, 1722.67, 1328.89, 805.33, 1698.67, 2251.56, 560.89] },
    'WA900-3E0': { step: 5000, rates: [95.11, 567.11, 967.11, 1670.22, 1288.89, 1373.33, 2150.22, 1220.44, 2327.11, 2395.56] },
    'WD600-3':   { step: 3500, rates: [62.22, 203.56, 383.11, 605.33, 1053.33, 1215.11, 777.78, 820.44, 1644.44, 322.67] },
    'D275A-5R':  { step: 3000, rates: [102.22, 857.78, 521.78, 1791.11, 1902.22, 1628.44, 1552.89, 1046.22, 1694.22, 2059.56] },
    'GD825A-2':  { step: 3000, rates: [64.89, 112.00, 416.00, 1305.78, 1062.22, 1744.00, 894.22, 1115.56, 969.78, 289.78] },
    'HD465-7E0': { step: 3000, rates: [94.22, 104.00, 189.33, 344.00, 448.00, 2572.44, 457.78, 1069.33, 130.67, 551.11] }
  };

  const entState = {
    activePhase: 'phase1',
    currencyMode: 'M',
    darkMode: false,
    charts: {}
  };

  function getData() {
    return window.RECON_DATA || { fleetMeta: [], yearwiseCapValue: [], capConsumption: [] };
  }

  function fmtCur(val) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (entState.currencyMode === 'INR') {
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

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function gridColor() {
    return entState.darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(15,23,42,0.07)';
  }

  function surfaceColor() {
    return entState.darkMode ? '#131d31' : '#ffffff';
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

  function getRateForSmr(model, smr) {
    const cfg = CONTRACT_SLAB_RATES[model];
    if (!cfg) return 1000;
    const idx = Math.max(0, Math.min(cfg.rates.length - 1, Math.floor(Math.max(0, smr - 1) / cfg.step)));
    return cfg.rates[idx];
  }

  const phaseRenderers = {};

  function registerPhase(phaseId, renderFn) {
    phaseRenderers[phaseId] = renderFn;
  }

  function switchPhase(phaseId) {
    entState.activePhase = phaseId;
    document.querySelectorAll('#entPhaseNav .ent-phase-btn').forEach(b =>
      b.classList.toggle('active', b.getAttribute('data-phase') === phaseId)
    );
    document.querySelectorAll('.ent-panel').forEach(p =>
      p.classList.toggle('active', p.getAttribute('data-ent-panel') === phaseId)
    );
    if (typeof phaseRenderers[phaseId] === 'function') {
      phaseRenderers[phaseId]();
    }
    requestAnimationFrame(() => {
      Object.values(entState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  function rerenderActivePhase() {
    if (typeof phaseRenderers[entState.activePhase] === 'function') {
      phaseRenderers[entState.activePhase]();
    }
  }

  // Expose KIM AI Copilot read-only bridge on enterprise.html too
  window.__KIM_DASHBOARD_API = {
    getState: () => ({
      equipment: 'ALL', model: 'ALL', mc: 'ALL', year: 'ALL', slab: 'ALL', category: 'ALL',
      currencyMode: entState.currencyMode, darkMode: entState.darkMode, activeView: entState.activePhase
    }),
    switchView: (viewId) => {
      if (['phase1', 'phase2', 'phase3'].includes(viewId)) switchPhase(viewId);
      else window.location.href = 'index.html';
    },
    applyFilter: () => {}
  };

  window.KIM_ENTERPRISE = {
    state: entState,
    CONTRACT_SLAB_RATES,
    getData,
    fmtCur,
    fmtExact,
    fmtNum,
    esc,
    gridColor,
    surfaceColor,
    downloadCsv,
    getRateForSmr,
    registerPhase,
    switchPhase,
    rerenderActivePhase
  };

  window.addEventListener('DOMContentLoaded', () => {
    if (window.Chart) {
      Chart.defaults.font.family = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      Chart.defaults.color = '#64748b';
    }

    document.querySelectorAll('#entPhaseNav .ent-phase-btn').forEach(btn => {
      btn.addEventListener('click', () => switchPhase(btn.getAttribute('data-phase')));
    });

    document.getElementById('entBtnCurrency')?.addEventListener('click', () => {
      entState.currencyMode = entState.currencyMode === 'M' ? 'INR' : 'M';
      document.getElementById('entCurrencyLabel').textContent = entState.currencyMode === 'M' ? 'Millions (M)' : '₹ Cr / Lakhs';
      rerenderActivePhase();
    });

    document.getElementById('entBtnTheme')?.addEventListener('click', () => {
      entState.darkMode = !entState.darkMode;
      document.body.classList.toggle('dark-mode', entState.darkMode);
      document.getElementById('entThemeIcon').className = entState.darkMode ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      rerenderActivePhase();
    });

    // Support direct hash links like enterprise.html#phase2
    const hash = (window.location.hash || '').replace('#', '');
    if (['phase1', 'phase2', 'phase3'].includes(hash)) {
      switchPhase(hash);
    } else {
      switchPhase('phase1');
    }
  });
})();
