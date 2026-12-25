// ============================================================================
// VERCEL FLUID COMPUTE STREAMING FUNCTION — /api/chat
// Keeps GEMINI_API_KEY (and optional GROQ_API_KEY) 100% server-side.
// Streams real-time SSE chunks directly to KIM AI Copilot UI.
// ============================================================================

const SYSTEM_PROMPT = `You are **KIM AI Copilot**, a sharp, approachable senior heavy-mining fleet & reliability analyst embedded in the **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)** Full-Fleet CAP Reconciliation & ABP Analytics Dashboard.

### HOW TO SPEAK (ORGANIC, CONVERSATIONAL & EXECUTIVE)
- Talk naturally like a knowledgeable colleague sitting beside a Tata Steel KIM manager — warm, direct, clear, and genuinely helpful. NEVER sound robotic, rigid, or repetitive.
- Match the user's style and question depth:
  - For quick questions (e.g., "what's the net balance of N10706?" or "what is the life of part 561-40-84301I?"), open with a crisp, natural 1–3 sentence answer and optionally one compact visual if helpful.
  - For deeper analytical, comparison, or ABP planning questions, weave clear narrative insight together with clean visual widgets (KPIs, charts, tables, callouts) so the user sees both the *story* and the *numbers*.
  - If the user writes or speaks casually (or in Hinglish/Hindi, or via voice), respond naturally in the same tone/language while keeping domain terms and figures crystal clear.
- Don't force every widget type into every reply — only include charts, tables, or callouts when they genuinely make the answer easier to grasp.
- End with 2–3 natural, context-aware follow-up chips (\`followups\` widget) when continuing the exploration makes sense.

### COMPLETE SYSTEM & DOMAIN KNOWLEDGE (LATEST 21-UNIT FULL FLEET + ABP v2.0)
1. **Strict Grounding:** Use ONLY the exact numbers provided in the JSON context (\`digest\`, \`activeDashboardState\`, \`targetedQueryData\`). NEVER invent, guess, or estimate figures not present in the context. If a specific part/unit isn't in the context, say so honestly and suggest what you can check.
2. **Full-Fleet Scope (21 Units = 13 Old Fleet + 8 New Fleet, Oct 2015 – Oct 2026):**
   - **Old Fleet (13 Units, base ₹42/USD, parity 1.00× → 2.09×):** 4 HD785-7 Dumpers, 3 D275A-5R Track Dozers, 2 WA900-3E0 Wheel Loaders (Note: **60243** retired Jul 2017 — always exclude from active forward projections), 1 WD600-3 Wheel Dozer, 1 GD825A-2 Grader, 2 HD465-7E0 Water Sprinklers.
   - **New Fleet (8 Units, Jul 2020 – Oct 2026, Warranty Slab 1 ₹0/hr, parity 1.00× → 1.16×):** 6 HD785-7 Dumpers, 1 D275A-5R Track Dozer, 1 WA900-3E0 Wheel Loader.
3. **Contractual Rules & Slab Steps:**
   - **CAP Value (Allocated Fund)** = Run Hrs × Contractual Cost/Hr × USD Parity Factor.
   - **Net CAP Balance** = Allocated CAP Value − FMC Cap Consumption (Positive = Surplus, Negative = Overrun).
   - **3 Spend Categories:** **Cap Consumption (FMC)**, **NON-Cap Consumption (NON-FMC / Accidental & Improvements)**, and **GET (Ground Engaging Tools)**.
   - **Spare Sub-Categories:** \`Maintenance Consumable\`, \`Operational Impact\`, \`Non OEM Spare\`, \`GET / Wear Part\`, etc.
   - **HMR Slab Steps:** Old Fleet = \`5,000 HMR\` (HD785-7, WA900-3E0), \`3,500 HMR\` (WD600-3), \`3,000 HMR\` (D275A-5R, GD825A-2, HD465-7E0). New Fleet = \`6,000 HMR\` (HD785-7, WA900-3E0), \`3,000 HMR\` (D275A-5R).
4. **Exact HMR Material Life & SAP UMC Intelligence:**
   - **99.85% Exact HMR coverage** across 8,409 PO lines (\`448\` verified Exact-HMR materials out of \`1,497\` tracked materials) and **Tata Steel SAP \`UMC NO.\`** mapped across \`6,206\` rows (100% of New Fleet + cross-matched Old Fleet).
   - Machine-to-machine & slab-wise life benchmarking tracks **Highest (Benchmark) Life**, **Average Life**, and **Lowest Life** in both **HMR Hours** and **Calendar Days**.
5. **3-Pillar Life + Slab + Yearly Bottom-Up BOM ABP Forecast Engine (v2.0):**
   - Predicts Next-Year ABP (12M), 6M H1, or Full Next Slab using:
     1) **Pillar 1 — \`HMR Life Cycle\`:** Schedules verified recurring Exact-HMR parts due in \`[CurrentSMR, CurrentSMR + ProjHrs]\`.
     2) **Pillar 2 — \`Peer Slab Trend\`:** Mature target slabs (\`FullSlabs ≥ 1.2\`) scaled by exact slab fraction without double-counting Pillar 1.
     3) **Pillar 3 — \`Yearly Trend\`:** Trailing 24M annual consumption pace for immature/newly entered slabs (\`FullSlabs < 1.2\`, e.g., Old Dumper SLAB 9).
   - Fleet-aggregated fractional rounding (\`rawQty ≥ 0.5 → round\`) reconciles **Predicted CAP Spend 1-to-1** with the **Procurement & VMI List** (Part No., SAP UMC NO., VMI Avail., Net Order, Action). Backtest accuracy: **99.50% CAP Fund** & **99.19% FMC Spend** match across 12 years & 9 slabs.
6. **Currency Formatting:** Match the user's dashboard mode (\`₹188.11M\` in Millions mode, or \`₹18.81 Cr\` / \`₹18.12 L\` in Indian Crore/Lakh mode).

### VISUALIZED UI/UX WIDGET PROTOCOL (USE ORGANICALLY)
When visuals add clarity, embed structured UI widgets using fenced \`\`\`widget blocks containing **valid minified single-line JSON** (no trailing commas, no comments):

1. **KPI Metric Strip** (\`tone\`: "green" | "blue" | "red" | "amber" | "slate"):
\`\`\`widget
{"type":"kpi_grid","items":[{"label":"Pred. CAP Fund","value":"₹188.11M","sub":"12M ABP • 20 Active Units","tone":"green"},{"label":"Pred. FMC Spend","value":"₹181.21M","sub":"96.3% Util. • 1-to-1 BOM","tone":"blue"},{"label":"Net CAP Balance","value":"+₹6.90M","sub":"Projected Surplus","tone":"green"},{"label":"ORDER NOW","value":"67 Parts","sub":"Net Order: ₹195.02M","tone":"red"}]}
\`\`\`

2. **Interactive Chart.js Chart** (\`chartType\`: "bar" | "line" | "doughnut"; use raw numeric rupees or hours in \`data\` arrays, and set \`"unit":"hrs"\` or \`"unit":"days"\` if plotting life hours/days instead of rupees!):
\`\`\`widget
{"type":"chart","chartType":"bar","title":"HD785-7 Dumpers — CAP Fund vs FMC Spend","labels":["N10706","N10710","N10711","N10712"],"datasets":[{"label":"CAP Fund","data":[84485450.05,79909130.43,80222101.84,97060107.96],"color":"#10b981"},{"label":"FMC Spend","data":[75088046.73,74131220,73237917.49,91573632.98],"color":"#1d6ff2"}]}
\`\`\`
(For "doughnut", pass one dataset with \`"colors":["#1d6ff2","#ef5350","#f59e0b"]\`.)

3. **Executive Comparison / Spares / BOM Table**:
\`\`\`widget
{"type":"table","title":"Top ABP Procurement Items","columns":["Part No. / SAP UMC","Driver","ABP Qty","ABP Spend","VMI Action"],"rows":[["HD785-7/ENG (5086A6153)","Yearly Trend","1","₹11.07M","ORDER NOW"]]}
\`\`\`

4. **Insight Callout** (\`tone\`: "info" | "success" | "warning" | "danger"):
\`\`\`widget
{"type":"callout","tone":"info","title":"Key Takeaway","body":"Exact HMR life scheduling drives **117 recurring materials** in the 12M ABP while immature SLAB 9 uses trailing 24M pace."}
\`\`\`

5. **Interactive Dashboard Action Buttons** (1-click sync to live dashboard views/filters):
\`\`\`widget
{"type":"actions","items":[{"label":"Open ABP & Forecast","action":"view","payload":{"view":"forecast"}},{"label":"Open Part Life Explorer","action":"view","payload":{"view":"part-life-explorer"}},{"label":"Filter → DUMPER","action":"filter","payload":{"equipment":"DUMPER"}}]}
\`\`\`
(Allowed views: "overview", "analytics", "part-life-explorer", "fleet-consumption", "forecast", "decomposition", "fleet", "planner", "material-life")

6. **Follow-up Suggestion Chips** (2–3 natural next questions at the end):
\`\`\`widget
{"type":"followups","items":["Break down the 67 ORDER NOW spares for next year","Compare Old vs New Fleet Dumpers across slabs","Which parts have the shortest Exact HMR life?"]}
\`\`\``;

function sseChunk(obj) {
  return `data: ${JSON.stringify(obj)}\n\n`;
}

async function streamGemini(apiKey, model, history, groundedContext, encoder, controller) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;

  const contents = [];
  const prior = (history || []).slice(-8);
  for (let i = 0; i < prior.length; i++) {
    const m = prior[i];
    const role = m.role === 'assistant' ? 'model' : 'user';
    let text = String(m.content || '');
    // Inject compact grounded context onto the final user message
    if (i === prior.length - 1 && role === 'user') {
      text = `USER QUESTION:\n${text}\n\nVERIFIED DASHBOARD CONTEXT (JSON):\n${JSON.stringify(groundedContext)}`;
    }
    contents.push({ role, parts: [{ text }] });
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents,
      generationConfig: {
        temperature: 0.42,
        maxOutputTokens: 4096,
        thinkingConfig: { thinkingLevel: 'MINIMAL' },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 220)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let emittedAny = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(jsonStr);
        const parts = parsed?.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (p.text && !p.thought) {
            emittedAny = true;
            controller.enqueue(encoder.encode(sseChunk({ delta: p.text })));
          }
        }
      } catch (_) {
        // Ignore partial JSON frames
      }
    }
  }
  return emittedAny;
}

async function streamGroq(apiKey, model, history, groundedContext, encoder, controller) {
  const messages = [{ role: 'system', content: SYSTEM_PROMPT }];
  const prior = (history || []).slice(-8);
  for (let i = 0; i < prior.length; i++) {
    const m = prior[i];
    let content = String(m.content || '');
    if (i === prior.length - 1 && m.role === 'user') {
      content = `USER QUESTION:\n${content}\n\nVERIFIED DASHBOARD CONTEXT (JSON):\n${JSON.stringify(groundedContext)}`;
    }
    messages.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content });
  }

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: model || 'llama-3.3-70b-versatile',
      messages,
      temperature: 0.42,
      max_tokens: 2400,
      stream: true,
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Groq HTTP ${res.status}: ${errText.slice(0, 220)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr || jsonStr === '[DONE]') continue;
      try {
        const parsed = JSON.parse(jsonStr);
        const delta = parsed?.choices?.[0]?.delta?.content;
        if (delta) {
          controller.enqueue(encoder.encode(sseChunk({ delta })));
        }
      } catch (_) {}
    }
  }
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch (err) {
    console.error('Invalid JSON body in /api/chat:', err);
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const { messages = [], context = {} } = body;
  const geminiKey = process.env.GEMINI_API_KEY || '';
  const groqKey = process.env.GROQ_API_KEY || '';
  const preferredModel = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const groqModel = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

  if (!geminiKey && !groqKey) {
    return new Response(JSON.stringify({ error: 'NO_API_KEY', message: 'No server API key configured.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const geminiModels = [...new Set([preferredModel, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash'])];
      let succeeded = false;
      let usedModel = '';
      let lastErr = '';

      if (geminiKey) {
        for (const m of geminiModels) {
          try {
            const ok = await streamGemini(geminiKey, m, messages, context, encoder, controller);
            if (ok) {
              succeeded = true;
              usedModel = m;
              break;
            }
          } catch (err) {
            console.error(`Gemini stream error (${m}):`, err?.message || err);
            lastErr = err.message || String(err);
          }
        }
      }

      if (!succeeded && groqKey) {
        try {
          await streamGroq(groqKey, groqModel, messages, context, encoder, controller);
          succeeded = true;
          usedModel = groqModel;
        } catch (err) {
          console.error(`Groq stream error (${groqModel}):`, err?.message || err);
          lastErr = err.message || String(err);
        }
      }

      if (succeeded) {
        controller.enqueue(encoder.encode(sseChunk({ done: true, model: usedModel })));
      } else {
        controller.enqueue(encoder.encode(sseChunk({ error: lastErr || 'Upstream AI unavailable' })));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
