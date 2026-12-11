# MEI Control Pro

Gestão financeira para MEI. Next.js 14 (App Router), TypeScript, Prisma e PostgreSQL.

## Desenvolvimento

```bash
npm ci
npm run dev
```

As variáveis de ambiente necessárias ficam no `.env` local (nunca versionado).

## Testes

```bash
npm test
docker compose -f docker-compose.test.yml up -d --wait
export TEST_DATABASE_URL=postgresql://test:test@127.0.0.1:55440/livrocaixa_test
DATABASE_URL=$TEST_DATABASE_URL npx prisma migrate deploy
npm run test:integration
docker compose -f docker-compose.test.yml down -v
```

Sem `TEST_DATABASE_URL` os testes de integração são pulados. O banco de teste é descartável: nunca aponte para produção.

## Publicação

1. Se houver migração nova, fazer backup do banco e aplicar `prisma migrate deploy` **antes** de subir a imagem (o container não migra sozinho).
2. Construir a imagem com `--build-arg NEXT_PUBLIC_APP_URL=<endereço do app>`.
3. Enviar a imagem, trocar a tag no servidor e conferir que o container ficou `healthy`.

## Livro Caixa

Regras de cálculo, recorrências, backup e planos: [docs/livro-caixa-regras.md](docs/livro-caixa-regras.md).
