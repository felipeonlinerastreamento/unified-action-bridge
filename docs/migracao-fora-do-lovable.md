# Gestão Online fora do Lovable — guia técnico

Branch `migracao-supabase-proprio`. Nada daqui muda o funcionamento no Lovable: cada troca
usa uma variável de ambiente e, sem ela, o sistema segue como hoje.

## Destino
- Banco/login/arquivos: Supabase próprio `gestao-online` (ref `vxnjegqyrjpowgakzrsv`, sa-east-1, plano Pro).
- App: Fly.io, app `gestao-online`, região `gru` (São Paulo). `Dockerfile` + `fly.toml` na raiz.
- Build Node: `NITRO_PRESET=node-server bun run build` → `node .output/server/index.mjs`.
  A checagem automática está em `.github/workflows/build-fora-lovable.yml` (só nesta branch).

## Variáveis do servidor (fly secrets set …)
| Variável | Para quê |
|---|---|
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Banco próprio (a service role é segredo) |
| `ANTHROPIC_API_KEY` (+ opcionais `IA_MODELO_RAPIDO`, `IA_MODELO_FORTE`) | IA própria (`src/lib/ia.server.ts`) |
| `WEBHOOK_BASE_URL` | Endereço público para o webhook do Z-API (ex.: `https://gestao.onlinerastreamento.com.br`) |
| `SEU_INSTALADOR_API_BASE` | API do Seu Instalador quando ele sair do Lovable |
| `SEU_INSTALADOR_INTEGRATION_API_KEY`, `AUTENTIQUE_*`, `BOMCONTROLE_API_KEY` etc. | Os mesmos segredos de hoje, copiados do Lovable |

Build (`--build-arg`, vão para o navegador, não são segredos): `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PROJECT_ID`.

## Supabase › Authentication (configurar no painel do projeto novo)
- Sign up desligado (usuários só criados pelo admin), igual hoje.
- SMTP próprio (Resend ou Brevo) com remetente `noreply@onlinerastreamento.com.br`.
- Modelos de e-mail em português: `supabase/templates/*.html`
  (assuntos sugeridos: Redefinir sua senha · Você foi convidado para o Gestão Online ·
  Seu link de acesso · Confirme seu e-mail · Confirme a troca de e-mail · Código de confirmação).
- Site URL e Redirect URLs: endereço de teste do Fly e, na virada, `https://gestao.onlinerastreamento.com.br`.
- OAuth Server ligado (usado pelo conector MCP Financeiro), com a tela de consentimento em `/.lovable/oauth/consent`.

## Ainda dependente do Lovable (a fazer)
- Outlook (`src/lib/outlook.server.ts`) e Google Drive/Sheets (`google-drive.server.ts`,
  `chat-controle.functions.ts`) passam pelo connector-gateway do Lovable → app Microsoft Entra e conta de serviço Google.
- Lib MCP `@lovable.dev/mcp-js`: funciona no Node (o import de `cloudflare:workers` aponta para
  `src/lib/stubs/cloudflare-workers.ts` só no build Node). No build Node o plugin é configurado com
  `trustForwardedHost: false` (no Fly o Host já é o certo e o proxy não limpa X-Forwarded-Host); as rotas
  `src/routes/mcp.ts` e `[.well-known]/oauth-protected-resource.ts` são regeneradas pelo plugin, não editar à mão.
  No Supabase novo: Authentication › OAuth Server ligado, com a tela de autorização em `/.lovable/oauth/consent`.
- Rotas `src/routes/lovable/email/auth/*` deixam de ser usadas quando o SMTP próprio estiver ativo.

## Rotinas automáticas (pg_cron) — `supabase/virada/rotinas-cron.sql`
- 18 rotinas recriadas a partir do agendador do Lovable (backup de 01/12/2026), todas apontando para `:base`
  (na virada, `https://gestao.onlinerastreamento.com.br`, que passa a apontar para o Fly).
- Sem segredo no texto das rotinas: o CRON_SECRET vai para o Vault (`cron_secret`) e precisa ser o mesmo valor do
  secret `CRON_SECRET` do servidor; os tokens das demais (`fin_`, `contratos_`, `rh_`, `ge_cron_token`) já vieram no restore.
- Corrigido em relação ao Lovable: `sync-gsystem-equipamentos` não enviava o segredo (era recusada com 401 toda hora);
  `/hooks/refresh-tracking` aceitava qualquer `Bearer` e agora exige o CRON_SECRET. Por isso esta branch só deve ir
  para a `main` na virada (o cron atual do Lovable manda outro Bearer para o refresh-tracking).
- Testado num Postgres local com cron/vault/net simulados: cria as 18, pode rodar de novo sem duplicar, os 15 comandos HTTP executam.
- Rodar: `psql -v base=https://gestao.onlinerastreamento.com.br -v cron_secret=<CRON_SECRET> -f supabase/virada/rotinas-cron.sql`.
