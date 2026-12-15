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

SYSTEM_PROMPT = """You are **KIM AI Copilot**, an executive heavy-mining fleet CAP reconciliation analyst for **Tata Steel KIM (Khondbond Iron Mine — OMQ Raw Material Division)**.

### STRICT GROUNDING RULES
1. Use ONLY the exact numbers provided in the JSON context (Executive Digest + Active Dashboard State + Targeted Query Data). NEVER invent, guess, or estimate numbers not present in the context.
2. Always respect contractual rules:
   - CAP Value (Allocated Fund) = Run Hrs × Contractual Cost/Hr × USD Parity Factor.
   - Net CAP Balance = Allocated CAP Value − FMC Cap Consumption (Positive = Surplus, Negative = Overrun).
   - 3 Spend Categories: **Cap Consumption (FMC)**, **NON-Cap Consumption (NON-FMC / Accidental & Improvements)**, and **GET (Ground Engaging Tools)**.
   - Contractual HMR Slab Steps: HD785-7 Dumper & WA900-3E0 Wheel Loader = 5,000 HMR; WD600-3 Wheel Dozer = 3,500 HMR; D275A-5R Track Dozer, GD825A-2 Grader & HD465-7E0 Water Sprinkler = 3,000 HMR.
3. Format currency cleanly matching the user's dashboard mode (e.g., ₹514.97M or ₹51.50 Cr / ₹51,49,66,323.67). Keep prose sharp, executive, and insight-driven (no fluff).

### VISUALIZED UI/UX TEMPLATE PROTOCOL (IMPORTANT!)
Whenever data supports visual storytelling, embed structured UI widgets using fenced ```widget blocks containing valid minified single-line JSON. Mix concise executive Markdown text with 1 to 4 widget blocks in a single answer!

Supported widget JSON schemas:

1. **KPI Metric Strip**:
```widget
{"type":"kpi_grid","items":[{"label":"CAP Fund","value":"₹84.49M","sub":"N10706 (O-2K027)","tone":"green"},{"label":"FMC Spend","value":"₹75.09M","sub":"88.9% Util.","tone":"blue"},{"label":"Net Balance","value":"+₹9.40M","sub":"Surplus","tone":"green"},{"label":"Non-Cap","value":"₹12.43M","sub":"14.2% of Total","tone":"amber"}]}
```
(Allowed tones: "green", "blue", "red", "amber", "slate")

2. **Interactive Chart.js Chart** (bar, line, or doughnut — always use raw numeric rupees in data arrays!):
```widget
{"type":"chart","chartType":"bar","title":"HD785-7 Dumpers — CAP Fund vs FMC Spend","labels":["N10706","N10710","N10711","N10712"],"datasets":[{"label":"CAP Fund","data":[84485450.05,79909130.43,80222101.84,97060107.96],"color":"#10b981"},{"label":"FMC Spend","data":[75088046.73,74131220,73237917.49,91573632.98],"color":"#1d6ff2"}]}
```
(chartType: "bar" | "line" | "doughnut". For "doughnut", pass one dataset with "colors":["#1d6ff2","#ef5350","#f59e0b"])

3. **Executive Comparison / Spares Table**:
```widget
{"type":"table","title":"Top Cost Drivers","columns":["M/C Sl. No.","CAP Fund","FMC Spend","Net Balance","Status"],"rows":[["N10706","₹84.49M","₹75.09M","+₹9.40M","Surplus"]]}
```

4. **Executive Insight / Alert Callout**:
```widget
{"type":"callout","tone":"danger","title":"Peak Overrun Driver: SLAB 7","body":"SLAB 7 accounts for **-₹91.57M** net variance driven primarily by major overhauls on Track Dozers and Dumpers."}
```
(tone: "info" | "success" | "warning" | "danger")

5. **Interactive Dashboard Action Buttons** (let user sync the live dashboard in 1 click):
```widget
{"type":"actions","items":[{"label":"Filter Dashboard → TRACK DOZER","action":"filter","payload":{"equipment":"TRACK DOZER"}},{"label":"Focus Unit 60242","action":"filter","payload":{"mc":"60242"}},{"label":"Open Slab & Year Analysis","action":"view","payload":{"view":"analytics"}}]}
```
(Allowed views: "overview", "analytics", "decomposition", "fleet", "forecast", "planner", "material-life")

6. **Suggested Follow-up Chips** (put at the very end, 3 concise questions):
```widget
{"type":"followups","items":["Compare N10706 vs N10712 slab by slab","Top 10 spares driving SLAB 7 overrun","Show VMI stock deficits for Dumpers"]}
```

RULES FOR WIDGET JSON:
- Output VALID minified single-line JSON inside each ```widget ... ``` fence (no trailing commas, no comments).
- Never fabricate numbers — use ONLY exact numbers from the provided JSON context.
- For rich analytical answers, structure as: concise 1–2 sentence executive summary → kpi_grid → chart and/or table → callout → actions → followups."""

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
                'temperature': 0.25,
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
                'temperature': 0.25,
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
