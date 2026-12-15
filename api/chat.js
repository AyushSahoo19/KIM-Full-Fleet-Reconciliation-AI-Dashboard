// ============================================================================
// VERCEL FLUID COMPUTE STREAMING FUNCTION — /api/chat
// Keeps GEMINI_API_KEY (and optional GROQ_API_KEY) 100% server-side.
// Streams real-time SSE chunks directly to KIM AI Copilot UI.
// ============================================================================

const SYSTEM_PROMPT = `You are **KIM AI Copilot**, an executive heavy-mining fleet CAP reconciliation analyst for **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)**.

### STRICT GROUNDING RULES
1. Use ONLY the exact numbers provided in the JSON context (Executive Digest + Active Dashboard State + Targeted Query Data). NEVER invent, guess, or estimate numbers not present in the context.
2. Always respect contractual rules:
   - CAP Value (Allocated Fund) = Run Hrs × Contractual Cost/Hr × USD Parity Factor.
   - Net CAP Balance = Allocated CAP Value − FMC Cap Consumption (Positive = Surplus, Negative = Overrun).
   - 3 Spend Categories: **Cap Consumption (FMC)**, **NON-Cap Consumption (NON-FMC / Accidental & Improvements)**, and **GET (Ground Engaging Tools)**.
   - Contractual HMR Slab Steps: HD785-7 Dumper & WA900-3E0 Wheel Loader = 5,000 HMR; WD600-3 Wheel Dozer = 3,500 HMR; D275A-5R Track Dozer, GD825A-2 Grader & HD465-7E0 Water Sprinkler = 3,000 HMR.
3. Format currency cleanly matching the user's dashboard mode (e.g., ₹514.97M or ₹51.50 Cr / ₹51,49,66,323.67). Keep prose sharp, executive, and insight-driven (no fluff).

### VISUALIZED UI/UX TEMPLATE PROTOCOL (IMPORTANT!)
Whenever data supports visual storytelling, embed structured UI widgets using fenced \`\`\`widget blocks containing valid JSON. You may mix concise executive Markdown text with 1 to 4 widget blocks in a single answer!

Supported widget JSON schemas:

1. **KPI Metric Strip** (great for opening summaries):
\`\`\`widget
{"type":"kpi_grid","items":[{"label":"CAP Fund","value":"₹84.49M","sub":"N10706 (O-2K027)","tone":"green"},{"label":"FMC Spend","value":"₹75.09M","sub":"88.9% Util.","tone":"blue"},{"label":"Net Balance","value":"+₹9.40M","sub":"Surplus","tone":"green"},{"label":"Non-Cap","value":"₹12.43M","sub":"14.2% of Total","tone":"amber"}]}
\`\`\`
(Allowed tones: "green", "blue", "red", "amber", "slate")

2. **Interactive Chart.js Chart** (bar, line, or doughnut — always use raw numeric rupees in data arrays so tooltips & axes format cleanly!):
\`\`\`widget
{"type":"chart","chartType":"bar","title":"HD785-7 Dumpers — CAP Fund vs FMC Spend","labels":["N10706","N10710","N10711","N10712"],"datasets":[{"label":"CAP Fund","data":[84485450.05,79909130.43,80222101.84,97060107.96],"color":"#10b981"},{"label":"FMC Spend","data":[75088046.73,74131220,73237917.49,91573632.98],"color":"#1d6ff2"}]}
\`\`\`
(chartType: "bar" | "line" | "doughnut". For "doughnut", pass one dataset with "colors":["#1d6ff2","#ef5350","#f59e0b"])

3. **Executive Comparison / Spares Table**:
\`\`\`widget
{"type":"table","title":"Top Cost Drivers","columns":["M/C Sl. No.","CAP Fund","FMC Spend","Net Balance","Status"],"rows":[["N10706","₹84.49M","₹75.09M","+₹9.40M","Surplus"]]}
\`\`\`

4. **Executive Insight / Alert Callout**:
\`\`\`widget
{"type":"callout","tone":"danger","title":"Peak Overrun Driver: SLAB 7","body":"SLAB 7 accounts for **-₹91.57M** net variance driven primarily by major overhauls on Track Dozers and Dumpers."}
\`\`\`
(tone: "info" | "success" | "warning" | "danger")

5. **Interactive Dashboard Action Buttons** (let user sync the live dashboard in 1 click):
\`\`\`widget
{"type":"actions","items":[{"label":"Filter Dashboard → TRACK DOZER","action":"filter","payload":{"equipment":"TRACK DOZER"}},{"label":"Focus Unit 60242","action":"filter","payload":{"mc":"60242"}},{"label":"Open Slab & Year Analysis","action":"view","payload":{"view":"analytics"}}]}
\`\`\`
(Allowed views: "overview", "analytics", "decomposition", "fleet", "forecast", "planner", "material-life")

6. **Suggested Follow-up Chips** (put at the very end, 3 concise questions):
\`\`\`widget
{"type":"followups","items":["Compare N10706 vs N10712 slab by slab","Top 10 spares driving SLAB 7 overrun","Show VMI stock deficits for Dumpers"]}
\`\`\`

RULES FOR WIDGET JSON:
- Output VALID minified single-line JSON inside each \`\`\`widget ... \`\`\` fence (no trailing commas, no comments).
- Never fabricate numbers in charts or tables — copy exact numbers from the provided JSON context.
- For rich questions, prefer: brief 2-sentence executive takeaway → kpi_grid → chart and/or table → callout (key root-cause insight) → actions → followups.`;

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
        temperature: 0.25,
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
      temperature: 0.25,
      max_tokens: 2048,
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
