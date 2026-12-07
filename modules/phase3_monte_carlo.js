// ============================================================================
// PHASE 3: PROBABILISTIC QUANTITATIVE FORECASTING
//   Feature #1 — Predictive CAP Burn & Monte Carlo Simulation Engine
// Strictly isolated from app.js; reads window.RECON_DATA via window.KIM_ENTERPRISE
// ============================================================================

(function () {
  const E = window.KIM_ENTERPRISE;
  if (!E) return;

  const TRIALS = 1000;
  const BASE_USD_INR = 42.0;

  const state = {
    initialized: false,
    targetMc: 'N10706',
    horizonMonths: 24,
    burnVolPct: 18,
    simParity: 2.09,
    seedNonce: 101
  };

  // Fast deterministic PRNG (Mulberry32) for smooth reproducible re-runs
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gaussianPair(rng) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    const r = Math.sqrt(-2.0 * Math.log(u));
    const theta = 2.0 * Math.PI * v;
    return [r * Math.cos(theta), r * Math.sin(theta)];
  }

  function percentile(sortedArr, p) {
    if (!sortedArr.length) return 0;
    const idx = (p / 100) * (sortedArr.length - 1);
    const lo = Math.floor(idx);
    const hi = Math.ceil(idx);
    if (lo === hi) return sortedArr[lo];
    return sortedArr[lo] + (sortedArr[hi] - sortedArr[lo]) * (idx - lo);
  }

  function addMonthsLabel(baseYm, offsetMonths) {
    const [yStr, mStr] = String(baseYm || '2026-10').split('-');
    const y = parseInt(yStr, 10) || 2026;
    const m = (parseInt(mStr, 10) || 10) - 1;
    const dt = new Date(y, m + offsetMonths, 1);
    const mon = dt.toLocaleString('en-US', { month: 'short' });
    const yr = String(dt.getFullYear()).slice(-2);
    return `${mon} '${yr}`;
  }

  function getVolLabel(pct) {
    if (pct <= 12) return `Low (${pct}%)`;
    if (pct <= 22) return `Medium (${pct}%)`;
    return `High Stress (${pct}%)`;
  }

  function computeMachineProfiles() {
    const data = E.getData();
    const fleet = data.fleetMeta || [];
    const yw = data.yearwiseCapValue || [];
    const cc = data.capConsumption || [];

    const ywByMc = {};
    yw.forEach(r => {
      if (!ywByMc[r.mc]) ywByMc[r.mc] = [];
      ywByMc[r.mc].push(r);
    });

    const fmcByMc = {};
    cc.forEach(r => {
      if (r.category !== 'Cap Consumption') return;
      fmcByMc[r.mc] = (fmcByMc[r.mc] || 0) + (Number(r.total_consumption) || 0);
    });

    return fleet.map(f => {
      const rows = (ywByMc[f.mc] || []).slice().sort((a, b) => String(a.month).localeCompare(String(b.month)));
      const capValue = rows.reduce((s, r) => s + (Number(r.cap_value) || 0), 0);
      const fmc = fmcByMc[f.mc] || 0;
      const startBalance = capValue - fmc;
      const lastRow = rows[rows.length - 1] || {};
      const lastMonth = lastRow.month ? String(lastRow.month).slice(0, 7) : '2026-10';
      const currentSmr = Number(f.max_smr) || Number(lastRow.end_smr) || 0;
      const retired = f.mc === '60243' || lastMonth < '2020-01';

      // Empirical monthly run-hours from trailing 36 active months
      const recentActive = rows.filter(r => (Number(r.run_hrs) || 0) > 0).slice(-36);
      const hrsArr = recentActive.map(r => Number(r.run_hrs) || 0);
      const muHrs = hrsArr.length ? hrsArr.reduce((a, b) => a + b, 0) / hrsArr.length : 250;
      const variance = hrsArr.length > 1
        ? hrsArr.reduce((s, v) => s + (v - muHrs) ** 2, 0) / (hrsArr.length - 1)
        : (muHrs * 0.2) ** 2;
      const sigmaHrs = Math.min(muHrs * 0.45, Math.max(muHrs * 0.10, Math.sqrt(variance)));

      const rawBurnRatio = capValue > 0 ? fmc / capValue : 1.0;
      const blendedBurnRatio = Math.min(1.42, Math.max(0.78, 0.80 * rawBurnRatio + 0.20));

      const cfg = E.CONTRACT_SLAB_RATES[f.model] || { step: 5000, rates: [1000] };
      const currentSlabNum = Math.floor(Math.max(0, currentSmr - 1) / cfg.step) + 1;
      const nextSlabSmr = currentSlabNum * cfg.step;
      const hrsToNextSlab = Math.max(0, nextSlabSmr - currentSmr);
      const monthsToNextSlab = muHrs > 0 ? Math.ceil(hrsToNextSlab / muHrs) : 99;

      return {
        mc: f.mc,
        equipment: f.equipment,
        model: f.model,
        custNo: f.cust_no,
        retired,
        lastMonth,
        currentSmr,
        capValue,
        fmc,
        startBalance,
        muHrs,
        sigmaHrs,
        rawBurnRatio,
        blendedBurnRatio,
        currentSlabNum,
        nextSlabNum: Math.min(10, currentSlabNum + 1),
        nextSlabSmr,
        monthsToNextSlab,
        nextSlabEta: retired ? 'Retired (Jul 2017)' : `SLAB ${Math.min(10, currentSlabNum + 1)} (${addMonthsLabel(lastMonth, monthsToNextSlab)})`
      };
    });
  }

  function simulateMachine(profile, horizonMonths, burnVolPct, simParity, seed) {
    const rng = mulberry32(seed);
    const burnVol = burnVolPct / 100;
    const monthSamples = Array.from({ length: horizonMonths + 1 }, () => new Float64Array(TRIALS));
    const overrunMonths = [];
    let terminalDeficitCount = 0;
    let anyBreachCount = 0;

    for (let t = 0; t < TRIALS; t++) {
      let smr = profile.currentSmr;
      let bal = profile.startBalance;
      let firstBreach = bal < 0 ? 0 : -1;
      monthSamples[0][t] = bal;

      for (let m = 1; m <= horizonMonths; m++) {
        const [z1, z2] = gaussianPair(rng);
        const hrs = Math.max(15, profile.muHrs + profile.sigmaHrs * z1);
        const baseRate = E.getRateForSmr(profile.model, smr + hrs * 0.5);
        const monthlyCap = hrs * baseRate * simParity;
        const monthlyBurnMult = Math.max(0.25, profile.blendedBurnRatio * (1 + burnVol * z2));
        const monthlyFmc = monthlyCap * monthlyBurnMult;

        smr += hrs;
        bal += (monthlyCap - monthlyFmc);
        monthSamples[m][t] = bal;

        if (firstBreach === -1 && bal < 0) {
          firstBreach = m;
        }
      }

      if (bal < 0) terminalDeficitCount++;
      if (firstBreach !== -1) {
        anyBreachCount++;
        overrunMonths.push(firstBreach);
      }
    }

    const p10Path = [];
    const p25Path = [];
    const p50Path = [];
    const p75Path = [];
    const p90Path = [];

    for (let m = 0; m <= horizonMonths; m++) {
      const sorted = Array.from(monthSamples[m]).sort((a, b) => a - b);
      p10Path.push(percentile(sorted, 10));
      p25Path.push(percentile(sorted, 25));
      p50Path.push(percentile(sorted, 50));
      p75Path.push(percentile(sorted, 75));
      p90Path.push(percentile(sorted, 90));
    }

    const terminalValues = Array.from(monthSamples[horizonMonths]).sort((a, b) => a - b);
    const p10Term = p10Path[horizonMonths];
    const p50Term = p50Path[horizonMonths];
    const p90Term = p90Path[horizonMonths];
    const overrunProb = (anyBreachCount / TRIALS) * 100;
    const terminalDeficitProb = (terminalDeficitCount / TRIALS) * 100;
    const var90Buffer = Math.max(0, -p10Term);

    let p50OverrunDate = `Safe (>${horizonMonths} Mo)`;
    if (profile.startBalance < 0) {
      p50OverrunDate = 'Active Overrun (Now)';
    } else if (overrunMonths.length >= TRIALS * 0.15) {
      overrunMonths.sort((a, b) => a - b);
      const medM = Math.round(percentile(overrunMonths, 50));
      p50OverrunDate = addMonthsLabel(profile.lastMonth, medM) + (overrunProb < 50 ? ' (Tail)' : '');
    }

    return {
      profile,
      p10Path, p25Path, p50Path, p75Path, p90Path,
      terminalValues,
      p10Term, p50Term, p90Term,
      overrunProb,
      terminalDeficitProb,
      var90Buffer,
      p50OverrunDate
    };
  }

  function initControlsOnce(profiles) {
    if (state.initialized) return;
    state.initialized = true;

    const unitSel = document.getElementById('mcTargetUnit');
    if (unitSel) {
      const active = profiles.filter(p => !p.retired);
      unitSel.innerHTML = active.map(p =>
        `<option value="${E.esc(p.mc)}">${E.esc(p.mc)} — ${E.esc(p.equipment)} (${E.esc(p.model)}) • Bal ${E.fmtCur(p.startBalance)}</option>`
      ).join('');
      if (active.some(p => p.mc === state.targetMc)) {
        unitSel.value = state.targetMc;
      } else if (active.length) {
        state.targetMc = active[0].mc;
        unitSel.value = state.targetMc;
      }
      unitSel.addEventListener('change', () => {
        state.targetMc = unitSel.value;
        renderMonteCarlo();
      });
    }

    const horInput = document.getElementById('mcHorizon');
    if (horInput) {
      horInput.addEventListener('input', () => {
        state.horizonMonths = Number(horInput.value);
        document.getElementById('mcHorizonVal').textContent = `${state.horizonMonths} Months`;
        renderMonteCarlo();
      });
    }

    const volInput = document.getElementById('mcVolatility');
    if (volInput) {
      volInput.addEventListener('input', () => {
        state.burnVolPct = Number(volInput.value);
        document.getElementById('mcVolVal').textContent = getVolLabel(state.burnVolPct);
        renderMonteCarlo();
      });
    }

    const parInput = document.getElementById('mcParityInput');
    if (parInput) {
      parInput.addEventListener('input', () => {
        state.simParity = Number(parInput.value);
        document.getElementById('mcParityVal').textContent = `${state.simParity.toFixed(2)}× (₹${(state.simParity * BASE_USD_INR).toFixed(2)})`;
        renderMonteCarlo();
      });
    }

    document.getElementById('btnRerunMonteCarlo')?.addEventListener('click', () => {
      state.seedNonce += 37;
      renderMonteCarlo();
    });
  }

  function renderMonteCarlo() {
    const profiles = computeMachineProfiles();
    initControlsOnce(profiles);

    const badge = document.getElementById('mcSimMetaBadge');
    if (badge) {
      badge.textContent = `${TRIALS.toLocaleString('en-IN')} Trials • ${state.horizonMonths}-Month Horizon • Parity ${state.simParity.toFixed(2)}×`;
    }

    // Run Monte Carlo across all 12 active machines so the fleet risk matrix stays live
    const simByMc = {};
    profiles.forEach((p, idx) => {
      if (p.retired) return;
      simByMc[p.mc] = simulateMachine(p, state.horizonMonths, state.burnVolPct, state.simParity, state.seedNonce * 997 + idx * 131);
    });

    const activeSim = simByMc[state.targetMc] || Object.values(simByMc)[0];
    if (!activeSim) return;

    const p = activeSim.profile;
    const unitSel = document.getElementById('mcTargetUnit');
    if (unitSel && unitSel.value !== p.mc) unitSel.value = p.mc;

    // Render 4 Percentile Cards
    const pctBox = document.getElementById('mcPercentileCards');
    if (pctBox) {
      const p50Delta = activeSim.p50Term - p.startBalance;
      pctBox.innerHTML = `
        <div class="ent-mc-card p10">
          <div class="ent-mc-lbl">P10 Downside (Stress Path)</div>
          <div class="ent-mc-val ${activeSim.p10Term < 0 ? 'text-danger' : 'text-success'}">${E.fmtCur(activeSim.p10Term)}</div>
          <div class="ent-mc-sub">VaR 90% Buffer: <strong>${E.fmtCur(activeSim.var90Buffer)}</strong></div>
        </div>
        <div class="ent-mc-card p50">
          <div class="ent-mc-lbl">P50 Median (${state.horizonMonths}M Balance)</div>
          <div class="ent-mc-val ${activeSim.p50Term < 0 ? 'text-danger' : 'text-success'}">${E.fmtCur(activeSim.p50Term)}</div>
          <div class="ent-mc-sub">Net Drift: <strong>${p50Delta >= 0 ? '+' : ''}${E.fmtCur(p50Delta)}</strong> from ${E.fmtCur(p.startBalance)}</div>
        </div>
        <div class="ent-mc-card p90">
          <div class="ent-mc-lbl">P90 Optimistic Case</div>
          <div class="ent-mc-val ${activeSim.p90Term < 0 ? 'text-danger' : 'text-success'}">${E.fmtCur(activeSim.p90Term)}</div>
          <div class="ent-mc-sub">Next Slab: <strong>${E.esc(p.nextSlabEta)}</strong></div>
        </div>
        <div class="ent-mc-card risk">
          <div class="ent-mc-lbl">Overrun Probability &amp; Date</div>
          <div class="ent-mc-val" style="color:${activeSim.overrunProb >= 60 ? '#ef4444' : (activeSim.overrunProb >= 25 ? '#d97706' : '#10b981')};">${activeSim.overrunProb.toFixed(1)}%</div>
          <div class="ent-mc-sub">P50 Overrun: <strong>${E.esc(activeSim.p50OverrunDate)}</strong></div>
        </div>
      `;
    }

    // Chart 1: Monte Carlo Fan Chart (P10-P90 envelope + P25-P75 + P50 + Zero Break-Even)
    const fanCanvas = document.getElementById('chartMcFan');
    if (fanCanvas && window.Chart) {
      if (E.state.charts.mcFan) E.state.charts.mcFan.destroy();

      const labels = Array.from({ length: state.horizonMonths + 1 }, (_, m) =>
        m === 0 ? 'Now' : addMonthsLabel(p.lastMonth, m)
      );
      const toM = (arr) => arr.map(v => Number((v / 1e6).toFixed(2)));

      E.state.charts.mcFan = new Chart(fanCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'P90 Optimistic (₹M)',
              data: toM(activeSim.p90Path),
              borderColor: 'rgba(16, 185, 129, 0.75)',
              backgroundColor: 'rgba(26, 115, 232, 0.11)',
              borderWidth: 1.5,
              borderDash: [4, 4],
              pointRadius: 0,
              fill: '+3' // fills down to P10
            },
            {
              label: 'P75 Upper Quartile',
              data: toM(activeSim.p75Path),
              borderColor: 'rgba(26, 115, 232, 0.30)',
              backgroundColor: 'rgba(26, 115, 232, 0.16)',
              borderWidth: 1,
              pointRadius: 0,
              fill: '+1' // fills down to P25
            },
            {
              label: 'P25 Lower Quartile',
              data: toM(activeSim.p25Path),
              borderColor: 'rgba(26, 115, 232, 0.30)',
              borderWidth: 1,
              pointRadius: 0,
              fill: false
            },
            {
              label: 'P10 Stress Downside (₹M)',
              data: toM(activeSim.p10Path),
              borderColor: 'rgba(239, 68, 68, 0.85)',
              borderWidth: 1.8,
              borderDash: [4, 4],
              pointRadius: 0,
              fill: false
            },
            {
              label: `P50 Median Path — ${p.mc} (₹M)`,
              data: toM(activeSim.p50Path),
              borderColor: '#1a73e8',
              borderWidth: 2.8,
              pointRadius: 0,
              pointHoverRadius: 5,
              fill: false
            },
            {
              label: 'CAP Break-Even (₹0M)',
              data: labels.map(() => 0),
              borderColor: 'rgba(220, 38, 38, 0.65)',
              borderWidth: 1.4,
              borderDash: [6, 4],
              pointRadius: 0,
              fill: false
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              position: 'top',
              labels: {
                boxWidth: 10,
                font: { size: 10.5, weight: 600 },
                filter: (item) => !item.text.includes('Quartile')
              }
            },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  if (ctx.dataset.label.includes('Quartile')) return null;
                  return `${ctx.dataset.label}: ${ctx.raw >= 0 ? '+' : ''}₹${ctx.raw.toFixed(2)}M`;
                }
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { maxTicksLimit: 9, font: { size: 10.5 } }
            },
            y: {
              grid: { color: E.gridColor() },
              ticks: { callback: v => `₹${v}M`, font: { size: 10.5 } },
              title: { display: true, text: 'Cumulative Net CAP Balance (₹M)', font: { size: 11, weight: 600 } }
            }
          }
        }
      });
    }

    // Chart 2: Terminal Balance Distribution Histogram (1,000 Trials)
    const histCanvas = document.getElementById('chartMcHist');
    if (histCanvas && window.Chart) {
      if (E.state.charts.mcHist) E.state.charts.mcHist.destroy();

      const valsM = activeSim.terminalValues.map(v => v / 1e6);
      const minV = valsM[0];
      const maxV = valsM[valsM.length - 1];
      const bins = 20;
      const span = Math.max(0.5, maxV - minV);
      const step = span / bins;
      const counts = new Array(bins).fill(0);
      const centers = [];

      for (let i = 0; i < bins; i++) {
        centers.push(minV + (i + 0.5) * step);
      }
      valsM.forEach(v => {
        const idx = Math.min(bins - 1, Math.max(0, Math.floor((v - minV) / step)));
        counts[idx]++;
      });

      E.state.charts.mcHist = new Chart(histCanvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: centers.map(c => `${c >= 0 ? '+' : ''}₹${c.toFixed(1)}M`),
          datasets: [{
            label: `${p.mc} Terminal Balance Distribution (${TRIALS} Trials)`,
            data: counts,
            backgroundColor: centers.map(c => c < 0 ? 'rgba(239, 68, 68, 0.80)' : 'rgba(16, 185, 129, 0.82)'),
            borderRadius: 4,
            barPercentage: 0.94,
            categoryPercentage: 0.94
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 11, font: { size: 11, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.raw} trials (${((ctx.raw / TRIALS) * 100).toFixed(1)}% probability)`
              }
            }
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { maxTicksLimit: 8, font: { size: 10 } },
              title: { display: true, text: `Terminal Net CAP Balance at Month +${state.horizonMonths} (Red = Deficit, Green = Surplus)`, font: { size: 10.5, weight: 600 } }
            },
            y: {
              beginAtZero: true,
              grid: { color: E.gridColor() },
              ticks: { font: { size: 10.5 } },
              title: { display: true, text: 'Simulation Trials', font: { size: 11, weight: 600 } }
            }
          }
        }
      });
    }

    // Render Fleet-Wide 13-Unit Risk Matrix
    const tbody = document.getElementById('tbodyMcFleetRisk');
    if (tbody) {
      const activeList = profiles
        .filter(pr => !pr.retired)
        .map(pr => simByMc[pr.mc])
        .sort((a, b) => a.p50Term - b.p50Term);

      const retiredList = profiles.filter(pr => pr.retired);

      const activeHtml = activeList.map(sim => {
        const pr = sim.profile;
        const isSelected = pr.mc === p.mc;
        const probBadge = sim.overrunProb >= 70 ? 'badge-red' : (sim.overrunProb >= 25 ? 'badge-amber' : 'badge-green');
        return `
          <tr data-mc="${E.esc(pr.mc)}" style="cursor:pointer; ${isSelected ? 'background:rgba(26,115,232,0.10);' : ''}">
            <td><strong>${E.esc(pr.mc)}</strong> ${isSelected ? '<span class="badge badge-blue" style="margin-left:4px;">Active</span>' : ''}</td>
            <td>${E.esc(pr.equipment)}<div style="font-size:10px;color:var(--text-muted);">${E.esc(pr.model)} • Burn ${(pr.rawBurnRatio * 100).toFixed(0)}%</div></td>
            <td class="num">${E.fmtNum(pr.currentSmr)}</td>
            <td class="num">${pr.muHrs.toFixed(0)} <span style="color:var(--text-muted); font-size:10.5px;">±${pr.sigmaHrs.toFixed(0)}</span></td>
            <td><span class="badge badge-neutral">${E.esc(pr.nextSlabEta)}</span></td>
            <td class="num ${sim.p50Term < 0 ? 'text-danger' : 'text-success'}" style="font-weight:700;">${E.fmtCur(sim.p50Term)}</td>
            <td class="num" style="font-weight:700;">${sim.var90Buffer > 0 ? E.fmtCur(sim.var90Buffer) : '—'}</td>
            <td><span class="badge ${probBadge}">${sim.overrunProb.toFixed(1)}%</span></td>
            <td style="font-weight:600; font-size:11.5px;">${E.esc(sim.p50OverrunDate)}</td>
          </tr>
        `;
      }).join('');

      const retiredHtml = retiredList.map(pr => `
        <tr style="opacity:0.65;">
          <td><strong>${E.esc(pr.mc)}</strong></td>
          <td>${E.esc(pr.equipment)}<div style="font-size:10px;color:var(--text-muted);">${E.esc(pr.model)}</div></td>
          <td class="num">${E.fmtNum(pr.currentSmr)}</td>
          <td class="num">—</td>
          <td><span class="badge badge-neutral">Inactive since Jul '17</span></td>
          <td class="num text-success">${E.fmtCur(pr.startBalance)}</td>
          <td class="num">—</td>
          <td><span class="badge badge-neutral">Retired</span></td>
          <td style="color:var(--text-muted);">Excluded from Forecast</td>
        </tr>
      `).join('');

      tbody.innerHTML = activeHtml + retiredHtml;

      tbody.querySelectorAll('tr[data-mc]').forEach(tr => {
        tr.addEventListener('click', () => {
          state.targetMc = tr.getAttribute('data-mc');
          renderMonteCarlo();
        });
      });
    }
  }

  E.registerPhase('phase3', renderMonteCarlo);
})();
