# Decisions — MEI Control Pro

## 2026-05-01 — CORS via proxy Next.js
**Decisão:** Browser não acessa db.divulgabr.com.br diretamente — `lib/supabase.ts` usa `/api/proxy` no browser.
**Por quê:** Supabase self-hosted não tem CORS configurado para o domínio da app.
**Consequência:** Toda chamada Supabase do browser passa por `/api/proxy/[...path]`. Nunca chamar db.divulgabr.com.br direto do cliente.

## 2026-04-26 — Domínio sismei.com.br → sismeipro.com.br
**Decisão:** Migração completa de domínio.
**Consequência:** Nome do produto = "MEI Control Pro". Instância Evolution API = `sismei` (identificador técnico — não muda). Emails: suporte@sismeipro.com.br, comercial@sismeipro.com.br.

## 2026-04-27 — Admin API auth via Bearer token
**Decisão:** Todas rotas `/api/admin/*` protegidas com `requireAdmin()` + Bearer token.
**Consequência:** Páginas admin usam padrão `af` (adminFetch) com header `Authorization: Bearer ${token}`. Hook `useAdmin.ts` expõe o token.

## 2026-05-08 — Free tier: 20 → 100 lançamentos/mês
**Decisão:** Aumentar limite free de 20 para 100 lançamentos/mês.
**Por quê:** 20 era atingido em 2 semanas, causando frustração antes de criar hábito de uso. 100 permite uso real por meses no free.

## 2026-05-08 — Build local exige --build-arg para NEXT_PUBLIC_*
**Decisão:** Sempre usar `--build-arg NEXT_PUBLIC_APP_URL=https://app.sismeipro.com.br` no `docker build`.
**Por quê:** Next.js inlina vars `NEXT_PUBLIC_*` no bundle — sem o arg correto, a URL antiga (sismei.com.br) fica hardcoded no JS compilado, quebrando webhook e redirect do Mercado Pago.

## 2026-05-09 — PGRST_DB_SCHEMAS obrigatório
**Decisão:** Schema `sismei` DEVE estar em PGRST_DB_SCHEMAS no Supabase.
**Por quê:** Sem isso, PostgREST recusa todas as queries ao schema sismei. Sintoma sutil: role retorna 'user' por fallback do catch.
**Valor correto:** `PGRST_DB_SCHEMAS=public,storage,graphql_public,sismei`

## 2026-12-09 — Recorrências do Livro Caixa geram só daqui pra frente
**Decisão (Rogério):** ao voltar ao plano Pro, ou ao retomar uma recorrência pausada, os lançamentos do período sem direito/pausado NÃO são criados; a geração recomeça a partir de hoje (a ocorrência de hoje ainda entra na retomada).
**Como:** coluna opcional `recurrences.skipped_through` (migration `20261208120000_recurrence_skipped_through`). Sem Pro, `materializeRecurrences` marca `skipped_through = hoje` (nunca recua); ao retomar, a rota PATCH marca "ontem". A geração descarta datas ≤ marca.
**Limite conhecido:** a marca só é gravada se o sistema passar pela recorrência enquanto o cliente está sem Pro (abrir o Livro Caixa ou rodar `POST /api/livro-caixa/recurrences/run`). Por isso, na publicação, agendar o `run` diário no n8n (header `x-cron-secret`, `RECURRENCE_CRON_SECRET` ≥ 32 caracteres).
**Alternativa descartada:** criar os meses atrasados de uma vez como pendentes (comportamento antigo) — inflava pendências sem o cliente ter usado o recurso.

## 2026-12-09 — Livro Caixa MEI publicado (v1.6.0), migrations por container temporário
**Decisão (Rogério):** publicar a `20261209a-v1.6.0` (ramo `feat/livro-caixa`, commit `4e3c867`) depois de testar localmente; `main` NÃO recebe o merge ainda.
**Como:** dump do `sismei-db` → `prisma migrate deploy` (2 migrations aditivas) por container `node:20-alpine` temporário na rede `easypanel-producao` → push da tag → troca da imagem no `producao/app`. Procedimento completo em `feedback_deploy_sequence.md` (memória global).
**Por quê container temporário:** a imagem standalone não inclui o CLI do Prisma e o Dockerfile não executa migrate no start; migration antes da imagem mantém o rollback para `20261207c-v1.5.10` possível.
**Pendente:** tarefa diária `POST /api/livro-caixa/recurrences/run` no n8n com `RECURRENCE_CRON_SECRET` novo (exige `set_app_env` com bloco completo + redeploy); merge na `main`; teste logado em produção.

**Atualização 09/12 (noite):** n8n conectado — `RECURRENCE_CRON_SECRET` criada em `producao/app` e workflow diário (00:10 BRT) ativo, execução de teste OK (`{ok:true, created:0}`). Pendente só o merge na `main` e a 1ª execução agendada.
