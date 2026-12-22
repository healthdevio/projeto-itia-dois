# Backend — `chat-back`

API do Chat Omnia. Recebe mensagens, mantém conversas e sugestões no PostgreSQL,
aplica a orientação Global e chama o provider selecionado (echo, OpenAI ou NVIDIA).
Construída com NestJS, TypeScript e Drizzle ORM.

## Requisitos

- Node.js 26 — as imagens Docker usam `node:26-alpine` e o CI usa a mesma major.
- PostgreSQL 16 com `pgvector` (a stack usa `pgvector/pgvector:pg16`).

## Como rodar

Siga a [instalação da raiz](../../README.md) para criar o banco, migrar os dois schemas e publicar a Global. O Core usa `CORE_PORT`, depois `PORT`, depois 3000. Consulte [contratos e streaming](../../docs/backend/api.md).

### Variáveis de ambiente

A [referência central](../../docs/ambiente.md) inclui orçamento de contexto, CORS, sessões, adaptadores e inicialização de Knowledge.

## Endpoints

| Método   | Rota                                 | Autenticação      | O que faz                                     |
| -------- | ------------------------------------ | ----------------- | --------------------------------------------- |
| `GET`    | `/health`                            | pública           | Status agregado; 200 mesmo com banco fora     |
| `GET`    | `/health/ready`                      | pública           | Readiness do banco e configuração NVIDIA      |
| `GET`    | `/health/live`                       | pública           | Liveness: sempre 200                          |
| `GET`    | `/api/conversations/current`         | pública           | Conversa atual com mensagens e estado         |
| `GET`    | `/api/conversations/active`          | pública           | Conversa ativa (cria se não existir)          |
| `POST`   | `/api/conversations/rotate`          | pública           | Encerra a ativa e abre uma nova               |
| `POST`   | `/api/messages`                      | pública           | Envia mensagem, chama a IA e devolve resposta |
| `GET`    | `/api/suggestions`                   | pública           | Sugestões ativas do usuário                   |
| `POST`   | `/api/suggestions`                   | pública           | Adiciona sugestões à conversa ativa           |
| `DELETE` | `/api/suggestions`                   | pública           | Remove as sugestões ativas                    |
| `POST`   | `/api/knowledge/documents`           | Registry + membro | Envia PDF, DOCX ou TXT para release candidata |
| `GET`    | `/api/knowledge/documents`           | Registry + membro | Lista envios, documentos e versões do Host    |
| `GET`    | `/api/knowledge/documents/:id`       | Registry + membro | Consulta estado do upload                     |
| `POST`   | `/api/knowledge/documents/:id/retry` | Registry + membro | Reprocessa upload com falha                   |

As respostas usam o envelope `{ success: true, data }` ou
`{ success: false, error }`. O contrato completo, por modelo, está em
[`docs/backend/`](../../docs/backend/README.md).

## Identidade

As rotas `/api/*` não exigem autenticação de conta. O Core emite um ID pseudônimo
individual por cookie `omnia_sid` assinado e usa esse ID para separar conversas,
mensagens e sugestões. O cookie não autentica uma conta nem fornece identidade
ou escopo de tenant; não trate a sessão pseudônima como autorização de negócio.

## Banco e migrations

O schema fica em `src/db/schema.ts` e as migrations em `drizzle/`.

```bash
npm run db:generate  # gera a migration a partir do schema
npm run db:migrate   # aplica as migrations pendentes
npm run db:push      # empurra o schema direto (desenvolvimento)
npm run db:studio    # abre o Drizzle Studio
```

## Scripts

| Comando              | O que faz                                           |
| -------------------- | --------------------------------------------------- |
| `npm run start:dev`  | Nest em modo watch                                  |
| `npm run start`      | Nest sem watch                                      |
| `npm run start:prod` | Executa `dist/apps/chat-back/src/main.js`           |
| `npm run build`      | Compila com `tsconfig.build.json`                   |
| `npm run typecheck`  | `tsc --noEmit -p tsconfig.build.json` (só produção) |
| `npm run lint`       | Oxlint com análise de tipos em `src/` e `test/`     |
| `npm test`           | Testes com `node:test` via `tsx`                    |
| `npm run test:e2e`   | 1 teste e2e com Vitest + supertest                  |
| `npm run format`     | Prettier em `src/` e `test/`                        |

O CI de backend roda `typecheck`, `lint`, `test` e `build`. Para checar os tipos
dos testes, use `npx tsc --noEmit -p tsconfig.test.json` (veja
[`docs/estrutura/testes.md`](../../docs/estrutura/testes.md)).

## Estrutura

```
src/
├── controllers/      rotas HTTP (health, conversations, messages, suggestions)
├── middleware/       sessão pseudônima assinada
├── models/           contratos e validações (chat, sugestões, tools, Host)
├── repositories/     acesso ao Postgres via Drizzle
├── services/ai/      providers, prompt, contexto e chamada ao modelo
├── services/tools/   validação, autorização e execução de ferramentas
└── db/               schema, client e migrations
```

## Documentação

- [`docs/backend/README.md`](../../docs/backend/README.md) — contrato da API por modelo.
- [`docs/backend/HostIntegration.md`](../../docs/backend/HostIntegration.md) — integração com o Sistema Host.
- [`docs/backend/upload-knowledge-documents.md`](../../docs/backend/upload-knowledge-documents.md) — contratos, storage e processamento de documentos.
- [`docs/backend/refatoracao-hono-para-nest.md`](../../docs/backend/refatoracao-hono-para-nest.md) — migração de Hono para NestJS.
- [`docs/estrutura/testes.md`](../../docs/estrutura/testes.md) — suíte de testes.
- [`docs/ci_cd/`](../../docs/ci_cd/README.md) — pipeline de CI/CD.
