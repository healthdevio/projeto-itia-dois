# Front-end [13] — Documentar componentes no Storybook

**Status:** implementação e builds concluídos; conferência visual parcial
realizada no navegador. A inspeção completa de todas as stories, temas,
viewports e resultados a11y permanece pendente.

**Escopo:** `apps/chat-omnia` e documentação de interface em `docs/interface/`.
Nenhum arquivo de backend, Docker ou workflow foi alterado.

## 1. Objetivo

Permitir visualizar os principais componentes do Chat Omnia e seus estados sem
executar o fluxo integral da aplicação, fazer chamadas de rede ou depender de
backend, OIDC ou variáveis de ambiente.

## 2. Levantamento e compatibilidade

O app usa React 19.3, TypeScript 6, Vite 8 e Tailwind CSS 4 com
`@tailwindcss/vite`. O CSS global `src/index.css` define fonte Geist e tokens
claro/escuro. O alias `@/` aponta para `src/`. O CI e `apps/docker/Dockerfile.web`
usam Node 26; a validação local desta task usou Node 24.12.0.

Foi escolhida a versão estável **Storybook 11.0.1**, compatível com React, Vite
e Node usado localmente. A documentação oficial atual lista Node 22.12+ e Vite
5+ como requisitos relevantes. A configuração reaproveita o CSS/tokens e o
plugin Tailwind 4, com alias equivalente ao Vite do app. Referências:
[React + Vite](https://storybook.js.org/docs/get-started/frameworks/react-vite),
[requisitos do Storybook](https://storybook.js.org/docs/get-started/install) e
[telemetria](https://storybook.js.org/docs/configure/telemetry), consultados
em 03/12/2026.

Dependências diretas adicionadas somente em `apps/chat-omnia`:

| Pacote                         | Versão     |
| ------------------------------ | ---------- |
| `storybook`                    | 11.0.1     |
| `@storybook/react-vite`        | 11.0.1     |
| `@storybook/addon-docs`        | 11.0.1     |
| `@storybook/addon-a11y`        | 11.0.1     |
| Controles nativos do Storybook | Integrados |

O addon separado `@storybook/addon-controls` 9.0.8 foi removido após a
inspeção: ele não é compatível com o manager do Storybook 11 e impedia o
preview. Controles continuam disponíveis no sistema integrado do Storybook.
O addon de acessibilidade permanece habilitado com regras padrão. Não foram
instalados addons de testes, Chromatic, MSW ou `eslint-plugin-storybook`.

## 3. Configuração e organização

- `.storybook/main.ts` descobre stories e MDX, carrega docs/controls/a11y,
  define o alias `@/` e integra o Tailwind 4.
- `.storybook/preview.tsx` importa o CSS global, define `lang="pt-BR"`, seletor
  de tema claro/escuro e viewports de 320 px, celular, tablet, desktop, widget
  compacto e widget expandido.
- `storybook` roda na porta 6006 e escuta somente em `127.0.0.1`;
  `build-storybook` gera `storybook-static/`. A telemetria foi desativada.
- Stories CSF3 ficam ao lado dos componentes, usam hierarquia `Chat/...`,
  `tags: ['autodocs']`, args/argTypes tipados e descrição em pt-BR.
- Fixtures sintéticas estão centralizadas em
  `src/interface/fixtures/chatFixtures.ts`. Callbacks não executam ações de
  negócio e as stories não leem `.env` nem fazem requests.
- `tsconfig.app.json` inclui stories e `.storybook`; `tsconfig.node.json`
  inclui a configuração do Storybook. O ESLint existente passa sem ajustes.
- `.gitignore` ignora a saída estática e logs do Storybook; `.prettierignore`
  da raiz ignora `storybook-static`, e `apps/chat-omnia/.prettierignore`
  também exclui `dist/`, `storybook-static/` e dependências geradas do app.

## 4. Componentes e estados cobertos

| Grupo na barra lateral         | Cobertura                                                          |
| ------------------------------ | ------------------------------------------------------------------ |
| Introdução                     | Como executar, organização, tabela de estados e limites.           |
| Chat/Botão flutuante           | Fechado, aberto e foco visível.                                    |
| Chat/Painel compacto           | Saudação, conversa curta/longa, carregando e erro.                 |
| Chat/Painel expandido          | Saudação, conversa curta/longa, carregando e erro.                 |
| Chat/Cabeçalho                 | Compacto, expandido e erro ao iniciar conversa.                    |
| Chat/Campo de mensagem         | Vazio, texto, texto longo, envio e erro ilustrativo.               |
| Chat/Estados                   | Saudação, idle, streaming, success, error e comparação.            |
| Chat/Indicador de carregamento | Padrão e composição com movimento reduzido.                        |
| Chat/Mensagens/Item            | Usuário, Omnia, texto longo, caracteres especiais, quebras e data. |
| Chat/Mensagens/Lista           | Vazia, conversa curta e longa.                                     |
| Chat/Mensagens/Feedback        | Inicial, selecionado, enviando, enviado e falha.                   |
| Chat/Sugestões                 | Itens, carregando, vazia e erro.                                   |
| Chat/Histórico                 | Itens, vazio, carregando e erro.                                   |
| Chat/Histórico/Item            | Conversa com mensagens e sem mensagens.                            |

Todos os componentes listados foram encontrados implementados; não foram
identificados esboços de interface que retornem `null`. `App`, hooks e
transporte não têm stories porque são infraestrutura/orquestração do fluxo. O
transporte mock da Task 08 não é iniciado pelas stories; fixtures diretas
mantêm a visualização isolada.

`ChatInput` recebeu a prop opcional `initialValue` para demonstrar stories
preenchidas. Sem essa prop, seu comportamento anterior permanece. A story de
erro de validação compõe um alerta externo, pois `ChatInput` não possui prop de
erro no contrato atual; não se adicionou comportamento de validação ao
componente.

A revisão no navegador identificou que o seletor `state` dos painéis compacto
e expandido não alterava a composição porque os renders ignoravam os args.
As stories foram ajustadas para encaminhar `state`, `messages` e `suggestions`
ao preview. A revisão posterior confirmou no navegador que `streaming`, `error`
e `idle` alteram a apresentação. A correção passou typecheck, lint e
build-storybook.

### Mapeamento de estado frontend e backend

A fonte única frontend `CONVERSATION_STATES` em
`src/types/chat-contracts.ts` espelha `apps/chat-back/src/models/conversation-state.ts`
e os estados aceitos por `ChatResponse.state`.

| Backend     | Apresentação frontend                   | Observação                                                              |
| ----------- | --------------------------------------- | ----------------------------------------------------------------------- |
| `idle`      | `greeting` quando a conversa está vazia | `greeting` é apresentação; `ChatStateView` não exibe saída para `idle`. |
| `streaming` | `streaming`                             | Indicador decorativo com texto acessível em `role="status"`.            |
| `success`   | `success`                               | Sem conteúdo de status próprio; a resposta entra no log.                |
| `error`     | `error`                                 | Texto de erro em `role="alert"`.                                        |
| —           | `thinking`                              | Não existe no contrato; não foi inventado.                              |

`loading`, `ready` e `error` de sugestões/histórico são estados locais de
carregamento, independentes da conversa.

## 5. Acessibilidade e segurança

Autodocs descreve função, props e observações de acessibilidade conforme o
código: nomes e roles, teclado nativo, foco, log/status/alerta e estados
expandidos. O addon a11y está configurado sem desativar regras.

### Achados da revisão no navegador

Foi encontrada a violação `aria-valid-attr-value` porque controles declaravam
`aria-controls` com IDs sem elemento correspondente no DOM da story. O painel
expandido mostrou o problema no botão “Minimizar chat” durante `streaming`.
Também faltavam alvos nos previews do launcher e do cabeçalho. As stories foram
corrigidas com wrappers que fornecem os IDs referenciados: `mini-story-panel`,
`expanded-story-panel`, `chat-story` e `chat-header-story-panel`.

A revisão confirmou no navegador que os controles dos painéis alteram o estado:
`streaming` mostra “Omnia está respondendo”, `error` mostra o alerta de falha e
`idle` remove os avisos transitórios. A correção foi recompilada. **O scan a11y
final após as correções não foi confirmado**, então não se declara que o
catálogo ficou sem violações.

Nesta continuação, o Storybook foi iniciado e aberto no navegador integrado.
O catálogo carregou após a remoção do addon separado `@storybook/addon-controls`,
que era incompatível com o manager do Storybook 11 e impedia o preview.

O app também foi iniciado em `http://127.0.0.1:5173`, e o Storybook em
`http://127.0.0.1:6006`.

Inspeção parcial reportada pela revisão do VS Code:

- a página de Introdução renderiza corretamente e agora apresenta a tabela de
  estados em HTML;
- a story compacta `VazioESaudacao` renderiza dialog, log, histórico, sugestões
  e campo de mensagem;
- stories representativas de painel compacto/expandido, campo, feedback,
  mensagens e indicador de carregamento abriram; a story do launcher com foco
  visível também foi aberta;
- foram vistos estados de conversa, feedback e histórico no painel compacto;
- não houve erro de preview nem erro de console no último check reportado;
- não foi observada rolagem horizontal no documento nessa verificação;
- o zoom emulado a 200% não produziu rolagem horizontal na story longa
  representativa testada;
- o painel de acessibilidade foi aberto, mas a árvore de resultados desta sessão
  não confirmou a execução completa de todos os testes por story;
- a inspeção a11y encontrou `aria-valid-attr-value` no estado `streaming` do
  painel expandido e a mesma classe de referência ausente no launcher e
  cabeçalho; os alvos foram adicionados, mas o scan após a correção não chegou
  a uma confirmação final de zero violações;
- os controles de estado foram confirmados visualmente para `streaming`, `error`
  e `idle` após a correção.

URLs diretas construídas manualmente para algumas stories não corresponderam
aos IDs gerados; use a barra lateral e os links do próprio catálogo para
navegar. Isso não foi identificado como defeito dos componentes.

Resumo por grupo da inspeção parcial:

| Grupo                                       | Resultado observado                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Introdução                                  | Abriu; tabela HTML renderizada.                                                            |
| Painel compacto                             | Parcial; fixtures, conversa, feedback, histórico e controles foram vistos.                 |
| Painel expandido                            | Renderizou; mudanças de estado foram confirmadas.                                          |
| Botão flutuante e cabeçalho                 | Alvos `aria-controls` adicionados; não equivale à inspeção de todas as interações.         |
| Campo, estados, feedback e item de mensagem | Stories representativas abriram; fixtures/exportações correspondem aos estados anunciados. |
| Indicador de carregamento                   | Inspeção estática; movimento reduzido real pendente.                                       |
| Lista de mensagens                          | Inspeção estática; verificação de rolagem real limitada.                                   |
| Sugestões, histórico e item do histórico    | Estados previstos presentes; não foi possível abrir todas as variantes individualmente.    |

A automação da barra lateral não conseguiu percorrer todas as variantes de
forma estável; após reload, a navegação voltou à Introdução.

As fixtures incluem uma mensagem que parece HTML para documentar que continua
sendo texto. O componente usa renderização React de texto e não foi encontrado
`dangerouslySetInnerHTML`. Nenhum segredo ou dado real de usuário foi usado.

## 6. Arquivos criados ou alterados

| Arquivo                                                                                        | Alteração                                                                         |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `.gitignore`                                                                                   | Ignora `apps/chat-omnia/storybook-static/` e logs do Storybook.                   |
| `.prettierignore`                                                                              | Ignora os artefatos Storybook na raiz.                                            |
| `apps/chat-omnia/.prettierignore`                                                              | Exclui builds/dependências gerados do check local do app.                         |
| `apps/chat-omnia/package.json`, `package-lock.json`                                            | Adiciona scripts e dependências no lockfile.                                      |
| `apps/chat-omnia/.storybook/main.ts`, `preview.tsx`                                            | Configura framework, addons, Tailwind, alias, CSS, tema, idioma e viewports.      |
| `apps/chat-omnia/tsconfig.app.json`, `tsconfig.node.json`                                      | Inclui stories e configuração Storybook no typecheck.                             |
| `apps/chat-omnia/src/interface/components/ChatInput.tsx`                                       | Acrescenta `initialValue?` opcional para demonstrar campo preenchido.             |
| `apps/chat-omnia/src/interface/fixtures/chatFixtures.ts`                                       | Centraliza dados sintéticos de mensagens, sugestões, histórico e feedback.        |
| `apps/chat-omnia/src/interface/Introducao.mdx`                                                 | Apresenta o catálogo, uso e divergências dos estados.                             |
| `apps/chat-omnia/src/interface/chat/{FloatingChatButton,MiniChat,ExpandedChat}.stories.tsx`    | Stories do launcher e painéis; corrige alvos de `aria-controls` e encaminha args. |
| `apps/chat-omnia/src/interface/components/{ChatHeader,ChatInput,LoadingIndicator}.stories.tsx` | Stories de cabeçalho, campo e carregamento; inclui alvo de `aria-controls`.       |
| `apps/chat-omnia/src/interface/states/ChatStateView.stories.tsx`                               | Stories por estado e comparação.                                                  |
| `apps/chat-omnia/src/interface/messages/{MessageItem,MessageList,MessageFeedback}.stories.tsx` | Stories de mensagens, lista e feedback.                                           |
| `apps/chat-omnia/src/interface/suggestions/SuggestionList.stories.tsx`                         | Stories de sugestões.                                                             |
| `apps/chat-omnia/src/interface/history/{HistoryPanel,HistoryItem}.stories.tsx`                 | Stories do histórico e seus itens.                                                |
| `docs/interface/storybook.md`                                                                  | Referência de execução, implementação, estados, cobertura e validação.            |
| `docs/tasks-frontend/task-13.md`                                                               | Registra este relatório.                                                          |

Os painéis compacto e expandido também tiveram seus renders ajustados nesta
revisão para que os controles `state` encaminhem os args à composição visual.

ESLint, `Dockerfile.web` e workflows permaneceram sem alteração.

## 7. Validação técnica

Executado em `apps/chat-omnia`:

| Comando                   | Resultado                                                              |
| ------------------------- | ---------------------------------------------------------------------- |
| `npm ci`                  | Passou com o lockfile atualizado.                                      |
| `npm run typecheck`       | Passou; inclui stories e configuração Storybook.                       |
| `npm run lint`            | Passou.                                                                |
| `npm run build`           | Passou; saída de produção somente em `dist/`.                          |
| `npm run build-storybook` | Passou; Vite avisou sobre chunks >500 kB.                              |
| `npm audit` antes/depois  | Zero vulnerabilidades antes e depois; 319 dependências no audit atual. |

Após a remoção de `@storybook/addon-controls`, o audit atual contou 319
dependências e reportou zero vulnerabilidades. A checagem ampla
`npm run format:check` na raiz passou. Executada dentro de `apps/chat-omnia`,
`npm run format:check` ainda aponta somente o `README.md` preexistente do app;
`.prettierignore` local exclui `dist/`, `storybook-static/` e dependências
geradas. Os arquivos-fonte modificados foram formatados.

O `dist/` inspecionado contém apenas `index.html`, bundles CSS/JS e fontes; não
contém stories ou `storybook-static`. `Dockerfile.web` instala dependências na
etapa de build, executa `npm run build` e copia apenas `/app/dist` à imagem
Nginx. A imagem Docker não foi construída; sua exclusão do Storybook foi
confirmada pela inspeção da cópia explícita do `dist/`.

## 8. Proposta de CI — não aplicada

Adicionar job isolado com `permissions: contents: read`, checkout e setup-node
fixados por SHA, Node 26, `working-directory: apps/chat-omnia`, `npm ci` e
`npm run build-storybook`. Não usar secrets, upload ou publicação. Como
referência, SHAs consultados: `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683`
e `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`. O workflow
não foi alterado; a inclusão do job fica para decisão da equipe.

## 9. Pendências de interface e continuidade

Nesta execução o Storybook foi aberto e parte das stories foi renderizada.
Permanecem pendentes:

- percorrer todas as stories que ainda não foram abertas individualmente;
- conferir estados e console no restante das stories;
- verificar foco, hover e clique completos, temas claro/escuro e viewports 320 px,
  celular, tablet, desktop, compacto e expandido;
- examinar violações story a story no painel de acessibilidade sem silenciar
  regras;
- repetir o scan A11y do painel expandido em `streaming` e confirmar o destino
  dos demais `aria-controls` após reload;
- conferir cada página Autodocs;
- decidir se o job de CI proposto será adicionado.

Zoom nativo a 200%, hardware real e movimento reduzido real do sistema também
não foram verificados. Teste com NVDA não integra o escopo acordado da Task 12.
Testes automatizados de stories e hospedagem não foram adicionados à Task 13.
