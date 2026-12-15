// ============================================================================
// PHASE 1: CONTRACT GOVERNANCE & AUDIT COMPLIANCE
//   Feature #4 — Automated SLA Penalty & Contractor Variance Tracker
//   Feature #6 — Non-FMC & GET Outlier Audit Drilldown
// Strictly isolated from app.js; reads window.RECON_DATA via window.KIM_ENTERPRISE
// ============================================================================

(function () {
  const E = window.KIM_ENTERPRISE;
  if (!E) return;

  const state = {
    initialized: false,
    slaMode: 'unit', // 'unit' | 'pooled' | 'slab'
    contractorShare: 100,
    graceBand: 0,
    equipFilter: 'ALL',
    auditBucket: 'non_fleet', // 'non_fleet' | 'outliers' | 'hygiene'
    auditThreshold: 1000000,
    auditCat: 'ALL',
    auditSearch: '',
    lastSlaRows: [],
    lastAuditRows: []
  };

  function getFleetSet(data) {
    return new Set((data.fleetMeta || []).map(f => f.mc));
  }

  function formatThresholdLabel(val) {
    if (val >= 1e6) return `₹${(val / 1e5).toFixed(1)} L (₹${(val / 1e6).toFixed(2)}M)`;
    return `₹${(val / 1e5).toFixed(1)} L`;
  }

  function initControlsOnce() {
    if (state.initialized) return;
    state.initialized = true;

    const data = E.getData();
    const equipSel = document.getElementById('slaEquipFilter');
    if (equipSel) {
      const equips = [...new Set((data.fleetMeta || []).map(f => f.equipment))].sort();
      equips.forEach(eq => {
        const count = data.fleetMeta.filter(f => f.equipment === eq).length;
        const opt = document.createElement('option');
        opt.value = eq;
        opt.textContent = `${eq} (${count} ${count === 1 ? 'Unit' : 'Units'})`;
        equipSel.appendChild(opt);
      });
      equipSel.addEventListener('change', () => {
        state.equipFilter = equipSel.value;
        renderSlaTracker();
      });
    }

    document.querySelectorAll('#slaSettlementPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.slaMode = btn.getAttribute('data-mode');
        document.querySelectorAll('#slaSettlementPills .seg-btn').forEach(b =>
          b.classList.toggle('active', b === btn)
        );
        renderSlaTracker();
      });
    });

    const shareInput = document.getElementById('slaContractorShare');
    if (shareInput) {
      shareInput.addEventListener('input', () => {
        state.contractorShare = Number(shareInput.value);
        document.getElementById('slaShareVal').textContent = `${state.contractorShare}%`;
        renderSlaTracker();
      });
    }

    const graceInput = document.getElementById('slaGraceBand');
    if (graceInput) {
      graceInput.addEventListener('input', () => {
        state.graceBand = Number(graceInput.value);
        document.getElementById('slaGraceVal').textContent = `${state.graceBand}%`;
        renderSlaTracker();
      });
    }

    document.querySelectorAll('#auditBucketPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.auditBucket = btn.getAttribute('data-bucket');
        document.querySelectorAll('#auditBucketPills .seg-btn').forEach(b =>
          b.classList.toggle('active', b === btn)
        );
        renderAuditDrilldown();
      });
    });

    const threshInput = document.getElementById('auditThreshold');
    if (threshInput) {
      threshInput.addEventListener('input', () => {
        state.auditThreshold = Number(threshInput.value);
        document.getElementById('auditThreshVal').textContent = formatThresholdLabel(state.auditThreshold);
        renderAuditDrilldown();
      });
    }

    const catSel = document.getElementById('auditCatFilter');
    if (catSel) {
      catSel.addEventListener('change', () => {
        state.auditCat = catSel.value;
        renderAuditDrilldown();
      });
    }

    const searchInput = document.getElementById('auditSearch');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        state.auditSearch = searchInput.value.trim().toLowerCase();
        renderAuditDrilldown();
      });
    }

    document.getElementById('btnExportSlaCsv')?.addEventListener('click', () => {
      const headers = [
        'M/C Sl. No.', 'Equipment', 'Model', 'Cust No', 'Settlement Mode',
        'CAP Fund (INR)', 'FMC Spend (INR)', 'Net Balance (INR)', 'Utilization %',
        'Grace Band %', 'Contractor Share %', 'Contractor Liability (INR)', 'SLA Status'
      ];
      const rows = state.lastSlaRows.map(r => [
        r.mc, r.equipment, r.model, r.custNo, state.slaMode.toUpperCase(),
        r.capValue.toFixed(2), r.fmc.toFixed(2), r.netBalance.toFixed(2), r.utilPct.toFixed(2),
        state.graceBand, state.contractorShare, r.liability.toFixed(2), r.statusText
      ]);
      E.downloadCsv(`KIM_SLA_Settlement_${state.slaMode}.csv`, headers, rows);
    });

    document.getElementById('btnExportAuditCsv')?.addEventListener('click', () => {
      const headers = [
        'Sl No', 'Invoice Date', 'PO No', 'Invoice No', 'M/C / Asset', 'Equipment', 'Model',
        'Category', 'Slab', 'Material', 'Description', 'Qty', 'Amount (INR)', 'Z-Score', 'Audit Flag'
      ];
      const rows = state.lastAuditRows.map(r => [
        r.sl_no, r.inv_date || 'MISSING', r.po_no, r.inv_no, r.mc, r.equipment, r.model,
        r.category, r.slab, r.material, r.description, r.qty,
        (Number(r.total_consumption) || 0).toFixed(2),
        r._zScore !== null ? r._zScore.toFixed(2) : '',
        r._auditFlag
      ]);
      E.downloadCsv(`KIM_Audit_Compliance_${state.auditBucket}.csv`, headers, rows);
    });
  }

  // ==========================================================================
  // FEATURE #4 — AUTOMATED SLA PENALTY & CONTRACTOR VARIANCE TRACKER
  // ==========================================================================
  function renderSlaTracker() {
    const data = E.getData();
    const fleet = (data.fleetMeta || []).filter(f =>
      state.equipFilter === 'ALL' || f.equipment === state.equipFilter
    );
    const fleetMcs = new Set(fleet.map(f => f.mc));

    const capByMc = {};
    const fmcByMc = {};
    const capByMcSlab = {};
    const fmcByMcSlab = {};

    (data.yearwiseCapValue || []).forEach(r => {
      if (!fleetMcs.has(r.mc)) return;
      capByMc[r.mc] = (capByMc[r.mc] || 0) + (Number(r.cap_value) || 0);
      const key = `${r.mc}||${r.slab || 'Unassigned'}`;
      capByMcSlab[key] = (capByMcSlab[key] || 0) + (Number(r.cap_value) || 0);
    });

    (data.capConsumption || []).forEach(r => {
      if (r.category !== 'Cap Consumption') return;
      if (!fleetMcs.has(r.mc)) return;
      fmcByMc[r.mc] = (fmcByMc[r.mc] || 0) + (Number(r.total_consumption) || 0);
      const key = `${r.mc}||${r.slab || 'Unassigned'}`;
      fmcByMcSlab[key] = (fmcByMcSlab[key] || 0) + (Number(r.total_consumption) || 0);
    });

    const graceMult = 1 + state.graceBand / 100;
    const shareFrac = state.contractorShare / 100;

    let totalCap = 0;
    let totalFmc = 0;
    let grossUnitOverrun = 0;
    let grossUnitSurplus = 0;
    let overrunUnits = 0;
    let surplusUnits = 0;

    const unitRows = fleet.map(f => {
      const capValue = capByMc[f.mc] || 0;
      const fmc = fmcByMc[f.mc] || 0;
      const netBalance = capValue - fmc;
      const utilPct = capValue > 0 ? (fmc / capValue) * 100 : 0;

      totalCap += capValue;
      totalFmc += fmc;
      if (netBalance < 0) {
        grossUnitOverrun += Math.abs(netBalance);
        overrunUnits++;
      } else {
        grossUnitSurplus += netBalance;
        surplusUnits++;
      }

      // Compute Slab-Wise capped overrun for this machine
      const slabKeys = new Set([
        ...Object.keys(capByMcSlab).filter(k => k.startsWith(f.mc + '||')),
        ...Object.keys(fmcByMcSlab).filter(k => k.startsWith(f.mc + '||'))
      ]);
      let slabOverrun = 0;
      slabKeys.forEach(k => {
        const sCap = capByMcSlab[k] || 0;
        const sFmc = fmcByMcSlab[k] || 0;
        const allowed = sCap * graceMult;
        if (sFmc > allowed) slabOverrun += (sFmc - allowed);
      });

      const unitAllowed = capValue * graceMult;
      const unitOverrun = Math.max(0, fmc - unitAllowed);

      return {
        mc: f.mc,
        equipment: f.equipment,
        model: f.model,
        custNo: f.cust_no,
        capValue,
        fmc,
        netBalance,
        utilPct,
        unitOverrun,
        slabOverrun,
        liability: 0,
        statusText: '',
        statusClass: ''
      };
    });

    const fleetNetBalance = totalCap - totalFmc;
    const fleetPooledOverrun = Math.max(0, totalFmc - totalCap * graceMult);
    const totalGrossUnitOverrunAfterGrace = unitRows.reduce((s, r) => s + r.unitOverrun, 0);

    let totalLiability = 0;
    unitRows.forEach(r => {
      if (state.slaMode === 'unit') {
        r.liability = r.unitOverrun * shareFrac;
      } else if (state.slaMode === 'slab') {
        r.liability = r.slabOverrun * shareFrac;
      } else {
        // Fleet-pooled: allocate pooled liability pro-rata across overrun units
        if (fleetPooledOverrun > 0 && grossUnitOverrun > 0 && r.netBalance < 0) {
          r.liability = (Math.abs(r.netBalance) / grossUnitOverrun) * fleetPooledOverrun * shareFrac;
        } else {
          r.liability = 0;
        }
      }
      totalLiability += r.liability;

      if (r.mc === '60243') {
        r.statusText = 'Retired (Surplus)';
        r.statusClass = 'badge-neutral';
      } else if (r.liability > 0) {
        r.statusText = 'SLA Breach';
        r.statusClass = 'badge-red';
      } else if (r.netBalance < 0) {
        r.statusText = 'Within Grace';
        r.statusClass = 'badge-amber';
      } else {
        r.statusText = 'CAP Surplus';
        r.statusClass = 'badge-green';
      }
    });

    // Sort worst net balance first
    unitRows.sort((a, b) => a.netBalance - b.netBalance);
    state.lastSlaRows = unitRows;

    const modeLabels = {
      unit: 'Per-Machine Capped',
      pooled: 'Fleet-Pooled Netting',
      slab: 'Slab-Wise Capped'
    };

    const utilFleet = totalCap > 0 ? (totalFmc / totalCap) * 100 : 0;

    // Render 4 KPI Cards
    const kpiRow = document.getElementById('slaKpiRow');
    if (kpiRow) {
      kpiRow.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Allocated CAP Fund</span><span class="kpi-icon blue"><i class="fa-solid fa-vault"></i></span></div>
          <div class="kpi-value">${E.fmtCur(totalCap)}</div>
          <div class="kpi-sub">FMC Spend: <strong>${E.fmtCur(totalFmc)}</strong> (${utilFleet.toFixed(1)}% Util.)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Fleet-Pooled Net Balance</span><span class="kpi-icon ${fleetNetBalance < 0 ? 'red' : 'green'}"><i class="fa-solid fa-scale-unbalanced"></i></span></div>
          <div class="kpi-value ${fleetNetBalance < 0 ? 'text-danger' : 'text-success'}">${E.fmtCur(fleetNetBalance)}</div>
          <div class="kpi-sub">${surplusUnits} Surplus (+${E.fmtCur(grossUnitSurplus)}) vs ${overrunUnits} Overrun</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Gross Per-Machine Overrun</span><span class="kpi-icon amber"><i class="fa-solid fa-triangle-exclamation"></i></span></div>
          <div class="kpi-value text-danger">-${E.fmtCur(grossUnitOverrun)}</div>
          <div class="kpi-sub">After ${state.graceBand}% grace: <strong>${E.fmtCur(totalGrossUnitOverrunAfterGrace)}</strong></div>
        </div>
        <div class="kpi-card" style="border-color:rgba(26,115,232,0.35);">
          <div class="kpi-top"><span class="kpi-label">L&amp;T Contractor Liability</span><span class="kpi-icon purple"><i class="fa-solid fa-gavel"></i></span></div>
          <div class="kpi-value" style="color:var(--brand-blue);">${E.fmtCur(totalLiability)}</div>
          <div class="kpi-sub">${modeLabels[state.slaMode]} • ${state.contractorShare}% Share</div>
        </div>
      `;
    }

    // Render Exposure Chart
    const canvas = document.getElementById('chartSlaExposure');
    if (canvas && window.Chart) {
      if (E.state.charts.slaExposure) E.state.charts.slaExposure.destroy();

      const labels = unitRows.map(r => `${r.mc} (${r.equipment.split(' ')[0]})`);
      const netVals = unitRows.map(r => Number((r.netBalance / 1e6).toFixed(2)));
      const liabVals = unitRows.map(r => Number((-r.liability / 1e6).toFixed(2)));

      E.state.charts.slaExposure = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: 'Net CAP Balance (₹M)',
              data: netVals,
              backgroundColor: netVals.map(v => v < 0 ? 'rgba(239, 68, 68, 0.82)' : 'rgba(16, 185, 129, 0.82)'),
              borderRadius: 5,
              borderSkipped: false
            },
            {
              label: 'Recoverable L&T Liability (₹M)',
              data: liabVals,
              backgroundColor: 'rgba(26, 115, 232, 0.85)',
              borderRadius: 5,
              borderSkipped: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          indexAxis: 'y',
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 11, font: { size: 11, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const raw = Math.abs(ctx.raw);
                  if (ctx.datasetIndex === 1) return `L&T Liability: ₹${raw.toFixed(2)}M`;
                  return `Net Balance: ${ctx.raw < 0 ? '-' : '+'}₹${raw.toFixed(2)}M`;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { color: E.gridColor() },
              ticks: { callback: v => `₹${v}M`, font: { size: 10.5 } }
            },
            y: {
              grid: { display: false },
              ticks: { font: { size: 10.5, weight: 600 } }
            }
          }
        }
      });
    }

    // Render Scorecard Table
    const tbody = document.getElementById('tbodySlaScorecard');
    const tfoot = document.getElementById('tfootSlaScorecard');
    if (tbody) {
      tbody.innerHTML = unitRows.map(r => `
        <tr>
          <td><strong>${E.esc(r.mc)}</strong><div style="font-size:10px;color:var(--text-muted);">${E.esc(r.custNo)}</div></td>
          <td>${E.esc(r.equipment)}<div style="font-size:10px;color:var(--text-muted);">${E.esc(r.model)}</div></td>
          <td class="num">${E.fmtCur(r.capValue)}</td>
          <td class="num">${E.fmtCur(r.fmc)}</td>
          <td class="num ${r.netBalance < 0 ? 'text-danger' : 'text-success'}" style="font-weight:700;">${E.fmtCur(r.netBalance)}</td>
          <td class="num" style="font-weight:700; color:${r.liability > 0 ? 'var(--brand-blue)' : 'var(--text-muted)'};">${r.liability > 0 ? E.fmtCur(r.liability) : '—'}</td>
          <td><span class="badge ${r.statusClass}">${E.esc(r.statusText)}</span></td>
        </tr>
      `).join('');
    }
    if (tfoot) {
      tfoot.innerHTML = `
        <tr style="background:var(--bg-subtle); font-weight:700;">
          <td colspan="2">TOTAL (${unitRows.length} Units)</td>
          <td class="num">${E.fmtCur(totalCap)}</td>
          <td class="num">${E.fmtCur(totalFmc)}</td>
          <td class="num ${fleetNetBalance < 0 ? 'text-danger' : 'text-success'}">${E.fmtCur(fleetNetBalance)}</td>
          <td class="num" style="color:var(--brand-blue);">${E.fmtCur(totalLiability)}</td>
          <td><span class="badge badge-blue">${E.esc(modeLabels[state.slaMode])}</span></td>
        </tr>
      `;
    }
  }

  // ==========================================================================
  // FEATURE #6 — NON-FMC & GET OUTLIER AUDIT DRILLDOWN
  // ==========================================================================
  function renderAuditDrilldown() {
    const data = E.getData();
    const allLines = data.capConsumption || [];
    const fleetSet = getFleetSet(data);

    // Precompute Non-Cap and GET mean/std for Z-scores
    const catStats = {};
    ['NON-Cap Consumption', 'GET'].forEach(cat => {
      const vals = allLines.filter(r => r.category === cat).map(r => Number(r.total_consumption) || 0);
      const mean = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
      const variance = vals.length ? vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length : 1;
      catStats[cat] = { mean, std: Math.sqrt(variance) || 1 };
    });

    const nonFleetAll = allLines.filter(r => !fleetSet.has(r.mc));
    const nonFleetTotal = nonFleetAll.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);

    // Update Non-Fleet pill count dynamically
    const nfBtn = document.querySelector('#auditBucketPills .seg-btn[data-bucket="non_fleet"]');
    if (nfBtn) nfBtn.textContent = `Non-Fleet Lines (${nonFleetAll.length})`;

    let candidateRows = [];
    if (state.auditBucket === 'non_fleet') {
      candidateRows = nonFleetAll.map(r => ({
        ...r,
        _zScore: catStats[r.category] ? ((Number(r.total_consumption) || 0) - catStats[r.category].mean) / catStats[r.category].std : null,
        _auditFlag: r.mc === '45309' ? 'Non-Fleet Dozer GET' : 'Non-KIM Asset'
      }));
    } else if (state.auditBucket === 'outliers') {
      candidateRows = allLines
        .filter(r => (r.category === 'NON-Cap Consumption' || r.category === 'GET'))
        .filter(r => (Number(r.total_consumption) || 0) >= state.auditThreshold)
        .map(r => {
          const st = catStats[r.category];
          const z = st ? ((Number(r.total_consumption) || 0) - st.mean) / st.std : 0;
          return {
            ...r,
            _zScore: z,
            _auditFlag: z >= 5 ? `Extreme Spike (Z=${z.toFixed(1)})` : `High-Value PO (Z=${z.toFixed(1)})`
          };
        });
    } else {
      // Data Hygiene bucket: blank inv_date, Sl No 206 resolved missing date, unassigned slab/year, or zero/neg amounts
      const seen = new Set();
      allLines.forEach(r => {
        let flag = null;
        if (!r.inv_date || r.inv_date === '') {
          flag = 'Missing Source Invoice Date';
        } else if (Number(r.sl_no) === 206) {
          flag = 'Source Blank Date (Resolved via Inv 67002970)';
        } else if (r.slab === 'Unassigned' || r.year === 'Unassigned') {
          flag = !fleetSet.has(r.mc) ? 'Non-Fleet Unassigned Slab' : 'Unmapped Year / Slab';
        } else if ((Number(r.total_consumption) || 0) <= 0 || (Number(r.qty) || 0) <= 0) {
          flag = 'Zero / Negative Amount or Qty';
        }
        if (flag && !seen.has(r.sl_no)) {
          seen.add(r.sl_no);
          candidateRows.push({ ...r, _zScore: null, _auditFlag: flag });
        }
      });
    }

    // Apply category & text filters
    const filtered = candidateRows.filter(r => {
      if (state.auditCat !== 'ALL' && r.category !== state.auditCat) return false;
      if (state.auditSearch) {
        const hay = `${r.mc} ${r.equipment} ${r.model} ${r.material} ${r.description} ${r.po_no} ${r.inv_no} ${r._auditFlag}`.toLowerCase();
        if (!hay.includes(state.auditSearch)) return false;
      }
      return true;
    }).sort((a, b) => (Number(b.total_consumption) || 0) - (Number(a.total_consumption) || 0));

    state.lastAuditRows = filtered;

    const flaggedSum = filtered.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const maxRow = filtered[0] || null;
    const shareOfAllLines = allLines.length ? ((filtered.length / allLines.length) * 100).toFixed(2) : '0.00';

    // Render 4 Audit KPIs
    const kpiRow = document.getElementById('auditKpiRow');
    if (kpiRow) {
      kpiRow.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Flagged Audit Lines</span><span class="kpi-icon red"><i class="fa-solid fa-flag"></i></span></div>
          <div class="kpi-value">${E.fmtNum(filtered.length)}</div>
          <div class="kpi-sub">${shareOfAllLines}% of ${E.fmtNum(allLines.length)} total PO lines</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Flagged Audit Exposure</span><span class="kpi-icon amber"><i class="fa-solid fa-indian-rupee-sign"></i></span></div>
          <div class="kpi-value">${E.fmtCur(flaggedSum)}</div>
          <div class="kpi-sub">Active view: <strong>${state.auditBucket.replace('_', ' ').toUpperCase()}</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Non-Fleet Leakage (Fixed)</span><span class="kpi-icon purple"><i class="fa-solid fa-ban"></i></span></div>
          <div class="kpi-value">${E.fmtCur(nonFleetTotal)}</div>
          <div class="kpi-sub">${nonFleetAll.length} lines (45309, Excavator, Reclaimer, -)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Largest Single Flagged PO</span><span class="kpi-icon blue"><i class="fa-solid fa-arrow-up-right-dots"></i></span></div>
          <div class="kpi-value">${maxRow ? E.fmtCur(maxRow.total_consumption) : '—'}</div>
          <div class="kpi-sub">${maxRow ? `${E.esc(maxRow.mc)} • ${E.esc(String(maxRow.description || '').slice(0, 26))}` : 'No matching lines'}</div>
        </div>
      `;
    }

    // Render Scatter Plot (Date Year vs Amount)
    const canvas = document.getElementById('chartAuditScatter');
    if (canvas && window.Chart) {
      if (E.state.charts.auditScatter) E.state.charts.auditScatter.destroy();

      const toYearFloat = (dateStr) => {
        if (!dateStr || !/^\d{4}-\d{2}/.test(dateStr)) return 2016.0;
        const [y, m] = dateStr.split('-').map(Number);
        return Number((y + ((m || 1) - 1) / 12).toFixed(2));
      };

      const ptsNonCap = [];
      const ptsGet = [];
      const ptsOther = [];

      filtered.slice(0, 250).forEach(r => {
        const pt = {
          x: toYearFloat(r.inv_date),
          y: Number(((Number(r.total_consumption) || 0) / 1e6).toFixed(3)),
          meta: r
        };
        if (!fleetSet.has(r.mc)) ptsOther.push(pt);
        else if (r.category === 'GET') ptsGet.push(pt);
        else ptsNonCap.push(pt);
      });

      const datasets = [
        {
          label: 'NON-Cap (NON-FMC)',
          data: ptsNonCap,
          backgroundColor: 'rgba(245, 158, 11, 0.85)',
          pointRadius: 5.5,
          pointHoverRadius: 8
        },
        {
          label: 'GET Spares',
          data: ptsGet,
          backgroundColor: 'rgba(139, 92, 246, 0.85)',
          pointRadius: 5.5,
          pointHoverRadius: 8
        },
        {
          label: 'Non-Fleet / Excluded Asset',
          data: ptsOther,
          backgroundColor: 'rgba(239, 68, 68, 0.92)',
          pointStyle: 'triangle',
          pointRadius: 7.5,
          pointHoverRadius: 10
        }
      ];

      E.state.charts.auditScatter = new Chart(canvas.getContext('2d'), {
        type: 'scatter',
        data: { datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 11, font: { size: 11, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const m = ctx.raw.meta;
                  return [
                    `${m.mc} (${m.category}) — ${E.fmtExact(m.total_consumption)}`,
                    `${m.inv_date || 'NO DATE'} | PO: ${m.po_no}`,
                    `${String(m.description || '').slice(0, 44)}`
                  ];
                }
              }
            }
          },
          scales: {
            x: {
              type: 'linear',
              min: 2015,
              max: 2027,
              grid: { color: E.gridColor() },
              ticks: { stepSize: 1, callback: v => String(Math.round(v)), font: { size: 10.5 } },
              title: { display: true, text: 'Invoice Year', font: { size: 11, weight: 600 } }
            },
            y: {
              beginAtZero: true,
              grid: { color: E.gridColor() },
              ticks: { callback: v => `₹${v}M`, font: { size: 10.5 } },
              title: { display: true, text: 'Single PO Line Amount (₹M)', font: { size: 11, weight: 600 } }
            }
          }
        }
      });
    }

    // Render Audit Ledger Table
    const tbody = document.getElementById('tbodyAuditLedger');
    if (tbody) {
      if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:24px; color:var(--text-muted);">No audit records match the active threshold and search filter.</td></tr>`;
      } else {
        const displayRows = filtered.slice(0, 200);
        tbody.innerHTML = displayRows.map(r => {
          const catBadge = r.category === 'GET' ? 'badge-purple' : (r.category === 'NON-Cap Consumption' ? 'badge-amber' : 'badge-blue');
          const flagBadge = !fleetSet.has(r.mc) || !r.inv_date ? 'badge-red' : 'badge-amber';
          return `
            <tr>
              <td style="white-space:nowrap;">${r.inv_date ? E.esc(r.inv_date) : '<span class="badge badge-red">MISSING</span>'}</td>
              <td><strong>${E.esc(r.mc)}</strong><div style="font-size:10px;color:var(--text-muted);">${E.esc(r.model || r.equipment)}</div></td>
              <td><span class="badge ${catBadge}">${r.category === 'NON-Cap Consumption' ? 'NON-FMC' : E.esc(r.category)}</span></td>
              <td><div style="font-weight:600;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${E.esc(r.description)}">${E.esc(r.description)}</div><div style="font-size:10px;color:var(--text-muted);">${E.esc(r.material)} • PO ${E.esc(r.po_no)}</div></td>
              <td class="num">${E.fmtNum(r.qty)}</td>
              <td class="num" style="font-weight:700;">${E.fmtExact(r.total_consumption)}</td>
              <td><span class="badge ${flagBadge}">${E.esc(r._auditFlag)}</span></td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  function renderPhase1() {
    initControlsOnce();
    renderSlaTracker();
    renderAuditDrilldown();
  }

  E.registerPhase('phase1', renderPhase1);
})();
