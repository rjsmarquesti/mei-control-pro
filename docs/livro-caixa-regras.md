# Livro Caixa MEI — regras de funcionamento

Descreve o que o código faz hoje (`lib/livro-caixa/*`). Ao mudar uma regra, atualize este arquivo e o teste correspondente.

O Livro Caixa é controle gerencial. Não substitui contador nem declaração oficial.

## Duas datas

| Campo | Significado | Usado em |
|---|---|---|
| `date` | quando o dinheiro entrou ou saiu | saldo de caixa |
| `competence` | mês a que o valor se refere (vazio = mês de `date`) | resultado e faturamento anual |

## Situação do lançamento

| Situação | Saldo de caixa | Resultado e faturamento anual |
|---|---|---|
| `completed` (pago/recebido) | entra | entra |
| `pending` | não entra; aparece como conta a pagar/receber | entra |
| `cancelled` | não entra | não entra |

## Saldo

- Saldo anterior = saldo inicial + entradas − saídas `completed` com `date` antes do período.
- Saldo final = saldo anterior + entradas − saídas `completed` do período.
- Lançamentos anteriores à data do saldo inicial são ignorados no saldo, porque já estão dentro dele.
- Contas pendentes consideram só os vencimentos dentro do período escolhido.

## Limite anual do MEI

- O valor é informado pelo usuário em **Empresa**, com a fonte consultada (obrigatória) e a data da consulta.
- Faturamento do ano = entradas `completed` + `pending`, por competência.
- Avisos: atenção a partir de 75%, crítico a partir de 90%, excedido acima de 100%.
- É acompanhamento informativo, não decisão fiscal.

## Recorrências (Pro+)

- Frequências: semanal, mensal e anual. Mensal e anual ancoram no dia inicial (31 vira o último dia do mês curto).
- Os lançamentos são criados como **pendentes**, até a data de hoje (fuso de São Paulo).
- A geração acontece ao abrir o Painel ou a tela de Recorrências e pela chamada diária `POST /api/livro-caixa/recurrences/run` (cabeçalho `x-cron-secret`, variável `RECURRENCE_CRON_SECRET`).
- Rodar de novo não duplica: há índice único por recorrência e data.
- Pausar e reativar não cria o período pausado. Perder o Pro também não: o período é marcado como pulado.
- Recorrência cancelada não volta; crie outra.
- Início aceito: até 5 anos atrás e 2 anos à frente. Máximo de 1000 ocorrências por geração.

## Backup e importação (Pro+)

- Formato JSON próprio, até 5 MB e 5000 lançamentos na importação. Há pré-visualização antes de gravar.
- Inclui lançamentos, categorias e perfil da empresa. **Não inclui recorrências, anexos nem o CNPJ** (o CNPJ pertence à conta).
- Não duplica: cada lançamento tem uma chave calculada de data, tipo, descrição, valor e número do documento.
- O perfil importado só é aplicado se o perfil atual estiver vazio.

## Planos

- Todos os planos: lançamentos, categorias, perfil da empresa, painel e relatórios na tela.
- Pro+: recorrências, exportação (PDF, CSV, XLSX), backup e importação.
- Plano gratuito: limite mensal de lançamentos (`FREE_MONTHLY_LIMIT` em `lib/livro-caixa/access.ts`).
- Plano pago vencido volta ao gratuito (`lib/effective-plan.ts`).

## Anexos de recibos

Não disponíveis. Existe só a validação de arquivo (`lib/livro-caixa/attachments.ts`) e a tabela no banco; faltam rota, tela, volume persistente e backup dos arquivos.

## Privacidade

- Cada consulta filtra pelo usuário do token.
- A exportação LGPD (`GET /api/lgpd/export`) inclui perfil da empresa, recorrências, categorias e todos os campos dos lançamentos.
- A exclusão LGPD apaga esses dados (`lib/lgpd-deletion.ts`).
