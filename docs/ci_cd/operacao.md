# Operação do Docker Swarm e do Portainer

Use este guia para observar serviços, diagnosticar falhas e entender rollback/backup. Os comandos são de consulta, exceto onde indicado. Confirme o nome da stack implantada no Portainer antes de substituir `<stack>`; o prefixo dos serviços Swarm é esse nome, não necessariamente `omnia`.

Para a arquitetura, Compose local, imagens, variáveis e processo de publicação, consulte [Docker e Portainer](../estrutura/docker.md). A configuração desejada está em `apps/docker/pw2c/docker-stack.yml`; este repositório não consulta o estado remoto do cluster.

## Verificar o estado

No manager do Swarm:

```bash
docker stack services <stack>
docker stack ps <stack> --no-trunc
docker node ls
```

Confirme que `postgres`, `core` e `web` têm o número esperado de réplicas e que suas tasks estão `Running`. Para detalhes de um serviço:

```bash
docker service ps <stack>_core --no-trunc
docker service inspect <stack>_core --pretty
```

O nome do serviço no YAML (`core`) vira `<stack>_core` no Swarm. O mesmo padrão vale para `postgres` e `web`. Use o nome efetivamente mostrado pelo comando, sobretudo quando o nome da stack for diferente.

### Consultar logs

```bash
docker service logs <stack>_core --tail 100 --follow
docker service logs <stack>_web --tail 100 --follow
docker service logs <stack>_postgres --tail 100 --follow
```

O início normal do Core inclui mensagens do `entrypoint.sh` sobre aguardar o Postgres, aplicar migrations e iniciar o servidor. Não cole logs sem revisar: eles podem conter dados operacionais. A aplicação sanitiza certos logs, mas isso não substitui a revisão antes de compartilhar.

### Conferir endpoints

O serviço `web` publica a porta `OMNIA_WEB_PORT` (8080 por padrão). De uma máquina que alcance essa porta:

```bash
curl -i http://<host>:8080/health/live
curl -i http://<host>:8080/health/ready
```

`live` verifica que o Core responde; `ready` inclui a prontidão do banco. A raiz `/` deve servir o frontend. Como smoke check da API pelo proxy, `GET /api/conversations/current` confirma a cadeia web → Nginx → Core → banco, mas retorna dados ligados à identidade configurada. As rotas de chat são descritas como temporariamente sem autenticação e usando identidade anônima compartilhada; mantenha o acesso restrito e evite expor respostas/dados em chamados.

## Diagnóstico por sintoma

| Sintoma                                             | Verificações iniciais                                                                                                                                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workflow CI/CD não aparece ou não iniciou           | Confirme se o workflow chegou à branch padrão e se o gatilho/branch correspondem ao YAML.                                                                                                             |
| CD publica imagem, mas serviço não muda             | Confira `DEPLOY_ENABLED`, conclusão do job `Deploy Portainer stack`, secrets de webhook, serviço selecionado no Portainer e se a stack usa a tag `latest`. O job publica antes de chamar os webhooks. |
| `manifest unknown` ou `unauthorized`                | Confirme tag no registry, credenciais de pull configuradas no Portainer/Swarm e nome da imagem em `OMNIA_CORE_IMAGE` / `OMNIA_WEB_IMAGE`. Não mostre credenciais.                                     |
| `no matching manifest for linux/amd64`              | Verifique arquitetura pedida pelo nó e plataformas publicadas pelo workflow.                                                                                                                          |
| Nginx responde 502 em `/api`                        | Inspecione `<stack>_core`, rede overlay `omnia_net`, health/logs e DNS do nome `core`.                                                                                                                |
| Core reinicia ou não fica saudável                  | Leia logs do Core; confira banco, URL formada pelo YAML, `pg_isready`, migrations e variáveis no ambiente da stack.                                                                                   |
| `postgres nao respondeu apos 30 tentativas`         | Core não alcançou o Postgres dentro do tempo; confira task do banco, hostname DNS `postgres`, rede overlay, credenciais e `DATABASE_URL`.                                                             |
| `getaddrinfo ENOTFOUND postgres`                    | Confirme que Core e Postgres estão conectados à mesma `omnia_net` da stack implantada.                                                                                                                |
| `relation ... does not exist`                       | Verifique banco/schema de destino, resultado das migrations e em qual nó está a task do Postgres. Não rode migration manual sem confirmar o destino.                                                  |
| Task `Pending` / constraint não satisfeita          | Confirme `docker node ls` e se há nó `compute01` elegível; as constraints atuais fixam os serviços nele.                                                                                              |
| Dados parecem vazios após reagendamento do Postgres | O volume Swarm é local e só existe no nó onde foi criado. Confirme a task no `compute01`; não inicialize outro banco como substituto.                                                                 |

Para inspecionar a rede de um serviço:

```bash
docker service inspect <stack>_core --format '{{json .Spec.TaskTemplate.Networks}}'
docker service inspect <stack>_postgres --format '{{json .Spec.TaskTemplate.Networks}}'
```

Ambos devem estar associados à rede da stack. Confirme a resolução de DNS dentro de um container apenas com acesso operacional apropriado; não altere serviços de produção durante diagnóstico.

## Atualizar configuração da stack

Alterações no YAML, rede, portas, constraints, health checks e variáveis precisam ser aplicadas na stack pelo Portainer (por exemplo, **Stacks → stack → Editor → Update the stack**). Os webhooks do CD são individuais para `core` e `web`: eles redeployam os serviços configurados, mas não atualizam o Compose nem as variáveis da stack.

Depois de uma alteração, confira a definição exibida no Portainer, services/tasks e endpoints. Se somente o código mudou e as imagens implantadas usam `latest`, o workflow pode acionar os webhooks quando habilitado. Se os serviços usam tags SHA, configurar uma nova tag na stack faz parte da atualização manual.

## Rollback de imagem

O CD publica tags imutáveis pelo SHA aprovado, além de `main`/`latest`. Para reverter código, escolha o SHA conhecido da última versão boa e altere no Portainer as variáveis pertinentes:

```text
OMNIA_CORE_IMAGE=registry.cloud.grupopw2c.com.br/chat-core:<sha-conhecido>
OMNIA_WEB_IMAGE=registry.cloud.grupopw2c.com.br/chat-web:<sha-conhecido>
```

Reaplique a stack com pull da imagem e acompanhe as tasks. Reverta frontend e backend de modo compatível. A alteração de imagem não desfaz migrations de banco nem configurações persistidas. Migrations Drizzle não têm rollback automático garantido; se a versão antiga não suporta o schema atual, planeje recuperação do banco separadamente.

## Backup do Postgres

O volume `omnia_postgres_data` é local ao nó `compute01`. Backup no mesmo volume/disco não protege contra perda desse nó. O script [`apps/docker/backup-postgres.sh`](../../apps/docker/backup-postgres.sh) requer Docker CLI, `age`, filesystem externo já montado e:

- `BACKUP_DIR`: caminho do mount externo (o script verifica com `mountpoint`).
- `AGE_RECIPIENT`: chave pública `age` de criptografia.
- `POSTGRES_SERVICE`: nome Swarm completo da task do Postgres (defina `<stack>_postgres` se a stack tiver outro nome; o padrão do script é `omnia_postgres`).
- `RETENTION_DAYS`: retenção, padrão 30 dias.

Exemplo de execução manual no nó do Postgres, após configurar e validar os valores para esse host:

```bash
BACKUP_DIR=/mnt/omnia-backups \
AGE_RECIPIENT=age1... \
POSTGRES_SERVICE=<stack>_postgres \
RETENTION_DAYS=30 \
sh /opt/omnia/backup-postgres.sh
```

O resultado é um `pg_dump --format=custom` cifrado em arquivo `.dump.age`; o script aplica umask restritivo, grava primeiro em arquivo temporário e remove dumps vencidos no diretório indicado. A chave privada de descriptografia deve ficar fora do cluster. O repositório não fornece um fluxo automatizado de restore: teste descriptografia e restauração em banco isolado, nunca sobre produção. Defina/agende frequência e retenção com quem opera o serviço e confira logs, espaço livre e última cópia recuperável.

## Manutenção de disco

Use `docker system df` para observar uso de imagens, containers, volumes e cache. Comandos `prune` removem recursos e podem afetar capacidade de rollback ou dados se usados incorretamente; planeje e revise o alvo antes de executá-los. Nunca remova volumes do Postgres como limpeza de rotina.

## Referências

- [Docker e Portainer](../estrutura/docker.md)
- [Publicação de imagens](publicacao.md)
- [Pré-requisitos](pre-requisitos.md)
- [Problemas conhecidos](problemas/README.md)
