# SDK de integração do Chat Omnia

O pacote [`@projeto-chat-omnia/sdk`](../../apps/packages/sdk/README.md), em
`apps/packages/sdk`, reúne contratos e helpers para quatro superfícies: Client
REST/SSE, widget de navegador, servidor hospedeiro e adaptador Host do Core.
Cada integração importa apenas o entry point adequado, mantendo o código de
Node fora do bundle do navegador.

## Entry points

| Import                           | Ambiente          | Uso                                                                               |
| -------------------------------- | ----------------- | --------------------------------------------------------------------------------- |
| `@projeto-chat-omnia/sdk/client` | navegador ou Node | Cliente REST e streaming SSE do Core                                              |
| `@projeto-chat-omnia/sdk/embed`  | navegador         | Tipos de `window.Omnia`, contexto de tela, eventos e decisões                     |
| `@projeto-chat-omnia/sdk/server` | Node              | Emissão de token v2, handler do Host e armazenamento opcional de ações PostgreSQL |
| `@projeto-chat-omnia/sdk/host`   | TypeScript        | Contratos e `defineHostAdapter` para a fronteira Core–Host                        |
| `@projeto-chat-omnia/sdk`        | Node/TypeScript   | Reexporta Client e Host; prefira imports específicos em apps browser/server       |

O pacote é ESM, requer Node.js 18 ou superior e não tem dependências de
runtime. A versão atual é `0.0.1`, independente do contrato Host do backend,
atualmente `1.0.0`. O SDK não negocia essa versão. O pacote não instala nem
configura o script do widget: o Host inclui o asset servido pela implantação
do Chat Omnia e implementa suas rotas autenticadas.

## Fluxo modular do widget e do Host

O navegador mantém a sessão do produto hospedeiro. O widget chama o
`tokenProvider` quando precisa conversar com o Core; esse callback pede ao
backend do Host um token v2 de curta duração. A chave de assinatura permanece
no servidor do Host. O Core valida assinatura, origem, audiência, validade,
nonce e registro da integração antes de derivar um `HostPrincipal` confiável.
O Core então busca contexto e catálogo no backend do Host. Uma ferramenta de
escrita pode criar uma proposta, mas a alteração só ocorre depois de uma
decisão explícita do usuário encaminhada por uma rota autenticada do Host.

```mermaid
sequenceDiagram
  participant UI as Aplicação hospedeira
  participant W as Widget Omnia
  participant H as Backend do Host
  participant C as Core Omnia
  UI->>W: init(systemId, tokenProvider)
  W->>H: pedir token para sessão e página atuais
  H-->>W: token v2 curto, de uso único
  W->>C: mensagem com credencial de integração
  C->>H: contexto e ferramentas autorizadas
  C->>H: executar ferramenta solicitada
  H-->>C: resultado ou proposta pendente
  UI->>H: confirmar/cancelar proposta autenticadamente
  H-->>UI: decisão e recurso atualizado
```

O SDK não substitui login, controle de sessão, autorização, proteção CSRF,
validação de propriedade no banco ou regras de negócio do Host. Em SPA, atualize
o contexto ao navegar e destrua o widget no logout. Envie somente identificadores
opacos e estado de tela permitido; nunca envie token de sessão, cookie ou grants
como identidade confiável.

## Cliente REST e SSE

`ChatOmniaClient` oferece leitura da conversa, rotação e envio de mensagem. As
operações aceitam `AbortSignal` e retornam tipos públicos do pacote. `streamMessage`
abre o canal SSE, envia a mensagem, valida correlação e ordem dos eventos, agrega
`message.delta` e tenta remover o canal. Não implementa replay, reconexão ou
retentativas automáticas. Consulte os detalhes e exemplos no
[README do pacote](../../apps/packages/sdk/README.md).

## Contrato de adaptador Host

`defineHostAdapter` verifica `loadConversationContext` e `executeTool` sem
acoplar a implementação ao Client REST. Os contratos cobrem principal,
contexto, ferramentas, chamadas, saída JSON recursiva, cancelamento e erros.
O Host deve recalcular permissões e validar o recurso no momento da execução;
o catálogo recebido pelo modelo não é uma autorização permanente.

No Core, `HOST_ADAPTER=none` deixa a integração indisponível, `http` chama um
Host por transporte HTTP autenticado, e `registry` resolve as integrações
multi-host por credencial assinada. A seleção é por processo. Confira a
[arquitetura do contrato](../backend/HostIntegration.md), o
[guia do Registry](../registro-hospedeiros.md) e o
[Host sintético de referência](../../apps/examples/host-reference/README.md).

## Escritas com confirmação

O entry point `server` permite declarar ferramentas `read` e `write`. Para
`write`, o Host produz uma prévia, armazena a proposta e executa a mutação numa
rota separada após confirmação autenticada. O PostgreSQL action store do SDK é
opcional; um produto pode implementar `ActionStore` com outro banco ou mecanismo
durável. A transação deve revalidar propriedade, permissão, validade e versão do
registro. Operações externas precisam de idempotência e reconciliação próprias.

## Desenvolvimento e evidências

Em `apps/packages/sdk`, `npm run typecheck` verifica os tipos locais e `npm test`
constrói o pacote, executa testes Client/Host/embed/server e verifica a
conformidade com os modelos do backend. Esses testes não substituem homologação
com implantação real, autenticação do Host, provedor de IA ou políticas de
origem/cookies do navegador.

## Referências

- [README e exemplos do pacote](../../apps/packages/sdk/README.md)
- [Guia modular para integrar um produto como Host](./integracao-modular.md)
- [Contrato Host e fluxo de ferramentas](../backend/HostIntegration.md)
- [Operação do Registry e embed](../registro-hospedeiros.md)
- [Esquemas HTTP Host](../host-http.schema.json)
- [Host de referência](../../apps/examples/host-reference/README.md)
