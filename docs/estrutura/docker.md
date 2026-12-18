# Docker e Portainer

Este documento descreve como o Chat Omnia é empacotado, executado localmente e publicado no Docker Swarm gerenciado pelo Portainer. A configuração versionada é a fonte para o comportamento esperado; ela não confirma, por si só, o estado atual do cluster ou da stack implantada.

Antes de aplicar a stack, confira a branch e compare `apps/docker/pw2c/docker-stack.yml` com o conteúdo atualmente implantado no Portainer. O antigo `apps/docker/pw2c/stack.env.example` não existe neste checkout; use a tabela de variáveis deste guia e mantenha valores reais fora do Git.

## Visão do fluxo

```mermaid
flowchart LR
    Dev[Desenvolvimento local] --> Compose[Docker Compose]
    Compose --> DB[(PostgreSQL + pgvector)]
    PR[Pull request / push] --> CI[GitHub Actions CI]
    CI -->|CI aprovada em main| CD[GitHub Actions CD]
    CD -->|build, scan e push| Registry[Registry PW2C]
    CD -->|se DEPLOY_ENABLED=true| Hook[Webhooks dos serviços Portainer]
    Hook --> Swarm[Docker Swarm]
    Browser[Navegador] --> Web[web: Nginx + bundle React]
    Web -->|/api e /health| Core[core: NestJS]
    Core --> DB2[(postgres: PostgreSQL)]
    Core --> AI[Provider de IA]
```

O Compose local e a stack Swarm têm funções diferentes. O Compose é para desenvolvimento e inicia o PostgreSQL (e um serviço de migrations do pacote Knowledge). A stack Swarm descreve os serviços de produção `postgres`, `core` e `web`. O GitHub Actions publica imagens; opcionalmente aciona webhooks para recriar os serviços `core` e `web`. O webhook não envia nem atualiza o arquivo YAML da stack.

## Arquivos e responsabilidades

| Arquivo                             | Responsabilidade                                                                                                     |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `apps/docker/Dockerfile.core`       | Build multi-stage da API NestJS; runtime como usuário `node`, porta interna 3000, health check e entrypoint.         |
| `apps/docker/entrypoint.sh`         | Aguarda o PostgreSQL, executa migrations do `chat-back` e do Knowledge e inicia a API.                               |
| `apps/docker/Dockerfile.web`        | Build Vite e imagem Nginx não-root que serve o frontend.                                                             |
| `apps/docker/nginx.conf`            | Serve SPA/assets; encaminha `/api/*` e endpoints `/health` para `projeto-itia-2_core:3000`; deixa SSE sem buffering. |
| `apps/docker/Dockerfile`            | Imagem auxiliar de migrations do pacote Knowledge usada pelo Compose local.                                          |
| `apps/docker/Dockerfile.knowledge`  | Imagem de migrations Knowledge separada; a stack Swarm aplica essas migrations no entrypoint do Core.                |
| `apps/docker/docker-compose.yml`    | PostgreSQL local em `localhost:5433` e serviço `migrations` do Knowledge.                                            |
| `apps/docker/pw2c/docker-stack.yml` | Definição versionada da stack Swarm com `postgres`, `core`, `web`, rede overlay com subnet dedicada e volume.        |
| `apps/docker/backup-postgres.sh`    | Dump custom do PostgreSQL, criptografado com `age`, para filesystem externo montado.                                 |
| `.github/workflows/ci.yml`          | Valida frontend/backend e constrói imagens para verificar os Dockerfiles.                                            |
| `.github/workflows/cd.yml`          | Depois de CI aprovada em `main`, escaneia e publica imagens; deploy opcional por webhooks.                           |

## Desenvolvimento local com Docker Compose

Na raiz do repositório, crie `apps/docker/.env` com uma senha exclusiva de desenvolvimento (não a reutilize em produção):

```dotenv
POSTGRES_PASSWORD=senha-local
```

Suba somente o banco conforme o README raiz:

```bash
docker compose --env-file apps/docker/.env -f apps/docker/docker-compose.yml up -d postgres
```

O banco é publicado em `localhost:5433` e o container escuta na porta 5432. O volume nomeado `omnia_postgres_data` persiste dados entre reinícios. O health check usa `pg_isready`.

O serviço Compose `migrations` executa o `Dockerfile` auxiliar e aplica migrations do pacote `apps/packages/knowledge`; ele não inicia a API nem substitui `npm run db:migrate` do `apps/chat-back`. Para o banco principal do chat, configure `DATABASE_URL` no backend e rode o comando de migration do backend conforme o README. Para encerrar os containers, use `docker compose ... down`; `down -v` remove volumes e apaga os dados locais.

Valide a configuração expandida sem iniciar containers:

```bash
docker compose --env-file apps/docker/.env -f apps/docker/docker-compose.yml config --quiet
```

## O que cada serviço Swarm faz

| Serviço no YAML | Função                                                                                               | Rede/porta                                                                          | Persistência e escala                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `postgres`      | PostgreSQL 16 com pgvector e `pg_stat_statements`.                                                   | Só na overlay externa `saudehd_network`, porta interna 5432; não publicada no host. | Volume `omnia_postgres_data`; placement fixo no nó `compute01`; uma réplica. O volume é local ao nó. |
| `core`          | API NestJS, migrations do chat e do Knowledge no startup, integração com provider e acesso ao banco. | Overlay externa `saudehd_network`, porta interna 3000; não publicada diretamente.   | Uma réplica configurada no nó `compute01`; health check em `/health/live`.                           |
| `web`           | Nginx e arquivos estáticos do frontend React.                                                        | Overlay externa `saudehd_network`; publica `OMNIA_WEB_PORT` no host (padrão 8080).  | Uma réplica configurada no nó `compute01`; health check HTTP local em `/`.                           |

O `web` encaminha `/api` e os três caminhos `/health` ao hostname DNS `projeto-itia-2_core` na porta 3000. A configuração de proxy desativa buffering para que as respostas SSE cheguem progressivamente e permite até 330 segundos para respostas demoradas do provider. Assets com hash recebem cache longo; `index.html` não é cacheado.

### URL REST embutida na imagem web

O frontend seleciona REST quando `VITE_API_BASE_URL` está definido; sem ela, o build usa mock e o Vite local usa o proxy. `Dockerfile.web` agora define `VITE_API_BASE_URL=.` por padrão antes de executar o build do Vite. O cliente já inclui `/api/...` nos caminhos, então `.` faz as chamadas como `./api/...` na mesma origem, que o Nginx encaminha a `projeto-itia-2_core:3000`. Não use `/api` como valor-base, pois duplicaria o prefixo e criaria caminhos `/api/api/...`. Um valor diferente pode ser passado como build arg se o ambiente realmente usar outra origem/base.

O `.dockerignore` exclui arquivos `.env` do contexto; a configuração de produção deve vir do build arg, não de um arquivo local acidental. No Vite local, sem `VITE_API_BASE_URL`, o proxy é o padrão. Para chamar outro origin durante desenvolvimento, configure a URL completa do Core e permita essa origem em `CORS_ORIGINS`.

O serviço `core` tem health check de liveness. O endpoint `/health/ready` verifica prontidão incluindo banco; o endpoint usado pelo health check da imagem/stack é `/health/live`. Não confunda container saudável com confirmação de que todos os fluxos externos (provider, Portainer ou domínio) funcionam.

O Postgres não tem placement distribuído porque usa volume Docker local. Se `compute01` ou o volume se perder, agendar o serviço em outro nó não recupera os dados: é necessário restaurar backup ou migrar dados explicitamente. O backup externo é parte da operação, não é criado pela stack automaticamente.

## Imagens e ciclo de entrega

O workflow de CI valida código e constrói `Dockerfile.core` e `Dockerfile.web`, sem publicar as imagens de produção. O CD é disparado pelo evento de conclusão da CI em `main` e continua apenas se a execução correspondente terminou com sucesso. Ele faz checkout do SHA aprovado, constrói imagens `linux/amd64`, executa Trivy para vulnerabilidades HIGH/CRITICAL com correção disponível, e publica no registry privado:

| Imagem                                      | Dockerfile                    | Tags publicadas                                    |
| ------------------------------------------- | ----------------------------- | -------------------------------------------------- |
| `registry.cloud.grupopw2c.com.br/chat-core` | `apps/docker/Dockerfile.core` | `latest`, SHA do commit e nome da branch (`main`). |
| `registry.cloud.grupopw2c.com.br/chat-web`  | `apps/docker/Dockerfile.web`  | `latest`, SHA do commit e nome da branch (`main`). |

As imagens recebem SBOM e provenance. Credenciais do registry são secrets do GitHub Actions; nunca devem ser copiadas para arquivos versionados.

O deploy do workflow só roda com a repository variable `DEPLOY_ENABLED=true` e após publicação bem-sucedida. Usa os environment secrets `PORTAINER_WEBHOOK_CORE` e `PORTAINER_WEBHOOK_WEB` para acionar webhooks individuais dos serviços. O Postgres não recebe webhook. Com a stack usando `latest`, cada serviço acionado deve puxar a imagem recém-publicada. A conclusão do workflow não prova que o serviço está saudável; confira Portainer/Swarm após o acionamento.

## Portainer: stack e configuração

No Portainer, a stack implantada tem um nome definido no ambiente; o prefixo desse nome aparece nos serviços Swarm. Assim, o YAML `services: core` pode aparecer como `<stack>_core` em `docker service ls`. Não fixe o prefixo `omnia_` nos comandos sem confirmar o nome real da stack.

Ao alterar a configuração da stack:

1. Revise `apps/docker/pw2c/docker-stack.yml` e os exemplos/documentos de configuração; não registre `.env` real ou exporte secrets para o Git.
2. No Portainer, abra a stack correta e revise o conteúdo Compose e as variáveis de ambiente persistidas nela.
3. Aplique o YAML e as variáveis atualizados por **Update the stack**. Isso é distinto do webhook de serviço usado pelo CD.
4. Confira a convergência das tasks, health checks, logs e resposta HTTP depois da atualização.

Variáveis reconhecidas diretamente no YAML da stack atual:

| Variável                                                                                                                 | Uso                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`                                                                      | Credenciais/nome do banco. A senha é obrigatória (Compose falha se ausente).          |
| `OMNIA_CORE_IMAGE`, `OMNIA_WEB_IMAGE`                                                                                    | Imagens dos serviços; por padrão apontam para `chat-core:latest` e `chat-web:latest`. |
| `CORE_PORT`                                                                                                              | Porta interna do Core; a stack define 3000 e o health check usa essa porta.           |
| `OMNIA_WEB_PORT`                                                                                                         | Porta publicada pelo serviço `web`, padrão 8080.                                      |
| `AI_PROVIDER`, `NVIDIA_API_KEY`, `NVIDIA_MODEL`, `NVIDIA_BASE_URL`, `NVIDIA_TIMEOUT_MS`, `NVIDIA_MAX_TOKENS`             | Seleção/configuração do provider NVIDIA. Não imprima a chave em logs ou suporte.      |
| `NVIDIA_CONTEXT_WINDOW_TOKENS`, `NVIDIA_MAX_INPUT_TOKENS`, `NVIDIA_MAX_OUTPUT_TOKENS`                                    | Limites de contexto/entrada/saída verificados para o endpoint NVIDIA. Obrigatórios.   |
| `NVIDIA_TOKEN_BUDGET_METHOD`, `NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS`, `NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS` | Contagem conservadora e overhead medido do template. Obrigatórios.                    |
| `NVIDIA_REASONING_MODE`, `NVIDIA_REASONING_BUDGET_TOKENS`                                                                | Transporte e reserva de reasoning; use `disabled` e `0` se não verificados.           |
| `NVIDIA_EMBEDDING_BASE_URL`, `NVIDIA_EMBEDDING_MODEL`                                                                    | Provider/modelo de embeddings usado pelo Knowledge.                                   |
| `KNOWLEDGE_BASE_ID_DEFAULT`                                                                                              | UUID da base de conhecimento; vazio desabilita o RAG.                                 |
| `EMBEDDING_PROTECTION_HMAC_KEY`, `EMBEDDING_PROTECTION_AUDIT_ENABLED`, `EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE`         | Proteção dos textos enviados ao provider de embeddings.                               |
| `AI_IGNORE_CONFIG`, `AI_NO_SUGGESTIONS`, `CORS_ORIGINS`                                                                  | Comportamento/configuração da API.                                                    |

As variáveis são interpoladas pelo Compose no momento em que Portainer aplica a stack. Alterar o valor no formulário sem reaplicar a stack não modifica containers já em execução. Não assuma que uma variável usada pelo backend já é repassada pelo YAML: acrescente-a à stack conscientemente, se a aplicação depender dela.

No startup, o `core` cria a extensão `vector` e aplica as migrations do Core e do Knowledge. Mesmo com as tabelas criadas, o RAG só é ativado quando `KNOWLEDGE_BASE_ID_DEFAULT` aponta para uma base existente e populada; a ingestão de documentos reais ainda não faz parte da stack.

## Configuração GitHub Actions e Portainer

O workflow CD lê:

- Repository secrets `PW2C_REGISTRY_USERNAME` e `PW2C_REGISTRY_PASSWORD` para autenticar e publicar no registry.
- Repository variable `DEPLOY_ENABLED` para ligar/desligar o passo de deploy.
- Environment `production` secrets `PORTAINER_WEBHOOK_CORE` e `PORTAINER_WEBHOOK_WEB` para acionar cada serviço.

Cada URL de webhook é uma credencial. Guarde-a apenas no environment secret e não a exponha em issue, log, terminal compartilhado ou documentação. Se um webhook mudar no Portainer, atualize o secret correspondente no GitHub. Para testar o deploy, use o fluxo aprovado e monitore os serviços; não execute a URL manualmente sem autorização explícita.

O CD apenas chama os webhooks dos serviços. Alterações em rede, placement, porta publicada, health check, variáveis ou qualquer outra parte de `docker-stack.yml` exigem aplicação manual da stack no Portainer. O workflow atual também não implementa rollback automático.

## Operação, diagnóstico e rollback

Consulte [Operação do Swarm e do Portainer](../ci_cd/operacao.md) para comandos de observação, sintomas, backup e rollback. Em resumo, confirme primeiro o nome real da stack e use o prefixo observado:

```bash
docker stack services <stack>
docker service ps <stack>_core --no-trunc
docker service logs <stack>_core --tail 100
docker service logs <stack>_web --tail 100
docker service logs <stack>_postgres --tail 100
```

Rollback de código: configure `OMNIA_CORE_IMAGE` e/ou `OMNIA_WEB_IMAGE` para uma tag SHA conhecida no Portainer e atualize a stack. Restaurar uma imagem antiga não reverte migrations de banco. Mudanças de schema podem tornar a versão antiga incompatível; planeje migration e recuperação de banco separadamente.

## Segurança e limites

- A documentação atual descreve as rotas de chat como temporariamente sem autenticação e com sessão pseudônima individual. Restrinja exposição de rede até a autenticação/isolamento serem confirmados e implantados.
- Mantenha Postgres sem porta pública; o YAML atual o mantém apenas na overlay.
- Use secrets do GitHub/Portainer e `.env` local ignorado pelo Git. Não copie segredos para exemplos.
- O script de backup requer `BACKUP_DIR` em filesystem externo montado, `AGE_RECIPIENT`, Docker CLI e `age`; por padrão tenta o serviço `omnia_postgres`. Como o nome depende do nome da stack, defina `POSTGRES_SERVICE` para o nome real. O script cifra dumps e remove arquivos antigos conforme `RETENTION_DAYS`; não há script automático de restore neste diretório.
- Os nomes exatos de stack, estado de tasks, URL pública, secrets configurados e versão do Portainer dependem do ambiente e devem ser conferidos no Portainer/servidor. Os arquivos do repositório não comprovam esses valores remotos.

## Documentos relacionados

- [CI/CD — índice e fluxo](../ci_cd/README.md)
- [Publicação das imagens](../ci_cd/publicacao.md)
- [Modelo da stack e deploy](../ci_cd/deploy.md)
- [Operação, diagnóstico e backup](../ci_cd/operacao.md)
- [Pré-requisitos de cluster e credenciais](../ci_cd/pre-requisitos.md)
- [Configuração local e ambientes](ambientes.md)
