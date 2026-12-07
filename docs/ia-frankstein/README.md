# Integração local da IA — Chat Omnia

Registro do trabalho para conectar o Chat Omnia local ao provider NVIDIA, corrigir falhas encontradas durante o primeiro uso e validar uma resposta real no widget.

> O nome da pasta `ia-frankstein` foi mantido conforme solicitado. A documentação cobre a integração local com IA; acessibilidade, Storybook e OIDC são trabalhos separados.

## Resultado

Em 3 de dezembro de 2026, foi iniciada a infraestrutura local, configurada a API para usar o provider NVIDIA e testado o envio de uma mensagem pelo widget. Depois que a chave foi substituída e a API reiniciada, o Chat Omnia respondeu **“Tudo funcionando perfeitamente!”**.

O caminho validado no mesmo computador foi:

```text
Widget React/Vite :5173
  -> API NestJS :3001
  -> NVIDIA API (Nemotron 3.5 Lightning 30B A3B)
```

O PostgreSQL local foi usado para persistência. A resposta final comprova o fluxo da interface até o provider NVIDIA; não comprova funcionamento em dispositivos da rede local nem uso do RAG/Knowledge.

## Registro das mudanças no código

### Arquivos alterados

| Arquivo                                                                                                                          | Alteração                                                                                                                                                                   | Motivo/efeito                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`apps/chat-back/src/main.ts`](../../apps/chat-back/src/main.ts)                                                                 | Adicionada a variável `CORE_HOST`; o servidor usa seu valor e registra o endereço efetivo. Sem configuração, mantém o padrão `0.0.0.0`.                                     | Permite limitar a API local a `127.0.0.1` sem mudar o padrão de execução existente.                                                                                         |
| [`apps/chat-back/.env.example`](../../apps/chat-back/.env.example)                                                               | Documentado `CORE_HOST` e atualizado o modelo padrão para `nvidia/nemotron-3.5-lightning-30b-a3b`.                                                                          | Mantém o exemplo de configuração alinhado ao provider e ao modelo usados.                                                                                                   |
| [`apps/chat-back/README.md`](../../apps/chat-back/README.md)                                                                     | Atualizados a tabela de variáveis, o modelo padrão e a explicação de `CORE_HOST`.                                                                                           | Documenta configuração e operação do backend.                                                                                                                               |
| [`apps/chat-back/src/services/ai/providers/nvidia.ts`](../../apps/chat-back/src/services/ai/providers/nvidia.ts)                 | O modelo NVIDIA padrão foi trocado de `meta/llama-3.3-70b-instruct` para `nvidia/nemotron-3.5-lightning-30b-a3b`; a chamada REST não-streaming agora envia `stream: false`. | O modelo anterior retornou HTTP 410. A API NVIDIA documenta streaming como padrão; o provider REST espera JSON não-streaming. A chamada SSE continua usando `stream: true`. |
| [`apps/chat-back/src/repositories/conversation-repository.ts`](../../apps/chat-back/src/repositories/conversation-repository.ts) | `isUniqueViolation` foi exportada e passou a procurar o código `23505` também em erros aninhados em `cause`, com proteção contra ciclos.                                    | Drizzle encapsulava o erro de unicidade do PostgreSQL. A detecção evita que uma colisão concorrente na criação da conversa encerre a carga inicial.                         |
| [`apps/packages/omnia-ai/orchestration/rag-orchestrator.ts`](../../apps/packages/omnia-ai/orchestration/rag-orchestrator.ts)     | A busca por Knowledge passou a ser importada sob demanda; sem consulta ou `knowledgeBaseId`, o método retorna contexto e fontes vazios, com estatísticas zeradas.           | Evita inicializar/acessar a camada Knowledge e embeddings quando nenhuma base foi configurada.                                                                              |

### Testes adicionados

| Arquivo                                                                                                                                      | Cenário coberto                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`apps/chat-back/test/repositories/conversation-repository.test.ts`](../../apps/chat-back/test/repositories/conversation-repository.test.ts) | Detecta `23505` dentro de `cause` e não classifica outros códigos PostgreSQL como violação de unicidade. |
| [`apps/chat-back/test/services/ai/providers/nvidia.test.ts`](../../apps/chat-back/test/services/ai/providers/nvidia.test.ts)                 | Verifica o modelo padrão e que a chamada REST envia `stream: false` e retorna o conteúdo JSON esperado.  |
| [`apps/chat-back/test/services/ai/rag-orchestrator.test.ts`](../../apps/chat-back/test/services/ai/rag-orchestrator.test.ts)                 | Confirma que, sem base de conhecimento, a resposta RAG é vazia e não tenta recuperar fontes.             |

## O que foi configurado somente na máquina local

As configurações abaixo foram usadas para executar e testar o fluxo, mas ficam em arquivos `.env` ignorados pelo Git. **Valores de chave, senha, URL de banco e outros segredos foram omitidos desta documentação.**

- `apps/chat-back/.env`: PostgreSQL, porta `3001`, `CORE_HOST=127.0.0.1`, origem CORS local, `AI_PROVIDER=nvidia`, modelo Nemotron e chave NVIDIA.
- `apps/chat-omnia/.env`: `VITE_API_BASE_URL=http://localhost:3001`.
- PostgreSQL local ficou saudável na porta `5433`; as migrations do Core foram aplicadas.
- O backend foi compilado e executado em modo de produção local (`npm run build` e `npm run start:prod`).
- O Vite ficou disponível na porta `5173`.
- A chave NVIDIA foi substituída pelo usuário; a API foi reiniciada para carregar a configuração atualizada. O valor da chave não foi lido em resposta, registrado neste documento ou enviado ao chat.

Nenhum segredo deve ser copiado para este documento, para o frontend, para o Git ou para mensagens de chat.

## Problemas observados e resolução

1. **Modelo descontinuado:** `meta/llama-3.3-70b-instruct` retornou HTTP 410. O default foi alterado para `nvidia/nemotron-3.5-lightning-30b-a3b`.
2. **Formato da chamada REST:** a API pode usar streaming por padrão. O provider REST foi explicitamente configurado com `stream: false`; o fluxo SSE do aplicativo conserva `stream: true`.
3. **Colisão ao criar conversa:** o erro PostgreSQL `23505` estava encapsulado pelo Drizzle. A detecção agora percorre a cadeia `cause`; foi adicionado teste para o caso.
4. **Knowledge sem base configurada:** a recuperação podia carregar módulos e tentar usar embeddings mesmo sem uma base autorizada. A importação passou a ser lazy e a ausência de `knowledgeBaseId` retorna resultado vazio.
5. **Autorização NVIDIA:** as primeiras chamadas retornaram HTTP 403 (`Authorization failed`). O usuário substituiu a chave e a API foi reiniciada. A chamada seguinte pelo Chat Omnia retornou uma resposta válida. Não foi registrado o segredo nem é possível deduzir apenas do status “Active” qual escopo um token possui.
6. **Memória:** durante uma chamada anterior, o backend registrou erro ao consultar a tabela `memories`, que não estava disponível. Isso não impediu a resposta do provider; a tabela/integração de memória não foi corrigida neste trabalho.

## Verificações realizadas

| Verificação                                          | Resultado registrado                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run db:migrate` no backend                      | Executado; migrations do Core aplicadas.                                                                                  |
| `npm run build` no backend                           | Passou.                                                                                                                   |
| Testes focados do repositório, provider NVIDIA e RAG | Cinco testes focados passaram, incluindo os novos cenários listados acima.                                                |
| Prettier direcionado aos arquivos alterados          | Passou.                                                                                                                   |
| PostgreSQL local                                     | Saudável na porta `5433`.                                                                                                 |
| `GET /health/ready`                                  | HTTP 200, incluindo após a troca da chave e reinício da API.                                                              |
| CORS e rotas REST locais                             | Preflight CORS HTTP 204; rotas de conversa e sugestões responderam HTTP 200.                                              |
| Frontend local                                       | Vite serviu a aplicação em `http://localhost:5173/`, HTTP 200.                                                            |
| NVIDIA Playground                                    | O modelo respondeu ao prompt de teste na sessão do site NVIDIA. Esse teste verifica o Playground, não a chave do backend. |
| Chat Omnia com a chave atualizada                    | Teste manual em nova conversa: a interface exibiu “Tudo funcionando perfeitamente!”.                                      |

Não foram registrados como executados nesta entrega: validação completa com `typecheck`, `lint`, suíte E2E, build Docker ou teste de acesso pelo celular. Builds e testes focados não substituem essas verificações.

## Itens preservados, não removidos e fora do escopo

- Nenhum arquivo de código foi removido como parte da integração com NVIDIA.
- A exclusão de `apps/packages/knowledge/.env.example` já existia antes desta integração e foi preservada; não foi restaurada nem alterada neste trabalho.
- Não foram adicionadas ou atualizadas dependências.
- Não houve commit, push, PR ou merge nesta integração.
- Nenhum arquivo-fonte do frontend foi alterado para conectar à API; a URL foi definida apenas no `.env` local ignorado pelo Git.
- O provider `echo` continua disponível para testes sem chamada à NVIDIA.

## Limitações e próximos passos

- **Acesso pelo celular não foi validado.** A configuração local limita o backend a `127.0.0.1`, e `localhost` no frontend aponta para o próprio dispositivo. Para outro dispositivo, seria necessário configurar endereço de rede, URL da API e CORS; não se deve expor a API anônima na LAN sem avaliar autenticação e firewall.
- **RAG/Knowledge não foi validado com uma base real.** Sem `knowledgeBaseId`, o fluxo retorna contexto vazio intencionalmente.
- **Memória:** investigar a tabela `memories` se a funcionalidade de memória for necessária.
- **Suíte completa:** executar typecheck, lint e testes E2E antes de considerar a integração certificada para entrega.
- **Node local:** a sessão usou Node `v24.12.0`; embora o build tenha passado, o README do backend menciona Node 26. Alinhar a versão local com a versão oficialmente suportada.

## Referências

- [Modelo NVIDIA Nemotron 3.5 Lightning](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b)
- [Playground do modelo](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/playground)
- [Referência da API do modelo](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/apireference)
