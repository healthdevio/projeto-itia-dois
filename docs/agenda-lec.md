# Chat Omnia e AgendaLec

## Diagnóstico de 18/12/2026

Na inspeção pública, `https://projeto-itia-dois.cloud.grupopw2c.com.br` e a resposta do Core em `/health/ready` indicavam a revisão `0b1549ca682b39eebaae60eab5784a97b7afb4af`. O SDK e o código de registro existem nessa versão. O HTML público do AgendaLec carregava o embed genérico. A implementação anterior do Host aceitava apenas loopback e a stack anterior não repassava a configuração do adaptador nem a opção de ferramentas do provedor. Faltava o vínculo autenticado do começo ao fim. Não houve acesso à configuração privada efetiva dos serviços no Swarm.

O navegador do AgendaLec chama `POST /api/rpc/agenda_access` na própria origem. O Nginx encaminha para api:3001. Better Auth, os controles da plataforma e a transação do usuário precedem `public.agenda_access()`. A RPC carrega permissões, suspensão e funcionalidades. Uma falha afeta a disponibilidade da interface. Os callbacks do Omnia usam outras rotas. A sondagem pública sem cookie retornou 401 em 241 ms e os endpoints de saúde responderam 200. O teste autenticado local passou. Não reproduzimos o timeout histórico. Sem os tempos de conexão e logs correspondentes não é possível atribuí-lo a DNS, proxy, túnel, firewall ou banco. Consulte o diagnóstico em `docs/omnia.md` do AgendaLec. Os bloqueios de Insights e Google Fonts não explicam a falta de autenticação do widget. A Inter já é local. Nenhuma alteração do Cloudflare foi demonstrada necessária.

## Arquitetura

```mermaid
flowchart LR
  A[AgendaLec React] -->|cookie e sessão da aba| B[API AgendaLec]
  B -->|token v2 por pedido| A
  A -->|SDK e postMessage| F[iframe Omnia]
  F -->|REST ou SSE| W[Nginx Omnia]
  W -->|sem v2| P[Core público]
  W -->|v2| C[Core registry]
  C -->|assinatura, recibo e Knowledge| K[(PostgreSQL Omnia)]
  C -->|contexto e execução via HTTPS| B
  C <-->|planejamento e resultado correlacionado| M[Provedor IA]
  A -->|pendências e decisão explícita| B
  B -->|sessão ativa, regras e RLS| D[(PostgreSQL AgendaLec)]
  B -->|resultado da decisão| A
```

A escolha do upstream é transporte. O Core registry valida assinatura, origem registrada, audiência, expiração, replay e escopo mesmo se o cabeçalho for forjado. A identidade da conversa deriva de integração, sistema, tenant e sujeito. O Host valida a sessão em cada callback. O token vence em até 60 segundos. Um token já emitido pode permanecer utilizável para rotas do Core até vencer ou ser consumido. A revogação de emergência também pode usar `revokedSessions` no registro.

O catálogo contém apenas a interseção de ferramentas registradas e autorizadas. O seletor diferencia verbos de criação, edição, conclusão e consulta. O ToolCallPlanner recebe o esquema selecionado e contexto. O Host revalida a chamada e devolve os dados. O Core exige correlação da interpretação com o ID da chamada. Recusa, falta de planejamento e confirmação pendente usam avisos controlados no modo v2. Consultas bem-sucedidas usam o provedor para redigir a resposta. Instruções do prompt não garantem fidelidade de texto livre. Verifique o modelo efetivo com dados sintéticos, inclusive títulos contendo instruções maliciosas. A confirmação ocorre fora do modelo e o chat não recebe uma segunda mensagem de conclusão automática.

## Portainer e publicação controlada

1. Registre as imagens atuais, versões de configs, stack e backup dos bancos. Verifique o webhook do Core. Na [execução 50290788968](https://github.com/healthdevio/projeto-itia-dois/actions/runs/50290788968) o webhook do Core retornou 404 e o do Web retornou 204. Confira o serviço e atualize `PORTAINER_WEBHOOK_CORE` se necessário. O workflow cobre core e web. A inclusão ou atualização do serviço registry e das configs requer reaplicação da stack. Não exponha URLs dos webhooks.
2. A Base Global canônica íntegra é pré-requisito para todo turno, inclusive standalone. Antes de ativar a integração, também publique uma base de escopo host com `hostId=host_agendalec`; sem ela, a requisição integrada falha antes do provider, enquanto standalone e outras integrações continuam isolados. O pipeline existente exporta `createKnowledgeBase`, `createCandidateRelease`, `processReleaseDocuments`, `validateKnowledgeRelease` e `publishValidatedRelease`. Porém, a imagem de produção não contém CLI para executar o pipeline privado nem consulta RAG privada. Use conteúdo aprovado sem dados de usuários e embeddings reais, mas só após fornecer um job/CLI operacional auditado. Não copie publicações sintéticas da demonstração.
3. Em Portainer crie as configs externas `omnia_hosts_v1` a partir de `apps/docker/pw2c/registry.example.json` e `omnia_route_v1` a partir de `apps/docker/pw2c/omnia-registry.map`. A configuração inicial allowlist contém somente `list_upcoming` e `search_records`; `maxTools` está em 10. Não inclua valores secretos no JSON. O arquivo referencia `OMNIA_SECRET_AGENDA_API` e `OMNIA_SECRET_AGENDA_SIGN`, que a stack gerada mapeia das variáveis de Portainer `REGISTRY_AGENDA_API` e `REGISTRY_AGENDA_SIGN`. Em atualizações use novos nomes de configs imutáveis e troque as referências correspondentes.
4. Na raiz rode `powershell -NoProfile -File apps/docker/pw2c/registry-stack.ps1`. Revise o YAML produzido e use-o na stack existente `projeto-itia-2`, com rede externa `saudehd_network` e nó compute01. O comando só renderiza texto. Preserve as variáveis obrigatórias da stack base e use imagens Web e Core compatíveis por digest. Os dois processos Core usam o mesmo PostgreSQL do Omnia. Aplique migrations de forma serializada e verifique os logs antes de iniciar o segundo processo. Dimensione conexões e memória para o serviço adicional. Mantenha uma réplica por processo para SSE.
5. Mantenha o Core pÃºblico com os padrÃµes da stack base e nÃ£o configure nele chaves de integraÃ§Ã£o. Crie o secret externo imutÃ¡vel `omnia_registry_credentials_v1` no Swarm: um objeto JSON que associa cada referÃªncia `OMNIA_SECRET_*` do registro ao seu valor. Monte-o somente no serviÃ§o registry; nÃ£o passe credenciais por variÃ¡veis de ambiente. Restrinja o acesso a secrets e serviÃ§os. NÃ£o coloque segredos no frontend, na imagem ou em arquivos versionados.
6. No AgendaLec siga `docs/omnia.md`. Aplique a migration e os grants antes de ativar a API v2. Use uma origem piloto restrita, cadastrada de forma exata no registro, para limitar também as leituras. Com v2 ligado as leituras ficam disponíveis a todas as sessões elegíveis naquela origem.
7. Após autorização de publicação, confirme saúde individual do registry dentro da rede, revisões de core e web e conectividade HTTPS do registry até o AgendaLec. O health público continua apontando para o Core público. Valide certificados, DNS e ausência de redirecionamentos ou desafios HTML. Um POST JSON sem credencial a context deve ser recusado. A prova positiva exige uma sessão autorizada e o ciclo real de ferramenta.

| Portainer do Omnia na stack gerada             | Ambiente do serviço registry                                                         | API AgendaLec                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| secret externo `omnia_registry_credentials_v1` | chave `OMNIA_SECRET_*` referenciada no registro, carregada do arquivo secreto JSON   | OMNIA_GATEWAY_KEY                                      |
| definido pelo gerador                          | `OMNIA_REGISTRY_CREDENTIALS_FILE=/run/secrets/omnia_registry_credentials.json`       | OMNIA_HOST_KEY                                         |
| definido pelo gerador                          | HOST_ADAPTER=registry, HOST_CONTEXT_ENABLED=1, KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared | OMNIA_SHARED_EMBED=v2                                  |
| definido pelo gerador                          | NVIDIA_TOOL_CALLING_ENABLED=1, OMNIA_REGISTRY_FILE=/run/omnia/registry.json          | BETTER_AUTH_URL=https://agendalec.aleczon.dpdns.org    |
| cadastro de ferramentas                        | tools e maxTools no registro                                                         | OMNIA_WRITE_USERS vazio ou UUIDs separados por vírgula |

Use segredos aleatórios distintos de 32 bytes em hex. Preserve SESSION_SECRET, DATABASE_URL, AI_PROVIDER=nvidia, NVIDIA_API_KEY, modelo e orçamentos válidos. Verifique suporte a tool_calls em streaming. Os padrões são HOST_CONTEXT_TIMEOUT_MS e HOST_EXECUTION_TIMEOUT_MS de 5000, HOST_CONTEXT_MAX_BYTES de 32768, HOST_CONTEXT_MAX_TOOLS de 50 e HOST_EXECUTION_MAX_OUTPUT_BYTES de 16384. O modo HTTP estático usa HOST_HTTP_BASE_URL e HOST_HTTP_API_KEY. No registry a URL HTTPS e a referência da chave vêm do registro. Não habilite o gateway estático. O Nginx mantém buffering desligado no SSE. As chamadas do iframe e do pai são de mesma origem em seus respectivos documentos. Não amplie CORS.

## Reprodução e evidência local

Com os repositórios irmãos, dependências instaladas e Docker, prepare o banco descartável do AgendaLec conforme o CI com migrations, grants e login agenda_runtime, sem BYPASSRLS. Rode o build de produção do AgendaLec. No PowerShell do Omnia defina AGENDA_TEST_URL para a conexão local em 127.0.0.1 com banco agendalec_test, DB_SSL=false, OMNIA_TEST_PLAYWRIGHT para a URI file do módulo Playwright e OMNIA_CHROMIUM para o executável Chromium. As portas 3027 e 43100 a 43103 devem estar livres.

```powershell
powershell -NoProfile -File apps/chat-back/demo/run.ps1 -AgendaLec
powershell -NoProfile -File apps/chat-back/demo/run.ps1 -Check
```

O primeiro comando injeta os assets do build local no Chromium, troca o endereço do loader por loopback e mantém as chamadas de API reais. Ele cria contas sintéticas e registros no banco de teste fornecido. O banco do Omnia é descartado pelo script. Descarte o banco de teste do AgendaLec ao terminar. O segundo comando verifica o isolamento entre sistemas, replay, suspensão, confirmação, concorrência e cancelamento.

- Passaram a criação de tarefa via REST, confirmação e leitura por SSE, criação de evento no iframe, confirmação no diálogo do AgendaLec, atualização do calendário sem reload e releitura por REST. Nest, SDK, API, Better Auth, PostgreSQL e seletor reais. Argumentos do planner, resposta do modelo e embeddings simulados. O teste não atravessou o Swarm ou a borda pública.
- Core com 363 testes aprovados na suíte padrão e dois opcionais aprovados separadamente com PostgreSQL, inclusive test:message-flow. Cobertura de Host indisponível, limites, falhas e cancelamento de stream com falhas induzidas. Tipos e lint do Core passaram com avisos de lint. Build Web aprovado. Nginx validado com e sem mapa e docker stack config validado nas duas variantes.
- AgendaLec com 64 testes de frontend, sete da API, sete de segurança e CSP e um cenário v2 com duas contas. Testados isolamento, sessão divergente, logout, argumentos inválidos, permissões, cancelamento, decisão concorrente, pesquisa, criação e edição de evento e tarefa, conclusão de tarefa e alteração de título de rotina. A edição manual posterior à proposta foi preservada com recusa HTTP 409. Tipos e build aprovados. O projeto não define script npm de lint.

## Arquivos da integração

| Projeto                          | Caminhos                                                                                                                                                                             |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Omnia, processamento             | `apps/packages/omnia-ai/orchestration/resolution.ts`, `apps/chat-back/src/services/ai/prompt.ts`, `apps/chat-back/src/services/message-processing/message-processing.service.ts`     |
| Omnia, validação                 | `apps/chat-back/test/services/ai/resolution.test.ts`, `apps/chat-back/demo/{registry.mts,agendalec.mts,run.ps1}`                                                                     |
| Omnia, operação                  | `apps/docker/nginx.conf`, `apps/docker/pw2c/{docker-stack.yml,registry-stack.ps1,omnia-registry.map,registry.example.json}`, `docs/agenda-lec.md`                                    |
| AgendaLec, API                   | `server/src/{omnia.js,omniaRegistry.js,security.js}`, `server/prisma/migrations/20261218000100_omnia_actions/migration.sql`, `server/scripts/runtime-grants.sql`, `docker/stack.yml` |
| AgendaLec, interface e validação | `src/App.tsx`, `src/platform/{Access.tsx,Omnia.tsx,planner.ts}`, `server/test/{omnia-fixture.js,omnia-v2.integration.js}`, `docs/omnia.md`                                           |

## Aceite e reversão

Use duas contas de teste com dados diferentes. Confira agenda de hoje e amanhã, fuso, tarefas, rotinas, pesquisa, isolamento do histórico e ausência de conteúdo cruzado. Compare saída e logs por tool_call_id. Confirme recusa de escrita sem autorização. Depois inclua apenas o UUID piloto e as seis ferramentas de proposta. Cancele uma operação e confirme outra duas vezes. Verifique que houve uma única gravação, consulte de novo e confira a UI. Teste logout em outra aba e revogação. Em ambiente isolado, interrompa SSE e simule Host indisponível e lento. Não repita uma escrita com estado incerto. Valide o chat público sem token. Exija respostas fiéis com o provedor real antes de liberar. Remova os registros sintéticos pela interface após revisão.

Para reverter, esvazie OMNIA_WRITE_USERS, desative a entrada no registro e volte o AgendaLec ao modo público sem as opções OMNIA. Restaure a stack base e imagens anteriores, retire a montagem do mapa e desative o serviço registry após drenar as conexões. Verifique chat público, login, calendário e saúde. Preserve dados, recibos e auditoria. Se uma release editorial precisar de reversão use rollbackKnowledgeRelease. Não reverta o volume nem exclua a tabela de propostas.
