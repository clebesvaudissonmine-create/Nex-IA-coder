export const sample: Record<string, string> = {
  'src/main.ts': "import { soma } from './utils';\n\n// TODO: adicionar testes\nconsole.log('2 + 3 =', soma(2, 3));\n",
  'src/utils.ts': 'export function soma(a: number, b: number): number {\n  return a + b;\n}\n',
  'README.md': '# Projeto de exemplo\n\nAbra os arquivos e converse com o agente.\n',
};
export const lang = (f: string) => ({ ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript', css: 'css', html: 'html', htm: 'html', md: 'markdown', json: 'json' } as Record<string, string>)[f.split('.').pop()!] ?? 'plaintext';
