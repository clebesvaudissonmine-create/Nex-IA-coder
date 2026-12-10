# NEX CODE AI

[⬇️ Baixar APK corrigido](https://github.com/clebesvaudissonmine-create/Nex-IA-coder/actions/runs/48639874588) — na página, baixe o artefato `nex-code-ai-apk`.

[⬇️ Baixar APK para Android](https://github.com/clebesvaudissonmine-create/Nex-IA-coder/releases/latest/download/app-debug.apk)

Editor com IA: `web/` (React + TypeScript + Monaco) e `server/` (Node + Express + TS).

## Rodar
```
cd server && npm i && cp .env.example .env && npm run dev   # http://localhost:8787
cd web && npm i && npm run dev                              # http://localhost:5173
```
As API Keys ficam só no servidor, criptografadas (AES-256-GCM) em `server/data/credentials.json`.

## APK (Android)
O app roda sozinho no celular: a chave da API (Anthropic, OpenAI ou Nemotron) é colada no painel ✦ e fica só no aparelho.
O APK é gerado pelo GitHub Actions e publicado em **Releases**. Use o botão acima para baixar a versão mais recente.
Instalar: abra o `.apk` no celular e permita "instalar apps desconhecidos".
