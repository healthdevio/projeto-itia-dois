# Backend — `chat-back`

API do Chat Omnia. Recebe mensagens, mantém conversas e sugestões no PostgreSQL,
aplica o prompt do tenant e chama o provider de IA (`echo` ou NVIDIA NIM).
Construída com NestJS, TypeScript e Drizzle ORM.

## Requisitos

- Node.js 26 — as imagens Docker usam `node:26-alpine` e o CI usa a mesma major.
- PostgreSQL 16 com `pgvector` (a stack usa `pgvector/pgvector:pg16`).

## Como rodar

```bash
npm install
# crie um .env na raiz desta pasta com as variáveis abaixo
npm run start:dev
```

O servidor escuta em `CORE_PORT` (padrão `3000`, vindo de `PORT` se aquele não
existir; a stack Docker define `80`). Para rodar localmente sem NVIDIA, use
`AI_PROVIDER=echo`.

### Variáveis de ambiente

| Variável                                           | Obrigatória  | Padrão                                  | Para que serve                                                 |
| -------------------------------------------------- | ------------ | --------------------------------------- | -------------------------------------------------------------- |
| `DATABASE_URL`                                     | sim          | —                                       | Conexão do Postgres (`postgresql://...`)                       |
| `CORE_PORT`                                        | não          | `3000`                                  | Porta HTTP do Nest                                             |
| `CORE_HOST`                                        | não          | `0.0.0.0`                               | Interface de escuta; use `127.0.0.1` para acesso somente local |
| `AI_PROVIDER`                                      | não          | `nvidia`                                | `nvidia`, `openai` ou `echo`                                   |
| `AI_PROVIDER_FALLBACKS`                            | não          | vazio                                   | Lista de fallbacks separados por vírgula (ex.: `openai`)       |
| `NVIDIA_API_KEY`                                   | com `nvidia` | —                                       | Chave da API da NVIDIA                                         |
| `NVIDIA_MODEL`                                     | não          | `nvidia/nemotron-3.5-lightning-30b-a3b` | Modelo usado                                                   |
| `NVIDIA_BASE_URL`                                  | não          | `https://integrate.api.nvidia.com/v1`   | Endpoint compatível com OpenAI                                 |
| `NVIDIA_TIMEOUT_MS`                                | não          | `300000`                                | Timeout por chamada ao provider                                |
| `NVIDIA_MAX_TOKENS`                                | não          | `400`                                   | Teto de tokens da resposta                                     |
| `NVIDIA_CONTEXT_WINDOW_TOKENS`                     | com NVIDIA   | sem padrão                              | Janela de contexto verificada para o endpoint/modelo           |
| `NVIDIA_MAX_INPUT_TOKENS`                          | com NVIDIA   | sem padrão                              | Limite verificado de entrada, incluindo overhead               |
| `NVIDIA_MAX_OUTPUT_TOKENS`                         | com NVIDIA   | sem padrão                              | Limite verificado de saída                                     |
| `NVIDIA_TOKEN_BUDGET_METHOD`                       | com NVIDIA   | sem padrão                              | Deve ser `utf8-bytes-plus-verified-template-overhead-v1`       |
| `NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS`             | com NVIDIA   | sem padrão                              | Overhead fixo medido/verificado do template                    |
| `NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS` | com NVIDIA   | sem padrão                              | Overhead medido/verificado por mensagem                        |
| `NVIDIA_REASONING_MODE`                            | com NVIDIA   | sem padrão                              | `enabled` ou `disabled`, conforme o endpoint                   |
| `NVIDIA_REASONING_BUDGET_TOKENS`                   | não          | `0`                                     | Reserva adicional quando reasoning estiver habilitado          |
| `AI_STREAM_IDLE_TIMEOUT_MS`                        | não          | `30000`                                 | Limite de inatividade entre leituras do stream                 |
| `AI_MAX_RESPONSE_CHARS`                            | não          | `1000000`                               | Limite do texto acumulado da resposta                          |
| `OPENAI_API_KEY`                                   | com `openai` | —                                       | Chave da API do provedor OpenAI-compatible                     |
| `OPENAI_MODEL`                                     | não          | `gpt-4o-mini`                           | Modelo usado no provedor OpenAI-compatible                     |
| `OPENAI_BASE_URL`                                  | não          | `https://api.openai.com/v1`             | Endpoint compatível com OpenAI                                 |
| `OPENAI_TIMEOUT_MS`                                | não          | `300000`                                | Timeout por chamada ao provedor OpenAI-compatible              |
| `OPENAI_MAX_TOKENS`                                | não          | `1024`                                  | Teto de tokens da resposta no provedor OpenAI-compatible       |
| `AI_IGNORE_CONFIG`                                 | não          | desligado                               | `1` ignora o `config` enviado pela interface                   |
| `AI_NO_SUGGESTIONS`                                | não          | desligado                               | `1` desliga a geração de sugestões                             |
| `HOST_CONTEXT_ENABLED`                             | não          | desligado                               | `1` carrega o contexto do Host em `/api/messages`              |
| `HOST_CONTEXT_TIMEOUT_MS`                          | não          | `5000`                                  | Deadline da chamada de contexto do Host                        |
| `HOST_CONTEXT_MAX_BYTES`                           | não          | `32768`                                 | Tamanho máximo da resposta de contexto                         |
| `HOST_CONTEXT_MAX_TOOLS`                           | não          | `50`                                    | Máximo de ferramentas no catálogo                              |
| `HOST_CONTEXT_MAX_PERMISSIONS`                     | não          | `100`                                   | Máximo de permissões no contexto e por ferramenta              |
| `HOST_CONTEXT_MAX_TOOL_NAME`                       | não          | `256`                                   | Tamanho máximo do nome de ferramenta                           |
| `HOST_CONTEXT_MAX_STRING`                          | não          | `4000`                                  | Tamanho máximo de textos livres                                |
| `CORS_ORIGINS`                                     | não          | vazio                                   | Origens permitidas, separadas por vírgula                      |
| `MIGRATIONS_FOLDER`                                | não          | `drizzle`                               | Pasta das migrations do Drizzle                                |
| `NODE_ENV`                                         | não          | —                                       | Ambiente de execução                                           |

O `.env` é git-ignored. Segredos ficam no ambiente (Portainer/stack), nunca no
código nem no bundle do frontend.

`HOST_CONTEXT_ENABLED=1` ativa a leitura do contexto do Host em
`/api/messages`. A integração vem desligada e, sem um adaptador real registrado
no `HostModule`, uma chamada habilitada falha explicitamente com
`host_unavailable` (HTTP 502) em vez de seguir com contexto vazio.

## Endpoints

| Método   | Rota                         | Autenticação | O que faz                                       |
| -------- | ---------------------------- | ------------ | ----------------------------------------------- |
| `GET`    | `/health`                    | pública      | Status agregado; 200 mesmo com banco fora       |
| `GET`    | `/health/ready`              | pública      | Readiness: 200 com banco up, 503 com banco down |
| `GET`    | `/health/live`               | pública      | Liveness: sempre 200                            |
| `GET`    | `/api/conversations/current` | pública      | Conversa atual com mensagens e estado           |
| `GET`    | `/api/conversations/active`  | pública      | Conversa ativa (cria se não existir)            |
| `POST`   | `/api/conversations/rotate`  | pública      | Encerra a ativa e abre uma nova                 |
| `POST`   | `/api/messages`              | pública      | Envia mensagem, chama a IA e devolve resposta   |
| `GET`    | `/api/suggestions`           | pública      | Sugestões ativas do usuário                     |
| `POST`   | `/api/suggestions`           | pública      | Substitui as sugestões ativas                   |
| `DELETE` | `/api/suggestions`           | pública      | Remove as sugestões ativas                      |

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
| `npm test`           | 279 testes com `node:test` via `tsx`                |
| `npm run test:e2e`   | 1 teste e2e com Vitest + supertest                  |
| `npm run format`     | Prettier em `src/` e `test/`                        |

O CI de backend roda `typecheck`, `lint`, `test` e `build`. Para checar os tipos
dos testes, use `npx tsc --noEmit -p tsconfig.test.json` (veja
[`docs/estrutura/testes.md`](../../docs/estrutura/testes.md)).

## Estrutura

```
src/
├── controllers/      rotas HTTP (health, conversations, messages, suggestions)
├── middleware/       identidade anônima temporária
├── models/           contratos e validações (chat, sugestões, tools, Host)
├── repositories/     acesso ao Postgres via Drizzle
├── services/ai/      providers, prompt, contexto e chamada ao modelo
├── services/tools/   validação, autorização e execução de ferramentas
└── db/               schema, client e migrations
```

## Documentação

- [`docs/backend/README.md`](../../docs/backend/README.md) — contrato da API por modelo.
- [`docs/backend/HostIntegration.md`](../../docs/backend/HostIntegration.md) — integração com o Sistema Host.
- [`docs/backend/refatoracao-hono-para-nest.md`](../../docs/backend/refatoracao-hono-para-nest.md) — migração de Hono para NestJS.
- [`docs/estrutura/testes.md`](../../docs/estrutura/testes.md) — suíte de testes.
- [`docs/ci_cd/`](../../docs/ci_cd/README.md) — pipeline de CI/CD.
