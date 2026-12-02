# Acessibilidade do widget Chat Omnia

**Escopo:** auditoria estática e correções da Front-end [12] em `apps/chat-omnia`.
**Base:** branch `fix/codeql-27-zod-pipe` (`itia/develop`); o working tree também
tem uma edição de backend preexistente, preservada e fora do escopo.
**Critério:** WCAG 2.2 AA e padrões WAI-ARIA de dialog, disclosure e log.
**Limite:** não houve teste em navegador, NVDA ou dispositivo. Este documento não
declara conformidade total.

## Levantamento das dependências Front-end [02–10]

Os documentos de task presentes no repositório são os das Tasks 08–11; os das
Tasks 02–07 não estão no checkout. O código atual confirma que a estrutura do
widget, entrada e lista de mensagens, estados visuais, sugestões, histórico,
criação de conversa, feedback e transporte mock/REST existem. Isso não confirma
por si só que todos os critérios históricos de cada task foram aceitos.

| Área                             | Situação observada no código                                                                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estrutura e estado compartilhado | Implementados em `App.tsx`; abertura, expansão, conversa e mensagens têm estado React.                                                                                                                          |
| Mensagens e entrada              | Implementadas; textarea multilinha, envio por Enter e `Shift+Enter`, lista e feedback visual.                                                                                                                   |
| Estados                          | Implementados em `ChatStateView`; antes desta tarefa não havia anúncios de estado adequados.                                                                                                                    |
| Sugestões e histórico (Task 08)  | Implementados em componentes reais; não são mais esboços que retornam `null`. Sugestões são botões; itens de histórico são informativos, sem ação de selecionar conversa.                                       |
| Nova conversa (Task 09)          | Implementada pelo hook `useNewConversation` e controle no cabeçalho.                                                                                                                                            |
| Feedback (Task 10)               | Controles e estados visuais implementados; `useMessageFeedback` permite callback opcional, mas o fluxo atual não persiste feedback no Core.                                                                     |
| Transporte                       | Há adaptador mock e `RestChatDataSource`; `createChatDataSource` escolhe REST quando `VITE_API_BASE_URL` está definido. Autenticação OIDC no navegador e integração publicada dependem de configuração externa. |
| Streaming                        | O fluxo do widget consome REST e recebe resposta completa; não consome SSE nem anuncia tokens.                                                                                                                  |

Não foram encontrados placeholders `return null` nos componentes listados como
esboços nas notas antigas; os `return null` existentes são condições de
renderização (por exemplo, lista vazia de sugestões e estado visual sem conteúdo).

## Inventário dos componentes

O inventário abaixo descreve o código após as alterações desta tarefa. A ordem
real do foco e os nomes calculados pela árvore de acessibilidade ainda dependem
de verificação no navegador.

| Componente                           | HTML/role e nome acessível                                                                                      | Teclado e foco                                                                                                                    | Estado visual/observações                                                                                                 |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `FloatingChatButton`                 | `<button>` nativo; “Abrir chat Omnia” / “Fechar chat Omnia”; `aria-expanded`, `aria-controls`.                  | Enter/Espaço nativos; abre focando o campo; ao fechar, devolve foco ao botão.                                                     | Alvo 48×48 px; oculto enquanto aberto em viewport pequena, onde o cabeçalho oferece fechar.                               |
| `MiniChat`, `ExpandedChat`           | `<section role="dialog" aria-labelledby="chat-title">`; não modal, sem `aria-modal`.                            | Escape fecha; foco inicial no campo; sem prisão de foco; alternar expansão move o foco ao campo previsível.                       | Os modos usam os mesmos rótulos e estrutura principal. Precisa validar a sequência de Tab nos dois.                       |
| `ChatHeader`                         | `<header>`, título `<h1>`, botões nativos para nova conversa, fechar e expandir.                                | Foco visível; expandir informa `aria-expanded` e `aria-controls`; erros usam `role="alert"`.                                      | Botões principais com pelo menos 44 px de altura.                                                                         |
| `ChatInput`                          | `<form>`, `<label>` associado e `<textarea>`; dica de teclado via `aria-describedby`; botão submit nomeado.     | Enter envia; Shift+Enter insere quebra de linha. Durante envio o campo fica `readOnly`; submit usa `aria-disabled` e mantém foco. | Botão permanece focável quando indisponível; a ação é protegida pelo handler. Não há limite máximo de mensagem no schema. |
| `MessageList`                        | `<section role="log" aria-live="polite" aria-relevant="additions">`.                                            | Rolagem não requer foco; segue novas mensagens com rolagem automática, desativada sob movimento reduzido.                         | Texto é renderizado como texto React, sem `dangerouslySetInnerHTML`.                                                      |
| `MessageItem`                        | Conteúdo na região de log; prefixo acessível “Você:” ou “Omnia:”; data opcional usa `<time dateTime>`.          | Sem controle próprio; feedback tem botões nativos.                                                                                | Data aparece somente quando fornecida pelo contrato da conversa.                                                          |
| `MessageFeedback`                    | Botões nomeados, `aria-pressed`; ícones decorativos ocultos; estados de envio/sucesso e erro anunciados.        | Enter/Espaço nativos; botões 44×44 px; `aria-disabled` mantém foco em operação.                                                   | Feedback é visual/local no fluxo atual, sem persistência configurada.                                                     |
| `SuggestionList`                     | `<section>` nomeada, `<ul>/<li>` e botões com nome “Enviar sugestão: …”.                                        | Enter/Espaço nativos; foco visível; ativar envia a sugestão e move o foco ao campo de mensagem.                                   | Alvos têm 36 px de altura no modo compacto e 44 px no expandido; loading e erro têm texto.                                |
| `HistoryPanel`                       | Disclosure `<button aria-expanded aria-controls>`; região nomeada, lista `<ol>/<li>`.                           | Enter/Espaço alterna no mobile; foco visível.                                                                                     | Loading, erro e lista vazia têm texto; vazio é anunciado sem alterar o layout visual.                                     |
| `HistoryItem`                        | `<li><article>`; horário com `<time>` quando os dados são válidos; autor da última mensagem escrito como texto. | Não é interativo e não entra na ordem de Tab.                                                                                     | Não seleciona nem navega para outra conversa; não foi acrescentada essa funcionalidade.                                   |
| `ChatStateView` / `LoadingIndicator` | `role="status"` para resposta em andamento; `role="alert"` para falha; indicador animado é decorativo.          | Não recebe foco; estado é anunciado por região live.                                                                              | O erro não oferece ação dedicada; a pessoa pode enviar novamente pelo campo.                                              |

Todos os controles acionáveis continuam sendo botões ou campos nativos. Não foi
encontrado `dangerouslySetInnerHTML`. Os nomes de botões e mensagens de interface
foram padronizados em pt-BR.

O dialog é não modal porque `App` renderiza somente o widget e seu launcher; não
há conteúdo de página concorrente que fique bloqueado quando o chat abre. Por
isso não se usa `aria-modal` nem prisão de foco.

## Estados e contratos

O backend define `idle`, `streaming`, `success` e `error` em
`apps/chat-back/src/models/conversation-state.ts`. A mesma lista foi centralizada
no frontend em `CONVERSATION_STATES` e deriva o tipo `ConversationState` em
`src/types/chat-contracts.ts`. `ChatViewState` acrescenta apenas `greeting`, que
é estado de apresentação, não estado de domínio.

| Estado do backend | Estado apresentado no frontend          | Texto/comportamento acessível                                                                      |
| ----------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `idle`            | `greeting` quando a conversa está vazia | “Como posso ajudar?”; alias visual para conversa sem mensagens.                                    |
| `streaming`       | `streaming`                             | `role="status"`: “Omnia está respondendo.”; pontos são decorativos.                                |
| `success`         | `success`                               | Sem aviso separado; a resposta final entra no log.                                                 |
| `error`           | `error`                                 | `role="alert"`: “Não foi possível enviar sua mensagem. Tente novamente.”                           |
| —                 | `idle`                                  | Continua no tipo espelhado, mas atualmente não é produzido pelo mapeamento da resposta.            |
| —                 | `greeting`                              | Estado de apresentação do frontend, mapeado a partir de `idle` sem renomear o contrato do backend. |

As transições do backend são `idle → streaming|error`,
`streaming → success|error`, `success → streaming|error` e
`error → streaming|idle`. Os estados de carregamento de dados (`loading`,
`ready`, `error`) para sugestões/histórico são independentes da máquina de
estados da conversa. As mensagens usam `role: user|assistant` no contrato; o
componente converte para `author: user|omnia`.

**Dúvida de alinhamento:** `greeting` e `idle` ficam distintos só para preservar
a apresentação inicial; `success` permanece estado explícito mas não tem rótulo
visual próprio. Confirmar se o produto prefere um estado de saudação distinto
ou se `idle` deve fornecer o texto inicial diretamente. Nenhum nome de domínio
do backend foi alterado unilateralmente.

## Achados e tratamento

| Achado                                                                          | WCAG                 | Severidade inicial | Tratamento                                                                                                                   |
| ------------------------------------------------------------------------------- | -------------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Idioma e título do documento incorretos (`en`, `vite-temp`).                    | 3.1.1                | Alta               | Corrigido para `pt-BR` e “Chat Omnia”.                                                                                       |
| Launcher/painel sem estado, relação, nome e fluxo de foco.                      | 2.1.1, 2.4.3, 4.1.2  | Alta               | Corrigido com disclosure nomeado, dialog não modal, foco inicial/retorno e Escape; falta validar no navegador.               |
| Mensagens sem semântica de log e sem autor acessível.                           | 1.3.1, 1.4.1, 4.1.3  | Alta               | Corrigido com `role=log`, `aria-live=polite`, `aria-relevant=additions` e prefixo acessível.                                 |
| Campo sem label associado/instrução; `disabled` removia o foco durante envio.   | 3.3.2, 4.1.2         | Média              | Corrigido com label, dica de teclado e `readOnly` temporário; botão de envio usa `disabled`.                                 |
| Status de resposta sem texto anunciado; animação era a única indicação.         | 2.2.2, 4.1.3         | Alta               | Corrigido com texto de status/alerta e animação decorativa respeitando redução de movimento.                                 |
| Alvos e foco inconsistentes; bordas e anel de foco claros demais no tema claro. | 2.4.7, 2.5.8, 1.4.11 | Média              | Foco padronizado; border/input e ring tokens ajustados. Valores estáticos calculados abaixo; estados renderizados pendentes. |
| Histórico vazio sem mensagem; itens sem ação.                                   | 1.3.1, 4.1.3         | Média              | Estado vazio anunciado; itens continuam estáticos porque seleção de conversa não existe neste fluxo.                         |

## Cores e tamanho dos alvos

Razões calculadas a partir dos tokens OKLCH em `src/index.css`, convertendo para
sRGB relativo. São valores de código, não medições de pixels renderizados.

| Par de tokens (tema claro)            | Razão aproximada |         Critério | Resultado                                                                                                      |
| ------------------------------------- | ---------------: | ---------------: | -------------------------------------------------------------------------------------------------------------- |
| `--foreground` / `--background`       |          19.79:1 |    Texto ≥ 4.5:1 | Passa                                                                                                          |
| `--muted-foreground` / `--background` |           4.73:1 |    Texto ≥ 4.5:1 | Passa                                                                                                          |
| `--destructive` / `--background`      |           4.91:1 |    Texto ≥ 4.5:1 | Passa                                                                                                          |
| `--primary-foreground` / `--primary`  |          17.16:1 |    Texto ≥ 4.5:1 | Passa                                                                                                          |
| `--border` e `--input` / branco       |           3.23:1 | Componente ≥ 3:1 | Passa após ajuste                                                                                              |
| `--ring` / branco                     |           6.00:1 |  Indicador ≥ 3:1 | Passa após ajuste                                                                                              |
| `--muted-foreground` / `--muted`      |           4.34:1 |    Texto ≥ 4.5:1 | A combinação falharia; não ocorre nos pares de classes atuais. Reavaliar se o tema for composto de outro modo. |

No tema escuro, `--foreground`/`--background` é aproximadamente 18.96:1,
`--muted-foreground`/`--background` 7.63:1, `--ring`/`--background` 4.18:1 e o
`--destructive`/`--background` 6.89:1. As bordas/input agora usam branco com
45% de opacidade; o valor composto precisa de validação visual no navegador.
Placeholder nativo não tem token próprio no projeto e depende do navegador.
Controles desabilitados são inativos e estão sujeitos à exceção de contraste da
WCAG; não se usa cor como único indicador de estado.

Alvos principais são 44×44 px (`size-11`); launcher 48×48; sugestões e disclosure
de histórico têm 36 px no modo compacto. Todos superam o mínimo AA de 24×24 px;
os dois últimos não atingem o alvo preferencial de 44 px em todas as larguras.

## Verificação

| Item                                                                       | Status                   | Evidência/pendência                                                                        |
| -------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| Análise de semântica, nomes, roles e fluxo de foco no código               | Verificado estaticamente | Componentes desta auditoria.                                                               |
| `lang`, tipo de elementos, listas, label, estado de envio e texto de erros | Verificado estaticamente | `index.html` e componentes listados.                                                       |
| Navegação por teclado, ordem e foco visível                                | Verificado no navegador  | Abertura, sugestão, envio, quebra de linha, fechar com Esc, expandir/recolher e histórico. |
| Retorno do foco ao launcher                                                | Verificado no navegador  | Esc fecha o painel e devolve o foco ao launcher.                                           |
| NVDA: nome/estado e anúncios de log/status/alerta                          | Pendente na interface    | Será verificado depois com NVDA no Windows.                                                |
| Viewport de 320 px                                                         | Verificado no navegador  | Largura reportada de 320 px, sem corte ou rolagem horizontal.                              |
| Zoom do navegador a 200%                                                   | Pendente na interface    | Não foi testado; largura de 320 px não substitui este teste.                               |
| Movimento reduzido                                                         | Verificado no navegador  | `prefers-reduced-motion: reduce` confirmado; animação/rolagem conferidas.                  |
| Contraste de tokens                                                        | Calculado estaticamente  | Tabela acima; medição não cobriu todas as combinações renderizadas.                        |
| Árvore de acessibilidade                                                   | Verificado no navegador  | Dialog, log, status, botões e textbox identificados corretamente.                          |
| Auditoria Lighthouse/axe                                                   | Pendente na interface    | Ferramentas não estavam disponíveis nesta sessão.                                          |

Não há suíte de testes de interface nem `eslint-plugin-jsx-a11y` no projeto. Não
foram instaladas dependências. Proposta para avaliação/aprovação:

- `@testing-library/react@16.3.3` para testes de componentes com React 19;
- `axe-core@4.14.0` como motor de auditoria automatizada em DOM renderizado;
- `eslint-plugin-jsx-a11y@6.10.2` é a versão estável consultada, mas seu peer
  range vai até ESLint 9 e este app usa ESLint 10.15.0. Portanto, não instalar
  essa versão nem forçar peer dependencies; aguardar uma versão compatível.

Um teste de browser com NVDA não é substituído por essas ferramentas.

Streaming token a token não existe no transporte atual. Se for adicionado, não
deve gerar um anúncio por token: agregar a resposta e anunciar a conclusão no
log. Feedback visual também não está conectado a persistência no Core.
