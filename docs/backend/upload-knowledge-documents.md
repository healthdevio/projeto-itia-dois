# Painel e ingestão de Knowledge (#359 e #360)

## Publicação cumulativa

O resolver escolhe uma só publicação por base. Antes, cada envio abria uma versão contendo apenas aquele arquivo. Ao publicar B, o resolver perdia A. Agora a primeira edição trava a base privada e cria uma candidata vinculada ao ID da versão ativa. Uma chave primária em knowledge_drafts limita a uma candidata por base.

A transação de draft.ts copia documentos, chunks, metadados e vetores por SQL, com novos IDs e a mesma source_key. As edições seguintes reutilizam a candidata. O custo é proporcional ao tamanho da base a cada versão, inclusive em disco e WAL. Só o conteúdo alterado requer processamento. Não há referências mutáveis compartilhadas. O original imutável continua identificado pelo uploadId.

- A adição usa uma chave opaca. O nome é só um título. A versão da origem é o SHA-256 do original. O pipeline calcula também o hash do texto.
- A substituição mantém a chave. A remoção apaga apenas a cópia da candidata. A validação existente exige ao menos um documento. Para desativar uma base inteira é necessário um procedimento operacional separado.
- As escritas travam a base e a release. A validação do Knowledge trava a release, verifica conteúdo e embeddings e congela o manifesto. Um gatilho impede validar com jobs pendentes ou falhos sem descarte explícito. Uma versão validada só pode ser publicada ou abandonada pelo painel.
- O publicador verifica a origem da candidata sob o lock da base e troca a ativa na mesma transação. Se outra publicação ou rollback mudou a origem, descarte a candidata e reaplique as edições. Falha de publicação preserva a ativa. Rollback continua operacional pelo mecanismo de Knowledge. Nenhuma CLI é disparada pela API.
- Não publique diretamente candidatas unitárias legadas. Antes de atualizar, inventarie versões building e validated anteriores, confira a ativa e reenvie as alterações pela candidata cumulativa. Esta mudança não reconstrói automaticamente conteúdo perdido antes da migração.

## Identidade e contratos

O sistema de origem autentica a pessoa e assina um token Registry v2 por requisição, com subject individual derivado da sessão. Use HOST_ADAPTER=registry, HOST_CONTEXT_ENABLED=1, KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared, OMNIA_REGISTRY_FILE e as chaves da integração no servidor. Configure KNOWLEDGE_MEMBERS como JSON. Exemplo sintético

```json
[{"integration":"portal","host":"host_a","tenant":"a","subject":"alice","role":"admin"}]
```

Vínculo ausente ou duplicado não concede permissão. A sessão standalone não autoriza o painel. A permissão cobre os sistemas do tenant inteiro. O Host assinado identifica a integração inicial. X-Knowledge-Host seleciona uma base privada cadastrada para o tenant. O servidor valida o vínculo no banco. A base Global não é elegível. O cadastro de membros é operacional e exige recarregar configuração. A segurança depende de o emissor não aceitar subject fornecido livremente pelo browser.

Abra `/admin?embed=1&system=portal&parentOrigin=https%3A%2F%2Fhost.test` em iframe no Host permitido. Responda a omnia:request com omnia:credential usando o SDK, conferindo origem, janela e ID. Não envie segredos ao browser. Agentes compartilham a publicação do sistema. Selecionar agente não altera o escopo RAG do widget (#361). Comportamento e aparência ficam na #362.

Todas as operações usam X-Omnia-Tenant-Token e prefixo `/api/knowledge/documents`. Respostas JSON têm success e data. O download retorna bytes.

| Papel mínimo | Operação                                                                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| viewer       | GET /account lista sistemas, agentes e limites. No primeiro acesso registra a associação assinada da base privada existente. Se faltar base, só admin a cria automaticamente.                                       |
| viewer       | GET na raiz retorna jobs, documents e releases. GET /:uploadId consulta um envio. GET /:uploadId/original baixa o original.                                                                                         |
| editor       | POST /agents com name. POST na raiz com multipart file, Idempotency-Key de 16 a 128 letras ASCII, números, hífen ou sublinhado e X-Replace-Document opcional com UUID do documento. Retorna id para acompanhamento. |
| editor       | POST /:uploadId/retry ou /:uploadId/discard, POST /:documentId/remove e POST /:releaseId/validate.                                                                                                                  |
| admin        | POST /hosts com name, POST /:releaseId/publish ou /:releaseId/abandon. Um novo Host precisa de integração Registry própria antes do uso no chat.                                                                    |

A chave repetida retorna o mesmo ID se os bytes e o destino coincidem. Conflitos retornam 409. O hash também evita duplicação na versão em edição e permite readição após remoção com nova chave. Recurso fora do escopo não retorna dados. Ações de escrita e pedidos de validação e publicação registram o ator em knowledge_actions.

## Processamento

- Um arquivo por chamada, até 20 MiB. O proxy admite 21 MiB para o envelope. KNOWLEDGE_UPLOAD_MAX_DAILY aceita de 1 a 1000, padrão de 20 envios por Host em 24 horas. Erros de transporte, tamanho e nome podem ser rejeitados antes do cadastro.
- O worker verifica SHA-256, extensão, MIME e conteúdo. PDF.js (pdfjs-dist) aceita até 500 páginas com camada textual, sem OCR. Mammoth extrai texto de DOCX sem renderizar HTML. TextDecoder aceita TXT UTF-8 estrito. Máximo de 500 mil caracteres extraídos.
- O chunker lossless-v1 usa até 4000 caracteres, sem sobreposição, com ordem, offsets, origem e página quando disponível. Vetores de 2048 dimensões pelo provider existente, NVIDIA_EMBEDDING_MODEL padrão nvidia/nemotron-3.5-embed-1b. Configure NVIDIA_API_KEY e EMBEDDING_PROTECTION_HMAC_KEY. Divergência de perfil prévio bloqueia a ingestão. Antes de mudar de modelo é necessária migração explícita de todo o índice.
- A API grava received e o estágio queued. Com DATABASE_URL e KNOWLEDGE_MEMBERS configurados, o serviço consulta a fila a cada 2 segundos. O PostgreSQL distribui jobs por FOR UPDATE SKIP LOCKED. Processing passa por extracting e embedding. A gravação de documento, chunks e ready é atômica e exige número de tentativa e release válidos.
- Heartbeat a cada 20 segundos por até uma hora. Após dois minutos sem renovação, outro ciclo pode assumir o job interrompido. Uma tentativa antiga perde o direito de gravar. Falhas transitórias reconhecidas de rede, 408, 429 e 5xx aguardam 10 e 20 segundos antes de duas repetições automáticas. Após a terceira falha, retry manual após 40 segundos. Máximo de quatro tentativas. Erro permanente exige descarte e novo envio corrigido. A fila persiste o último motivo, não um histórico de cada erro.
- O painel consulta novamente o servidor. Percentual só para transferência. A etapa de processamento é independente do estado da publicação.

## Storage e recuperação

A migration 0010 cria knowledge_uploads. A 0011 cria vínculos, agentes, candidatas, auditoria, idempotência, índice da fila e gatilho. Envios antigos interrompidos sem chave de origem ficam falhos. As FKs upload_owner e upload_release são NOT VALID para dados legados. Antes da homologação, vincule as bases antigas ao tenant correto, confira inconsistências e valide as constraints após reconciliação. Novas gravações já são verificadas.

Os originais ficam em KNOWLEDGE_UPLOAD_DIR/{tenant}/{host}/{uuid}.bin, diretórios privados e arquivos 0600. Em produção o caminho deve ser absoluto. Monte o volume no Core, fora da raiz web, com escrita pelo usuário do processo. Em desenvolvimento o padrão é ./knowledge-uploads.

- Retenção inicial indefinida de originais, falhas, versões abandonadas, substituídas e removidas, chunks históricos e auditoria. Sem expurgo automático. Descartar uma falha tira o bloqueio de validação e preserva o registro.
- Upload interrompido antes do processamento multipart completo não cria job. Uma falha entre escrita no volume e commit pode deixar órfão. Inventarie arquivos sem linha correspondente, isole e revise manualmente antes de qualquer expurgo. Confira todas as versões e backups. Não remova originais referenciados pelo histórico.
- Monitore espaço livre, inodes, idade da fila e crescimento dos snapshots. Só os originais podem consumir 400 MiB por Host por dia no limite padrão. Use quota e alarme no storage. Mantenha backups privados e cifrados do volume e PostgreSQL no mesmo ponto de consistência. Para restaurar, suspenda escritas, restaure ambos em ambiente isolado, confira SHA-256 e permissões e teste download, recuperação e rollback antes de liberar tráfego.

## Preparação Swarm (#364)

A stack base pw2c fixa compute01, rede externa e destinos de serviço. Use stacks separadas, credenciais, Registry, bancos, portas e volumes distintos. A partir de apps/docker com variáveis da stack configuradas, use apenas a validação local abaixo. A saída pode incluir segredos e não deve ser anexada ao PR.

```sh
docker stack config -c pw2c/docker-stack.yml -c knowledge-storage.yml -c knowledge-hml.yml
docker stack config -c pw2c/docker-stack.yml -c knowledge-storage.yml
```

Na primeira composição use OMNIA_STORAGE_ENV=hml, rede overlay externa exclusiva omnia-knowledge-hml, porta livre e volume externo omnia-originals-hml. O alias do Core só pode existir nessa rede privada. A segunda composição preserva os destinos de produção e usa OMNIA_STORAGE_ENV=prod e omnia-originals-prod. Nunca a use para testes. O label omnia_originals deve ter o valor do ambiente em um único nó elegível. A restrição de hostname da stack base também precisa ser satisfeita. Para dois ambientes no mesmo cluster ajuste o posicionamento em infraestrutura antes de provisionar. Volume local não acompanha remanejamento. Se o nó falhar, restaure o volume antes de mover o label.

## Verificação reproduzível

Use as dependências dos lockfiles de apps/chat-back, apps/chat-omnia e apps/packages/knowledge, Node compatível com os pacotes e Docker ativo. A partir da raiz

```sh
npm --prefix apps/chat-back run typecheck
npm --prefix apps/chat-back run lint
npm --prefix apps/chat-back run build
npm --prefix apps/chat-back test
npm --prefix apps/chat-back run test:e2e
npm --prefix apps/chat-omnia run typecheck
npm --prefix apps/chat-omnia run lint
npm --prefix apps/chat-omnia run build
npm --prefix apps/chat-omnia test
node apps/chat-back/node_modules/typescript/bin/tsc -p apps/packages/knowledge/tsconfig.json --rootDir apps/packages --noEmit false --outDir apps/chat-back/node_modules/.tmp/knowledge-build
npm --prefix apps/packages/knowledge run test:uploads
npm --prefix apps/packages/knowledge run test:security
npm --prefix apps/packages/knowledge run test:release
npm --prefix apps/packages/knowledge run test:ingestion
npm --prefix apps/packages/knowledge run test:similarity
npm --prefix apps/packages/knowledge run test:rag
npm --prefix apps/packages/knowledge run test:message-flow
node apps/chat-back/node_modules/tsx/dist/cli.mjs apps/packages/knowledge/test-utils/run-isolated-postgres-test.ts conversation-concurrency
npm --prefix apps/packages/knowledge run test:canonical
npm --prefix apps/packages/knowledge run test:isolation
git diff --check
```

Os runners isolados criam bancos descartáveis e aplicam migrations. Não aponte os testes para ambiente compartilhado. Execute em série para evitar timeout do Docker.

## Evidências e checklist do PR

| Item                              | Situação                         | Evidência ou próxima verificação                                                                                                                                                                                                                                                                                            |
| --------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A e D, adição e falha             | Implementada e comprovada        | isolated-uploads.ts recupera Alpha, mantém Alpha durante 503 e recupera Alpha e Bravo após retry sem recalcular Alpha.                                                                                                                                                                                                      |
| B, substituição                   | Implementada e comprovada        | Alpha2 e Bravo substituem Alpha e Bravo na busca ativa.                                                                                                                                                                                                                                                                     |
| C, remoção                        | Implementada e comprovada        | Alpha2 permanece até publicar e depois só Bravo é recuperado.                                                                                                                                                                                                                                                               |
| E, concorrência                   | Implementada e comprovada        | Charlie e Delta simultâneos preservam Bravo. Só uma publicação concorrente é aceita.                                                                                                                                                                                                                                        |
| F, rollback                       | Implementada e comprovada        | Retorno a Alpha e rejeição da candidata obsoleta.                                                                                                                                                                                                                                                                           |
| Autenticação e autorização da API | Implementada e comprovada        | panel-flow.ts usa tokens assinados, rejeita anônimo, viewer e seleção de outro tenant.                                                                                                                                                                                                                                      |
| Isolamento por Host               | Implementada e comprovada        | Serviços no PostgreSQL bloqueiam IDs externos, download, retry e publicação. Bravo em dois tenants permanece separado.                                                                                                                                                                                                      |
| Persistência e retry              | Implementada e comprovada        | Job vencido retomado, duas solicitações de retry manual com um vencedor, arquivo sem texto rejeitado.                                                                                                                                                                                                                       |
| Painel                            | Implementada, mas não homologada | Teste da comparação por origem e versão, build e contratos HTTP. Falta executar o fluxo no navegador com emissor real.                                                                                                                                                                                                      |
| Storage                           | Implementada, mas não homologada | Configurações compostas localmente. Falta reinício real do serviço e restauração de backup no Swarm.                                                                                                                                                                                                                        |
| Contexto e resposta               | Parcial                          | panel-flow.ts recupera SOLAR-918, QUARTZO-715 e LUNAR-431, repete após incluir MARTE-802 e testa ausência. Busca pgvector e construção do contexto reais. Vetores sintéticos iguais testam pertencimento e o gerador simulado procura códigos no contexto. Não medem relevância semântica nem comportamento do modelo real. |
| NVIDIA                            | Bloqueada                        | Sem credencial real disponível. Repetir perguntas e fallback com provider autorizado.                                                                                                                                                                                                                                       |
| Segurança adicional (#363)        | Pendente                         | Avaliar isolamento do parser, limites de descompressão DOCX e memória, quotas físicas, revogação de vínculos, auditoria de leitura e validação de dados legados.                                                                                                                                                            |
| Homologação externa (#364)        | Pendente                         | Entrar pelo Host, selecionar agente, enviar os três formatos, recarregar, validar e publicar. Conferir trechos e respostas no widget, pergunta sem evidência, nova publicação cumulativa e segundo tenant. Registrar IDs das versões e códigos sintéticos sem tokens.                                                       |
