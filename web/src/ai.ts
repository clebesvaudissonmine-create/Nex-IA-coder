import { Preferences } from '@capacitor/preferences';

export type Msg = { role: 'user' | 'assistant'; content: string };
export type Cfg = { prov: string; keys: Record<string, string>; models: Record<string, string> };

// URLs e formatos conforme a documentação oficial de cada provedor.
// Os modelos abaixo são só sugestões iniciais: o campo "Modelo" pode ser trocado a qualquer hora.
export const PROVIDERS = [
  { id: 'anthropic', name: 'Anthropic', base: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5', hint: 'sk-ant-…' },
  { id: 'openai', name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-6.2-sol', hint: 'sk-…' },
  { id: 'nvidia', name: 'Nemotron (NVIDIA)', base: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3-ultra-550b-a55b', hint: 'nvapi-…' },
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

class HttpError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const clean = (u: string) => u.trim().replace(/\/+$/, '');

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 300_000);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    const txt = await res.text();
    let j: any = {};
    try { j = JSON.parse(txt); } catch { /* resposta que não é JSON (ex.: 404 em texto puro da NVIDIA) */ }
    if (!res.ok) throw new HttpError(res.status, j?.error?.message ?? j?.detail ?? j?.message ?? `HTTP ${res.status} ${txt.slice(0, 160)}`);
    return j;
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new Error('Tempo esgotado (300 s)');
    throw e;
  } finally { clearTimeout(t); }
}

// NVIDIA devolve 404 "Function ... Not found for account" quando a chave não tem acesso àquele modelo
// (ou 410 quando o modelo foi aposentado). Nesses casos tentamos outros modelos Nemotron liberados.
const NVIDIA_FALLBACKS = [
  'nvidia/nemotron-3-ultra-550b-a55b',
  'nvidia/nemotron-3-super-120b-a12b',
  'nvidia/nemotron-3-nano-30b-a3b',
  'nvidia/llama-3.3-nemotron-super-49b-v1.5',
];

async function liveModels(base: string): Promise<Set<string> | null> {
  try {
    const res = await fetch(`${base}/models`);
    if (!res.ok) return null;
    const j: any = await res.json();
    return new Set((j?.data ?? []).map((m: any) => m.id));
  } catch { return null; }
}

function openaiText(j: any): string {
  const m = j?.choices?.[0]?.message;
  return m?.content || m?.reasoning_content || m?.reasoning || '';
}

export type ChatResult = { text: string; model: string };

export async function chat(provId: string, apiKey: string, model: string, messages: Msg[], system: string): Promise<ChatResult> {
  const p = PROVIDERS.find(x => x.id === provId);
  if (!p) throw new Error('Provedor desconhecido');
  apiKey = apiKey.trim(); model = model.trim();
  if (!apiKey) throw new Error('Cole a API Key primeiro');
  if (!model) throw new Error('Informe o modelo');
  const base = clean(p.base);
  if (p.id === 'anthropic') {
    const j = await post(`${base}/messages`,
      { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      { model, max_tokens: 4096, system, messages });
    return { text: j.content?.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('') ?? '', model };
  }
  const call = async (m: string) => {
    const j = await post(`${base}/chat/completions`, { authorization: `Bearer ${apiKey}` },
      { model: m, messages: [{ role: 'system', content: system }, ...messages], stream: false });
    return { text: openaiText(j), model: m };
  };
  try { return await call(model); }
  catch (e: any) {
    if (p.id !== 'nvidia' || !(e instanceof HttpError) || (e.status !== 404 && e.status !== 410)) throw e;
    const live = await liveModels(base);
    const tries = NVIDIA_FALLBACKS.filter(m => m !== model && (!live || live.has(m))).slice(0, 4);
    for (const m of tries) {
      try { return await call(m); }
      catch (e2: any) { if (!(e2 instanceof HttpError) || (e2.status !== 404 && e2.status !== 410)) throw e2; }
    }
    throw new Error(`NVIDIA retornou ${e.status} para "${model}": a chave não tem acesso a esse modelo (ou ele foi aposentado). ` +
      `Em build.nvidia.com gere uma nova chave nvapi-… (confira "Public API Endpoints") ou digite outro modelo no campo "Modelo". ` +
      `Também tentei: ${tries.join(', ') || 'nenhum outro modelo disponível'}.`);
  }
}

// Blocos que o agente usa para criar/alterar arquivos:
// <<<ARQUIVO caminho/arquivo.ext>>> ...conteúdo completo... <<<FIM>>>
export const FILE_RE = /<<<ARQUIVO\s+([^\n>]+?)>>>[ \t]*\n?([\s\S]*?)\n?<<<FIM>>>/g;
export function parseFiles(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(FILE_RE)) {
    const body = m[2].replace(/^```[^\n]*\n/, '').replace(/\n```\s*$/, '');
    out[m[1].trim()] = body;
  }
  return out;
}
export const stripFiles = (text: string) => text.replace(FILE_RE, (_m, name) => `📄 ${name.trim()}`);

// Bloco de código comum (```lang ... ```): usa o último, que costuma ser a versão final.
const CODE_RE = /```[^\n]*\n([\s\S]*?)\n?```/g;
export function lastCodeBlock(text: string): { body: string; raw: string } | null {
  const all = [...text.matchAll(CODE_RE)];
  const m = all.at(-1);
  return m ? { body: m[1], raw: m[0] } : null;
}
