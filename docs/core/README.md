# Core

Contrato da API, para quem consome.

| Documento                          | Assunto                                                       |
| ---------------------------------- | ------------------------------------------------------------- |
| [Conversation.md](Conversation.md) | Conversa, estados, persistência e contexto da AI              |
| [Message.md](Message.md)           | Modelo de mensagem e endpoint de envio                        |
| [Suggestion.md](Suggestion.md)     | Sugestões, endpoints e limites                                |
| [ChatConfig.md](ChatConfig.md)     | Configuração e o repasse para a AI                            |
| [ChatContext.md](ChatContext.md)   | Estrutura de contexto adicional para a Omnia IA e integrações |

## Resumo dos endpoints

| Método   | Rota                         | Quem chama   |
| -------- | ---------------------------- | ------------ |
| `GET`    | `/health`                    | health check |
| `GET`    | `/api/conversations/current` | interface    |
| `GET`    | `/api/conversations/active`  | interface    |
| `POST`   | `/api/conversations/rotate`  | interface    |
| `POST`   | `/api/messages`              | interface    |
| `GET`    | `/api/suggestions`           | interface    |
| `POST`   | `/api/suggestions`           | interface    |
| `DELETE` | `/api/suggestions`           | interface    |

## Identidade

Todos os endpoints de conversa, mensagem e sugestão exigem uma sessão válida estabelecida pelo backend.

```bash
curl -H "Authorization: Bearer <identificador-da-sessao>" http://localhost:3001/api/conversations/current
```

Sem sessão válida, a resposta é `401`.

> O Core valida a sessão em cada requisição protegida e estabelece a identidade do usuário a partir da sessão. Configure as variáveis de ambiente da aplicação antes de usar endpoints protegidos. Headers de identidade enviados pelo cliente são ignorados; a identidade é sempre derivada da sessão validada pelo backend.

O tenant opcional vem da sessão, nunca de header controlado pelo cliente. Ele não concede acesso.

## Onde a API está documentada

O contrato completo está no `README.md` de `apps/chat-back`. Esta pasta tem a
especificação por modelo; o README tem o ponto de entrada prático.

O processo de migração da camada HTTP de Hono para NestJS (causas, mudanças,
verificação e rollback) está em
[refatoracao-hono-para-nest.md](refatoracao-hono-para-nest.md).
