// ============================================================================
// PHASE 2: OPERATIONAL RISK & FINANCIAL SENSITIVITY
//   Feature #2 — VMI Stock Deficit & Critical Spares Heatmap
//   Feature #3 — Multi-Currency Parity & USD Sensitivity Slider
// Strictly isolated from app.js; reads window.RECON_DATA via window.KIM_ENTERPRISE
// ============================================================================

(function () {
  const E = window.KIM_ENTERPRISE;
  if (!E) return;

  const SLABS = ['SLAB 1', 'SLAB 2', 'SLAB 3', 'SLAB 4', 'SLAB 5', 'SLAB 6', 'SLAB 7', 'SLAB 8', 'SLAB 9'];
  const BASE_USD_INR = 42.0;
  const CURRENT_PARITY = 2.09;

  const state = {
    initialized: false,
    heatmapMetric: 'spend', // 'spend' | 'lines' | 'unmapped'
    selectedCell: null,     // { equipment, slab } | null
    fxScope: 'forward',     // 'forward' | 'historical'
    simUsd: 87.78,
    lastVmiExportRows: []
  };

  function initControlsOnce() {
    if (state.initialized) return;
    state.initialized = true;

    document.querySelectorAll('#vmiHeatmapMetricPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.heatmapMetric = btn.getAttribute('data-hmetric');
        document.querySelectorAll('#vmiHeatmapMetricPills .seg-btn').forEach(b =>
          b.classList.toggle('active', b === btn)
        );
        renderVmiHeatmap();
      });
    });

    document.getElementById('btnResetHeatmapCell')?.addEventListener('click', () => {
      state.selectedCell = null;
      renderVmiHeatmap();
    });

    document.getElementById('btnExportVmiHeatmapCsv')?.addEventListener('click', () => {
      const headers = [
        'UMC / Material', 'Product Description', 'Equipment Scope', 'Affected Slabs',
        'Machines', 'Flagged Lines', 'Worst VMI Status', 'Spend At Risk (INR)', 'Risk Tier'
      ];
      const rows = state.lastVmiExportRows.map(r => [
        r.material, r.description, r.equipments, r.slabs, r.machines,
        r.lines, r.worstVmi === null ? 'UNMAPPED' : r.worstVmi, r.spend.toFixed(2), r.tier
      ]);
      const suffix = state.selectedCell
        ? `${state.selectedCell.equipment}_${state.selectedCell.slab}`.replace(/\s+/g, '_')
        : 'ALL_FLEET';
      E.downloadCsv(`KIM_VMI_Critical_Spares_${suffix}.csv`, headers, rows);
    });

    document.querySelectorAll('#fxScopePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.fxScope = btn.getAttribute('data-fxscope');
        document.querySelectorAll('#fxScopePills .seg-btn').forEach(b =>
          b.classList.toggle('active', b === btn)
        );
        renderFxSensitivity();
      });
    });

    const slider = document.getElementById('fxUsdSlider');
    if (slider) {
      slider.addEventListener('input', () => {
        state.simUsd = Number(slider.value);
        syncPresetChips();
        renderFxSensitivity();
      });
    }

    document.querySelectorAll('#fxPresetBtns .ent-fx-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const usd = Number(chip.getAttribute('data-usd'));
        state.simUsd = usd;
        if (slider) slider.value = usd;
        syncPresetChips();
        renderFxSensitivity();
      });
    });
  }

  function syncPresetChips() {
    document.querySelectorAll('#fxPresetBtns .ent-fx-chip').forEach(chip => {
      const target = Number(chip.getAttribute('data-usd'));
      chip.classList.toggle('active', Math.abs(target - state.simUsd) < 0.05);
    });
  }

  // ==========================================================================
  // FEATURE #2 — VMI STOCK DEFICIT & CRITICAL SPARES HEATMAP
  // ==========================================================================
  function renderVmiHeatmap() {
    const data = E.getData();
    const allLines = data.capConsumption || [];
    const fleetEquips = [...new Set((data.fleetMeta || []).map(f => f.equipment))];
    const orderedEquips = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER']
      .filter(eq => fleetEquips.includes(eq));
    fleetEquips.forEach(eq => { if (!orderedEquips.includes(eq)) orderedEquips.push(eq); });

    const trackedLines = allLines.filter(r => r.vmi_status !== null && r.vmi_status !== undefined);
    const deficitLines = trackedLines.filter(r => Number(r.vmi_status) < 0);
    const unmappedLines = allLines.filter(r => r.vmi_status === null || r.vmi_status === undefined);

    const totalDeficitSpend = deficitLines.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const slab47Deficits = deficitLines.filter(r => r.slab === 'SLAB 4' || r.slab === 'SLAB 7');
    const slab47Spend = slab47Deficits.reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const slab47Share = totalDeficitSpend > 0 ? (slab47Spend / totalDeficitSpend) * 100 : 0;

    // 4 KPI Cards
    const kpiBox = document.getElementById('vmiHeatmapKpis');
    if (kpiBox) {
      kpiBox.innerHTML = `
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Confirmed VMI Deficits</span><span class="kpi-icon red"><i class="fa-solid fa-boxes-stacked"></i></span></div>
          <div class="kpi-value text-danger">${E.fmtNum(deficitLines.length)} Lines</div>
          <div class="kpi-sub">${((deficitLines.length / Math.max(1, trackedLines.length)) * 100).toFixed(1)}% of ${E.fmtNum(trackedLines.length)} tracked VMI lines</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Deficit Spend At Risk</span><span class="kpi-icon amber"><i class="fa-solid fa-fire"></i></span></div>
          <div class="kpi-value">${E.fmtCur(totalDeficitSpend)}</div>
          <div class="kpi-sub">Confirmed negative VMI stock balance exposure</div>
        </div>
        <div class="kpi-card" style="border-color:rgba(239,68,68,0.35);">
          <div class="kpi-top"><span class="kpi-label">SLAB 4 &amp; SLAB 7 Bottleneck</span><span class="kpi-icon red"><i class="fa-solid fa-triangle-exclamation"></i></span></div>
          <div class="kpi-value text-danger">${slab47Share.toFixed(1)}% Share</div>
          <div class="kpi-sub">${E.fmtNum(slab47Deficits.length)} lines • <strong>${E.fmtCur(slab47Spend)}</strong> in major overhaul slabs</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Unmapped VMI Lines</span><span class="kpi-icon blue"><i class="fa-solid fa-circle-question"></i></span></div>
          <div class="kpi-value">${E.fmtNum(unmappedLines.length)} Lines</div>
          <div class="kpi-sub">Separated cleanly (no VMI master status in ERP)</div>
        </div>
      `;
    }

    // Build Equipment × Slab matrix
    const sourceLines = state.heatmapMetric === 'unmapped' ? unmappedLines : deficitLines;
    const matrix = {};
    orderedEquips.forEach(eq => {
      matrix[eq] = {};
      SLABS.forEach(sl => {
        matrix[eq][sl] = { lines: 0, spend: 0 };
      });
    });

    sourceLines.forEach(r => {
      if (!matrix[r.equipment] || !matrix[r.equipment][r.slab]) return;
      matrix[r.equipment][r.slab].lines += 1;
      matrix[r.equipment][r.slab].spend += Number(r.total_consumption) || 0;
    });

    let maxCellVal = 0;
    orderedEquips.forEach(eq => {
      SLABS.forEach(sl => {
        const v = state.heatmapMetric === 'spend' ? matrix[eq][sl].spend : matrix[eq][sl].lines;
        if (v > maxCellVal) maxCellVal = v;
      });
    });

    const getHeatLevel = (val) => {
      if (val <= 0 || maxCellVal <= 0) return 0;
      const ratio = val / maxCellVal;
      if (ratio >= 0.72) return 5;
      if (ratio >= 0.45) return 4;
      if (ratio >= 0.24) return 3;
      if (ratio >= 0.10) return 2;
      return 1;
    };

    // Build HTML heatmap table
    const container = document.getElementById('vmiHeatmapContainer');
    if (container) {
      const colTotals = {};
      SLABS.forEach(sl => { colTotals[sl] = { lines: 0, spend: 0 }; });

      const bodyHtml = orderedEquips.map(eq => {
        let rowLines = 0;
        let rowSpend = 0;
        const cells = SLABS.map(sl => {
          const cell = matrix[eq][sl];
          rowLines += cell.lines;
          rowSpend += cell.spend;
          colTotals[sl].lines += cell.lines;
          colTotals[sl].spend += cell.spend;

          const metricVal = state.heatmapMetric === 'spend' ? cell.spend : cell.lines;
          const lvl = getHeatLevel(metricVal);
          const isSel = state.selectedCell && state.selectedCell.equipment === eq && state.selectedCell.slab === sl;
          const primaryText = state.heatmapMetric === 'spend'
            ? (cell.spend > 0 ? E.fmtCur(cell.spend) : '—')
            : (cell.lines > 0 ? `${cell.lines}` : '—');
          const subText = cell.lines > 0
            ? (state.heatmapMetric === 'spend' ? `${cell.lines} lines` : E.fmtCur(cell.spend))
            : '';

          return `
            <td class="ent-hm-cell ent-hm-${lvl} ${isSel ? 'selected' : ''}" data-eq="${E.esc(eq)}" data-slab="${E.esc(sl)}" title="${E.esc(eq)} • ${E.esc(sl)}: ${cell.lines} lines (${E.fmtExact(cell.spend)})">
              <div>${primaryText}</div>
              ${subText ? `<div style="font-size:9.5px; opacity:0.84; font-weight:600;">${subText}</div>` : ''}
            </td>
          `;
        }).join('');

        return `
          <tr>
            <th>${E.esc(eq)}</th>
            ${cells}
            <td style="font-weight:700; background:var(--bg-subtle); color:var(--text-primary);">
              ${state.heatmapMetric === 'spend' ? E.fmtCur(rowSpend) : E.fmtNum(rowLines)}
              <div style="font-size:9.5px; color:var(--text-muted);">${state.heatmapMetric === 'spend' ? rowLines + ' lines' : E.fmtCur(rowSpend)}</div>
            </td>
          </tr>
        `;
      }).join('');

      const grandLines = Object.values(colTotals).reduce((s, c) => s + c.lines, 0);
      const grandSpend = Object.values(colTotals).reduce((s, c) => s + c.spend, 0);
      const footerCells = SLABS.map(sl => {
        const c = colTotals[sl];
        const isHot = (sl === 'SLAB 4' || sl === 'SLAB 7') && state.heatmapMetric !== 'unmapped';
        return `
          <td style="font-weight:700; background:${isHot ? 'rgba(239,68,68,0.12)' : 'var(--bg-subtle)'}; color:${isHot ? '#dc2626' : 'var(--text-primary)'};">
            ${state.heatmapMetric === 'spend' ? E.fmtCur(c.spend) : E.fmtNum(c.lines)}
            <div style="font-size:9.5px; opacity:0.8;">${state.heatmapMetric === 'spend' ? c.lines + ' ln' : E.fmtCur(c.spend)}</div>
          </td>
        `;
      }).join('');

      container.innerHTML = `
        <table class="ent-heatmap-table">
          <thead>
            <tr>
              <th>Equipment Type</th>
              ${SLABS.map(sl => `<th>${sl}</th>`).join('')}
              <th>Row Total</th>
            </tr>
          </thead>
          <tbody>
            ${bodyHtml}
            <tr>
              <th style="background:var(--bg-subtle);">SLAB TOTAL</th>
              ${footerCells}
              <td style="font-weight:800; background:var(--bg-subtle); color:var(--brand-blue);">
                ${state.heatmapMetric === 'spend' ? E.fmtCur(grandSpend) : E.fmtNum(grandLines)}
              </td>
            </tr>
          </tbody>
        </table>
      `;

      container.querySelectorAll('.ent-hm-cell').forEach(td => {
        td.addEventListener('click', () => {
          const eq = td.getAttribute('data-eq');
          const sl = td.getAttribute('data-slab');
          if (state.selectedCell && state.selectedCell.equipment === eq && state.selectedCell.slab === sl) {
            state.selectedCell = null;
          } else {
            state.selectedCell = { equipment: eq, slab: sl };
          }
          renderVmiHeatmap();
        });
      });
    }

    // Drilldown Table
    const drillTitle = document.getElementById('vmiDrillTitle');
    const modeLabel = state.heatmapMetric === 'unmapped' ? 'Unmapped VMI Risk Spares' : 'Critical-to-Downtime Deficit Spares';
    if (drillTitle) {
      drillTitle.textContent = state.selectedCell
        ? `${modeLabel} — ${state.selectedCell.equipment} • ${state.selectedCell.slab}`
        : `${modeLabel} — All Equipment & Slabs`;
    }

    const drillLines = sourceLines.filter(r => {
      if (!state.selectedCell) return true;
      return r.equipment === state.selectedCell.equipment && r.slab === state.selectedCell.slab;
    });

    const umcMap = {};
    drillLines.forEach(r => {
      const key = r.material || r.description || 'UNKNOWN';
      if (!umcMap[key]) {
        umcMap[key] = {
          material: r.material || '—',
          description: r.description || '—',
          equips: new Set(),
          slabs: new Set(),
          machines: new Set(),
          lines: 0,
          worstVmi: null,
          spend: 0
        };
      }
      const g = umcMap[key];
      if (r.equipment) g.equips.add(r.equipment);
      if (r.slab && r.slab !== 'Unassigned') g.slabs.add(r.slab);
      if (r.mc) g.machines.add(r.mc);
      g.lines += 1;
      g.spend += Number(r.total_consumption) || 0;
      if (r.vmi_status !== null && r.vmi_status !== undefined) {
        const v = Number(r.vmi_status);
        g.worstVmi = g.worstVmi === null ? v : Math.min(g.worstVmi, v);
      }
    });

    const ranked = Object.values(umcMap)
      .map(g => {
        const riskScore = g.spend * Math.sqrt(g.lines);
        let tier = 'Moderate';
        let tierClass = 'badge-blue';
        if (g.spend >= 3000000 || (g.lines >= 4 && g.spend >= 1000000)) {
          tier = 'Critical';
          tierClass = 'badge-red';
        } else if (g.spend >= 1000000 || g.lines >= 3) {
          tier = 'High';
          tierClass = 'badge-amber';
        }
        return {
          material: g.material,
          description: g.description,
          equipments: [...g.equips].join(', '),
          slabs: [...g.slabs].sort().join(', ') || 'Unassigned',
          machines: [...g.machines].join(', '),
          lines: g.lines,
          worstVmi: g.worstVmi,
          spend: g.spend,
          riskScore,
          tier,
          tierClass
        };
      })
      .sort((a, b) => b.riskScore - a.riskScore);

    state.lastVmiExportRows = ranked;

    const tbody = document.getElementById('tbodyVmiCritical');
    if (tbody) {
      if (!ranked.length) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:22px; color:var(--text-muted);">No flagged spares in this cell. Click another heatmap cell or "Show All Cells".</td></tr>`;
      } else {
        tbody.innerHTML = ranked.slice(0, 100).map(r => `
          <tr>
            <td><strong>${E.esc(r.material)}</strong></td>
            <td><div style="max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${E.esc(r.description)}">${E.esc(r.description)}</div></td>
            <td><span class="badge badge-neutral">${E.esc(r.slabs)}</span></td>
            <td style="font-size:11px; color:var(--text-secondary);">${E.esc(r.machines)}</td>
            <td class="num" style="font-weight:700;">${E.fmtNum(r.lines)}</td>
            <td class="num ${r.worstVmi !== null && r.worstVmi < 0 ? 'text-danger' : ''}" style="font-weight:700;">${r.worstVmi === null ? 'Unmapped' : E.fmtNum(r.worstVmi)}</td>
            <td class="num" style="font-weight:700;">${E.fmtCur(r.spend)}</td>
            <td><span class="badge ${r.tierClass}">${E.esc(r.tier)}</span></td>
          </tr>
        `).join('');
      }
    }
  }

  // ==========================================================================
  // FEATURE #3 — MULTI-CURRENCY PARITY & USD SENSITIVITY SLIDER
  // ==========================================================================
  function renderFxSensitivity() {
    const data = E.getData();
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];
    const fleet = data.fleetMeta || [];

    const simParity = state.simUsd / BASE_USD_INR;
    const usdDisp = document.getElementById('fxUsdDisplay');
    const parDisp = document.getElementById('fxParityDisplay');
    if (usdDisp) usdDisp.textContent = `₹${state.simUsd.toFixed(2)} / USD`;
    if (parDisp) parDisp.textContent = `Parity ${simParity.toFixed(2)}×`;

    const actualLifetimeCap = yw.reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
    const actualLifetimeFmc = cc.filter(r => r.category === 'Cap Consumption')
      .reduce((s, r) => s + (Number(r.total_consumption) || 0), 0);
    const currentNetBalance = actualLifetimeCap - actualLifetimeFmc;

    // Historical base (parity = 1.0) CAP Value by equipment
    const histBaseByEq = {};
    let totalHistBase = 0;
    yw.forEach(r => {
      const p = Number(r.parity) > 0 ? Number(r.parity) : 1;
      const baseVal = (Number(r.cap_value) || 0) / p;
      totalHistBase += baseVal;
      histBaseByEq[r.equipment] = (histBaseByEq[r.equipment] || 0) + baseVal;
    });

    // Forward next-slab base (parity = 1.0) CAP Value by equipment across 12 active units
    const fwdBaseByEq = {};
    let totalFwdBase = 0;
    fleet.filter(f => f.mc !== '60243').forEach(f => {
      const cfg = E.CONTRACT_SLAB_RATES[f.model];
      if (!cfg) return;
      const currIdx = Math.floor(Math.max(0, (Number(f.max_smr) || 0) - 1) / cfg.step);
      const nextIdx = Math.min(cfg.rates.length - 1, currIdx + 1);
      const baseSlabFund = cfg.step * cfg.rates[nextIdx];
      totalFwdBase += baseSlabFund;
      fwdBaseByEq[f.equipment] = (fwdBaseByEq[f.equipment] || 0) + baseSlabFund;
    });

    const isForward = state.fxScope === 'forward';
    let simCapFund, baselineCapFund, deltaVsBaseline, rupeePerUsd, breakEvenUsd, breakEvenLabel;

    if (isForward) {
      baselineCapFund = totalFwdBase * CURRENT_PARITY;
      simCapFund = totalFwdBase * simParity;
      deltaVsBaseline = simCapFund - baselineCapFund;
      rupeePerUsd = totalFwdBase / BASE_USD_INR;
      // USD rate needed across 1 next slab to offset current -₹40.52M cumulative fleet deficit
      const neededNextSlabCap = baselineCapFund + Math.max(0, -currentNetBalance);
      breakEvenUsd = totalFwdBase > 0 ? (neededNextSlabCap / totalFwdBase) * BASE_USD_INR : 0;
      breakEvenLabel = 'Deficit-Recovery USD Rate';
    } else {
      baselineCapFund = actualLifetimeCap;
      simCapFund = totalHistBase * simParity;
      deltaVsBaseline = simCapFund - actualLifetimeCap;
      rupeePerUsd = totalHistBase / BASE_USD_INR;
      breakEvenUsd = totalHistBase > 0 ? (actualLifetimeFmc / totalHistBase) * BASE_USD_INR : 0;
      breakEvenLabel = 'Lifetime Break-Even USD';
    }

    const simulatedNetBalance = isForward
      ? (currentNetBalance + deltaVsBaseline)
      : (simCapFund - actualLifetimeFmc);

    const heroStats = document.getElementById('fxHeroStats');
    if (heroStats) {
      heroStats.innerHTML = `
        <div class="ent-fx-stat">
          <div class="ent-fx-stat-lbl">${isForward ? 'Next-Slab CAP Fund' : 'Re-Simulated Lifetime CAP'}</div>
          <div class="ent-fx-stat-val">${E.fmtCur(simCapFund)}</div>
          <div class="ent-fx-stat-sub">Baseline: ${E.fmtCur(baselineCapFund)}</div>
        </div>
        <div class="ent-fx-stat">
          <div class="ent-fx-stat-lbl">FX Variance vs Baseline</div>
          <div class="ent-fx-stat-val" style="color:${deltaVsBaseline >= 0 ? '#6ee7b7' : '#fca5a5'};">${deltaVsBaseline >= 0 ? '+' : ''}${E.fmtCur(deltaVsBaseline)}</div>
          <div class="ent-fx-stat-sub">Elasticity: +${E.fmtCur(rupeePerUsd)} per +₹1/USD</div>
        </div>
        <div class="ent-fx-stat">
          <div class="ent-fx-stat-lbl">Projected Net CAP Balance</div>
          <div class="ent-fx-stat-val" style="color:${simulatedNetBalance >= 0 ? '#6ee7b7' : '#fde68a'};">${E.fmtCur(simulatedNetBalance)}</div>
          <div class="ent-fx-stat-sub">Current actual: ${E.fmtCur(currentNetBalance)}</div>
        </div>
        <div class="ent-fx-stat">
          <div class="ent-fx-stat-lbl">${breakEvenLabel}</div>
          <div class="ent-fx-stat-val">₹${breakEvenUsd.toFixed(2)}</div>
          <div class="ent-fx-stat-sub">Parity ${(breakEvenUsd / BASE_USD_INR).toFixed(2)}× vs Base ₹42</div>
        </div>
      `;
    }

    // Chart 1: Historical Semi-Annual USD Parity Escalation (1.00 -> 2.09)
    const histCanvas = document.getElementById('chartFxHistory');
    if (histCanvas && window.Chart) {
      if (E.state.charts.fxHistory) E.state.charts.fxHistory.destroy();

      const monthMap = {};
      yw.forEach(r => {
        if (!r.month || !r.parity) return;
        const ym = String(r.month).slice(0, 7);
        if (!monthMap[ym]) monthMap[ym] = [];
        monthMap[ym].push(Number(r.parity));
      });
      const months = Object.keys(monthMap).sort();
      const paritySeries = months.map(m => {
        const arr = monthMap[m];
        return Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(3));
      });
      const simLine = months.map(() => Number(simParity.toFixed(3)));

      E.state.charts.fxHistory = new Chart(histCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: months,
          datasets: [
            {
              label: 'Actual Contractual USD Parity Factor (×)',
              data: paritySeries,
              borderColor: '#1a73e8',
              backgroundColor: 'rgba(26, 115, 232, 0.14)',
              fill: true,
              stepped: true,
              borderWidth: 2.2,
              pointRadius: 0,
              pointHoverRadius: 5
            },
            {
              label: `Simulated Rate: ₹${state.simUsd.toFixed(2)}/USD (${simParity.toFixed(2)}×)`,
              data: simLine,
              borderColor: '#10b981',
              borderDash: [6, 5],
              borderWidth: 2,
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 11, font: { size: 11, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${ctx.raw.toFixed(2)}× (₹${(ctx.raw * BASE_USD_INR).toFixed(2)}/USD)`
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { maxTicksLimit: 10, font: { size: 10.5 } }
            },
            y: {
              min: 0.9,
              max: 2.6,
              grid: { color: E.gridColor() },
              ticks: { callback: v => `${v.toFixed(2)}×`, font: { size: 10.5 } },
              title: { display: true, text: 'Parity Factor (Base ₹42 = 1.00×)', font: { size: 11, weight: 600 } }
            }
          }
        }
      });
    }

    // Chart 2: Per-Equipment FX Sensitivity Delta (₹M vs Current 2.09× or Historical Actual)
    const elastCanvas = document.getElementById('chartFxElasticity');
    if (elastCanvas && window.Chart) {
      if (E.state.charts.fxElasticity) E.state.charts.fxElasticity.destroy();

      const eqList = ['DUMPER', 'TRACK DOZER', 'WHEEL LOADER', 'WHEEL DOZER', 'GRADER', 'WATER SPRINKLER'];
      const actualEqCap = {};
      yw.forEach(r => { actualEqCap[r.equipment] = (actualEqCap[r.equipment] || 0) + (Number(r.cap_value) || 0); });

      const deltasM = eqList.map(eq => {
        if (isForward) {
          const base = fwdBaseByEq[eq] || 0;
          return Number(((base * (simParity - CURRENT_PARITY)) / 1e6).toFixed(2));
        } else {
          const base = histBaseByEq[eq] || 0;
          return Number(((base * simParity - (actualEqCap[eq] || 0)) / 1e6).toFixed(2));
        }
      });

      const elastPer10InrM = eqList.map(eq => {
        const base = isForward ? (fwdBaseByEq[eq] || 0) : (histBaseByEq[eq] || 0);
        return Number(((base * (10 / BASE_USD_INR)) / 1e6).toFixed(2));
      });

      E.state.charts.fxElasticity = new Chart(elastCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: eqList,
          datasets: [
            {
              label: `Δ CAP Fund at ₹${state.simUsd.toFixed(2)}/USD (₹M)`,
              data: deltasM,
              backgroundColor: deltasM.map(v => v >= 0 ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 68, 68, 0.82)'),
              borderRadius: 5
            },
            {
              label: 'Sensitivity per +₹10/USD Depreciation (₹M)',
              data: elastPer10InrM,
              backgroundColor: 'rgba(26, 115, 232, 0.72)',
              borderRadius: 5
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 11, font: { size: 11, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${ctx.raw >= 0 ? '+' : ''}₹${ctx.raw.toFixed(2)}M`
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { font: { size: 10.5, weight: 600 } }
            },
            y: {
              grid: { color: E.gridColor() },
              ticks: { callback: v => `₹${v}M`, font: { size: 10.5 } }
            }
          }
        }
      });
    }
  }

  function renderPhase2() {
    initControlsOnce();
    renderVmiHeatmap();
    renderFxSensitivity();
  }

  E.registerPhase('phase2', renderPhase2);
})();
