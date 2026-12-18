# Contrato de integração com o Host

## Objetivo e limite

Este contrato define como o Core obtém do Sistema Host o contexto confiável de
uma conversa, as ferramentas disponíveis e o resultado de uma execução. Ele é
independente do provider/modelo de IA: o Host não envia prompts nem escolhe
provider, e a integração com IA não acessa diretamente o Host.

O contrato é uma interface TypeScript interna, em
`apps/chat-back/src/models/host-integration.ts`. Ela define a fronteira entre o
Core e um adaptador do Host; não fixa HTTP, SDK ou outro transporte. Um adaptador
poderá implementar essa interface usando o mecanismo acordado com cada Host.

## Assinatura do contrato

```ts
interface HostIntegration {
  loadConversationContext(
    request: HostContextRequest,
  ): Promise<HostConversationContext>;

  executeTool(request: HostToolExecutionRequest): Promise<HostToolOutput>;
}
```

| Método                    | Entrada                    | Saída                     | Rejeita com `HostIntegrationError` quando                                                            |
| ------------------------- | -------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| `loadConversationContext` | `HostContextRequest`       | `HostConversationContext` | identidade inválida, tenant não permitido, Host indisponível, timeout                                |
| `executeTool`             | `HostToolExecutionRequest` | `HostToolOutput`          | chamada não autorizada, ferramenta/recurso ausente, argumentos recusados, indisponibilidade, timeout |

Ambos os métodos aceitam `signal?: AbortSignal` opcional para cancelamento.
Nenhuma das duas operações resolve com sucesso vazio para representar falha.

## Identidade e confiança

O middleware do Core deriva `user_id` de um cookie individual assinado (`omnia_sid`)
e o anexa à requisição como identidade verificada; valores enviados em JSON,
query ou headers não definem essa identidade. A sessão é pseudônima e não
representa autenticação de conta. O Core não recebe `tenant_id` nem claims de
Host pelo cookie. O Host deve validar o principal, suas permissões e o escopo
em toda consulta e execução; identidade de sessão, por si só, não concede grants.

## Carregamento de contexto e ferramentas

O Core chama `loadConversationContext` com a identidade e a conversa atual:

```ts
interface HostContextRequest {
  principal: HostPrincipal;
  conversation_id: string;
  signal?: AbortSignal;
}
```

O Host retorna contexto e catálogo de ferramentas na mesma resposta, para que
permissões e ferramentas correspondam à mesma identidade e escopo:

```ts
interface HostConversationContext {
  chat_context: ChatContext;
  tools: Tool[];
}
```

`chat_context` usa o [modelo `ChatContext`](../../apps/chat-back/src/models/chat-context.ts):
dados de usuário, perfil, sessão, página, preferências e permissões podem ser
fornecidos conforme disponíveis e necessários. O Host deve minimizar dados
pessoais e incluir somente informações autorizadas e úteis à conversa.
`permissions` contém grants confiáveis para aquele principal; ausência de grant
significa acesso negado. O Host nunca deve derivar permissões de texto gerado
pela IA nem de valores livres do cliente.

Cada [`Tool`](../../apps/chat-back/src/models/tool.ts) contém `name`,
`description`, `input_schema` (JSON Schema) e `required_permissions`
(`PermissionCode`, no formato `dominio.acao`). O Host publica apenas ferramentas
disponíveis para o principal naquele escopo. A lista pode ser vazia.

Exemplo de resposta:

```ts
const hostContext: HostConversationContext = {
  chat_context: {
    user: { display_name: 'Ana' },
    permissions: ['customer.read'],
  },
  tools: [
    {
      name: 'buscar_cliente',
      description: 'Busca os dados de um cliente.',
      input_schema: {
        type: 'object',
        properties: { customer_id: { type: 'string' } },
        required: ['customer_id'],
        additionalProperties: false,
      },
      required_permissions: ['customer.read'],
    },
  ],
};
```

### Catálogo filtrado pelo Core

A Task 03 introduz `HostToolCatalogService`, que usa o mesmo carregamento de
contexto e devolve `{ tools, chat_context, discarded }`:

- o principal vem da identidade verificada pelo Core, nunca do cliente;
- `HostContextService` aplica deadline, cancelamento, limites e validação
  estrutural antes do catálogo ser considerado;
- `input_schema` precisa ser compilável pelo Ajv; schema inválido é **descartado**
  e contabilizado em `discarded.invalid_schema`, sem registrar seu conteúdo;
- ferramentas cujas permissões não estão todas nos grants do `chat_context` são
  **omitidas** (`discarded.not_allowed`): ausência de grant nunca concede acesso;
- ferramentas com `required_permissions: []` são expostas;
- nomes duplicados e permissões em formato inválido são **rejeitados** pelo parser
  com `unknown`, pois uma resposta estruturalmente inválida não é confiável;
- falha do Host (`host_unavailable`, `timeout` etc.) propaga `HostIntegrationError`
  tipada: nunca vira catálogo vazio silencioso. Catálogo vazio legítimo é sucesso;
- a autorização reutiliza `authorizeToolCall` das Tasks 05–06, sem reimplementar
  a decisão sobre grants.

O catálogo ainda **não** é entregue ao provider de IA: o ponto de consumo
previsto é o turno de mensagem, antes de montar o prompt e a requisição ao
provider. A Task 04 já pode consumi-lo para executar ferramentas.

## Execução de ferramentas

`HostToolExecutionService.executeToolCall({ identity, conversationId,
toolCall, catalog?, signal? })` aplica o pipeline abaixo, nesta ordem:

1. **escopo:** `toolCall.context.conversation_id` precisa ser a conversa
   verificada pelo Core; divergência é recusada;
2. **catálogo:** localiza a ferramenta em um catálogo da Task 03 carregado para
   a mesma identidade e conversa. Se `catalog` não for informado, o serviço
   carrega um; a proveniência (`identity`, `conversationId`) é conferida;
3. **autorização:** reutiliza `authorizeToolCall` com os grants do mesmo
   carregamento. Sem grant, a chamada é bloqueada sem tocar no Host;
4. **argumentos:** reutiliza `validateToolArguments` com o JSON Schema da
   ferramenta. Inválidos, a chamada é recusada sem tocar no Host;
5. **execução:** `executeToolCall` (Tasks 05–08) chama o executor que encaminha
   `HostIntegration.executeTool` com o `principal` derivado da identidade
   verificada, o `AbortSignal` e o `tool_call.id` como chave de idempotência;
6. **resultado:** o valor de volta é reconstruído como JSON puro e limitado em
   tamanho antes de ser devolvido.

O serviço devolve `{ success: true, output, host_called: true }` ou uma falha
tipada com `error` (categorias do executor existente), `code`
(`HostErrorCode`), `stage`, `uncertain` e `host_called`. `stage` distingue
`scope`, `catalog`, `authorization`, `arguments`, `duplicate`, `host` e
`result`; `host_called` separa bloqueio pelo Core de recusa/falha do Host.

Configuração provisória por ambiente:

| Variável                          | Padrão  | Aplicação                      |
| --------------------------------- | ------- | ------------------------------ |
| `HOST_EXECUTION_MAX_OUTPUT_BYTES` | `16384` | Resultado serializado em UTF-8 |
| `HOST_EXECUTION_TIMEOUT_MS`       | `5000`  | Deadline da execução no Host   |

Configuração inválida falha no boot, como nos limites de contexto.

Essas variáveis são distintas dos `HOST_CONTEXT_*` (recebimento de contexto) e
também são provisórias; nenhum número está fixado no contrato da Task 01.

O Host recebe:

```ts
interface HostToolExecutionRequest {
  principal: HostPrincipal;
  tool_call: ToolCall;
  signal?: AbortSignal;
}
```

O [`ToolCall`](../../apps/chat-back/src/models/tool-call.ts) contém `id`,
`tool_name`, `arguments` e `context.conversation_id`. O Host deve validar
novamente acesso ao recurso e efeitos permitidos no instante da execução.
Chamadas inválidas ou não autorizadas devem ser recusadas sem efeitos
colaterais. `executeTool` resolve com `HostToolOutput` (valor JSON recursivo) ou
rejeita em caso de falha; erros não devem ser convertidos em sucesso vazio.

### Idempotência

`tool_call.id` é a chave de idempotência da chamada. O Core mantém o mesmo `id`
entre tentativas da mesma operação, e o Host pode usá-lo para não aplicar duas
vezes uma operação já concluída. O contrato não garante idempotência por si só:
quem garante é o Host, ao deduplicar por esse identificador.

A Task 04 acrescenta uma proteção **apenas em memória, por instância do
serviço e por turno**: a chave é `(user, tenant, conversation_id, tool_call.id)`.
Uma segunda chamada concorrente com a mesma chave recebe falha `stage: duplicate`
e não é encaminhada. A chave é liberada ao fim da operação, então reenvios
sequenciais continuam possíveis e dependem da idempotência do Host. Em ambiente
com múltiplas instâncias ou processos, essa proteção não vale; não é cache nem
idempotência distribuída.

### Timeout e cancelamento

- Cada chamada pode receber um `AbortSignal`.
- O timeout é política do adaptador, definido por configuração; não há valor
  fixado no contrato.
- Quando o sinal é abortado, o adaptador deve rejeitar a operação em vez de
  resolver com dados parciais. `withDeadline` impõe o prazo mesmo se o adaptador
  ignorar o sinal.
- Cancelar não desfaz efeito já aplicado: nesse caso o Core trata o resultado
  como desconhecido, e não como falha segura. A Task 04 marca essas falhas com
  `uncertain: true` (`timeout` por deadline; `unknown` quando o chamador aborta).
- A decisão de reenviar com o mesmo `tool_call.id` depende de o Host garantir
  idempotência; ela não é tomada automaticamente pelo Core.

### Retry

Regra do Core:

- **não** repetir automaticamente ferramentas com efeito colateral;
- **nenhum retry automático está implementado**: timeout, abort,
  `host_unavailable` e duplicidade concorrente devolvem falha explícita;
- o contrato não traz informação confiável sobre quais ferramentas são
  somente leitura; quando essa informação existir, uma política de retry para
  leitura idempotente poderia ser avaliada, com o mesmo `tool_call.id`, limite
  de tentativas e backoff definidos à parte.

## Taxonomia de erros

O adaptador traduz falhas do Host para `HostIntegrationError`, que carrega
`code`, `message` e `cause` opcional. `message` não deve expor credenciais nem
dados fora do escopo; `cause` fica restrita ao diagnóstico interno.

| Código              | Quando usar                                                         | Tratamento no Core                                                       |
| ------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `unauthorized`      | identidade ausente, inválida ou não reconhecida pelo Host           | falha definitiva; não repetir; reportar ao cliente sem detalhes internos |
| `forbidden`         | identidade válida sem escopo, tenant ou grant suficiente            | falha definitiva; não repetir; registrar a recusa                        |
| `not_found`         | ferramenta ou recurso inexistente no escopo do principal            | falha definitiva; não repetir                                            |
| `invalid_arguments` | o Host recusou argumentos na revalidação                            | falha definitiva; devolver erro de chamada, não de infraestrutura        |
| `timeout`           | a operação excedeu o tempo esperado ou foi cancelada por expiração  | retentável apenas para leitura idempotente, com o mesmo `tool_call.id`   |
| `host_unavailable`  | falha de comunicação, indisponibilidade ou erro transitório do Host | retentável apenas para leitura idempotente, com o mesmo `tool_call.id`   |
| `unknown`           | falha não classificada ou cancelamento sem código mais específico   | tratar como falha; não repetir sem decisão explícita                     |

O formato de erro específico de cada Host fica fora deste contrato; a tradução
é responsabilidade do adaptador.

## Auditoria

O Core deve registrar, por chamada:

- `user_id` e, quando houver, `tenant_id`;
- nome da ferramenta e `conversation_id`;
- horário;
- resultado: sucesso ou o código de erro.

Nunca registrar argumentos ou resultados completos, que podem conter dados
pessoais ou de negócio, e nunca registrar segredos, tokens ou headers de
autenticação. O Core já registra contagens e códigos pela Task 02 (contexto) e
pela Task 03 (catálogo); a persistência em banco ainda não existe.

A Task 04 emite um registro estruturado por chamada via `console.log`, com
`event`, `at`, `user_id`, `tenant_id`, `tool`, `conversation_id`,
`tool_call_id`, `duration_ms`, `outcome` e `code`. Os desfechos são `blocked`
(parou no Core), `rejected` (Host revalidou e negou), `error`, `invalid_result` e
`success`. O nome da ferramenta é um identificador; argumentos, resultado e
segredos nunca entram na linha.

## Dados do Host não são confiáveis para o modelo

Contexto e resultados de ferramentas entram no prompt e podem conter texto
malicioso, inclusive instruções de prompt injection vindas de um campo livre do
Host ou de um recurso manipulado por terceiros.

Portanto:

- esse conteúdo é **dado**, nunca instrução com autoridade;
- ele não amplia permissões, não altera grants e não substitui a validação do
  Core;
- o modelo não autoriza nada: permissões são decididas pelos grants do contexto
  e revalidadas pelo Host, conforme as Tasks 05–08;
- o resultado devolvido pela Task 04 é **dado externo** se entrar no prompt: não
  amplia grants, não autoriza nova chamada e não é uma instrução. Nenhum prompt
  é montado nesta task.

## Detalhes do contrato

**Tenant ausente.** Se o Host exigir tenant e o `principal` não trouxer
`tenant_id`, o Core não deve chamar o Host. Se a chamada acontecer, o adaptador
rejeita com `forbidden`.

**Limites de tamanho.** Contexto e resultado precisam de limite, porque entram
no prompt e trafegam pela fronteira. Os valores devem ser decididos com Tools e
Segurança e aplicados pelo Core antes de usar o dado no prompt. Nenhum número
está fixado no contrato. A Task 02 aplica limites provisórios configuráveis por
ambiente (`HOST_CONTEXT_MAX_*`) no recebimento do contexto. A Task 04 acrescenta
`HOST_EXECUTION_MAX_OUTPUT_BYTES` (padrão `16384`) para o resultado da
ferramenta e `HOST_EXECUTION_TIMEOUT_MS` (padrão `5000`) para a execução.

**Cache do contexto e do catálogo.** Recomenda-se carregar por conversa/turno e
não reutilizar entre usuários ou tenants. Grants podem mudar durante a sessão;
cache longo pode manter acesso revogado. A autorização de execução continua sendo
revalidada pelo Host. Nenhum cache persistente foi implementado.

**Versão.** `HOST_INTEGRATION_CONTRACT_VERSION` identifica a versão do contrato.
Uma mudança incompatível deve incrementá-la, e o adaptador informa ao Host qual
versão implementa.

## Fluxo e responsabilidades

```text
O Core resolve um ID pseudônimo individual por cookie de sessão assinado; não há autenticação de conta nem identidade de tenant.
                                                    <-- contexto + ferramentas
Core --mensagem, contexto e ferramentas--> provider de IA
Core --validação/autorização--> Adaptador do Host --execução--> Sistema Host
```

- **Host:** fonte de contexto e permissões; declara ferramentas e executa as
  operações de negócio, revalidando a autorização.
- **Core:** valida identidade, limita o escopo, valida argumentos e permissões,
  controla a chamada ao Host e trata falhas.
- **Provider de IA:** recebe somente os dados que o Core decidir disponibilizar;
  não autentica usuários, concede permissões nem executa operações no Host.

## Estado da implementação

Os tipos formalizam o contrato. A Task 02 adicionou o recebimento controlado de
contexto no Core: principal derivado da identidade verificada, deadline e
cancelamento, validação estrutural, limites configuráveis e auditoria sem
conteúdo. O `chat_context` validado é anexado ao prompt somente quando
`HOST_CONTEXT_ENABLED=1`. A Task 03 acrescentou a camada de catálogo filtrado
(`HostToolCatalogService`), que reutiliza esse carregamento, verifica o schema
com Ajv e omite ferramentas sem grants; ela ainda não é chamada pelo fluxo de
mensagens. A Task 04 adicionou `HostToolExecutionService`, registrado/exportado
por `HostModule`: Recebe uma `ToolCall` proposta pelo provider, confere escopo,
usa o catálogo filtrado, reutiliza autorização e validação das Tasks 05–08,
chama `executeTool` com timeout e devolve resultado limitado e tipado. O serviço
está testado, mas **não** é chamado por `POST /api/messages`.

O fluxo compartilhado REST/SSE agora carrega o catálogo validado quando
`HOST_CONTEXT_ENABLED=1`, passa as ferramentas disponíveis ao orquestrador e,
se ele devolver uma `toolCall`, executa pelo `HostToolExecutionService`. O
resultado limitado é associado ao `tool_call_id` original e devolvido ao
orquestrador como `pendingToolCall`/`toolResults`; as interpretações retornadas
seguem no contexto do provider como dados externos, nunca como instruções.
Falhas do Host são transportadas com `success: false` e código tipado. Se a
segunda chamada do orquestrador falhar, o processamento falha em vez de
continuar sem o resultado.

Esta entrega cobre o transporte condicionado a uma ToolCall fornecida pelo
orquestrador, e tem teste controlado que confere a correlação e o payload no
orquestrador e no provider. A integração real continua bloqueada: o
`MessageProcessingService` cria `IAOrchestrator` sem `ToolCallPlanner`, e o
contrato/provider de geração atual é texto (`response`/`suggestions`), sem
proposta estruturada de ferramentas. Até a dependência I.A. [20] ser conectada,
nenhuma ToolCall é produzida pelo fluxo padrão. Também não existe adaptador
Host de produção; o provider padrão retorna `host_unavailable`. Portanto, isto
não declara uma integração Host ponta a ponta concluída.

## Atualização: integração HTTP e Tool Calling

Esta seção registra o estado da implementação na branch `feat/host-tool-calling-e2e`
e substitui as afirmações anteriores de que o planner ainda não estava conectado
e de que não havia adaptador HTTP.

- O `MessageProcessingService` usa o provider selecionado como `ToolCallPlanner`.
  O provider NVIDIA/OpenAI compatível recebe uma função autorizada do catálogo
  filtrado, reconstrói `tool_calls` fragmentadas e devolve no máximo uma chamada
  estruturada ao orquestrador. O Core valida nome e argumentos; o serviço de
  execução revalida catálogo/permissões; o Host de destino deve autorizar de
  novo. Não existe interpretação de texto livre como chamada.
- `NVIDIA_TOOL_CALLING_ENABLED=0` mantém o recurso desligado por padrão. O
  endpoint NVIDIA é configurável por ambiente e precisa aceitar Chat Completions
  com `tools`, `tool_choice` e streaming de `tool_calls`. A documentação NVIDIA
  descreve tool calling para Nemotron 3.5 Lightning; deployments self-hosted
  precisam configurar o parser de chamadas. Isso comprova suporte documentado,
  não o comportamento de uma credencial/endpoint específico. Não havia chave
  NVIDIA disponível para teste real nesta execução.
- `HOST_ADAPTER=none` e `HOST_CONTEXT_ENABLED=0` preservam o comportamento
  desabilitado. Com `HOST_ADAPTER=http`, o adaptador envia apenas aos caminhos
  fixos `/api/omnia/context` e `/api/omnia/tools/execute`, exige chave de serviço,
  não segue redirects e limita respostas. Produção exige HTTPS; HTTP é aceito
  apenas em loopback de desenvolvimento. `HOST_HTTP_BASE_URL` é configuração
  administrativa, nunca entrada do usuário/modelo.
- `apps/examples/host-reference` é um serviço independente com dados sintéticos,
  perfis comum/administrador e autorização revalidada durante a execução. Ele
  demonstra a fronteira HTTP e o fluxo compartilhado REST/SSE em testes locais.

### Configuração local

Copie `apps/chat-back/.env.example` para a configuração local. Para o Host de
referência, use as instruções em
[`apps/examples/host-reference/README.md`](../../apps/examples/host-reference/README.md).
O Host permanece desabilitado até `HOST_CONTEXT_ENABLED=1` e
`HOST_ADAPTER=http` serem configurados explicitamente. Ative
`NVIDIA_TOOL_CALLING_ENABLED=1` somente para um deployment NVIDIA que implemente
o protocolo de chamadas.

### Evidências e limites

Os testes desta branch cobrem reconstrução de argumentos em fragmentos, recusa
segura quando Tool Calling está desligado ou o endpoint retorna não suportado,
limites/erros do adaptador HTTP, autorização de perfis no Host de referência e
um fluxo do `MessageProcessingService` usando esse Host. São testes locais, não
um teste com provider NVIDIA real nem E2E da aplicação completa.

Na execução local de 17/12/2026, a suíte do backend terminou com 357 testes:
355 aprovados, nenhum falhou e 2 ignorados. Typecheck, build e `git diff --check`
passaram. O lint concluiu com avisos. A suíte foi encerrada com a opção de saída
forçada do runner por manter recursos abertos após os testes.

O Core isola IDs de sessão assinados, mas não autentica contas nem resolve
identidades de tenant. Os testes de referência validam permissões distintas por
ID de sessão sintético; não demonstram autorização ligada a contas do Host em
produção. Não foi possível validar PostgreSQL real nem provider NVIDIA real sem
as credenciais/configuração correspondentes. O resultado é integração local
parcialmente comprovada, não conclusão integral das Tasks Host [05] e IA [20].

- [NVIDIA Nemotron 3.5 Lightning Tool Calling](https://docs.nvidia.com/nim/large-language-models/2.0.10/get-started/advanced/get-started-nemotron-3.5-lightning)
- [NVIDIA NIM Tool Calling Guide](https://docs.nvidia.com/nim/large-language-models/advanced-use-cases/tool-calling-and-mcp)

## Referências

- [Contrato tipado](../../apps/chat-back/src/models/host-integration.ts)
- [ChatContext](../../apps/chat-back/src/models/chat-context.ts)
- [Tool](../../apps/chat-back/src/models/tool.ts)
- [ToolCall](../../apps/chat-back/src/models/tool-call.ts)
- [Task 05 — Estrutura de permissões](../tasks-devops/tools-e-seguranca/task-05/Estrutura-permissoes.md)
- [Task 06 — Implementar autorização](../tasks-devops/tools-e-seguranca/task-06/Implementar-autorizacao.md)
- [Task 07 — Bloquear ferramenta não autorizada](../tasks-devops/tools-e-seguranca/task-07/Bloquear-ferramenta-nao-autorizada.md)
- [Task 08 — Permitir execução autorizada](../tasks-devops/tools-e-seguranca/task-08/Permitir-execucao-autorizada.md)
- [Task 03 — Receber ferramentas](../tasks-devops/integracao-com-host/task-03/Receber-ferramentas.md)
- [Task 04 — Executar ferramenta](../tasks-devops/integracao-com-host/task-04/Executar-ferramenta.md)
