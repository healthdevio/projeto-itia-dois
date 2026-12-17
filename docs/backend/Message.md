# Message e envio ao Core

O modelo Message descreve a mensagem. Para enviar pela API, ChatRequest estende esse modelo com `request_id` obrigatório, `conversation_id` opcional e personalização opcional. Confira os [exemplos de envio](../backend/api.md).

| Campo      | Regra                                       |
| ---------- | ------------------------------------------- |
| message_id | Identificador obrigatório                   |
| message    | Texto obrigatório                           |
| date       | String opcional, preferencialmente ISO 8601 |
| metadata   | String opcional                             |
| origin     | Origem declarada pelo cliente, obrigatória  |

`Object: config` Configuração escolhida pela interface para este envio — idioma, tom e tamanho da resposta. Opcional; quando falta, o Backend completa com o default. Não é persistida: vale para esta mensagem. Ver [ChatConfig.md](./ChatConfig.md).

## Endpoint do Backend

### Localização

O endpoint para receber mensagens da interface está disponível em:

```
POST /api/messages
```

**URL completa:** `http://localhost:3000/api/messages`

### Identidade

O Core separa conversas e sugestões por sessão individual assinada (`omnia_sid`). A sessão não autentica contas nem identifica tenants.

### Request Body

O corpo da requisição deve conter o JSON no formato especificado acima, com `config` opcional.

**Exemplo de requisição:**

```json
{
  "request_id": "req-123",
  "message_id": "msg-123",
  "message": "Olá, como vai?",
  "date": "2026-09-18T10:30:00.000Z",
  "metadata": "info adicional",
  "origin": "frontend",
  "config": {
    "language": "pt-BR",
    "tone": "informal",
    "response_length": "short"
  }
}
```

### Response Codes

| Código | Descrição                                                                                                  |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| `200`  | Mensagem processada com sucesso                                                                            |
| `400`  | JSON inválido, campos obrigatórios faltando (request_id, message_id, message, origin) ou `config` inválido |
| `403`  | Escopo recusado                                                                                            |
| `500`  | Erro interno ao processar mensagem                                                                         |
| `502`  | Falha de integração                                                                                        |
| `504`  | Timeout                                                                                                    |

### Response Body (Sucesso - 200)

```json
{
  "success": true,
  "data": {
    "request_id": "req-123",
    "conversation_id": "conv-123",
    "message_id": "msg-123",
    "ai_response": "Olá! Como posso ajudar hoje?",
    "state": "success",
    "suggestions": [{ "suggestion_id": "sg-1", "text": "Ver meus detalhes" }],
    "config": {
      "language": "pt-BR",
      "tone": "informal",
      "response_length": "short"
    }
  }
}
```

`state` traz o estado da conversa depois do envio (`success`) — é o que tira
a interface do carregamento sem precisar reler a conversa. Em caso de falha
não há `data`: o `state` (`error`) é lido em `GET /api/conversations/current`.

`suggestions` traz as sugestões da conversa depois desta resposta, para a
interface não precisar de um `GET /api/suggestions` logo em seguida. Vem sempre
presente: são as que a AI devolveu com a resposta, ou as que já estavam lá
quando ela não devolveu nenhuma. Ver [Sugestão.md](./Suggestion.md).

`config` traz a configuração efetiva deste envio — a que foi repassada para a
AI, já com o que faltava preenchido pelo default do Backend. É o que permite à
tela mostrar o que vale sem guardar a configuração por conta própria. Ver
[ChatConfig.md](./ChatConfig.md).

### Response Body de erro

```json
{
  "success": false,
  "error": "Campos obrigatórios faltando: message_id, message, origin"
}
```

`config` inválido tem o seu próprio erro, que diz o campo e os valores aceitos:

```json
{
  "success": false,
  "error": "config.tone deve ser um de: formal, neutral, informal"
}
```

Nesse caso a mensagem **não** é gravada na conversa e a AI **não** é
chamada: a validação acontece antes de qualquer escrita.

Falhas de integração podem gerar 502 ou 504. A interface deve tratar o erro público sem assumir que contém a causa original. Consulte a [tabela de status](../backend/api.md).

## Integração com AI

### Como funciona

O fluxo em `apps/chat-back/src/services/message-processing/message-processing.service.ts` é compartilhado por REST e SSE. O Core valida a requisição, resolve sessão e conversa, carrega a orientação obrigatória e, se habilitado, o catálogo autorizado. O provider fica atrás da interface em `services/ai/provider.ts`. O registro seleciona echo, nvidia ou openai.

### Contrato com o provider da AI

A geração recebe mensagem, contexto e configuração. O contexto pode conter histórico limitado, orientação integral, resultados de Knowledge e resultados externos correlacionados. O planner opcional usa createToolCall e o Core controla a execução. Consulte [Host](../backend/HostIntegration.md) e [streaming](../backend/AIStreaming.md).

### Tempo de espera pelo modelo

Timeout total por chamada e inatividade entre leituras são controles diferentes. Veja [ambiente](../ambiente.md). O roteador não troca de provider após um delta entregue. Fechar o canal não desfaz operações anteriores.

### Sugestões na resposta

A AI pode anexar sugestões à resposta — as ações que o usuário poderia tomar
a seguir. O Backend as grava na conversa ativa de quem enviou e as devolve em
`data.suggestions`, para a interface renderizar as chips sem uma segunda chamada.

```json
{
  "success": true,
  "data": {
    "request_id": "req-123",
    "conversation_id": "conv-123",
    "message_id": "msg-123",
    "ai_response": "Você tem consulta amanhã às 14h.",
    "suggestions": [{ "suggestion_id": "sg-1", "text": "Reagendar" }]
  }
}
```

O campo é **opcional e a diferença importa**:

| O que a AI devolve              | O que o Backend faz com as sugestões da conversa |
| ------------------------------- | ------------------------------------------------ |
| `suggestions: [...]`            | Substitui pelas novas                            |
| `suggestions: []`               | Limpa                                            |
| campo `suggestions` **ausente** | **Preserva** as que já estavam                   |

Sugestão malformada é descartada sem derrubar a resposta: o texto da AI é o
que a interface precisa mostrar, e uma sugestão ruim é um detalhe a menos.

O modelo completo está em [Suggestion.md](./Suggestion.md).

### Contexto e a conversa

> **A conversa não é enviada para a AI.** Ela é estado interno do Backend, storeado no Postgres.
> O que chega ao provider da AI é a mensagem nova, o contexto — as mensagens anteriores e os ids das conversas passadas — e a configuração que a interface pediu. É o suficiente para a AI responder com consciência do diálogo.

Isso significa que a AI não guarda estado: todo o histórico é reconstruído pelo Backend a partir do Postgres no momento de cada envio.

O formato do `AIContext` está em [Conversation.md](./Conversation.md#aicontext).

### Configuração da conversa

A interface pode mandar `config` junto da mensagem, e o Backend o repassa no topo do payload, ao lado de `message` e `context`:

```json
{ "config": { "language": "pt-BR", "tone": "formal", "response_length": "detailed" } }
```

Ele fica **fora** do `context` porque não é estado da conversa: o `context` é o que o Backend leu do Postgres, e o `config` é o que a tela pediu agora. É um despacho, não um histórico — por isso não é storeado e não volta em `GET /api/conversations/current`.

O Backend valida o formato, preenche o que faltar com o default e repassa sem interpretar. Quem decide o que fazer com as etiquetas é o provider, e um provider que não conhece o campo pode ignorá-lo. O modelo completo está em [ChatConfig.md](./ChatConfig.md).

### Estados da conversa durante o envio

O Backend alterna o `state` da conversa conforme o resultado, para que a interface saiba o que renderizar:

| Momento                           | `state`     |
| --------------------------------- | ----------- |
| Antes do envio                    | `idle`      |
| Mensagem gravada, aguardando a AI | `streaming` |
| Resposta gravada                  | `success`   |
| Falha no envio                    | `error`     |

A máquina de estados completa está em [Conversation.md](./Conversation.md#conversationstate).

### Integração atual

Veja [REST e streaming](../backend/api.md) e [variáveis por provider](../ambiente.md).
