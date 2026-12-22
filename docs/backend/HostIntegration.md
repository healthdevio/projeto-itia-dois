# Contrato de integração com o Host

## Objetivo e limite

Este contrato define como o Core obtém do Sistema Host o contexto confiável de
uma conversa, as ferramentas disponíveis e o resultado de uma execução. Ele é
independente do provider/modelo de IA: o Host não envia prompts nem escolhe
provider, e a integração com IA não acessa diretamente o Host.

O contrato é exposto pelo SDK em `@projeto-chat-omnia/sdk/host` e é usado
internamente em `apps/chat-back/src/models/host-integration.ts`. Ele define a
fronteira entre Core e Host sem exigir que o produto hospedeiro use uma
framework, banco ou linguagem específica. O Core oferece adaptadores `none`,
`http` e `registry`; `http` e `registry` são escolhas de implantação, enquanto
o contrato de contexto e execução permanece o mesmo.

## Modos de integração disponíveis

| Modo       | Identidade do chat                                                                  | Como o Core alcança o Host                                                              | Quando usar                                                   |
| ---------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `none`     | Sessão standalone `omnia_sid`                                                       | Nenhum callback de Host                                                                 | Chat sem contexto privado ou ferramentas hospedeiras          |
| `http`     | Gateway autenticado por emissor                                                     | `HOST_HTTP_BASE_URL` e chave de serviço; endpoints de contexto e execução               | Uma implantação privada por Host ou uma integração controlada |
| `registry` | Credencial v2 assinada por requisição; standalone continua permitido sem credencial | Registro seleciona sistema, tenant, integração, origem, chaves, ferramentas e Knowledge | Vários Hosts/tenants numa implantação compartilhada           |

`HOST_CONTEXT_ENABLED=1` habilita contexto Host para os modos compatíveis. Em
Registry, a credencial inválida sempre falha; não vira sessão standalone. Em
HTTP, a instância é identificada pelo gateway e o Host recebe principal
verificado. As configurações de adaptador são por processo; para limites de
isolamento maiores, implante instâncias separadas. O pacote SDK não escolhe o
modo de implantação nem armazena credenciais.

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

### Autenticação híbrida com Host Registry

Com `HOST_ADAPTER=registry`, o Core aceita os dois tipos de identidade na mesma
instância. Sem credencial de integração, cria ou valida a sessão standalone
`omnia_sid`; essa identidade pode usar o chat comum, mas não recebe contexto,
catálogo de ferramentas ou base privada do Host. Quando uma credencial é
apresentada, qualquer falha de assinatura, expiração, origem, tenant, replay ou
revogação resulta em 401, sem fallback para standalone.

O Registry associa credencial válida a sistema, tenant, sujeito, sessão,
integração e `knowledgeHostId`. Apenas essa identidade verificada habilita
chamadas ao Host. Identificadores em headers, query ou JSON não substituem os
claims assinados. No modo Knowledge `shared`, o claim verificado escolhe a base
privada. Em `exclusive`, o Host verificado deve corresponder a
`KNOWLEDGE_HOST_ID`; o valor de configuração sozinho não autoriza acesso.
Histórico é particionado por sistema, tenant e sujeito para persistir entre
sessões; SSE também confere a sessão original em cada operação.

Para habilitar o modo Registry, configure `HOST_ADAPTER=registry`,
`HOST_CONTEXT_ENABLED=1`, `KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared`,
`OMNIA_REGISTRY_FILE`, `SESSION_SECRET` e `DATABASE_URL`. Segredos referenciados
no arquivo devem existir no gerenciador de segredos e a origem deve corresponder
à origem exata autorizada. A configuração de integração não exige credenciais
de Host para usuários standalone. Consulte o [guia de Host Registry](../registro-hospedeiros.md)
para o schema, emissão de token, revogação e operação.

No modo padrão, o middleware do Core deriva `user_id` de um cookie individual assinado (`omnia_sid`)
e o anexa à requisição como identidade verificada; valores enviados em JSON,
query ou headers não definem essa identidade. A sessão é pseudônima e não
representa autenticação de conta. O Core não recebe `tenant_id` nem claims de
Host pelo cookie. O Host deve validar o principal, suas permissões e o escopo
em toda consulta e execução; identidade de sessão, por si só, não concede grants.

### Gateway autenticado

Configure uma instância privada do Core por emissor com `HOST_GATEWAY_ID` e `HOST_GATEWAY_KEY`. Nesse modo, as rotas do chat exigem Bearer do servidor Host e os cabeçalhos `X-Omnia-Subject` e `X-Omnia-Session`. `X-Omnia-Tenant` é opcional. Cada valor aceita de 1 a 128 caracteres alfanuméricos ASCII, hífen ou sublinhado. O emissor deriva da configuração. A chave deve ser aleatória e exclusiva. Use transporte privado autenticado com TLS fora de loopback.

O backend do Host valida o login e constrói os cabeçalhos do zero. O Core particiona conversas, memória e canais por SHA-256 da tupla emissor, tenant, conta e sessão. Novo login abre outro histórico. O adaptador envia `principal.user_id` da conta, `host_id`, `session_id` não secreto e, se aplicável, `tenant_id`. O token do Better Auth fica no Host. As credenciais de retorno em `HOST_HTTP_API_KEY` são independentes. O catálogo autorizado vem do Host a cada turno e o próprio Host revalida a sessão, a permissão e o recurso na execução. Esse vínculo não concede acesso às publicações privadas do Knowledge.

Cada Host implementa suas próprias consultas e políticas. O contrato não
prescreve um modelo de usuário, esquema de banco, nomes de ferramentas ou
camada de autenticação. O Host deve derivar `HostPrincipal` de uma sessão
autenticada no servidor e manter os dados privados no seu domínio.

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

O orquestrador recebe o catálogo filtrado. A seleção por intenção e termos em `resolution.ts` reduz o catálogo a uma função antes de consultar o modelo.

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

[Sequência REST/SSE e identidade](../Documentacao-Tecnica-Chat-Omnia.md) · [Evidências locais](../validacao-host.md)

- **Host:** fonte de contexto e permissões; declara ferramentas e executa as
  operações de negócio, revalidando a autorização.
- **Core:** valida identidade, limita o escopo, valida argumentos e permissões,
  controla a chamada ao Host e trata falhas.
- **Provider de IA:** recebe somente os dados que o Core decidir disponibilizar;
  não autentica usuários, concede permissões nem executa operações no Host.

## Estado da implementação

O Core limita cada turno a uma execução. O planner aceita exatamente uma proposta com `finish_reason=tool_calls`, nome esperado, ID válido e argumentos JSON seguros. HTTP 400/422 no planejamento permite seguir sem proposta. O Core cria o `ToolResult` com o ID original, envia `pendingToolCall` e `toolResults` ao orquestrador e serializa o resultado externo no prompt final. Falha da segunda orquestração interrompe o turno. O Host devolve o objeto de negócio, sem precisar gerar o envelope do modelo.

- O `MessageProcessingService` usa o provider selecionado como `ToolCallPlanner`.
  O provider NVIDIA/OpenAI compatível recebe uma função autorizada do catálogo
  filtrado, reconstrói `tool_calls` fragmentadas e devolve no máximo uma chamada
  estruturada ao orquestrador. O Core valida nome e argumentos; o serviço de
  execução revalida catálogo/permissões; o Host de destino deve autorizar de
  novo. Não existe interpretação de texto livre como chamada.
- `NVIDIA_TOOL_CALLING_ENABLED=0` mantém o recurso desligado por padrão. O
  endpoint NVIDIA é configurável por ambiente e precisa aceitar Chat Completions
  com `tools`, `tool_choice` e streaming de `tool_calls`.
- `HOST_ADAPTER=none` e `HOST_CONTEXT_ENABLED=0` preservam o comportamento
  desabilitado. Com `HOST_ADAPTER=http`, o adaptador envia apenas aos caminhos
  fixos `/api/omnia/context` e `/api/omnia/tools/execute`, exige chave de serviço,
  não segue redirects e limita respostas. Produção exige HTTPS; HTTP é aceito
  em loopback fora de produção. A exceção remota `HOST_HTTP_ALLOW_INSECURE=1` expõe o bearer sem TLS e deve permanecer desligada. `HOST_HTTP_BASE_URL` é configuração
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

A [matriz de validação](../validacao-host.md) distingue chamadas reais, testes controlados e pendências da Host [05]. O exemplo de referência usa sessões pseudônimas. As provas de integração com sistemas externos registradas ali são evidência histórica com contas de teste; não substituem homologação da implantação, políticas de origem/cookies ou testes multitenant do ambiente alvo. Para construir um consumidor desacoplado, siga o [guia modular do SDK](../sdk/integracao-modular.md).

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
