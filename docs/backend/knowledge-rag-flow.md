# Base de Conhecimento do Omnia

Esta documentação descreve o comportamento implementado pelo pacote Knowledge e
sua integração com o Chat Back e a Omnia IA. A arquitetura usa uma única Base
Global e, quando autorizada, uma base por hospedeiro. A organização de Knowledge
não usa `tenant` nem `tenantId`.

## Modelo de dados e migrations

O schema Drizzle está em `apps/packages/knowledge/src/db/schema.ts`; a migration
`0009_knowledge_base_releases.sql` introduz os releases e metadados de escopo, e
`0012_agent_configs.sql` adiciona a configuração editorial por agente.

| Entidade                  | Função e integridade                                                                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `knowledge_bases`         | `scope` é `global` ou `host`; `host_id` é nulo na Global e obrigatório em uma base de hospedeiro. Índices parciais limitam a uma Global e uma base por `host_id`.                                                    |
| `knowledge_base_releases` | Snapshot imutável por base e versão; `manifest_hash`; estados `building`, `validated`, `published`, `superseded`, `failed`; no máximo um `published` por base.                                                       |
| `knowledge_documents`     | Vínculo composto `(release_id, knowledge_base_id)`, `source_key` estável, papel, versão da fonte e SHA-256 original. O mesmo `source_key` pode aparecer em releases diferentes, mas não duas vezes na mesma release. |
| `knowledge_chunks`        | Chunks e embeddings de 2048 dimensões, índice único por documento/posição e índice HNSW halfvec existente preservado.                                                                                                |
| `knowledge_agent_configs` | Configuração um-para-um por agente (`agent_id` como PK), vinculada por FKs compostas ao agente+host e ao tenant+host; checks de tema, limites e versão; índice por `(tenant_id, host_id)`.                           |

Bases legadas sem classificação e documentos sem release permanecem no banco.
Os triggers impedem novos inserts de bases sem escopo; consultas RAG exigem
publicações resolvidas e fazem inner join com releases `published`, então esses
registros legados não participam da recuperação. Nenhuma rotina os classifica
ou apaga automaticamente.

O runner oficial de migrations do Chat Back cria `vector` antes da migration
0007, pois 0007 adiciona a coluna pgvector e a 0008 instala a extensão no fluxo
histórico. Use `apps/chat-back/src/db/migrate-knowledge.ts` em bancos novos; não
rode migrations em bancos compartilhados ou de produção sem autorização.

## Resolução de bases e autorização

`MessageProcessingService` chama `resolveKnowledgeSnapshot` no backend. Em uma
transação `REPEATABLE READ`, o resolver seleciona a única publicação Global
ativa e a publicação do hospedeiro autorizado, se houver, e carrega o documento
obrigatório da mesma release. A resposta e o filtro RAG usam os mesmos IDs de
release. Ausência da Global, papel, hash ou conteúdo válido bloqueia o envio ao
provider.

O frontend não envia `knowledgeBaseId`, `releaseId`, `scope` nem `host_id`.
O cookie por si só não identifica o hospedeiro. O contrato de identidade
usa o slot privado `VERIFIED_REQUEST_IDENTITY`, preenchido somente por
middleware confiável. A sessão padrão é pseudônima e não fornece knowledgeHostId.
No modo `shared`, o backend exige `knowledgeHostId` associado ao principal. No
modo `exclusive`, exige `KNOWLEDGE_HOST_ID`, `KNOWLEDGE_HOST_DEPLOYMENT_ID` e
`KNOWLEDGE_HOST_INGRESS_RESTRICTED=1`, além de principal autenticado; se uma
identidade confiável declarar host, ele deve coincidir. A antiga variável
`KNOWLEDGE_HOST_ACCESS_ENABLED` não autoriza acesso. Configuração ausente,
inválida ou conflitante resulta em deny-by-default. `host_01` é o primeiro
identificador e nunca é escolhido pelo cliente. O tenant da conversa não é
interpretado como host.

### Autenticação híbrida e falhas por escopo

Com `HOST_ADAPTER=registry`, uma requisição sem credencial integrada não ganha
`authorizedHostId`: o usuário standalone consulta somente a Base Global. A
Global e sua orientação canônica íntegra são obrigatórias para qualquer turno,
inclusive standalone; se estiver ausente ou inválida, a chamada ao provider é
bloqueada.

A identidade Registry válida aplica `knowledgePolicy` da entrada verificada.
O padrão compatível é `required`; `optional` e `disabled` são escolhas
administrativas explícitas. `required` exige exatamente uma publicação ativa.
`optional` admite nenhuma publicação, mas falha se houver ambiguidade ou erro
na recuperação da publicação existente. `disabled` não consulta Knowledge
privado. Em `required` e `optional`, `knowledge` é obrigatório; em `disabled`,
é proibido. Todas as políticas mantêm Global obrigatória e não alteram a
autenticação do Host, as permissões do contexto nem a autorização de ferramentas.
A busca filtra sempre pelas publicações exatas, `host_id` autorizado e estado
`published`. Falhas de recuperação com publicação privada selecionada bloqueiam
o turno em vez de descartar silenciosamente o privado.

### Configuração editorial do agente

Cada agente do Registry pode ter uma configuração persistida por agente e Host,
exposta pelo painel administrativo em `GET/PUT /api/knowledge/agents/:agentId/config`.
Os campos aceitos são nome, descrição, mensagem de boas-vindas, título do widget,
tema suportado (`auto`, `light` ou `dark`), instruções personalizadas, escopo,
limites e mensagem de resposta sem evidência. A validação é compartilhada pelo
SDK (`apps/packages/sdk/src/agent-config.ts`), aplica trim e limites e rejeita
campos desconhecidos ou protegidos, como modelo, temperatura, permissões de
ferramentas, chave de API e handoff humano.

A API exige token de tenant e membro do Host com papel `admin` ou `editor` para
escrita; `viewer` pode ler. A autorização valida o vínculo do Registry e as
consultas filtram sempre `tenant_id` e `host_id` exatos. Agente ausente ou de
outro tenant/Host retorna 404, sem distinguir existência; nome duplicado no
mesmo Host retorna 409. Padrões são usados enquanto não há linha persistida,
mantendo compatibilidade. Cada gravação incrementa `version`, registra
`updated_by`, sincroniza o nome em `knowledge_agents` e grava auditoria em
`knowledge_actions` com a ação `agent_config.update:vN`, sem registrar conteúdo
privado.

No runtime, `MessageProcessingService` resolve a configuração uma vez por turno
a partir da identidade verificada (tenant e Host confiáveis), nunca de campos
enviados pelo cliente. A configuração privada entra no prompt somente como
conteúdo subordinado; a orientação canônica obrigatória continua sendo a
primeira mensagem de sistema isolada, e instruções do cliente não substituem
políticas de segurança, autorização, grounding, privacidade ou ferramentas.
Atualizações passam a valer no turno seguinte sem reiniciar o serviço. O widget
recebe apenas a allowlist pública (`name`, `description`, `welcomeMessage`,
`widgetTitle`, `theme`), nunca instruções, escopo, limites ou fallback privado.

Para a resposta sem evidência, o orquestrador continua distinguindo o resultado
do RAG: `empty` (busca concluída sem evidência útil) usa a mensagem configurada
do agente; falha ou invalidação da recuperação usa a mensagem segura de falha de
recuperação e não simula citações nem handoff humano; falhas de modelo/provider
permanecem erros; conversa geral, esclarecimentos e ferramentas não disparam
esse fallback. O aviso é enviado pelo mesmo caminho de streaming (`onDelta`) e
persistido como resposta, mantendo paridade entre REST e SSE.

### Migrations e operações no runtime Docker

`Dockerfile.core` copia migrations e JavaScript compilado para a imagem. O
entrypoint já executa, nesta ordem, `node dist/apps/chat-back/src/db/migrate.js`
e `node dist/apps/chat-back/src/db/migrate-knowledge.js`; o segundo cria a
extensão `vector` e aplica `0000`–`0012` do Knowledge. Não rode migrations em
paralelo manualmente com o startup. Para a Base Global inicial, o artefato
compilado existente é `node dist/apps/chat-back/src/db/init-global.js`; ele
confere o hash canônico e chama NVIDIA Embeddings, portanto requer `DATABASE_URL`,
`NVIDIA_API_KEY` e configuração de embedding válidas. Execute uma vez em tarefa
controlada, depois da migration e antes de liberar mensagens.

O runtime inclui o pipeline compilado e a CLI `node
dist/apps/chat-back/src/db/knowledge-admin.js`, sem `tsx` nem `drizzle-kit`.
Configure `DATABASE_URL`; `prepare` também exige `NVIDIA_API_KEY`. Comandos:

```sh
node dist/apps/chat-back/src/db/knowledge-admin.js global-check
node dist/apps/chat-back/src/db/knowledge-admin.js list
node dist/apps/chat-back/src/db/knowledge-admin.js create-host --host host_acme --name "Acme"
node dist/apps/chat-back/src/db/knowledge-admin.js prepare --host host_acme --version 2026-01 --file /data/policy.md --source-key acme/policy --source-version 1 --title "Policy" --dry-run
node dist/apps/chat-back/src/db/knowledge-admin.js prepare --host host_acme --version 2026-01 --file /data/policy.md --source-key acme/policy --source-version 1 --title "Policy"
node dist/apps/chat-back/src/db/knowledge-admin.js validate --host host_acme --release RELEASE_UUID
node dist/apps/chat-back/src/db/knowledge-admin.js integrity --host host_acme --release RELEASE_UUID
node dist/apps/chat-back/src/db/knowledge-admin.js publish --host host_acme --release RELEASE_UUID --confirm
node dist/apps/chat-back/src/db/knowledge-admin.js host-status --host host_acme
node dist/apps/chat-back/src/db/knowledge-admin.js query --host host_acme --query "política de atendimento"
node dist/apps/chat-back/src/db/knowledge-admin.js rollback --host host_acme --release PREVIOUS_UUID --confirm
```

`prepare` importa um arquivo UTF-8 por chamada, limitado a 1 MB, gera embeddings
e aceita apenas documentos `complementary`. Repita a mesma versão/documento para
retomar com idempotência; somente releases `building` recebem documentos.
`validate`, `publish`, `integrity` e `rollback` conferem que a release pertence
à base do Host indicado. Publicação e rollback exigem `--confirm`; o pipeline
usa lock transacional por base e preserva a publicação anterior em caso de
falha. `query` usa a proteção de entrada de embedding existente e não imprime o
texto da consulta nos logs. A CLI emite logs JSON sem segredos nem conteúdo de
fonte, deve ser executada como tarefa de operador e não deve ser exposta via HTTP.

## Fonte canônica e parser

A fonte é `apps/packages/knowledge/sources/BASE-CONHECIMENTO-OMNIA-ATUALIZADA.md`,
cópia byte a byte do Markdown original fornecido. Seu SHA-256 inicial é
`233d1e857b0dc164b4ab2ed692297ef35a216a021f5fa2d92500d5655d0c4130`.
`canonical/source.ts` lê os bytes antes de decodificar, valida UTF-8, calcula
SHA-256 e confere os títulos/identificadores esperados: 33 seções, seis pilares
e `GR-01` a `GR-15`. Não reescreve, normaliza, resume nem reconstrói o documento
a partir de headings ou de busca vetorial. O teste de parser fixa o hash para
que uma nova fonte exija atualização deliberada da versão esperada.

O identificador persistente é `source_key = omnia/global/core-guidance` com
`role = mandatory_global_guidance`; a versão, o hash e o `release_id` acompanham
cada cópia publicada. A função `ingestCanonicalGuidance` lê a fonte oficial e
usa a ingestão comum. Os chunks do documento são guardados para validação,
versionamento e rastreabilidade, mas a busca exclui esse papel. Apenas chunks
de documentos complementares globais e de bases autorizadas de hospedeiro são
elegíveis.

## Chunking, embeddings e ingestão

`ingestion/chunking.ts` quebra por limites preferidos de parágrafo/linha e
preserva os offsets. Concatenar todos os chunks reproduz exatamente o texto
decodificado, inclusive pontuação, espaços e quebras de linha. Limites inválidos
falham em vez de truncar conteúdo.

`ingestKnowledgeDocument` calcula SHA-256 dos bytes originais. Se a fonte e os
chunks com embeddings já existem sem alteração, retorna sem gerar novo vetor.
Se a fonte mudou dentro de uma release `building`, atualiza o mesmo documento e
substitui seus chunks em transação. O gerador é injetável nos testes; em
produção, usa a integração NVIDIA já existente, com proteção de dados e
`truncate: NONE`. Cada vetor precisa ter exatamente 2048 valores finitos. Uma
falha mantém a candidata disponível para reprocessamento; não afeta a release
publicada.

Fluxo disponível em `ingestion/release-pipeline.ts`:

1. `createKnowledgeBase` cria uma base classificada; `host_id` é atribuído por
   configuração confiável.
2. `createCandidateRelease` cria uma release `building` sem exigir imediatamente
   o documento obrigatório.
3. `processReleaseDocuments` ou `ingestCanonicalGuidance` processa documentos e
   embeddings de forma idempotente.
4. `validateKnowledgeRelease` confere documentos, chunks, embeddings e o
   documento canônico na Global, calcula um manifesto SHA-256 e muda para
   `validated`.
5. `publishValidatedRelease` usa o publicador transacional.

Uma candidata Global pode existir e ser processada sem o Markdown obrigatório;
ela não pode ser validada nem publicada até incluí-lo. O schema também impede
mais de um documento obrigatório por release e restringe seu papel à Global.

Não há ingestão real executada nesta implementação nem chamadas externas à
NVIDIA. Os testes usam embeddings mockados.

## Publicação, substituição e rollback

`publishKnowledgeRelease(baseId, releaseId)` abre uma transação, bloqueia a
linha da base, verifica a release alvo, marca a publicação anterior como
`superseded` e publica a nova. O lock por base serializa publicações concorrentes;
o índice parcial garante no máximo uma publicação ativa. Uma falha intermediária
faz rollback de ambas as mudanças. `rollbackKnowledgeRelease` reativa uma
release `superseded` pela mesma operação atômica. Releases antigas não são
apagadas automaticamente.

Os triggers bloqueiam mutações de documentos/chunks depois da validação e usam
locks de linha sobre a release. A busca toma `FOR SHARE` nas releases ativas
durante a consulta vetorial; uma substituição aguarda as consultas que já estão
usando a publicação. Consultas usam release IDs explícitos e não misturam
versões. Se uma publicação deixar de estar ativa antes de uma busca iniciar, a
busca falha fechada.

## Recuperação híbrida segura

`searchSimilarChunksByText` e `searchSimilarChunksByEmbedding` exigem uma lista
explícita de publicações resolvidas pelo backend. A validação exige exatamente
uma Global e no máximo uma base de hospedeiro. A query aplica, em cada publicação:

- `knowledge_base_id` e `release_id` exatos;
- release no estado `published`;
- escopo Global com `host_id IS NULL`, ou escopo host com o `host_id` autorizado;
- papel distinto de `mandatory_global_guidance`;
- embedding presente.

Documentos sem `release_id` ficam fora pelo inner join; bases sem `scope` não
podem corresponder aos filtros. O documento obrigatório é injetado diretamente,
mesmo quando o RAG não retorna chunks. A busca usa um embedding da consulta e
filtra em uma única consulta vetorial os complementares Globais e os documentos
do host autorizado. Falhas no RAG não removem o Markdown obrigatório.

Chamadas sem filtros, apenas com host, ou com duas versões da mesma base são
recusadas. A CLI também chama o resolver e não oferece argumento para escolher
livremente a base. `documentId`, quando informado, só restringe ainda mais os
resultados já autorizados.

## Injeção integral no provider

O Chat Back resolve e valida hash/estrutura da orientação antes da chamada ao
orquestrador. `toChatMessages` a acrescenta como uma mensagem de sistema
separada, integral e sem prefixo que modifique seus bytes de texto. A mensagem
vem antes de contexto do host, RAG e histórico. `sendToAI` recusa seguir sem o
documento. A segunda chamada usada para sugestões também recebe o documento.
O teste do provider inspeciona o corpo HTTP mockado e verifica que uma mensagem
de sistema contém exatamente o Markdown completo, não só um objeto intermediário.

As Golden Rules só aparecem como parte da fonte canônica; não existe segunda
cópia independente. A recuperação RAG exclui os chunks pelo `source_key` e
papel, sem excluir documentos complementares globais.

## Orçamento do modelo e deployment

O orçamento considera todas as mensagens efetivamente entregues ao provider:
persona, Markdown obrigatório, host, RAG, histórico, pergunta e reserva de
saída. O método aceito é `utf8-bytes-plus-verified-template-overhead-v1`: cada
byte UTF-8 de papel/conteúdo conta como limite superior, acrescido do overhead
do template de chat validado para o deployment. Bytes não são rotulados como
tokens; o deployment precisa comprovar esse limite superior e overhead. Se o
método não estiver comprovado/configurado, ou se o payload integral exceder o
limite, o envio falha antes da rede sem cortar o Markdown.

O modelo NVIDIA configurado por padrão é
`nvidia/nemotron-3.5-lightning-30b-a3b`. A ficha NVIDIA anuncia contexto de até
1M tokens; a referência da API indica `max_tokens` de saída até 32768. Esses
valores anunciados não provam a capacidade efetiva de um endpoint/deployment
específico. Cada ambiente precisa definir limites verificados para o endpoint
selecionado:

```text
NVIDIA_CONTEXT_WINDOW_TOKENS
NVIDIA_MAX_INPUT_TOKENS
NVIDIA_MAX_OUTPUT_TOKENS
NVIDIA_TOKEN_BUDGET_METHOD=utf8-bytes-plus-verified-template-overhead-v1
NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS
NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS
NVIDIA_REASONING_MODE=enabled|disabled
```

Com reasoning habilitado, configure também `NVIDIA_REASONING_BUDGET_TOKENS`,
`NVIDIA_MAX_REASONING_TOKENS` e `NVIDIA_REASONING_ACCOUNTING=within-output|additional`.
O provider NVIDIA envia `chat_template_kwargs.enable_thinking` explicitamente e
envia `reasoning_budget` conforme a configuração validada. `within-output`
conta reasoning dentro de `max_tokens`; `additional` reserva reasoning além da
saída e valida a janela total. O provider OpenAI-compatible bloqueia reasoning
até que seu transporte seja explicitamente implementado. Limites são próprios
de cada deployment; capacidades anunciadas pelo fabricante não configuram o
limite efetivo.

Para provedores OpenAI-compatible, use as variáveis equivalentes `OPENAI_*` e
confira o modelo e deployment efetivamente configurados. Se qualquer limite
estiver ausente, inconsistente, ou a entrada integral não couber, o provider
recusa a chamada com erro explícito. O `max_tokens` de saída continua reservado
e é verificado contra o limite efetivo informado. Não há suposição de que
capacidades de provedores diferentes se somem.

Referências do modelo NVIDIA: [ficha do Nemotron 3.5 Lightning](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/modelcard) e [referência da API de chat](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/apireference).

### Configurar o core no Portainer (PW2C)

O erro `context_budget_unverified` ocorre antes da chamada ao modelo.
Confira se o editor da stack inclui as entradas `NVIDIA_*` do bloco
`core.environment` de [docker-stack.yml](../../apps/docker/pw2c/docker-stack.yml).
O webhook de imagem sozinho preserva o ambiente antigo do serviço.

Confira o [orçamento por deployment](../ambiente.md). O teste de inclusão integral usa parâmetros sintéticos. Nenhum limite de capacidade pode ser inferido dessa fixture.

No Portainer, adicione ou atualize as variáveis no ambiente da stack,
preserve as demais configurações e as tags de imagem em uso e aplique
a atualização da stack. Confira o ambiente da nova tarefa do core e
teste uma conversa. A Base Global já publicada permanece no PostgreSQL.

## Verificações

Testes locais sem rede:

```bash
cd apps/packages/knowledge
npm run test:canonical
node ../../chat-back/node_modules/tsx/dist/cli.mjs --test ingestion/chunking.test.ts

cd ../../chat-back
npm run typecheck
npm test
```

Testes que escrevem no PostgreSQL usam `test-utils/run-isolated-postgres-test.ts`:
ele cria container Docker sem volume, publica a porta somente em loopback, cria
banco com nome aleatório e comentário com nonce, aplica migrations e descarta o
container em `finally`. O teste consulta o banco para confirmar host, nome e
comentário. `KNOWLEDGE_TEST_DATABASE=1` sozinho nunca autoriza conexão; destino
remoto, banco com outro nome ou sem atestado é recusado antes de escrita.
Comandos disponíveis: `test:security`, `test:ingestion`, `test:release`,
`test:rag`, `test:similarity`, `test:message-flow`, `conversation-concurrency` e
`agent-config` (persistência, autorização, isolamento e allowlist pública). O
harness não usa `Amostras Omnia` e não deixa dados após remover o container.

A ingestão separa hash da fonte, chunks/vetores e metadados. O perfil persistente
`__omnia_knowledge_ingestion` contém versão do chunker, limite de chunk e modelo
de embedding. Bytes, chunks e perfil idênticos são no-op. Mudanças apenas em
título, `sourceVersion` ou metadados são aplicadas transacionalmente no documento
e nos metadados de proveniência dos chunks, sem regenerar embeddings. Mudança de
conteúdo, chunking ou modelo invalida os vetores necessários. O retorno distingue
`contentUnchanged`, `metadataUpdated` e `embeddingsGenerated`.

`test:message-flow` publica uma release Global no banco descartável, valida hash
e versão do Markdown original, percorre o serviço central de processamento
usado por REST e pelo caminho streaming do SSE, executa RAG com embedding local
mockado e chama um provider HTTP local. O teste inspeciona o payload final:
Markdown integral uma única vez, hash/release/versão correspondentes e documento
complementar global recuperado, sem chunk obrigatório duplicado.

## Estado e limitações

- O contexto integral, identificação persistente, filtros fail-closed,
  chunking lossless, publicação transacional e rollback estão implementados.
- Limites, tokenizer/template e orçamento de reasoning ainda precisam ser
  preenchidos e verificados operacionalmente por deployment. Até lá, o provider
  bloqueia chamadas; não assume janela de um milhão com base apenas na ficha.
- O índice HNSW existente não foi alterado. Ainda é necessário medir planos com
  volume representativo antes de qualquer ajuste de `hnsw.ef_search`.
- O escopo de hospedeiro depende de claim verificada em modo shared ou de configuração exclusiva com ingresso restrito. Veja [ambiente](../ambiente.md).
- As versões antigas são preservadas; retenção/expurgo requer política aprovada.

## Embed por tenant

No chat-back, configure o modo compartilhado e um segredo aleatório distinto por
tenant (gere cada um com `openssl rand -hex 32` e substitua o exemplo).

```dotenv
KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared
OMNIA_EMBED_TENANTS='{"loja":{"hostId":"host_01","secret":"SUBSTITUA"}}'
```

Publique a base de `host_01` antes de testar. A orientação global continua
obrigatória. Configure `VITE_API_BASE_URL` para a API real no build do chat.
Compartilhe apenas o segredo de loja com o servidor da loja, em
`OMNIA_LOJA_SECRET`. Nesse servidor, após autenticar o usuário e verificar
se ele tem acesso à loja, gere um token por sessão.

```js
import { createHmac } from 'node:crypto';

function issueChatToken(subject) {
  // ID opaco e estável da sessão autenticada ou do usuário, definido pelo servidor.
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(subject)) throw new Error('ID inválido');
  const expires = Math.floor(Date.now() / 1000) + 900;
  const body = `loja.${subject}.${expires}`;
  const signature = createHmac('sha256', process.env.OMNIA_LOJA_SECRET)
    .update(body).digest('base64url');
  return `${body}.${signature}`;
}
```

Renderize o resultado no HTML da sessão, sem cache compartilhado.

```html
<script src="https://chat.example.com/embed.js" data-tenant-token="{{token}}" defer></script>
```

Use HTTPS e uma origem confiável para o iframe. O token ocupa o fragmento
da URL e segue no cabeçalho `X-Omnia-Tenant-Token` em cada chamada REST e SSE.
Quem tiver o token pode reutilizá-lo até expirar. Evite registrá-lo em logs.
Após 15 minutos neste exemplo, recarregue a página com um token novo.
Token inválido ou expirado gera HTTP 401. Sem o atributo, permanece o fluxo
de sessão por cookie. A identidade `embed:loja:<subject>` separa histórico e
memória por tenant. Para outro sistema, troque o nome assinado, o segredo e
o mapeamento para a base publicada correspondente.

## Política privada por integração

O Registry aceita `knowledgePolicy`: `required` é o padrão retrocompatível; `optional` admite ausência de publicação privada; `disabled` não consulta base privada. `knowledge` é obrigatório em `required` e `optional` e proibido em `disabled`. Todas as políticas preservam a publicação Global obrigatória, a identidade autenticada, o Host Context e as verificações independentes de permissão do Tool Calling. Uma publicação selecionada com falha não é silenciosamente descartada.

## CLI operacional compilada

O runtime inclui `node dist/apps/chat-back/src/db/knowledge-admin.js`, compilado pelo build do backend e sem dependência de `tsx` ou `drizzle-kit`. Configure `DATABASE_URL`; `prepare` também exige `NVIDIA_API_KEY`. A CLI oferece `global-check`, `list`, `host-status --host HOST`, `create-host --host HOST --name NAME`, `prepare --host HOST --version VERSION --file PATH --source-key KEY --source-version VERSION --title TITLE [--dry-run]`, `validate --host HOST --release UUID`, `integrity --host HOST --release UUID`, `publish --host HOST --release UUID --confirm` e `rollback --host HOST --release UUID --confirm`. Importa um documento UTF-8 de até 1 MB por operação; prepara somente documentos `complementary`. Todos os comandos privados exigem Host e validam propriedade da release. A CLI não é endpoint público.

## Verificação de integridade

A validação de release congela documentos e chunks por triggers PostgreSQL. Publicação e rollback recalculam o hash dos conteúdos, o manifesto, a continuidade/contagem dos chunks e a presença de embeddings sob lock transacional por base. `integrity` repete essa verificação em snapshot somente leitura. Não há cache de manifesto; o resolver de cada turno não recalcula todos os documentos para evitar custo por mensagem. Usuários SQL capazes de desabilitar triggers permanecem dentro da fronteira de confiança operacional do banco.

## SSRF e limites de rede

O adaptador recusa redirects, credenciais URL e HTTP remoto em produção. Antes da chamada, resolve todos os endereços DNS e bloqueia loopback, redes privadas, link-local, reservadas e metadata, salvo hostname interno exato em `HOST_HTTP_ALLOWED_INTERNAL_HOSTS`; endereços de metadata são sempre bloqueados. Essa verificação prévia não fixa a resolução usada pelo `fetch`, portanto não substitui proteção contra DNS rebinding. No Swarm, restrinja egress do serviço Registry/Core por firewall/rede para permitir somente endpoints externos aprovados e serviços internos explicitamente autorizados; não permita acesso a metadata. Hosts internos legítimos precisam de hostname exato e regra de egress específica. No Registry, a liberação é por integração com `allowInternalNetwork: true`; isso autoriza somente os hostnames exatos de `baseUrl` e `executionBaseUrl`. Para o adaptador HTTP estático use `HOST_HTTP_ALLOWED_INTERNAL_HOSTS`. Em produção, portas HTTPS diferentes de 443 também exigem `HOST_HTTP_ALLOWED_PORTS`.

`Dockerfile.core` copia todo o `dist` compilado, então também inclui a CLI; o build local confirma a emissão do artefato. Execução dentro da imagem final depende de build Docker disponível.

### Testes PostgreSQL descartáveis

O daemon Docker local está bloqueado por permissão no named pipe. Quando Docker estiver disponível, execute na raiz do repositório:

```sh
node apps/chat-back/node_modules/tsx/dist/cli.mjs apps/packages/knowledge/test-utils/run-isolated-postgres-test.ts conversation-concurrency
node apps/chat-back/node_modules/tsx/dist/cli.mjs apps/packages/knowledge/test-utils/run-isolated-postgres-test.ts message-flow
node apps/chat-back/node_modules/tsx/dist/cli.mjs apps/packages/knowledge/test-utils/run-isolated-postgres-test.ts release
```

Cada comando cria PostgreSQL pgvector com porta vinculada somente a loopback, nome/nonce aleatórios, migrações apropriadas e remoção do container ao final. O harness injeta o atestado temporário; não defina manualmente os marcadores `KNOWLEDGE_TEST_DATABASE*`. `conversation-concurrency` aplica apenas migrations do Core e habilita `POSTGRES_INTEGRATION_TESTS=1`; Knowledge `message-flow` exige a chave sintética local de NVIDIA apontada ao servidor mock interno, conforme o próprio teste. Os comandos não acessam banco externo.
