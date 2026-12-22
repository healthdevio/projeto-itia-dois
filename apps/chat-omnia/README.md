# Interface do Chat Omnia

A tela do chat: botão flutuante, janela compacta, janela expandida, lista de
mensagens e sugestões. React com Vite, Tailwind e componentes do shadcn.

## Início rápido

```bash
npm install
npm run dev
```

Em <http://localhost:5173>. Para build de produção:

```bash
npm run build     # tsc -b && vite build
npm run preview   # serve o dist
```

A interface usa `VITE_API_BASE_URL` para selecionar o transporte REST/SSE. Em
desenvolvimento Vite, sem essa variável, usa `/api` relativo pelo proxy local
para `http://127.0.0.1:3000`; configure `VITE_DEV_API_TARGET` para outro
endereço. O mock pode ser selecionado explicitamente com
`VITE_CHAT_DATA_SOURCE=mock`. Na imagem Docker, `Dockerfile.web` define
`VITE_API_BASE_URL=.` durante o build. Os caminhos da API incluem `/api`, e o
Nginx em `apps/docker/nginx.conf` encaminha essas chamadas para o Core na mesma
origem.

## O que a tela tem

```
App
├── FloatingChatButton        abre e fecha o chat
├── MiniChat                  até 440 × 540 px no desktop, tela cheia no celular
└── ExpandedChat              tela cheia com histórico lateral no desktop
    ├── ChatHeader            título e botão de expandir
    ├── ChatStateView         greeting, streaming ou error
    ├── MessageList → MessageItem → MessageFeedback
    │                              avaliação visual de respostas da IA
    ├── SuggestionList        chips carregadas por REST, com recarga em erro
    ├── HistoryPanel          resumos de conversas anteriores
    └── ChatInput             campo e envio por Enter
```

`MiniChat` e `ExpandedChat` repetem a mesma montagem com tamanhos diferentes.
Não há componente de janela compartilhado entre os dois — a decisão de layout
está duplicada de propósito, para cada um poder ter as suas medidas.

## Estado da tela

Os estados da conversa vêm de `CONVERSATION_STATES`; `greeting` é apenas visual:

| Estado      | O que mostra                                |
| ----------- | ------------------------------------------- |
| `greeting`  | "Como posso ajudar?"                        |
| `idle`      | nada — só as mensagens                      |
| `streaming` | indicador de resposta em andamento          |
| `success`   | sem aviso adicional                         |
| `error`     | falha clara e ação manual de nova tentativa |

O `App.tsx` coordena abertura/fechamento, estado da conversa, carregamento,
envio e cancelamento. Ao enviar, cria a mensagem do usuário, muda para
`streaming`, cria uma linha para a resposta e acrescenta cada delta recebido.
Se a conexão falhar, o texto parcial permanece marcado como incompleto; a ação
"Tentar novamente" cria uma nova requisição e avisa sobre possível duplicidade.
Fechar o chat durante o envio cancela a requisição ativa.

## Transporte de dados

Sem URL, o Vite em desenvolvimento usa REST/SSE via proxy em `/` e o build usa mock. `VITE_CHAT_DATA_SOURCE=mock` força o mock mesmo com URL.
O datasource REST carrega conversa/histórico e sugestões, oferece envio REST
síncrono e streaming SSE, com validação de eventos, cancelamento e limpeza do
canal. O fluxo SSE abre `GET /api/chat/stream`, envia a mensagem após
`connection.opened` e fecha o canal ao terminar. `App.tsx` usa o transporte
streaming.

Para desenvolvimento com a API local, inicie o Core na porta 3000 e execute
`npm run dev`; o proxy do Vite encaminha `/api` preservando caminho e método.
Opcionalmente, defina `VITE_DEV_API_TARGET` para a origem do Core (sem `/api`)
ou `VITE_API_BASE_URL` para uma origem direta. Na imagem web, `.` indica
chamadas relativas à mesma origem; isso depende do proxy Nginx encaminhar
`/api` para o serviço Core. O datasource oferece consulta, adição e remoção de
sugestões (`GET`, `POST` e `DELETE /api/suggestions`); o `SuggestionList` usa
`GET /api/suggestions` e oferece recarga em erro. A lista vazia permanece
silenciosa. O histórico exibe até 20 conversas anteriores vindas de
`GET /api/conversations/current`; `HistoryItem` é informativo e não reabre
conversa encerrada, pois não há rota para buscar uma conversa por ID.

## Embed em outros sites

A interface pode ser incorporada via iframe. O loader `public/embed.js` injeta
um botão flutuante, carrega o CSS da casca externa `public/embed-widget.css`
(botão e moldura do iframe, espelhando o widget original) e abre a interface —
sem alterações visuais nos componentes internos — em um iframe sob demanda:

```html
<script
  src="https://chat.suaempresa.com/embed.js"
  data-position="bottom-right"
  data-theme="light"
  defer
></script>
```

`?embed=1` abre o chat e esconde o botão interno; ao fechar, o app envia
`{ type: 'omnia:close' }` para a página hospedeira. O Nginx bloqueia a incorporação até configurar
[`frame-ancestors`](../../docs/widget-seguranca.md), encaminha `/api` na mesma origem e ajusta o cookie de sessão
para `SameSite=None; Secure`, necessário para o iframe de outra origem. Detalhes,
atributos e cuidados de segurança em
[`docs/interface/embed.md`](../../docs/interface/embed.md).

## Comandos

| Comando             | O que faz                        |
| ------------------- | -------------------------------- |
| `npm run dev`       | Vite em modo desenvolvimento     |
| `npm run build`     | typecheck e build em `dist/`     |
| `npm run preview`   | serve o `dist/`                  |
| `npm run lint`      | ESLint                           |
| `npm run typecheck` | `tsc -b` e typecheck de `test/`  |
| `npm test`          | Testes Node.js do transporte SSE |

O `format` e o `format:check` desta pasta existem, mas quem manda é o da raiz:
ele cobre o repositório inteiro com um conjunto só de regras.

O CI executa `npm test` após o lint. Os testes usam `node:test` e o suporte
nativo de remoção de tipos do Node 26; não adicionam runner ao bundle. O build
de produção continua incluindo somente `src/` e `.storybook/`.

## Deploy

A interface vira a imagem `chat-web`, construída pelo `Dockerfile.web` e
publicada no registry da PW2C pelo `cd.yml`. O nginx que ela serve está em
`apps/docker/nginx.conf`, e faz proxy de `/api` para o Core na rede overlay do
Swarm.

A porta de entrada vem de `OMNIA_WEB_PORT` no `Environment variables` da stack,
com padrão `8080`.

A interface é o **único** serviço com porta publicada. O Core e o Postgres ficam
dentro da rede overlay, sem porta.

Detalhamento em [`docs/ci_cd/deploy.md`](../../docs/ci_cd/deploy.md).

## Documentação

| Documento                                                                                                                                                                   | Assunto                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| [estrutura_componentes.md](../../docs/interface/estrutura_componentes.md)                                                                                                   | Os componentes e o que cada um faz |
| [embed.md](../../docs/interface/embed.md)                                                                                                                                   | Incorporação via iframe            |
| [ExpandedChat.md](../../docs/interface/ExpandedChat.md)                                                                                                                     | A janela expandida                 |
| [MiniChat.md](../../docs/interface/MiniChat.md)                                                                                                                             | A janela compacta                  |
| [FloatingChatButton.md](../../docs/interface/FloatingChatButton.md)                                                                                                         | O botão que abre o chat            |
| [MessageList.md](../../docs/interface/MessageList.md), [MessageItem.md](../../docs/interface/MessageItem.md), [ChatInput.md](../../docs/interface/ChatInput.md)             | Mensagens, itens e envio           |
| [ChatStateView.md](../../docs/interface/ChatStateView.md), [LoadingIndicator.md](../../docs/interface/LoadingIndicator.md)                                                  | Os quatro estados e o carregamento |
| [SuggestionList.md](../../docs/interface/SuggestionList.md), [HistoryPanel.md](../../docs/interface/HistoryPanel.md), [HistoryItem.md](../../docs/interface/HistoryItem.md) | Sugestões e histórico              |
| [configuracao_ambiente.md](../../docs/interface/configuracao_ambiente.md)                                                                                                   | Configuração da interface          |

O contrato do backend está em [`docs/backend/`](../../docs/backend/README.md), e a
pipeline em [`docs/ci_cd/`](../../docs/ci_cd/README.md).
