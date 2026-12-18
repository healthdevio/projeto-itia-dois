# Contrato HTTP do Core

Os exemplos com cookie usam o modo padrão. No [modo gateway](HostIntegration.md#gateway-autenticado), chamadas de chat sem credencial e identidade válidas recebem 401. O navegador usa a sessão do Host e acessa o proxy do próprio Host. Preserve `X-Request-Id` no GET e POST SSE e envie credenciais também no DELETE.

Escopo da revisão em 17/12/2026. Compare [controllers](../../apps/chat-back/src/controllers), [modelos Zod](../../apps/chat-back/src/models), [DTOs](../../apps/chat-back/src/openapi/api-docs.dto.ts) e `GET /api/docs-json`. Swagger UI em `/api/docs`. Treze operações em onze caminhos no documento gerado. A tabela indica os status declarados. Falhas de transporte, proxy e parsing podem ocorrer antes do controller.

| Método e caminho                             | HTTP                         | Dados                                                             |
| -------------------------------------------- | ---------------------------- | ----------------------------------------------------------------- |
| GET /health                                  | 200                          | Estado agregado ok ou degraded, banco, serviço e horário          |
| GET /health/live                             | 200                          | Processo vivo                                                     |
| GET /health/ready                            | 200, 503                     | Banco, chave e orçamento para NVIDIA. Sem consulta real ao modelo |
| GET /api/conversations/current               | 200, 500                     | Conversa atual e histórico da sessão                              |
| GET /api/conversations/active                | 200, 500                     | Obtém ou cria a ativa                                             |
| POST /api/conversations/rotate               | 201, 500                     | Rotação da ativa                                                  |
| GET /api/suggestions                         | 200, 500                     | Ativas                                                            |
| POST /api/suggestions                        | 201, 400, 500                | Adição validada                                                   |
| DELETE /api/suggestions                      | 200, 500                     | Limpeza da sessão                                                 |
| POST /api/messages                           | 200, 400, 403, 500, 502, 504 | ChatRequest → ChatResponse                                        |
| GET /api/chat/stream                         | 200                          | text/event-stream                                                 |
| POST /api/chat/stream/{connectionId}/message | 202, 400, 403, 404, 500      | ChatRequest → confirmação com connectionId e request_id           |
| DELETE /api/chat/stream/{connectionId}       | 200, 403, 404                | Encerra somente o canal da sessão                                 |

## Envio REST

Em Bash use `curl` e no Windows `curl.exe`. Guarde os cookies em arquivo privado temporário fora do repositório ou use o navegador. O exemplo de corpo pode ser usado em **Try it out** do Swagger com `Content-Type: application/json`. Gere IDs novos por envio.

```json
{
  "request_id": "r-demo-01",
  "message_id": "m-demo-01",
  "message": "Consulte o relatório disponível de identificador R-42 usando get_report.",
  "origin": "frontend"
}
```

Os quatro campos são strings obrigatórias não vazias. `date` e `metadata` são strings opcionais. `conversation_id` é aceito, mas o serviço resolve a ativa da sessão e não reabre histórico pelo ID. `config` aceita personalização de idioma, tom e extensão conforme [ChatConfig](../../apps/chat-back/src/models/chat-config.ts). `origin` é metadado do cliente, sem poder de autorização. O servidor normaliza controles em `request_id`.

No sucesso, leia `success` e `data`. Em mensagens, data contém `request_id`, `conversation_id`, `message_id`, `ai_response`, `state`, `suggestions` e `config`. Em falhas de aplicação, trate `success: false` e `error` sem depender do texto interno. 400 indica validação, 403 escopo, 404 canal ausente, 502 integração, 504 timeout e 500 erro interno. Códigos internos como `invalid_arguments` e `host_unavailable` não são um enum público de status HTTP.

```mermaid
sequenceDiagram
    participant C as Client
    participant B as Core
    participant D as PostgreSQL
    participant I as Omnia IA
    C->>B: POST /api/messages com cookie se disponível
    B->>B: Verificar ou criar sessão e validar JSON
    B->>D: Resolver conversa e orientação publicada
    B->>I: Processar turno com recursos autorizados
    I-->>B: Resultado
    B->>D: Persistir mensagens e estado
    B-->>C: HTTP 200 com data ou erro
```

O POST de sugestões aceita `{"text":"Ajuda"}` ou `{"suggestions":["Ajuda",{"text":"Contato"}]}`. Envie entre 1 e 8 itens com texto de até 500 caracteres. GET e POST devolvem `data.suggestions`. DELETE devolve a contagem em `data.deleted`.

## Streaming

```mermaid
sequenceDiagram
    participant W as Web ou SDK
    participant C as Core
    W->>C: GET /api/chat/stream
    C-->>W: connection.opened
    W->>C: POST com connectionId no caminho e cookie da abertura
    C-->>W: HTTP 202
    C-->>W: message.started
    loop Durante a geração
        C-->>W: message.delta
    end
    alt Sucesso
        C-->>W: message.completed
    else Erro de processamento
        C-->>W: message.error
    end
    W->>C: DELETE do canal ainda aberto
```

O POST é assíncrono. Trate eventos mesmo se chegarem antes da leitura do 202. `X-Request-Id` é opcional na abertura e exposto via CORS. `connection.opened` traz `connectionId` com prefixo sse- e `requestId` opcional. Esse identificador de abertura não substitui `request_id` do turno. `conversation.state` usa `conversationId` e `state`. `connection.closed` identifica o canal quando emitido.

Cada evento de mensagem usa `request_id`, `conversation_id` e `message_id`. Início indica streaming, delta contém texto incremental, conclusão traz estado, sugestões e configuração. Concatene os deltas em ordem. A conclusão não repete a resposta. Erro traz estado de erro e descrição segura. Interrupções de rede podem impedir a entrega do terminal.

```text
event: message.delta
data: {"request_id":"r-demo-01","conversation_id":"c-demo","message_id":"m-demo-01","delta":"Relatório"}

```

Use fetch com credenciais ou EventSource com withCredentials. Preserve o cookie no POST e no DELETE. Comentários keep-alive a cada 25 s. Sem IDs de evento ou replay por Last-Event-ID. Reconectar gera outro canal. Abortar ou fechar a conexão sinaliza cancelamento. Um DELETE após fechar pode receber 404. Evite reenvio automático. Consulte [limites](../ambiente.md) e [contrato Host](HostIntegration.md).
