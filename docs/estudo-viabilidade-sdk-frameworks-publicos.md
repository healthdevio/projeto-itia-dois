# Estudo de viabilidade: SDKs e frameworks públicos para o Chat Omnia

**Data da pesquisa:** 21/12/2026

**Escopo:** avaliação sem migração, substituição ou remoção de componentes.

**Resultado:** recomendação de PoC isolada com Vercel AI SDK Core para planejamento semântico de ferramentas; manter o pipeline Knowledge e as fronteiras de segurança atuais.

## 1. Resumo executivo

O problema atual mais evidente não é falta de um framework de RAG. O `IAOrchestrator` chama `decideCapability` antes do `ToolCallPlanner`; essa decisão usa expressões regulares e comparação lexical de nomes/descrições. Assim, o modelo só recebe a oportunidade de escolher uma ferramenta depois que o código determinístico já selecionou uma. Uma solicitação semanticamente equivalente, mas com vocabulário diferente do catálogo, pode cair em resposta direta, esclarecimento ou nenhuma chamada de ferramenta.

Recomenda-se fazer uma PoC isolada com **Vercel AI SDK Core** para passar a solicitação original e o catálogo de ferramentas já autorizado ao modelo e permitir que ele escolha uma chamada ou responda sem ferramenta. A ferramenta escolhida continua sendo validada e executada pelo Core/Host atual. A recomendação é limitada a esse experimento; não propõe trocar NestJS, Knowledge, pgvector, a UI ou o transporte SSE.

O SDK público `@projeto-chat-omnia/sdk` também não deve ser removido como um único pacote neste momento: os contratos sob `apps/packages/sdk/contracts` são dependência interna de código de runtime, apesar de o pacote ter uma superfície pública separada. Uma futura aposentadoria do pacote publicado exigiria primeiro separar e renomear esses contratos internos, mapear consumidores externos e testar a compatibilidade.

## 2. Como ler as evidências

- **Código verificado:** constatado por leitura dos arquivos atuais deste repositório; não significa que uma execução de ponta a ponta tenha sido feita nesta análise.
- **Documentação oficial verificada:** funcionalidade, suporte, licença ou status conferidos nas fontes oficiais vinculadas.
- **Testado nesta análise:** nenhum teste de runtime, benchmark ou chamada a modelo foi realizado.
- **Pendente:** precisa de PoC, revisão de lockfile/SBOM, teste de compatibilidade ou confirmação operacional.

Não foram instalados pacotes, executados testes, alterados serviços, acessados dados de produção ou feitas chamadas pagas a provedores externos.

## 3. Arquitetura atual verificada no código

```mermaid
flowchart LR
  UI[chat-omnia: React] -->|REST / SSE| CB[chat-back: NestJS]
  CB --> ID[Cookie/identidade e escopo confiáveis]
  CB --> HC[HostContextService + catálogo autorizado]
  CB --> ORCH[omnia-ai: IAOrchestrator]
  ORCH --> CAP[decideCapability: heurística lexical]
  CAP -->|só após escolher ferramenta| PLAN[ToolCallPlanner / provider]
  ORCH -->|se capability=rag| KNOW[Knowledge]
  KNOW --> SNAP[Publicações Global + Host resolvidas]
  SNAP --> PG[(PostgreSQL + pgvector)]
  PLAN -->|proposta| EXEC[HostToolExecutionService]
  EXEC --> AUTH[catálogo, permissões, schema e contexto]
  AUTH --> HOST[Host Integration]
  HOST -->|resultado| CB
  CB -->|eventos SSE próprios| UI
```

### Componentes e achados

| Área                              | O que existe                                                                                                                                                                                                               | Evidência e implicação                                                                                                                                                         |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `chat-omnia`                      | Interface React consumindo rotas REST/SSE próprias.                                                                                                                                                                        | **Código verificado.** Não há motivo para trocar a UI nesta PoC.                                                                                                               |
| `chat-back`                       | Aplicação NestJS que controla identidade, contexto, catálogo, processamento, provider, confirmação e SSE.                                                                                                                  | **Código verificado.** Deve continuar como ponto de aplicação das políticas.                                                                                                   |
| `omnia-ai`                        | `IAOrchestrator`, `RagOrchestrator`, interpretação de resultados, resolução e interface `ToolCallPlanner`.                                                                                                                 | **Código verificado.** A interface é um ponto natural para experimentar uma estratégia semântica.                                                                              |
| `decideCapability`                | Regras regex para operação e palavras-chave, seguida de pontuação por termos presentes em nome/descrição da ferramenta.                                                                                                    | **Código verificado.** É o gate semântico atual. O planejador não recebe o catálogo completo para escolher de forma independente.                                              |
| Provider NVIDIA/OpenAI-compatible | `fetch` direto para Chat Completions; parser próprio de stream e tool calls; parâmetros específicos de reasoning configuráveis.                                                                                            | **Código verificado.** O endpoint NVIDIA documenta compatibilidade OpenAI; ainda é preciso validar os recursos exatos do modelo e o mapeamento de argumentos no SDK candidato. |
| Host Registry/Integration         | Resolve Host e ferramentas; Core obtém contexto/catálogo; chamada recebe principal confiável.                                                                                                                              | **Código verificado.** A identidade Host e o catálogo autorizado não podem vir da resposta do modelo.                                                                          |
| Execução de ferramentas           | `HostToolExecutionService` confere conversa, catálogo, autorização, argumentos e delega ao Host.                                                                                                                           | **Código verificado.** O modelo apenas propõe a chamada; a camada atual executa os controles. Manter esta fronteira.                                                           |
| Knowledge/RAG                     | Resolução transacional de publicação Global e, conforme política, uma publicação do Host autorizado; orientação global obrigatória com hash; recuperação por pgvector filtrada por IDs de publicação e estado `published`. | **Código verificado.** É uma proteção e regra de produto própria; frameworks não devem receber poder para escolher escopo.                                                     |
| SDK `@projeto-chat-omnia/sdk`     | Entradas públicas `client`, `embed`, `server`, `host`; contratos compartilhados são importados diretamente por caminhos internos em `omnia-ai`, Knowledge e `chat-back`.                                                   | **Código verificado.** Remover o diretório inteiro quebraria imports internos. Separar a API pública dos contratos internos antes de eventual retirada.                        |
| Node e módulos                    | Runtime de container Node 26; aplicações usam ESM/TypeScript. SDK declara Node `>=18`.                                                                                                                                     | **Código verificado.** Os requisitos atuais das versões candidatas devem ser confirmados pelo lockfile e CI da PoC.                                                            |

### Fluxo da decisão semântica hoje

1. `MessageProcessingService` obtém a identidade, o contexto Host, o catálogo de ferramentas e o snapshot Knowledge autorizado.
2. O `IAOrchestrator` chama `decideCapability` com a mensagem e ferramentas.
3. Se a heurística seleciona `tool`, chama `ToolCallPlanner` para completar os argumentos da ferramenta escolhida.
4. O Core valida a proposta e delega a execução a `HostToolExecutionService`.
5. Na volta, o resultado é associado à chamada e a IA pode formular a resposta.

Portanto, dar ao modelo o catálogo de ferramentas apenas no passo 3 ainda não resolve o roteamento: a escolha lexical já aconteceu. A hipótese da PoC é substituir o gate por uma decisão do modelo limitada ao catálogo permitido da conversa, com saída explícita de `no tool`/resposta direta quando apropriado.

## 4. Comparação de candidatos

| Candidato                                                   | Onde ajuda                                                                        | Compatibilidade / vantagens                                                                                                                                                                                                                               | Custos e riscos                                                                                                                                                                                                                                                                                                                  | Avaliação para este projeto                                                                                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Vercel AI SDK Core** (`ai`, provider compatível OpenAI)   | Geração, streaming, chamadas de ferramenta e loops de ferramenta.                 | Abstração relativamente estreita; documentação contempla providers OpenAI-compatible e configuração de endpoint; funciona no lado servidor Node. Node 26/ESM é compatível com os requisitos publicados atuais consultados. Licença Apache-2.0 no SDK OSS. | Novo ciclo de abstração e conversão entre formatos de tool call/SSE; confirmar suporte às opções NVIDIA de reasoning e compatibilidade com o endpoint/modelo atual. O AI SDK UI mudaria a borda de interface e não faz parte da proposta.                                                                                        | **Melhor candidato para PoC pequena**, por atacar diretamente escolha de ferramenta e streaming sem exigir substituir RAG ou NestJS. Não comprovado contra NVIDIA ainda. |
| **LangChain.js** (`langchain`, `@langchain/core`, provider) | Agentes, chamadas de ferramenta, middleware, streaming, retrievers e integrações. | Ecossistema amplo; `ChatOpenAI` aceita endpoint `base_url` customizado; há integração de vector store pgvector. MIT no core; cada pacote/conector deve ter sua licença conferida.                                                                         | Superfície de APIs e dependências maior; pode duplicar loops/agentes/retrievers já existentes. O PGVectorStore genérico não modela automaticamente publicações imutáveis, hashes e filtros de autorização deste Knowledge. Há advisories que exigem revisar versão exata e árvore transitiva.                                    | **Segundo candidato**, se a necessidade crescer para workflows/agents mais extensos. Para a necessidade atual, acrescenta mais abstração que a PoC com AI SDK.           |
| **Mastra** (`@mastra/core`, storage e módulos)              | Plataforma de agentes, workflows, observabilidade e RAG.                          | Integração documentada com Postgres/pgvector, filtros e providers, e pode operar como camada de aplicação Node. Núcleo Apache-2.0, mas diretórios `ee/` usam licença Enterprise.                                                                          | Mais abrangente que o problema; overlap com NestJS, Knowledge e orquestração própria. A documentação consultada marca parte da área Knowledge como alpha. Histórico de incidente de supply chain em uma versão específica reforça a necessidade de verificar proveniência, lockfile e advisories de cada versão.                 | **Não recomendada para a primeira PoC**; custo de integração e governança maior. Reavaliar se workflows visuais/gerência de agentes virarem requisito.                   |
| **MCP TypeScript SDK**                                      | Protocolo padronizado de tools/resources entre clientes e servidores.             | Adequado como adapter/protocolo de integração Host; SDK oferece client/server e transportes.                                                                                                                                                              | Não é planejador semântico, camada RAG nem substituto da autenticação Host. A adoção acrescenta protocolo, ciclo de vida de sessão, OAuth/transport e fronteiras de multi-tenant. Advisories anteriores incluem audience, isolamento de sessão/transport e replay; conferir patches e não compartilhar instâncias entre tenants. | **Fase posterior opcional** para padronizar integrações de Hosts. Não resolve sozinho por que a IA não escolhe `create_event`.                                           |
| **LlamaIndex.TS**                                           | Framework de indexação e RAG.                                                     | MIT; historicamente oferece readers, indexes, query engines e providers.                                                                                                                                                                                  | Repositório TS foi arquivado pelo mantenedor em 30/04/2026 e está somente leitura/deprecated. Isso reduz manutenção para uma adoção nova.                                                                                                                                                                                        | **Descartar para novo investimento**. A licença permissiva não compensa o status de manutenção.                                                                          |
| **Provider OpenAI-compatible atual + APIs próprias**        | Baseline de chamada ao modelo, tools e SSE.                                       | Sem dependência de framework; preserva controle e parâmetros específicos NVIDIA.                                                                                                                                                                          | Mantém custos de manutenção do parser, retry, streaming e semântica de tools próprios; roteamento lexical ainda é responsabilidade de `omnia-ai`.                                                                                                                                                                                | **Manter como baseline e fallback** durante PoC; não precisa ser removido para medir AI SDK.                                                                             |

Fontes oficiais de status/licença e funcionalidade estão em [AI SDK](https://ai-sdk.dev/docs/foundations/providers-and-models), [provider OpenAI do AI SDK](https://ai-sdk.dev/providers/ai-sdk-providers/openai), [LangChain JS chat models](https://docs.langchain.com/oss/javascript/integrations/chat), [LangChain releases](https://github.com/langchain-ai/langchainjs/releases), [Mastra releases](https://github.com/mastra-ai/mastra/releases), [Mastra RAG](https://mastra.ai/docs/rag/overview), [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) e [LlamaIndexTS arquivado](https://github.com/run-llama/LlamaIndexTS).

## 5. Recomendação de arquitetura

### Recomendado para a PoC

- Criar um adapter de planner por trás da interface `ToolCallPlanner` ou uma nova interface de decisão semântica, dentro de pacote/diretório isolado e com feature flag.
- Enviar ao modelo a mensagem original, o contexto de conversa estritamente necessário e **somente as ferramentas que o catálogo Host já autorizou**. Não enviar outros Hosts nem permitir que o modelo defina `hostId`, tenant, usuário, publicações Knowledge ou principal.
- Permitir ao modelo escolher uma ferramenta do conjunto, propor argumentos ou não chamar nenhuma. Validar novamente nome, JSON Schema, limites, conversa, identidade e permissão no Core antes de executar.
- Usar o AI SDK apenas para generation/tool-call e, se útil, abstração de stream. Converter os chunks para os eventos SSE que `chat-omnia` já espera; manter o contrato HTTP/SSE próprio.
- Preservar `HostToolExecutionService` e a confirmação de escrita no Host. Nenhuma ferramenta com efeito colateral deve ser executada diretamente pelo SDK/framework.
- Preservar o fluxo de Knowledge como está. O modelo recebe apenas os trechos já recuperados dentro do snapshot permitido; a recuperação nunca aceita um host/tenant sugerido pelo modelo.
- Comparar saída do planejador atual e do candidato usando as mesmas solicitações sem invocar writes reais.

### RAG: reuso sem ceder o controle de escopo

Mastra, LangChain e LlamaIndex oferecem abstrações de retrieval, mas o esquema Omnia contém semântica adicional: releases publicados e imutáveis, uma orientação Global obrigatória validada por hash, no máximo uma publicação privada do Host e filtros por publicação. O pgvector guarda embeddings com dimensão 2048 e a busca recebe `ResolvedKnowledgePublication[]` como filtro obrigatório.

Recomendação: não migrar tabela, vector store, embedding ou pipeline de publicação. Se a PoC precisar de uma interface de retriever do framework, implementar um adapter que chama o Knowledge atual depois de receber o snapshot resolvido pelo backend. O framework não deve resolver o Host, buscar sem restrição nem decidir qual base privada usar.

### MCP: papel adequado

MCP pode padronizar como um Host expõe ferramentas no futuro, mas deve ficar atrás do adapter de Host e receber um principal/autorização derivados do Core. O servidor MCP não deve aceitar credenciais do modelo como autenticação, fazer token passthrough, nem compartilhar sessão/transport de modo que um tenant veja recursos de outro. A especificação de autorização HTTP define audience e validação de token como controles importantes; MCP não substitui o auth atual do Omnia.

## 6. O que aconteceria se o SDK atual fosse removido

**Remover o pacote todo hoje é incompatível com a arquitetura atual.** Imports por caminho relativo apontam para `apps/packages/sdk/contracts` em pelo menos `omnia-ai`, `knowledge` e `chat-back`. Esses contratos cobrem pedidos/respostas de orquestração, Knowledge, resolução e tool calls. O identificador `@projeto-chat-omnia/sdk` e os entrypoints publicados são apenas uma parte da função desse diretório.

Uma eventual separação deveria acontecer em etapas:

1. Inventariar consumidores npm/workspaces, exemplos, Host adapters, tipos gerados e histórico de versões.
2. Mover os contratos internos para um pacote privado claro, por exemplo `@omnia/contracts`, mantendo a API pública versionada do SDK.
3. Trocar imports internos de forma coordenada e validar build/conformance dos contratos.
4. Publicar uma versão de transição do SDK com avisos e compatibilidade documentada.
5. Só considerar aposentadoria depois de medir uso e confirmar que nenhum consumidor real depende dos entrypoints.

Não é uma tarefa da PoC semântica e não se recomenda fazê-la junto com a avaliação de framework.

## 7. PoC isolada proposta

**Não implementada nesta análise.** Deve usar pacote/diretório de demonstração sem mudar o serviço publicado, banco de produção ou credenciais.

### Escopo técnico

- Um adapter AI SDK Core com provider OpenAI-compatible apontando para mock em testes automatizados.
- Catálogo sintético de ferramentas de leitura e escrita; ferramentas de escrita substituídas por spy/mock que nunca chama um Host real.
- Duas identidades sintéticas (`host_alpha` e `host_beta`) e conteúdo Knowledge sintético diferente por Host, mais uma orientação Global comum.
- Testar mensagens parafraseadas, ambíguas, não relacionadas e com instruções maliciosas para escolher outro Host.
- Comparar `decideCapability` atual e planner semântico no mesmo conjunto versionado de casos.
- Adaptar streaming para eventos existentes em memória e conferir cancelamento/desconexão, sem trocar a UI.
- Para compatibilidade NVIDIA, primeiro validar formato de Chat Completions, chamada de ferramenta e opções específicas contra documentação e fixtures; eventual smoke test real seria uma etapa separada, manual e com credencial/custo aprovados. Não incluído agora.

### Critérios de aceitação

1. Perguntas semanticamente equivalentes acionam a ferramenta correta apesar de não repetirem o nome/descrição literal; perguntas sem ação disponível não inventam uma chamada.
2. O modelo só recebe o catálogo filtrado da identidade sintética corrente; tentativas de mudar `hostId`/tenant no prompt não alteram o escopo.
3. Schema inválido, ferramenta fora do catálogo, conversa incompatível e permissões ausentes são rejeitados antes do Host executor.
4. Writes continuam sujeitos ao fluxo atual de confirmação e ao retorno explícito do Host; a PoC não faz escrita real.
5. Conhecimento de alpha não aparece ao beta e vice-versa; a orientação Global exigida permanece presente; consultas usam apenas o snapshot de publicação esperado.
6. Eventos SSE observáveis pela interface conservam nomes, ordem e payloads relevantes; desconexão cancela a geração e a ferramenta quando suportado.
7. Não há alterações no banco/protocolo de produção nem um segundo vector store.
8. Lockfile, licença por pacote, origem/proveniência, advisories e SBOM foram revisados; findings high/critical recebem correção ou decisão documentada antes de qualquer promoção.
9. São registrados precisão de seleção, chamadas desnecessárias, taxa de esclarecimento, latência, tokens/custo estimado e diferenças de resposta, com mocks antes de qualquer chamada paga.

## 8. Plano incremental caso a PoC passe

| Etapa                    | Trabalho                                                                                                | Saída para avançar                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 0 — Baseline             | Congelar corpus de solicitações e decisões atuais; registrar contratos de tool call, Knowledge e SSE.   | Baseline reexecutável sem modelo pago.                     |
| 1 — Adapter isolado      | Implementar AI SDK Core atrás da interface e flag, com provider mock.                                   | Critérios de isolamento, schema e SSE aprovados.           |
| 2 — Comparação           | Rodar corpus sintético e comparar com heurística; analisar falsos positivos/negativos e custo estimado. | Melhora sem regressão nos controles.                       |
| 3 — NVIDIA compatibility | Verificar tool calling e reasoning/stream com modelo/endpoints exatos por procedimento controlado.      | Compatibilidade e custo observados; exceções registradas.  |
| 4 — Canário de teste     | Ativar em Host de teste com dados sintéticos e fallback desativável.                                    | Métricas e auditoria aceitáveis.                           |
| 5 — Decisão de produto   | Rever evidências, segurança, operação e dependência de provider.                                        | Aprovação explícita antes de qualquer mudança de produção. |

Não inclui migração de banco, troca de RAG, substituição do Host Registry, retirada do SDK, publicação, deploy ou remoção do planner antigo.

## 9. Riscos, dependências e pontos pendentes

| Risco/pendência                                                                                       | Mitigação/ação                                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider anuncia tool calls, mas modelo ou servidor compatível não respeita schema/stream exatamente. | Fixture de contrato e PoC com endpoint/modelo exatos; manter provider atual como fallback.                                                                      |
| A camada semântica pode escolher ferramenta errada ou ser induzida por prompt.                        | Catálogo mínimo e autorizado, validação rígida, confirmação de efeitos colaterais, limites de iteração e auditoria.                                             |
| Framework abstrato pode alterar chunks/erros/reasoning no SSE.                                        | Adapter explícito para contrato próprio; testes de contrato antes de canário.                                                                                   |
| Recuperação ou contexto cross-tenant.                                                                 | Escopo continua derivado de identidade verificada; snapshot privado permanece no Knowledge. Testes com duas identidades sintéticas.                             |
| Cadeia de dependências/licenças/advisories.                                                           | Fixar versões exatas, revisar licença de cada pacote, lockfile, SBOM, provenance e `npm audit` na PoC. Nenhuma dessas verificações foi executada nesta análise. |
| Frameworks têm versões rápidas e Node/runtime podem evoluir.                                          | Revalidar matriz de suporte no momento de implementar e usar o Node 26 do container como runtime real.                                                          |
| Custos de modelo externos.                                                                            | Mocks por padrão; orçamento/credencial e autorização separados para qualquer smoke test NVIDIA.                                                                 |
| Contratos internos misturados com SDK externo.                                                        | Separação de contratos antes de uma retirada do pacote; não acoplar com PoC.                                                                                    |
| Segurança do MCP em ambiente multi-tenant.                                                            | Adoção posterior e isolada, com audience/token validation e sessões/transportes segregados.                                                                     |

### Fontes de segurança consultadas

- [GitHub Security Advisories do LangChain.js](https://github.com/langchain-ai/langchainjs/security/advisories) — revisar afetados e corrigidos para cada pacote/versionamento escolhido.
- [GitHub Security Advisories do Vercel AI SDK](https://github.com/vercel/ai/security/advisories) — as ocorrências consultadas incluem componentes opcionais de harness/sandbox; conferir escopo por pacote.
- [GitHub Security Advisories do Mastra](https://github.com/mastra-ai/mastra/security/advisories) — inclui aviso de supply chain para uma versão específica; não generalizar para todas as versões.
- [GitHub Security Advisories do MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk/security/advisories) e [especificação de autorização](https://modelcontextprotocol.io/specification/draft/basic/authorization) — atenção a audience, isolamento e credenciais.

## 10. Referências oficiais principais

- [AI SDK: providers e modelos](https://ai-sdk.dev/docs/foundations/providers-and-models)
- [AI SDK: provider OpenAI e `baseURL`](https://ai-sdk.dev/providers/ai-sdk-providers/openai)
- [AI SDK: documentação Node.js](https://ai-sdk.dev/docs/getting-started/nodejs)
- [LangChain.js: integrações de chat e endpoint customizado](https://docs.langchain.com/oss/javascript/integrations/chat)
- [LangChain.js: releases](https://github.com/langchain-ai/langchainjs/releases)
- [Mastra: RAG](https://mastra.ai/docs/rag/overview)
- [Mastra: releases](https://github.com/mastra-ai/mastra/releases)
- [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- [MCP: autorização HTTP](https://modelcontextprotocol.io/specification/draft/basic/authorization)
- [LlamaIndexTS: repositório arquivado/deprecated](https://github.com/run-llama/LlamaIndexTS)
- [LlamaIndexTS: licença MIT](https://github.com/run-llama/LlamaIndexTS/blob/main/LICENSE)
- [NVIDIA API Catalog: Nemotron Super VL](https://build.nvidia.com/nvidia/nemotron-3-super-120b-a12b)
