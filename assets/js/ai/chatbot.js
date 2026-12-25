// ============================================================================
// KIM AI COPILOT v2.0 — FULL CHATGPT WORKSPACE TAB + SLIDE-OVER DRAWER + VOICE
// Features:
//   • Dedicated Full-Page ChatGPT-style Tab (#view-ai-chat) with Thread Sidebar
//   • Synchronized Quick Slide-Over Drawer (#kimAiPanel) on all analytics tabs
//   • Real-time SSE streaming (/api/chat) + Organic 21-Unit/ABP v2.0 Fallback
//   • Full Two-Way Voice Support:
//       - Speech-to-Text (Web Speech API, EN-IN / EN-US / HI-IN, live interim)
//       - Text-to-Speech (SpeechSynthesis Read Aloud per message + Auto-Speak)
//       - Hands-Free Voice Conversation Mode (Speak -> Auto-Send -> Speak Reply)
// ============================================================================

(function () {
  const STORAGE_KEY = 'kim_ai_copilot_sessions_v2';
  const VOICE_PREFS_KEY = 'kim_ai_copilot_voice_v1';

  const STARTER_PROMPTS = [
    {
      tag: 'Next-Year ABP Plan',
      icon: 'fa-wand-magic-sparkles',
      text: 'Walk me through next year’s 12M ABP budget, CAP Fund vs BOM FMC spend, and the top ORDER NOW spares.'
    },
    {
      tag: 'Exact HMR Part Life',
      icon: 'fa-heart-pulse',
      text: 'Which spares have the shortest Exact HMR life and highest spend across our Dumpers? Show machine benchmarks.'
    },
    {
      tag: 'Old vs New Fleet',
      icon: 'fa-truck-moving',
      text: 'Compare the 13 Old Fleet units against the 8 New Fleet units — where is the -₹144.25M net CAP deficit coming from?'
    },
    {
      tag: 'SAP UMC & VMI',
      icon: 'fa-boxes-stacked',
      text: 'Show the top 10 costliest spares with their Tata Steel SAP UMC numbers, Exact HMR life, and current VMI shortfalls.'
    },
    {
      tag: 'Slab & Sub-Category',
      icon: 'fa-chart-column',
      text: 'Break down our spend by Spare Sub-Category (Maintenance Consumable, Operational Impact, Non OEM) and highlight peak overrun slabs.'
    },
    {
      tag: 'Dumper Deep Dive',
      icon: 'fa-scale-balanced',
      text: 'Compare all 10 HD785-7 Dumpers (4 Old + 6 New) on CAP Fund, FMC Spend, Net Balance, and next-slab readiness.'
    }
  ];

  const chatState = {
    open: false,
    expanded: false,
    historyOpen: false,
    gptSidebarOpen: true,
    threadSearch: '',
    streaming: false,
    abortCtrl: null,
    sessions: [],
    activeSessionId: null,
    activeCharts: [],
    serverOnline: null,
    serverModel: 'gemini-3.5-flash-lite',
    pendingAutoSpeak: false
  };

  const voiceState = {
    sttSupported: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
    ttsSupported: Boolean('speechSynthesis' in window),
    listening: false,
    speaking: false,
    speakingMsgKey: null,
    handsFree: false,
    autoSpeak: false,
    lang: 'en-IN',
    recognition: null,
    interimText: '',
    finalText: '',
    activeSurface: 'gpt', // 'gpt' | 'drawer'
    notice: ''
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

  function relativeTime(ts) {
    const diff = Math.max(0, Date.now() - (ts || Date.now()));
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    const days = Math.floor(hrs / 24);
    return `${days}d ago`;
  }

  function getDashboardState() {
    if (window.__KIM_DASHBOARD_API && typeof window.__KIM_DASHBOARD_API.getState === 'function') {
      return window.__KIM_DASHBOARD_API.getState();
    }
    return {
      fleetCohort: 'ALL', equipment: 'ALL', model: 'ALL', mc: 'ALL',
      year: 'ALL', slab: 'ALL', category: 'ALL', subCategory: 'ALL',
      currencyMode: 'M', darkMode: false, activeView: 'overview'
    };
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

  function formatChartVal(val, unit) {
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val ?? '');
    if (unit === 'hrs') return `${Math.round(num).toLocaleString('en-IN')} hrs`;
    if (unit === 'days') return `${Math.round(num).toLocaleString('en-IN')} days`;
    if (unit === 'pct') return `${num.toFixed(1)}%`;
    if (Math.abs(num) >= 1000) return formatCur(num);
    return num.toLocaleString('en-IN');
  }

  // ==================== PERSISTENCE ====================
  function loadVoicePrefs() {
    try {
      const raw = localStorage.getItem(VOICE_PREFS_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        if (p.lang) voiceState.lang = p.lang;
        if (typeof p.autoSpeak === 'boolean') voiceState.autoSpeak = p.autoSpeak;
      }
    } catch (_) {}
  }

  function saveVoicePrefs() {
    try {
      localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify({
        lang: voiceState.lang,
        autoSpeak: voiceState.autoSpeak
      }));
    } catch (_) {}
  }

  function loadSessions() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('kim_ai_copilot_sessions_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length) {
        chatState.sessions = parsed.slice(0, 30);
        chatState.activeSessionId = chatState.sessions[0].id;
        return;
      }
    } catch (_) {}
    createNewSession(false);
  }

  function saveSessions() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chatState.sessions.slice(0, 30)));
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
      title: 'New Conversation',
      updatedAt: Date.now(),
      messages: []
    };
    chatState.sessions.unshift(s);
    chatState.activeSessionId = s.id;
    saveSessions();
    if (render) renderAllSurfaces();
    return s;
  }

  function deleteSession(sid) {
    if (chatState.streaming && sid === chatState.activeSessionId) stopStreaming();
    chatState.sessions = chatState.sessions.filter(s => s.id !== sid);
    if (!chatState.sessions.length) {
      createNewSession(false);
    } else if (chatState.activeSessionId === sid) {
      chatState.activeSessionId = chatState.sessions[0].id;
    }
    saveSessions();
    renderAllSurfaces();
  }

  // ==================== VOICE ENGINE (STT + TTS) ====================
  function toSpeakableText(msg) {
    let raw = msg?.content || msg?.structured?.markdown || '';
    // Strip fenced widget blocks
    raw = raw.replace(/```widget[\s\S]*?```/g, ' ');
    raw = raw.replace(/```[\s\S]*?```/g, ' ');
    // Clean markdown syntax
    raw = raw
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[•|]/g, ', ');
    // Make Indian currency & mining acronyms sound natural
    raw = raw
      .replace(/\+₹\s?([\d,.]+)\s?M\b/gi, 'plus $1 million rupees')
      .replace(/-₹\s?([\d,.]+)\s?M\b/gi, 'minus $1 million rupees')
      .replace(/₹\s?([\d,.]+)\s?M\b/gi, '$1 million rupees')
      .replace(/₹\s?([\d,.]+)\s?Cr\b/gi, '$1 crore rupees')
      .replace(/₹\s?([\d,.]+)\s?L\b/gi, '$1 lakh rupees')
      .replace(/₹\s?([\d,.]+)\s?K\b/gi, '$1 thousand rupees')
      .replace(/₹/g, 'rupees ')
      .replace(/\bHMR\b/g, 'H M R')
      .replace(/\bSMR\b/g, 'S M R')
      .replace(/\bVMI\b/g, 'V M I')
      .replace(/\bABP\b/g, 'A B P')
      .replace(/\bFMC\b/g, 'F M C')
      .replace(/\bUMC\b/g, 'U M C')
      .replace(/\s+/g, ' ')
      .trim();
    // Keep spoken summary concise & natural (cap around ~900 chars at a sentence boundary)
    if (raw.length > 900) {
      const cut = raw.slice(0, 900);
      const lastStop = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
      raw = (lastStop > 300 ? cut.slice(0, lastStop + 1) : cut) + ' The full visual breakdown is on your screen.';
    }
    return raw;
  }

  function pickPreferredVoice(langCode) {
    if (!voiceState.ttsSupported) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    if (!voices.length) return null;
    const base = (langCode || 'en-IN').toLowerCase();
    const shortLang = base.split('-')[0];
    return (
      voices.find(v => v.lang.toLowerCase() === base && /google|natural|neural|microsoft/i.test(v.name)) ||
      voices.find(v => v.lang.toLowerCase() === base) ||
      voices.find(v => v.lang.toLowerCase().startsWith(shortLang) && /google|natural|neural|microsoft/i.test(v.name)) ||
      voices.find(v => v.lang.toLowerCase().startsWith(shortLang)) ||
      voices[0]
    );
  }

  function stopSpeaking() {
    if (voiceState.ttsSupported) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    voiceState.speaking = false;
    voiceState.speakingMsgKey = null;
    updateVoiceUI();
  }

  function speakMessage(msg, msgKey) {
    if (!voiceState.ttsSupported) {
      showVoiceNotice('Read Aloud is not supported in this browser.');
      return;
    }
    if (voiceState.speaking && voiceState.speakingMsgKey === msgKey) {
      stopSpeaking();
      return;
    }
    stopSpeaking();
    const spoken = toSpeakableText(msg);
    if (!spoken) return;

    try {
      const utter = new SpeechSynthesisUtterance(spoken);
      utter.lang = voiceState.lang || 'en-IN';
      const chosen = pickPreferredVoice(utter.lang);
      if (chosen) utter.voice = chosen;
      utter.rate = 1.02;
      utter.pitch = 1.0;

      utter.onstart = () => {
        voiceState.speaking = true;
        voiceState.speakingMsgKey = msgKey;
        updateVoiceUI();
      };
      utter.onend = () => {
        voiceState.speaking = false;
        voiceState.speakingMsgKey = null;
        updateVoiceUI();
      };
      utter.onerror = () => {
        voiceState.speaking = false;
        voiceState.speakingMsgKey = null;
        updateVoiceUI();
      };

      voiceState.speaking = true;
      voiceState.speakingMsgKey = msgKey;
      updateVoiceUI();
      window.speechSynthesis.speak(utter);
    } catch (_) {
      voiceState.speaking = false;
      voiceState.speakingMsgKey = null;
      updateVoiceUI();
    }
  }

  function showVoiceNotice(text) {
    voiceState.notice = text;
    updateVoiceUI();
    clearTimeout(voiceState._noticeTimer);
    voiceState._noticeTimer = setTimeout(() => {
      voiceState.notice = '';
      updateVoiceUI();
    }, 4200);
  }

  function stopListening(sendCollected = false) {
    if (voiceState.recognition) {
      try { voiceState.recognition.stop(); } catch (_) {}
    }
    voiceState.listening = false;
    if (sendCollected) {
      const text = (voiceState.finalText + ' ' + voiceState.interimText).trim();
      voiceState.finalText = '';
      voiceState.interimText = '';
      updateVoiceUI();
      if (text) {
        if (voiceState.autoSpeak || voiceState.handsFree) chatState.pendingAutoSpeak = true;
        sendMessage(text);
      }
      return;
    }
    voiceState.interimText = '';
    updateVoiceUI();
  }

  function toggleListening(surface = 'gpt') {
    voiceState.activeSurface = surface;
    if (voiceState.listening) {
      stopListening(false);
      return;
    }
    if (!voiceState.sttSupported) {
      showVoiceNotice('Voice microphone input requires Chrome, Edge, or Safari. You can still type or use Read Aloud.');
      return;
    }

    stopSpeaking();
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = voiceState.lang || 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    voiceState.recognition = rec;
    voiceState.finalText = '';
    voiceState.interimText = '';

    rec.onstart = () => {
      voiceState.listening = true;
      voiceState.notice = '';
      updateVoiceUI();
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalChunk += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (finalChunk) voiceState.finalText = (voiceState.finalText + ' ' + finalChunk).trim();
      voiceState.interimText = interim.trim();

      const combined = (voiceState.finalText + (voiceState.interimText ? ' ' + voiceState.interimText : '')).trim();
      const targetInput = document.getElementById(surface === 'drawer' ? 'kimAiInput' : 'gptInput');
      if (targetInput && combined) {
        targetInput.value = combined;
        targetInput.style.height = 'auto';
        targetInput.style.height = Math.min(targetInput.scrollHeight, 150) + 'px';
      }
      updateVoiceUI();
    };

    rec.onerror = (e) => {
      voiceState.listening = false;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        showVoiceNotice('Microphone permission was blocked. Allow microphone access in your browser bar to speak.');
      } else if (e.error === 'no-speech') {
        showVoiceNotice('No speech detected — tap the mic and try again.');
      } else if (e.error !== 'aborted') {
        showVoiceNotice(`Voice input error (${e.error}). Please try again.`);
      }
      updateVoiceUI();
    };

    rec.onend = () => {
      const spoken = (voiceState.finalText || voiceState.interimText).trim();
      voiceState.listening = false;
      voiceState.finalText = '';
      voiceState.interimText = '';
      voiceState.recognition = null;
      updateVoiceUI();

      if (spoken) {
        const targetInput = document.getElementById(surface === 'drawer' ? 'kimAiInput' : 'gptInput');
        if (targetInput) {
          targetInput.value = spoken;
          targetInput.style.height = 'auto';
          targetInput.style.height = Math.min(targetInput.scrollHeight, 150) + 'px';
        }
        // Automatically send & speak reply when in Hands-Free Voice Mode (or user triggered voice)
        if (voiceState.handsFree) {
          chatState.pendingAutoSpeak = true;
          sendMessage(spoken);
        } else {
          // Focus composer so user can press Enter or tap Send immediately (or auto-send if autoSpeak enabled)
          if (voiceState.autoSpeak) {
            chatState.pendingAutoSpeak = true;
            sendMessage(spoken);
          } else {
            targetInput?.focus();
          }
        }
      }
    };

    try {
      rec.start();
    } catch (_) {
      voiceState.listening = false;
      showVoiceNotice('Could not start microphone. Please check browser permissions.');
      updateVoiceUI();
    }
  }

  function updateVoiceUI() {
    // Mic buttons
    ['btnGptMic', 'btnDrawerMic'].forEach(id => {
      const b = document.getElementById(id);
      if (!b) return;
      b.classList.toggle('listening', voiceState.listening);
      b.title = voiceState.listening ? 'Stop listening' : `Speak a question (${voiceState.lang})`;
      b.innerHTML = voiceState.listening
        ? '<i class="fa-solid fa-waveform-lines"></i><i class="fa-solid fa-stop"></i>'
        : '<i class="fa-solid fa-microphone"></i>';
      if (voiceState.listening) b.innerHTML = '<i class="fa-solid fa-stop"></i>';
    });

    // Auto-speak / Hands-free toggles
    const btnAuto = document.getElementById('btnGptAutoSpeak');
    if (btnAuto) {
      btnAuto.classList.toggle('active', voiceState.autoSpeak);
      btnAuto.innerHTML = voiceState.autoSpeak
        ? '<i class="fa-solid fa-volume-high"></i><span>Voice Replies: On</span>'
        : '<i class="fa-solid fa-volume-xmark"></i><span>Voice Replies: Off</span>';
    }
    const btnDrawerAuto = document.getElementById('btnDrawerAutoSpeak');
    if (btnDrawerAuto) {
      btnDrawerAuto.classList.toggle('active', voiceState.autoSpeak);
      btnDrawerAuto.title = voiceState.autoSpeak ? 'Voice Replies On (Click to mute)' : 'Enable Auto-Speak Voice Replies';
      btnDrawerAuto.innerHTML = voiceState.autoSpeak
        ? '<i class="fa-solid fa-volume-high"></i>'
        : '<i class="fa-solid fa-volume-xmark"></i>';
    }
    const btnHf = document.getElementById('btnGptVoiceMode');
    if (btnHf) {
      btnHf.classList.toggle('active', voiceState.handsFree);
      btnHf.title = voiceState.handsFree ? 'Hands-Free Voice Mode Active (Auto-Send + Auto-Speak)' : 'Enable Hands-Free Voice Conversation';
    }
    const langSel = document.getElementById('gptVoiceLang');
    if (langSel && langSel.value !== voiceState.lang) langSel.value = voiceState.lang;

    // Live Voice Banners (Full Chat + Drawer)
    ['gptVoiceBar', 'drawerVoiceBar'].forEach(id => {
      const bar = document.getElementById(id);
      if (!bar) return;
      if (voiceState.listening) {
        const preview = (voiceState.finalText + ' ' + voiceState.interimText).trim();
        bar.className = 'kim-voice-bar active listening';
        bar.innerHTML = `
          <div class="kim-voice-wave"><span></span><span></span><span></span><span></span></div>
          <div class="kim-voice-bar-text">
            <strong>Listening (${esc(voiceState.lang)})…</strong>
            <span>${esc(preview || 'Speak naturally about your fleet, ABP budget, or part life…')}</span>
          </div>
          <button type="button" class="kim-voice-bar-btn primary" data-vact="send-voice"><i class="fa-solid fa-paper-plane"></i> Send</button>
          <button type="button" class="kim-voice-bar-btn" data-vact="cancel-voice"><i class="fa-solid fa-xmark"></i></button>
        `;
      } else if (voiceState.speaking) {
        bar.className = 'kim-voice-bar active speaking';
        bar.innerHTML = `
          <div class="kim-voice-wave teal"><span></span><span></span><span></span><span></span></div>
          <div class="kim-voice-bar-text">
            <strong>KIM AI is speaking…</strong>
            <span>Reading executive summary aloud</span>
          </div>
          <button type="button" class="kim-voice-bar-btn danger" data-vact="stop-speak"><i class="fa-solid fa-stop"></i> Stop</button>
        `;
      } else if (voiceState.notice) {
        bar.className = 'kim-voice-bar active notice';
        bar.innerHTML = `
          <i class="fa-solid fa-circle-info" style="color:var(--brand-blue);"></i>
          <div class="kim-voice-bar-text"><span>${esc(voiceState.notice)}</span></div>
        `;
      } else {
        bar.className = 'kim-voice-bar';
        bar.innerHTML = '';
      }

      bar.querySelector('[data-vact="send-voice"]')?.addEventListener('click', () => stopListening(true));
      bar.querySelector('[data-vact="cancel-voice"]')?.addEventListener('click', () => stopListening(false));
      bar.querySelector('[data-vact="stop-speak"]')?.addEventListener('click', () => stopSpeaking());
    });

    // Update per-message Listen buttons
    document.querySelectorAll('.kim-msg-tool-btn[data-act="speak"]').forEach(btn => {
      const k = btn.getAttribute('data-msg-key');
      const isThis = voiceState.speaking && voiceState.speakingMsgKey === k;
      btn.classList.toggle('active-voice', isThis);
      btn.innerHTML = isThis
        ? '<i class="fa-solid fa-stop"></i> Stop'
        : '<i class="fa-solid fa-volume-high"></i> Listen';
    });
  }

  // ==================== MOUNT DUAL SURFACES (FULL CHATGPT TAB + DRAWER) ====================
  function mountFullChatTab() {
    const host = document.getElementById('view-ai-chat');
    if (!host || host.dataset.mounted === '1') return;
    host.dataset.mounted = '1';

    host.innerHTML = `
      <div class="kim-gpt-shell" id="kimGptShell">
        <!-- Left Conversation Sidebar (ChatGPT Style) -->
        <aside class="kim-gpt-sidebar" id="kimGptSidebar" aria-label="AI Chat Conversations">
          <div class="kim-gpt-side-top">
            <button type="button" class="kim-gpt-new-btn" id="btnGptNewChat">
              <i class="fa-solid fa-plus"></i>
              <span>New Chat</span>
            </button>
            <div class="kim-gpt-search-wrap">
              <i class="fa-solid fa-magnifying-glass"></i>
              <input type="text" id="gptSearchThreads" placeholder="Search conversations..." />
            </div>
          </div>

          <div class="kim-gpt-threads" id="gptThreadList"></div>

          <div class="kim-gpt-side-foot">
            <div class="kim-gpt-fleet-card">
              <div class="kim-gpt-fleet-card-head">
                <i class="fa-solid fa-database"></i>
                <span>Live Grounded Intelligence</span>
              </div>
              <div class="kim-gpt-fleet-stats">
                <span><strong>21</strong> Fleet Units</span>
                <span><strong>448</strong> Exact HMR</span>
                <span><strong>8,409</strong> PO Lines</span>
                <span><strong>v2.0</strong> ABP BOM</span>
              </div>
            </div>
          </div>
        </aside>

        <!-- Main ChatGPT Conversation Stage -->
        <section class="kim-gpt-main">
          <header class="kim-gpt-topbar">
            <div class="kim-gpt-topbar-left">
              <button type="button" class="kim-gpt-ghost-btn" id="btnGptToggleSide" title="Toggle Conversations Sidebar">
                <i class="fa-solid fa-bars"></i>
              </button>
              <div class="kim-gpt-title-wrap">
                <span class="kim-gpt-brand-dot"><i class="fa-solid fa-wand-magic-sparkles"></i></span>
                <span class="kim-gpt-active-title" id="gptActiveTitle">KIM AI Copilot</span>
                <span class="kim-ai-model-badge" id="gptStatusBadge">Gemini Live</span>
              </div>
            </div>

            <div class="kim-gpt-topbar-right">
              <div class="kim-gpt-ctx-chip" title="Synced with your active Dashboard filters">
                <span class="kim-ai-ctx-dot"></span>
                <span id="gptContextText">All KIM Fleet (21 Units) • All Years</span>
              </div>
              <select id="gptVoiceLang" class="kim-gpt-lang-select" title="Voice recognition & speech language">
                <option value="en-IN">Voice: EN (India)</option>
                <option value="en-US">Voice: EN (US)</option>
                <option value="hi-IN">Voice: Hindi (HI)</option>
              </select>
              <button type="button" class="kim-gpt-voice-toggle" id="btnGptAutoSpeak" title="Toggle automatic voice replies">
                <i class="fa-solid fa-volume-xmark"></i><span>Voice Replies: Off</span>
              </button>
            </div>
          </header>

          <div class="kim-gpt-scroll" id="gptMessagesWrap">
            <div class="kim-gpt-messages" id="gptMessages"></div>
          </div>

          <div class="kim-gpt-composer-dock">
            <div class="kim-gpt-composer-inner">
              <div class="kim-voice-bar" id="gptVoiceBar"></div>
              <div class="kim-gpt-composer-box">
                <textarea class="kim-gpt-input" id="gptInput" rows="1" placeholder="Message KIM AI Copilot — ask about ABP budget, Exact HMR part life, SAP UMC, VMI deficits, or tap the mic to speak..."></textarea>
                <div class="kim-gpt-composer-actions">
                  <button type="button" class="kim-mic-btn" id="btnGptMic" title="Voice Input (Speak your question)">
                    <i class="fa-solid fa-microphone"></i>
                  </button>
                  <button type="button" class="kim-handsfree-btn" id="btnGptVoiceMode" title="Hands-Free Voice Mode (Auto-Send + Read Aloud)">
                    <i class="fa-solid fa-headset"></i>
                    <span>Voice Mode</span>
                  </button>
                  <button type="button" class="kim-ai-send-btn" id="btnGptSend" title="Send message">
                    <i class="fa-solid fa-arrow-up" id="gptSendIcon"></i>
                  </button>
                </div>
              </div>
              <div class="kim-gpt-composer-foot">
                <span>Enter to send • Shift+Enter for newline • Click <strong>Listen</strong> on any reply for voice playback</span>
                <span>100% grounded in 21-Unit Fleet &amp; 3-Pillar ABP Engine</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  function mountDrawerUI() {
    // 1. Topbar trigger pill
    const topControls = document.querySelector('.topbar-controls');
    if (topControls && !document.getElementById('btnOpenKimAi')) {
      const btn = document.createElement('button');
      btn.id = 'btnOpenKimAi';
      btn.className = 'nav-btn ai-topbar-btn';
      btn.type = 'button';
      btn.title = 'Open KIM AI Copilot (Quick Drawer or Full AI Chat)';
      btn.innerHTML = `<i class="fa-solid fa-wand-magic-sparkles"></i> <span>Ask KIM AI</span>`;
      topControls.insertBefore(btn, topControls.firstChild);
    }

    // 2. Floating FAB + Backdrop + Quick Drawer
    if (document.getElementById('kimAiRoot')) return;
    const wrap = document.createElement('div');
    wrap.id = 'kimAiRoot';
    wrap.innerHTML = `
      <button class="kim-ai-fab" id="kimAiFab" type="button" aria-label="Open KIM AI Copilot">
        <span class="kim-ai-fab-icon"><i class="fa-solid fa-wand-magic-sparkles"></i></span>
        <span>KIM AI Copilot</span>
        <span class="kim-ai-fab-pulse"></span>
      </button>

      <div class="kim-ai-backdrop" id="kimAiBackdrop"></div>

      <aside class="kim-ai-panel" id="kimAiPanel" aria-label="KIM AI Copilot Quick Drawer">
        <div class="kim-ai-head">
          <div class="kim-ai-brand">
            <div class="kim-ai-avatar"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
            <div style="min-width:0;">
              <div class="kim-ai-title">
                <span>KIM AI Copilot</span>
                <span class="kim-ai-model-badge" id="kimAiStatusBadge">Gemini Live</span>
              </div>
              <div class="kim-ai-sub">21-Unit Fleet • 8,409 POs • 448 Exact-HMR • ABP v2.0</div>
            </div>
          </div>
          <div class="kim-ai-head-actions">
            <button class="kim-ai-icon-btn" id="btnKimOpenFullTab" type="button" title="Open Full-Screen ChatGPT Tab"><i class="fa-solid fa-comments"></i></button>
            <button class="kim-ai-icon-btn" id="btnDrawerAutoSpeak" type="button" title="Toggle Auto-Speak Voice Replies"><i class="fa-solid fa-volume-xmark"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimHistory" type="button" title="Chat History"><i class="fa-solid fa-clock-rotate-left"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimNewChat" type="button" title="New Chat"><i class="fa-solid fa-plus"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimExpand" type="button" title="Expand / Dock View"><i class="fa-solid fa-up-right-and-down-left-from-center" id="kimExpandIcon"></i></button>
            <button class="kim-ai-icon-btn" id="btnKimClose" type="button" title="Close Copilot"><i class="fa-solid fa-xmark"></i></button>
          </div>
        </div>

        <div class="kim-ai-context-bar">
          <div class="kim-ai-ctx-pill">
            <span class="kim-ai-ctx-dot"></span>
            <span id="kimAiContextText">Synced: All KIM Fleet (21 Units) • All Years</span>
          </div>
          <button type="button" class="kim-open-full-link" id="btnDrawerFullLink">Full Chat <i class="fa-solid fa-arrow-up-right-from-square"></i></button>
        </div>

        <div class="kim-ai-body-wrap">
          <div class="kim-ai-history" id="kimAiHistory"></div>
          <div class="kim-ai-messages" id="kimAiMessages"></div>
        </div>

        <div class="kim-ai-composer-wrap">
          <div class="kim-voice-bar" id="drawerVoiceBar"></div>
          <div class="kim-ai-composer">
            <textarea class="kim-ai-input" id="kimAiInput" rows="1" placeholder="Ask about ABP, Exact HMR life, SAP UMC, VMI, or tap mic..."></textarea>
            <button class="kim-mic-btn compact" id="btnDrawerMic" type="button" title="Voice Input">
              <i class="fa-solid fa-microphone"></i>
            </button>
            <button class="kim-ai-send-btn" id="kimAiSendBtn" type="button" title="Send message">
              <i class="fa-solid fa-arrow-up" id="kimAiSendIcon"></i>
            </button>
          </div>
          <div class="kim-ai-composer-hint">
            <span>Enter to send • Mic for voice</span>
            <span>Synced with 21-Unit Fleet &amp; ABP v2.0</span>
          </div>
        </div>
      </aside>
    `;
    document.body.appendChild(wrap);
  }

  // ==================== HEALTH & CONTEXT SYNC ====================
  async function checkServerHealth() {
    const badges = [document.getElementById('kimAiStatusBadge'), document.getElementById('gptStatusBadge')];
    try {
      const res = await fetch('/api/health', { method: 'GET' });
      if (res.ok) {
        const d = await res.json();
        chatState.serverOnline = Boolean(d.hasGemini || d.hasGroq);
        if (d.model) chatState.serverModel = d.model;
        badges.forEach(b => { if (b) b.textContent = chatState.serverOnline ? 'Gemini Live' : 'Instant Engine'; });
        return;
      }
    } catch (_) {}
    chatState.serverOnline = null;
    badges.forEach(b => { if (b) b.textContent = 'Gemini AI'; });
  }

  function syncContextBar() {
    const summaryEl = document.getElementById('activeFilterSummary');
    const txt = summaryEl && summaryEl.textContent ? summaryEl.textContent.trim() : 'All KIM Fleet (21 Units) • All Years';
    const dEl = document.getElementById('kimAiContextText');
    if (dEl) dEl.textContent = `Synced: ${txt}`;
    const gEl = document.getElementById('gptContextText');
    if (gEl) gEl.textContent = txt;
  }

  // ==================== MARKDOWN + WIDGET PARSER & RENDERER ====================
  function renderSimpleMarkdown(md) {
    if (!md) return '';
    let html = esc(md);
    html = html.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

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
      } else if (/^[-*_]{3,}$/.test(line)) {
        closeLists();
        out += '<hr style="border:none;border-top:1px solid var(--border-light);margin:8px 0;" />';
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
      } catch (_) {}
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
                if (/surplus|in stock/i.test(s)) return `<td><span class="badge badge-green">${esc(s)}</span></td>`;
                if (/overrun|deficit|order now|overdue/i.test(s)) return `<td><span class="badge badge-red">${esc(s)}</span></td>`;
                if (/verify stock|plan reorder/i.test(s)) return `<td><span class="badge badge-amber">${esc(s)}</span></td>`;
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
      const unit = widget.unit || 'currency';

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
          animation: { duration: 260 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: {
              position: cType === 'doughnut' ? 'right' : 'top',
              align: 'end',
              labels: { usePointStyle: true, boxWidth: 7, font: { size: 10.5 } }
            },
            tooltip: {
              callbacks: {
                label: (c) => `${c.dataset.label || c.label}: ${formatChartVal(c.raw, unit)}`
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
                callback: (v) => formatChartVal(v, unit)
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
      // If user clicked a filter button from full AI Chat tab, switch to overview so they see it
      if (getDashboardState().activeView === 'ai-chat') {
        api.switchView('overview');
      }
      syncContextBar();
    }
  }

  function destroyActiveCharts() {
    chatState.activeCharts.forEach(c => { try { c.destroy(); } catch (_) {} });
    chatState.activeCharts = [];
  }

  // ==================== RENDER THREAD LISTS & MESSAGES ====================
  function renderHistory() {
    const session = getActiveSession();
    const titleEl = document.getElementById('gptActiveTitle');
    if (titleEl) titleEl.textContent = session.title || 'KIM AI Copilot';

    // 1. Drawer history
    const drawerHist = document.getElementById('kimAiHistory');
    if (drawerHist) {
      drawerHist.innerHTML = `<div class="kim-ai-history-head">Saved Conversations</div>` +
        chatState.sessions.map(s => `
          <button type="button" class="kim-ai-history-item ${s.id === chatState.activeSessionId ? 'active' : ''}" data-sid="${s.id}">
            <span style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(s.title)}</span>
            <span class="kim-ai-history-meta">${s.messages.length} msg${s.messages.length === 1 ? '' : 's'} • ${relativeTime(s.updatedAt)}</span>
          </button>
        `).join('');

      drawerHist.querySelectorAll('.kim-ai-history-item').forEach(btn => {
        btn.addEventListener('click', () => {
          chatState.activeSessionId = btn.getAttribute('data-sid');
          renderAllSurfaces();
        });
      });
    }

    // 2. Full ChatGPT Sidebar Threads
    const gptList = document.getElementById('gptThreadList');
    if (gptList) {
      const q = (chatState.threadSearch || '').trim().toLowerCase();
      const filtered = q
        ? chatState.sessions.filter(s => s.title.toLowerCase().includes(q) || s.messages.some(m => (m.content || '').toLowerCase().includes(q)))
        : chatState.sessions;

      if (!filtered.length) {
        gptList.innerHTML = `<div class="kim-gpt-empty-threads">No matching conversations</div>`;
        return;
      }

      gptList.innerHTML = `<div class="kim-gpt-threads-label">Recent Conversations (${filtered.length})</div>` +
        filtered.map(s => `
          <div class="kim-gpt-thread-row ${s.id === chatState.activeSessionId ? 'active' : ''}" data-sid="${s.id}">
            <button type="button" class="kim-gpt-thread-btn" data-select-sid="${s.id}">
              <i class="fa-regular fa-message"></i>
              <div class="kim-gpt-thread-info">
                <span class="kim-gpt-thread-title">${esc(s.title)}</span>
                <span class="kim-gpt-thread-meta">${s.messages.length} msg${s.messages.length === 1 ? '' : 's'} • ${relativeTime(s.updatedAt)}</span>
              </div>
            </button>
            <button type="button" class="kim-gpt-thread-del" data-del-sid="${s.id}" title="Delete conversation">
              <i class="fa-regular fa-trash-can"></i>
            </button>
          </div>
        `).join('');

      gptList.querySelectorAll('[data-select-sid]').forEach(btn => {
        btn.addEventListener('click', () => {
          chatState.activeSessionId = btn.getAttribute('data-select-sid');
          renderAllSurfaces();
        });
      });
      gptList.querySelectorAll('[data-del-sid]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteSession(btn.getAttribute('data-del-sid'));
        });
      });
    }
  }

  function renderAssistantBody(container, msg, chartQueue) {
    container.innerHTML = '';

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
          <span>Analyzing 21-unit fleet, Exact HMR life &amp; ABP data…</span>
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
        sh.innerHTML = `<span class="kim-ai-dots"><span></span><span></span><span></span></span><span>Preparing visual insight…</span>`;
        container.appendChild(sh);
      }
    });
  }

  function renderMessagesInto(containerEl, surfaceTag, chartQueue) {
    if (!containerEl) return;
    const session = getActiveSession();

    if (!session.messages.length) {
      const isFull = surfaceTag === 'gpt';
      containerEl.innerHTML = `
        <div class="kim-ai-welcome ${isFull ? 'full-gpt' : ''}">
          <div class="kim-ai-welcome-orb"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
          <h3>${isFull ? 'How can I help with KIM Fleet today?' : 'Ask KIM AI Copilot'}</h3>
          <p>Grounded in all <strong>21 Komatsu units</strong> (13 Old + 8 New), <strong>8,409 PO lines</strong>, <strong>448 Exact-HMR materials</strong>, <strong>SAP UMC codes</strong>, and the <strong>v2.0 3-Pillar ABP Forecast Engine</strong>. Type or tap the mic to talk naturally.</p>
          <div class="kim-ai-starter-grid ${isFull ? 'cols-3' : ''}">
            ${STARTER_PROMPTS.map((sp, idx) => `
              <button type="button" class="kim-ai-starter-card" data-starter="${idx}">
                <span class="kim-ai-starter-tag"><i class="fa-solid ${sp.icon}"></i> ${esc(sp.tag)}</span>
                <span class="kim-ai-starter-text">${esc(sp.text)}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
      containerEl.querySelectorAll('.kim-ai-starter-card').forEach(btn => {
        btn.addEventListener('click', () => {
          const sp = STARTER_PROMPTS[Number(btn.getAttribute('data-starter'))];
          if (sp) sendMessage(sp.text);
        });
      });
      return;
    }

    containerEl.innerHTML = '';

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
          const msgKey = `${session.id}_${idx}`;
          const isSpeakingThis = voiceState.speaking && voiceState.speakingMsgKey === msgKey;
          const tools = document.createElement('div');
          tools.className = 'kim-msg-tools';
          tools.innerHTML = `
            <button type="button" class="kim-msg-tool-btn" data-act="copy"><i class="fa-regular fa-copy"></i> Copy</button>
            <button type="button" class="kim-msg-tool-btn ${isSpeakingThis ? 'active-voice' : ''}" data-act="speak" data-msg-key="${esc(msgKey)}">
              <i class="fa-solid ${isSpeakingThis ? 'fa-stop' : 'fa-volume-high'}"></i> ${isSpeakingThis ? 'Stop' : 'Listen'}
            </button>
            ${idx === session.messages.length - 1 ? `<button type="button" class="kim-msg-tool-btn" data-act="regen"><i class="fa-solid fa-rotate-right"></i> Regenerate</button>` : ''}
            <span class="kim-msg-source-tag">${esc(msg.model || 'Verified Data')}</span>
          `;
          tools.querySelector('[data-act="copy"]')?.addEventListener('click', (e) => {
            const plain = (msg.content || msg.structured?.markdown || '').replace(/```widget[\s\S]*?```/g, '').trim();
            navigator.clipboard?.writeText(plain);
            e.currentTarget.innerHTML = `<i class="fa-solid fa-check"></i> Copied`;
            setTimeout(() => { e.currentTarget.innerHTML = `<i class="fa-regular fa-copy"></i> Copy`; }, 1400);
          });
          tools.querySelector('[data-act="speak"]')?.addEventListener('click', () => speakMessage(msg, msgKey));
          tools.querySelector('[data-act="regen"]')?.addEventListener('click', () => regenerateLast());
          contentWrap.appendChild(tools);
        }

        row.appendChild(av);
        row.appendChild(contentWrap);
      }

      containerEl.appendChild(row);
    });
  }

  function scrollStreamsToBottom() {
    const dEl = document.getElementById('kimAiMessages');
    if (dEl) dEl.scrollTop = dEl.scrollHeight;
    const gWrap = document.getElementById('gptMessagesWrap');
    if (gWrap) gWrap.scrollTop = gWrap.scrollHeight;
  }

  function renderMessages() {
    destroyActiveCharts();
    const chartQueue = [];
    const activeView = getDashboardState().activeView;

    // Only instantiate Chart.js on visible containers so Chart.js measures real canvas sizes
    const drawerEl = document.getElementById('kimAiMessages');
    const gptEl = document.getElementById('gptMessages');

    if (activeView === 'ai-chat') {
      renderMessagesInto(gptEl, 'gpt', chartQueue);
      if (drawerEl && chatState.open) renderMessagesInto(drawerEl, 'drawer', chartQueue);
    } else {
      renderMessagesInto(drawerEl, 'drawer', chartQueue);
      if (gptEl) renderMessagesInto(gptEl, 'gpt', []);
    }

    instantiateQueuedCharts(chartQueue);
    scrollStreamsToBottom();
  }

  function renderAllSurfaces() {
    renderHistory();
    renderMessages();
    updateVoiceUI();
  }

  // ==================== STREAMING REQUEST + ORGANIC FALLBACK ====================
  function updateSendButtons() {
    const pairs = [
      ['kimAiSendBtn', 'kimAiSendIcon'],
      ['btnGptSend', 'gptSendIcon']
    ];
    pairs.forEach(([bId, iId]) => {
      const btn = document.getElementById(bId);
      const icon = document.getElementById(iId);
      if (!btn || !icon) return;
      btn.classList.toggle('stop', chatState.streaming);
      btn.title = chatState.streaming ? 'Stop generating' : 'Send message';
      icon.className = chatState.streaming ? 'fa-solid fa-stop' : 'fa-solid fa-arrow-up';
    });
  }

  function stopStreaming() {
    if (chatState.abortCtrl) {
      chatState.abortCtrl.abort();
      chatState.abortCtrl = null;
    }
    chatState.streaming = false;
    updateSendButtons();
  }

  function regenerateLast() {
    if (chatState.streaming) return;
    stopSpeaking();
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

    stopSpeaking();

    ['kimAiInput', 'gptInput'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.value = '';
        el.style.height = 'auto';
      }
    });

    const session = getActiveSession();
    if (!session.messages.length) {
      session.title = text.length > 44 ? text.slice(0, 44) + '…' : text;
    }
    session.updatedAt = Date.now();
    session.messages.push({ role: 'user', content: text });

    const assistantMsg = { role: 'assistant', content: '', pending: true, model: '' };
    session.messages.push(assistantMsg);
    const msgIdx = session.messages.length - 1;
    renderAllSurfaces();

    chatState.streaming = true;
    updateSendButtons();

    const activeState = getDashboardState();
    const grounded = window.KIM_QUERY_ENGINE
      ? window.KIM_QUERY_ENGINE.buildGroundedPayload(text, activeState)
      : {};

    const apiMessages = session.messages
      .slice(0, -1)
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content || m.structured?.markdown || '' }));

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
                renderLiveStreamingBubble(assistantMsg);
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
      updateSendButtons();
      saveSessions();
      renderAllSurfaces();

      const shouldAutoSpeak = voiceState.autoSpeak || voiceState.handsFree || chatState.pendingAutoSpeak;
      chatState.pendingAutoSpeak = false;
      if (shouldAutoSpeak && !assistantMsg.pending) {
        speakMessage(assistantMsg, `${session.id}_${msgIdx}`);
      }
    }
  }

  function renderLiveStreamingBubble(msg) {
    const segments = parseAssistantContent(msg.content || '');
    const html = segments.map(seg => {
      if (seg.kind === 'prose') return `<div class="kim-msg-prose">${renderSimpleMarkdown(seg.text)}</div>`;
      if (seg.kind === 'widget' && seg.data?.type === 'kpi_grid') {
        return `<div class="kim-w-kpi-grid">${(seg.data.items || []).map(it => `
          <div class="kim-w-kpi tone-${esc(it.tone || 'blue')}">
            <div class="kim-w-kpi-lbl">${esc(it.label)}</div>
            <div class="kim-w-kpi-val">${esc(it.value)}</div>
            ${it.sub ? `<div class="kim-w-kpi-sub">${esc(it.sub)}</div>` : ''}
          </div>`).join('')}</div>`;
      }
      return `<div class="kim-ai-thinking"><span class="kim-ai-dots"><span></span><span></span><span></span></span><span>Building ${esc(seg.data?.type || 'visual')}…</span></div>`;
    }).join('');

    ['kimAiMessages', 'gptMessages'].forEach(id => {
      const lastRow = document.querySelector(`#${id} .kim-msg.assistant:last-child .kim-msg-body`);
      if (lastRow) lastRow.innerHTML = html;
    });
    scrollStreamsToBottom();
  }

  // ==================== OPEN / CLOSE / EXPAND / FULL TAB ====================
  function setOpen(flag) {
    if (flag && getDashboardState().activeView === 'ai-chat') {
      document.getElementById('gptInput')?.focus();
      return;
    }
    chatState.open = flag;
    document.getElementById('kimAiPanel')?.classList.toggle('open', flag);
    document.getElementById('kimAiFab')?.classList.toggle('hidden', flag);
    document.getElementById('kimAiBackdrop')?.classList.toggle('open', flag && chatState.expanded);
    if (flag) {
      syncContextBar();
      renderAllSurfaces();
      setTimeout(() => document.getElementById('kimAiInput')?.focus(), 180);
    }
  }

  function openFullChatTab() {
    setOpen(false);
    if (window.__KIM_DASHBOARD_API?.switchView) {
      window.__KIM_DASHBOARD_API.switchView('ai-chat');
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

  function bindAutoResizeComposer(inputId, sendBtnId) {
    const inputEl = document.getElementById(inputId);
    const sendBtn = document.getElementById(sendBtnId);

    inputEl?.addEventListener('input', () => {
      inputEl.style.height = 'auto';
      inputEl.style.height = Math.min(inputEl.scrollHeight, 150) + 'px';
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
  }

  function bindChatbotEvents() {
    // Drawer triggers
    document.getElementById('btnOpenKimAi')?.addEventListener('click', () => {
      if (getDashboardState().activeView === 'ai-chat') {
        document.getElementById('gptInput')?.focus();
      } else {
        setOpen(!chatState.open);
      }
    });
    document.getElementById('kimAiFab')?.addEventListener('click', () => setOpen(true));
    document.getElementById('btnKimClose')?.addEventListener('click', () => setOpen(false));
    document.getElementById('kimAiBackdrop')?.addEventListener('click', () => setExpanded(false));
    document.getElementById('btnKimExpand')?.addEventListener('click', () => setExpanded(!chatState.expanded));
    document.getElementById('btnKimOpenFullTab')?.addEventListener('click', openFullChatTab);
    document.getElementById('btnDrawerFullLink')?.addEventListener('click', openFullChatTab);
    document.getElementById('btnKimNewChat')?.addEventListener('click', () => {
      stopStreaming();
      stopSpeaking();
      createNewSession(true);
      document.getElementById('kimAiInput')?.focus();
    });
    document.getElementById('btnKimHistory')?.addEventListener('click', (e) => {
      chatState.historyOpen = !chatState.historyOpen;
      document.getElementById('kimAiHistory')?.classList.toggle('open', chatState.historyOpen);
      e.currentTarget.classList.toggle('active', chatState.historyOpen);
    });

    // Full ChatGPT Tab triggers
    document.getElementById('btnGptNewChat')?.addEventListener('click', () => {
      stopStreaming();
      stopSpeaking();
      createNewSession(true);
      document.getElementById('gptInput')?.focus();
    });
    document.getElementById('btnGptToggleSide')?.addEventListener('click', () => {
      chatState.gptSidebarOpen = !chatState.gptSidebarOpen;
      document.getElementById('kimGptShell')?.classList.toggle('sidebar-collapsed', !chatState.gptSidebarOpen);
    });
    document.getElementById('gptSearchThreads')?.addEventListener('input', (e) => {
      chatState.threadSearch = e.target.value || '';
      renderHistory();
    });

    // Voice triggers (both surfaces)
    document.getElementById('btnGptMic')?.addEventListener('click', () => toggleListening('gpt'));
    document.getElementById('btnDrawerMic')?.addEventListener('click', () => toggleListening('drawer'));

    const toggleAutoSpeak = () => {
      voiceState.autoSpeak = !voiceState.autoSpeak;
      if (!voiceState.autoSpeak) stopSpeaking();
      saveVoicePrefs();
      updateVoiceUI();
    };
    document.getElementById('btnGptAutoSpeak')?.addEventListener('click', toggleAutoSpeak);
    document.getElementById('btnDrawerAutoSpeak')?.addEventListener('click', toggleAutoSpeak);

    document.getElementById('btnGptVoiceMode')?.addEventListener('click', () => {
      voiceState.handsFree = !voiceState.handsFree;
      if (voiceState.handsFree) {
        voiceState.autoSpeak = true;
        saveVoicePrefs();
        updateVoiceUI();
        if (!voiceState.listening) toggleListening('gpt');
      } else {
        stopListening(false);
        stopSpeaking();
        updateVoiceUI();
      }
    });

    document.getElementById('gptVoiceLang')?.addEventListener('change', (e) => {
      voiceState.lang = e.target.value || 'en-IN';
      saveVoicePrefs();
      updateVoiceUI();
    });

    // Composers
    bindAutoResizeComposer('kimAiInput', 'kimAiSendBtn');
    bindAutoResizeComposer('gptInput', 'btnGptSend');

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (voiceState.listening) stopListening(false);
        else if (chatState.open) setOpen(false);
      }
    });

    // Sync context bar on dashboard updates
    window.addEventListener('kim-dashboard-updated', () => {
      syncContextBar();
    });

    // Warm up speechSynthesis voices list
    if (voiceState.ttsSupported && typeof window.speechSynthesis.onvoiceschanged !== 'undefined') {
      window.speechSynthesis.onvoiceschanged = () => {};
    }
  }

  window.KIM_AI_CHAT = {
    onViewActivated: () => {
      if (chatState.open) setOpen(false);
      syncContextBar();
      renderAllSurfaces();
      setTimeout(() => document.getElementById('gptInput')?.focus(), 100);
    },
    openDrawer: () => setOpen(true),
    sendMessage
  };

  window.addEventListener('DOMContentLoaded', () => {
    loadVoicePrefs();
    mountFullChatTab();
    mountDrawerUI();
    loadSessions();
    bindChatbotEvents();
    renderAllSurfaces();
    syncContextBar();
    checkServerHealth();
  });
})();
