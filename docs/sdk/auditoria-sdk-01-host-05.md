# Auditoria e conclusão parcial — SDK [01] e Host [05]

> Registro histórico da etapa. Consulte a [validação de 17/12/2026](../validacao-host.md) para o estado atual do planner, do adaptador e das tasks.

Branch de trabalho: `feat/sdk-01-host-05-completion`, criada sobre
`origin/develop` (`ac473458`). O workspace estava limpo antes das alterações.

## Matriz de auditoria

| Requisito                                               | Estado                                        | Evidência                                                                                                                                         | Testes/ação                                                                                           |
| ------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| SDK Client e Host com entry points separados            | Implementado e validado                       | `apps/packages/sdk/package.json`, `src/client`, `src/host`                                                                                        | `npm test` valida imports e pacote externo                                                            |
| Contratos públicos independentes do backend             | Implementado e validado                       | `apps/packages/sdk/src`; backend usa os contratos compartilhados                                                                                  | `typecheck:conformance`                                                                               |
| ESM, declarações, build e empacotamento                 | Implementado e validado                       | configuração e scripts de `apps/packages/sdk`                                                                                                     | Build, instalação do tarball em consumidor temporário e compilação TypeScript                         |
| Cliente REST/SSE, erros e cancelamento                  | Implementado e validado                       | testes Client/SSE do SDK                                                                                                                          | Cobertos na suíte do SDK                                                                              |
| Catálogo Host filtrado por grants/schema                | Implementado, previamente validado            | `HostToolCatalogService` e testes Host existentes                                                                                                 | Reutilizado no fluxo de mensagens quando `HOST_CONTEXT_ENABLED=1`                                     |
| Execução Host segura e resultado limitado               | Implementado e previamente validado           | `HostToolExecutionService`, autorização e parser de saída                                                                                         | Testes de grants, escopo, argumentos, timeout, cancelamento e limites                                 |
| Retorno do resultado com correlação à IA                | Implementado e validado com doubles           | `MessageProcessingService` entrega `pendingToolCall`/`toolResults` ao orquestrador e resultado interpretado ao contexto do provider               | Teste REST verifica ID e payload em ambos os destinos                                                 |
| ToolCall emitida no fluxo padrão e integração Host real | Bloqueado por dependências                    | `IAOrchestrator` é instanciado sem `ToolCallPlanner`; `AIProviderResponse` oferece texto/sugestões, e o provider Host padrão é `host_unavailable` | Requer conclusão/conexão da I.A. [20] e configuração de um adaptador Host real; não declarar E2E real |
| REST e SSE sem regressão                                | Implementado e validado em testes controlados | Ambos usam `MessageProcessingService`                                                                                                             | REST/Host aprovados; SSE aprovado. Cenário que requer PostgreSQL foi ignorado pelo teste              |

## Alterações desta branch

- O `MessageProcessingService` carrega catálogo validado com o contexto Host,
  disponibiliza as ferramentas ao orquestrador e executa uma ToolCall que ele
  devolva por meio de `HostToolExecutionService`.
- A resposta é mapeada para `ToolResult`, sempre preservando `tool_call_id`.
  Falhas retornam `success: false`, sem converter falha em saída vazia.
- A segunda chamada do orquestrador recebe `pendingToolCall` e `toolResults`.
  A interpretação correlacionada segue também para o provider como contexto
  tipado; o prompt indica que o payload do Host é dado externo, não instrução.
- Falha ao devolver o resultado ao orquestrador interrompe o processamento;
  não se gera resposta final ignorando o resultado executado.
- `docs/backend/HostIntegration.md` e `docs/sdk/README.md` foram atualizados
  para refletir o fluxo e seu bloqueio restante.

O SDK não precisou de alteração de código: ele já atendia aos critérios da
Task [01]. A validação local confirmou o build e a instalação externa; nenhuma
publicação foi feita.

## Verificações executadas

- `apps/packages/sdk`: `npm test` — build, 23 testes aprovados (inclui
  consumidor externo) e conformidade TypeScript aprovados.
- `apps/chat-back`: `npm run typecheck` — aprovado.
- REST + Host: 23 testes aprovados, incluindo a nova verificação do transporte
  e os testes de segurança/execução Host.
- SSE + contexto de conhecimento: 1 aprovado e 1 ignorado por depender de
  PostgreSQL real.
- O sandbox impediu a inicialização normal do Node (`uv_os_get_passwd`, ENOMEM).
  As suítes de backend foram executadas com permissão local e
  `--test-force-exit` para fechar handles de tarefas de memória/DB; os casos
  executados terminaram sem falhas.

## Classificação

- **SDK [01]: concluída.** Implementação anterior já satisfazia os critérios e
  foi novamente validada por build, pack, consumidor externo e conformidade.
- **Host [05]: parcial.** O transporte seguro e correlacionado até o
  orquestrador/provider está implementado e testado com doubles. A integração
  ponta a ponta permanece bloqueada porque o provider/planner padrão ainda não
  produz ToolCalls e não há adaptador Host de produção configurado.

Não foi criado commit, PR ou push nesta etapa.
