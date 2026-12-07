// ============================================================================
// KIM AI COPILOT — REAL-TIME STREAMING CHATGPT-GRADE INTERFACE & WIDGET ENGINE
// Streams live responses from /api/chat (Gemini 3.5 Flash Lite / Groq failover)
// with instant deterministic local fallback & inline visual Chart.js templates.
// ============================================================================

(function () {
  const STORAGE_KEY = 'kim_ai_copilot_sessions_v1';
  const STARTER_PROMPTS = [
    {
      tag: 'Fleet Overview',
      icon: 'fa-chart-pie',
      text: 'Why is the KIM fleet at -₹40.52M net CAP balance? Break down by equipment type.'
    },
    {
      tag: 'Dumper Comparison',
      icon: 'fa-truck-moving',
      text: 'Compare all 4 HD785-7 dumpers (N10706, N10710, N10711, N10712) across slabs with charts.'
    },
    {
      tag: 'Track Dozer Audit',
      icon: 'fa-tractor',
      text: 'Analyze all 3 Track Dozers (45086, 45087, 45088) — why are they in overrun and which slab spiked?'
    },
    {
      tag: 'Top Cost Drivers',
      icon: 'fa-screwdriver-wrench',
      text: 'What are the top 10 costliest UMC spares across the fleet and which equipment drove them?'
    },
    {
      tag: 'GET & Non-Cap',
      icon: 'fa-layer-group',
      text: 'Which equipment types have the highest GET and Non-Cap spend? Show a breakdown.'
    },
    {
      tag: 'VMI & Forecast',
      icon: 'fa-boxes-stacked',
      text: 'Summarize VMI stock deficits and forecast the next slab budget for Wheel Loader 60242.'
    }
  ];

  const chatState = {
    open: false,
    expanded: false,
    historyOpen: false,
    streaming: false,
    abortCtrl: null,
    sessions: [],
    activeSessionId: null,
    activeCharts: [],
    serverOnline: null,
    serverModel: 'gemini-3.5-flash-lite'
  };

  function uid() {
    return 'chat_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getDashboardState() {
    if (window.__KIM_DASHBOARD_API && typeof window.__KIM_DASHBOARD_API.getState === 'function') {
      return window.__KIM_DASHBOARD_API.getState();
    }
    return { equipment: 'ALL', model: 'ALL', mc: 'ALL', year: 'ALL', slab: 'ALL', category: 'ALL', currencyMode: 'M', darkMode: false, activeView: 'overview' };
  }

  function formatCur(val) {
    const st = getDashboardState();
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (st.currencyMode === 'INR') {
      if (abs >= 1e7) return sign + '₹' + (abs / 1e7).toFixed(2) + ' Cr';
      if (abs >= 1e5) return sign + '₹' + (abs / 1e5).toFixed(2) + ' L';
      return sign + '₹' + abs.toLocaleString('en-IN', { maximumFractionDigits: 0 });
    }
    if (abs >= 1e6) return sign + '₹' + (abs / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return sign + '₹' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '₹' + abs.toFixed(0);
  }

  // ==================== SESSION PERSISTENCE ====================
  function loadSessions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length) {
        chatState.sessions = parsed.slice(0, 20);
        chatState.activeSessionId = chatState.sessions[0].id;
        return;
      }
    } catch (_) {}
    createNewSession(false);
  }

  function saveSessions() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chatState.sessions.slice(0, 20)));
    } catch (_) {}
  }

  function getActiveSession() {
    let s = chatState.sessions.find(x => x.id === chatState.activeSessionId);
    if (!s) s = createNewSession(false);
    return s;
  }

  function createNewSession(render = true) {
    const s = {
      id: uid(),
      title: 'New Analysis',
      updatedAt: Date.now(),
      messages: []
    };
    chatState.sessions.unshift(s);
    chatState.activeSessionId = s.id;
    saveSessions();
    if (render) {
      renderHistory();
      renderMessages();
    }
    return s;
  }

  // ==================== MOUNT CHATGPT UI DOM ====================
  function mountUI() {
    // 1. Add topbar trigger button beside Currency toggle
    const topControls = document.querySelector('.topbar-controls');
    if (topControls && !document.getElementById('btnOpenKimAi')) {
      const btn = document.createElement('button');
      btn.id = 'btnOpenKimAi';
      btn.className = 'nav-btn ai-topbar-btn';
      btn.type = 'button';
      btn.title = 'Open KIM AI Copilot (Real-Time Analytics Assistant)';
      btn.innerHTML = `<i class="fa-solid fa-sparkles"></i><i class="fa-solid fa-wand-magic-sparkles"></i> <span>Ask KIM AI</span>`;
      btn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Ask KIM AI</span>`;
      topControls.insertBefore(btn, topControls.firstChild);
    }

    // 2. Mount Floating FAB + Backdrop + Drawer/Modal Panel
    const wrap = document.createElement('div');
    wrap.id = 'kimAiRoot';
    wrap.innerHTML = `
      <button class="kim-ai-fab" id="kimAiFab" type="button" aria-label="Open KIM AI Copilot">
        <span class="kim-ai-fab-icon"><i class="fa-solid fa-wand-magic-sparkles"></i></span>
        <span>KIM AI Copilot</span>
        <span class="kim-ai-fab-pulse"></span>
      </button>

      <div class="kim-ai-backdrop" id="kimAiBackdrop"></div>

      <aside class="kim-ai-panel" id="kimAiPanel" aria-label="KIM AI Copilot Chat">
        <div class="kim-ai-head">
          <div class="kim-ai-brand">
            <div class="kim-ai-avatar"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
            <div style="min-width:0;">
              <div class="kim-ai-title">
                <span>KIM AI Copilot</span>
                <span class="kim-ai-model-badge" id="kimAiStatusBadge">Gemini Live</span>
              </div>
              <div class="kim-ai-sub">Full 13-Unit Fleet • 1,579 SMR Logs • 6,320 Spares POs</div>
            </div>
          </div>
          <div class="kim-ai-head-actions">
            <button class="kim-ai-icon-btn" id="btnKimHistory" type="button" title="Chat History"><i class="fa-solid fa-clock-rotate-left"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimNewChat" type="button" title="New Chat"><i class="fa-solid fa-plus"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimExpand" type="button" title="Expand / Dock View"><i class="fa-solid fa-up-right-and-down-left-from-center" id="kimExpandIcon"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimClose" type="button" title="Close Copilot"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>

        <div class="kim-ai-context-bar">
          <div class="kim-ai-ctx-pill">
            <span class="kim-ai-ctx-dot"></span>
            <span id="kimAiContextText">Synced: All KIM Fleet (13 Units) • All Years</span>
          </div>
          <span style="font-size:10.5px; color:var(--text-muted); white-space:nowrap;">Live Context</span>
        </div>

        <div class="kim-ai-body-wrap">
          <div class="kim-ai-history" id="kimAiHistory"></div>
          <div class="kim-ai-messages" id="kimAiMessages"></div>
        </div>

        <div class="kim-ai-composer-wrap">
          <div class="kim-ai-composer">
            <textarea class="kim-ai-input" id="kimAiInput" rows="1" placeholder="Ask about any machine, slab overrun, spare UMC, VMI deficit, or comparison..."></textarea>
            <button class="kim-ai-send-btn" id="kimAiSendBtn" type="button" title="Send message">
              <i class="fa-solid fa-arrow-up" id="kimAiSendIcon"></i>
            </button>
          </div>
          <div class="kim-ai-composer-hint">
            <span>Enter to send • Shift+Enter for newline</span>
            <span>Exact figures verified against Modified Dashboard.xlsx</span>
          </div>
        </div>
      </aside>
    `;
    document.body.appendChild(wrap);
  }

  // ==================== CHECK API HEALTH ====================
  async function checkServerHealth() {
    const badge = document.getElementById('kimAiStatusBadge');
    try {
      const res = await fetch('/api/health', { method: 'GET' });
      if (res.ok) {
        const d = await res.json();
        chatState.serverOnline = Boolean(d.hasGemini || d.hasGroq);
        if (d.model) chatState.serverModel = d.model;
        if (badge) {
          badge.textContent = chatState.serverOnline ? 'Gemini Live' : 'Instant Engine';
        }
        return;
      }
    } catch (_) {}
    // Even if /api/health isn't present (e.g. Vercel without health route), /api/chat may still exist
    chatState.serverOnline = null;
    if (badge) badge.textContent = 'Gemini AI';
  }

  function syncContextBar() {
    const el = document.getElementById('kimAiContextText');
    if (!el) return;
    const summaryEl = document.getElementById('activeFilterSummary');
    if (summaryEl && summaryEl.textContent) {
      el.textContent = `Synced: ${summaryEl.textContent}`;
    }
  }

  // ==================== MARKDOWN + WIDGET PARSER & RENDERER ====================
  function renderSimpleMarkdown(md) {
    if (!md) return '';
    let html = esc(md);
    // Headings
    html = html.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
    // Bold & italic & inline code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Bullet lists & paragraphs
    const lines = html.split('\n');
    let out = '';
    let inUl = false;
    let inOl = false;

    const closeLists = () => {
      if (inUl) { out += '</ul>'; inUl = false; }
      if (inOl) { out += '</ol>'; inOl = false; }
    };

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) {
        closeLists();
        continue;
      }
      if (line.startsWith('<h3') || line.startsWith('<h4')) {
        closeLists();
        out += line;
      } else if (/^[-*•]\s+/.test(line)) {
        if (inOl) { out += '</ol>'; inOl = false; }
        if (!inUl) { out += '<ul>'; inUl = true; }
        out += `<li>${line.replace(/^[-*•]\s+/, '')}</li>`;
      } else if (/^\d+\.\s+/.test(line)) {
        if (inUl) { out += '</ul>'; inUl = false; }
        if (!inOl) { out += '<ol>'; inOl = true; }
        out += `<li>${line.replace(/^\d+\.\s+/, '')}</li>`;
      } else {
        closeLists();
        out += `<p>${line}</p>`;
      }
    }
    closeLists();
    return out;
  }

  function parseAssistantContent(rawText) {
    // Splits raw text into ordered segments: { kind: 'prose', text } | { kind: 'widget', data } | { kind: 'widget_loading' }
    const segments = [];
    const regex = /```widget\s*([\s\S]*?)```/g;
    let lastIdx = 0;
    let match;

    while ((match = regex.exec(rawText)) !== null) {
      const before = rawText.slice(lastIdx, match.index).trim();
      if (before) segments.push({ kind: 'prose', text: before });
      const jsonStr = match[1].trim();
      try {
        const parsed = JSON.parse(jsonStr);
        segments.push({ kind: 'widget', data: parsed });
      } catch (_) {
        // Skip malformed widget JSON silently
      }
      lastIdx = regex.lastIndex;
    }

    const tail = rawText.slice(lastIdx);
    const openFenceIdx = tail.indexOf('```widget');
    if (openFenceIdx !== -1) {
      const beforeFence = tail.slice(0, openFenceIdx).trim();
      if (beforeFence) segments.push({ kind: 'prose', text: beforeFence });
      segments.push({ kind: 'widget_loading' });
    } else if (tail.trim()) {
      segments.push({ kind: 'prose', text: tail.trim() });
    }
    return segments;
  }

  function buildWidgetElement(widget, chartQueue) {
    const type = widget?.type;

    if (type === 'kpi_grid' && Array.isArray(widget.items)) {
      const el = document.createElement('div');
      el.className = 'kim-w-kpi-grid';
      el.innerHTML = widget.items.map(it => `
        <div class="kim-w-kpi tone-${esc(it.tone || 'blue')}">
          <div class="kim-w-kpi-lbl">${esc(it.label)}</div>
          <div class="kim-w-kpi-val">${esc(it.value)}</div>
          ${it.sub ? `<div class="kim-w-kpi-sub" title="${esc(it.sub)}">${esc(it.sub)}</div>` : ''}
        </div>
      `).join('');
      return el;
    }

    if (type === 'chart' && Array.isArray(widget.labels) && Array.isArray(widget.datasets)) {
      const el = document.createElement('div');
      el.className = 'kim-w-chart-card';
      const canvasId = 'kim_chart_' + Math.random().toString(36).slice(2, 9);
      const icon = widget.chartType === 'line' ? 'fa-chart-line' : (widget.chartType === 'doughnut' ? 'fa-chart-pie' : 'fa-chart-column');
      el.innerHTML = `
        <div class="kim-w-chart-title"><i class="fa-solid ${icon}"></i> ${esc(widget.title || 'Visual Breakdown')}</div>
        <div class="kim-w-chart-stage"><canvas id="${canvasId}"></canvas></div>
      `;
      chartQueue.push({ canvasId, widget });
      return el;
    }

    if (type === 'table' && Array.isArray(widget.columns) && Array.isArray(widget.rows)) {
      const el = document.createElement('div');
      el.className = 'kim-w-table-card';
      el.innerHTML = `
        <div class="kim-w-table-head"><i class="fa-solid fa-table" style="color:var(--brand-blue);"></i> ${esc(widget.title || 'Data Table')}</div>
        <div class="kim-w-table-scroll">
          <table class="kim-w-table">
            <thead><tr>${widget.columns.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>
              ${widget.rows.map(row => `<tr>${row.map((cell, ci) => {
                const s = String(cell ?? '');
                if (/surplus/i.test(s)) return `<td><span class="badge badge-green">${esc(s)}</span></td>`;
                if (/overrun|deficit/i.test(s)) return `<td><span class="badge badge-red">${esc(s)}</span></td>`;
                return `<td>${ci === 0 ? `<strong>${esc(s)}</strong>` : esc(s)}</td>`;
              }).join('')}</tr>`).join('')}
            </tbody>
          </table>
        </div>
      `;
      return el;
    }

    if (type === 'callout') {
      const el = document.createElement('div');
      const tone = widget.tone || 'info';
      const iconMap = { danger: 'fa-triangle-exclamation', warning: 'fa-bolt', success: 'fa-circle-check', info: 'fa-circle-info' };
      el.className = `kim-w-callout tone-${esc(tone)}`;
      el.innerHTML = `
        <div class="kim-w-callout-title"><i class="fa-solid ${iconMap[tone] || 'fa-circle-info'}"></i> ${esc(widget.title || 'Key Insight')}</div>
        <div>${renderSimpleMarkdown(widget.body || '')}</div>
      `;
      return el;
    }

    if (type === 'actions' && Array.isArray(widget.items)) {
      const el = document.createElement('div');
      el.className = 'kim-w-actions';
      widget.items.forEach(act => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'kim-w-action-btn';
        btn.innerHTML = `<i class="fa-solid fa-arrow-up-right-from-square"></i> ${esc(act.label)}`;
        btn.addEventListener('click', () => {
          applyDashboardAction(act);
          btn.classList.add('applied');
          btn.innerHTML = `<i class="fa-solid fa-check"></i> Applied`;
          setTimeout(() => {
            btn.classList.remove('applied');
            btn.innerHTML = `<i class="fa-solid fa-arrow-up-right-from-square"></i> ${esc(act.label)}`;
          }, 1800);
        });
        el.appendChild(btn);
      });
      return el;
    }

    if (type === 'followups' && Array.isArray(widget.items)) {
      const el = document.createElement('div');
      el.className = 'kim-w-followups';
      widget.items.forEach(q => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'kim-w-followup-chip';
        chip.innerHTML = `<i class="fa-solid fa-sparkles" style="margin-right:4px; color:var(--brand-blue);"></i>${esc(q)}`;
        chip.innerHTML = `${esc(q)} <i class="fa-solid fa-arrow-right" style="margin-left:4px; font-size:9.5px; opacity:0.65;"></i>`;
        chip.addEventListener('click', () => sendMessage(q));
        el.appendChild(chip);
      });
      return el;
    }

    return null;
  }

  function instantiateQueuedCharts(chartQueue) {
    if (!window.Chart) return;
    const st = getDashboardState();
    const isDark = Boolean(st.darkMode);
    const grid = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
    const surface = isDark ? '#131d31' : '#ffffff';
    const defaultColors = ['#1d6ff2', '#10b981', '#ef5350', '#f59e0b', '#8b5cf6', '#06b6d4'];

    chartQueue.forEach(({ canvasId, widget }) => {
      const canvas = document.getElementById(canvasId);
      if (!canvas) return;
      const cType = widget.chartType === 'line' ? 'line' : (widget.chartType === 'doughnut' ? 'doughnut' : 'bar');

      const datasets = widget.datasets.map((ds, idx) => {
        const col = ds.color || defaultColors[idx % defaultColors.length];
        if (cType === 'doughnut') {
          return {
            label: ds.label || '',
            data: ds.data || [],
            backgroundColor: ds.colors || defaultColors,
            borderWidth: 3,
            borderColor: surface,
            cutout: '64%'
          };
        }
        if (cType === 'line') {
          return {
            label: ds.label || `Series ${idx + 1}`,
            data: ds.data || [],
            borderColor: col,
            backgroundColor: col + '18',
            tension: 0.34,
            borderWidth: 2.3,
            pointRadius: 3,
            pointBackgroundColor: surface,
            pointBorderColor: col,
            pointBorderWidth: 2
          };
        }
        return {
          label: ds.label || `Series ${idx + 1}`,
          data: ds.data || [],
          backgroundColor: col,
          borderRadius: 5,
          barPercentage: 0.72
        };
      });

      const chart = new Chart(canvas, {
        type: cType,
        data: { labels: widget.labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 280 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              position: cType === 'doughnut' ? 'right' : 'top',
              align: 'end',
              labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5 } }
            },
            tooltip: {
              callbacks: {
                label: (c) => {
                  const val = Number(c.raw);
                  if (Number.isFinite(val) && Math.abs(val) >= 1000) {
                    return `${c.dataset.label || c.label}: ${formatCur(val)} (₹${Math.abs(val).toLocaleString('en-IN', { maximumFractionDigits: 0 })})`;
                  }
                  return `${c.dataset.label || c.label}: ${c.raw}`;
                }
              }
            }
          },
          scales: cType === 'doughnut' ? {} : {
            x: { border: { display: false }, grid: { display: false }, ticks: { font: { size: 10, weight: '600' } } },
            y: {
              border: { display: false },
              grid: { color: grid },
              ticks: {
                font: { size: 10 },
                callback: (v) => (Math.abs(v) >= 1000 ? formatCur(v) : v)
              }
            }
          }
        }
      });
      chatState.activeCharts.push(chart);
    });
  }

  function applyDashboardAction(act) {
    const api = window.__KIM_DASHBOARD_API;
    if (!api) return;
    if (act.action === 'view' && act.payload?.view) {
      api.switchView(act.payload.view);
    } else if (act.action === 'filter' && act.payload) {
      api.applyFilter(act.payload);
      syncContextBar();
    }
  }

  function destroyActiveCharts() {
    chatState.activeCharts.forEach(c => { try { c.destroy(); } catch (_) {} });
    chatState.activeCharts = [];
  }

  // ==================== RENDER MESSAGES & HISTORY ====================
  function renderHistory() {
    const el = document.getElementById('kimAiHistory');
    if (!el) return;
    el.innerHTML = `<div class="kim-ai-history-head">Saved Conversations</div>` +
      chatState.sessions.map(s => `
        <button type="button" class="kim-ai-history-item ${s.id === chatState.activeSessionId ? 'active' : ''}" data-sid="${s.id}">
          <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(s.title)}</span>
          <span class="kim-ai-history-meta">${s.messages.length} msg${s.messages.length === 1 ? '' : 's'}</span>
        </button>
      `).join('');

    el.querySelectorAll('.kim-ai-history-item').forEach(btn => {
      btn.addEventListener('click', () => {
        chatState.activeSessionId = btn.getAttribute('data-sid');
        renderHistory();
        renderMessages();
      });
    });
  }

  function renderAssistantBody(container, msg, chartQueue) {
    container.innerHTML = '';

    // Pre-built offline structured reply or live LLM markdown+widget reply
    if (msg.structured && !msg.content) {
      const prose = document.createElement('div');
      prose.className = 'kim-msg-prose';
      prose.innerHTML = renderSimpleMarkdown(msg.structured.markdown || '');
      container.appendChild(prose);
      (msg.structured.widgets || []).forEach(w => {
        const wEl = buildWidgetElement(w, chartQueue);
        if (wEl) container.appendChild(wEl);
      });
      if (msg.structured.followUps?.length) {
        const fEl = buildWidgetElement({ type: 'followups', items: msg.structured.followUps }, chartQueue);
        if (fEl) container.appendChild(fEl);
      }
      return;
    }

    const segments = parseAssistantContent(msg.content || '');
    if (!segments.length && msg.pending) {
      container.innerHTML = `
        <div class="kim-ai-thinking">
          <span class="kim-ai-dots"><span></span><span></span><span></span></span>
          <span>Analyzing KIM fleet data &amp; building visual insights...</span>
        </div>`;
      return;
    }

    segments.forEach(seg => {
      if (seg.kind === 'prose') {
        const p = document.createElement('div');
        p.className = 'kim-msg-prose';
        p.innerHTML = renderSimpleMarkdown(seg.text);
        container.appendChild(p);
      } else if (seg.kind === 'widget') {
        const wEl = buildWidgetElement(seg.data, chartQueue);
        if (wEl) container.appendChild(wEl);
      } else if (seg.kind === 'widget_loading' && msg.pending) {
        const sh = document.createElement('div');
        sh.className = 'kim-ai-thinking';
        sh.innerHTML = `<span class="kim-ai-dots"><span></span><span></span><span></span></span><span>Rendering interactive visual card...</span>`;
        container.appendChild(sh);
      }
    });
  }

  function renderMessages() {
    const el = document.getElementById('kimAiMessages');
    if (!el) return;
    destroyActiveCharts();
    const session = getActiveSession();

    if (!session.messages.length) {
      el.innerHTML = `
        <div class="kim-ai-welcome">
          <div class="kim-ai-welcome-orb"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
          <h3>Ask KIM AI Copilot</h3>
          <p>Real-time executive intelligence grounded in all 13 Komatsu fleet units, 1,579 monthly SMR logs, 6,320 spares PO lines, contractual slabs, and VMI stock status.</p>
          <div class="kim-ai-starter-grid">
            ${STARTER_PROMPTS.map((sp, idx) => `
              <button type="button" class="kim-ai-starter-card" data-starter="${idx}">
                <span class="kim-ai-starter-tag"><i class="fa-solid ${sp.icon}"></i> ${esc(sp.tag)}</span>
                <span class="kim-ai-starter-text">${esc(sp.text)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
      el.querySelectorAll('.kim-ai-starter-card').forEach(btn => {
        btn.addEventListener('click', () => {
          const sp = STARTER_PROMPTS[Number(btn.getAttribute('data-starter'))];
          if (sp) sendMessage(sp.text);
        });
      });
      return;
    }

    el.innerHTML = '';
    const chartQueue = [];

    session.messages.forEach((msg, idx) => {
      const row = document.createElement('div');
      row.className = `kim-msg ${msg.role}`;
      row.dataset.msgIdx = idx;

      if (msg.role === 'user') {
        row.innerHTML = `<div class="kim-msg-content"><div class="kim-msg-bubble-user">${esc(msg.content)}</div></div>`;
      } else {
        const av = document.createElement('div');
        av.className = 'kim-msg-avatar';
        av.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i>`;
        const contentWrap = document.createElement('div');
        contentWrap.className = 'kim-msg-content';

        const bodyDiv = document.createElement('div');
        bodyDiv.className = 'kim-msg-body';
        bodyDiv.style.display = 'flex';
        bodyDiv.style.flexDirection = 'column';
        bodyDiv.style.gap = '10px';
        renderAssistantBody(bodyDiv, msg, chartQueue);
        contentWrap.appendChild(bodyDiv);

        if (!msg.pending) {
          const tools = document.createElement('div');
          tools.className = 'kim-msg-tools';
          tools.innerHTML = `
            <button type="button" class="kim-msg-tool-btn" data-act="copy"><i class="fa-regular fa-copy"></i> Copy</button>
            ${idx === session.messages.length - 1 ? `<button type="button" class="kim-msg-tool-btn" data-act="regen"><i class="fa-solid fa-rotate-right"></i> Regenerate</button>` : ''}
            <span class="kim-msg-source-tag">${esc(msg.model || 'Verified Data')}</span>
          `;
          tools.querySelector('[data-act="copy"]')?.addEventListener('click', (e) => {
            const plain = (msg.content || msg.structured?.markdown || '').replace(/```widget[\s\S]*?```/g, '').trim();
            navigator.clipboard?.writeText(plain);
            e.currentTarget.innerHTML = `<i class="fa-solid fa-check"></i> Copied`;
            setTimeout(() => { e.currentTarget.innerHTML = `<i class="fa-regular fa-copy"></i> Copy`; }, 1400);
          });
          tools.querySelector('[data-act="regen"]')?.addEventListener('click', () => regenerateLast());
          contentWrap.appendChild(tools);
        }

        row.appendChild(av);
        row.appendChild(contentWrap);
      }

      el.appendChild(row);
    });

    instantiateQueuedCharts(chartQueue);
    el.scrollTop = el.scrollHeight;
  }

  // ==================== STREAMING REQUEST + INSTANT FALLBACK ====================
  function updateSendButton() {
    const btn = document.getElementById('kimAiSendBtn');
    const icon = document.getElementById('kimAiSendIcon');
    if (!btn || !icon) return;
    btn.classList.toggle('stop', chatState.streaming);
    btn.title = chatState.streaming ? 'Stop generating' : 'Send message';
    icon.className = chatState.streaming ? 'fa-solid fa-stop' : 'fa-solid fa-arrow-up';
  }

  function stopStreaming() {
    if (chatState.abortCtrl) {
      chatState.abortCtrl.abort();
      chatState.abortCtrl = null;
    }
    chatState.streaming = false;
    updateSendButton();
  }

  function regenerateLast() {
    if (chatState.streaming) return;
    const session = getActiveSession();
    if (session.messages.length >= 2 && session.messages[session.messages.length - 1].role === 'assistant') {
      session.messages.pop();
      const lastUser = session.messages.pop();
      if (lastUser) sendMessage(lastUser.content);
    }
  }

  async function sendMessage(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return;
    if (chatState.streaming) {
      stopStreaming();
      return;
    }

    const inputEl = document.getElementById('kimAiInput');
    if (inputEl) {
      inputEl.value = '';
      inputEl.style.height = 'auto';
    }

    const session = getActiveSession();
    if (!session.messages.length) {
      session.title = text.length > 42 ? text.slice(0, 42) + '…' : text;
    }
    session.updatedAt = Date.now();
    session.messages.push({ role: 'user', content: text });

    const assistantMsg = { role: 'assistant', content: '', pending: true, model: '' };
    session.messages.push(assistantMsg);
    renderHistory();
    renderMessages();

    chatState.streaming = true;
    updateSendButton();

    const activeState = getDashboardState();
    const grounded = window.KIM_QUERY_ENGINE
      ? window.KIM_QUERY_ENGINE.buildGroundedPayload(text, activeState)
      : {};

    // Build compact message history for API
    const apiMessages = session.messages
      .slice(0, -1)
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content || m.structured?.markdown || '' }));

    const msgContainer = document.getElementById('kimAiMessages');
    let lastRenderTs = 0;

    try {
      const ctrl = new AbortController();
      chatState.abortCtrl = ctrl;

      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({
          messages: apiMessages,
          context: {
            digest: grounded.digest,
            activeDashboardState: grounded.activeDashboardState,
            targetedQueryData: grounded.targetedQueryData
          }
        })
      });

      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let streamErr = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          try {
            const evt = JSON.parse(line.slice(5).trim());
            if (evt.delta) {
              assistantMsg.content += evt.delta;
              const now = performance.now();
              if (now - lastRenderTs > 65) {
                lastRenderTs = now;
                renderLiveStreamingBubble(assistantMsg, msgContainer);
              }
            } else if (evt.done) {
              assistantMsg.model = evt.model || 'Gemini Live';
            } else if (evt.error) {
              streamErr = evt.error;
            }
          } catch (_) {}
        }
      }

      if (streamErr && !assistantMsg.content) {
        throw new Error(streamErr);
      }

      assistantMsg.pending = false;
      if (!assistantMsg.content.trim()) {
        throw new Error('Empty response');
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        assistantMsg.pending = false;
        if (!assistantMsg.content) assistantMsg.content = '_Generation stopped._';
      } else {
        // Seamless instant deterministic fallback with rich visual templates!
        const fallback = window.KIM_QUERY_ENGINE
          ? window.KIM_QUERY_ENGINE.buildOfflineVisualAnswer(text, activeState)
          : { markdown: 'Unable to reach AI service right now.', widgets: [], followUps: [] };
        assistantMsg.content = '';
        assistantMsg.structured = fallback;
        assistantMsg.pending = false;
        assistantMsg.model = 'Instant Local Engine';
      }
    } finally {
      chatState.streaming = false;
      chatState.abortCtrl = null;
      updateSendButton();
      saveSessions();
      renderMessages();
    }
  }

  function renderLiveStreamingBubble(msg, scrollContainer) {
    const lastRow = scrollContainer?.querySelector('.kim-msg.assistant:last-child .kim-msg-body');
    if (!lastRow) return;
    // During active streaming, render prose & loading indicator cleanly without churning Chart.js every 65ms
    const segments = parseAssistantContent(msg.content || '');
    const htmlParts = segments.map(seg => {
      if (seg.kind === 'prose') return `<div class="kim-msg-prose">${renderSimpleMarkdown(seg.text)}</div>`;
      if (seg.kind === 'widget' && seg.data?.type === 'kpi_grid') {
        return `<div class="kim-w-kpi-grid">${(seg.data.items || []).map(it => `
          <div class="kim-w-kpi tone-${esc(it.tone || 'blue')}">
            <div class="kim-w-kpi-lbl">${esc(it.label)}</div>
            <div class="kim-w-kpi-val">${esc(it.value)}</div>
            ${it.sub ? `<div class="kim-w-kpi-sub">${esc(it.sub)}</div>` : ''}
          </div>`).join('')}</div>`;
      }
      return `<div class="kim-ai-thinking"><span class="kim-ai-dots"><span></span><span></span><span></span></span><span>Preparing visual ${esc(seg.data?.type || 'widget')}...</span></div>`;
    });
    lastRow.innerHTML = htmlParts.join('');
    scrollContainer.scrollTop = scrollContainer.scrollHeight;
  }

  // ==================== OPEN / CLOSE / EXPAND ====================
  function setOpen(flag) {
    chatState.open = flag;
    document.getElementById('kimAiPanel')?.classList.toggle('open', flag);
    document.getElementById('kimAiFab')?.classList.toggle('hidden', flag);
    document.getElementById('kimAiBackdrop')?.classList.toggle('open', flag && chatState.expanded);
    if (flag) {
      syncContextBar();
      setTimeout(() => document.getElementById('kimAiInput')?.focus(), 180);
    }
  }

  function setExpanded(flag) {
    chatState.expanded = flag;
    document.getElementById('kimAiPanel')?.classList.toggle('expanded', flag);
    document.getElementById('kimAiBackdrop')?.classList.toggle('open', chatState.open && flag);
    const icon = document.getElementById('kimExpandIcon');
    if (icon) {
      icon.className = flag
        ? 'fa-solid fa-down-left-and-up-right-to-center'
        : 'fa-solid fa-up-right-and-down-left-from-center';
    }
    requestAnimationFrame(() => {
      chatState.activeCharts.forEach(c => { try { c.resize(); } catch (_) {} });
    });
  }

  function bindChatbotEvents() {
    document.getElementById('btnOpenKimAi')?.addEventListener('click', () => setOpen(!chatState.open));
    document.getElementById('kimAiFab')?.addEventListener('click', () => setOpen(true));
    document.getElementById('btnKimClose')?.addEventListener('click', () => setOpen(false));
    document.getElementById('kimAiBackdrop')?.addEventListener('click', () => setExpanded(false));
    document.getElementById('btnKimExpand')?.addEventListener('click', () => setExpanded(!chatState.expanded));
    document.getElementById('btnKimNewChat')?.addEventListener('click', () => {
      stopStreaming();
      createNewSession(true);
      document.getElementById('kimAiInput')?.focus();
    });
    document.getElementById('btnKimHistory')?.addEventListener('click', (e) => {
      chatState.historyOpen = !chatState.historyOpen;
      document.getElementById('kimAiHistory')?.classList.toggle('open', chatState.historyOpen);
      e.currentTarget.classList.toggle('active', chatState.historyOpen);
    });

    const inputEl = document.getElementById('kimAiInput');
    const sendBtn = document.getElementById('kimAiSendBtn');

    inputEl?.addEventListener('input', () => {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
    });

    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage(inputEl.value);
      }
    });

    sendBtn?.addEventListener('click', () => {
      if (chatState.streaming) stopStreaming();
      else sendMessage(inputEl?.value);
    });

    // Keyboard shortcut: Esc closes drawer
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && chatState.open) setOpen(false);
    });

    // Keep context bar synced whenever dashboard filters change
    window.addEventListener('kim-dashboard-updated', () => {
      syncContextBar();
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    mountUI();
    loadSessions();
    bindChatbotEvents();
    renderHistory();
    renderMessages();
    syncContextBar();
    checkServerHealth();
  });
})();
