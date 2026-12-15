// ============================================================================
// KIM MATERIAL LIFE TRACKING (HMR & DAYS) & VMI REPLACEMENT PLANNER
// Calculates & monitors per-material component life across Old (13) + New (8)
// fleets using Exact Recorded HMR + SMR-Derived intervals, driving VMI reorders
// and upcoming-slab spare demand forecasting.
// ============================================================================

(function () {
  const mlState = {
    initialized: false,
    currencyMode: 'M',
    darkMode: false,
    dashCohort: 'ALL',
    dashEquipment: 'ALL',
    dashMc: 'ALL',
    dashCategory: 'ALL',
    dashSubCategory: 'ALL',
    statusFilter: 'ALL',     // 'ALL' | 'overdue' | 'due_30' | 'due_90' | 'healthy'
    basisFilter: 'REPEAT',   // 'ALL' | 'REPEAT' | 'EXACT'
    chartLifeMode: 'shortest', // 'shortest' | 'spend'
    searchQuery: '',
    selectedMaterial: null,
    lastExportRows: [],
    charts: {}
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
    if (mlState.currencyMode === 'INR') {
      if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + ' Cr';
      if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + ' L';
      return sign + '₹' + abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }
    if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '₹' + abs.toFixed(0);
  }

  function fmtNum(val, dec = 0) {
    return (Number(val) || 0).toLocaleString('en-IN', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  function gridColor() {
    return mlState.darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
  }

  function computeScopedMaterials() {
    const data = getData();
    const all = data.materialLife || [];

    const scoped = [];
    all.forEach(item => {
      if (mlState.dashCategory !== 'ALL' && item.category !== mlState.dashCategory) return;
      if (mlState.dashSubCategory !== 'ALL' && item.sub_category !== mlState.dashSubCategory) return;

      const matchedMachines = (item.machines || []).filter(m => {
        if (mlState.dashCohort !== 'ALL' && m.cohort !== mlState.dashCohort) return false;
        if (mlState.dashEquipment !== 'ALL' && m.equipment !== mlState.dashEquipment) return false;
        if (mlState.dashMc !== 'ALL' && m.mc !== mlState.dashMc) return false;
        return true;
      });
      if (!matchedMachines.length) return;

      let overdue = 0, due30 = 0, due90 = 0, healthy = 0;
      let worst = matchedMachines[0];
      matchedMachines.forEach(m => {
        if (m.status === 'overdue') overdue++;
        else if (m.status === 'due_30') due30++;
        else if (m.status === 'due_90') due90++;
        else healthy++;
        if (m.est_days_left < worst.est_days_left) worst = m;
      });

      const overallStatus = overdue > 0 ? 'overdue' : (due30 > 0 ? 'due_30' : (due90 > 0 ? 'due_90' : 'healthy'));
      const urgentUnits = overdue + due30;
      const qtyPer = item.avg_qty_per_replace || 1;
      const demand30 = urgentUnits * qtyPer;
      const demand90 = (urgentUnits + due90) * qtyPer;
      const vmi = item.vmi_avail;

      let reorderQty = 0;
      let vmiAction = 'IN STOCK';
      if (vmi === null || vmi === undefined) {
        reorderQty = demand30;
        vmiAction = demand30 > 0 ? 'VERIFY & ORDER' : 'VERIFY STOCK';
      } else if (vmi < demand30) {
        reorderQty = Math.max(1, Math.ceil(demand30 - vmi));
        vmiAction = 'ORDER NOW';
      } else if (vmi < demand90) {
        reorderQty = Math.max(0, Math.ceil(demand90 - vmi));
        vmiAction = 'PLAN REORDER';
      }

      scoped.push({
        ...item,
        _machines: matchedMachines,
        _overdue: overdue,
        _due30: due30,
        _due90: due90,
        _healthy: healthy,
        _worstMc: worst.mc,
        _worstCohort: worst.cohort,
        _minDaysLeft: worst.est_days_left,
        _maxElapsedPct: worst.elapsed_pct,
        _overallStatus: overallStatus,
        _demand30: demand30,
        _reorderQty: reorderQty,
        _reorderCost: reorderQty * (item.unit_rate || 0),
        _vmiAction: vmiAction
      });
    });

    return scoped;
  }

  function initControlsOnce() {
    if (mlState.initialized) return;
    mlState.initialized = true;

    document.querySelectorAll('#mlStatusPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.statusFilter = btn.getAttribute('data-mlst');
        document.querySelectorAll('#mlStatusPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.getElementById('mlBasisFilter')?.addEventListener('change', (e) => {
      mlState.basisFilter = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlSearchInput')?.addEventListener('input', (e) => {
      mlState.searchQuery = e.target.value.trim().toLowerCase();
      renderMaterialLife();
    });

    document.querySelectorAll('#mlChartLifeModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.chartLifeMode = btn.getAttribute('data-mlcm');
        document.querySelectorAll('#mlChartLifeModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.getElementById('btnExportMaterialLifeCsv')?.addEventListener('click', () => {
      const headers = [
        'Material (UMC)', 'Product Description', 'Category', 'Spare Sub-Category',
        'Life Basis', 'Repeat Intervals', 'Avg Life (HMR)', 'Avg Hrs/Day', 'Avg Life (Days)',
        'Active Units', 'Overdue Units', 'Due <=30d Units', 'Worst Machine', 'Min Days Left',
        'VMI Available', '30d Reorder Qty', 'Est Reorder Cost (INR)', 'VMI Action'
      ];
      const rows = mlState.lastExportRows.map(r => [
        r.material, r.description, r.category, r.sub_category,
        r.life_basis, r.intervals_count, r.avg_life_hmr, r.avg_daily_hrs, r.avg_life_days,
        r._machines.length, r._overdue, r._due30, r._worstMc, r._minDaysLeft,
        r.vmi_avail === null ? 'UNMAPPED' : r.vmi_avail, r._reorderQty, r._reorderCost.toFixed(2), r._vmiAction
      ]);
      const csv = [
        headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(','),
        ...rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      ].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `KIM_Material_Life_VMI_Plan_${mlState.dashCohort.replace(/\s+/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  function renderMaterialLife() {
    const panel = document.getElementById('view-material-life');
    if (!panel) return;
    initControlsOnce();

    const scopedAll = computeScopedMaterials();

    // Apply Basis Filter for KPIs & Table
    const basisFiltered = scopedAll.filter(r => {
      if (mlState.basisFilter === 'EXACT') return r.life_basis === 'Exact HMR';
      if (mlState.basisFilter === 'REPEAT') return r.intervals_count >= 1;
      return true;
    });

    // Compute KPIs
    const exactCnt = scopedAll.filter(r => r.life_basis === 'Exact HMR').length;
    const derivedCnt = scopedAll.filter(r => r.life_basis === 'SMR-Derived').length;
    const repeatList = scopedAll.filter(r => r.intervals_count >= 1).map(r => r.avg_life_days).sort((a, b) => a - b);
    const repeatHmrList = scopedAll.filter(r => r.intervals_count >= 1).map(r => r.avg_life_hmr).sort((a, b) => a - b);
    const medDays = repeatList.length ? repeatList[Math.floor(repeatList.length / 2)] : 0;
    const medHmr = repeatHmrList.length ? repeatHmrList[Math.floor(repeatHmrList.length / 2)] : 0;

    const urgentItems = basisFiltered.filter(r => r._overallStatus === 'overdue' || r._overallStatus === 'due_30');
    const orderNowItems = basisFiltered.filter(r => r._vmiAction === 'ORDER NOW' || r._vmiAction === 'VERIFY & ORDER');
    const reorderSpend = orderNowItems.reduce((s, r) => s + r._reorderCost, 0);

    const kpiEl = document.getElementById('mlKpiGrid');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Tracked Materials (Life)</span><i class="fa-solid fa-heart-pulse"></i></div>
          <div class="pl-kpi-val">${fmtNum(basisFiltered.length)} UMCs</div>
          <div class="pl-kpi-sub"><strong>${exactCnt}</strong> Exact HMR • <strong>${derivedCnt}</strong> SMR-Derived (of ${fmtNum(scopedAll.length)} total)</div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Median Verified Part Life</span><i class="fa-solid fa-hourglass-half"></i></div>
          <div class="pl-kpi-val">${medDays > 0 ? fmtNum(medDays, 0) + ' Days' : '—'}</div>
          <div class="pl-kpi-sub">Median <strong>${fmtNum(medHmr, 0)} HMR</strong> across ${repeatList.length} repeat-tracked parts</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>Overdue / Due ≤30 Days</span><i class="fa-solid fa-bell"></i></div>
          <div class="pl-kpi-val" style="color:#dc2626;">${fmtNum(urgentItems.length)} Parts</div>
          <div class="pl-kpi-sub">${fmtNum(urgentItems.reduce((s, r) => s + r._overdue, 0))} overdue &amp; ${fmtNum(urgentItems.reduce((s, r) => s + r._due30, 0))} due ≤30d unit-slots</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>30-Day Life Reorder Value</span><i class="fa-solid fa-truck-fast"></i></div>
          <div class="pl-kpi-val">${fmtCur(reorderSpend)}</div>
          <div class="pl-kpi-sub"><strong>${orderNowItems.length}</strong> UMCs require VMI order / verification</div>
        </div>
      `;
    }

    // Update Status Pill counts
    const setPill = (k, lbl) => {
      const btn = document.querySelector(`#mlStatusPills .seg-btn[data-mlst="${k}"]`);
      if (btn) btn.textContent = lbl;
    };
    setPill('ALL', `All (${basisFiltered.length})`);
    setPill('overdue', `Overdue (${basisFiltered.filter(r => r._overallStatus === 'overdue').length})`);
    setPill('due_30', `Due ≤30d (${basisFiltered.filter(r => r._overallStatus === 'due_30').length})`);
    setPill('due_90', `Plan 31–90d (${basisFiltered.filter(r => r._overallStatus === 'due_90').length})`);
    setPill('healthy', `Healthy (${basisFiltered.filter(r => r._overallStatus === 'healthy').length})`);

    // Charts
    renderSubCategoryChart();
    renderComponentLifeChart(scopedAll);

    // Filter Table Rows
    const tableRows = basisFiltered.filter(r => {
      if (mlState.statusFilter !== 'ALL' && r._overallStatus !== mlState.statusFilter) return false;
      if (mlState.searchQuery) {
        const hay = `${r.material} ${r.description} ${r.sub_category} ${r.category} ${r._machines.map(m => m.mc).join(' ')}`.toLowerCase();
        if (!hay.includes(mlState.searchQuery)) return false;
      }
      return true;
    }).sort((a, b) => {
      const stW = { overdue: 0, due_30: 1, due_90: 2, healthy: 3 };
      if (stW[a._overallStatus] !== stW[b._overallStatus]) return stW[a._overallStatus] - stW[b._overallStatus];
      return b.total_spend - a.total_spend;
    });

    mlState.lastExportRows = tableRows;

    if (!mlState.selectedMaterial || !tableRows.some(r => r.material === mlState.selectedMaterial)) {
      mlState.selectedMaterial = tableRows[0]?.material || basisFiltered[0]?.material || null;
    }

    const tbody = document.getElementById('tbodyMaterialLife');
    if (tbody) {
      if (!tableRows.length) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:24px; color:var(--text-muted);">No materials match the active filters. Try switching Life Basis to "All Life Estimates".</td></tr>`;
      } else {
        tbody.innerHTML = tableRows.slice(0, 150).map(r => {
          const isSel = r.material === mlState.selectedMaterial;
          const basisCls = r.life_basis === 'Exact HMR' ? 'badge-green'
            : (r.life_basis === 'SMR-Derived' ? 'badge-blue' : 'badge-neutral');
          const subCls = r.sub_category === 'Operational Impact' ? 'badge-red'
            : (r.sub_category === 'Non OEM Spare' ? 'badge-amber'
              : (r.sub_category === 'GET / Wear Part' ? 'badge-purple' : 'badge-blue'));
          const actCls = r._vmiAction === 'ORDER NOW' ? 'pl-act-order'
            : (r._vmiAction.includes('VERIFY') || r._vmiAction === 'PLAN REORDER' ? 'pl-act-verify' : 'pl-act-stock');

          const pctCapped = Math.min(100, Math.max(0, r._maxElapsedPct));
          const barCol = r._overallStatus === 'overdue' ? '#ef4444'
            : (r._overallStatus === 'due_30' ? '#f59e0b' : (r._overallStatus === 'due_90' ? '#1d6ff2' : '#10b981'));

          const daysTxt = r._minDaysLeft <= 0
            ? `<span style="color:#dc2626; font-weight:800;">Overdue (${Math.abs(Math.round(r._minDaysLeft))}d)</span>`
            : (r._minDaysLeft <= 30
              ? `<span style="color:#d97706; font-weight:800;">${Math.round(r._minDaysLeft)} d left</span>`
              : `<span style="color:#059669; font-weight:700;">${Math.round(r._minDaysLeft)} d left</span>`);

          const vmiTxt = r.vmi_avail === null
            ? `<span style="color:var(--text-muted); font-size:10.5px;">Unmapped</span>`
            : `<strong style="color:${r._vmiAction === 'ORDER NOW' ? '#dc2626' : '#059669'};">${fmtNum(r.vmi_avail)}</strong>`;

          return `
            <tr data-ml-mat="${esc(r.material)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}">
              <td>
                <strong>${esc(r.material)}</strong>
                <div><span class="badge ${basisCls}" style="font-size:9.5px; padding:1px 6px; margin-top:2px;">${esc(r.life_basis)}${r.intervals_count > 0 ? ` (n=${r.intervals_count})` : ''}</span></div>
              </td>
              <td>
                <div style="max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;" title="${esc(r.description)}">${esc(r.description)}</div>
                <span class="badge ${subCls}" style="font-size:9.5px; padding:1px 6px; margin-top:2px;">${esc(r.sub_category)}</span>
              </td>
              <td class="num">
                <strong>${fmtNum(r.avg_life_hmr, 0)}</strong>
                <div style="font-size:10px;color:var(--text-muted);">${r.avg_daily_hrs.toFixed(1)} h/day</div>
              </td>
              <td class="num">
                <strong style="font-size:12.5px; color:var(--brand-blue);">${fmtNum(r.avg_life_days, 0)} d</strong>
                <div style="font-size:10px;color:var(--text-muted);">${(r.avg_life_days / 30.44).toFixed(1)} mo</div>
              </td>
              <td style="min-width:120px;">
                <div style="display:flex;justify-content:space-between;font-size:10px;font-weight:700;margin-bottom:3px;">
                  <span>${esc(r._worstMc)}</span>
                  <span>${Math.round(r._maxElapsedPct)}%</span>
                </div>
                <div class="pl-progress-track">
                  <div class="pl-progress-fill" style="width:${pctCapped}%; background:${barCol};"></div>
                </div>
              </td>
              <td style="white-space:nowrap;">${daysTxt}</td>
              <td class="num">${vmiTxt}</td>
              <td class="num">
                <strong>${r._reorderQty > 0 ? fmtNum(r._reorderQty) : '0'}</strong>
                <div style="font-size:10px;color:var(--text-muted);">${r._reorderCost > 0 ? fmtCur(r._reorderCost) : '—'}</div>
              </td>
              <td><span class="badge ${actCls}">${esc(r._vmiAction)}</span></td>
            </tr>
          `;
        }).join('');

        tbody.querySelectorAll('tr[data-ml-mat]').forEach(tr => {
          tr.addEventListener('click', () => {
            mlState.selectedMaterial = tr.getAttribute('data-ml-mat');
            tbody.querySelectorAll('tr').forEach(x => x.classList.remove('pl-row-selected'));
            tr.classList.add('pl-row-selected');
            const found = tableRows.find(r => r.material === mlState.selectedMaterial) || basisFiltered.find(r => r.material === mlState.selectedMaterial);
            if (found) renderMaterialDrilldown(found);
          });
        });
      }
    }

    const activeItem = tableRows.find(r => r.material === mlState.selectedMaterial) || basisFiltered[0] || null;
    if (activeItem) renderMaterialDrilldown(activeItem);
  }

  function renderSubCategoryChart() {
    const canvas = document.getElementById('chartMlSubcatSpend');
    if (!canvas || !window.Chart) return;
    if (mlState.charts.subcat) mlState.charts.subcat.destroy();

    const data = getData();
    const filteredCc = (data.capConsumption || []).filter(r => {
      if (mlState.dashCohort !== 'ALL' && (r.fleet_cohort || 'Old Fleet') !== mlState.dashCohort) return false;
      if (mlState.dashEquipment !== 'ALL' && r.equipment !== mlState.dashEquipment) return false;
      if (mlState.dashMc !== 'ALL' && r.mc !== mlState.dashMc) return false;
      if (mlState.dashCategory !== 'ALL' && r.category !== mlState.dashCategory) return false;
      return true;
    });

    const agg = {};
    filteredCc.forEach(r => {
      const sc = r.sub_category || 'Maintenance Consumable';
      if (!agg[sc]) agg[sc] = { spend: 0, lines: 0 };
      agg[sc].spend += Number(r.total_consumption) || 0;
      agg[sc].lines += 1;
    });

    const sorted = Object.entries(agg).sort((a, b) => b[1].spend - a[1].spend);
    const labels = sorted.map(([k]) => k);
    const spendM = sorted.map(([, v]) => Number((v.spend / 1e6).toFixed(2)));
    const lines = sorted.map(([, v]) => v.lines);

    mlState.charts.subcat = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'Total Spend (₹M)',
            data: spendM,
            backgroundColor: ['#1d6ff2', '#8b5cf6', '#f59e0b', '#ef5350', '#10b981'],
            borderRadius: 6,
            yAxisID: 'y'
          },
          {
            label: 'PO Line Count',
            data: lines,
            type: 'line',
            borderColor: '#10b981',
            backgroundColor: '#10b981',
            borderWidth: 2.2,
            tension: 0.25,
            pointRadius: 4.5,
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { boxWidth: 10, font: { size: 11, weight: 600 } } },
          tooltip: {
            callbacks: {
              label: (ctx) => ctx.datasetIndex === 0 ? `Spend: ₹${ctx.raw.toFixed(2)}M` : `PO Lines: ${fmtNum(ctx.raw)}`
            }
          }
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 600 } } },
          y: {
            beginAtZero: true,
            grid: { color: gridColor() },
            ticks: { callback: v => `₹${v}M`, font: { size: 10.5 } }
          },
          y1: {
            beginAtZero: true,
            position: 'right',
            grid: { display: false },
            ticks: { font: { size: 10.5 } }
          }
        }
      }
    });
  }

  function renderComponentLifeChart(scopedAll) {
    const canvas = document.getElementById('chartMlTopShortLife');
    if (!canvas || !window.Chart) return;
    if (mlState.charts.topLife) mlState.charts.topLife.destroy();

    const candidates = scopedAll.filter(r => r.intervals_count >= 2);
    const list = mlState.chartLifeMode === 'shortest'
      ? candidates.slice().sort((a, b) => a.avg_life_days - b.avg_life_days).slice(0, 12)
      : candidates.slice().sort((a, b) => b.total_spend - a.total_spend).slice(0, 12);

    const labels = list.map(r => `${r.description.slice(0, 26)} (${r.material.slice(0, 10)})`);
    const days = list.map(r => Math.round(r.avg_life_days));

    mlState.charts.topLife = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Average Component Life (Days)',
          data: days,
          backgroundColor: list.map(r => r.life_basis === 'Exact HMR' ? 'rgba(16, 185, 129, 0.85)' : 'rgba(29, 111, 242, 0.80)'),
          borderRadius: 5
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        indexAxis: 'y',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const it = list[ctx.dataIndex];
                return [
                  `Avg Life: ${Math.round(it.avg_life_days)} Days (${fmtNum(it.avg_life_hmr, 0)} HMR)`,
                  `Basis: ${it.life_basis} (n=${it.intervals_count} intervals) • Spend: ${fmtCur(it.total_spend)}`
                ];
              }
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: gridColor() },
            ticks: { callback: v => `${v} d`, font: { size: 10.5 } }
          },
          y: {
            grid: { display: false },
            ticks: { font: { size: 10 } }
          }
        }
      }
    });
  }

  function renderMaterialDrilldown(item) {
    const titleEl = document.getElementById('mlDrillTitle');
    const subEl = document.getElementById('mlDrillSub');
    const tbody = document.getElementById('tbodyMlMachineDetail');
    const canvas = document.getElementById('chartMlMachineLife');
    if (!item) return;

    const slabStepSample = item.equipments.includes('DUMPER') ? 5000 : 3000;
    const estPerSlab = Math.max(1, Math.ceil(slabStepSample / Math.max(100, item.avg_life_hmr)));

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-microscope" style="color:var(--brand-blue);"></i> ${esc(item.material)} — ${esc(item.description)}`;
    }
    if (subEl) {
      subEl.innerHTML = `Sub-Category: <strong>${esc(item.sub_category)}</strong> • Avg Life: <strong>${fmtNum(item.avg_life_hmr, 0)} HMR (${Math.round(item.avg_life_days)} Days)</strong> • Range: ${fmtNum(item.min_life_hmr, 0)}–${fmtNum(item.max_life_hmr, 0)} HMR • Next-Slab Est. Frequency: <strong>~${estPerSlab}× / slab</strong> • VMI Avail: <strong>${item.vmi_avail === null ? 'Unmapped' : fmtNum(item.vmi_avail)}</strong>`;
    }

    const machines = item._machines.slice().sort((a, b) => a.est_days_left - b.est_days_left);

    if (canvas && window.Chart) {
      if (mlState.charts.machineDetail) mlState.charts.machineDetail.destroy();
      mlState.charts.machineDetail = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels: machines.map(m => `${m.mc} (${m.cohort === 'New Fleet' ? 'New' : 'Old'})`),
          datasets: [{
            label: 'Elapsed Component Life (%)',
            data: machines.map(m => Math.min(200, Math.round(m.elapsed_pct))),
            backgroundColor: machines.map(m =>
              m.status === 'overdue' ? 'rgba(239, 68, 68, 0.85)'
                : (m.status === 'due_30' ? 'rgba(245, 158, 11, 0.85)'
                  : (m.status === 'due_90' ? 'rgba(29, 111, 242, 0.82)' : 'rgba(16, 185, 129, 0.82)'))
            ),
            borderRadius: 5
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const m = machines[ctx.dataIndex];
                  return `Elapsed: ${Math.round(m.elapsed_pct)}% (${fmtNum(m.elapsed_hmr, 0)} / ${fmtNum(item.avg_life_hmr, 0)} HMR) • ${m.est_days_left <= 0 ? 'OVERDUE' : Math.round(m.est_days_left) + ' days left'}`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 600 } } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `${v}%`, font: { size: 10.5 } }
            }
          }
        }
      });
    }

    if (tbody) {
      tbody.innerHTML = machines.map(m => {
        const stBadge = m.status === 'overdue' ? 'pl-act-order'
          : (m.status === 'due_30' ? 'pl-act-verify' : (m.status === 'due_90' ? 'badge-blue' : 'pl-act-stock'));
        const stLbl = m.status === 'overdue' ? 'OVERDUE'
          : (m.status === 'due_30' ? 'DUE ≤30d' : (m.status === 'due_90' ? 'PLAN ≤90d' : 'HEALTHY'));
        return `
          <tr>
            <td><strong>${esc(m.mc)}</strong> <span class="badge badge-neutral" style="font-size:9.5px;padding:1px 5px;">${m.cohort === 'New Fleet' ? 'New' : 'Old'}</span></td>
            <td>${esc(m.equipment)}<div style="font-size:10px;color:var(--text-muted);">${esc(m.cust_no)}</div></td>
            <td class="num">${fmtNum(m.current_smr, 0)}</td>
            <td class="num">${fmtNum(m.last_hmr, 0)}<div style="font-size:10px;color:var(--text-muted);">${esc(m.last_date || '—')}</div></td>
            <td class="num">${fmtNum(m.elapsed_hmr, 0)} <span style="font-size:10px;color:var(--text-muted);">(${Math.round(m.elapsed_pct)}%)</span></td>
            <td class="num" style="font-weight:700; color:${m.est_days_left <= 0 ? '#dc2626' : (m.est_days_left <= 30 ? '#d97706' : '#059669')};">${m.est_days_left <= 0 ? `${Math.round(m.est_days_left)} d` : `+${Math.round(m.est_days_left)} d`}</td>
            <td><span class="badge ${stBadge}">${stLbl}</span></td>
          </tr>
        `;
      }).join('');
    }
  }

  function syncFromDashboard(dashState) {
    if (!dashState) return;
    mlState.currencyMode = dashState.currencyMode || 'M';
    mlState.darkMode = Boolean(dashState.darkMode);
    mlState.dashCohort = dashState.fleetCohort || 'ALL';
    mlState.dashEquipment = dashState.equipment || 'ALL';
    mlState.dashMc = dashState.mc || 'ALL';
    mlState.dashCategory = dashState.category || 'ALL';
    mlState.dashSubCategory = dashState.subCategory || 'ALL';

    if (dashState.activeView === 'material-life' || dashState.activeView === 'all') {
      renderMaterialLife();
    }
  }

  function resizeCharts() {
    requestAnimationFrame(() => {
      Object.values(mlState.charts).forEach(ch => {
        if (ch && typeof ch.resize === 'function') ch.resize();
      });
    });
  }

  // Expose top material-life intelligence for KIM AI Copilot
  function getCopilotMaterialLifeContext(scope = {}) {
    const data = getData();
    const all = data.materialLife || [];
    const filtered = all.filter(item => {
      if (scope.equipment && scope.equipment !== 'ALL' && !(item.equipments || []).includes(scope.equipment)) return false;
      if (scope.mc && scope.mc !== 'ALL' && !(item.machines || []).some(m => m.mc === scope.mc)) return false;
      return true;
    });
    const exactRepeat = filtered.filter(r => r.life_basis === 'Exact HMR' && r.intervals_count >= 2);
    const overdueOrder = filtered.filter(r => r.vmi_action === 'ORDER NOW' || r.vmi_action === 'VERIFY & ORDER')
      .sort((a, b) => b.reorder_cost - a.reorder_cost);
    return {
      totalTrackedMaterials: filtered.length,
      exactHmrVerifiedCount: exactRepeat.length,
      topVerifiedLifespans: exactRepeat.slice(0, 12).map(r => ({
        umc: r.material, desc: r.description, subCategory: r.sub_category,
        intervals: r.intervals_count, avgLifeHmr: r.avg_life_hmr, avgLifeDays: r.avg_life_days,
        vmiAvail: r.vmi_avail, overdueUnits: r.overdue_units, minDaysLeft: r.min_days_left, action: r.vmi_action
      })),
      topUrgentReorders: overdueOrder.slice(0, 10).map(r => ({
        umc: r.material, desc: r.description, subCategory: r.sub_category,
        avgLifeDays: r.avg_life_days, avgLifeHmr: r.avg_life_hmr,
        overdueUnits: r.overdue_units, due30Units: r.due30_units,
        vmiAvail: r.vmi_avail, reorderQty: r.reorder_qty, reorderCost: Math.round(r.reorder_cost)
      }))
    };
  }

  window.KIM_MATERIAL_LIFE = {
    renderMaterialLife,
    syncFromDashboard,
    onViewActivated: () => { renderMaterialLife(); resizeCharts(); },
    resizeCharts,
    getCopilotMaterialLifeContext
  };

  window.addEventListener('DOMContentLoaded', () => {
    const api = window.__KIM_DASHBOARD_API;
    if (api && typeof api.getState === 'function') {
      syncFromDashboard(api.getState());
    }
  });
})();
