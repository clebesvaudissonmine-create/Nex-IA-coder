import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
const FILE = 'data/credentials.json';
const key = () => {
  const k = process.env.MASTER_KEY ?? '';
  if (!/^[0-9a-f]{64}$/i.test(k)) throw new Error('MASTER_KEY inválida (64 hex)');
  return Buffer.from(k, 'hex');
};
type Rec = { iv: string; tag: string; data: string; baseUrl?: string };
const load = (): Record<string, Rec> => existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};
export function saveKey(provider: string, apiKey: string, baseUrl?: string) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(apiKey, 'utf8'), c.final()]);
  const all = load();
  all[provider] = { iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: data.toString('hex'), baseUrl };
  mkdirSync('data', { recursive: true }); writeFileSync(FILE, JSON.stringify(all, null, 2));
}
export function getKey(provider: string) {
  const r = load()[provider]; if (!r) return null;
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(r.iv, 'hex'));
  d.setAuthTag(Buffer.from(r.tag, 'hex'));
  return { apiKey: Buffer.concat([d.update(Buffer.from(r.data, 'hex')), d.final()]).toString('utf8'), baseUrl: r.baseUrl };
}
export const connected = () => Object.keys(load());
