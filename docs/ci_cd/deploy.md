# Stack Swarm e deploy pelo Portainer

Este arquivo resume a stack versionada e seu ciclo de atualização. O guia [Docker e Portainer](../estrutura/docker.md) explica Compose local, Dockerfiles, imagens, variáveis e responsabilidades dos componentes. Para comandos de observação, rollback e backup, consulte [Operação](operacao.md).

## Serviços e tráfego

```mermaid
flowchart LR
    Internet[Navegador] -->|porta OMNIA_WEB_PORT, padrão 8080| Web[web: Nginx + React]
    Web -->|/api/* e /health -> core:3000| Core[core: NestJS]
    Core -->|postgres:5432| DB[(postgres: PostgreSQL 16 + pgvector)]
    Core --> AI[Provider de IA configurado]
```

`apps/docker/pw2c/docker-stack.yml` define os serviços `postgres`, `core` e `web` na overlay `projeto-itia-2_omnia_net_v2` (alias Compose `omnia_net`), com subnet `10.0.16.0/24`. A stack cria essa rede. Antes de aplicar, confirme com a equipe de infraestrutura que a faixa não conflita com redes corporativas fora da lista do Portainer. A rede anterior `projeto-itia-2_omnia_net` permanece no cluster até ser removida depois da migração e da confirmação de que nenhum serviço a utiliza. No Swarm, o nome completo visível dos serviços normalmente inclui o nome atribuído à stack, por exemplo `<stack>_core`; confirme-o no Portainer.

- **postgres:** usa `pgvector/pgvector:pg16`, volume nomeado `omnia_postgres_data` e health check `pg_isready`. Só é acessível pela rede interna. O volume é local, então o serviço tem placement fixo em `compute01`.
- **core:** usa `chat-core`, executa migrations do backend e do Knowledge no entrypoint e inicia a API na porta 3000. O entrypoint aguarda o Postgres e cria a extensão `vector` antes das migrations do Knowledge. Uma réplica evita concorrência das migrations no startup.
- **web:** usa `chat-web`, serve os assets e faz proxy para Core. Nginx escuta internamente em 8080; a porta publicada é configurável por `OMNIA_WEB_PORT` (padrão 8080). Somente este serviço publica porta no host.

As regras de update/restart e health check efetivas estão no YAML versionado. O `core` testa `/health/live`; `/health/ready` existe para observar prontidão com banco. Nginx desativa proxy buffering em `/api` para suportar SSE e define timeouts longos para respostas de IA.

## Pipeline até o cluster

1. CI roda para PRs e pushes configurados em `develop`/`main`, valida aplicações e constrói as imagens para verificar Dockerfiles.
2. Quando CI termina com sucesso em `main`, `cd.yml` faz checkout do mesmo SHA, constrói imagens para `linux/amd64`, executa scan Trivy e publica imagens com tags por SHA, branch e `latest` no registry PW2C.
3. Se `DEPLOY_ENABLED=true`, o job de deploy usa `PORTAINER_WEBHOOK_CORE` e `PORTAINER_WEBHOOK_WEB` no environment `production` para acionar os webhooks dos serviços `core` e `web`.
4. Como a stack padrão usa `latest`, os serviços acionados podem puxar a imagem nova. O banco não é redeployado pelo CD.

O webhook é por serviço e atualiza um serviço já configurado. Ele não aplica mudanças em `docker-stack.yml`, variáveis da stack, redes, portas, constraints, health checks nem tags SHA. Essas mudanças precisam ser aplicadas em **Stacks → stack correta → Update the stack** no Portainer.

## Portainer

O Portainer mantém a stack (Compose e variáveis), monitora tasks e permite consultar serviços/logs. O nome da stack e o estado implantado são próprios do ambiente; os arquivos locais não provam o que está rodando. Ao alterar a stack:

1. Confirme a stack e o ambiente Swarm corretos.
2. Revise o YAML e as variáveis, preservando credenciais necessárias. O valor `POSTGRES_PASSWORD` não pode ficar vazio.
3. Se a stack usa imagens privadas, confirme que o Swarm/Portainer tem credencial de pull para o registry.
4. Atualize a stack e acompanhe a convergência de tasks, health checks, logs e endpoints.

Os secrets de webhooks são credenciais: não os coloque no repositório nem em logs. Configuração GitHub/Portainer e lista de variáveis estão descritas em [Docker e Portainer](../estrutura/docker.md) e [Ativação e operação](ativacao-e-operacao.md).

## Rollback

O CD publica tag de SHA para permitir identificar o artefato aprovado. Para rollback de código, altere `OMNIA_CORE_IMAGE` e/ou `OMNIA_WEB_IMAGE` para uma tag SHA conhecida e reaplique a stack. A troca de imagem não reverte migrations ou dados. Avalie compatibilidade com o schema antes de reverter e use backup/restauração conforme o procedimento operacional se houver problema de dados.

## Limites conhecidos

- Banco e demais serviços estão configurados com placement `compute01`; a stack não fornece failover do volume Postgres local.
- O backup criptografado é um script operacional separado e exige filesystem externo montado e chave pública `age`; a stack não agenda backup automaticamente.
- O CD pode publicar imagens sem fazer deploy quando `DEPLOY_ENABLED` estiver desativado.
- Um webhook bem-sucedido comprova o disparo da requisição, não que a aplicação ficou saudável. Verifique o Portainer e os endpoints depois.
- A API é descrita em documentação como temporariamente sem autenticação e com identidade compartilhada. Não exponha serviço/porta da API diretamente; revise autenticação e isolamento antes de abrir acesso.
