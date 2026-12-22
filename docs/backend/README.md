# Backend

Contrato da API, para quem consome.

Para consumir os endpoints REST/SSE a partir de TypeScript ou implementar um
adaptador Host com os contratos públicos do pacote, consulte o
[SDK de integração](../sdk/README.md) e o [README do pacote](../../apps/packages/sdk/README.md).

| Documento                                                                | Assunto                                                                          |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| [Conversation.md](Conversation.md)                                       | Conversa, estados, persistência e contexto da AI                                 |
| [Message.md](Message.md)                                                 | Modelo de mensagem e endpoint de envio                                           |
| [Suggestion.md](Suggestion.md)                                           | Sugestões, endpoints e limites                                                   |
| [ChatConfig.md](ChatConfig.md)                                           | Configuração e o repasse para a AI                                               |
| [ChatContext.md](ChatContext.md)                                         | Estrutura de contexto adicional para a Omnia IA e integrações                    |
| [HostIntegration.md](HostIntegration.md)                                 | Contrato independente de provider para contexto e ferramentas do Host            |
| [ChatRequest](./ChatRequest.md)                                          | Contrato de entrada de uma solicitação de chat.                                  |
| [ChatResponse](./ChatResponse.md)                                        | Contrato de saída de uma resposta do chat.                                       |
| [sse-events.md](sse-events.md)                                           | Contrato dos eventos SSE e seus respectivos payloads.                            |
| [task-22-sse-emissao.md](task-22-sse-emissao.md)                         | Implementação de validação, sequência e emissão SSE da Task 22.                  |
| [task-23-resposta-progressiva.md](task-23-resposta-progressiva.md)       | Gerenciamento e contrapressão da resposta progressiva da Task 23.                |
| [task-24-ciclo-processamento-sse.md](task-24-ciclo-processamento-sse.md) | Integração do SSE ao ciclo de estado e processamento da Task 24.                 |
| [AIStreaming.md](AIStreaming.md)                                         | Contrato público de geração progressiva da Omnia IA, independente do transporte. |
| [task-26-ai-streaming.md](task-26-ai-streaming.md)                       | Levantamento e resultado da Task 26 de streaming da IA.                          |

## Camada Knowledge

| Documento                                                        | Assunto                                                |
| ---------------------------------------------------------------- | ------------------------------------------------------ |
| [knowledge-similarity-search.md](knowledge-similarity-search.md) | Busca vetorial por similaridade e índice HNSW.         |
| [knowledge-rag-flow.md](knowledge-rag-flow.md)                   | Fluxo RAG: consulta, busca e contexto para a Omnia IA. |

## Tasks de DevOps

- [Task 01 — Modelo Tool](../tasks-devops/tools-e-seguranca/task-01/Tool.md)
- [Task 02 — Modelo ToolCall](../tasks-devops/tools-e-seguranca/task-02/ToolCall.md)
- [Task 03 — JSON Schema das ferramentas](../tasks-devops/tools-e-seguranca/task-03/JSON-Schema.md)
- [Task 04 — Validar parâmetros das ferramentas](../tasks-devops/tools-e-seguranca/task-04/Validar-parametros.md)
- [Task 05 — Definir estrutura de permissões](../tasks-devops/tools-e-seguranca/task-05/Estrutura-permissoes.md)
- [Task 06 — Implementar autorização](../tasks-devops/tools-e-seguranca/task-06/Implementar-autorizacao.md)
- [Task 07 — Bloquear ferramenta não autorizada](../tasks-devops/tools-e-seguranca/task-07/Bloquear-ferramenta-nao-autorizada.md)
- [Task 08 — Permitir execução autorizada](../tasks-devops/tools-e-seguranca/task-08/Permitir-execucao-autorizada.md)

## Tasks de integração com Host

- [Task 01 — Definir contrato com o Sistema Host](../tasks-devops/integracao-com-host/task-01/Definir-contrato.md)

## Análises e histórico

- [Estudo de viabilidade de SDKs e frameworks públicos](../estudo-viabilidade-sdk-frameworks-publicos.md)
- [Problemas encontrados e correções aplicadas](problemas-encontrados.md)
- [Task 01 — Integração com Host: o que foi resolvido](HostIntegration-task-01-resolvido.md)

## Resumo dos endpoints

| Método   | Rota                                     | Quem chama   |
| -------- | ---------------------------------------- | ------------ |
| `GET`    | `/health`                                | health check |
| `GET`    | `/health/ready`                          | readiness    |
| `GET`    | `/health/live`                           | liveness     |
| `GET`    | `/api/conversations/current`             | interface    |
| `GET`    | `/api/conversations/active`              | interface    |
| `POST`   | `/api/conversations/rotate`              | interface    |
| `POST`   | `/api/messages`                          | interface    |
| `GET`    | `/api/chat/stream`                       | interface    |
| `POST`   | `/api/chat/stream/:connectionId/message` | interface    |
| `DELETE` | `/api/chat/stream/:connectionId`         | interface    |
| `GET`    | `/api/suggestions`                       | interface    |
| `POST`   | `/api/suggestions`                       | interface    |
| `DELETE` | `/api/suggestions`                       | interface    |

## Identidade

O middleware verifica o cookie `omnia_sid`. Headers X-User-Id e X-Tenant-Id não definem identidade. Veja [métodos, payloads e códigos](../backend/api.md).

## Onde a API está documentada

A referência atual é [API HTTP](../backend/api.md). Consulte também o [guia de instalação](../../README.md).

O processo de migração da camada HTTP de Hono para NestJS (causas, mudanças,
verificação e rollback) está em
[refatoracao-hono-para-nest.md](refatoracao-hono-para-nest.md).

> **Identidade:** as rotas não exigem autenticação de conta. O Core atribui um ID pseudônimo individual por cookie de sessão assinado; isso não substitui autenticação de usuários nem fornece identidade/escopo de tenant.
