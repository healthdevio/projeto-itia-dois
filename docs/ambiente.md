# Ambiente e precedência

Use o [exemplo do Core](../apps/chat-back/.env.example) com a [instalação](../README.md). Os valores abaixo são do código, não do ambiente do operador. Variáveis exportadas prevalecem sobre dotenv. Reinicie o processo após mudanças. O Vite incorpora variáveis na compilação. Nunca exponha chaves em `VITE_*`. Para copiar sem sobrescrever, use `Copy-Item apps/chat-back/.env.example apps/chat-back/.env` **somente se ausente** no PowerShell ou `cp -n apps/chat-back/.env.example apps/chat-back/.env` no Linux.

Nas tabelas, ausência significa usar o padrão indicado. “Exige” indica bloqueio da operação. Valores marcados **secreto** ficam no servidor. As demais opções são configuração operacional. IDs e origens ainda podem identificar organizações.

## Core e Web

| Nome                                           | Uso e ausência                                                                                                                            |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| NODE_ENV                                       | production exige assinatura persistente e TLS do Host. Fora de produção o segredo pode ser efêmero.                                       |
| SESSION_SECRET                                 | **Secreto**. Em produção exige ao menos 32 caracteres após trim. Troca invalida sessões.                                                  |
| CORE_HOST, CORE_PORT, PORT                     | Bind padrão 0.0.0.0. Porta numérica CORE_PORT, PORT ou 3000. Prefira loopback local.                                                      |
| CORS_ORIGINS                                   | Lista de origens separadas por vírgulas, vazia por padrão. Credenciais habilitadas. CORE_ORIGINS não é lida.                              |
| DATABASE_URL                                   | **Secreto**. URL PostgreSQL exigida para persistência e migrations. Verifique host, porta e senha antes de migrar.                        |
| MIGRATIONS_FOLDER, KNOWLEDGE_MIGRATIONS_FOLDER | Pastas relativas ao processo, ./drizzle e ./knowledge-drizzle. Para o segundo runner em apps/chat-back use ../packages/knowledge/drizzle. |
| APP_REVISION                                   | Identificação opcional do build. CD passa SHA.                                                                                            |
| VITE_CHAT_DATA_SOURCE                          | mock força fixtures. Outros valores seguem a seleção por URL.                                                                             |
| VITE_API_BASE_URL                              | Origem sem /api ou ponto para mesma origem. Vazia usa proxy em DEV e mock no build.                                                       |
| VITE_DEV_API_TARGET                            | Destino do proxy /api do Vite local, http://127.0.0.1:3000.                                                                               |

## IA

[Registro](../apps/chat-back/src/services/ai/provider.ts) · [Configuração HTTP](../apps/chat-back/src/services/ai/providers/openai-compatible.ts) · [Orçamento](../apps/chat-back/src/services/ai/limits.ts)

`AI_PROVIDER` aceita nvidia (padrão), openai ou echo. `AI_PROVIDER_FALLBACKS` lista alternativas por vírgula, vazia por padrão. Falhas elegíveis antes de qualquer delta permitem alternar na geração. Cooldown padrão de 60 s, com tratamento de Retry-After. O planner usa o primário. `AI_IGNORE_CONFIG=1` ignora personalização e `AI_NO_SUGGESTIONS=1` ou true desativa sugestões. Ambos vêm desligados no código. `AI_STREAM_IDLE_TIMEOUT_MS` vale 30000 e `AI_MAX_RESPONSE_CHARS` vale 1000000, inteiros positivos.

Substitua P por NVIDIA ou OPENAI em cada linha. Os limites verificados são exigidos por provider externo, inclusive no fallback. A soma considera bytes UTF-8, template, definição da ferramenta, saída e eventual reasoning adicional. Um sucesso isolado não mede a capacidade máxima.

| Variável                                                                     | Valor ou condição                                                                                                        |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| P_API_KEY                                                                    | **Secreto** exigido para chamada. NVIDIA também atende embeddings.                                                       |
| P_BASE_URL                                                                   | URL base sem chat/completions. Padrões https://integrate.api.nvidia.com/v1 e https://api.openai.com/v1.                  |
| P_MODEL                                                                      | nvidia/nemotron-3.5-lightning-30b-a3b ou gpt-4o-mini respectivamente                                                     |
| P_TIMEOUT_MS                                                                 | 300000, intervalo 1000 a 600000 ms                                                                                       |
| P_MAX_TOKENS                                                                 | Saída solicitada, inteiro positivo. Fallback do código 16384, readiness NVIDIA e stack usam 4000. Defina explicitamente. |
| P_CONTEXT_WINDOW_TOKENS                                                      | Exige janela total verificada                                                                                            |
| P_MAX_INPUT_TOKENS, P_MAX_OUTPUT_TOKENS                                      | Exige tetos positivos de entrada e saída                                                                                 |
| P_TOKEN_BUDGET_METHOD                                                        | Exige utf8-bytes-plus-verified-template-overhead-v1                                                                      |
| P_CHAT_TEMPLATE_OVERHEAD_TOKENS, P_CHAT_TEMPLATE_OVERHEAD_PER_MESSAGE_TOKENS | Exige custos inteiros não negativos fixo e por mensagem                                                                  |
| P_REASONING_MODE                                                             | Exige disabled ou enabled. Somente transporte NVIDIA suporta enabled.                                                    |
| P_REASONING_BUDGET_TOKENS                                                    | Zero ou ausente com disabled. Exige reserva positiva com enabled.                                                        |
| P_MAX_REASONING_TOKENS, P_REASONING_ACCOUNTING                               | Com enabled exige teto positivo e within-output ou additional                                                            |
| P_TOOL_CALLING_ENABLED                                                       | 1 permite proposta, desligada por padrão. Requer função selecionada e suporte do endpoint.                               |

## Knowledge

| Nome                                                                                 | Regra                                                                                                                                                        |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| EMBEDDING_PROVIDER | Use `nvidia` (padrão) ou `ollama`. O provedor de chat é independente. |
| OLLAMA_EMBEDDING_BASE_URL, OLLAMA_EMBEDDING_MODEL | Com `ollama`, informe a URL raiz sem `/api/embed` e o modelo, por exemplo `qwen3-embedding:4b`. O servidor deve aceitar `dimensions=2048`. Reindexe documentos ao trocar de modelo. |
| NVIDIA_EMBEDDING_BASE_URL, NVIDIA_EMBEDDING_MODEL                                    | Padrão https://integrate.api.nvidia.com/v1 e nvidia/nemotron-3.5-embed-1b. Vetor de 2048 dimensões.                                                          |
| EMBEDDING_EXTERNAL_SEND_ENABLED                                                      | false desabilita envio externo. Padrão ligado.                                                                                                               |
| EMBEDDING_EXTERNAL_SEND_DEFAULT_ACTION                                               | mask por padrão, block ou allow. allow pode enviar texto original.                                                                                           |
| EMBEDDING_PROTECTION_HMAC_KEY                                                        | **Secreto** necessário para mascaramento determinístico de dados detectados.                                                                                 |
| EMBEDDING_PROTECTION_BLOCK_ON_SENSITIVE, EMBEDDING_PROTECTION_AUDIT_ENABLED          | true força bloqueio, false desliga auditoria, respectivamente. Padrões false e true.                                                                         |
| KNOWLEDGE_HOST_DEPLOYMENT_MODE                                                       | Ausente sem escopo Host. shared exige claim confiável knowledgeHostId, exclusive exige as três configurações abaixo.                                         |
| KNOWLEDGE_HOST_ID, KNOWLEDGE_HOST_DEPLOYMENT_ID, KNOWLEDGE_HOST_INGRESS_RESTRICTED   | ID válido, identificação do deployment e 1 para ingresso restrito. Ausência impede o escopo exclusivo.                                                       |
| KNOWLEDGE_BASE_ID_DEFAULT                                                            | Repassada pela stack, sem leitura identificada no fluxo atual. Não publica a Global.                                                                         |
| KNOWLEDGE_UPLOAD_DIR, KNOWLEDGE_UPLOAD_MAX_DAILY                                     | Diretório dos originais e limite de 20 envios por Host a cada 24 horas. Em produção, monte o diretório em storage durável.                                   |
| KNOWLEDGE_MEMBERS                                                                    | Lista JSON de vínculos individuais do Registry e papéis por tenant. O padrão `[]` bloqueia o painel. Veja [ingestão](backend/upload-knowledge-documents.md). |
| SEARCH_QUERY, SEARCH_LIMIT, SEARCH_MIN_SIMILARITY                                    | CLI de busca. Consulta via argumento ou variável, limite padrão 5, similaridade opcional. Use texto sintético.                                               |
| POSTGRES_INTEGRATION_TESTS                                                           | 1 e DATABASE_URL habilitam teste de concorrência. Apenas base descartável.                                                                                   |
| KNOWLEDGE_TEST_DATABASE, KNOWLEDGE_TEST_DATABASE_NAME, KNOWLEDGE_TEST_DATABASE_NONCE | Marcador 1, nome e nonce **secreto** do runner isolado. Não simule manualmente.                                                                              |
| TEST_DOCUMENT_ID, TEST_QUERY, TEST_LIMIT                                             | Entradas de scripts de teste de armazenamento e busca. Sem função no servidor.                                                                               |

## Host e operação

| Nome                                                          | Comportamento                                                                                                                                                                                                                 |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HOST_CONTEXT_ENABLED, HOST_ADAPTER                            | Leitura com 1. Adaptador none por padrão, unconfigured equivalente ou http. Ativo sem adaptador falha.                                                                                                                        |
| OMNIA_REGISTRY_FILE                                           | Necessário com `HOST_ADAPTER=registry`; arquivo JSON validado a cada autenticação. Na stack gerada por `registry-stack.ps1`, o Docker config é montado em `/run/omnia/registry.json`.                                         |
| OMNIA_SECRET_AGENDA_API, OMNIA_SECRET_AGENDA_SIGN             | Referências para a chave HTTP do Host e a chave HMAC v2, respectivamente. Valores diferentes, secretos e com pelo menos 32 caracteres. A stack gerada mapeia `REGISTRY_AGENDA_API` e `REGISTRY_AGENDA_SIGN` para esses nomes. |
| KNOWLEDGE_HOST_DEPLOYMENT_MODE                                | `shared` é obrigatório para Registry. Token ausente usa sessão standalone; token fornecido inválido é 401. Só identidade verificada recebe contexto/ferramentas/base privada.                                                 |
| NVIDIA_TOOL_CALLING_ENABLED                                   | `1` habilita planner do provider NVIDIA; só recebe ferramenta se o catálogo Host autenticado fornecer uma. Não substitui grants ou autorização do Host.                                                                       |
| HOST_GATEWAY_ID, HOST_GATEWAY_KEY                             | Par opcional. Ativa [acesso exclusivo do backend Host](backend/HostIntegration.md#identidade-e-confiança). Chave secreta própria de 32 a 256 caracteres ASCII visíveis.                                                       |
| HOST_HTTP_BASE_URL, HOST_HTTP_API_KEY                         | http exige URL absoluta e bearer **secreto**, mínimo 32 caracteres em produção. Use somente origem, caminhos são absolutos.                                                                                                   |
| HOST_HTTP_ALLOW_INSECURE                                      | Desligado. 1 permite HTTP remoto fora de produção. Evite.                                                                                                                                                                     |
| HOST_HTTP_MAX_RESPONSE_BYTES                                  | 32768 no transporte, separado da validação lógica                                                                                                                                                                             |
| HOST_CONTEXT_TIMEOUT_MS, HOST_EXECUTION_TIMEOUT_MS            | 5000 cada. Limites do Host são inteiros positivos.                                                                                                                                                                            |
| HOST_CONTEXT_MAX_BYTES, HOST_EXECUTION_MAX_OUTPUT_BYTES       | 32768 de contexto e 16384 de resultado                                                                                                                                                                                        |
| HOST_CONTEXT_MAX_TOOLS, HOST_CONTEXT_MAX_PERMISSIONS          | 50 ferramentas, 100 permissões                                                                                                                                                                                                |
| HOST_CONTEXT_MAX_TOOL_NAME, HOST_CONTEXT_MAX_STRING           | 256 e 4000 caracteres                                                                                                                                                                                                         |
| HOST_REFERENCE_BIND, HOST_REFERENCE_PORT                      | Demo local em 127.0.0.1 e 4319                                                                                                                                                                                                |
| HOST_REFERENCE_API_KEY, HOST_REFERENCE_ADMIN_USER_ID          | Bearer **secreto** igual ao Core. UUID opcional com perfil admin, demais comuns.                                                                                                                                              |
| POSTGRES_DB, POSTGRES_USER, POSTGRES_PASSWORD                 | Swarm usa omnia, omnia_user e senha **secreta** obrigatória. Compose fixa nome e usuário.                                                                                                                                     |
| OMNIA_CORE_IMAGE, OMNIA_WEB_IMAGE, OMNIA_WEB_PORT             | Referências de imagem do registry PW2C com latest por padrão, porta publicada 8080. Prefira SHA.                                                                                                                              |
| PW2C_REGISTRY_USERNAME, PW2C_REGISTRY_PASSWORD                | Secrets de login do CD para publicação.                                                                                                                                                                                       |
| DEPLOY_ENABLED, PORTAINER_WEBHOOK_CORE, PORTAINER_WEBHOOK_WEB | Variável GitHub true habilita deploy com URLs **secretas** dos dois serviços.                                                                                                                                                 |

O [backup](../apps/docker/backup-postgres.sh) exige BACKUP_DIR externo montado e AGE_RECIPIENT público. POSTGRES_SERVICE assume omnia_postgres e deve refletir o serviço real. RETENTION_DAYS assume 30. A rotina remove cópias antigas, portanto confira retenção e destino antes de operar. Guarde a chave privada age separadamente.

O [Compose](../apps/docker/docker-compose.yml) não injeta a configuração do Core local. A [stack](../apps/docker/pw2c/docker-stack.yml) fixa porta 3000, exige orçamento NVIDIA na interpolação e define AI_IGNORE_CONFIG e AI_NO_SUGGESTIONS em 1 por padrão. Ela encaminha `NVIDIA_TOOL_CALLING_ENABLED`; a flag não concede autorização de ferramenta.

O perfil de teste `apps/docker/pw2c/nvidia.env` contém apenas parâmetros públicos e habilita Tool Calling quando carregado explicitamente. A stack não o carrega automaticamente. Não adicione chaves ao perfil. Mantenha os segredos no ambiente privado e confira a precedência de NVIDIA_MAX_TOKENS antes de combinar fontes.
