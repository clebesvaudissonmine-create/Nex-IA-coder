// Cada provedor: URL base configurável + adaptador de formato. Modelos vêm do usuário (sem lista inventada).
export type Msg = { role: 'user' | 'assistant'; content: string };
export type Req = { apiKey: string; baseUrl?: string; model: string; system?: string; messages: Msg[] };
type Adapter = { name: string; defaultBase: string; chat: (r: Req) => Promise<string> };
async function post(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const txt = await res.text();
  let j: any = {};
  try { j = JSON.parse(txt); } catch { /* corpo não-JSON (ex.: 404 em texto puro da NVIDIA) */ }
  if (!res.ok) throw new Error(j?.error?.message ?? j?.detail ?? j?.message ?? `HTTP ${res.status} ${txt.slice(0, 160)}`);
  return j;
}
const openaiLike = (name: string, defaultBase: string): Adapter => ({
  name, defaultBase,
  chat: async r => {
    const msgs = r.system ? [{ role: 'system', content: r.system }, ...r.messages] : r.messages;
    const base = (r.baseUrl || defaultBase).trim().replace(/\/+$/, '');
    const j = await post(`${base}/chat/completions`, { authorization: `Bearer ${r.apiKey.trim()}` }, { model: r.model.trim(), messages: msgs, stream: false });
    const m = j.choices?.[0]?.message;
    return m?.content || m?.reasoning_content || m?.reasoning || '';
  },
});
export const providers: Record<string, Adapter> = {
  openai: openaiLike('OpenAI', 'https://api.openai.com/v1'),
  nvidia: openaiLike('NVIDIA Nemotron', 'https://integrate.api.nvidia.com/v1'),
  custom: openaiLike('Compatível com OpenAI API', ''),
  anthropic: {
    name: 'Anthropic Claude', defaultBase: 'https://api.anthropic.com/v1',
    chat: async r => {
      const j = await post(`${r.baseUrl ?? 'https://api.anthropic.com/v1'}/messages`,
        { 'x-api-key': r.apiKey, 'anthropic-version': '2023-06-01' },
        { model: r.model, max_tokens: 4096, system: r.system, messages: r.messages });
      return j.content?.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('') ?? '';
    },
  },
  gemini: {
    name: 'Google Gemini', defaultBase: 'https://generativelanguage.googleapis.com/v1beta',
    chat: async r => {
      const j = await post(`${r.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta'}/models/${r.model}:generateContent`,
        { 'x-goog-api-key': r.apiKey },
        { systemInstruction: r.system ? { parts: [{ text: r.system }] } : undefined,
          contents: r.messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) });
      return j.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join('') ?? '';
    },
  },
};
