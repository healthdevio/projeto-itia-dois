# Relatório de engenharia — Host, SDK e IA

## Resultado da continuação em 17/12/2026

A Host [05] foi validada localmente para o critério de retorno correlacionado do resultado à IA identificado no repositório. A validação no AgendaLec é independente. Ela cobre três consultas de leitura com contas de teste. O aceite externo e a operação em produção não foram avaliados.

Branch `feat/host-05-trusted-identity` sobre `8ae42a44`. AgendaLec em `feat/omnia-readonly-host` sobre `8fb6807`. PostgreSQL temporário do Core em 55439 com migrations e Knowledge publicado. AgendaLec em 55440 com migrations Prisma e usuário de runtime sujeito a RLS. Nenhuma alteração na base de uso diário. Provider NVIDIA real `nvidia/nemotron-3.5-lightning-30b-a3b`. O executor temporário observou cópias das respostas HTTP e a presença do ID na segunda geração. Os valores a seguir são os dez primeiros caracteres hexadecimais de SHA-256 do ID original.

| Transporte              | Ferramenta           | ID observado na NVIDIA e no Host | Resposta observada                                     |
| ----------------------- | -------------------- | -------------------------------- | ------------------------------------------------------ |
| Referência REST         | get_report           | `c2f03f97e8`                     | R-42, Relatório de atividade, available                |
| Referência SSE          | list_admin_reports   | `89e65a5174`                     | A-01 Auditoria de acessos e A-02 Resumo administrativo |
| AgendaLec SSE, conta A  | list_calendar_events | `ff73b98433`                     | Reunião Aurora em 18/12/2026 das 09:30 às 10:15        |
| AgendaLec REST, conta B | list_calendar_events | `54b7c0a155`                     | Encontro Boreal das 09:30 às 10:15                     |
| AgendaLec SSE, conta A  | list_pending_tasks   | `42fefe4df2`                     | Revisar Orion, pendente para 18/12/2026                |
| AgendaLec SSE, conta A  | list_routine_rules   | `2d7b3ddf62`                     | Leitura Zenite, segunda e quarta das 08:00 às 08:30    |

Em cada linha houve `finish_reason=tool_calls`, uma execução HTTP 200 e uma geração final com `tool_call_id` correspondente. O Core exige uma interpretação única compatível com o resultado antes da geração. O teste de divergência verifica que o provider final não é chamado. REST devolveu 200. SSE abriu com 200, aceitou a mensagem com 202 e completou com deltas. A sessão alheia recebeu 403. O proxy trata a limpeza de um canal já fechado como 204. Os executores de referência e widget concluíram com saída zero nas medições tabeladas.

O ensaio no Chrome via Playwright usou a tag existente com origem local do Vite. Duas contas Better Auth foram criadas pela API de teste. Após gravar eventos distintos pela API do AgendaLec, a pergunta “Omnia, quais são meus compromissos de amanhã?” produziu `day=tomorrow`. A conta A exibiu seu evento no iframe. A conta B recebeu apenas seu evento. A ampliação para tarefas e regras ocorreu depois desta prova. As três consultas foram repetidas no widget da conta A. O guia `docs/omnia.md` e o teste `server/test/omnia.integration.js` ficam no repositório AgendaLec.

Uma repetição com bancos novos às 20h05 de 17/12/2026 confirmou no PostgreSQL do Core quatro respostas do assistente em duas conversas. A consulta agrupou `messages.content` por `conversation_id` e encontrou zero conversas com os dois títulos Aurora e Boreal. Os hashes da rodada foram `d03ee21823` e `9225b27a8b` para os calendários A e B, `da6acb82e4` para tarefas e `b51bd65893` para rotina. O executor concluiu com código 0.

### Falhas e limites observados

- Em rodadas iniciais, o modelo respondeu `stop` sem proposta e o fluxo textual inventou relatórios. Forçar a função também produziu argumentos indevidos em ferramenta sem parâmetros. O planejador final usa `auto`, esquema explícito e temperatura zero na NVIDIA. Quando a decisão exige ferramenta e falta uma proposta válida, o turno falha. A escolha de intenção continua heurística e a fidelidade em pedidos inéditos permanece um risco.
- A pergunta “Quem é você?” recebeu “Sou a IA do Omnia” em primeira pessoa em várias rodadas. Isso comprova os casos observados, sem garantia geral.
- No Core real com endpoint HTTP de contexto deliberadamente lento, o prazo de 650 ms produziu 504. O cancelamento retornou AbortError no cliente e encerrou a conexão com o Host. Duas solicitações, duas conexões fechadas. Com o endpoint desligado houve 502. O timeout durante execução foi coberto por adaptador controlado.
- O acesso direto ao chat privado, ao proxy sem sessão e ao callback sem credencial retornou 401. O teste AgendaLec confirmou 403 para sessão revogada, conta divergente, emissor inválido, tenant, argumento adicional e operação de escrita. O teste usou o banco real.
- A API local permite até 20 itens por consulta. A rotina lista regras ativas. Não houve expansão de recorrências, teste multitenant ou avaliação de cookies entre sites distintos. Validar isolamento da origem do iframe, retenção de dados, TLS e perfis de acesso antes de disponibilizar o serviço fora de loopback.

### Verificações da continuação

Core com build e typecheck aprovados, lint com avisos e 359 testes aprovados com `--test-force-exit`. Os dois condicionais foram executados separadamente e passaram com PostgreSQL real e Knowledge isolado. Nest E2E 1/1, widget 49/49 e SDK 23/23 com conformidade TypeScript. AgendaLec com TypeScript e teste de integração de sessão aprovados. As provas NVIDIA e de navegador foram manuais com executores temporários.

## Registro histórico da auditoria anterior

Os resultados e pendências abaixo descrevem a etapa anterior à implementação do gateway e à prova no AgendaLec. Para o estado atual, consulte a tabela acima.

## Ambiente e escopo

Base local `feat/host-tool-calling-e2e` em `6f0d5385`. Nova branch `audit/host-validation-sdk-docs`. Remotes origin e itia apontam para o mesmo repositório. Após fetch de origin, Host `d6212481`, develop `4186fc5d` e main `474fcbed` têm a mesma árvore, com diferença de formatação em docs/sdk/auditoria-sdk-01-host-05.md frente à base. Os commits de retorno correlacionado e adaptador HTTP já estavam presentes. A auditoria não incorporou commits. Permaneceram a exclusão local de nvidia.env.example e o nvidia.env não rastreado do operador.

Windows, PowerShell, Node 26.14.0, npm 11.19.0 e Docker. Banco pgvector local em 5433. A URL do .env falhou na autenticação SCRAM. A consulta interna de leitura via psql encontrou cinco registros de migrations do Core, dez de Knowledge e uma release publicada. Isso não prova integridade do snapshot original. Conferir senha da URL e codificação sem recriar o volume. CORE_ORIGINS não habilita CORS. O Core lê CORS_ORIGINS. A configuração local de chat não continha todos os campos de orçamento. Foram carregados parâmetros do arquivo local NVIDIA, seguidos pelo .env do Core e overrides por processo. Não se aferiu o teto do deployment.

Na preparação dos commits, a renomeação de `nvidia.env.example` para `nvidia.env` foi agrupada com a remoção da dependência desse arquivo no teste do provider. O perfil não contém a chave NVIDIA e não altera o deploy.

### Reprodução em ambiente descartável

1. Siga a [instalação](../README.md) com uma base local vazia dedicada. Nesta execução foi usado `docker run -d --rm --name omnia-audit-6f0d -p 127.0.0.1:55439:5432 -e POSTGRES_PASSWORD pgvector/pgvector:pg16` com senha aleatória já exportada. A URL apontou apenas para esse container. Os dois runners aplicaram cinco e dez migrations. O inicializador publicou e validou uma Global após embeddings reais e verificação do hash da fonte.
2. Inicie o [Host](../apps/examples/host-reference/README.md) em loopback. Use chave aleatória idêntica nos dois processos. No Core defina HOST_ADAPTER=http, HOST_CONTEXT_ENABLED=1, HOST_HTTP_BASE_URL=http://127.0.0.1:4319 e NVIDIA_TOOL_CALLING_ENABLED=1. Para a demonstração, use sessão comum recém-emitida. Para testar o administrador, configure HOST_REFERENCE_ADMIN_USER_ID no Host com o UUID da sessão de teste controlada no servidor e reinicie apenas o Host, preservando cookie e segredo do Core. Não publique valores de sessão.
3. Na raiz, execute `npm --prefix apps/chat-back run build` e `npm --prefix apps/chat-back run start:prod` com as variáveis carregadas. Na medição, um executor temporário importou o mesmo main compilado e a fábrica createReferenceHostServer, com listeners HTTP independentes no mesmo processo Node. Portas Core/Host 4318/4319 e 4328/4329. Nenhuma substituição de resposta. O administrador do ensaio usou cookie sintético assinado pelo executor com segredo restrito ao processo.
4. Use o [exemplo REST e o ciclo SSE](backend/api.md). Para a sessão admin, envie “Liste os relatórios administrativos restritos com list_admin_reports e informe os nomes e códigos.” Compare o hash do ID estruturado com o da execução e verifique inclusão no prompt final. Em cada ensaio, confirme o perfil, número de execuções, recurso retornado, terminal e contagens no banco. Feche canais e descarte somente a base criada para o teste.

### Evidência sanitizada

O observador temporário leu cópias das respostas HTTP e metadados do JSON de saída sem substituir o fetch de rede. IDs abaixo são prefixos de dez dígitos hexadecimais de SHA-256. Não foram guardados cookies, prompts completos ou chaves no repositório.

| Etapa                                        | REST comum                                         | SSE administrador                                                                     |
| -------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Contexto HTTP 200                            | system.help e reports.read                         | Inclui reports.admin_read                                                             |
| Catálogo                                     | 3 definições recebidas antes do filtro             | 3 definições recebidas                                                                |
| Planejamento NVIDIA HTTP 200                 | get_report, finish_reason tool_calls               | list_admin_reports, finish_reason tool_calls                                          |
| Hash do ID na proposta e no POST de execução | 7cf5d8ec3c                                         | ca4ee25fd2                                                                            |
| Execução após validação                      | Uma, argumento reportId, HTTP 200, R-42            | Uma, sem argumentos, HTTP 200, A-01 e A-02                                            |
| Retorno à IA                                 | Prompt contém tool_call_id e ID original, HTTP 200 | Mesma verificação, HTTP 200                                                           |
| Resposta observada                           | 200, success, 631 caracteres com R-42 e atividade  | 202, opened, started, deltas, completed, 384 caracteres com referência administrativa |
| Isolamento e limpeza                         | Identidade distinta da administrativa              | POST sem o cookie correto recebeu 403. DELETE aberto recebeu 200                      |

O modelo foi `nvidia/nemotron-3.5-lightning-30b-a3b` na origem `https://integrate.api.nvidia.com`. Em outra rodada SSE, a resposta incluiu A-01, A-02 e Auditoria. Na rodada da tabela os códigos não apareceram explicitamente. A fidelidade ao pedido ainda varia. O encerramento após desconectar retornou 404 na primeira rodada. Duas rodadas produziram quatro mensagens de usuário e quatro de assistente em quatro conversas distintas, verificadas por contagem SQL. Não foi comprovada persistência de ToolResult como registro separado.

Cada proposta observada veio em um fragmento de ferramenta. A reconstrução de múltiplos fragmentos foi comprovada apenas por teste controlado. Uma requisição adicional de geração não gerou outra execução. O executor de correlação registrou os resultados e as contagens, mas o processo sinalizou saída 1 no PowerShell. A causa não foi isolada. Não se contabilizou o executor como teste automatizado aprovado.

Uma execução auxiliar referenciou um container com nome incorreto, recebeu 500 por conexão inválida e ficou esperando o canal. Foi encerrada. A repetição na base correta retornou 200 para conversa sem ferramenta (151 caracteres), 202 seguido de DELETE 200 após 250 ms e 502 ao desligar o Host. Não há evidência de rollback nem de interrupção da computação remota. Fallback real não configurado. Erros de provider, timeout, fragmentação, schema inválido, chamadas múltiplas e cooldown têm cobertura controlada, sem induzir falha externa.

## Qualidade

| Verificação                     | Resultado observado                                                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API Node test                   | 358 testes, 356 aprovados, 2 ignorados, 0 falhas. Runner tsx com --test-force-exit. Recursos abertos precisam de investigação                                                                |
| PostgreSQL fora da suíte padrão | Concorrência com POSTGRES_INTEGRATION_TESTS=1 passou. test:message-flow passou em container descartável com provider controlado                                                              |
| Host e planner                  | 10/10 em nvidia-tool-calling, host-http-adapter, host-reference.integration e host-reference-flow.integration, já incluídos na suíte                                                         |
| Nest E2E                        | 1/1 pelo script test:e2e. Não cobre sozinho o ciclo NVIDIA                                                                                                                                   |
| Knowledge                       | test:canonical 2/2, test:isolation 3/3. test:security, test:similarity, test:release, test:rag e test:ingestion concluíram com status 0                                                      |
| Web                             | 49/49, typecheck, lint, build e build-storybook aprovados                                                                                                                                    |
| Browser                         | Preview com origem divergente teve erros de CORS. Vite 44173 com Core 4338, origem autorizada e echo abriu o diálogo em 390 × 844 sem overflow horizontal. Não houve teste de leitor de tela |
| SDK                             | 23/23, conformance, typecheck e build passaram. npm pack gerou 28 arquivos. Instalação offline, imports raiz, Client e Host e compilação NodeNext em consumidor externo temporário passaram  |
| Core e pacotes                  | Build Nest e typechecks de Core, Omnia IA e Knowledge passaram. Knowledge usa tsc --noEmit -p apps/packages/knowledge/tsconfig.json com compilador local                                     |
| Lint Core                       | Sucesso com 12 linhas de aviso. Todos em arquivos sem alterações locais. Sem contagem anterior independente                                                                                  |
| OpenAPI                         | Inspeção de /api/docs-json e comparação das operações com controllers e modelos. Sem certificação por validador independente                                                                 |

As primeiras tentativas de tsx, esbuild e npm pack falharam por restrições de usuário, diretório e cache do sandbox. Reexecuções autorizadas passaram. Na primeira suíte funcional houve ENOENT no teste de Markdown porque o exemplo de ambiente estava removido. A fixture agora preserva o mesmo orçamento sintético, sem acesso à configuração local. Não mede os limites do provedor.

Para repetir os testes de banco do Knowledge, na raiz execute `npm --prefix apps/packages/knowledge run test:message-flow` e substitua o nome pelos scripts da tabela. O runner cria seu próprio container e verifica o nonce. Para a suíte do Core, em apps/chat-back use `node node_modules/tsx/dist/cli.mjs --test --test-force-exit "test/**/*.test.ts"`. Para a concorrência, somente com URL isolada, exporte POSTGRES_INTEGRATION_TESTS=1 e execute `node node_modules/tsx/dist/cli.mjs --test test/repositories/conversation-concurrency.postgres.test.ts`.

## Rastreabilidade

Referências são as descrições internas de [Host](tasks-devops/integracao-com-host/), [Tools](tasks-devops/tools-e-seguranca/), [IA](omnia-ai/tasks-ia-14-24.md) e [SDK](sdk/auditoria-sdk-01-host-05.md). Sem acesso confirmado a critérios adicionais do quadro externo. Os requisitos abaixo sintetizam o repositório.

| Task                      | Requisito                       | Implementação                | Testes                           | Evidência                | Estado                         | Pendências                                        |
| ------------------------- | ------------------------------- | ---------------------------- | -------------------------------- | ------------------------ | ------------------------------ | ------------------------------------------------- |
| SDK [01]                  | Cliente e contratos Host        | sdk/src                      | npm test, conformance            | tarball e consumidor     | Validada localmente            | Matriz de runtimes, registry não verificado       |
| Host [01]                 | Contrato                        | models/host-integration.ts   | conformidade                     | SDK Host                 | Implementada                   | Homologar evolução de versão                      |
| Host [02]                 | Contexto confiável              | HostContextService           | integração HTTP                  | grants por perfil        | Validada localmente            | Conta e tenant                                    |
| Host [03]                 | Catálogo autorizado             | HostToolCatalogService       | filtros e schema                 | função por perfil        | Validada localmente            | Catálogo externo                                  |
| Host [04]                 | Execução controlada             | HostToolExecutionService     | autorização, timeout, duplicação | duas operações distintas | Validada para leitura          | Idempotência durável para escrita                 |
| Host [05]                 | Retorno à IA                    | MessageProcessingService     | REST, SSE, correlação            | IDs na tabela            | Parcial com dependências reais | Confirmar aceite oficial e fidelidade da resposta |
| IA [20]                   | Propor ferramenta               | resolution e createToolCall  | parser, NVIDIA                   | finish_reason            | Validada localmente            | Intenções ambíguas e outros deployments           |
| IA [21]                   | Receber resultado               | pendingToolCall, toolResults | correlação                       | prompt externo           | Validada localmente            | Casos negativos reais                             |
| IA [22]                   | Interpretar retorno             | interpretToolResult, prompt  | classificação e geração          | respostas variáveis      | Parcial                        | Avaliar precisão e omissão                        |
| Tools e Segurança [01–08] | Modelos, schema e autorização   | catálogo e execução          | unitários e Host HTTP            | bloqueios e grants       | Implementação testada          | Segurança multitenant                             |
| REST/SSE                  | Turno e cancelamento            | controllers e Web            | rotas, Web, cliente manual       | 200, 202, 403 e DELETE   | Validação local                | Interrupção remota e rede real do piloto          |
| Widget e AgendaLec        | Instalação e identidade externa | proposta                     | nenhum                           | plano técnico            | Planejada                      | Consumidor, homologação e operação                |

## Prioridades

| Prioridade                 | Melhoria e motivo                             | Impacto            | Complexidade | Risco se adiada                | Dependência e critério de conclusão                                               |
| -------------------------- | --------------------------------------------- | ------------------ | ------------ | ------------------------------ | --------------------------------------------------------------------------------- |
| Crítica antes de exposição | Vincular conta e tenant à autorização         | Segregação         | Alta         | Acesso indevido                | Emissor confiável, revogação e testes cruzados negados                            |
| Alta para Host [05]        | Repetir casos reais e medir fidelidade        | Qualidade          | Média        | Omissão de dados               | Acordar critérios oficiais, registrar execução única e resposta aderente por caso |
| Alta                       | Testar timeout e falha após execução          | Confiabilidade     | Média        | Duplicação                     | Reconciliação e idempotência no Host antes de mutações                            |
| Alta                       | Fechar recursos e alinhar readiness e geração | Diagnóstico        | Média        | CI pendurada ou falso positivo | Suíte encerra sem força e mesmo orçamento em ambos                                |
| Média                      | Extrair widget e medir bundle                 | Reuso e desempenho | Alta         | Conflitos CSS e SSE            | [Plano de distribuição](sdk/distribuicao.md) e consumidor limpo                   |
| Média                      | Piloto AgendaLec                              | Validação externa  | Alta         | Incompatibilidade              | Homologar perfis e dados sintéticos com responsáveis                              |
| Média                      | Exercitar backup e rollback                   | Continuidade       | Média        | Recuperação incerta            | Restauração isolada e tempo registrado antes de produção                          |
| Baixa                      | Consolidar documentos duplicados              | Manutenção         | Baixa        | Divergência futura             | Revisão de links e migração de referências sem perder histórico                   |

## Mudanças e limites

Foram corrigidos o texto do prompt e erros de encoding do provider, a validação de IPv4 de loopback e os testes correspondentes. Um domínio com prefixo numérico já não é aceito como loopback. Não se implementou lista de destinos permitidos. A verificação adicional com tsconfig.test.json encontrou rootDir incompatível com imports do monorepo, tipo de sessão removido e callback SSE retornando número. A raiz foi alinhada ao build e os dois testes foram corrigidos. Typecheck de testes e nova execução da suíte passaram. O restante das alterações cobre documentação e exemplo de ambiente. Não há alteração de workflows, migrations, stack, AgendaLec ou publicação. As verificações pontuais usaram executores temporários, sem nova automação permanente.

## Widget multi-tenant · issue #363 · 22/12/2026

Ensaio local com banco PostgreSQL/pgvector descartável migrado, Node 26.15.1, Hosts HTTPS em 127.0.0.1 e iframe em localhost. Certificado temporário aceito no contexto de teste. Os vetores, ferramentas e respostas são sintéticos. O ensaio usou o mesmo `demo/registry.mts --widget --check` do [roteiro](interface/widget-instalacao.md), com PostgreSQL local em vez do container.

| Verificação                                                             | Resultado local                                                                                                                                                              |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome Headless Shell 161 com restrição de cookies de terceiros via CDP | Passou no bloqueio CSP do agente de outro Host, gerador, cópia, REST, SSE, confirmação, sessão expirada e layout                                                             |
| Firefox 162 com `network.cookie.cookieBehavior=1`                       | Passou em REST, SSE, confirmação, sessão expirada e layout. O teste de clipboard e o evento de console CSP são exclusivos do Chromium                                        |
| Registry e middleware                                                   | Testes de assinatura, audiência, emissor, validade, nonce inválido, origem, sessão e grants passaram. Reuso rejeitado via HTTP e concorrência limitada com 429 e Retry-After |
| Isolamento                                                              | Históricos e respostas de Knowledge separados. Confirmação de ação, download de original e alteração de release por outro tenant recusados                                   |
| Retenção                                                                | Simulação, exclusão de arquivo descartado, remoção de vínculo de requisição e cascata de mensagens, preservação de registros recentes e standalone e repetição passaram      |
| Nginx 1.28 local                                                        | `nginx -t` e requisições HEAD com mapa de teste passaram. Chave válida retornou a origem autorizada. Chave ausente, outro sistema e loader retornaram `'none'`               |

O servidor da demonstração reproduz a CSP do iframe. O teste separado do Nginx ajustou porta, caminhos e raiz estática para execução local. Antes do lançamento repita na imagem de produção com certificados confiáveis, CSP, proxy, emissores e domínios reais. Registre o aceite de [retenção e monitoramento](widget-seguranca.md).
