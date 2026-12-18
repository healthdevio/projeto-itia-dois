# Validação local das integrações em 18/12/2026

## Decisão de liberação

A develop local avançou 34 commits por fast-forward até `itia/develop@13c8a56d`. A regressão local passou. O teste de Knowledge na develop acusou falha na consulta de memória em segundo plano. A preparação da base descartável aplicava apenas as migrations de Knowledge. A branch `feat/omnia-host-registry` também aplica as migrations do Core nesse cenário e aguarda as duas avaliações de memória antes de restaurar a configuração do provedor simulado. A última execução isolada passou sem erros de memória. Alguns testes unitários sem banco ainda registram erros esperados de acesso a dados.

Nenhum ambiente de produção foi inspecionado. O resultado permite avançar à homologação. Permanecem pendências para uma liberação com múltiplas réplicas e credenciais reais.

## Evidências

| Verificação                                                                                      | develop                      | Branch                                         |
| ------------------------------------------------------------------------------------------------ | ---------------------------- | ---------------------------------------------- |
| npm test na raiz                                                                                 | 360 passaram, 2 condicionais | 361 passaram, 2 condicionais                   |
| Concorrência em PostgreSQL com POSTGRES_INTEGRATION_TESTS                                        | 1 passou                     | 1 passou após migrations 0005 e 0006           |
| Teste condicional de Knowledge REST e SSE                                                        | passou com avisos de memória | passou isoladamente após ajuste da fixture     |
| npm run test:e2e                                                                                 | 1 passou                     | 1 passou                                       |
| npm --prefix apps/chat-omnia test                                                                | 50 passaram                  | 50 passaram                                    |
| Build, typecheck e lint de backend e frontend                                                    | passaram                     | passaram                                       |
| Lint do backend                                                                                  | 12 avisos                    | 12 avisos                                      |
| Knowledge com message-flow, release, security, similarity, rag, ingestion, canonical e isolation | 8 suítes passaram            | 8 suítes passaram                              |
| npm --prefix apps/packages/sdk test                                                              | sem medição separada         | 25 passaram, incluindo conformidade TypeScript |
| Demonstração em Chromium headless e tipagem do exemplo                                           | indisponível                 | passaram                                       |

Os testes condicionais são os dois casos omitidos no comando geral. A execução completa do backend foi repetida com encerramento forçado dos processos de teste após as asserções no último ciclo. A regressão anterior com o encerramento normal também passou. O ambiente Windows exigiu execução local fora do sandbox para o Docker e para parte dos comandos Node.

Na demonstração, duas requisições com a mesma credencial tiveram uma aceitação e uma rejeição. Consultas simultâneas de Agenda e CRM devolveram históricos e publicações separados. O registro de uma escola sem reinício habilitou a consulta de aulas. Uma mudança de usuário resultou em histórico vazio. Foram exercitados argumentos inválidos, revogação de permissão antes da confirmação, cancelamento, expiração de proposta, suspensão da integração e limite de chamadas concorrentes. Duas decisões simultâneas confirmaram uma única gravação.

O Chromium carregou o iframe a partir do CRM, enviou uma solicitação, confirmou o cadastro fictício e encontrou o nome na lista. A mudança para Oportunidades alterou o contexto na consulta seguinte. As duas aberturas SSE terminaram com DELETE 200 antes de destroy. O 401 histórico do AgendaLec permanece sem reprodução. A simulação exercita um novo canal por mensagem. Retomada automática após queda de rede não foi demonstrada.

## Limites e riscos

- Os testes usam um planejador, um provedor e embeddings simulados. Não houve chamada faturável a um provedor externo. OpenAPI e MCP foram testados com funções locais. Não houve sessão com servidor MCP externo.
- O registro é um arquivo protegido, validado na leitura síncrona. Não há console administrativo, propagação distribuída automática ou banco de configuração. Uma falha de configuração pode afetar todos os tenants. Faça ensaio de carga e sincronização antes de escalar.
- O exemplo só aceita chaves de tela. Entidades e filtros arbitrários não são repassados. Para atualização da interface há callbacks controlados pelo hospedeiro. Não há um catálogo completo de navegação, preenchimento ou destaque de elementos.
- O modo v2 utiliza identidade estável e uso único. O host deve invalidar a sessão real, bloquear novas emissões e propagar revogações. A revogação de streams ativos em todas as réplicas permanece pendente. O modo legado continua usando o fragmento e precisa de plano de migração.
- A garantia de idempotência cobre uma chamada e o efeito na mesma transação PostgreSQL. Não cobre uma nova chamada semanticamente equivalente ou efeitos em sistemas externos. O host deve versionar os registros afetados e reconciliar operações incertas.
- A cobertura de privacidade, injeção indireta de instruções, exfiltração, SSRF, indisponibilidade do provedor real, recuperação após falha, custo e latência precisa de homologação específica. A análise técnica não comprova conformidade com a LGPD.
- A infraestrutura atual mantém os canais SSE locais. Sem afinidade ou um mecanismo de coordenação entre réplicas, as três requisições do canal podem atingir processos diferentes. Não houve teste de failover Swarm, proxy de produção ou circuit breaker distribuído.

Consulte o [guia de integração e checklist de implantação](./registro-hospedeiros.md) e os [schemas HTTP](./host-http.schema.json). Para enumerar todos os arquivos da entrega, execute `git diff --name-status 13c8a56d...feat/omnia-host-registry`.
