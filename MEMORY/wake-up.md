# Wake-Up — MEI Control Pro

> Claude: leia este arquivo no início de cada sessão antes de qualquer ação.

**Última sessão:** 2026-12-09 13:16

**Último deploy:** 2026-12-07 ~22:20 — tag `20261207c-v1.5.10` (`producao/app`, rollback `20261207b-v1.5.9`): só `app/layout.tsx` (`themeColor` em `export const viewport`), commit `bf66d1c` no ramo **`fix/pwa-themecolor-20261207`**, em cima de `4e0d64e`. Build com `--build-arg NEXT_PUBLIC_APP_URL=https://app.sismeipro.com.br`.
**Deploy anterior:** 2026-12-07 — tag `20261207b-v1.5.9` (digest `sha256:43bbc1cf…`, `producao/app`). Rollback: `20261128b-v1.5.8`. Correções: plano pago vencido volta a free (3 dias de tolerância), estorno/chargeback rebaixa, exclusão LGPD anonimiza após 30 dias (`instrumentation.ts`, a cada 6 h), política de privacidade dez/2026, otimizador de imagens desligado (RCE do Next 14).
**Ramo de trabalho: `feat/livro-caixa`** (no GitHub, `1ac24c8`, 08/12): commit do Livro Caixa (`6b06e57`) + junção do `fix/pwa-themecolor-20261207` (1.5.9 + 1.5.10). Versão 1.5.10; verificado tsc 0, unit 115/115, integração 73/73, `next build` OK. A `main` continua em `6821c35` (1.5.8) e NÃO tem as correções — nunca buildar da `main`. Telas + menu em `31b5164`; `a6b6fa4`: erro da fonte do limite traz `details.field=limitSource`; `6ebaa84`: recorrências geram SÓ DAQUI PRA FRENTE (decisão 09/12: ao voltar ao Pro ou retomar de pausa não cria os meses do período; coluna `recurrences.skipped_through`, migration `20261208120000_recurrence_skipped_through`; só marca se o sistema passar pela recorrência sem Pro — agendar o `recurrences/run` diário no n8n na publicação); `e7e1abe`: `admin/users/create` trata e-mail repetido (409), normaliza e-mail e exige senha de 8+ (bug visto em produção 09/12: erro bruto do Prisma). Tudo no GitHub, ramo `feat/livro-caixa`; tsc 0, unit 115/115, integração 83/83; tema claro das 8 telas OK no navegador local. **Imagem 1.6.0 PREPARADA (09/12, NÃO publicada):** `rjsmarquesti/mei-control-pro:20261209a-v1.6.0` (id `27f73ec69e9f`, 300 MB), só no Docker local; sem push, sem deploy, sem migration em produção. Montada de cópia limpa do commit `e7e1abe` (sem CRLF) com a versão 1.6.0 aplicada só na cópia — o bump 1.6.0 foi commitado depois em `4e3c867` (`package.json`/lock, no GitHub; árvore do código idêntica à imagem). Build `--no-cache` com `--build-arg NEXT_PUBLIC_APP_URL=https://app.sismeipro.com.br`. Testada: `docker run` na porta 80 → healthy em 20 s; engine `openssl-3.0.x`; usuário `nextjs`; domínio gravado no `checkout/route.js` (AP-069); smoke: login/tela/API do Livro Caixa 200, dashboard e recorrências (coluna nova) 200, sem token 401, admin sem permissão 403, CSP/X-Frame presentes, logs sem erro. **PUBLICADO EM PRODUÇÃO 09/12/2026 (~21:50 UTC):** `rjsmarquesti/mei-control-pro:20261209a-v1.6.0` (digest `27f73ec6…fcf9791`) no `producao/app`; antes: dump `/root/backups/sismeidb_pre160_20261209.dump` na VPS1 (44 KB, 17 tabelas, SHA-256 `a23ff5e7…4902e`; cópia no cofre local `backups\sismei-db\`, hash igual); `prisma migrate deploy` aplicou `20261206120000_livro_caixa` + `20261208120000_recurrence_skipped_through` (feito por container `node:20-alpine` temporário na rede `easypanel-producao`, a imagem não traz o CLI do Prisma; o Docker da VPS1 tem login do Hub inválido → `docker --config` vazio para puxar imagem pública). Verificado: container novo healthy em ~15 s, `/api/livro-caixa/dashboard` 404→401, logs limpos, engine openssl-3.0.x, CSP/X-Frame ok, contagens do banco iguais (16 users, 3 transações). Rollback: imagem `20261207c-v1.5.10` (migrations aditivas, compatíveis). **n8n CONECTADO (09/12/2026, ~19:10 BRT):** `RECURRENCE_CRON_SECRET` (64 chars) criada em `producao/app` por script tRPC (`inspectService`→`updateEnv`, sem imprimir valores; 19→20 vars, originais intactas) + redeploy; antes 503, agora 401 sem/errado. n8n: credencial `httpHeaderAuth` "Sismei - x-cron-secret (recorrencias)" (id `oBXOEakos7Yws5uV`) + workflow ATIVO "MEI Control Pro - Recorrencias Livro Caixa (diario)" (id `DQcCC6JJvX1m4jrn`): cron `10 0 * * *` America/Sao_Paulo → `POST https://app.sismeipro.com.br/api/livro-caixa/recurrences/run`, 3 tentativas (60 s). Teste real às 19:10: execução 75715 `success`, resposta `{ok:true, created:0}` (tabela de recorrências vazia hoje). Segredo e backup do env (com valores!) no cofre local: `.cofre-local\recurrence-cron-secret-20261209.txt` e `.cofre-local\sismei-app-env-backup-20261209.txt`. Falta ver a 1ª execução agendada (10/12 00:10 BRT). **PENDENTE:** (a) FEITO (n8n conectado, ver abaixo); (b) login real/teste manual em produção; (c) merge do ramo `feat/livro-caixa` na `main` (NÃO feito — `main` ainda em 1.5.8). [Roteiro usado:] 1) dump do `sismei-db`; 2) `prisma migrate deploy` (2 migrations novas: `20261206120000_livro_caixa` e `20261208120000_recurrence_skipped_through`); 3) push da imagem; 4) trocar a imagem no `producao/app`; 5) conferir algo só da versão nova (`/api/livro-caixa/dashboard` 401 em vez de 404); 6) agendar `recurrences/run` diário no n8n com `RECURRENCE_CRON_SECRET` novo. Rollback: `20261207c-v1.5.10` (migrations aditivas são compatíveis). Lacunas: sem rota de anexos; quem rebaixou do Pro não vê as recorrências na UI; `authFetch` com refresh concorrente derruba sessão (pré-existente); erros de hidratação React #418/#423/#425 em telas antigas (pré-existente); lint não configurado (`npm run lint` abre assistente). Release será `1.6.0` com a migration `20261206120000_livro_caixa` aplicada ANTES da imagem.
**Build obrigatório:** `docker build --no-cache --build-arg NEXT_PUBLIC_APP_URL=https://app.sismeipro.com.br -t rjsmarquesti/mei-control-pro:<tag> .` Sem o parâmetro, o link de senha e o checkout saem sem domínio (AP-069; aconteceu em 07/12, 21:02–21:19).
**Regra:** conferir deploy por algo que só exista na versão nova, nunca só status 200; conferir também o código compilado (`grep` do domínio em `.next/server/app/api/checkout/route.js`).
**Falta o Rogério entrar com conta real** (pendente desde 28/11).
Pré-existente, não corrigido: erros React #425/#418/#423 (hidratação) no dashboard/receitas/despesas; service worker não é registrado.

---

## Estado Atual

### Arquitetura
- Monolito Next.js 14 (`^14.2.35`): frontend em `app/`, backend em 58 rotas `app/api/*`. Não existe backend separado.
- Banco: Postgres próprio (`producao/sismei-db`) via Prisma (`prisma/schema.prisma`, 15 models, migrations `init` e `add_trial_started_at`). Supabase foi removido por completo (stack `producao/supabase` destruído em 30/09/2026).
- Auth própria: bcryptjs + JWT de acesso (15 min) + refresh de 7 dias com `jti` revogável em `refresh_tokens`. Tokens no `localStorage` (`lib/session.ts`). Role admin conferida no banco a cada request (`lib/admin-auth.ts`).
- Isolamento multi-usuário: filtro explícito `userId` em toda rota de usuário (não há RLS).
- Rotas do n8n protegidas por header `x-n8n-secret`; webhook do Mercado Pago valida HMAC.
- Rate limit em memória no `middleware.ts` (instância única, aceito).

### O que está funcionando
- Planos: free (100 lançamentos/mês), basic, pro, premium, super_premium
- Módulos: dashboard, receitas/despesas, DAS, IRPF, relatórios avançados, CRM admin
- n8n workflows: mei-cadastro, mei-atendimento-whatsapp, mei-das-alerta, mei-lifecycle, relatórios mensais/anuais
- PWA instalável: manifest com `id`, ícones any/maskable e atalhos; `InstallPrompt` (Android `beforeinstallprompt`, iOS instrução manual, dispensa 14 dias) só aparece dentro do `/dashboard`, mobile (`lg:hidden`); landing (`/`) é HTML estático servido por `app/route.ts`
- WA `sismei` reconectada (verificado 21/06/2026) e backup automático diário (cron 02:00 UTC) — não reconfirmados desde então

### Em andamento
- Teste do PWA em Android real (Chrome): login → `/dashboard` → aviso "Instalar" → instalar → abrir pelo ícone → atalhos. Motivo: alternativa à Play Store (app nativo suspenso). Ainda NÃO testado no navegador/aparelho.

### Issues abertas (revisão de código 06/10/2026)
- 🟢 `notifications/register`, `leads` e `auth/login-notify` endurecidos (commit `d31a77b`, **deployado em 07/10/2026 na `v1.5.3`**, verificado em produção por sondas sem escrita; golden path no navegador ainda NÃO testado): register e login-notify exigem Bearer e usam os dados do dono do token (register só até 10 min após o cadastro); leads continua público mas força `status:'novo'` na criação, não altera status/notes de lead existente e valida e-mail/tamanhos; rate limit no `middleware.ts` (`/api/leads` 10/min, `/api/notifications/register` 5/min). `npm test` = 22 testes (`__tests__/`). `login/page.tsx` envia o token nas 2 chamadas. Efeito conhecido: cliente PWA antigo (JS em cache) leva 401 nessas 2 chamadas — só perde o aviso de WhatsApp.
- 🟡 MFA admin não existe na auth própria — **não ativar** `ADMIN_MFA_REQUIRED=true` (bloquearia todos os admins)
- 🟡 `Dockerfile` sem `prisma migrate deploy` no deploy (migrations são manuais, decisão consciente: imagem standalone não tem o CLI). `HEALTHCHECK` adicionado na v1.5.6 (wget em `/api/mei-config`).
- ✅ Sobras do Supabase removidas na v1.5.6 (`supabase/`, script de migração, `pg`, `services/api.ts`, `*.supabase.co`). Sobram: dep `axios` sem uso e chaves antigas em `.env.local`/`.env.production` (não verificado).
- 🟡 `/captacao` não avisa mais o admin: o fetch ao webhook n8n `mei-lead` (workflow inexistente) foi removido na v1.5.6. Para ter o aviso, criar workflow `mei-lead` e disparar do servidor em `app/api/leads/route.ts` (só para lead novo). CSP ainda libera `connect-src` do n8n (pode apertar depois).
- 🟡 Backup diário: cron de 02/06 era do Postgres do Supabase (destruído); NÃO verificado se cobre `producao/sismei-db`. SSH ao VPS1 negado da máquina local em 02/11.
- Bug histórico: build local precisa de `--build-arg NEXT_PUBLIC_APP_URL=https://app.sismeipro.com.br` explícito (Next.js inlina vars `NEXT_PUBLIC_*`)
- Bug histórico: editar package.json via PowerShell → usar `[System.IO.File]::WriteAllText` (evita BOM UTF-8)

---

## Contexto Crítico

- **Docker:** `rjsmarquesti/mei-control-pro:20261128b-v1.5.8` → EasyPanel: producao → app (trocar imagem em `set_app_source_image` + deploy). App escuta na porta **80** em produção. Rollback: `20261025a-v1.5.5`. **Nunca usar `easypanel.ps1 inspect` nem `mcp__easypanel__inspect_app` para ver a imagem — imprimem o env sem máscara; usar `list`/`env`.**
- **Banco:** `producao/sismei-db` (Postgres); `DATABASE_URL`, `JWT_SECRET` e `REFRESH_SECRET` são obrigatórios no env do `producao/app`
- **Evolution API:** instância `sismei` (NÃO alterar o nome)
- **Nome do produto:** MEI Control Pro (NUNCA "SisMEI" ou "Sismei")
- **Tags Docker:** formato `YYYYMMDD[letra]-v[semver]`, `--no-cache` obrigatório, passar `--build-arg` para vars `NEXT_PUBLIC_*`
- **PWA:** qualquer tag `<head>` nova (meta, PWA, analytics) precisa ir nos DOIS lugares: `app/layout.tsx` e `public/landingpage-sismei.html`
- **Prisma + Alpine:** `openssl` precisa estar instalado nos estágios `deps` e `runner` do Dockerfile (AP-042)
- **Git:** o código da migração Supabase→Prisma foi commitado só em 06/10/2026 (esteve 100% fora do git desde 30/09)

---

## Próximos Passos

Veja `MEMORY/inbox.md`.
