import 'dotenv/config';
import express from 'express';
import { providers } from './providers/index.js';
import { saveKey, getKey, connected } from './store.js';
const app = express(); app.use(express.json({ limit: '2mb' }));
app.get('/api/providers', (_q, s) => s.json({ providers: Object.entries(providers).map(([id, p]) => ({ id, name: p.name })), connected: connected() }));
app.post('/api/credentials', (q, s) => {
  const { provider, apiKey, baseUrl } = q.body ?? {};
  if (!providers[provider] || !apiKey) return s.status(400).json({ error: 'Provedor ou chave ausente' });
  try { saveKey(provider, apiKey, baseUrl || undefined); s.json({ ok: true }); } catch (e: any) { s.status(500).json({ error: e.message }); }
});
app.post('/api/chat', async (q, s) => {
  const { provider, model, messages, context } = q.body ?? {};
  const cred = getKey(provider), p = providers[provider];
  if (!p || !cred) return s.status(400).json({ error: 'Conecte o provedor primeiro' });
  if (!model) return s.status(400).json({ error: 'Informe o ID do modelo' });
  try {
    const reply = await p.chat({ ...cred, model, messages, system: `Você é o agente do NEX CODE AI.${context ? `\nArquivo aberto:\n${context}` : ''}` });
    s.json({ reply });
  } catch (e: any) { s.status(502).json({ error: e.message }); }
});
const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => console.log(`NEX server em http://localhost:${port}`));
