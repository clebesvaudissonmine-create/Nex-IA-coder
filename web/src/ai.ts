import { Preferences } from '@capacitor/preferences';

export type Msg = { role: 'user' | 'assistant'; content: string };
export type Cfg = { prov: string; keys: Record<string, string>; models: Record<string, string> };

// URLs e formatos conforme a documentação oficial de cada provedor.
// Os modelos abaixo são só sugestões iniciais: o campo "Modelo" pode ser trocado a qualquer hora.
export const PROVIDERS = [
  { id: 'anthropic', name: 'Anthropic', base: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5', hint: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-6.2-sol', hint: 'sk-…' },
  { id: 'nvidia', name: 'Nemotron (NVIDIA)', base: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3-super-120b-a12b', hint: 'nvapi-…' },
] as const;

const K = 'nex.cfg';
const empty: Cfg = { prov: 'anthropic', keys: {}, models: {} };

export async function loadCfg(): Promise<Cfg> {
  try {
    const { value } = await Preferences.get({ key: K });
    return value ? { ...empty, ...JSON.parse(value) } : empty;
  } catch { return empty; }
}
export async function saveCfg(c: Cfg) {
  try { await Preferences.set({ key: K, value: JSON.stringify(c) }); } catch { /* sem armazenamento: segue só em memória */ }
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 120_000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const txt = await res.text();
    let j: any = {};
    try { j = JSON.parse(txt); } catch { /* resposta que não é JSON */ }
    if (!res.ok) throw new Error(j?.error?.message ?? j?.detail ?? j?.message ?? `HTTP ${res.status} ${txt.slice(0, 120)}`);
    return j;
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('Tempo esgotado (120 s)');
    throw e;
  } finally { clearTimeout(t); }
}

export async function chat(provId: string, apiKey: string, model: string, messages: Msg[], system: string): Promise<string> {
  const p = PROVIDERS.find(x => x.id === provId);
  if (!p) throw new Error('Provedor desconhecido');
  if (!apiKey) throw new Error('Cole a API Key primeiro');
  if (!model) throw new Error('Informe o modelo');
  if (p.id === 'anthropic') {
    const j = await post(`${p.base}/messages`,
      { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      { model, max_tokens: 4096, system, messages });
    return j.content?.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('') ?? '';
  }
  const j = await post(`${p.base}/chat/completions`, { authorization: `Bearer ${apiKey}` },
    { model, messages: [{ role: 'system', content: system }, ...messages] });
  return j.choices?.[0]?.message?.content ?? '';
}
