# NEX CODE AI

[⬇️ Baixar APK v1.0](https://github.com/clebesvaudissonmine-create/Nex-IA-coder/actions/runs/48649687402) — abra a execução, baixe o artefato `nexcodeia-apk` e extraia `nexcodeia-1.0.apk`.

Editor com IA: `web/` (React + TypeScript + Monaco) e `server/` (Node + Express + TS).

## Rodar
```
cd server && npm i && cp .env.example .env && npm run dev   # http://localhost:8787
cd web && npm i && npm run dev                              # http://localhost:5173
```
As API Keys ficam só no servidor, criptografadas (AES-256-GCM) em `server/data/credentials.json`.

## APK (Android)
O app roda sozinho no celular: a chave da API (Anthropic, OpenAI ou Nemotron) é colada no painel ✦ e fica só no aparelho.
O APK é gerado pelo GitHub Actions. Use o botão acima para baixar o artefato desta versão.
Instalar: abra o `.apk` no celular e permita "instalar apps desconhecidos".
