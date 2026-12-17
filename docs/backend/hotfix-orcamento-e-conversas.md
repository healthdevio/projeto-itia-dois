# Hotfix: orçamento de contexto e concorrência de conversas

## Diagnóstico confirmado no código

`assertDeploymentContextBudget` em `apps/chat-back/src/services/ai/limits.ts` é
chamado por `requestCompletion` e `completeStream` antes do `fetch` em
`openai-compatible.ts`. Se faltar um dos sete campos de orçamento do prefixo
`NVIDIA_`, o provider lança `context_budget_unverified` antes de enviar uma
requisição à NVIDIA. A stack `apps/docker/pw2c/docker-stack.yml` configurava
provider, modelo, URL, timeout e limite de saída, mas não encaminhava nenhum
desses sete campos. Portanto, os logs apresentados não comprovam uma chamada
NVIDIA; a falha do validador SSE é secundária e emitia uma mensagem segura para
o cliente.

O ID `nvidia/nemotron-3.5-lightning-30b-a3b` e a URL de chat completions são
compatíveis com a referência NVIDIA. A ficha publicada informa contexto de até
1 milhão de tokens. A referência da API informa `max_tokens` máximo de 32.768 e
suporte a SSE. O teto de saída não deve ser tratado como janela de contexto.
Consulte a [ficha do modelo](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/modelcard)
e a [referência da API](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/apireference)
antes de configurar outro endpoint ou deployment.

O método local estima entrada pelo número de bytes UTF-8 e soma overhead do
template. Os números de overhead não são publicados pela NVIDIA. Não use os
valores da execução local documentada em `docs/ci_cd/validacao-chat-e-ci.md`
como evidência de capacidade do deployment de produção: aquela validação usou
entradas sintéticas. Configure os dois overheads somente depois de verificá-los
para o endpoint/modelo efetivo. A validação permanece fechada quando faltar
qualquer metadado.

## Conversas e SSE

O índice parcial `conversations_user_single_active_idx` preserva uma conversa
ativa por usuário. A recuperação concorrente já tentava buscar o vencedor após
`23505`, mas não identificava o nome da constraint. A rotação era transacional,
mas duas rotações sem linha ativa podiam tentar inserir ao mesmo tempo. O
repositório agora serializa criação e rotação com `pg_advisory_xact_lock`, cuja
vida é limitada à transação e funciona entre réplicas. A recuperação de erro é
restrita à constraint da conversa ativa; a rotação tem uma repetição limitada
para atravessar uma colisão de rollout com uma instância antiga.

No cliente REST/SSE, a ordem observada de abrir GET, enviar POST 202 e fazer
DELETE é esperada: o frontend sempre encerra a conexão no `finally`, inclusive
após `message.completed` ou `message.error`. O sinal de abort é propagado pelo
canal SSE e reconhecido como cancelamento no frontend. O DELETE não foi
removido. Os logs de falha agora incluem `aiCode` e status HTTP quando presentes,
sem incluir conteúdo, prompts ou credenciais.

## Configuração no Portainer

O serviço a atualizar é `core`. A stack encaminha os seguintes campos, sem
inventar valores locais: `NVIDIA_CONTEXT_WINDOW_TOKENS`,
`NVIDIA_MAX_INPUT_TOKENS`, `NVIDIA_MAX_OUTPUT_TOKENS`,
`NVIDIA_TOKEN_BUDGET_METHOD`, `NVIDIA_CHAT_TEMPLATE_OVERHEAD_TOKENS`,
`NVIDIA_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS`, `NVIDIA_REASONING_MODE` e
opcionalmente `NVIDIA_REASONING_BUDGET_TOKENS`.

Para o modelo NVIDIA documentado, 1.000.000 é o máximo de contexto anunciado e
32.768 é o máximo de saída anunciado na referência consultada. Esses tetos não
confirmam a capacidade contratada/implantada do endpoint de produção. `max_input`
deve ser menor ou igual à janela menos a reserva de saída e deve comportar o
overhead de template verificado. O método aceito é
`utf8-bytes-plus-verified-template-overhead-v1`. Use `NVIDIA_REASONING_MODE=disabled`
e orçamento `0` se a configuração de reasoning não foi verificada.

Quando o endpoint utilizado confirmar os dois máximos oficiais, os valores
numéricos são `NVIDIA_CONTEXT_WINDOW_TOKENS=1000000`,
`NVIDIA_MAX_OUTPUT_TOKENS=32768` e
`NVIDIA_MAX_INPUT_TOKENS=967232` (a diferença entre contexto e saída máxima).
`NVIDIA_MAX_TOKENS` continua sendo a reserva efetivamente solicitada por chamada
e pode permanecer em `4000`; não é o limite da janela. Não preencha os overheads
com zero ou com os valores sintéticos citados anteriormente: meça/verifique o
template do endpoint e insira os resultados nos dois campos obrigatórios antes
de reaplicar a stack.

A stack encaminha as variáveis ao Core e o Core exige os valores necessários.
`/health/ready` também verifica a chave e o orçamento NVIDIA e responde
indisponível com um código seguro quando a configuração está ausente ou inválida.
O healthcheck de container continua em `/health/live`, para que
um erro corrigível de configuração não provoque reinicialização infinita. Não
altere o serviço web para resolver a geração. Não é necessário rodar migration.

Para rollback, restaure a imagem anterior do serviço `core` e os valores
anteriores de ambiente no Portainer. A migration e o índice de conversas não
mudam. Confirme a imagem por digest/commit no registro e compare com a revisão
publicada; `latest` sozinho não identifica o commit.

## Nginx

O container executa como UID `nginx` e `/run` é diretório de sistema sem escrita
para esse usuário. O PID padrão `/run/nginx.pid` pode ser removido sem permissão
no encerramento. O processo agora grava o PID em `/tmp/nginx.pid`, local gravável
no container não privilegiado. Não foi concedido acesso root nem permissão ampla.

## Verificação PostgreSQL real

O teste `test/repositories/conversation-concurrency.postgres.test.ts` executa
criações e rotações concorrentes contra PostgreSQL real, confirma uma única
conversa ativa e verifica a preservação do histórico. Ele é opt-in para não
alterar um banco acidentalmente: aplique as migrations em um banco de teste
isolado, configure `DATABASE_URL` e `POSTGRES_INTEGRATION_TESTS=1`, então rode a
suíte `chat-back`. O usuário temporário criado pelo teste e suas conversas são
removidos ao final.
