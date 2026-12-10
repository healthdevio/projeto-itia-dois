# Pré-requisitos para Docker, Portainer e deploy

Este checklist descreve o que deve ser confirmado no ambiente antes de aplicar uma stack ou habilitar redeploy automático. Não confirma a existência, configuração nem estado atual do cluster.

## Cluster Swarm

- Confirme que o cluster está ativo e os nós necessários estão `Ready` (`docker node ls`).
- A stack atual fixa `postgres`, `core` e `web` no nó `compute01`; confirme que o hostname bate exatamente e que o nó ficará disponível.
- Garanta espaço de disco e capacidade para as imagens e atualizações.
- A stack cria a overlay `projeto-itia-2_omnia_net_v2` na subnet `10.0.16.0/24`; confirme com a equipe de infraestrutura que essa faixa está livre também nas redes corporativas fora do Portainer. Os serviços precisam permanecer na mesma rede para DNS `postgres` e `core`.
- O serviço Postgres usa volume Docker local `omnia_postgres_data`; defina backups externos antes de considerar os dados protegidos.

## Portainer e stack

- Confirme o environment Swarm e o nome da stack corretos.
- Compare o YAML no Portainer com `apps/docker/pw2c/docker-stack.yml`.
- Configure no Portainer as variáveis requeridas pela stack. A senha `POSTGRES_PASSWORD` é obrigatória; demais nomes e defaults estão em [Docker e Portainer](../estrutura/docker.md#portainer-stack-e-configuração).
- Configure acesso de pull do registry privado para os serviços.
- Confirme que as imagens são `chat-core` e `chat-web` e que as tags configuradas correspondem ao plano de release.
- Confirme porta publicada web (`OMNIA_WEB_PORT`, padrão 8080) e regras de firewall/reverse proxy do ambiente.
- Não publique Postgres nem Core diretamente. A stack publica somente o serviço `web`.

## GitHub Actions

- Confirme CI aprovada para o SHA que deve ser publicado.
- Cadastre `PW2C_REGISTRY_USERNAME` e `PW2C_REGISTRY_PASSWORD` como repository secrets para publicação.
- Se houver pull privado pelo Swarm, configure também a credencial no Portainer/cluster sem expor o token.
- Só habilite `DEPLOY_ENABLED=true` depois de criar e verificar os secrets `PORTAINER_WEBHOOK_CORE` e `PORTAINER_WEBHOOK_WEB` no environment `production`.
- A stack precisa usar `latest` para que os webhooks acionem pull do artefato mais recente. Para tags SHA, atualize a imagem na stack manualmente.

## Proteção de dados e segurança

- Use uma credencial forte e exclusiva para o Postgres; não versionar `.env` real.
- Configure `NVIDIA_API_KEY` como variável/secret de ambiente conforme o modelo operacional da organização. Não imprima o valor.
- Restrinja acesso de rede à API até autenticação e isolamento por usuário/tenant estarem implementados e confirmados.
- Defina destino de backup num filesystem externo montado, chave pública `age`, retenção e rotina de verificação. Faça teste de restore em banco isolado.
- Mudanças de YAML e ambiente são operações distintas do webhook de serviço; planeje quando a configuração precisar mudar.

Para o fluxo completo de build e operação, consulte [Docker e Portainer](../estrutura/docker.md), [Publicação](publicacao.md) e [Operação](operacao.md).
