import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import JSZip from 'jszip';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Preferences } from '@capacitor/preferences';
import Editor, { BeforeMount, OnMount } from '@monaco-editor/react';
import type { LucideIcon } from 'lucide-react';
import {
  Navigation, Folder, Search, GitBranch, CircleUser, Settings, FlaskConical, History, Plus, Monitor,
  FilePlus, FolderPlus, Ellipsis, ArrowLeft, ArrowRight, Play, PanelRight, Code, ChevronUp, ChevronDown,
  ChevronLeft, ChevronRight, Sparkles, Command, KeyboardOff, ArrowRightToLine, Crosshair, FoldVertical,
  SlidersHorizontal, HardDrive, CircleSlash, FileText, FolderOpen, X, Upload, Download,
} from 'lucide-react';
import { PROVIDERS, Cfg, Msg, chat as aiChat, loadCfg, saveCfg, parseFiles, stripFiles, lastCodeBlock } from './ai';
import { sample, lang } from './files';

type View = 'projects' | 'files' | 'search' | 'git' | 'account' | 'settings' | 'lab' | 'history';
type Proj = { id: string; name: string; files: Record<string, string>; folders: string[]; updated: number };
type Node = { path: string; name: string; dir: boolean; depth: number };
// Mensagem do chat: blocos ```código``` viram caixa com Copiar e Inserir no editor.
function Bubble({ m, onInsert }: { m: Msg; onInsert: (code: string) => void }) {
  const parts = m.content.split(/(```[^\n]*\n[\s\S]*?\n?```)/g);
  const btn: CSSProperties = { background: 'transparent', color: '#c9ccd6', border: '1px solid #2b2e38', borderRadius: 6, padding: '2px 8px', fontSize: 12, cursor: 'pointer' };
  return (
    <div className={`m ${m.role}`} style={{ whiteSpace: 'pre-wrap' }}>
      {parts.map((p, i) => {
        const f = /^```([^\n]*)\n([\s\S]*?)\n?```$/.exec(p);
        if (!f) return <span key={i}>{p}</span>;
        const body = f[2];
        return (
          <div key={i} style={{ margin: '8px 0', border: '1px solid #2b2e38', borderRadius: 8, overflow: 'hidden' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 8px', background: '#14161c', fontSize: 12, color: '#8b90a0' }}>
              <span>{f[1].trim() || 'código'}</span><span style={{ flex: 1 }} />
              <button style={btn} onClick={() => navigator.clipboard?.writeText(body)}>Copiar</button>
              <button style={btn} onClick={() => onInsert(body)}>Inserir no editor</button>
            </div>
            <pre style={{ margin: 0, padding: 8, overflowX: 'auto', fontSize: 12, whiteSpace: 'pre' }}><code>{body}</code></pre>
          </div>
        );
      })}
    </div>
  );
}

type Dlg = { kind: 'file' | 'folder' | 'project' | 'delete'; path?: string } | null;

const RAIL: { id: View; label: string; icon: LucideIcon }[] = [
  { id: 'projects', label: 'Projetos', icon: Navigation },
  { id: 'files', label: 'Arquivos', icon: Folder },
  { id: 'search', label: 'Pesquisa', icon: Search },
  { id: 'git', label: 'Controle de versão', icon: GitBranch },
  { id: 'account', label: 'Conta', icon: CircleUser },
  { id: 'settings', label: 'Configurações', icon: Settings },
  { id: 'lab', label: 'Laboratório', icon: FlaskConical },
  { id: 'history', label: 'Histórico', icon: History },
];
const PANELS = ['Terminal', 'Problemas', 'Logs', 'Saída'] as const;
const LANG_NAME: Record<string, string> = { typescript: 'TypeScript', javascript: 'JavaScript', html: 'HTML', css: 'CSS', markdown: 'Markdown', json: 'JSON', plaintext: 'Texto' };

const ago = (t: number) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'Momentos atrás';
  if (s < 3600) return `${Math.floor(s / 60)} min atrás`;
  if (s < 86400) return `${Math.floor(s / 3600)} h atrás`;
  return `${Math.floor(s / 86400)} dias atrás`;
};

function flat(files: Record<string, string>, folders: string[], closed: Set<string>): Node[] {
  const dirs = new Set<string>(folders);
  for (const p of Object.keys(files)) { const s = p.split('/'); for (let i = 1; i < s.length; i++) dirs.add(s.slice(0, i).join('/')); }
  const out: Node[] = [];
  const walk = (prefix: string, depth: number) => {
    const pre = prefix ? prefix + '/' : '';
    const ds = [...dirs].filter(d => d.startsWith(pre) && !d.slice(pre.length).includes('/')).sort();
    const fs = Object.keys(files).filter(f => f.startsWith(pre) && !f.slice(pre.length).includes('/')).sort();
    for (const d of ds) { out.push({ path: d, name: d.slice(pre.length), dir: true, depth }); if (!closed.has(d)) walk(d, depth + 1); }
    for (const f of fs) out.push({ path: f, name: f.slice(pre.length), dir: false, depth });
  };
  walk('', 0);
  return out;
}

const FileIcon = ({ name, size = 18 }: { name: string; size?: number }) =>
  /\.(html?|xml)$/i.test(name) ? <Code size={size} className="ic-html" /> : <FileText size={size} className="ic-file" />;

export default function App() {
  const [projs, setProjs] = useState<Proj[]>([{ id: 'p1', name: 'exemplo', files: sample, folders: [], updated: Date.now() }]);
  const [pid, setPid] = useState('p1');
  const [view, setView] = useState<View>('projects');
  const [side, setSide] = useState(true);
  const [ptab, setPtab] = useState<'Recente' | 'Tudo' | 'Remoto'>('Recente');
  const [pq, setPq] = useState('');
  const [fq, setFq] = useState('');
  const [sq, setSq] = useState('');
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [tabs, setTabs] = useState<string[]>(['src/main.ts']);
  const [cur, setCur] = useState('src/main.ts');
  const [dlg, setDlg] = useState<Dlg>(null);
  const [dv, setDv] = useState('');
  const [menu, setMenu] = useState<string | null>(null);
  const [right, setRight] = useState<'chat' | 'preview' | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panel, setPanel] = useState<string>('Terminal');
  const [pos, setPos] = useState({ ln: 1, col: 1 });
  const [cfg, setCfg] = useState<Cfg>({ prov: 'anthropic', keys: {}, models: {} });
  const [key, setKey] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]); const [q, setQ] = useState('');
  const [auto, setAuto] = useState(false); const [busy, setBusy] = useState(false);
  const [pend, setPend] = useState<Record<string, string> | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const ed = useRef<any>(null);
  const zipRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const [toast, setToast] = useState('');
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const log = (t: string) => setLogs(l => [...l, `[${new Date().toLocaleTimeString()}] ${t}`]);

  const proj = projs.find(p => p.id === pid)!;
  const files = proj.files;
  const upd = (fn: (p: Proj) => Proj) => setProjs(ps => ps.map(p => (p.id === pid ? { ...fn(p), updated: Date.now() } : p)));

  useEffect(() => { loadCfg().then(setCfg); }, []);

  // Persistência: projetos, abas, chat e posição sobrevivem a sair/fechar o app.
  const STATE_KEY = 'nex.state';
  const loaded = useRef(false);
  useEffect(() => {
    Preferences.get({ key: STATE_KEY }).then(({ value }) => {
      try {
        if (value) {
          const s = JSON.parse(value);
          if (Array.isArray(s.projs) && s.projs.length) setProjs(s.projs);
          if (s.pid) setPid(s.pid);
          if (Array.isArray(s.tabs)) setTabs(s.tabs);
          if (typeof s.cur === 'string') setCur(s.cur);
          if (Array.isArray(s.msgs)) setMsgs(s.msgs);
        }
      } catch { /* estado corrompido: começa limpo */ }
      loaded.current = true;
    }).catch(() => { loaded.current = true; });
  }, []);
  useEffect(() => {
    if (!loaded.current) return;
    const t = setTimeout(() => {
      Preferences.set({ key: STATE_KEY, value: JSON.stringify({ projs, pid, tabs, cur, msgs }) }).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [projs, pid, tabs, cur, msgs]);
  // Ao ir para segundo plano, grava na hora (o Android pode matar o app depois).
  useEffect(() => {
    const flush = () => Preferences.set({ key: STATE_KEY, value: JSON.stringify({ projs, pid, tabs, cur, msgs }) }).catch(() => {});
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => { document.removeEventListener('visibilitychange', onHide); window.removeEventListener('pagehide', flush); };
  }, [projs, pid, tabs, cur, msgs]);
  const P = PROVIDERS.find(x => x.id === cfg.prov)!;
  const hasKey = !!cfg.keys[cfg.prov];
  const model = cfg.models[cfg.prov] ?? P.model;
  const change = (c: Cfg) => { setCfg(c); saveCfg(c); };

  // Grava arquivos vindos do agente (cria se não existir) e abre as abas.
  function applyFiles(list: Record<string, string>) {
    const names = Object.keys(list);
    if (!names.length) return;
    upd(p => ({ ...p, files: { ...p.files, ...list } }));
    setTabs(t => [...t, ...names.filter(n => !t.includes(n))]);
    setCur(names[names.length - 1]); setView('files');
    log(`Agente ${names.some(n => !(n in files)) ? 'criou/alterou' : 'alterou'}: ${names.join(', ')}`);
  }
  const open = (f: string) => { if (!tabs.includes(f)) setTabs([...tabs, f]); setCur(f); setView('files'); };
  const close = (f: string) => { const t = tabs.filter(x => x !== f); setTabs(t); if (cur === f) setCur(t.at(-1) ?? ''); };
  const openProject = (id: string) => { const p = projs.find(x => x.id === id)!; const first = Object.keys(p.files).sort()[0] ?? ''; setPid(id); setTabs(first ? [first] : []); setCur(first); setView('files'); setSide(true); };
  const step = (d: number) => { const i = tabs.indexOf(cur); const n = tabs[i + d]; if (n) setCur(n); };

  async function exportZip(p: Proj) {
    try {
      const z = new JSZip();
      p.folders.forEach(f => z.folder(f));
      Object.entries(p.files).forEach(([f, c]) => z.file(f, c));
      const name = `${p.name.replace(/[^\w.-]+/g, '_') || 'projeto'}.zip`;
      if (Capacitor.isNativePlatform()) {
        const data = await z.generateAsync({ type: 'base64' });
        const r = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
        await Share.share({ title: name, dialogTitle: 'Salvar .zip', url: r.uri });
      } else {
        const url = URL.createObjectURL(await z.generateAsync({ type: 'blob' }));
        const a = document.createElement('a'); a.href = url; a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000); say('Download iniciado');
      }
      log(`Exportado: ${name}`);
    } catch (e: any) {
      if (/cancel/i.test(e?.message ?? '')) return;
      say('Não consegui gerar o .zip'); log(`Erro ao exportar: ${e?.message ?? e}`);
    }
  }

  async function importZip(f: File) {
    setNote('');
    try {
      const z = await JSZip.loadAsync(f);
      const entries = Object.values(z.files).filter(e => !e.dir && !e.name.startsWith('__MACOSX/') && !/(^|\/)(node_modules|\.git)\//.test(e.name));
      const tops = new Set(entries.map(e => e.name.split('/')[0]));
      const strip = tops.size === 1 && entries.every(e => e.name.includes('/')) ? `${[...tops][0]}/` : '';
      const dec = new TextDecoder('utf-8', { fatal: true });
      const out: Record<string, string> = {}; let skipped = 0, total = 0;
      for (const e of entries) {
        const u8 = await e.async('uint8array');
        if (u8.length > 1_000_000 || total + u8.length > 8_000_000 || Object.keys(out).length >= 2000) { skipped++; continue; }
        let txt = ''; try { txt = dec.decode(u8); } catch { skipped++; continue; }
        if (txt.includes('\0')) { skipped++; continue; }
        total += u8.length; out[e.name.slice(strip.length)] = txt;
      }
      const names = Object.keys(out).sort();
      if (!names.length) { setNote('Nenhum arquivo de texto encontrado nesse .zip.'); return; }
      const id = `p${Date.now()}`, name = f.name.replace(/\.zip$/i, '') || 'importado';
      setProjs(ps => [{ id, name, files: out, folders: [], updated: Date.now() }, ...ps]);
      setPid(id); setTabs([names[0]]); setCur(names[0]); setClosed(new Set()); setView('files'); setSide(true);
      log(`Importado: ${name} (${names.length} arquivos${skipped ? `, ${skipped} ignorados: binários, grandes ou excedentes` : ''})`);
    } catch (e: any) { setNote('Não consegui ler esse arquivo. Escolha um .zip válido.'); log(`Erro ao importar: ${e?.message ?? e}`); }
  }

  function submitDlg() {
    const name = dv.trim().replace(/^\/+|\/+$/g, '');
    if (!dlg) return;
    if (dlg.kind === 'delete' && dlg.path) {
      const path = dlg.path;
      upd(p => ({ ...p, files: Object.fromEntries(Object.entries(p.files).filter(([f]) => f !== path && !f.startsWith(path + '/'))), folders: p.folders.filter(f => f !== path && !f.startsWith(path + '/')) }));
      const keep = tabs.filter(t => t !== path && !t.startsWith(path + '/')); setTabs(keep); if (!keep.includes(cur)) setCur(keep.at(-1) ?? '');
      log(`Excluído: ${path}`);
    } else if (name) {
      if (dlg.kind === 'project') {
        const id = `p${Date.now()}`; setProjs(ps => [{ id, name, files: {}, folders: [], updated: Date.now() }, ...ps]);
        setPid(id); setTabs([]); setCur(''); setView('files'); setSide(true); log(`Projeto criado: ${name}`);
      } else if (dlg.kind === 'file') {
        if (!(name in files)) { upd(p => ({ ...p, files: { ...p.files, [name]: '' } })); open(name); log(`Arquivo criado: ${name}`); }
      } else if (!proj.folders.includes(name)) { upd(p => ({ ...p, folders: [...p.folders, name] })); log(`Pasta criada: ${name}`); }
    }
    setDlg(null); setDv('');
  }
  const ask = (d: NonNullable<Dlg>) => { setDlg(d); setDv(''); setMenu(null); };

  function connect() {
    const k = key.trim();
    if (!k) return;
    change({ ...cfg, keys: { ...cfg.keys, [cfg.prov]: k } }); setKey(''); log(`Conectado: ${P.name}`);
  }
  async function send() {
    if (!q.trim() || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: q }]; setMsgs(next); setQ(''); setBusy(true); setPend(null);
    const sys = [
      'Você é o agente do NEX CODE AI. Você pode criar e alterar arquivos do projeto.',
      'Quando for criar ou alterar um arquivo, responda com o conteúdo COMPLETO dele neste formato, sem cercas de código:',
      '<<<ARQUIVO caminho/do/arquivo.ext>>>',
      '...conteúdo completo...',
      '<<<FIM>>>',
      'Fora desses blocos escreva só uma explicação curta.',
      `Arquivos do projeto:\n${Object.keys(files).join('\n') || '(vazio)'}`,
      cur ? `Arquivo aberto:\n${cur}\n${files[cur] ?? ''}` : '',
    ].filter(Boolean).join('\n');
    try {
      const r = await aiChat(cfg.prov, cfg.keys[cfg.prov] ?? '', model, next, sys);
      const switched = r.model !== model.trim();
      if (switched) { change({ ...cfg, models: { ...cfg.models, [cfg.prov]: r.model } }); log(`Modelo trocado automaticamente para ${r.model}`); }
      let found = parseFiles(r.text);
      let shown = stripFiles(r.text);
      // Sem marcação: se veio um bloco de código comum, ele vai para o arquivo aberto.
      if (!Object.keys(found).length && cur) {
        const b = lastCodeBlock(r.text);
        if (b) { found = { [cur]: b.body }; shown = r.text.replace(b.raw, `📄 ${cur}`); }
      }
      const head = switched ? `ℹ O modelo "${model.trim()}" não está liberado para sua chave (404). Usei "${r.model}" e deixei selecionado.\n\n` : '';
      setMsgs([...next, { role: 'assistant', content: head + shown }]);
      if (Object.keys(found).length) { if (auto) applyFiles(found); else setPend(found); }
    }
    catch (e: any) { setMsgs([...next, { role: 'assistant', content: `⚠ ${e.message}` }]); } finally { setBusy(false); }
  }

  const beforeMount: BeforeMount = m => m.editor.defineTheme('nex', {
    base: 'vs-dark', inherit: true, rules: [],
    colors: { 'editor.background': '#000000', 'editorLineNumber.foreground': '#5b6070', 'editorLineNumber.activeForeground': '#8b90a0', 'editor.lineHighlightBackground': '#00000000', 'editor.lineHighlightBorder': '#2b2e38' },
  });
  const onMount: OnMount = e => { ed.current = e; e.onDidChangeCursorPosition(ev => setPos({ ln: ev.position.lineNumber, col: ev.position.column })); };
  const act = (id: string, payload?: unknown) => { const e = ed.current; if (!e) return; e.focus(); e.trigger('toolbar', id, payload ?? null); };
  const run = () => {
    if (/\.html?$/i.test(cur)) { setRight('preview'); log(`Executando ${cur}`); }
    else log('Executar: por enquanto só arquivos HTML');
  };

  const nodes = useMemo(() => flat(files, proj.folders, closed), [files, proj.folders, closed]);
  const shown = fq ? Object.keys(files).filter(f => f.toLowerCase().includes(fq.toLowerCase())).sort().map(f => ({ path: f, name: f, dir: false, depth: 0 })) : nodes;
  const problems = Object.entries(files).flatMap(([f, v]) => v.split('\n').flatMap((l, i) => /TODO/.test(l) ? [`ⓘ TODO em ${f}:${i + 1}`] : []));
  const hits = sq.trim() ? Object.entries(files).flatMap(([f, v]) => v.split('\n').flatMap((l, i) => l.toLowerCase().includes(sq.toLowerCase()) ? [{ f, i: i + 1, l: l.trim() }] : [])) : [];
  const list = projs.filter(p => p.name.toLowerCase().includes(pq.toLowerCase())).sort((a, b) => b.updated - a.updated);
  const showSide = view === 'files' && side;
  const L = lang(cur);

  return (
    <div className="app" onClick={() => menu && setMenu(null)}>
      <nav className="rail">
        {RAIL.map(r => (
          <button key={r.id} title={r.label} className={view === r.id ? 'on' : ''}
            onClick={() => { if (r.id === 'files' && view === 'files') setSide(!side); else { setView(r.id); if (r.id === 'files') setSide(true); } }}>
            <r.icon size={22} strokeWidth={1.6} />
          </button>
        ))}
      </nav>

      {view === 'projects' && (
        <section className="page">
          <div className="page-head">
            <div><h1>Projetos</h1><p>Seus espaços de trabalho locais e remotos.</p></div>
            <div className="sp" />
            <button className="btn primary" onClick={() => ask({ kind: 'project' })}><Plus size={18} /> Novo Projeto</button>
            <button className="btn" onClick={() => zipRef.current?.click()}><Upload size={18} /> Importar .zip</button>
            <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importZip(f); }} />
            <button className="btn" onClick={() => log('Conectar à CLI: em breve')}><Monitor size={18} /> Conectar à CLI</button>
          </div>
          {note && <p className="note">{note}</p>}
          <label className="bigsearch"><Search size={20} /><input value={pq} onChange={e => setPq(e.target.value)} placeholder="Buscar um projeto…" /></label>
          <div className="ptabs2">{(['Recente', 'Tudo', 'Remoto'] as const).map(t => <button key={t} className={ptab === t ? 'on' : ''} onClick={() => setPtab(t)}>{t}</button>)}</div>
          {ptab === 'Remoto'
            ? <p className="empty">Nenhum projeto remoto.</p>
            : <>
              <div className="cap">{ptab === 'Recente' ? 'RECENTE' : 'TUDO'} <b>{list.length}</b></div>
              {list.map(p => (
                <div key={p.id} className="prow" onClick={() => openProject(p.id)}>
                  <span className="pic"><Folder size={20} strokeWidth={1.5} /></span>
                  <div className="pn"><b>{p.name}</b><small>Local</small></div>
                  <span className="ago">{ago(p.updated)}</span>
                  <button className="more" onClick={e => { e.stopPropagation(); setMenu(menu === `proj:${p.id}` ? null : `proj:${p.id}`); }}><Ellipsis size={20} /></button>
                  {menu === `proj:${p.id}` && <div className="menu" style={{ right: 4, top: 52 }} onClick={e => e.stopPropagation()}><button className="neutral" onClick={() => { setMenu(null); exportZip(p); }}><Download size={16} /> Baixar .zip</button></div>}
                </div>
              ))}
              {!list.length && <p className="empty">Nenhum projeto encontrado.</p>}
            </>}
        </section>
      )}

      {view === 'files' && showSide && (
        <aside className="side">
          <div className="side-head"><b>Arquivos</b><div className="sp" />
            <button title="Novo arquivo" onClick={() => ask({ kind: 'file' })}><FilePlus size={22} strokeWidth={1.5} /></button>
            <button title="Nova pasta" onClick={() => ask({ kind: 'folder' })}><FolderPlus size={22} strokeWidth={1.5} /></button>
            <button title="Mais" onClick={e => { e.stopPropagation(); setMenu(menu === 'side' ? null : 'side'); }}><Ellipsis size={22} /></button>
            {menu === 'side' && <div className="menu" style={{ right: 14, top: 46 }} onClick={e => e.stopPropagation()}><button className="neutral" onClick={() => { setMenu(null); exportZip(proj); }}><Download size={16} /> Baixar projeto (.zip)</button></div>}
          </div>
          <label className="search"><Search size={18} /><input value={fq} onChange={e => setFq(e.target.value)} placeholder="Encontrar um arquivo" /></label>
          <div className="proj-row"><span>{proj.name.toUpperCase()}</span><div className="sp" />
            <button title="Localizar arquivo aberto" onClick={() => { const parts = cur.split('/'); const n = new Set(closed); for (let i = 1; i < parts.length; i++) n.delete(parts.slice(0, i).join('/')); setClosed(n); }}><Crosshair size={18} /></button>
            <button title="Recolher pastas" onClick={() => setClosed(new Set(nodes.filter(n => n.dir).map(n => n.path)))}><FoldVertical size={18} /></button>
            <button title="Abrir tudo" onClick={() => setClosed(new Set())}><SlidersHorizontal size={18} /></button>
          </div>
          <div className="tree">
            {shown.map(n => (
              <div key={n.path} className={`frow ${n.path === cur ? 'on' : ''}`} style={{ paddingLeft: 12 + n.depth * 14 }}
                onClick={() => { if (n.dir) { const c = new Set(closed); c.has(n.path) ? c.delete(n.path) : c.add(n.path); setClosed(c); } else open(n.path); }}>
                {n.dir ? (closed.has(n.path) ? <Folder size={18} className="ic-dir" /> : <FolderOpen size={18} className="ic-dir" />) : <FileIcon name={n.name} />}
                <span className="fn">{n.name}</span>
                <button className="more" onClick={e => { e.stopPropagation(); setMenu(menu === n.path ? null : n.path); }}><Ellipsis size={20} /></button>
                {menu === n.path && <div className="menu" onClick={e => e.stopPropagation()}><button onClick={() => ask({ kind: 'delete', path: n.path })}>Excluir</button></div>}
              </div>
            ))}
            {!shown.length && <p className="empty">Nenhum arquivo. Use + para criar.</p>}
          </div>
          <div className="side-foot"><CircleSlash size={18} /> Sem controle de versão <div className="sp" /><span>Local</span></div>
        </aside>
      )}

      {view === 'search' && (
        <section className="page">
          <div className="page-head"><div><h1>Pesquisa</h1><p>Procura texto nos arquivos de “{proj.name}”.</p></div></div>
          <label className="bigsearch"><Search size={20} /><input value={sq} onChange={e => setSq(e.target.value)} placeholder="Buscar nos arquivos…" /></label>
          {hits.map((h, i) => <div key={i} className="hit" onClick={() => open(h.f)}><b>{h.f}:{h.i}</b><span>{h.l}</span></div>)}
          {sq.trim() && !hits.length && <p className="empty">Nada encontrado.</p>}
        </section>
      )}

      {view !== 'projects' && view !== 'files' && view !== 'search' && (
        <section className="page">
          <div className="page-head"><div><h1>{RAIL.find(r => r.id === view)?.label}</h1><p>Em breve.</p></div></div>
          {view === 'settings' && <p className="empty">Provedor, modelo e API Key ficam no painel do assistente (ícone ✦ na barra de baixo). A chave fica só neste aparelho.</p>}
        </section>
      )}

      {view === 'files' && (
        <main className="ed">
          <div className="top">
            <button onClick={() => step(-1)} disabled={tabs.indexOf(cur) <= 0}><ArrowLeft size={22} /></button>
            <button onClick={() => step(1)} disabled={tabs.indexOf(cur) < 0 || tabs.indexOf(cur) >= tabs.length - 1}><ArrowRight size={22} /></button>
            {cur && <span className="cn"><FileIcon name={cur} />{cur.split('/').pop()}</span>}
            <div className="sp" />
            <button title="Baixar .zip" onClick={() => exportZip(proj)}><Download size={22} /></button>
            <button title="Buscar no arquivo" onClick={() => act('actions.find')}><Search size={22} /></button>
            <button title="Executar" className="play" onClick={run}><Play size={22} fill="currentColor" /></button>
            <button title="Painel lateral" onClick={() => setRight(right ? null : 'chat')}><PanelRight size={22} /></button>
          </div>
          <div className="tabs">
            {tabs.map(t => <div key={t} className={`tab ${t === cur ? 'on' : ''}`} onClick={() => setCur(t)}><FileIcon name={t} size={16} />{t.split('/').pop()}<button onClick={e => { e.stopPropagation(); close(t); }}><X size={14} /></button></div>)}
            <div className="sp" /><button className="more"><Ellipsis size={20} /></button>
          </div>
          {cur
            ? <Editor theme="nex" beforeMount={beforeMount} onMount={onMount} path={`${pid}/${cur}`} language={L} value={files[cur] ?? ''}
                onChange={v => upd(p => ({ ...p, files: { ...p.files, [cur]: v ?? '' } }))}
                options={{ fontSize: 14, minimap: { enabled: false }, fontFamily: "ui-monospace, 'IBM Plex Mono', Menlo, monospace", scrollBeyondLastLine: false, tabSize: 2 }} />
            : <div className="blank">Abra ou crie um arquivo.</div>}
          {panelOpen && (
            <section className="panel">
              <div className="pt">{PANELS.map(p => <button key={p} className={p === panel ? 'on' : ''} onClick={() => setPanel(p)}>{p}</button>)}</div>
              <pre>{panel === 'Logs' ? logs.join('\n') : panel === 'Problemas' ? problems.join('\n') || 'Nenhum problema' : panel === 'Terminal' ? 'nex-demo $ (terminal real virá na etapa do agente)' : 'Sem saída'}</pre>
            </section>
          )}
          <div className="status">
            <span>Ln {pos.ln}, Col {pos.col}</span>
            <button onClick={() => setPanelOpen(!panelOpen)}>Painel</button>
            <div className="sp" />
            <span>Sp: 2</span><span>{LANG_NAME[L] ?? L}</span><span>LF</span><span>UTF-8</span>
          </div>
          <div className="keys" onMouseDown={e => e.preventDefault()}>
            <button title="Tab" onClick={() => act('type', { text: '  ' })}><ArrowRightToLine size={22} /></button>
            <button onClick={() => act('cursorUp')}><ChevronUp size={22} /></button>
            <button onClick={() => act('cursorDown')}><ChevronDown size={22} /></button>
            <button onClick={() => act('cursorLeft')}><ChevronLeft size={22} /></button>
            <button onClick={() => act('cursorRight')}><ChevronRight size={22} /></button>
            <button title="Assistente IA" onClick={() => setRight(right === 'chat' ? null : 'chat')}><Sparkles size={22} /></button>
            <button title="Comandos" onClick={() => act('editor.action.quickCommand')}><Command size={22} /></button>
            <button title="Fechar teclado" onClick={() => (document.activeElement as HTMLElement | null)?.blur()}><KeyboardOff size={22} /></button>
          </div>
        </main>
      )}

      {right === 'preview' && view === 'files' && (
        <aside className="rpanel">
          <div className="side-head"><b>Prévia</b><div className="sp" /><button onClick={() => setRight(null)}><X size={20} /></button></div>
          <iframe title="Prévia" sandbox="allow-scripts" srcDoc={files[cur] ?? ''} />
        </aside>
      )}
      {right === 'chat' && view === 'files' && (
        <aside className="rpanel">
          <div className="side-head"><b>Assistente</b><div className="sp" />
            <span className={`dot ${hasKey ? 'live' : ''}`}><i />{hasKey ? 'Conectado' : 'Sem chave'}</span>
            <button onClick={() => setRight(null)}><X size={20} /></button>
          </div>
          <div className="prov">
            <div className="chips">{PROVIDERS.map(p => <button key={p.id} className={p.id === cfg.prov ? 'on' : ''} onClick={() => change({ ...cfg, prov: p.id })}>{p.name}</button>)}</div>
            {hasKey
              ? <>
                <input value={model} onChange={e => change({ ...cfg, models: { ...cfg.models, [cfg.prov]: e.target.value } })} placeholder="Modelo" />
                <button onClick={() => { const k = { ...cfg.keys }; delete k[cfg.prov]; change({ ...cfg, keys: k }); }}>Trocar chave</button>
              </>
              : <>
                <input type="password" value={key} onChange={e => setKey(e.target.value)} onKeyDown={e => e.key === 'Enter' && connect()} placeholder={`Cole a API Key (${P.hint})`} autoComplete="off" />
                <button className="btn primary" onClick={connect} disabled={!key.trim()}>Conectar</button>
              </>}
          </div>
          <div className="msgs">{msgs.map((m, i) => <Bubble key={i} m={m} onInsert={code => { if (!cur) { log('Abra um arquivo antes de inserir o código'); return; } applyFiles({ [cur]: code }); }} />)}{busy && <div className="m assistant">…</div>}</div>
          {pend && <div className="msgs"><button className="btn primary" onClick={() => { applyFiles(pend); setPend(null); }}>Aplicar {Object.keys(pend).join(', ')} no projeto</button> <button className="btn" onClick={() => setPend(null)}>Descartar</button></div>}
          <div className="composer">
            <textarea value={q} onChange={e => setQ(e.target.value)} placeholder="Peça algo ao agente…" onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <label><input type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} /> Autopilot</label>
            <button className="btn primary" onClick={send} disabled={busy}>Enviar</button>
          </div>
        </aside>
      )}

      {toast && <div className="toast">{toast}</div>}

      {dlg && <div className="modal" onClick={e => e.target === e.currentTarget && setDlg(null)}><div className="box">
        {dlg.kind === 'delete'
          ? <><b>Excluir “{dlg.path}”?</b><p>Isso não pode ser desfeito.</p></>
          : <><b>{dlg.kind === 'project' ? 'Novo projeto' : dlg.kind === 'file' ? 'Novo arquivo' : 'Nova pasta'}</b>
            <input autoFocus value={dv} onChange={e => setDv(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitDlg()} placeholder={dlg.kind === 'project' ? 'Nome do projeto' : dlg.kind === 'file' ? 'ex.: index.html ou src/app.ts' : 'ex.: src'} /></>}
        <div className="row2"><button className="btn" onClick={() => setDlg(null)}>Cancelar</button><button className="btn primary" onClick={submitDlg}>{dlg.kind === 'delete' ? 'Excluir' : 'Criar'}</button></div>
      </div></div>}
    </div>
  );
}
