export type Msg = { role: 'user' | 'assistant'; content: string };
async function j(url: string, body?: unknown) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const d = await r.json(); if (!r.ok) throw new Error(d.error ?? r.statusText); return d;
}
export const api = {
  providers: (): Promise<{ providers: { id: string; name: string }[]; connected: string[] }> => j('/api/providers'),
  connect: (provider: string, apiKey: string, baseUrl?: string) => j('/api/credentials', { provider, apiKey, baseUrl }),
  chat: (provider: string, model: string, messages: Msg[], context?: string): Promise<{ reply: string }> => j('/api/chat', { provider, model, messages, context }),
};
