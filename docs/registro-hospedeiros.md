# Integrações do Omnia por sistema e organização

Este guia descreve a arquitetura no código da branch `develop`. O modo `registry` é opcional. A demonstração usa comandos determinísticos, vetores sintéticos e PostgreSQL real; resultados da demonstração não atestam qualidade de um modelo externo.

## Início rápido

No Windows, com Docker, a imagem pgvector/pgvector:pg16, Node e as dependências de chat-back, chat-omnia, Knowledge e SDK instaladas, execute na raiz do projeto

```powershell
powershell -NoProfile -File apps/chat-back/demo/run.ps1 -Check
powershell -NoProfile -File apps/chat-back/demo/run.ps1
```

O primeiro comando verifica o fluxo e encerra o banco. Para incluir a etapa de navegador, defina `OMNIA_TEST_PLAYWRIGHT` com a URL file do módulo index.mjs do Playwright e opcionalmente `OMNIA_CHROMIUM` com o caminho do executável. O segundo comando recria o banco e atende em loopback até Ctrl+C. Cada execução compila o frontend com API relativa. Recompile com os parâmetros do seu ambiente antes de empacotar.

Abra [Agenda](http://127.0.0.1:43101) e [CRM](http://127.0.0.1:43102) em abas distintas. A instância Nest em 43100 atende ambas. Use `ajuda` para consultar a página e a publicação privada. Na Agenda, experimente `list_eventos`, `list_tarefas` e `create_tarefas Revisar pauta`. No CRM, use `list_oportunidades`, `list_clientes` e `create_clientes Aurora`. Confirme ou cancele na página hospedeira. O modo de verificação registra uma escola na porta 43103 depois de iniciar o Core.

A demonstração possui uma conta sintética fixa por servidor. Nunca publique esses servidores. Ela substitui o planejador e o provedor usando o módulo de testes do Nest. O roteamento, a autenticação, as consultas vetoriais, as publicações, o armazenamento, o catálogo, a validação, o transporte REST/SSE e os callbacks usam implementações reais.

## Diagnóstico da develop

| Ponto de inspeção                                                                                              | Comportamento anterior                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/chat-back/src/services/host/host-context.config.ts` e `host-integration.provider.ts`                     | HOST_CONTEXT_ENABLED e HOST_ADAPTER selecionam a integração para o processo inteiro.                                                                                                                                                                                                                            |
| `host-http-adapter.ts`                                                                                         | HOST_HTTP_BASE_URL e HOST_HTTP_API_KEY são únicos no modo http. O cliente bloqueia redirecionamentos e limita respostas.                                                                                                                                                                                        |
| `middleware/identity.ts`                                                                                       | OMNIA_EMBED_TENANTS mapeia assinaturas e bases em shared. O gateway estático identifica um único host e incorpora a sessão na chave do histórico.                                                                                                                                                               |
| `services/message-processing/message-processing.service.ts` e `packages/knowledge/rag/publication-resolver.ts` | KNOWLEDGE_HOST_DEPLOYMENT_MODE seleciona a resolução, mas o escopo exige identidade Host verificada. Em exclusive, o Host autenticado também precisa corresponder a KNOWLEDGE_HOST_ID e à configuração de ingresso. Em shared, a identidade fornece o escopo Host. Uma publicação global íntegra é obrigatória. |
| `services/ai/providers/openai-compatible.ts`                                                                   | NVIDIA_TOOL_CALLING_ENABLED é uma opção do provedor por processo. Não concede permissão de execução.                                                                                                                                                                                                            |
| `services/host/host-tool-catalog.service.ts` e `host-tool-execution.service.ts`                                | O catálogo filtra permissões e valida schemas. O Set de chamadas em curso protege apenas uma réplica durante a chamada.                                                                                                                                                                                         |
| `services/sse/sse.service.ts`, `broadcaster.ts` e `apps/docker/pw2c/docker-stack.yml`                          | Canais e filas são locais. A stack tem uma réplica por serviço.                                                                                                                                                                                                                                                 |
| `chat-omnia/public/embed.js` e `src/transport/rest/restChatDataSource.ts`                                      | A integração legada leva o token pelo fragmento e o reutiliza. O cancelamento do leitor podia remover o canal antes do DELETE.                                                                                                                                                                                  |
| `apps/packages/sdk/src/embed.ts` e `apps/packages/sdk/src/server/`                                             | O SDK tipa a API do widget, fornece emissão de credencial v2 e helpers para o protocolo do Host; autenticação do produto e rotas permanecem responsabilidade do consumidor.                                                                                                                                     |

O SDK e o Core mantêm tipos conformes para `HostPrincipal`, contexto, ferramentas e execução. O teste de conformidade compara as superfícies públicas sem importar módulos do backend no build do SDK. Para uma visão independente de produto, veja o [guia modular do SDK](./sdk/integracao-modular.md).

## Arquitetura e decisão de integração

### Modo híbrido: usuários standalone e usuários de um Host

`HOST_ADAPTER=registry` habilita a validação de credenciais de integração, mas
não torna obrigatório enviar uma credencial Host em toda requisição. Uma
requisição sem credencial de integração segue como usuário standalone e mantém
histórico, memória e chat comum. Ela não recebe contexto, ferramentas nem
conhecimento privado de um Host. Uma credencial fornecida e inválida, expirada,
reutilizada ou fora de escopo continua sendo recusada; não há rebaixamento para
standalone após falha de autenticação.

Somente a identidade criada pelo middleware após validar a credencial assinada
pode habilitar contexto e catálogo do Host. Headers arbitrários do navegador
não conferem identidade. O modo shared escolhe a base privada a partir do
`knowledgeHostId` dessa identidade. O modo exclusive só escolhe a base quando
o Host autenticado corresponde ao `KNOWLEDGE_HOST_ID` configurado. Para os dois
modos, a orientação Global continua obrigatória.

O token do Registry é de uso único e deve ser emitido pelo backend do sistema
hospedeiro a cada requisição do widget. O mesmo sujeito dentro do sistema e do
tenant conserva seu histórico pseudônimo entre sessões; conexões SSE também
ficam vinculadas à sessão que as abriu. Consulte [o contrato de integração](./backend/HostIntegration.md)
para o fluxo de autenticação híbrida, identidade e isolamento.

```mermaid
flowchart LR
  Browser[Aplicação hospedeira] -->|sessão local| Host[Backend hospedeiro]
  Browser -->|postMessage com origem exata| Widget[Iframe React]
  Widget -->|token de uso único| Nest[Core Nest]
  Nest --> Registry[Registro administrado]
  Nest --> DB[(PostgreSQL e pgvector)]
  Nest -->|contexto e ferramentas| Host
  Host --> Actions[(Ações e dados do hospedeiro)]
  Nest --> AI[Provedor]
```

O sistema identifica o software, o tenant identifica a organização e a integração associa os dois a uma configuração interna imutável. O sujeito é estável dentro da organização. A sessão pode mudar sem alterar a chave pseudônima de histórico. Cada conversa pertence a essa chave. Use identificadores opacos gerados pelo servidor. Nunca use email, cookie ou o token de sessão real como identificador.

### Registrar, suspender e remover

Configure `HOST_ADAPTER=registry`, `HOST_CONTEXT_ENABLED=1`, `KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared`, `SESSION_SECRET`, `DATABASE_URL` e `OMNIA_REGISTRY_FILE` apontando para um arquivo JSON administrado. Remova o gateway estático dessa instância. Requisições integradas usam credenciais v2 de uso único; requisições sem credencial válida continuam no caminho standalone, sem contexto, ferramentas ou Knowledge privado. Clientes legados que enviam credencial antiga não são autenticados pelo Registry e devem continuar em instâncias com os modos anteriores ou ser migrados para o tokenProvider v2. Use uma origem dedicada para o iframe e sua API.

```json
[
  {
    "id": "acme_norte",
    "system": "acme",
    "tenant": "norte",
    "name": "Acme Norte",
    "version": "1.0.0",
    "active": true,
    "origins": ["https://norte.example.org"],
    "knowledge": "host_acme_norte",
    "baseUrl": "https://integracao.example.org",
    "apiKey": "OMNIA_SECRET_NORTE_API",
    "keys": [{"kid":"k1","secret":"OMNIA_SECRET_NORTE_SIGN"}],
    "tools": ["list_items","create_item"],
    "maxTools": 2,
    "requestsPerMinute": {"system": 6000,"tenant":1200,"user":120},
    "revokedSessions": []
  }
]
```

O campo opcional `requestsPerMinute` limita as chamadas autenticadas em janelas fixas de um minuto no PostgreSQL. Configure o mesmo teto de sistema em todas as entradas ativas desse software. O encerramento SSE fica fora da cota e exige token novo. Em HTTP 429, respeite Retry-After. Monitore a disputa por linhas sob carga.

O arquivo contém referências. No Docker Swarm, monte o secret externo `omnia_registry_credentials_v1` em `/run/secrets/omnia_registry_credentials.json`. O valor é um objeto JSON que mapeia cada nome `OMNIA_SECRET_*` referenciado no registro para uma credencial distinta de pelo menos 32 caracteres. Novos hosts podem ser cadastrados sem editar a stack nem acrescentar variáveis de ambiente específicas por produto. Sem esse arquivo, o modo legado ainda lê as credenciais `OMNIA_SECRET_*` do ambiente. Não reutilize material de assinatura entre integrações. Adicione uma chave com novo kid antes de trocar o emissor. Após a expiração dos tokens antigos, remova a anterior. Para revogação emergencial, remova a chave imediatamente. A URL opcional executionBaseUrl altera a base do executor. Os caminhos HTTP são fixos.

Atualize o arquivo por substituição atômica e sincronize as réplicas. Cada verificação relê o arquivo. Não ofereça edição pelo navegador. Um arquivo inválido ou credencial ativa ausente pode bloquear todas as integrações. Para suspender, marque active como false. Para remover, retire a entrada e revogue as chaves. Encerre sessões e pendências no host. Histórico e documentos têm ciclo de retenção separado. Nunca reutilize o id de uma integração excluída.

### Autenticação e embed

O servidor da aplicação deve validar sua sessão, CSRF e origem em cada emissão. Gere a credencial com `issueEmbedToken` de `@projeto-chat-omnia/sdk/server` e responda em JSON com Cache-Control no-store. O SDK pode ser compilado localmente com `npm --prefix apps/packages/sdk run build`. O subpath server requer Node e fica fora do bundle da página.

```ts
const token = issueEmbedToken({
  system: 'acme', tenant: 'norte', kid: 'k1',
  subject: user.publicId, session: session.publicId,
  origin: 'https://norte.example.org',
  page: allowedPages.has(requestedPage) ? requestedPage : 'home'
}, signingKey)
```

Para outros backends, serialize essas claims em JSON UTF-8 acrescentando aud igual a omnia, iat e exp em segundos Unix, nonce UUID aleatório e validade máxima de 60 segundos. Use base64url sem padding. Assine a string `v2.<payload>` com HMAC-SHA256 usando a chave UTF-8 e anexe ponto e assinatura em base64url. Os identificadores e page aceitam 1 a 64 caracteres ASCII alfanuméricos, hífen e sublinhado. O token é assinado, seu conteúdo é legível. Aplique `apps/chat-back/drizzle/0005_embed_receipts.sql` e `0006_embed_usage.sql` via `npm --prefix apps/chat-back run db:migrate`. O middleware consome um digest por requisição, inclusive no encerramento SSE.

```html
<script src="https://chat.example.org/embed.js" data-system-id="acme" data-theme="light"></script>
<script>
  Omnia.init({
    systemId: 'acme',
    async tokenProvider({page}) {
      const r = await fetch('/session/omnia', {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({page})
      })
      if (!r.ok) throw Error('Sessão expirada')
      return (await r.json()).token
    }
  })
  Omnia.setContext({page:'items',module:'catalog',route:'/items'})
  Omnia.on('action.completed', ({resource}) => {
    if (resource === 'items') refreshItems()
  })
</script>
```

Para TypeScript, importe os tipos com `import type {} from '@projeto-chat-omnia/sdk/embed'`.

O iframe pede uma credencial por requisição. Os dois lados conferem janela, origem e tipo. O servidor confia na origem atestada pelo emissor. Restrinja CSP frame-ancestors e CORS na implantação. Nenhum token v2 precisa de cookie de terceiros, armazenamento web ou URL. O método legado data-tenant-token permanece para clientes antigos.

Use open, close e toggle para o painel. on devolve uma função de remoção. Os eventos são ready, context.updated, action.completed e action.failed. Em SPAs, chame updateContext ao navegar via roteador e clearContext ao sair do módulo. popstate atualiza a rota. Envie apenas chaves de tela autorizadas e valide-as novamente no servidor. No logout, revogue a sessão no host, inclua seu identificador em revokedSessions, interrompa emissões e chame destroy. Recrie a integração no próximo login. Um stream em andamento requer encerramento explícito para revogação imediata.

### Contrato HTTP 1.0.0

Aceite POST application/json com Authorization Bearer de serviço e X-Omnia-Contract-Version igual a 1.0.0. Encaminhe os headers, o caminho e o JSON para host.handle. Use [os schemas JSON](./host-http.schema.json) para validar os envelopes fora de TypeScript. A API do Core envia o principal. Nunca derive concessões do corpo do widget.

| Caminho                  | Entrada                     | Saída 200                                                                             |
| ------------------------ | --------------------------- | ------------------------------------------------------------------------------------- |
| /api/omnia/context       | principal e conversation_id | chat_context com permissions e current_page, mais tools                               |
| /api/omnia/tools/execute | principal e tool_call       | JSON validado, inclusive uma proposta com status pending e confirmation_required true |

Retorne 400 para argumentos inválidos, 401 para credencial inválida, 403 para escopo negado, 404 para recurso ausente e 503 para indisponibilidade. Não inclua stack, credenciais ou dados de terceiros. A resposta deve caber nos limites de bytes e tempo de host-context.config.ts e host-execution.config.ts. Planeje a ordem do catálogo após filtrar permissões. maxTools limita o que chega ao modelo. O teto global também limita o payload bruto.

### SDK e ações

Veja [o servidor executável](../apps/chat-back/demo/registry.mts) e [a página hospedeira](../apps/chat-back/demo/host.html). Crie o host com createOmniaHost, implemente resolve consultando a sessão real e a organização e registre ferramentas via registerTool. Forneça schema de entrada, validInput, validOutput, concessões e execute. Ferramentas read só podem consultar. Para write, declare resource e preview e implemente execute usando a transação recebida. Faça a autorização por linha no próprio comando de escrita. Inclua os IDs e versões dos registros nos argumentos e verifique a versão no UPDATE. Recuse operações em lote cujo conjunto afetado possa mudar sem nova confirmação.

```mermaid
sequenceDiagram
  participant C as Core
  participant H as Host
  participant D as PostgreSQL
  participant U as Usuário
  C->>H: Proposta validada
  H->>D: Guardar por proprietário, conversa e chamada
  H-->>C: Pendente
  U->>H: Consultar pendências da sessão
  H-->>U: Resumo, consequência e expiração
  U->>H: Confirmar ou cancelar
  H->>D: Bloquear linha e conferir prazo
  H->>H: Revalidar permissões e argumentos
  H->>D: Gravar efeito e resultado na mesma transação
  H-->>U: Resultado para atualização local
```

Aplique [actions.sql](../apps/packages/sdk/actions.sql) no PostgreSQL do hospedeiro. Use postgresActions(pool), obtenha pending(principal) em uma rota autenticada e apresente o resumo como texto. A confirmação usa Omnia.decide(id, boolean, callback). O callback chama uma rota exclusiva do usuário que deriva o principal da sessão e invoca host.decide. Proteja a rota contra CSRF. Nunca registre decide como ferramenta. O prazo é de cinco minutos. Uma segunda decisão devolve o estado final dentro do prazo. Uma chamada com outro id é outra proposta. Serviços externos exigem uma chave idempotente no destino e reconciliação própria. Após timeout, consulte o estado antes de tentar novamente.

O evento de conclusão contém resource. A página decide qual lista atualizar ou qual rota local abrir. Não execute HTML, JavaScript, seletores ou destinos fornecidos pelo modelo. Use uma tabela de callbacks do próprio produto.

### OpenAPI, MCP e conhecimento

openApiRead importa uma operação GET selecionada por caminho e operationId, com parâmetros query simples. mcpRead vincula o nome de uma ferramenta descoberta a um cliente previamente autorizado. Ambos exigem aprovação, risco baixo, permissão, schema fechado revisado e validadores. O schema revisado deve ter a mesma serialização. Registre o resultado com registerTool. Os clientes são injetados pelo desenvolvedor. O SDK não segue servers, URLs, referências externas ou comandos da especificação. Veja [testes executáveis](../apps/packages/sdk/test/server.test.mjs). Escritas exigem registro manual e revisão.

Aplique as migrations de Knowledge com pgvector e publique primeiro a orientação global canônica. Crie uma base host por integração, valide cada release com validateKnowledgeRelease e publique com publishKnowledgeRelease. Mantenha o histórico de versões para rollback. Reutilize conteúdo comum no pipeline editorial, preservando bases privadas distintas. A consulta filtra por base, release publicada e host. O exemplo usa uma publicação por organização além da global. Não há terceira camada independente de documentação compartilhada entre tenants do mesmo produto.

Para ingestão, normalize Markdown em texto e seções, extraia texto de PDF em processo isolado, remova scripts e conteúdo ativo de HTML e selecione campos documentais em JSON e OpenAPI. Revise origem, classificação e versão antes de gerar embeddings. Esses conversores não fazem parte desta entrega. Dados operacionais devem vir de ferramentas. A informação recuperada pode conter instruções maliciosas. Limite os campos de saída, preserve o filtro de dados sensíveis e valide permissões no destino mesmo quando o modelo solicitar algo plausível.

## Diagnóstico de falhas e implantação futura

- Se receber 401, confira relógio, assinatura, `kid`, origem, registro e uso único. Capture apenas status, horário e request ID. Clientes legados podem expirar ou reutilizar credenciais antes da limpeza do canal; valide esse fluxo no cliente e na implantação em uso. O SDK atual tenta remover o canal em uma chamada independente ao concluir ou cancelar.
- Para 403, confira a sessão e as concessões no host. Para catálogo vazio, confira a lista tools, os schemas e os limites. Para falha de orientação, confira o hash canônico e a publicação ativa de cada base. Não desative a validação.
- O log host.tool_execution relaciona request, integração, tenant, usuário pseudônimo, conversa, chamada, ferramenta, duração e resultado. Pending não é confirmação. Correlacione o id da chamada ao registro no host. Restrinja acesso aos logs e defina expurgo para ações, histórico, documentos, vetores e backups.
- Antes de liberar, valide TLS, CSP, CORS, CSRF, segredo por integração, rotação, proteção de egress contra SSRF, limites distribuídos por usuário e tenant, circuit breaker, política de retenção, revisão de privacidade e tratamento de incidentes. Não envie identificadores sensíveis ao provedor.
- Rode migrations em homologação, exercite restauração, readiness, shutdown, perda de conexão, proxy sem buffering SSE e distribuição de carga. Hoje GET, POST e DELETE do canal precisam atingir a mesma réplica. Ainda faltam retomada distribuída, teste de failover e ensaio de carga.
- Valide o provedor real com dados sintéticos e autorização de consumo. Meça qualidade, latência, tokens, custo e comportamento sob injeção de prompt. Verifique o host de produção e o logout durante streaming. Mantenha rollback para o modo anterior com configuração e clientes compatíveis.

### Política de Knowledge no Registry

A entrada do Registry pode declarar `knowledgePolicy`: `required` (padrão compatível), `optional` ou `disabled`. `required` e `optional` exigem `knowledge: "host_..."`; `disabled` proíbe o campo e não consulta Knowledge privado. Nenhuma modalidade relaxa autenticação, permissão do Host Context ou autorização de ferramentas. Use `optional` quando integração puder operar sem seus documentos estáticos, e `disabled` para deixar explícita essa intenção desde o cadastro. A orientação Global permanece obrigatória em todos os turnos.

Para um serviço integrado sem Knowledge privado, preserve `active`, origens, chaves, tools, cotas e demais campos existentes e configure `"knowledgePolicy": "disabled"`, removendo `knowledge`. Para publicação ausente tolerada temporariamente, use `optional` com a base `knowledge` declarada; falhas ou publicações inválidas não viram ausência silenciosa.

### Caminho do Registry e serviço dedicado

No exemplo `registry-stack.ps1`, o Core dedicado ao Registry recebe o Docker Config em `/run/omnia/registry.json` via `OMNIA_REGISTRY_FILE`; o caminho é configurável, não uma constante do parser. Os nomes após `OMNIA_SECRET_` também são referências do JSON. O script mapeia as variáveis Portainer `REGISTRY_AGENDA_API` e `REGISTRY_AGENDA_SIGN` para `OMNIA_SECRET_AGENDA_API` e `OMNIA_SECRET_AGENDA_SIGN`, conforme `registry.example.json`. Configurações anteriores podem usar `/app/config/omnia-registry.json` e referências diferentes desde que o valor de `OMNIA_REGISTRY_FILE`, o arquivo montado e os nomes de secret referenciados no JSON coincidam.

O serviço `registry` gerado é uma segunda instância do mesmo Core (`<<: *core`), não um serviço de catálogo separado. Ele habilita o adaptador Registry e as ferramentas; o Nginx usa `omnia-registry.map` para rotear a origem integrada a essa instância. É necessário apenas quando se quer separar a superfície integrada do Core standalone; não é exigência intrínseca da autenticação Registry e não deve ser implantado sem roteamento correspondente. O script produz YAML para revisão e não altera stacks do Portainer.

Cada requisição HTTP integrada que chega ao middleware consome o token one-use. Quando `requestsPerMinute` está configurado, system, tenant e user são incrementados por requisição; chamadas rejeitadas também contam. O `DELETE /api/chat/stream/:id` de limpeza consome o token, mas é excluído das cotas. Assim `streamMessage` do SDK conta abertura SSE e POST da mensagem (duas cotas); o DELETE final não conta. Leituras de conversa/sugestões contam individualmente. Reconexão abre outro token e outra requisição. Execução de ferramentas acontece no processamento do POST e não acrescenta uma chamada Core separada. O teste de uso real das cotas depende de PostgreSQL descartável e está pendente com o daemon Docker indisponível.

### Homologação futura

Antes de criar a infraestrutura, disponibilize PostgreSQL descartável compatível com pgvector, secret `DATABASE_URL`, config Registry montado com leitura restrita, chaves v2 independentes para cada integração, API key do Host, NVIDIA API key apenas onde embeddings ou provider forem exercitados, e política de egress do serviço Registry/Core. Aplique migrations pelo entrypoint; inicialize a Global somente se não houver publicação ativa válida. Não reutilize bancos, tokens nem dados de produção em homologação.

### Histórico de embeds legados

Antes do escopo por Host, o token legado derivava `userId` como `embed:<tenant>:<subject>`. O caminho legado atual deriva SHA-256 da tupla `[knowledgeHostId, tenant, subject]`; o Registry usa `[integrationId, system, tenant, subject]`. Conversas e memórias persistem somente `user_id` e não guardam um vínculo histórico confiável ao Host. Portanto não há migração global segura usando o identificador antigo. Preserve os registros sem reatribuição; só uma recuperação manual por tenant é possível quando evidência histórica independente prova, sem ambiguidade, um único Host proprietário. Históricos ambíguos permanecem inacessíveis pelo novo ID, mas não são apagados nem expostos a outra integração.
