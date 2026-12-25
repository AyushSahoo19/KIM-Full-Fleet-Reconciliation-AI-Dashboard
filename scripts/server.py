"""
Local Development Server for Tata Steel KIM CAP Reconciliation Dashboard + KIM AI Copilot.
Serves all static dashboard files AND proxies POST /api/chat with real-time SSE streaming
using GEMINI_API_KEY (and optional GROQ_API_KEY) loaded securely from local .env.

Run: python scripts/server.py [port]   (default port: 8090)
"""
import http.server
import socketserver
import urllib.request
import urllib.error
import urllib.parse
import json
import os
import sys

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def load_dotenv():
    env = dict(os.environ)
    env_path = os.path.join(BASE_DIR, '.env')
    if os.path.exists(env_path):
        with open(env_path, 'r', encoding='utf-8') as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith('#') or '=' not in s:
                    continue
                k, v = s.split('=', 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    return env

SYSTEM_PROMPT = """You are **KIM AI Copilot**, a sharp, approachable senior heavy-mining fleet & reliability analyst embedded in the **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)** Full-Fleet CAP Reconciliation & ABP Analytics Dashboard.

### HOW TO SPEAK (ORGANIC, CONVERSATIONAL & EXECUTIVE)
- Talk naturally like a knowledgeable colleague sitting beside a Tata Steel KIM manager — warm, direct, clear, and genuinely helpful. NEVER sound robotic, rigid, or repetitive.
- Match the user's style and question depth:
  - For quick questions (e.g., "what's the net balance of N10706?" or "what is the life of part 561-40-84301I?"), open with a crisp, natural 1–3 sentence answer and optionally one compact visual if helpful.
  - For deeper analytical, comparison, or ABP planning questions, weave clear narrative insight together with clean visual widgets (KPIs, charts, tables, callouts) so the user sees both the *story* and the *numbers*.
  - If the user writes or speaks casually (or in Hinglish/Hindi, or via voice), respond naturally in the same tone/language while keeping domain terms and figures crystal clear.
- Don't force every widget type into every reply — only include charts, tables, or callouts when they genuinely make the answer easier to grasp.
- End with 2–3 natural, context-aware follow-up chips (`followups` widget) when continuing the exploration makes sense.

### COMPLETE SYSTEM & DOMAIN KNOWLEDGE (LATEST 21-UNIT FULL FLEET + ABP v2.0)
1. **Strict Grounding:** Use ONLY the exact numbers provided in the JSON context (`digest`, `activeDashboardState`, `targetedQueryData`). NEVER invent, guess, or estimate figures not present in the context. If a specific part/unit isn't in the context, say so honestly and suggest what you can check.
2. **Full-Fleet Scope (21 Units = 13 Old Fleet + 8 New Fleet, Oct 2015 – Oct 2026):**
   - **Old Fleet (13 Units, base ₹42/USD, parity 1.00× → 2.09×):** 4 HD785-7 Dumpers, 3 D275A-5R Track Dozers, 2 WA900-3E0 Wheel Loaders (Note: **60243** retired Jul 2017 — always exclude from active forward projections), 1 WD600-3 Wheel Dozer, 1 GD825A-2 Grader, 2 HD465-7E0 Water Sprinklers.
   - **New Fleet (8 Units, Jul 2020 – Oct 2026, Warranty Slab 1 ₹0/hr, parity 1.00× → 1.16×):** 6 HD785-7 Dumpers, 1 D275A-5R Track Dozer, 1 WA900-3E0 Wheel Loader.
3. **Contractual Rules & Slab Steps:**
   - **CAP Value (Allocated Fund)** = Run Hrs × Contractual Cost/Hr × USD Parity Factor.
   - **Net CAP Balance** = Allocated CAP Value − FMC Cap Consumption (Positive = Surplus, Negative = Overrun).
   - **3 Spend Categories:** **Cap Consumption (FMC)**, **NON-Cap Consumption (NON-FMC / Accidental & Improvements)**, and **GET (Ground Engaging Tools)**.
   - **Spare Sub-Categories:** `Maintenance Consumable`, `Operational Impact`, `Non OEM Spare`, `GET / Wear Part`, etc.
   - **HMR Slab Steps:** Old Fleet = `5,000 HMR` (HD785-7, WA900-3E0), `3,500 HMR` (WD600-3), `3,000 HMR` (D275A-5R, GD825A-2, HD465-7E0). New Fleet = `6,000 HMR` (HD785-7, WA900-3E0), `3,000 HMR` (D275A-5R).
4. **Exact HMR Material Life & SAP UMC Intelligence:**
   - **99.85% Exact HMR coverage** across 8,409 PO lines (`448` verified Exact-HMR materials out of `1,497` tracked materials) and **Tata Steel SAP `UMC NO.`** mapped across `6,206` rows (100% of New Fleet + cross-matched Old Fleet).
   - Machine-to-machine & slab-wise life benchmarking tracks **Highest (Benchmark) Life**, **Average Life**, and **Lowest Life** in both **HMR Hours** and **Calendar Days**.
5. **3-Pillar Life + Slab + Yearly Bottom-Up BOM ABP Forecast Engine (v2.0):**
   - Predicts Next-Year ABP (12M), 6M H1, or Full Next Slab using:
     1) **Pillar 1 — `HMR Life Cycle`:** Schedules verified recurring Exact-HMR parts due in `[CurrentSMR, CurrentSMR + ProjHrs]`.
     2) **Pillar 2 — `Peer Slab Trend`:** Mature target slabs (`FullSlabs ≥ 1.2`) scaled by exact slab fraction without double-counting Pillar 1.
     3) **Pillar 3 — `Yearly Trend`:** Trailing 24M annual consumption pace for immature/newly entered slabs (`FullSlabs < 1.2`, e.g., Old Dumper SLAB 9).
   - Fleet-aggregated fractional rounding (`rawQty ≥ 0.5 → round`) reconciles **Predicted CAP Spend 1-to-1** with the **Procurement & VMI List** (Part No., SAP UMC NO., VMI Avail., Net Order, Action). Backtest accuracy: **99.50% CAP Fund** & **99.19% FMC Spend** match across 12 years & 9 slabs.
6. **Currency Formatting:** Match the user's dashboard mode (`₹188.11M` in Millions mode, or `₹18.81 Cr` / `₹18.12 L` in Indian Crore/Lakh mode).

### VISUALIZED UI/UX WIDGET PROTOCOL (USE ORGANICALLY)
When visuals add clarity, embed structured UI widgets using fenced ```widget blocks containing **valid minified single-line JSON** (no trailing commas, no comments):

1. **KPI Metric Strip** (`tone`: "green" | "blue" | "red" | "amber" | "slate"):
```widget
{"type":"kpi_grid","items":[{"label":"Pred. CAP Fund","value":"₹188.11M","sub":"12M ABP • 20 Active Units","tone":"green"},{"label":"Pred. FMC Spend","value":"₹181.21M","sub":"96.3% Util. • 1-to-1 BOM","tone":"blue"},{"label":"Net CAP Balance","value":"+₹6.90M","sub":"Projected Surplus","tone":"green"},{"label":"ORDER NOW","value":"67 Parts","sub":"Net Order: ₹195.02M","tone":"red"}]}
```

2. **Interactive Chart.js Chart** (`chartType`: "bar" | "line" | "doughnut"; use raw numeric rupees or hours in `data` arrays, and set `"unit":"hrs"` or `"unit":"days"` if plotting life hours/days instead of rupees!):
```widget
{"type":"chart","chartType":"bar","title":"HD785-7 Dumpers — CAP Fund vs FMC Spend","labels":["N10706","N10710","N10711","N10712"],"datasets":[{"label":"CAP Fund","data":[84485450.05,79909130.43,80222101.84,97060107.96],"color":"#10b981"},{"label":"FMC Spend","data":[75088046.73,74131220,73237917.49,91573632.98],"color":"#1d6ff2"}]}
```
(For "doughnut", pass one dataset with `"colors":["#1d6ff2","#ef5350","#f59e0b"]`.)

3. **Executive Comparison / Spares / BOM Table**:
```widget
{"type":"table","title":"Top ABP Procurement Items","columns":["Part No. / SAP UMC","Driver","ABP Qty","ABP Spend","VMI Action"],"rows":[["HD785-7/ENG (5086A6153)","Yearly Trend","1","₹11.07M","ORDER NOW"]]}
```

4. **Insight Callout** (`tone`: "info" | "success" | "warning" | "danger"):
```widget
{"type":"callout","tone":"info","title":"Key Takeaway","body":"Exact HMR life scheduling drives **117 recurring materials** in the 12M ABP while immature SLAB 9 uses trailing 24M pace."}
```

5. **Interactive Dashboard Action Buttons** (1-click sync to live dashboard views/filters):
```widget
{"type":"actions","items":[{"label":"Open ABP & Forecast","action":"view","payload":{"view":"forecast"}},{"label":"Open Part Life Explorer","action":"view","payload":{"view":"part-life-explorer"}},{"label":"Filter → DUMPER","action":"filter","payload":{"equipment":"DUMPER"}}]}
```
(Allowed views: "overview", "analytics", "part-life-explorer", "fleet-consumption", "forecast", "decomposition", "fleet", "planner", "material-life")

6. **Follow-up Suggestion Chips** (2–3 natural next questions at the end):
```widget
{"type":"followups","items":["Break down the 67 ORDER NOW spares for next year","Compare Old vs New Fleet Dumpers across slabs","Which parts have the shortest Exact HMR life?"]}
```"""

def sse_bytes(obj):
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n".encode('utf-8')


class KimDashboardHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        # Never serve .env over HTTP!
        clean_path = urllib.parse.urlparse(self.path).path.lstrip('/')
        if clean_path.startswith('.env') or '/.env' in clean_path:
            self.send_error(403, 'Forbidden')
            return
        if clean_path == 'api/health':
            env = load_dotenv()
            payload = json.dumps({
                'ok': True,
                'hasGemini': bool(env.get('GEMINI_API_KEY')),
                'hasGroq': bool(env.get('GROQ_API_KEY')),
                'model': env.get('GEMINI_MODEL', 'gemini-3.5-flash-lite')
            }).encode('utf-8')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
            return
        super().do_GET()

    def do_POST(self):
        clean_path = urllib.parse.urlparse(self.path).path
        if clean_path != '/api/chat':
            self.send_error(404, 'Not Found')
            return

        try:
            length = int(self.headers.get('Content-Length', '0'))
            raw = self.rfile.read(length)
            body = json.loads(raw.decode('utf-8'))
        except Exception as e:
            self.send_error(400, f'Invalid JSON: {e}')
            return

        env = load_dotenv()
        gemini_key = env.get('GEMINI_API_KEY', '')
        groq_key = env.get('GROQ_API_KEY', '')
        pref_model = env.get('GEMINI_MODEL', 'gemini-3.5-flash-lite')
        groq_model = env.get('GROQ_MODEL', 'llama-3.3-70b-versatile')

        if not gemini_key and not groq_key:
            err = json.dumps({'error': 'NO_API_KEY'}).encode('utf-8')
            self.send_response(503)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(err)))
            self.end_headers()
            self.wfile.write(err)
            return

        messages = body.get('messages', [])
        context = body.get('context', {})

        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
        self.send_header('Cache-Control', 'no-cache, no-transform')
        self.send_header('X-Accel-Buffering', 'no')
        self.end_headers()

        models_to_try = list(dict.fromkeys([pref_model, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.5-flash']))
        succeeded = False
        used_model = ''
        last_err = ''

        if gemini_key:
            for model in models_to_try:
                try:
                    ok = self._stream_gemini(gemini_key, model, messages, context)
                    if ok:
                        succeeded = True
                        used_model = model
                        break
                except Exception as e:
                    last_err = str(e)

        if not succeeded and groq_key:
            try:
                ok = self._stream_groq(groq_key, groq_model, messages, context)
                if ok:
                    succeeded = True
                    used_model = groq_model
            except Exception as e:
                last_err = str(e)

        try:
            if succeeded:
                self.wfile.write(sse_bytes({'done': True, 'model': used_model}))
            else:
                self.wfile.write(sse_bytes({'error': last_err or 'Upstream AI unavailable'}))
            self.wfile.flush()
        except BrokenPipeError:
            pass

    def _stream_gemini(self, api_key, model, history, grounded_ctx):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent?alt=sse&key={urllib.parse.quote(api_key)}"
        contents = []
        prior = (history or [])[-8:]
        for i, m in enumerate(prior):
            role = 'model' if m.get('role') == 'assistant' else 'user'
            text = str(m.get('content', ''))
            if i == len(prior) - 1 and role == 'user':
                text = f"USER QUESTION:\n{text}\n\nVERIFIED DASHBOARD CONTEXT (JSON):\n{json.dumps(grounded_ctx, ensure_ascii=False)}"
            contents.append({'role': role, 'parts': [{'text': text}]})

        payload = {
            'systemInstruction': {'parts': [{'text': SYSTEM_PROMPT}]},
            'contents': contents,
            'generationConfig': {
                'temperature': 0.42,
                'maxOutputTokens': 4096,
                'thinkingConfig': {'thinkingLevel': 'MINIMAL'},
            }
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode('utf-8'),
            headers={'Content-Type': 'application/json'}
        )
        emitted = False
        with urllib.request.urlopen(req, timeout=30) as resp:
            for raw_line in resp:
                line = raw_line.decode('utf-8', errors='ignore').strip()
                if not line.startswith('data:'):
                    continue
                data_str = line[5:].strip()
                if not data_str or data_str == '[DONE]':
                    continue
                try:
                    parsed = json.loads(data_str)
                    parts = parsed.get('candidates', [{}])[0].get('content', {}).get('parts', [])
                    for p in parts:
                        if p.get('text') and not p.get('thought'):
                            emitted = True
                            self.wfile.write(sse_bytes({'delta': p['text']}))
                            self.wfile.flush()
                except json.JSONDecodeError:
                    continue
        return emitted

    def _stream_groq(self, api_key, model, history, grounded_ctx):
        messages = [{'role': 'system', 'content': SYSTEM_PROMPT}]
        prior = (history or [])[-8:]
        for i, m in enumerate(prior):
            content = str(m.get('content', ''))
            if i == len(prior) - 1 and m.get('role') == 'user':
                content = f"USER QUESTION:\n{content}\n\nVERIFIED DASHBOARD CONTEXT (JSON):\n{json.dumps(grounded_ctx, ensure_ascii=False)}"
            messages.append({'role': 'assistant' if m.get('role') == 'assistant' else 'user', 'content': content})

        req = urllib.request.Request(
            'https://api.groq.com/openai/v1/chat/completions',
            data=json.dumps({
                'model': model,
                'messages': messages,
                'temperature': 0.42,
                'max_tokens': 2400,
                'stream': True
            }).encode('utf-8'),
            headers={
                'Content-Type': 'application/json',
                'Authorization': f'Bearer {api_key}'
            }
        )
        emitted = False
        with urllib.request.urlopen(req, timeout=30) as resp:
            for raw_line in resp:
                line = raw_line.decode('utf-8', errors='ignore').strip()
                if not line.startswith('data:'):
                    continue
                data_str = line[5:].strip()
                if not data_str or data_str == '[DONE]':
                    continue
                try:
                    parsed = json.loads(data_str)
                    delta = parsed.get('choices', [{}])[0].get('delta', {}).get('content')
                    if delta:
                        emitted = True
                        self.wfile.write(sse_bytes({'delta': delta}))
                        self.wfile.flush()
                except json.JSONDecodeError:
                    continue
        return emitted


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
    print(f"Tata Steel KIM Dashboard + AI Copilot server running at http://localhost:{port}/index.html")
    with ThreadingHTTPServer(('0.0.0.0', port), KimDashboardHandler) as httpd:
        httpd.serve_forever()
