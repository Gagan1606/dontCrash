const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

export class GeminiProvider {
  /** @param {{apiKey?: string, fetchImpl?: typeof fetch}} [options] */
  constructor({ apiKey = process.env.GEMINI_API_KEY, fetchImpl = fetch } = {}) {
    if (!apiKey) throw new Error('GEMINI_API_KEY is required to use the Gemini provider');
    this.apiKey = apiKey;
    this.fetchImpl = fetchImpl;
  }

  /** @param {import('../../model-port/model-provider.mjs').ModelRequest} request */
  async generate(request) {
    const evidence = request.evidence.map((item) => `SOURCE ${item.id}\n${item.title} — ${item.publisher}\n${item.url}\n${item.content}`).join('\n\n');
    const prompt = `Answer the user's question only from the supplied evidence. If it does not support an answer, say what cannot be verified. Return JSON with text and claims; every claim must include sourceIds from the evidence.\nQuestion: ${request.question}\nEvidence:\n${evidence}`;
    const response = await this.fetchImpl(ENDPOINT, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`Gemini request failed with status ${response.status}`);
    const payload = await response.json();
    const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error('Gemini returned an invalid structured answer'); }
    if (typeof parsed.text !== 'string' || !Array.isArray(parsed.claims)) throw new Error('Gemini returned an invalid structured answer');
    return parsed;
  }
}
