# Front-end [11] — Interface responsiva do Chat Omnia

**Status:** implementada; a versão atual do worktree foi validada visualmente
em navegador de desktop. Hardware móvel e teclado virtual continuam pendentes.

**Branch:** `feat/frontend-task-11-responsive`, baseada em `develop`. O HEAD
commitado é `ba1741ca`; o upstream é
`itia/feat/frontend-task-11-responsive`. O refinamento mais recente de celular
e tablet está no worktree.

**Escopo:** somente componentes visuais do `apps/chat-omnia`; sem alterações em
backend, contratos, hooks ou transporte.

## 1. Diagnóstico original

Os painéis tinham dimensões fixas e posicionamento baseado em `100vh`, sem
ajuste a larguras pequenas, alturas reduzidas ou safe area. O histórico ocupava
sempre uma coluna lateral, mesmo em telas estreitas. Mensagens, prévias de
histórico e sugestões não tinham uma quebra robusta para tokens longos. O campo
de mensagem era um `input` de uma linha.

Na inspeção visual, o `input` original foi testado com 192 caracteres em uma
viewport de 320 px: seu conteúdo tinha 1.698 px de largura interna para apenas
268 px visíveis, deixando somente o trecho final visível. O botão de expandir
também tinha alvo de 9 × 24 px.

## 2. Implementação e atribuição

### Trabalho anterior de ChatGPT

As alterações responsivas já estavam no worktree no início desta continuação e
foram preservadas:

- dimensões adaptáveis e `100dvh`, com safe area, nos painéis e botão flutuante;
- histórico em coluna abaixo das mensagens em telas estreitas e lateral em telas
  maiores;
- listas de mensagens com rolagem própria e quebra de palavras extensas;
- quebra de textos de histórico e sugestões;
- restrições de largura dos itens da lista de sugestões.

Essa etapa também já havia executado lint, typecheck, build, Prettier direcionado
e `git diff --check`.

### Trabalho de Copilot na continuação anterior

Foi iniciada a aplicação local e feita inspeção no navegador integrado do VS
Code. A observação do campo e do alvo de toque levou a ajustes exclusivamente
visuais:

- `ChatInput.tsx`: substituição do campo de uma linha por `textarea` com altura
  dinâmica limitada a 96 px. **Enter envia** e **Shift+Enter insere uma nova
  linha**; o estado e callback de envio existentes foram mantidos.
- `ChatHeader.tsx`: alvo de expandir/minimizar aumentado para 44 × 44 px e botão
  de nova conversa com altura mínima de 36 px.
- `MessageFeedback.tsx`: alvos dos botões de feedback aumentados para 36 × 36
  px.
- `SuggestionList.tsx`: altura mínima de 36 px para os botões de sugestão; as
  restrições de largura já existentes foram preservadas.

Nenhuma dependência foi adicionada. O feedback continua sendo somente seleção
visual, conforme o hook atual, que não recebe função de envio nesta aplicação.

## 3. Arquivos da Task 11

| Arquivo                                                        | Alteração                                                                   |
| -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `apps/chat-omnia/index.html`                                   | `viewport-fit=cover` para áreas seguras em dispositivos móveis.             |
| `apps/chat-omnia/src/App.tsx`                                  | Encaminha fechamento do chat e histórico ao MiniChat.                       |
| `apps/chat-omnia/src/interface/chat/MiniChat.tsx`              | Painel móvel em tela cheia, safe area, histórico e dimensões adaptáveis.    |
| `apps/chat-omnia/src/interface/chat/ExpandedChat.tsx`          | Painel móvel em tela cheia e layout responsivo de mensagens/histórico.      |
| `apps/chat-omnia/src/interface/chat/FloatingChatButton.tsx`    | Posicionamento com safe area; oculto no mobile enquanto o chat está aberto. |
| `apps/chat-omnia/src/interface/components/ChatHeader.tsx`      | Fechar no mobile, expandir/minimizar no desktop e alvos de toque maiores.   |
| `apps/chat-omnia/src/interface/components/ChatInput.tsx`       | Textarea multilinha, envio por botão/Enter e bloqueio no estado `thinking`. |
| `apps/chat-omnia/src/interface/history/HistoryPanel.tsx`       | Histórico empilhado no mobile e lateral a partir de 768 px.                 |
| `apps/chat-omnia/src/interface/history/HistoryItem.tsx`        | Quebra segura da prévia de mensagem.                                        |
| `apps/chat-omnia/src/interface/messages/MessageList.tsx`       | Rolagem própria e auto-scroll condicionado à proximidade do fim.            |
| `apps/chat-omnia/src/interface/messages/MessageItem.tsx`       | Quebra de mensagens com tokens longos.                                      |
| `apps/chat-omnia/src/interface/messages/MessageFeedback.tsx`   | Alvos de toque dos controles de avaliação aumentados.                       |
| `apps/chat-omnia/src/interface/suggestions/SuggestionList.tsx` | Quebra, largura limitada e altura mínima dos botões de sugestão.            |

## 4. Inspeção visual

Os resultados desta seção registram a versão commitada antes das alterações
locais descritas na seção 7. Para a implementação atual, use a tabela e as
verificações da seção 7.

Foi usada a página local `http://127.0.0.1:4173/` com o navegador integrado e
automação Playwright fornecida pelo ambiente. O pacote não contém Playwright nem
Cypress e não foi instalado nenhum pacote.

Em cada combinação da tabela, foram medidas as caixas do painel, campo, botões,
lista de mensagens, sugestões, histórico e botão flutuante. Em MiniChat e
ExpandedChat, `document.documentElement.scrollWidth` foi igual à largura da
viewport. Os painéis, campo, cabeçalho, áreas de lista e botão flutuante ficaram
dentro da viewport; o botão flutuante não sobrepôs o painel. As sugestões reais
do mock (3 itens) e o histórico real do mock (2 conversas) foram mantidos.

Coordenadas dos painéis abaixo são `(x, y)`, seguidas de `largura × altura`, em
pixels, medidas a partir do canto superior esquerdo da viewport.

| Viewport    | MiniChat               | ExpandedChat           | Resultado                                          |
| ----------- | ---------------------- | ---------------------- | -------------------------------------------------- |
| 320 × 568   | (12, 104), 296 × 384   | (12, 32), 296 × 456    | Ambos dentro da viewport; sem overflow horizontal. |
| 375 × 812   | (12, 348), 351 × 384   | (12, 32), 351 × 700    | Ambos dentro da viewport; sem overflow horizontal. |
| 390 × 844   | (12, 380), 366 × 384   | (12, 32), 366 × 732    | Ambos dentro da viewport; sem overflow horizontal. |
| 768 × 1024  | (432, 560), 320 × 384  | (152, 344), 600 × 600  | Histórico lateral; ambos dentro da viewport.       |
| 1024 × 768  | (688, 304), 320 × 384  | (408, 88), 600 × 600   | Histórico lateral; ambos dentro da viewport.       |
| 1366 × 768  | (1030, 304), 320 × 384 | (750, 88), 600 × 600   | Histórico lateral; ambos dentro da viewport.       |
| 1920 × 1080 | (1584, 616), 320 × 384 | (1304, 400), 600 × 600 | Histórico lateral; ambos dentro da viewport.       |
| 844 × 390   | (508, 32), 320 × 278   | (228, 16), 600 × 294   | Paisagem baixa; campo e rolagem acessíveis.        |
| 667 × 375   | (331, 32), 320 × 263   | (51, 16), 600 × 279    | Paisagem baixa; campo e rolagem acessíveis.        |

Verificações adicionais:

- O campo recebeu foco em 320 × 568. Um texto de 411 caracteres, com parágrafos
  e token sem espaços, expandiu o `textarea` até o limite de 96 px
  (`scrollHeight` de 376 px), sem ampliar a página. Com outro texto de 440
  caracteres, `Control+Home` posicionou o cursor no início e `Control+End` no
  final, rolando o conteúdo (`scrollTop` de 9 px e 313 px, respectivamente).
- O texto com parágrafos e token longo foi enviado por Enter. Shift+Enter
  inseriu uma nova linha sem enviar; Enter enviou e limpou o campo.
- A mensagem permaneceu ao alternar MiniChat/ExpandedChat. Também permaneceu
  após fechar e reabrir o chat.
- Com várias mensagens enviadas pela interface, a lista rolou de forma
  independente: em ExpandedChat 320 × 568, por exemplo, `scrollHeight` foi
  2.752 px para `clientHeight` de 105 px. Em MiniChat 320 × 568, foram 2.624 px
  para 145 px.
- Em ExpandedChat, o histórico ocupou toda a largura abaixo das mensagens em
  telas estreitas; em telas maiores, ocupou 192 px na lateral. Em 844 × 390 e
  667 × 375, o histórico permaneceu rolável dentro da área reduzida.
- Os controles de expandir/minimizar mediram 44 × 44 px, o botão flutuante
  48 × 48 px, o botão de nova conversa 99 × 36 px e os botões de feedback e
  sugestões têm no mínimo 36 × 36 px.
- O clique em sugestão adicionou a mensagem; feedback ficou visualmente
  selecionado; nova conversa limpou mensagens e preservou o histórico.
- Sugestões e cards de histórico do mock não tiveram overflow horizontal em
  nenhum dos nove viewports, em ambos os modos.

### Capturas

Capturas reais foram produzidas pelo navegador integrado nesta sessão:

- MiniChat 320 × 568, com parágrafos e token longo no campo;
- ExpandedChat 667 × 375, paisagem baixa com histórico e mensagens;
- ExpandedChat 768 × 1024, com histórico lateral;
- ExpandedChat 1366 × 768, com mensagens, feedback e histórico.

As imagens permanecem como capturas anexadas à conversa do VS Code; não foram
gravadas nem commitadas como arquivos. As medições por viewport acima ficam
registradas neste documento.

## 5. Validação técnica

Scripts declarados em `apps/chat-omnia/package.json`: `dev`, `lint`,
`typecheck`, `build`, `preview`, `format` e `format:check`. Não há script de
testes de UI e não foram encontrados arquivos de teste de interface.

Executado na continuação anterior, após os ajustes daquela execução:

```powershell
Set-Location apps\chat-omnia
npm run lint       # passou
npm run typecheck  # passou
npm run build      # passou

Set-Location ..\..
npx prettier --check `
 apps/chat-omnia/src/interface/chat/MiniChat.tsx `
 apps/chat-omnia/src/interface/chat/ExpandedChat.tsx `
 apps/chat-omnia/src/interface/chat/FloatingChatButton.tsx `
 apps/chat-omnia/src/interface/components/ChatHeader.tsx `
 apps/chat-omnia/src/interface/components/ChatInput.tsx `
 apps/chat-omnia/src/interface/history/HistoryItem.tsx `
 apps/chat-omnia/src/interface/history/HistoryPanel.tsx `
 apps/chat-omnia/src/interface/messages/MessageFeedback.tsx `
 apps/chat-omnia/src/interface/messages/MessageItem.tsx `
 apps/chat-omnia/src/interface/messages/MessageList.tsx `
 apps/chat-omnia/src/interface/suggestions/SuggestionList.tsx `
 docs/tasks-frontend/task-11.md # passou
git diff --check # passou
```

O Prettier foi limitado aos componentes da Task 11 e a este documento; o
`format:check` global não foi executado nesta continuação. Conforme informado
pelo solicitante, uma verificação global anterior apontou `README.md` e arquivos
de `dist` fora de formatação; esses arquivos não foram alterados. O app foi iniciado com
`npm run dev -- --host 127.0.0.1 --port 4173` e o servidor foi encerrado ao
final.

## 6. Documentos relacionados e limitações

Foram consultados `task-08.md`, `task-09.md` e `task-10.md`. A listagem de
`docs/tasks-frontend/task-*.md` encontrou apenas as Tasks 08, 09 e 10; os
documentos 03–07 não estão presentes nesse diretório. Não existe índice nessa
pasta para atualizar.

Limitações:

- O navegador integrado emulou dimensões; teclado virtual de dispositivo móvel
  e valores reais de safe area em hardware iOS/Android não foram testados.
- As sugestões e o histórico usam o mock existente; não foi alterado nem
  ampliado o fixture para simular texto longo em sugestões ou histórico.
- A nova conversa e o envio de mensagens seguem os comportamentos locais/mock
  já existentes; não foram testados contra backend.
- A avaliação só altera a seleção visual. Não há contrato nem função de envio
  de feedback conectada nesta aplicação.
- Não há suíte de testes automatizados de UI no pacote.

## 7. Continuação anterior: alterações locais e validação

### Estado e atribuição

Esta seção registra o estado validado antes do refinamento da seção 8.

No início desta continuação, a branch `feat/frontend-task-11-responsive` estava
ativa, rastreando `itia/feat/frontend-task-11-responsive`; `develop` era
ancestral da branch. O HEAD era `6b49021a` e havia 11 arquivos modificados do
escopo da Task 11. Essas alterações já estavam no worktree e foram preservadas,
sem atribuí-las como implementação desta continuação.

As alterações locais incluem `viewport-fit=cover`; chat em tela cheia abaixo de
768 px; botão de fechar no cabeçalho móvel e botão flutuante oculto enquanto o
chat está aberto no mobile; histórico no MiniChat; botão explícito de envio;
Enter para enviar e Shift+Enter para inserir nova linha; bloqueio do envio no
estado `thinking`; alvos de toque maiores e auto-scroll da lista. Não houve
mudanças em backend, contratos, hooks ou transporte.

Na inspeção, reproduzi que o auto-scroll anterior forçava a lista ao final
quando chegava uma mensagem nova enquanto a pessoa lia mensagens antigas.
`MessageList.tsx` foi ajustado para acompanhar mensagens/sugestões e resize
somente enquanto a posição está a até 48 px do final. O navegador confirmou
que a posição antiga permanece ao receber mensagem e que o acompanhamento
continua funcionando quando a lista já está no final.

### Viewports inspecionadas

Os painéis foram medidos nos dois modos. Os números são `(x, y), largura ×
altura`, em pixels. Em todas as dimensões, `document.documentElement.scrollWidth`
foi igual a `window.innerWidth`; a altura do documento também correspondeu à
altura da viewport. Os painéis, os controles visíveis, o botão flutuante quando
presente e o campo ficaram dentro da viewport.

| Viewport    | MiniChat               | ExpandedChat           | Largura do documento | Resultado |
| ----------- | ---------------------- | ---------------------- | -------------------: | --------- |
| 320 × 568   | (0, 0), 320 × 568      | (0, 0), 320 × 568      |                  320 | Aprovado  |
| 375 × 812   | (0, 0), 375 × 812      | (0, 0), 375 × 812      |                  375 | Aprovado  |
| 390 × 844   | (0, 0), 390 × 844      | (0, 0), 390 × 844      |                  390 | Aprovado  |
| 768 × 1024  | (432, 560), 320 × 384  | (152, 344), 600 × 600  |                  768 | Aprovado  |
| 1024 × 768  | (688, 304), 320 × 384  | (408, 88), 600 × 600   |                 1024 | Aprovado  |
| 1366 × 768  | (1030, 304), 320 × 384 | (750, 88), 600 × 600   |                 1366 | Aprovado  |
| 1920 × 1080 | (1584, 616), 320 × 384 | (1304, 400), 600 × 600 |                 1920 | Aprovado  |
| 844 × 390   | (508, 32), 320 × 278   | (228, 16), 600 × 294   |                  844 | Aprovado  |
| 667 × 375   | (0, 0), 667 × 375      | (0, 0), 667 × 375      |                  667 | Aprovado  |

O campo mediu 44 px de altura em todos os viewports. No mobile, a fonte foi
16 px e o campo ficou a 12 px das bordas inferiores/laterais; no layout de
widget, fonte de 14 px e botão de envio ao lado do campo. Em telas a partir de
768 px, o histórico aparece na lateral do ExpandedChat; abaixo desse breakpoint,
fica abaixo das mensagens e segue rolável. O mock exibiu 2 conversas e 3
sugestões. Não houve overflow horizontal nos elementos de mensagens, histórico,
sugestões ou campo.

### Interações e conteúdo

- Envio pelo botão e por Enter foram confirmados; Enter adicionou exatamente
  uma mensagem. Shift+Enter preservou a quebra de linha e o texto multilinha
  pôde ser enviado pelo botão.
- Campo vazio deixou o botão de envio desabilitado. O estado `thinking` não foi
  alcançável pelo mock síncrono; portanto, o bloqueio durante envio não foi
  exercitado visualmente.
- Mensagem com parágrafos e token de 600 caracteres sem espaços foi editada e
  enviada em 320 × 568. O `textarea` manteve 16 px, parou em 96 px de altura,
  permitiu navegar do início ao fim e não ampliou a página. O conteúdo enviado
  não causou overflow horizontal.
- MiniChat e ExpandedChat mantiveram rolagem própria. Em ExpandedChat a 320 ×
  568, a lista mediu 1.924 px de conteúdo para 230 px de área visível. Ao
  acrescentar uma mensagem com a lista no topo, `scrollTop` permaneceu em 0; ao
  acrescentar outra já no final, a distância do final foi 0. O mesmo
  comportamento foi confirmado em MiniChat.
- Alternar entre MiniChat e ExpandedChat preservou a mensagem. Nova conversa
  limpou a lista e manteve o histórico; sugestão adicionou mensagem; feedback
  ficou selecionado; fechar e reabrir preservou a conversa.
- A alternância do botão de fechar do cabeçalho móvel e do botão flutuante em
  telas maiores foi conferida. O controle flutuante ficou fora do painel e do
  campo.

### Capturas e evidências

Foram capturadas nesta continuação imagens do navegador integrado em 320 × 568,
768 × 1024, 844 × 390 e 1366 × 768. Elas estão anexadas à conversa, não foram
gravadas no repositório. As outras dimensões da tabela têm medidas coletadas
diretamente do DOM e verificações de overflow.

### Validação técnica desta continuação

O `apps/chat-omnia/package.json` declara `lint`, `typecheck` e `build`, sem
script de testes de UI; não foram encontrados arquivos de teste de interface.
Playwright/Cypress não foi adicionado; foi usada a automação fornecida pelo
navegador integrado.

- `npm run lint` — passou.
- `npm run typecheck` — passou.
- `npm run build` — passou.
- `npx prettier --check` nos 11 arquivos de código modificados e neste
  documento — passou após formatar o Markdown direcionado.
- `git diff --check` — passou.

`format:check` global não foi executado.

### Limitações

- Viewports foram emulados no navegador de desktop; não foi possível validar
  teclado virtual, safe areas reais, iOS Safari ou Android Chrome/Brave em
  hardware.
- O mock existente contém apenas 3 sugestões e 2 conversas. Não foram
  acrescentados dados artificiais para simular sugestões ou histórico longos;
  esses textos não foram testados visualmente.
- O estado `thinking` não pôde ser ativado pelo fluxo mock atual.
- Não há suíte automatizada de UI no pacote; interações foram verificadas
  manualmente no navegador.

## 8. Refinamento para celular e tablet

Após feedback visual, o histórico sempre aberto e as sugestões grandes ocupavam
espaço excessivo em telas menores. O refinamento foi limitado à interface:

- Até 1279 px, MiniChat e ExpandedChat mostram um botão recolhível de Histórico;
  os cards existentes aparecem ao abrir o controle. Em 1280 px ou mais, o
  histórico lateral permanece como antes.
- Até 1279 px, os botões de sugestão passaram de 44 px para 36 px de altura,
  com texto e espaçamento menores. A partir de 1280 px, mantêm o tamanho
  anterior.
- No ExpandedChat, o histórico fica abaixo das mensagens em telas menores que
  1280 px e volta à lateral em desktops maiores. A regra de tela cheia do chat
  continua restrita a larguras menores que 768 px.

O controle de histórico foi aberto e fechado em celular e tablet; mostrou as
duas conversas existentes e informou seu estado com `aria-expanded`. Na
viewport de 412 × 588, a página não teve overflow horizontal, o controle
mediu 36 px, os três botões de sugestão mediram 36 px e couberam em uma linha,
e o campo continuou visível com 44 px de altura. Em 1024 × 768, os dois modos
usaram o histórico recolhível e sugestões de 36 px. Em 1366 × 768, o histórico
continuou lateral e as sugestões mantiveram 44 px. Em 844 × 390, painel,
histórico recolhido, sugestões e campo ficaram dentro da viewport.

Capturas do navegador integrado desta revisão foram feitas em 412 × 588
(MiniChat) e 1024 × 768 (ExpandedChat); a inspeção de 844 × 390 também foi
capturada. As imagens estão anexadas à conversa, não gravadas no repositório.

Validação após o refinamento: `npm run lint`, `npm run typecheck` e
`npm run build` passaram; `npx prettier --check` direcionado aos quatro
componentes alterados passou após formatação; `git diff --check` passou. Não
foram adicionadas dependências nem testes automatizados.

## 9. Correção de sobreposição em baixa altura

Ao testar uma viewport menor com mensagens acumuladas, reproduzi a falha em
320 × 350 nos dois modos: o histórico aberto chegava a y=233 enquanto as
sugestões começavam em y=196, uma sobreposição de 37 px. A causa era a altura
fixa dos itens de histórico dentro de um espaço flexível menor que o conteúdo.

O botão de histórico agora abre uma visualização própria no espaço da lista de
mensagens. Enquanto ela está aberta, as mensagens ficam temporariamente ocultas
e o botão passa a dizer “Voltar às mensagens”; ao voltar, a conversa permanece
intacta. A área do histórico e a lista de mensagens usam rolagem própria. Isso
evita que o histórico cubra mensagens, sugestões ou o campo em alturas reduzidas.

Depois da correção, em 320 × 350, nos dois modos, o botão ocupou y=61–97, o
histórico y=97–196, as sugestões y=196–281 e o rodapé y=281–350. O campo ficou
em y=294–338 dentro da viewport; `document.scrollWidth` e `scrollHeight`
continuaram em 320 × 350. Também repeti o teste em 320 × 375, 320 × 400 e
320 × 480, sem sobreposição. No menor tamanho, o histórico permaneceu rolável
e o segundo card pôde ser alcançado. Voltar às mensagens restaurou a lista e sua
posição de rolagem.
