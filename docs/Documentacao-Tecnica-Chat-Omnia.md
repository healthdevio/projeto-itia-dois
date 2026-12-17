# Chat Omnia — documentação técnica

## 1. Identificação

Revisão documental 1.0 de 17/12/2026 para engenharia, produto, segurança e operação. Branch `audit/host-validation-sdk-docs` criada a partir de [6f0d5385](https://github.com/healthdevio/projeto-itia-dois/commit/6f0d5385). O commit é a base. As correções locais e evidências posteriores constam no [relatório](validacao-host.md). Este documento consolida o sistema e aponta as especificações detalhadas. Os relatórios MVP preservam o histórico.

## 2. Visão do produto

O usuário pode conversar em janela compacta ou expandida, acompanhar a resposta progressiva, interromper o envio, iniciar outra conversa e consultar histórico e sugestões. O integrador pode conectar ferramentas próprias, com acesso determinado no servidor. O operador mantém a orientação publicada, os limites da IA e a disponibilidade dos serviços.

Na jornada de consulta, o usuário informa o identificador de relatório, o sistema busca somente o recurso autorizado e a IA redige a resposta. Na jornada comum, o usuário pode perguntar sem disparar ferramentas. Mensagens do usuário aparecem como texto e o assistente usa ReactMarkdown, GFM e quebras de linha. O feedback atual é local. Selecionar histórico exibe mensagens carregadas e interrompe o envio ativo. Não há rota dedicada para reabrir conversa encerrada.

Requisitos funcionais incluem persistir o turno, correlacionar eventos e limitar ações ao catálogo autorizado. Requisitos de qualidade incluem separar sessões, manter a orientação integral, limitar respostas externas, permitir cancelamento e evitar repetição de efeitos. A validação não estabelece SLA, capacidade máxima, conformidade regulatória ou disponibilidade de produção.

## 3. Arquitetura e engenharia

```mermaid
flowchart LR
    W[Chat Omnia Web] -->|REST e SSE| C[Omnia Core NestJS]
    S[SDK Client] -->|HTTP| C
    C -->|sessão e conversa| P[(PostgreSQL)]
    C --> K[Knowledge]
    K -->|releases e pgvector| P
    K -->|embeddings protegidos| N[NVIDIA]
    C --> I[Omnia IA]
    I -->|planner injetado| A[Provider no Core]
    C -->|geração final| A
    A --> N
    C --> H[Adaptador HTTP opcional]
    H --> R[Host de referência ou servidor externo]
```

O Core reúne os controllers e a persistência Drizzle em `apps/chat-back`. A Web em `apps/chat-omnia` usa um datasource próprio e pode demonstrar a UI com mock. Os [pacotes](../apps/packages/readme.md) são bibliotecas. Omnia IA decide capacidade e interpreta resultados dentro do processo, sem servidor adicional. O Host pode rodar sozinho e exige credencial de serviço. SDK Client é um consumidor alternativo. O servidor externo mantém as regras de negócio. A geração pode usar NVIDIA, OpenAI ou echo, mas o caminho normal exige orientação Global mesmo com echo.

### Turno com ferramenta

```mermaid
sequenceDiagram
    participant U as Cliente
    participant C as Core
    participant H as Host
    participant I as Omnia IA
    participant N as NVIDIA
    U->>C: Mensagem e cookie quando existente
    C->>C: Verificar assinatura ou gerar UUID e assinatura
    C->>H: Contexto do principal e conversa
    H-->>C: chat_context, grants e ferramentas
    C->>C: Limites, schemas e filtro por grants
    C->>I: Mensagem e catálogo filtrado
    I->>N: Planner com uma função selecionada
    N-->>I: Proposta estruturada
    I-->>C: ToolCall com id e argumentos
    C->>C: Validar escopo, autorização e argumentos
    C->>H: Executar se permitido
    H->>H: Revalidar perfil, operação e recurso
    H-->>C: Resultado ou erro
    C->>I: ToolResult com tool_call_id igual ao id
    I-->>C: Interpretação
    C->>N: Prompt com resultado externo
    N-->>C: Resposta ou deltas
    C-->>U: Resposta REST ou eventos SSE
```

A sequência mostra o caminho autorizado. Sem correspondência ou sem proposta válida não há execução. O planner usa correspondência lexical para escolher o candidato antes da chamada estruturada. O Core associa o ID, controla o escopo e persiste mensagens e estado. O log de execução não equivale a um livro de operações durável.

### Knowledge e publicação

```mermaid
flowchart TD
    F[Fonte canônica e SHA aprovado] --> V[Ingestão e validação da release]
    V --> P[(Publicação transacional)]
    P --> S[Snapshot do turno]
    S --> G{Global integral válida?}
    G -->|Não| E[Interromper geração]
    G -->|Sim| M[Orientação obrigatória]
    S --> R[Busca complementar com escopo permitido]
    R --> D[Filtrar resultados da release autorizada]
    D --> B[Montar contexto e verificar orçamento]
    M --> B
    B --> A[Provider]
```

O [inicializador](../apps/packages/knowledge/canonical/initialize.ts) confere estrutura e hash da fonte inicial. Uma publicação existente é resolvida antes de tentar criar outra. O [publicador](../apps/packages/knowledge/rag/release-publisher.ts) bloqueia a base na transação e verifica unicidade da publicação. Reverter conhecimento significa republicar uma versão elegível superseded após revisão, sem editar o banco manualmente. Busca vetorial e filtros estão descritos no [fluxo RAG](backend/knowledge-rag-flow.md). A orientação integral permanece obrigatória mesmo sem resultado complementar.

## 4. Interfaces e contratos

O [catálogo HTTP](backend/api.md) contém os diagramas REST e SSE, status e eventos. A interface de rede mantém o cookie entre abertura, envio e encerramento. O [contrato Host](backend/HostIntegration.md) separa principal, catálogo, ToolCall e ToolResult. O SDK exporta contratos independentes do Nest. Consulte Swagger em `/api/docs` e Storybook local na porta 6006. Stories usam fixtures e não comprovam a conexão com o Core.

## 5. Segurança

O [middleware](../apps/chat-back/src/middleware/identity.ts) cria UUID v4 e assina com HMAC-SHA256. Valida o formato e compara assinaturas em tempo constante após conferir comprimento. Cookie inválido ou ausente cria sessão nova. `omnia_sid` é HttpOnly, Path=/, SameSite=Lax, Max-Age de 30 dias e Secure em produção ou com x-forwarded-proto=https. A assinatura cobre o UUID. O middleware não compara timestamp assinado nem consulta revogação. O Nginx da stack aplica SameSite=None e Secure na rota /api/. Teste cookies de terceiros em cada navegador e restrinja a confiança nos headers do proxy.

| Fronteira                 | Controle atual                                                                                   | Limite e ação recomendada                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cliente → Core            | Identidade interna em Symbol, separação por sessão e validação Zod                               | Sem conta ou tenant autenticado. Restringir origens e exposição de Swagger, Storybook e endpoints. Avaliar CSRF antes de uso entre sites.                                                            |
| IA → Core                 | Proposta estruturada, conferência de nome, escopo, grants e schema Ajv                           | Instruções maliciosas podem influenciar texto ou escolha. Confirmar intenção em operações sensíveis.                                                                                                 |
| Core → Host               | Origem administrativa, caminhos fixos, bearer, proibição de redirect, timeout e limites de corpo | HTTPS por si só não limita destinos internos. Restringir saída de rede e DNS. Host de referência limita entrada a 32 KiB. Não há teto global específico de ChatRequest demonstrado por esta revisão. |
| Host → IA                 | Resultado limitado, tratado no prompt como dado externo                                          | Instruções no conteúdo continuam sendo risco. Reduzir campos, aplicar classificação e evitar segredos.                                                                                               |
| Dados → serviços externos | Política de proteção para embeddings e orçamento antes da geração                                | Mascaramento de embeddings não cobre automaticamente o texto do chat. Verificar consentimento e retenção do provider.                                                                                |
| Operação                  | Logs estruturados, sanitização de controles e códigos de falha                                   | IDs pseudônimos podem correlacionar atividade. Limitar acesso, retenção e exportação. Não registrar cookies, prompts ou bearer.                                                                      |

A proteção contra duplicação concorrente é local à instância e termina com a operação. Cancelamento e timeout podem ocorrer depois da execução. O Host precisa reconciliar efeitos incertos, persistir idempotência e revalidar autorização. Não repetir automaticamente operações mutáveis. A demo só usa leitura sintética.

## 6. Setup e desenvolvimento

Use Node 26, npm e Docker com pgvector. Siga a [sequência da raiz](../README.md) e os [parâmetros por ambiente](ambiente.md). Na raiz execute `npm --prefix apps/chat-back run typecheck`, `npm test`, `npm run test:e2e` e `npm --prefix apps/chat-back run build`. Na Web repita typecheck, test e build com `--prefix apps/chat-omnia`. Use `npm --prefix apps/chat-omnia run build-storybook` para o catálogo estático. Veja [SDK](sdk/distribuicao.md) e [testes isolados](validacao-host.md).

## 7. Infraestrutura e operação

```mermaid
flowchart LR
    G[PR ou push] --> T[CI e builds]
    T -->|sucesso em main| B[CD por SHA]
    B --> V[Trivy por imagem]
    V --> R[Registry]
    R --> D{Deploy habilitado?}
    D -->|Sim e SHA atual| P[Webhooks Portainer]
    D -->|Não| F[Imagens disponíveis]
```

A [CI](../.github/workflows/ci.yml) e o [CD](../.github/workflows/cd.yml) definem o processo. CodeQL, Gitleaks, revisão de dependências, segurança de workflows e Dependabot complementam os checks. Não foi verificada a execução no GitHub, a proteção efetiva de branches ou o estado do Portainer. O deploy depende de variável e secrets. A publicação de imagem não comprova rollout.

A stack tem uma réplica por serviço e restrição ao mesmo nó. O volume local do banco não acompanha automaticamente uma troca de nó. O entrypoint espera o banco, migra Core e Knowledge e inicia a API. A publicação inicial da Global é um passo separado. Rever concorrência de migrations e afinidade dos canais SSE antes de escalar.

Para recuperação, confira o [script de backup](../apps/docker/backup-postgres.sh), serviço e retenção. Guarde o dump age fora do nó. Teste decriptação e pg_restore em banco novo isolado com pgvector, valide contagens, migrations, snapshot e conversa sintética antes de qualquer troca. Registre tempo e janela de perda. Para regressão de aplicação, escolha o par de imagens por SHA anterior e confirme compatibilidade do schema. Atualizar imagens não desfaz migrations. Restauração e rollback de produção não foram executados.

| Sintoma                    | Diagnóstico inicial                                                                 |
| -------------------------- | ----------------------------------------------------------------------------------- |
| Readiness 503              | Separar erro de conexão, chave ausente e orçamento inválido                         |
| Sessão muda a cada chamada | Conferir origem, cookie, credenciais e segredo consistente entre processos          |
| Stream sem deltas          | Conferir 202, heartbeat, buffering e timeout do proxy                               |
| Texto sem ferramenta       | Verificar flags, grants, correspondência lexical, finish_reason e log do Host       |
| Falha Global               | Conferir pasta de migrations, vector, hash, publicação e permissão de envio externo |

## 8. Integração e distribuição

O [plano do widget](sdk/distribuicao.md) separa o cliente ESM, o componente React futuro e o Core independente. AgendaLec permanece candidato a piloto. Não há homologação externa.

## 9. Qualidade e validação

Consulte o [relatório de execução](validacao-host.md) para resultados reais, testes com doubles, falhas iniciais e riscos. A [matriz documental](auditoria.md) indica o alcance da revisão por arquivo.

## 10. Roadmap

Priorizar critérios oficiais da Host [05], qualidade da interpretação e identidade confiável. Depois validar pacote visual, consumidor limpo, piloto autorizado, isolamento de tenants e recuperação operacional. O [plano de melhorias](validacao-host.md#prioridades) detalha dependências e aceite.

## 11. Referências e glossário

- [Código de referência do Core](https://github.com/healthdevio/projeto-itia-dois/tree/6f0d5385/apps/chat-back/src) e [testes locais](../apps/chat-back/test).
- [Documentação de integração](backend/HostIntegration.md) inclui referências oficiais NVIDIA. [Operação](ci_cd/operacao.md) e [embed](interface/embed.md) detalham os ambientes.
- **Grant** é a permissão atribuída pelo Host. **ToolCall** representa a proposta. **ToolResult** correlaciona resultado e chamada.
- **RAG** complementa a geração com recuperação de conhecimento. **Release** identifica uma versão da base. **Snapshot** fixa as publicações relevantes para o turno.
- **SSE** transporta eventos do servidor para o consumidor. **Tenant** delimita uma organização e não é inferido do cookie de sessão.
