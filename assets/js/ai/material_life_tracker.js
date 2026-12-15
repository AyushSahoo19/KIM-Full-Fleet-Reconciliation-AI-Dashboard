// ============================================================================
// KIM MATERIAL LIFE TRACKING (HMR & DAYS) & VMI REPLACEMENT PLANNER v2.0
// - 12 Mechanical Material Categories (Filters, GET, Tyres/Rims, Hydraulics, etc.)
// - Equipment-Wise & Serial-Number-Wise Avg Life Graph + Table (Fleet/Dumper/Dozer/Loader)
// - Category-Wise Avg Life Graph + Clickable Summary Table
// - Individual Material Life Graph by M/C Serial Number vs. Fleet & Category Avg
// - Rich Avg Life Band + Custom Min/Max Range (Days or HMR) Filters + CSV Export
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
    // Tab-local filters
    lifeUnit: 'days',          // 'days' | 'hmr'
    matCategory: 'ALL',        // 12 mechanical material categories
    materialPick: 'ALL',       // specific UMC selected in dropdown
    lifeBand: 'ALL',           // 'ALL' | 'lt90' | '90_180' | '180_365' | '365_730' | 'gt730'
    minLife: null,
    maxLife: null,
    statusFilter: 'ALL',       // 'ALL' | 'overdue' | 'due_30' | 'due_90' | 'healthy' | 'dormant'
    basisFilter: 'REPEAT',     // 'ALL' | 'REPEAT' | 'EXACT'
    equipView: 'fleet',        // 'fleet' | 'DUMPER' | 'TRACK DOZER' | 'WHEEL LOADER' | 'units'
    catSortMode: 'avglife',    // 'avglife' | 'spend'
    drillChartMode: 'life',    // 'life' | 'elapsed'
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

  function getLifeVal(item) {
    return mlState.lifeUnit === 'hmr' ? (Number(item.avg_life_hmr) || 0) : (Number(item.avg_life_days) || 0);
  }

  function unitSuffix() {
    return mlState.lifeUnit === 'hmr' ? 'HMR' : 'Days';
  }

  function matchesLifeBand(item) {
    const d = Number(item.avg_life_days) || 0;
    const h = Number(item.avg_life_hmr) || 0;
    const isHmr = mlState.lifeUnit === 'hmr';
    const v = isHmr ? h : d;

    if (mlState.lifeBand === 'lt90') {
      if (isHmr ? h >= 800 : d >= 90) return false;
    } else if (mlState.lifeBand === '90_180') {
      if (isHmr ? (h < 800 || h >= 1800) : (d < 90 || d >= 180)) return false;
    } else if (mlState.lifeBand === '180_365') {
      if (isHmr ? (h < 1800 || h >= 3500) : (d < 180 || d >= 365)) return false;
    } else if (mlState.lifeBand === '365_730') {
      if (isHmr ? (h < 3500 || h >= 7000) : (d < 365 || d >= 730)) return false;
    } else if (mlState.lifeBand === 'gt730') {
      if (isHmr ? h < 7000 : d < 730) return false;
    }

    if (mlState.minLife !== null && !Number.isNaN(mlState.minLife) && v < mlState.minLife) return false;
    if (mlState.maxLife !== null && !Number.isNaN(mlState.maxLife) && v > mlState.maxLife) return false;
    return true;
  }

  function computeScopedMaterials(ignoreMatCategory = false) {
    const data = getData();
    const all = data.materialLife || [];

    const scoped = [];
    all.forEach(item => {
      if (mlState.dashCategory !== 'ALL' && item.category !== mlState.dashCategory) return;
      if (mlState.dashSubCategory !== 'ALL' && item.sub_category !== mlState.dashSubCategory) return;
      if (!ignoreMatCategory && mlState.matCategory !== 'ALL' && item.material_category !== mlState.matCategory) return;

      const matchedMachines = (item.machines || []).filter(m => {
        if (mlState.dashCohort !== 'ALL' && m.cohort !== mlState.dashCohort) return false;
        if (mlState.dashEquipment !== 'ALL' && m.equipment !== mlState.dashEquipment) return false;
        if (mlState.dashMc !== 'ALL' && m.mc !== mlState.dashMc) return false;
        return true;
      });
      if (!matchedMachines.length) return;

      let overdue = 0, due30 = 0, due90 = 0, healthy = 0, dormant = 0;
      const nonDormant = matchedMachines.filter(m => m.status !== 'dormant');
      const poolForWorst = nonDormant.length ? nonDormant : matchedMachines;
      let worst = poolForWorst[0];

      matchedMachines.forEach(m => {
        if (m.status === 'overdue') overdue++;
        else if (m.status === 'due_30') due30++;
        else if (m.status === 'due_90') due90++;
        else if (m.status === 'dormant') dormant++;
        else healthy++;
      });
      poolForWorst.forEach(m => {
        if (m.est_days_left < worst.est_days_left) worst = m;
      });

      const overallStatus = overdue > 0 ? 'overdue'
        : (due30 > 0 ? 'due_30'
          : (due90 > 0 ? 'due_90'
            : (healthy > 0 ? 'healthy' : 'dormant')));

      const urgentUnits = overdue + due30;
      const qtyPer = item.avg_qty_per_replace || 1;
      const demand30 = urgentUnits * qtyPer;
      const demand90 = (urgentUnits + due90) * qtyPer;
      const vmi = item.vmi_avail;

      let reorderQty = 0;
      let vmiAction = 'IN STOCK';
      if (overallStatus === 'dormant') {
        reorderQty = 0;
        vmiAction = 'DORMANT';
      } else if (vmi === null || vmi === undefined) {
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
        _dormant: dormant,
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

  function applyBasisAndLifeFilters(list) {
    return list.filter(r => {
      if (mlState.basisFilter === 'EXACT' && r.life_basis !== 'Exact HMR') return false;
      if (mlState.basisFilter === 'REPEAT' && r.intervals_count < 1) return false;
      if (!matchesLifeBand(r)) return false;
      return true;
    });
  }

  function populateCategoryDropdown(allScoped) {
    const sel = document.getElementById('mlMatCategoryFilter');
    if (!sel) return;
    const counts = {};
    allScoped.forEach(r => {
      const c = r.material_category || 'General & Other Spares';
      counts[c] = (counts[c] || 0) + 1;
    });
    const cats = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    let html = `<option value="ALL">All Material Categories (${allScoped.length} UMCs)</option>`;
    cats.forEach(([c, n]) => {
      html += `<option value="${esc(c)}">${esc(c)} (${n})</option>`;
    });
    sel.innerHTML = html;
    if (mlState.matCategory !== 'ALL' && !counts[mlState.matCategory]) {
      mlState.matCategory = 'ALL';
    }
    sel.value = mlState.matCategory;
  }

  function populateMaterialDropdown(filteredItems) {
    const sel = document.getElementById('mlMaterialSelect');
    if (!sel) return;
    const top = filteredItems.slice().sort((a, b) => b.total_spend - a.total_spend).slice(0, 250);
    let html = `<option value="ALL">All Matching Materials (${filteredItems.length} UMCs)</option>`;
    top.forEach(r => {
      html += `<option value="${esc(r.material)}">${esc(r.material)} — ${esc(r.description.slice(0, 32))} (${Math.round(r.avg_life_days)}d)</option>`;
    });
    sel.innerHTML = html;
    if (mlState.materialPick !== 'ALL' && !filteredItems.some(r => r.material === mlState.materialPick)) {
      mlState.materialPick = 'ALL';
    }
    sel.value = mlState.materialPick;
  }

  function initControlsOnce() {
    if (mlState.initialized) return;
    mlState.initialized = true;

    document.querySelectorAll('#mlLifeUnitPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.lifeUnit = btn.getAttribute('data-mlunit');
        document.querySelectorAll('#mlLifeUnitPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        const uLbl = document.getElementById('mlRangeUnitLbl');
        if (uLbl) uLbl.textContent = unitSuffix();
        renderMaterialLife();
      });
    });

    document.getElementById('mlMatCategoryFilter')?.addEventListener('change', (e) => {
      mlState.matCategory = e.target.value;
      mlState.materialPick = 'ALL';
      // If user picks Tyres, Rims & Wheels (which has First-Replace items), auto-switch basis to ALL so they see all tyre/wheel records immediately!
      if (mlState.matCategory === 'Tyres, Rims & Wheels' && mlState.basisFilter !== 'ALL') {
        mlState.basisFilter = 'ALL';
        const bSel = document.getElementById('mlBasisFilter');
        if (bSel) bSel.value = 'ALL';
      }
      renderMaterialLife();
    });

    document.getElementById('mlMaterialSelect')?.addEventListener('change', (e) => {
      mlState.materialPick = e.target.value;
      if (mlState.materialPick !== 'ALL') {
        mlState.selectedMaterial = mlState.materialPick;
      }
      renderMaterialLife();
    });

    document.getElementById('mlLifeBandFilter')?.addEventListener('change', (e) => {
      mlState.lifeBand = e.target.value;
      renderMaterialLife();
    });

    const bindRange = (id, key) => {
      document.getElementById(id)?.addEventListener('input', (e) => {
        const raw = e.target.value.trim();
        mlState[key] = raw === '' ? null : Number(raw);
        renderMaterialLife();
      });
    };
    bindRange('mlMinLife', 'minLife');
    bindRange('mlMaxLife', 'maxLife');

    document.getElementById('mlBasisFilter')?.addEventListener('change', (e) => {
      mlState.basisFilter = e.target.value;
      renderMaterialLife();
    });

    document.getElementById('mlSearchInput')?.addEventListener('input', (e) => {
      mlState.searchQuery = e.target.value.trim().toLowerCase();
      renderMaterialLife();
    });

    document.getElementById('btnResetMlFilters')?.addEventListener('click', () => {
      mlState.matCategory = 'ALL';
      mlState.materialPick = 'ALL';
      mlState.lifeBand = 'ALL';
      mlState.minLife = null;
      mlState.maxLife = null;
      mlState.statusFilter = 'ALL';
      mlState.basisFilter = 'REPEAT';
      mlState.searchQuery = '';
      ['mlMatCategoryFilter', 'mlMaterialSelect', 'mlLifeBandFilter'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'ALL';
      });
      const bEl = document.getElementById('mlBasisFilter');
      if (bEl) bEl.value = 'REPEAT';
      ['mlMinLife', 'mlMaxLife', 'mlSearchInput'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.querySelectorAll('#mlStatusPills .seg-btn').forEach(b => b.classList.toggle('active', b.getAttribute('data-mlst') === 'ALL'));
      renderMaterialLife();
    });

    document.querySelectorAll('#mlEquipViewPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.equipView = btn.getAttribute('data-mleqv');
        document.querySelectorAll('#mlEquipViewPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlChartLifeModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.catSortMode = btn.getAttribute('data-mlcm');
        document.querySelectorAll('#mlChartLifeModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlDrillChartModePills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.drillChartMode = btn.getAttribute('data-mldm');
        document.querySelectorAll('#mlDrillChartModePills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.querySelectorAll('#mlStatusPills .seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        mlState.statusFilter = btn.getAttribute('data-mlst');
        document.querySelectorAll('#mlStatusPills .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderMaterialLife();
      });
    });

    document.getElementById('btnExportMaterialLifeCsv')?.addEventListener('click', () => {
      const headers = [
        'Material (UMC)', 'Product Description', 'Material Category', 'Spend Category', 'Spare Sub-Category',
        'Life Basis', 'Repeat Intervals', 'Avg Life (HMR)', 'Avg Hrs/Day', 'Avg Life (Days)',
        'Active Units', 'Overdue Units', 'Due <=30d Units', 'Dormant Units', 'Worst Machine', 'Min Days Left',
        'VMI Available', '30d Reorder Qty', 'Est Reorder Cost (INR)', 'VMI Action'
      ];
      const rows = mlState.lastExportRows.map(r => [
        r.material, r.description, r.material_category, r.category, r.sub_category,
        r.life_basis, r.intervals_count, r.avg_life_hmr, r.avg_daily_hrs, r.avg_life_days,
        r._machines.length, r._overdue, r._due30, r._dormant, r._worstMc, r._minDaysLeft,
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
      a.download = `KIM_Material_Life_VMI_${mlState.matCategory.replace(/[^A-Za-z0-9]+/g, '_')}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  // ==========================================================================
  // SECTION 1: EQUIPMENT-WISE & SERIAL-NUMBER-WISE AVERAGE LIFE (GRAPH + TABLE)
  // ==========================================================================
  function renderEquipmentLifeSection(filteredItems) {
    const titleEl = document.getElementById('mlEquipSectionTitle');
    const subEl = document.getElementById('mlEquipSectionSub');
    const canvas = document.getElementById('chartMlEquipAvgLife');
    const tbody = document.getElementById('tbodyMlEquipLife');
    if (!canvas || !tbody) return;

    const isHmr = mlState.lifeUnit === 'hmr';
    const catTag = mlState.matCategory === 'ALL' ? 'All Filtered Materials' : mlState.matCategory;
    const matTag = mlState.materialPick !== 'ALL' ? ` • ${mlState.materialPick}` : '';
    const viewLabels = {
      fleet: 'Fleet-Wise (By Equipment Type)',
      DUMPER: 'Dumper-Wise (10 Units)',
      'TRACK DOZER': 'Track Dozer-Wise (4 Units)',
      'WHEEL LOADER': 'Wheel Loader-Wise (2 Active Units)',
      units: 'All Active Fleet Units (20 Units)'
    };

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-truck-monster" style="color:var(--brand-blue);"></i> ${esc(viewLabels[mlState.equipView] || 'Equipment-Wise')} Avg Life — ${esc(catTag)}${esc(matTag)}`;
    }
    if (subEl) {
      subEl.textContent = `Compares average observed life (${unitSuffix()}) across machines vs. overall fleet benchmark for ${catTag}`;
    }

    // Aggregate observed per-machine lives across filteredItems
    const groups = {};
    const ensureGroup = (key, label, sub, cohort, dailyHrs) => {
      if (!groups[key]) {
        groups[key] = { key, label, sub, cohort, dailyHrs, hmrVals: [], dayVals: [], mats: new Set(), due30: 0 };
      }
      return groups[key];
    };

    filteredItems.forEach(item => {
      if (mlState.materialPick !== 'ALL' && item.material !== mlState.materialPick) return;
      item._machines.forEach(m => {
        if (mlState.equipView === 'DUMPER' && m.equipment !== 'DUMPER') return;
        if (mlState.equipView === 'TRACK DOZER' && m.equipment !== 'TRACK DOZER') return;
        if (mlState.equipView === 'WHEEL LOADER' && m.equipment !== 'WHEEL LOADER') return;

        const key = mlState.equipView === 'fleet' ? m.equipment : m.mc;
        const label = mlState.equipView === 'fleet' ? m.equipment : `${m.mc} (${m.cohort === 'New Fleet' ? 'New' : 'Old'})`;
        const sub = mlState.equipView === 'fleet' ? m.model : `${m.equipment} • ${m.cust_no}`;
        const g = ensureGroup(key, label, sub, m.cohort, m.daily_hrs || item.avg_daily_hrs);

        // Prefer machine's own observed interval avg if available, else item's fleet avg life scaled to machine daily utilization
        const obsHmr = m.mc_avg_hmr || item.avg_life_hmr;
        const obsDays = m.mc_avg_days || (m.daily_hrs > 0 ? obsHmr / m.daily_hrs : item.avg_life_days);
        if (obsHmr > 0) g.hmrVals.push(obsHmr);
        if (obsDays > 0) g.dayVals.push(obsDays);
        g.mats.add(item.material);
        if (m.status === 'overdue' || m.status === 'due_30') g.due30++;
      });
    });

    const rows = Object.values(groups).map(g => {
      const avgHmr = g.hmrVals.length ? g.hmrVals.reduce((a, b) => a + b, 0) / g.hmrVals.length : 0;
      const avgDays = g.dayVals.length ? g.dayVals.reduce((a, b) => a + b, 0) / g.dayVals.length : 0;
      return {
        ...g,
        matCount: g.mats.size,
        avgHmr,
        avgDays,
        metricVal: isHmr ? avgHmr : avgDays
      };
    }).sort((a, b) => b.metricVal - a.metricVal);

    const fleetAvg = rows.length ? rows.reduce((s, r) => s + r.metricVal, 0) / rows.length : 0;

    if (window.Chart) {
      if (mlState.charts.equipAvg) mlState.charts.equipAvg.destroy();
      const labels = rows.map(r => r.label);
      const vals = rows.map(r => Math.round(r.metricVal));
      const benchLine = rows.map(() => Math.round(fleetAvg));

      mlState.charts.equipAvg = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              label: `Avg Life (${unitSuffix()})`,
              data: vals,
              backgroundColor: vals.map(v => v >= fleetAvg ? 'rgba(16, 185, 129, 0.84)' : 'rgba(29, 111, 242, 0.82)'),
              borderRadius: 6
            },
            {
              label: `Fleet Benchmark (${fmtNum(Math.round(fleetAvg))} ${unitSuffix()})`,
              data: benchLine,
              type: 'line',
              borderColor: '#f59e0b',
              borderDash: [6, 4],
              borderWidth: 2,
              pointRadius: 0
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  if (ctx.datasetIndex === 1) return `Fleet Avg: ${fmtNum(ctx.raw)} ${unitSuffix()}`;
                  const r = rows[ctx.dataIndex];
                  return `${r.label}: ${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • ${r.matCount} UMCs`;
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
            y: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `${fmtNum(v)} ${isHmr ? 'h' : 'd'}`, font: { size: 10.5 } }
            }
          }
        }
      });
    }

    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:20px; color:var(--text-muted);">No life records match this equipment scope and filter.</td></tr>`;
    } else {
      tbody.innerHTML = rows.map(r => {
        const diffPct = fleetAvg > 0 ? ((r.metricVal - fleetAvg) / fleetAvg) * 100 : 0;
        const diffCls = diffPct >= 5 ? 'badge-green' : (diffPct <= -10 ? 'badge-red' : 'badge-neutral');
        const diffTxt = `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(0)}%`;
        return `
          <tr>
            <td><strong>${esc(r.label)}</strong><div style="font-size:10px;color:var(--text-muted);">${esc(r.sub)}</div></td>
            <td class="num">${fmtNum(r.matCount)}</td>
            <td class="num"><strong>${fmtNum(r.avgHmr, 0)}</strong></td>
            <td class="num" style="font-weight:700; color:var(--brand-blue);">${fmtNum(r.avgDays, 0)} d</td>
            <td class="num">${(r.dailyHrs || 0).toFixed(1)}</td>
            <td class="num" style="font-weight:700; color:${r.due30 > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.due30)}</td>
            <td><span class="badge ${diffCls}">${diffTxt}</span></td>
          </tr>
        `;
      }).join('');
    }
  }

  // ==========================================================================
  // SECTION 2: MATERIAL CATEGORY-WISE AVERAGE LIFE (GRAPH + CLICKABLE TABLE)
  // ==========================================================================
  function renderCategoryLifeSection(allCatFiltered) {
    const canvas = document.getElementById('chartMlCatAvgLife');
    const tbody = document.getElementById('tbodyMlCatSummary');
    if (!canvas || !tbody) return;

    const isHmr = mlState.lifeUnit === 'hmr';
    const catMap = {};
    allCatFiltered.forEach(r => {
      const c = r.material_category || 'General & Other Spares';
      if (!catMap[c]) {
        catMap[c] = { cat: c, count: 0, hmrSum: 0, daySum: 0, spend: 0, due30: 0 };
      }
      catMap[c].count++;
      catMap[c].hmrSum += Number(r.avg_life_hmr) || 0;
      catMap[c].daySum += Number(r.avg_life_days) || 0;
      catMap[c].spend += Number(r.total_spend) || 0;
      if (r._overallStatus === 'overdue' || r._overallStatus === 'due_30') catMap[c].due30++;
    });

    const catRows = Object.values(catMap).map(g => ({
      cat: g.cat,
      count: g.count,
      avgHmr: g.count ? g.hmrSum / g.count : 0,
      avgDays: g.count ? g.daySum / g.count : 0,
      spend: g.spend,
      due30: g.due30
    }));

    if (mlState.catSortMode === 'spend') {
      catRows.sort((a, b) => b.spend - a.spend);
    } else {
      catRows.sort((a, b) => (isHmr ? a.avgHmr - b.avgHmr : a.avgDays - b.avgDays));
    }

    // Build lookup map of category avg for watchlist comparison
    const catAvgMap = {};
    catRows.forEach(r => { catAvgMap[r.cat] = { avgHmr: r.avgHmr, avgDays: r.avgDays }; });

    if (window.Chart) {
      if (mlState.charts.catLife) mlState.charts.catLife.destroy();
      const labels = catRows.map(r => r.cat);
      const vals = catRows.map(r => Math.round(isHmr ? r.avgHmr : r.avgDays));

      mlState.charts.catLife = new Chart(canvas.getContext('2d'), {
        type: 'bar',
        data: {
          labels,
          datasets: [{
            label: `Category Avg Life (${unitSuffix()})`,
            data: vals,
            backgroundColor: catRows.map(r =>
              r.cat === mlState.matCategory ? '#1d6ff2' : 'rgba(16, 185, 129, 0.78)'
            ),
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
                  const r = catRows[ctx.dataIndex];
                  return `${r.cat}: Avg ${Math.round(r.avgDays)} Days (${fmtNum(r.avgHmr, 0)} HMR) • ${r.count} UMCs • ${fmtCur(r.spend)}`;
                }
              }
            }
          },
          scales: {
            x: {
              beginAtZero: true,
              grid: { color: gridColor() },
              ticks: { callback: v => `${fmtNum(v)} ${isHmr ? 'h' : 'd'}`, font: { size: 10.5 } }
            },
            y: { grid: { display: false }, ticks: { font: { size: 10.5, weight: 600 } } }
          }
        }
      });
    }

    tbody.innerHTML = catRows.map(r => {
      const isSel = r.cat === mlState.matCategory;
      return `
        <tr data-ml-cat="${esc(r.cat)}" class="pl-row-clickable ${isSel ? 'pl-row-selected' : ''}">
          <td><strong>${esc(r.cat)}</strong></td>
          <td class="num">${fmtNum(r.count)}</td>
          <td class="num">${fmtNum(r.avgHmr, 0)}</td>
          <td class="num" style="font-weight:700; color:var(--brand-blue);">${fmtNum(r.avgDays, 0)} d</td>
          <td class="num">${fmtCur(r.spend)}</td>
          <td class="num" style="font-weight:700; color:${r.due30 > 0 ? '#dc2626' : '#059669'};">${fmtNum(r.due30)}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-ml-cat]').forEach(tr => {
      tr.addEventListener('click', () => {
        const picked = tr.getAttribute('data-ml-cat');
        mlState.matCategory = mlState.matCategory === picked ? 'ALL' : picked;
        mlState.materialPick = 'ALL';
        const sel = document.getElementById('mlMatCategoryFilter');
        if (sel) sel.value = mlState.matCategory;
        renderMaterialLife();
      });
    });

    return catAvgMap;
  }

  // ==========================================================================
  // SECTION 3: INDIVIDUAL MATERIAL LIFE BY SERIAL NUMBER / EQUIPMENT
  // ==========================================================================
  function renderMaterialDrilldown(item, catAvgMap) {
    const titleEl = document.getElementById('mlDrillTitle');
    const subEl = document.getElementById('mlDrillSub');
    const tbody = document.getElementById('tbodyMlMachineDetail');
    const canvas = document.getElementById('chartMlMachineLife');
    if (!item || !canvas || !tbody) return;

    const isHmr = mlState.lifeUnit === 'hmr';
    const fleetAvgMetric = isHmr ? item.avg_life_hmr : item.avg_life_days;
    const catInfo = catAvgMap[item.material_category];
    const catAvgTxt = catInfo ? `${Math.round(catInfo.avgDays)}d (${fmtNum(catInfo.avgHmr, 0)} HMR)` : '—';
    const slabStepSample = item.equipments.includes('DUMPER') ? 5000 : 3000;
    const estPerSlab = Math.max(1, Math.ceil(slabStepSample / Math.max(100, item.avg_life_hmr)));

    if (titleEl) {
      titleEl.innerHTML = `<i class="fa-solid fa-chart-column" style="color:var(--brand-blue);"></i> ${esc(item.material)} — ${esc(item.description)} <span class="badge badge-blue" style="margin-left:6px;">${esc(item.material_category)}</span>`;
    }
    if (subEl) {
      subEl.innerHTML = `Fleet Avg Life: <strong>${Math.round(item.avg_life_days)} Days (${fmtNum(item.avg_life_hmr, 0)} HMR)</strong> • Category Avg: <strong>${catAvgTxt}</strong> • Next-Slab Freq: <strong>~${estPerSlab}×/slab</strong> • VMI: <strong>${item.vmi_avail === null ? 'Unmapped' : fmtNum(item.vmi_avail)}</strong>`;
    }

    const machines = item._machines.slice().sort((a, b) => {
      if (mlState.drillChartMode === 'life') {
        const va = isHmr ? (a.mc_avg_hmr || item.avg_life_hmr) : (a.mc_avg_days || item.avg_life_days);
        const vb = isHmr ? (b.mc_avg_hmr || item.avg_life_hmr) : (b.mc_avg_days || item.avg_life_days);
        return va - vb; // shortest-life serial numbers first so underperformers jump out!
      }
      return a.est_days_left - b.est_days_left;
    });

    if (window.Chart) {
      if (mlState.charts.machineDetail) mlState.charts.machineDetail.destroy();
      const labels = machines.map(m => `${m.mc} (${m.cohort === 'New Fleet' ? 'New' : 'Old'})`);

      if (mlState.drillChartMode === 'life') {
        const indVals = machines.map(m => {
          const val = isHmr
            ? (m.mc_avg_hmr || item.avg_life_hmr)
            : (m.mc_avg_days || (m.daily_hrs > 0 ? item.avg_life_hmr / m.daily_hrs : item.avg_life_days));
          return Math.round(val);
        });
        const avgLine = machines.map(() => Math.round(fleetAvgMetric));

        mlState.charts.machineDetail = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: `Individual M/C Life (${unitSuffix()})`,
                data: indVals,
                backgroundColor: machines.map((m, idx) => {
                  if (!m.mc_avg_hmr) return 'rgba(148, 163, 184, 0.55)'; // single-event fleet est
                  return indVals[idx] >= fleetAvgMetric ? 'rgba(16, 185, 129, 0.85)' : 'rgba(239, 68, 68, 0.80)';
                }),
                borderRadius: 5
              },
              {
                label: `Material Fleet Avg (${fmtNum(Math.round(fleetAvgMetric))} ${unitSuffix()})`,
                data: avgLine,
                type: 'line',
                borderColor: '#1d6ff2',
                borderDash: [6, 4],
                borderWidth: 2.2,
                pointRadius: 0
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10.5, weight: 600 } } },
              tooltip: {
                callbacks: {
                  label: (ctx) => {
                    if (ctx.datasetIndex === 1) return `Fleet Avg: ${fmtNum(ctx.raw)} ${unitSuffix()}`;
                    const m = machines[ctx.dataIndex];
                    const tag = m.mc_avg_hmr ? `Observed (${m.mc_intervals} intervals)` : 'Est. (1 event only)';
                    return `${m.mc} (${m.equipment}): ${fmtNum(ctx.raw)} ${unitSuffix()} — ${tag}`;
                  }
                }
              }
            },
            scales: {
              x: { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
              y: {
                beginAtZero: true,
                grid: { color: gridColor() },
                ticks: { callback: v => `${fmtNum(v)} ${isHmr ? 'h' : 'd'}`, font: { size: 10.5 } }
              }
            }
          }
        });
      } else {
        mlState.charts.machineDetail = new Chart(canvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [{
              label: 'Elapsed Component Life (%)',
              data: machines.map(m => Math.min(200, Math.round(m.elapsed_pct))),
              backgroundColor: machines.map(m =>
                m.status === 'dormant' ? 'rgba(148, 163, 184, 0.55)'
                  : (m.status === 'overdue' ? 'rgba(239, 68, 68, 0.85)'
                    : (m.status === 'due_30' ? 'rgba(245, 158, 11, 0.85)'
                      : (m.status === 'due_90' ? 'rgba(29, 111, 242, 0.82)' : 'rgba(16, 185, 129, 0.82)')))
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
                    return `Elapsed: ${Math.round(m.elapsed_pct)}% (${fmtNum(m.elapsed_hmr, 0)} / ${fmtNum(item.avg_life_hmr, 0)} HMR)`;
                  }
                }
              }
            },
            scales: {
              x: { grid: { display: false }, ticks: { font: { size: 10, weight: 600 } } },
              y: { beginAtZero: true, grid: { color: gridColor() }, ticks: { callback: v => `${v}%`, font: { size: 10.5 } } }
            }
          }
        });
      }
    }

    tbody.innerHTML = machines.map(m => {
      const stBadge = m.status === 'dormant' ? 'badge-neutral'
        : (m.status === 'overdue' ? 'pl-act-order'
          : (m.status === 'due_30' ? 'pl-act-verify' : (m.status === 'due_90' ? 'badge-blue' : 'pl-act-stock')));
      const stLbl = m.status === 'dormant' ? 'DORMANT'
        : (m.status === 'overdue' ? 'OVERDUE'
          : (m.status === 'due_30' ? 'DUE ≤30d' : (m.status === 'due_90' ? 'PLAN ≤90d' : 'HEALTHY')));

      const indVal = isHmr ? m.mc_avg_hmr : m.mc_avg_days;
      const vsPct = (indVal && fleetAvgMetric > 0) ? ((indVal - fleetAvgMetric) / fleetAvgMetric) * 100 : null;
      const vsBadge = vsPct === null
        ? `<span class="badge badge-neutral">1 Event</span>`
        : `<span class="badge ${vsPct >= 5 ? 'badge-green' : (vsPct <= -10 ? 'badge-red' : 'badge-neutral')}">${vsPct >= 0 ? '+' : ''}${vsPct.toFixed(0)}%</span>`;

      const indDisp = m.mc_avg_hmr
        ? `<strong>${Math.round(m.mc_avg_days || 0)} d</strong> <div style="font-size:10px;color:var(--text-muted);">${fmtNum(m.mc_avg_hmr, 0)} HMR (n=${m.mc_intervals})</div>`
        : `<span style="color:var(--text-muted); font-size:11px;">~${Math.round(item.avg_life_days)} d (Est.)</span>`;

      return `
        <tr>
          <td><strong>${esc(m.mc)}</strong> <span class="badge badge-neutral" style="font-size:9.5px;padding:1px 5px;">${m.cohort === 'New Fleet' ? 'New' : 'Old'}</span></td>
          <td>${esc(m.equipment)}<div style="font-size:10px;color:var(--text-muted);">${esc(m.cust_no)}</div></td>
          <td class="num">${indDisp}</td>
          <td class="num">${vsBadge}</td>
          <td class="num">${fmtNum(m.last_hmr, 0)}<div style="font-size:10px;color:var(--text-muted);">${esc(m.last_date || '—')}</div></td>
          <td class="num" style="font-weight:700; color:${m.status === 'dormant' ? 'var(--text-muted)' : (m.est_days_left <= 0 ? '#dc2626' : (m.est_days_left <= 30 ? '#d97706' : '#059669'))};">${m.status === 'dormant' ? 'Dormant' : (m.est_days_left <= 0 ? `${Math.round(m.est_days_left)} d` : `+${Math.round(m.est_days_left)} d`)}</td>
          <td><span class="badge ${stBadge}">${stLbl}</span></td>
        </tr>
      `;
    }).join('');
  }

  // ==========================================================================
  // MASTER RENDER LOOP
  // ==========================================================================
  function renderMaterialLife() {
    const panel = document.getElementById('view-material-life');
    if (!panel) return;
    initControlsOnce();

    // 1. All scoped ignoring matCategory (for Category Dropdown always showing all 12 categories including Tyres/Rims, + Category Summary Chart)
    const allRawIgnoringCat = computeScopedMaterials(true);
    const allIgnoringCat = applyBasisAndLifeFilters(allRawIgnoringCat);
    populateCategoryDropdown(allRawIgnoringCat);

    // 2. Scoped including active matCategory
    const scopedAll = computeScopedMaterials(false);
    const basisAndLifeFiltered = applyBasisAndLifeFilters(scopedAll);
    populateMaterialDropdown(basisAndLifeFiltered);

    // 3. Apply text search & specific material pick
    const searchFiltered = basisAndLifeFiltered.filter(r => {
      if (mlState.materialPick !== 'ALL' && r.material !== mlState.materialPick) return false;
      if (mlState.searchQuery) {
        const hay = `${r.material} ${r.description} ${r.material_category} ${r.sub_category} ${r.category} ${r._machines.map(m => m.mc).join(' ')}`.toLowerCase();
        if (!hay.includes(mlState.searchQuery)) return false;
      }
      return true;
    });

    // 4. KPIs
    const exactCnt = searchFiltered.filter(r => r.life_basis === 'Exact HMR').length;
    const derivedCnt = searchFiltered.filter(r => r.life_basis === 'SMR-Derived').length;
    const daysArr = searchFiltered.map(r => r.avg_life_days).filter(v => v > 0).sort((a, b) => a - b);
    const hmrArr = searchFiltered.map(r => r.avg_life_hmr).filter(v => v > 0).sort((a, b) => a - b);
    const avgDays = daysArr.length ? daysArr.reduce((a, b) => a + b, 0) / daysArr.length : 0;
    const avgHmr = hmrArr.length ? hmrArr.reduce((a, b) => a + b, 0) / hmrArr.length : 0;
    const medDays = daysArr.length ? daysArr[Math.floor(daysArr.length / 2)] : 0;

    const urgentItems = searchFiltered.filter(r => r._overallStatus === 'overdue' || r._overallStatus === 'due_30');
    const orderNowItems = searchFiltered.filter(r => r._vmiAction === 'ORDER NOW' || r._vmiAction === 'VERIFY & ORDER');
    const reorderSpend = orderNowItems.reduce((s, r) => s + r._reorderCost, 0);

    const kpiEl = document.getElementById('mlKpiGrid');
    if (kpiEl) {
      kpiEl.innerHTML = `
        <div class="pl-kpi-card pl-accent-blue">
          <div class="pl-kpi-top"><span>Filtered Materials</span><i class="fa-solid fa-heart-pulse"></i></div>
          <div class="pl-kpi-val">${fmtNum(searchFiltered.length)} UMCs</div>
          <div class="pl-kpi-sub"><strong>${exactCnt}</strong> Exact HMR • <strong>${derivedCnt}</strong> SMR-Derived</div>
        </div>
        <div class="pl-kpi-card pl-accent-green">
          <div class="pl-kpi-top"><span>Mean / Median Part Life</span><i class="fa-solid fa-hourglass-half"></i></div>
          <div class="pl-kpi-val">${avgDays > 0 ? `${fmtNum(avgDays, 0)} d / ${fmtNum(medDays, 0)} d` : '—'}</div>
          <div class="pl-kpi-sub">Avg <strong>${fmtNum(avgHmr, 0)} HMR</strong> across filtered scope</div>
        </div>
        <div class="pl-kpi-card pl-accent-red">
          <div class="pl-kpi-top"><span>Active Overdue / Due ≤30d</span><i class="fa-solid fa-bell"></i></div>
          <div class="pl-kpi-val" style="color:#dc2626;">${fmtNum(urgentItems.length)} Parts</div>
          <div class="pl-kpi-sub">Dormant/superseded units cleanly excluded</div>
        </div>
        <div class="pl-kpi-card pl-accent-amber">
          <div class="pl-kpi-top"><span>30-Day Life Reorder Value</span><i class="fa-solid fa-truck-fast"></i></div>
          <div class="pl-kpi-val">${fmtCur(reorderSpend)}</div>
          <div class="pl-kpi-sub"><strong>${orderNowItems.length}</strong> UMCs require VMI order / verification</div>
        </div>
      `;
    }

    // 5. Render Equipment-Wise & Category-Wise sections
    renderEquipmentLifeSection(searchFiltered);
    const catAvgMap = renderCategoryLifeSection(allIgnoringCat);

    // 6. Status Pills & Watchlist Table
    const setPill = (k, lbl) => {
      const btn = document.querySelector(`#mlStatusPills .seg-btn[data-mlst="${k}"]`);
      if (btn) btn.textContent = lbl;
    };
    setPill('ALL', `All (${searchFiltered.length})`);
    setPill('overdue', `Overdue (${searchFiltered.filter(r => r._overallStatus === 'overdue').length})`);
    setPill('due_30', `Due ≤30d (${searchFiltered.filter(r => r._overallStatus === 'due_30').length})`);
    setPill('due_90', `Plan 31–90d (${searchFiltered.filter(r => r._overallStatus === 'due_90').length})`);
    setPill('healthy', `Healthy (${searchFiltered.filter(r => r._overallStatus === 'healthy').length})`);
    setPill('dormant', `Dormant (${searchFiltered.filter(r => r._overallStatus === 'dormant').length})`);

    const tableRows = searchFiltered.filter(r =>
      mlState.statusFilter === 'ALL' || r._overallStatus === mlState.statusFilter
    ).sort((a, b) => {
      const stW = { overdue: 0, due_30: 1, due_90: 2, healthy: 3, dormant: 4 };
      if (stW[a._overallStatus] !== stW[b._overallStatus]) return stW[a._overallStatus] - stW[b._overallStatus];
      return b.total_spend - a.total_spend;
    });

    mlState.lastExportRows = tableRows;

    if (mlState.materialPick !== 'ALL') {
      mlState.selectedMaterial = mlState.materialPick;
    } else if (!mlState.selectedMaterial || !tableRows.some(r => r.material === mlState.selectedMaterial)) {
      mlState.selectedMaterial = tableRows[0]?.material || searchFiltered[0]?.material || null;
    }

    const tbody = document.getElementById('tbodyMaterialLife');
    if (tbody) {
      if (!tableRows.length) {
        tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:24px; color:var(--text-muted);">No materials match the active Avg Life / Category filters. Click the reset icon to clear filters.</td></tr>`;
      } else {
        tbody.innerHTML = tableRows.slice(0, 150).map(r => {
          const isSel = r.material === mlState.selectedMaterial;
          const basisCls = r.life_basis === 'Exact HMR' ? 'badge-green'
            : (r.life_basis === 'SMR-Derived' ? 'badge-blue' : 'badge-neutral');
          const actCls = r._vmiAction === 'ORDER NOW' ? 'pl-act-order'
            : (r._vmiAction === 'DORMANT' ? 'badge-neutral'
              : (r._vmiAction.includes('VERIFY') || r._vmiAction === 'PLAN REORDER' ? 'pl-act-verify' : 'pl-act-stock'));

          const catInfo = catAvgMap[r.material_category];
          const catRef = catInfo ? (mlState.lifeUnit === 'hmr' ? catInfo.avgHmr : catInfo.avgDays) : 0;
          const vsCatPct = catRef > 0 ? ((getLifeVal(r) - catRef) / catRef) * 100 : 0;
          const vsCatCls = vsCatPct >= 10 ? 'badge-green' : (vsCatPct <= -15 ? 'badge-red' : 'badge-neutral');

          const pctCapped = Math.min(100, Math.max(0, r._maxElapsedPct));
          const barCol = r._overallStatus === 'dormant' ? '#94a3b8'
            : (r._overallStatus === 'overdue' ? '#ef4444'
              : (r._overallStatus === 'due_30' ? '#f59e0b' : (r._overallStatus === 'due_90' ? '#1d6ff2' : '#10b981')));

          const daysTxt = r._overallStatus === 'dormant'
            ? `<span style="color:var(--text-muted); font-size:11px;">Dormant</span>`
            : (r._minDaysLeft <= 0
              ? `<span style="color:#dc2626; font-weight:800;">Overdue (${Math.abs(Math.round(r._minDaysLeft))}d)</span>`
              : (r._minDaysLeft <= 30
                ? `<span style="color:#d97706; font-weight:800;">${Math.round(r._minDaysLeft)} d left</span>`
                : `<span style="color:#059669; font-weight:700;">${Math.round(r._minDaysLeft)} d left</span>`));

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
                <div style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;" title="${esc(r.description)}">${esc(r.description)}</div>
                <span class="badge badge-neutral" style="font-size:9.5px; padding:1px 6px; margin-top:2px;">${esc(r.material_category)}</span>
              </td>
              <td class="num"><strong>${fmtNum(r.avg_life_hmr, 0)}</strong></td>
              <td class="num"><strong style="font-size:12px; color:var(--brand-blue);">${fmtNum(r.avg_life_days, 0)} d</strong></td>
              <td><span class="badge ${vsCatCls}" title="Compared vs ${esc(r.material_category)} Avg">${vsCatPct >= 0 ? '+' : ''}${vsCatPct.toFixed(0)}%</span></td>
              <td style="min-width:110px;">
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
            const found = tableRows.find(r => r.material === mlState.selectedMaterial) || searchFiltered.find(r => r.material === mlState.selectedMaterial);
            if (found) renderMaterialDrilldown(found, catAvgMap);
            document.getElementById('mlDrilldownCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          });
        });
      }
    }

    // 7. Render Individual Material Serial-Number Life Graph & Table
    const activeItem = tableRows.find(r => r.material === mlState.selectedMaterial) || searchFiltered[0] || null;
    if (activeItem) renderMaterialDrilldown(activeItem, catAvgMap);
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
        umc: r.material, desc: r.description, materialCategory: r.material_category, subCategory: r.sub_category,
        intervals: r.intervals_count, avgLifeHmr: r.avg_life_hmr, avgLifeDays: r.avg_life_days,
        vmiAvail: r.vmi_avail, overdueUnits: r.overdue_units, minDaysLeft: r.min_days_left, action: r.vmi_action
      })),
      topUrgentReorders: overdueOrder.slice(0, 10).map(r => ({
        umc: r.material, desc: r.description, materialCategory: r.material_category,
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
