# Storybook do Chat Omnia

## Executar

Na pasta `apps/chat-omnia`, rode `npm run storybook`. O servidor usa a porta 6006 e escuta somente em `127.0.0.1`. Para gerar uma versão estática local, rode `npm run build-storybook`; o resultado fica em `apps/chat-omnia/storybook-static/`, ignorado pelo Git. Telemetria está desativada na configuração.

## Instalação e compatibilidade

O app usa React 19.3, TypeScript 6, Vite 8 e Tailwind CSS 4 pelo plugin `@tailwindcss/vite`; os tokens claro/escuro e a fonte Geist estão em `src/index.css`. O alias `@/` aponta para `src/` no Vite e no Storybook. CI e `apps/docker/Dockerfile.web` usam Node 26; a sessão de implementação usou Node 24.12. Storybook 11.0.1 é compatível com React, Vite e Node 24.12 (mínimo documentado: Node 22.12); Vite local foi conectado ao Storybook com Tailwind v4. A versão estável foi conferida na documentação oficial de instalação React + Vite e no registry em 03/12/2026.

Dependências diretas adicionadas em `apps/chat-omnia`: `storybook` 11.0.1, `@storybook/react-vite` 11.0.1, `@storybook/addon-docs` 11.0.1 e `@storybook/addon-a11y` 11.0.1. Os controles nativos do Storybook 11 permanecem habilitados sem o addon separado `@storybook/addon-controls`, que era incompatível com o catálogo nesta versão. Nenhum addon de testes foi instalado.

Referências oficiais: [React + Vite](https://storybook.js.org/docs/get-started/frameworks/react-vite), [requisitos de instalação](https://storybook.js.org/docs/get-started/install), [telemetria](https://storybook.js.org/docs/configure/telemetry), [addon de acessibilidade](https://storybook.js.org/docs/writing-tests/accessibility-testing).

## Organização das stories

As stories CSF3 ficam ao lado dos componentes em `src/interface/`, com título `Chat/...`, `tags: ['autodocs']`, args tipados e textos em pt-BR. `.storybook/preview.tsx` importa o CSS global, define tema claro/escuro, `lang="pt-BR"` no preview, viewports 320 px/celular/tablet/desktop e dimensões compacta/expandida. `.storybook/main.ts` liga Tailwind e alias `@/`. Fixtures sintéticas estão centralizadas em `src/interface/fixtures/chatFixtures.ts`; callbacks `fn()` são spies da aba Actions e não iniciam lógica de negócio. Não há dependência de OIDC, backend, variáveis de ambiente ou rede.

Os controles são os integrados do Storybook 11; não há dependência separada de `@storybook/addon-controls`. A story `Chat/Estados/Saudacao` oferece um seletor `state` com os nomes de estado do contrato e saudação visual. `Chat/Campo de mensagem/ComTexto` permite editar `initialValue`; o wrapper remonta o componente quando esse valor muda, sem alterar o componente de produção. Nos painéis compacto e expandido, o seletor `state` é encaminhado ao preview. Mensagens, sugestões e histórico permanecem como fixtures fixas para manter os exemplos previsíveis.

## Checklist integrado do Storybook

O painel **Level up** é o checklist do core do Storybook 11.0.1, não o addon opcional `@storybook/addon-onboarding`; este addon não aparece no `package.json`, lockfile nem em `.storybook/main.ts`. O checklist reconhece a primeira story renderizada com sucesso por `STORY_FINISHED` e a alteração de args por `STORY_ARGS_UPDATED`. Seu progresso é salvo nas configurações globais do usuário em `~/.storybook/settings.json` ou `$XDG_CONFIG_HOME/storybook/settings.json`, fora do repositório e do armazenamento do navegador. Isso é confirmado pelo código oficial de [`globalSettings`](https://github.com/storybookjs/storybook/blob/v11.0.1/code/core/src/cli/globalSettings.ts) e do [checklist store](https://github.com/storybookjs/storybook/blob/v11.0.1/code/core/src/shared/checklist-store/index.ts). O store interno tem um sinalizador `checklist.widget.disable`, mas não há opção documentada em `.storybook/main.ts`; não editar manualmente o arquivo global.

Para continuar os dois passos iniciais do guia:

1. Abra `Chat / Botão flutuante / Fechado` para ver uma story renderizada no canvas.
2. Abra `Chat / Estados / Saudacao`, selecione **Controls** e mude `state` de `greeting` para `streaming` ou `error`.

O addon de onboarding pode ser removido após o tutorial quando estiver instalado, como descreve o [README oficial da versão 11.0.1](https://github.com/storybookjs/storybook/tree/v11.0.1/code/addons/onboarding#uninstalling). Como não está instalado aqui, não há dependência a remover. Não alterar nem resetar o progresso global ao trabalhar nas stories.

### Componentes encontrados e cobertura

| Componente                | Situação no código                                 | Story/cobertura                                                                      |
| ------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `FloatingChatButton`      | Implementado                                       | Fechado, aberto e foco visível.                                                      |
| `MiniChat`                | Implementado                                       | Saudação, conversa curta/longa, streaming e erro.                                    |
| `ExpandedChat`            | Implementado                                       | Saudação, conversa curta/longa, streaming e erro.                                    |
| `ChatHeader`              | Implementado                                       | Compacto, expandido e erro de nova conversa.                                         |
| `ChatInput`               | Implementado                                       | Vazio, texto, texto longo, envio e validação ilustrativa.                            |
| `ChatStateView`           | Implementado                                       | Saudação, idle, streaming, success, erro e comparação.                               |
| `MessageList`             | Implementado                                       | Lista vazia, conversa curta e longa.                                                 |
| `MessageItem`             | Implementado                                       | Usuário, Omnia, texto longo, caracteres especiais, quebras de linha e data.          |
| `MessageFeedback`         | Implementado                                       | Inicial, selecionado, enviando, enviado e falha.                                     |
| `SuggestionList`          | Implementado                                       | Itens, carregando, vazio e erro.                                                     |
| `HistoryPanel`            | Implementado                                       | Itens, vazio, carregando e erro.                                                     |
| `HistoryItem`             | Implementado                                       | Conversa com mensagens e conversa vazia.                                             |
| `LoadingIndicator`        | Implementado                                       | Padrão e composição para conferir movimento reduzido.                                |
| `App`, hooks e transporte | Implementados, porém orquestradores/infraestrutura | Sem story; não são componentes visuais isolados apropriados para fixtures sem fluxo. |

Nenhum componente de interface inspecionado está em esboço `return null`; as saídas nulas encontradas são condições visuais legítimas (por exemplo, estado sem conteúdo ou nenhuma sugestão). `ChatInput` recebeu somente a prop opcional `initialValue` para representar os estados com texto; sem a prop, o comportamento existente é mantido.

### Estados backend e frontend

Fonte única frontend: `CONVERSATION_STATES` em `src/types/chat-contracts.ts`. O backend declara os mesmos quatro nomes em `apps/chat-back/src/models/conversation-state.ts`. `ChatResponse.state` aceita apenas esses estados.

| Estado backend | Estado/apresentação frontend     | Divergência observada                                                                |
| -------------- | -------------------------------- | ------------------------------------------------------------------------------------ |
| `idle`         | `greeting` quando conversa vazia | `greeting` é estado de apresentação; `ChatStateView` retorna sem conteúdo em `idle`. |
| `streaming`    | `streaming`                      | Indicador visual decorativo com texto acessível em status.                           |
| `success`      | `success`                        | Não tem saída visual própria; a resposta aparece no log de mensagens.                |
| `error`        | `error`                          | Alerta com texto de falha.                                                           |
| —              | `thinking`                       | Não existe em nenhum contrato atual e não foi inventado como story de estado.        |

Os estados `loading`, `ready` e `error` de histórico/sugestões são de carregamento local e independem do estado da conversa. O transporte mock da Task 08 existe, mas as stories usam fixtures de forma direta para não executar hooks nem carregar dados ao montar.

## Itens fora do escopo (Skipped)

Permanecem intencionalmente **Skipped**: publicação/compartilhamento, instalação do addon Vitest, testes de interação das stories, execução automatizada de acessibilidade, testes visuais, relatório de cobertura e build do Storybook no CI. O CI executa agora a suíte `node:test` do transporte REST/SSE, não testes visuais nem stories. Não foram instalados Vitest, MSW, Playwright, Chromatic ou addons de teste; nenhuma story foi publicada.

## Segurança e produção

As strings das fixtures são renderizadas como texto (inclusive a amostra que parece HTML); não há `dangerouslySetInnerHTML`. O Storybook não lê `.env` nem URLs/segredos. O build de produção do Vite continua gerando apenas `dist/`; inspeção após `npm run build` mostrou `index.html` e bundles/fontes em `dist/assets`, sem catálogo do Storybook, stories ou `storybook-static`. `apps/docker/Dockerfile.web` instala devDependencies na etapa de build, executa somente `npm run build` e copia apenas `/app/dist` para a etapa Nginx final. A imagem Docker não foi construída nesta sessão, mas a cópia explícita confirma que `storybook-static` não entra no runtime.

## Validação e pendências

`npm ci`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run build-storybook` e `npm audit` foram executados; não foram encontradas vulnerabilidades. O audit atual, após retirar `@storybook/addon-controls`, contou 319 dependências. O build do Storybook completou com um aviso Vite de chunk maior que 500 kB. `npm run format:check` na raiz passou; executado dentro do app, ainda aponta o `README.md` preexistente. `.prettierignore` local exclui `dist/`, `storybook-static/` e dependências geradas; a raiz também ignora os artefatos Storybook. Node local 24.12.0 diverge do Node 26 no CI/Docker, embora atenda ao mínimo do Storybook.

### Proposta de CI (não aplicada)

Adicionar um job `storybook-build` ao workflow existente: `actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683`, `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020`, Node 26, `working-directory: apps/chat-omnia`, `npm ci` e `npm run build-storybook`. Permissões mínimas `contents: read`, sem secrets, upload de artefato ou publicação. Não alterei workflows; a equipe deve decidir se quer incorporar esse job.

### Opções de teste (não aplicadas)

- **Vitest addon:** adicionar `@storybook/addon-vitest` e a configuração de browser/Vite correspondente para executar stories como testes de componentes. Custo médio de configuração e manutenção; adiciona dependências de teste e pode exigir alinhamento de versões com Vite/Storybook.
- **Interações:** adicionar funções `play` com `storybook/test` e assertions para fluxos determinísticos. O pacote `storybook/test` já está disponível pela dependência Storybook; não foi instalado um addon nem escrito teste. Custo baixo a médio, mas interações podem ficar frágeis se dependerem de temporização, rede ou detalhes visuais.
- **Acessibilidade automatizada:** manter o addon a11y existente para inspeção manual e, se aprovado, executar axe em browser/CI. A automação requer integração de testes e browser; custo médio, com possibilidade de falsos positivos e necessidade de revisão humana.
- **Visual:** comparar screenshots de stories em tamanhos e temas fixos. Uma solução local exige browser e manutenção de baselines; serviços hospedados como Chromatic são mais simples, mas enviam código/imagens a terceiros e estão fora do escopo autorizado.

### Opções de hospedagem interna (não aplicadas)

- Servir `storybook-static/` por Nginx interno, protegido pela rede corporativa ou autenticação existente.
- Publicar o diretório como site estático em infraestrutura interna compatível, como S3/MinIO privado, com acesso restrito e retenção controlada.
- Hospedar como artefato interno de CI para revisão temporária, sem URL pública nem secrets de produção.

Cada opção requer decidir autenticação, retenção e quem pode acessar o catálogo. Nenhum destino foi configurado.

### Verificação parcial na interface

Na revisão feita pelo VS Code, o app local foi iniciado em
`http://127.0.0.1:5173` e o Storybook em `http://127.0.0.1:6006`. A Introdução
renderizou sua tabela HTML; a saudação do painel compacto mostrou dialog, log,
histórico, sugestões e campo de mensagem. Também abriram stories representativas
de painel compacto/expandido, campo, feedback, mensagens, indicador de
carregamento e launcher com foco visível. Não foi observado erro de console no
último check nem rolagem horizontal no documento. Uma story longa representativa
foi examinada com zoom emulado a 200%, sem overflow horizontal. O painel a11y
foi aberto, mas não houve confirmação de resultados completos por story.

Uma primeira revisão encontrou que o seletor de estado dos painéis não alterava
a apresentação. Os renders de ambos foram corrigidos para encaminhar
`state`, `messages` e `suggestions`; typecheck, lint e build-storybook passaram
depois da alteração. A revisão posterior confirmou no navegador que `streaming`,
`error` e `idle` atualizam a apresentação.

Uma revisão a11y posterior encontrou `aria-valid-attr-value` em referências
`aria-controls` sem alvo no DOM: no botão “Minimizar chat” do painel expandido
em `streaming`, além dos previews do launcher e do cabeçalho. Foram adicionados
wrappers com os IDs referenciados. A mesma revisão confirmou que `streaming`,
`error` e `idle` mudam a apresentação pelos controles. A correção recompilou,
mas a navegação após reload voltou à Introdução e não permitiu confirmar um scan
final sem violações. Portanto, não há resultado final de zero violações.

Permanecem pendentes percorrer todas as stories, conferir estados e console em
cada uma, validar foco/hover/clique, todos os temas e viewports, repetir o scan
A11y após reload e conferir todas as páginas Autodocs.
Zoom nativo a 200%, hardware real e movimento reduzido real do sistema também
não foram verificados. URLs de stories digitadas manualmente não corresponderam
a alguns IDs; use a barra lateral e os links do catálogo. O build estático
confirma compilação; não atesta apresentação correta nem conformidade.
