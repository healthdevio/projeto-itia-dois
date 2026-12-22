# Operação do widget multi-tenant

## Autorizar um Host

1. Use HTTPS no Host e na origem pública do Omnia. Termine TLS no proxy confiável e restrinja a porta interna 8080 e o Core à rede privada. Use `HOST_ADAPTER=registry`, `KNOWLEDGE_HOST_DEPLOYMENT_MODE=shared` e `NODE_ENV=production`. Não publique o modo legado de tokens compartilhados.
2. Cadastre o par sistema/tenant e um UUID de agente único no Registry. Em `origins` use origens HTTPS exatas, sem caminho, barra final ou curinga. Restrinja `widgetAgents[].origins` ao subconjunto autorizado. Sem esse campo o agente herda as origens da entrada.
3. Monte um arquivo somente leitura, por exemplo `/etc/nginx/frames-crm.map`, na imagem web. Cada chave pública combina sistema e UUID. Exemplo de conteúdo para um agente do CRM

   ```nginx
   "crm:abff9999-0a19-4d82-a2f2-bf73ef123456" "https://crm.example.org";
   ```

   Use uma linha por chave, com origens separadas por espaços no mesmo valor. O Nginx responde com `frame-ancestors 'none'` para chaves ausentes. Valide com `nginx -t`, recarregue e confira o cabeçalho em `/?embed=1&system=crm&agentId=abff9999-0a19-4d82-a2f2-bf73ef123456` e em `/instalar` com os mesmos parâmetros. Não remova a query no proxy nem compartilhe HTML em cache entre agentes. Atualize o mapa junto com o Registry em cada alteração ou revogação. A chave `:` libera o modo sem sistema e agente para os sites indicados. Evite essa opção em ambientes privados.

4. No Host, permita a origem do chat em `script-src`, `style-src` e `frame-src` e o próprio Host em `connect-src`. Proteja a página hospedeira com `frame-ancestors 'none'`. Use o [gerador](interface/widget-instalacao.md).
5. O emissor aceita POST com sessão ativa e verifica `Origin` contra a lista do agente antes de assinar. Recuse ausência e divergência com 403. Resolva no servidor a conta, tenant, agente, permissões e página. Responda com `Cache-Control: no-store`. O [SDK](sdk/integracao-modular.md) valida o formato da origem, mas cabe ao Host autorizar a emissão. Mantenha chaves de assinatura, API e sessão distintas e exclusivas do servidor. Não inclua tokens em URLs, logs ou snippets.

## Controles e investigação

- O Registry valida HMAC, emissor pelo par `system/tenant` e chave `kid`, audiência `omnia`, sessão revogada, agente, origem e validade de até 60 segundos. Não há claim `iss` separada. Cada emissão usa nonce UUID aleatório. A inserção única do digest do token em `embed_receipts` bloqueia reuso entre réplicas. Sincronize os relógios. O iframe confere janela, origem e ID da troca via postMessage. Cada chamada usa um token novo sem cookies, inclusive SSE. O Core valida os cabeçalhos de escopo contra as claims.
- A identidade de conversa deriva da integração, sistema, tenant e subject, com agente e sessão no widget. O Knowledge privado usa o Host da identidade. O painel exige grants individuais e resolve o Host selecionado dentro do tenant verificado. Tokens do widget não administram a base. O adaptador verifica integração e sessão e o Host revalida permissões na execução e na confirmação de escritas.
- O Nginx limita as APIs a 20 requisições/s por endereço remoto com rajada de 60 e retorna 429. Se houver outro proxy, configure IP real somente para proxies confiáveis para evitar uma cota compartilhada. O Registry usa contadores PostgreSQL por minuto, com padrões de 1200 por sistema, 600 por tenant no sistema e 60 por identidade. Ajuste `requestsPerMinute` com `system`, `tenant` e `user` positivos e mesmo teto de sistema entre entradas. Fechamento DELETE de SSE fica fora dessas cotas. Em 429 do Core aguarde `Retry-After` e peça nova credencial.
- Conte por minuto os eventos `widget.authentication_failed`, `widget.origin_denied`, `widget.scope_denied`, `widget.replay_denied`, `widget.rate_limited`, `widget.storage_failed` e `widget.retention_failed`. Acompanhe 429, 5xx, duração e rejeições do Nginx. Alerte em falha de manutenção, indisponibilidade ou aumento sustentado de recusas. O navegador bloqueia CSP antes da API. Confira o console e registre recusas de Origin no emissor. Evite capturar parâmetros, cabeçalhos e corpos no APM. Restrinja acesso aos registros de ferramentas, que contêm IDs pseudônimos.

## Retenção proposta, pendente de aprovação

Proposta de 30 dias para toda a implantação. Obtenha aprovação dos responsáveis pelos dados de todos os tenants antes de agendar. Não há prazo ativo por padrão. Defina `DATABASE_URL`, `KNOWLEDGE_UPLOAD_DIR` absoluto no mesmo volume do Core e `WIDGET_RETENTION_DAYS` entre 1 e 3650. A partir de `apps/chat-back`, simule com `npm run db:retention`. Após aprovação execute diariamente `npm run db:retention -- --apply`. Repita até esgotar os lotes de 500 registros por tabela e 100 arquivos. Monitore as contagens e o código de saída.

- Remove conversas e memórias Registry pela última atualização. Mensagens e sugestões são excluídas em cascata. Preserva sessões standalone. Limpa recibos vencidos, contadores com mais de dois minutos e ações de auditoria Knowledge pelo prazo configurado.
- Remove originais de uploads administrativos prontos ou descartados fora de rascunhos pelo tempo desde a última atualização. Apaga chaves de requisição, nome, falha e metadados operacionais. Mantém vínculos, hash, chave de fonte e estado para integridade das versões. Conteúdo extraído, títulos, vetores e releases permanecem até despublicação e tratamento pelo ciclo editorial. O processo não apaga arquivos órfãos sem registro. Em falha parcial repita o comando, pois o sistema de arquivos não participa da transação SQL.
- A rotina não altera backups nem logs externos. Proposta de expiração de ambos em 30 dias pelo operador. Reaplique a limpeza após restaurações antes de reabrir o acesso. Registre aprovação, exceções, prazo e evidência de restauração no controle operacional.
