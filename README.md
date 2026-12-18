# Chat Omnia

Chat Omnia é um projeto de chat com interface web, API própria, persistência de
conversas e integração configurável com provedores de IA. O repositório reúne
aplicações, infraestrutura Docker e workflows de CI/CD.

Consulte a [documentação técnica](docs/Documentacao-Tecnica-Chat-Omnia.md), a [configuração](docs/ambiente.md) e as [evidências de integração](docs/validacao-host.md).

## Componentes

| Caminho                    | Responsabilidade                                                       |
| -------------------------- | ---------------------------------------------------------------------- |
| `apps/chat-omnia/`         | Interface React, TypeScript, Vite e Tailwind.                          |
| `apps/chat-back/`          | API NestJS pública temporariamente, conversas, mensagens e sugestões.  |
| `apps/packages/knowledge/` | Publicações, orientação Global obrigatória, embeddings e RAG.          |
| `apps/docker/`             | Dockerfiles, Compose local, Nginx, stack Swarm e scripts operacionais. |
| `.github/workflows/`       | CI, publicação de imagens e verificações de segurança.                 |
| `docs/`                    | Documentação de arquitetura, interface, API e operação.                |

## Começar localmente

### Requisitos

- Node.js 26 para reproduzir a configuração do CI e npm. Os Dockerfiles atuais
  usam Node.js 26.
- Docker Engine com Docker Compose para executar PostgreSQL localmente.

### 1. Iniciar o banco

Crie `apps/docker/.env` localmente com uma senha de desenvolvimento:

```dotenv
POSTGRES_PASSWORD=use-uma-senha-local
```

Inicie o PostgreSQL a partir da raiz:

```bash
docker compose --env-file apps/docker/.env -f apps/docker/docker-compose.yml up -d postgres
```

O banco fica disponível em `localhost:5433`.

### 2. Preparar o Core e a orientação Global

Na raiz, instale as dependências locais. Cada pacote tem seu próprio lockfile.

```sh
npm ci
npm --prefix apps/packages/knowledge ci
npm --prefix apps/packages/omnia-ai ci
npm --prefix apps/packages/sdk ci
npm --prefix apps/chat-back ci
npm --prefix apps/chat-omnia ci
```

Crie `apps/chat-back/.env` apenas se ausente, seguindo o [exemplo](apps/chat-back/.env.example). Use a mesma senha local do Compose, codificada na URL. Configure a chave e o orçamento de IA conforme a [referência](docs/ambiente.md). A primeira publicação envia a fonte aprovada para embeddings NVIDIA mesmo se o chat usar echo. Use somente banco local novo, com autorização para esse envio.

Na raiz, abra um terminal para a API. O runner Knowledge cria a extensão vector antes da primeira coluna vetorial. O caminho de migrations abaixo depende do diretório do Core.

```sh
cd apps/chat-back
npm run db:migrate
node --env-file=.env --import tsx src/db/migrate-knowledge.ts
node --env-file=.env --import tsx src/db/init-global.ts
npm run start:dev
```

Confirme a publicação validada e abra [readiness](http://127.0.0.1:3000/health/ready) e [Swagger](http://127.0.0.1:3000/api/docs). Readiness não garante disponibilidade do modelo. Veja também o [Host opcional](apps/examples/host-reference/README.md).

### 3. Iniciar a interface

Em outro terminal na raiz, execute `npm --prefix apps/chat-omnia run dev` e abra <http://localhost:5173>. Sem URL, o Vite em desenvolvimento usa REST/SSE via proxy em `/` e o build usa mock. `VITE_CHAT_DATA_SOURCE=mock` força o mock mesmo com URL. O proxy aponta para `http://127.0.0.1:3000`. Ajuste `VITE_DEV_API_TARGET` se mudar a porta. Para acesso direto configure `VITE_API_BASE_URL` sem /api e libere a origem exata em `CORS_ORIGINS`. A imagem web usa `.` com Nginx.

## API e IA

As rotas principais do backend incluem:

| Método   | Rota                         | Descrição                                |
| -------- | ---------------------------- | ---------------------------------------- |
| `GET`    | `/health`                    | Estado da API e dependências.            |
| `GET`    | `/health/ready`              | Readiness, incluindo o banco.            |
| `GET`    | `/health/live`               | Liveness da API.                         |
| `POST`   | `/api/messages`              | Envia uma mensagem ao provider de IA.    |
| `GET`    | `/api/conversations/current` | Consulta conversa e histórico atuais.    |
| `GET`    | `/api/conversations/active`  | Consulta a conversa ativa.               |
| `POST`   | `/api/conversations/rotate`  | Encerra a conversa atual e inicia outra. |
| `GET`    | `/api/suggestions`           | Consulta sugestões ativas.               |
| `POST`   | `/api/suggestions`           | Registra sugestões validadas.            |
| `DELETE` | `/api/suggestions`           | Limpa sugestões ativas.                  |

O Core separa conversas e sugestões por sessão individual assinada (`omnia_sid`). A sessão não autentica contas nem identifica tenants. Veja os [contratos REST e SSE](docs/backend/api.md).

- `openai` requer chave e orçamento próprios.
- `echo`: provider local de demonstração, sem chamada a modelo externo.
- `nvidia`: integração com NVIDIA NIM; requer `NVIDIA_API_KEY`.

As conversas, mensagens e sugestões são persistidas em PostgreSQL via Drizzle.
Os valores de ambiente estão descritos em `apps/chat-back/.env.example`; use
secrets locais ou do ambiente de deploy, nunca inclua credenciais no código.

## Desenvolvimento, testes e formatação

Execute os comandos dentro da aplicação correspondente:

```bash
# Backend — apps/chat-back
npm ci
npm run typecheck
npm test
npm run test:e2e
npm run build

# Interface — apps/chat-omnia
npm ci
npm run typecheck
npm run lint
npm run build
```

Na raiz do repositório:

```bash
npm ci
npm run format:check
npm run format
```

`npm run format` **altera arquivos** usando Prettier; use `npm run format:check`
para apenas verificar. Em Pull Requests para `develop` e `main`, a CI aplica a
formatação e gera um patch. Para branches do próprio repositório, um job
separado envia um commit automático com esse patch; em PRs de forks, a pessoa
autora precisa aplicar a formatação localmente.

Na raiz, `npm test` e `npm run test:e2e` delegam ao backend. Execute `npm --prefix apps/chat-omnia test` para Web e `npm --prefix apps/chat-omnia run storybook` para navegar nas stories em http://127.0.0.1:6006. Os pacotes têm instalação independente.

## Docker e CI/CD

O Compose em `apps/docker/docker-compose.yml` inicia o PostgreSQL para
desenvolvimento. A stack `apps/docker/pw2c/docker-stack.yml` descreve o ambiente
Swarm com PostgreSQL, API e interface servida por Nginx. O Nginx encaminha
`/api` para o serviço `core`.

O CI roda em Pull Requests e pushes para `develop` e `main`; valida interface e
backend, roda testes, verifica a formatação e constrói imagens Docker. Workflows
separados executam CodeQL, Dependency Review, Gitleaks e auditoria de segurança
dos workflows. O auto-merge do Dependabot é limitado a PRs elegíveis para
`develop` e exige os checks configurados.

O CD é acionado após uma CI bem-sucedida em `main`, publica imagens e executa
scan de vulnerabilidades. Com `DEPLOY_ENABLED=true`, aciona os webhooks dos
serviços `core` e `web` no Portainer. Isso redeploya serviços que usam `latest`,
mas não altera a configuração da stack.

Secret scanning e push protection estão habilitados nas configurações do
repositório. As configurações remotas e variáveis/secrets podem mudar fora do
código; confirme-as no GitHub antes de depender de uma execução.

## Documentação

- [Índice da documentação](docs/README.md)
- [Contratos e rotas do Backend](docs/backend/README.md)
- [Interface e componentes](docs/interface/README.md)
- [CI/CD e operação](docs/ci_cd/README.md)
- [Estrutura, testes e versionamento](docs/estrutura/README.md)
- [Implementação de segurança nos workflows](docs/implementacao-nova-seguranca/README.md)
