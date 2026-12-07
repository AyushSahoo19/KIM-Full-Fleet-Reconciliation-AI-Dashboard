// Vercel Fluid Compute Node.js Function — /api/health
export async function GET() {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY);
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  return new Response(
    JSON.stringify({
      ok: true,
      hasGemini,
      hasGroq,
      model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      },
    }
  );
}
