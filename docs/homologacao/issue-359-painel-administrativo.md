# Painel administrativo de Hosts, agentes e Knowledge · #359

**NO-GO em 22/12/2026.** A revisão publicada não contém o painel. A validação funcional abaixo é local. A decisão de liberação cabe ao responsável autorizado.

## Retomada e versão

- A worktree de infraestrutura estava em `feat/devops-homolog-environment`, base `bf781b06`, com alterações locais de CD, stack, providers e documentação. Foi preservada. Não adicionar arquivos de ambiente ao PR.
- A branch original `feat/admin-host-agent-knowledge-panel` estava em `5171473f` com o diagnóstico não versionado `docs/backend/painel-administrativo-hosts-agentes.md`. Na época faltava identidade administrativa. O arquivo foi preservado. O histórico atualizado está em [upload e ingestão](../backend/upload-knowledge-documents.md).
- A #360 implementou a candidata cumulativa em `2c2b9946`. O painel entrou em `88a800a8` e a documentação e o storage em `b3cd98f0`. O PR #365 já integrou os três. A branch da #359 avançou sem divergência até `origin/develop` em `71b76418` (23 commits). Versão local testada inclui o diff ainda sem commit.
- A base também inclui o widget #361 e a correção de sessão do PR #368. #362 trata do comportamento do agente, #363 da segurança do widget e #364 exige um piloto externo. As seis issues estavam abertas na consulta ao GitHub.

## Evidência de homologação

| Campo              | Informação                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| Cenário            | H01 · disponibilidade pública e identificação de versão                                                       |
| Ambiente           | [Homologação](https://projeto-itia-dois-homolog.cloud.grupopw2c.com.br/)                                      |
| Versão             | Web e Core em `9b98f11a12dd140c01abc7eabec2ae8c27c848d9`, PR #355, anterior ao painel                         |
| Pré-condições      | HTTPS com verificação TLS habilitada, sem credencial                                                          |
| Passos             | GET com curl -i em /, /health/live, /health/ready e /health. Abrir / no Chromium.                             |
| Resultado esperado | Página e Core disponíveis, banco acessível                                                                    |
| Resultado obtido   | Quatro respostas 200. Chromium exibiu Chat Omnia. Live ok, ready pass, database up.                           |
| Evidência          | Meta revision do HTML e X-Core-Revision de ready coincidem com os dois SHAs da stack. TLS aceito sem exceção. |
| Status             | Aprovado apenas para disponibilidade                                                                          |
| Issue relacionada  | #359 e #364                                                                                                   |

| Campo              | Informação                                                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Cenário            | H02 · disponibilidade administrativa e isolamento                                                                                      |
| Ambiente           | Homologação                                                                                                                            |
| Versão             | `9b98f11a`                                                                                                                             |
| Pré-condições      | Rotas instaladas, Registry e origem do Host permitida                                                                                  |
| Passos             | GET /admin e GET /api/knowledge/documents/account sem autenticação. Comparar o YAML fornecido e o histórico.                           |
| Resultado esperado | Painel instalado, acesso anônimo negado pela autenticação                                                                              |
| Resultado obtido   | /admin serviu HTML genérico 200. API respondeu 404 Cannot GET. CSP frame-ancestors permite apenas https://pilot-alpha.example.invalid. |
| Evidência          | `git merge-base --is-ancestor 88a800a8 9b98f11a` retornou 1. Stack sem KNOWLEDGE_MEMBERS e sem volume de originais.                    |
| Status             | Reprovado para versão. Escrita, login, provider real e piloto bloqueados.                                                              |
| Issue relacionada  | #359, #360, #363 e #364                                                                                                                |

O YAML enviado referencia `projeto-itia-2-homolog_postgres`, volume local `omnia_homolog_postgres_data`, pgvector pg16, recursos de Registry e Nginx exclusivos por nome e Web na porta padrão 8081. Todos os serviços usam a rede externa saudehd_network. O overlay privado descrito no rascunho local não aparece nessa stack. O nome qualificado reduz ambiguidades, mas não comprova a resolução DNS nem o isolamento efetivo.

Antes de gravar, o operador deve confirmar no Portainer os serviços e aliases reais, volume e nó, destino do upstream Nginx apenas no Core de homologação, limite multipart de 21 MiB, CSP e CORS restritos aos Hosts de teste, endpoints de integração e webhooks separados, segredos independentes de sessão, PostgreSQL, HMAC, Registry e provider sem revelar valores. Conferir origens e permissões em KNOWLEDGE_MEMBERS, storage absoluto privado em KNOWLEDGE_UPLOAD_DIR com volume próprio, acesso do processo, backups e restauração. Configurar o provider aprovado e conferir perfil de embeddings. A presença de variáveis NVIDIA não comprova disponibilidade.

No console interno autorizado da base de homologação, consultar sem expor porta ou dados de clientes e comparar o histórico com os journals do código.

```sql
SELECT extname, extversion FROM pg_extension WHERE extname = 'vector';
SELECT schemaname, tablename FROM pg_tables WHERE tablename LIKE '%migration%';
SELECT to_regclass('knowledge_hosts'), to_regclass('knowledge_agents'),
       to_regclass('knowledge_uploads'), to_regclass('knowledge_drafts');
SELECT conname, convalidated FROM pg_constraint
 WHERE conrelid = to_regclass('knowledge_uploads');
```

Core 0000–0006 e Knowledge 0000–0011 são esperados no código. Confirmar registros aplicados, vínculos legados, FKs upload_owner e upload_release e publicações por base antes do piloto. A saúde não certifica migrations. Nenhuma migration nova neste diff.

## Operação e contrato

Entrar pelo Host autenticado e abrir o iframe /admin conforme o [contrato de integração](../backend/upload-knowledge-documents.md). O servidor do Host emite uma credencial Registry v2 de uso único por solicitação. A identidade individual, o tenant e a integração vêm do token verificado. KNOWLEDGE_MEMBERS concede viewer, editor ou admin. A API exige cabeçalho explícito e não utiliza cookies do chat para autorizar escritas. O frontend envia X-Knowledge-Actor após carregar a conta para detectar troca de usuário. Esse cabeçalho opcional só pode restringir o acesso. Credenciais de widget e instalação são recusadas.

Em Sistemas, cadastrar e abrir Ver agentes. O cadastro administrativo não ativa o Registry. Em Agentes, cadastrar e abrir Gerenciar documentos. O POST /api/knowledge/documents/agents agora devolve o UUID do agente. GET /api/knowledge/documents/agents/:id exige o Host selecionado por X-Knowledge-Host e retorna 404 fora do escopo. O uso pelo widget exige configuração própria. Os agentes do mesmo Host compartilham a base.

Enviar um documento e acompanhar etapa, formato, data, versão, erro e publicação. Em Publicações, comparar a ativa e a candidata, revisar remoções, validar e confirmar a publicação. Falhas pendentes bloqueiam validação. A API reutiliza os serviços Knowledge. O botão Sair do painel desmonta o conteúdo e envia `omnia:logout-request` ao pai. O Host deve validar origem e janela, encerrar a sessão individual, parar de assinar e comunicar `omnia:logout` ao iframe quando a sessão terminar. Confirmar revogação no emissor real. O fechamento local sozinho não encerra a sessão externa.

## Evidências locais

| Campo              | Informação                                                                                                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cenário            | L01 · persistência, autorização, publicação e busca                                                                                                                                                                                     |
| Ambiente           | Docker local, PostgreSQL descartável em loopback com pgvector                                                                                                                                                                           |
| Versão             | 71b76418 com alterações locais da #359                                                                                                                                                                                                  |
| Pré-condições      | Docker Desktop e dependências dos lockfiles instaladas                                                                                                                                                                                  |
| Passos             | Executar test:uploads e demais scripts abaixo, em série                                                                                                                                                                                 |
| Resultado esperado | Isolamento A/B, persistência, publicação atômica e busca cumulativa                                                                                                                                                                     |
| Resultado obtido   | Cadastro e leitura por UUID, filtros dos dois tenants e 401/403/404 corretos. A preservado durante 503, A+B após retry. Substituição, remoção, concorrência, rollback, rejeição de candidata obsoleta e de publicação cruzada passaram. |
| Evidência          | isolated-uploads.ts, panel-flow.ts, test-release-concurrency.ts e test-secure-retrieval.ts. Uma publicação concorrente vence. BETA-4836 presente na busca Beta e ausente no contexto Alpha.                                             |
| Status             | Aprovado localmente com vetores sintéticos, busca pgvector e montagem de contexto reais. Gerador sintético confere códigos e ausência de evidência. Sem prova de relevância semântica ou resposta do modelo real.                       |
| Issue relacionada  | #359, #360 e #363                                                                                                                                                                                                                       |

| Campo              | Informação                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cenário            | L02 · interface e sessão                                                                                                                                                      |
| Ambiente           | Chromium local, build Web, Nest e PostgreSQL reais, Host sintético                                                                                                            |
| Versão             | 71b76418 com alterações locais da #359                                                                                                                                        |
| Pré-condições      | Chrome e Playwright, build frontend, runner isolado                                                                                                                           |
| Passos             | Executar PANEL_BROWSER=1 com test:uploads. Abrir Sistemas, criar Host e agente, enviar TXT, processar, validar, confirmar, recarregar, enviar TXT vazio, sair e reentrar.     |
| Resultado esperado | Persistência, erros visíveis, saída e nenhum overflow horizontal                                                                                                              |
| Resultado obtido   | Publicação visível depois da recarga, erro e validação desabilitada para conteúdo vazio, saída e reentrada. Sem erro JS, console de erro ou HTTP ≥400 no fluxo.               |
| Evidência          | panel-browser.mjs verifica largura do documento em 320, 375, 768, 1024 e 1440 px nos temas light e dark solicitados no iframe.                                                |
| Status             | Aprovado localmente. Sem auditoria completa de contraste. A fila é avançada pelo worker real chamado pelo teste. O emissor de teste e os assets são servidos pelo Playwright. |
| Issue relacionada  | #359 e #364                                                                                                                                                                   |

### Reprodução

Na raiz da worktree com dependências instaladas por npm ci na raiz e nos três pacotes, executar em PowerShell. O teste opcional usa Playwright disponível no NODE_PATH ou instalado localmente. O caminho abaixo corresponde à instalação global do Playwright CLI usada nesta execução.

```powershell
foreach ($app in 'apps/chat-back','apps/chat-omnia') {
  foreach ($check in 'typecheck','lint','build','test') {
    npm --prefix $app run $check
  }
}
npm --prefix apps/chat-back run test:e2e
foreach ($suite in 'uploads','security','release','ingestion','similarity','rag','message-flow','canonical','isolation') {
  npm --prefix apps/packages/knowledge run "test:$suite"
}
node apps/chat-back/node_modules/tsx/dist/cli.mjs apps/packages/knowledge/test-utils/run-isolated-postgres-test.ts conversation-concurrency
$env:NODE_PATH="$env:APPDATA/npm/node_modules/@playwright/cli/node_modules"
$env:PANEL_BROWSER='1'
npm --prefix apps/packages/knowledge run test:uploads
npm run format:check
git diff --check
```

Backend 379 passaram, 2 ignorados na suíte padrão e executados separadamente com banco (message-flow e conversation-concurrency). E2E 1 passou. Frontend 53 passaram. Builds, typechecks, lint e nove scripts Knowledge passaram. O lint do Core mantém 11 avisos em arquivos sem alteração. Prettier e git diff --check aprovados nos arquivos da entrega. A verificação global do Prettier aponta o diagnóstico anterior não versionado, preservado fora do diff.

## Critérios de aceite

| Item                                   | Estado                | Evidência ou limite                                                           |
| -------------------------------------- | --------------------- | ----------------------------------------------------------------------------- |
| Painel autenticado e funcional         | Comprovado localmente | L02                                                                           |
| Autenticação administrativa individual | Parcial               | L01 e L02 com emissor de teste. Falta login e revogação do Host real          |
| Cadastro de Hosts                      | Comprovado localmente | L01 e L02                                                                     |
| Listagem de Hosts                      | Comprovado localmente | L01 e L02                                                                     |
| Criação de agentes                     | Comprovado localmente | L01 e L02                                                                     |
| Listagem de agentes                    | Comprovado localmente | L01 e L02                                                                     |
| Persistência PostgreSQL                | Comprovado localmente | Recarga e reentrada, sem ensaio de restauração                                |
| Isolamento entre tenants               | Comprovado localmente | L01. Infraestrutura remota bloqueada                                          |
| Listagem de documentos                 | Comprovado localmente | L02                                                                           |
| Estados de processamento               | Comprovado localmente | L01 e L02                                                                     |
| Mensagens de erro                      | Parcial               | Falha de conteúdo e acesso. Sem simulação completa de rede e 500 em navegador |
| Consulta da ativa e candidata          | Comprovado localmente | L02                                                                           |
| Validação de releases                  | Comprovado localmente | L01 e L02                                                                     |
| Publicação pelo painel                 | Comprovado localmente | L02                                                                           |
| Preservação de documentos              | Comprovado localmente | L01                                                                           |
| Operações sem CLI administrativa       | Comprovado localmente | L02                                                                           |
| Interface responsiva                   | Parcial               | L02 mede largura em Documentos, falta revisão visual integral                 |
| Testes automatizados aprovados         | Comprovado localmente | Suítes acima. Formatação global pendente fora do diff                         |
| Testes reais de banco                  | Comprovado localmente | L01                                                                           |
| Homologação                            | Bloqueado             | H02                                                                           |
| Documentação atualizada                | Comprovado            | Este relatório                                                                |
| Evidências reproduzíveis               | Comprovado localmente | Comandos e testes acima                                                       |

## Entrega e repetição externa

Após autorização, versionar apenas as alterações da #359, incluindo o teste de navegador e este documento. Abrir PR de `feat/admin-host-agent-knowledge-panel` para `develop`. Não reaplicar os commits do PR #365. O CD versionado nesta revisão atende main. O fluxo de homologação na outra worktree ainda é um rascunho. Não há garantia de publicação automática a partir de develop. A equipe autorizada deve disponibilizar imagens Web e Core do SHA aprovado de develop pela via de homologação, sem tags de produção, conferir migrations, storage, origens e isolamento, e repetir H01/H02.

Somente após essa confirmação, repetir L02 pelo Host real com Empresa Piloto Alpha, Sistema Alpha, Assistente Alpha, manual-alpha.txt (ALPHA-7291, 08h17, Protocolo Aurora) e Empresa Piloto Beta, Sistema Beta, Assistente Beta, manual-beta.txt (BETA-4836, 10h43, Protocolo Horizonte). Registrar IDs de releases e fontes recuperadas, contexto, resposta e fallback separadamente. Verificar o segundo documento Alpha sem perder o primeiro, repetir acesso cruzado e expiração, testar reinício e restauração em ambiente autorizado. Nunca rodar o runner destrutivo contra a stack. A #364 continua independente.
