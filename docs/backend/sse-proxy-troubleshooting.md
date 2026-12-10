# Diagnóstico do fluxo SSE no ambiente publicado

## Fluxo esperado

1. O browser abre `GET /api/chat/stream`.
2. O Core responde `200 text/event-stream`, faz flush dos headers e emite
   `connection.opened` com `connectionId` e `requestId`.
3. Ao interpretar e validar esse evento, o frontend envia
   `POST /api/chat/stream/:connectionId/message`.
4. O Core emite `message.started`, os eventos `message.delta` e um evento
   terminal (`message.completed` ou `message.error`).
5. O frontend encerra o canal. O Core registra `sse.message_processed` ou
   `sse.message_failed` conforme o resultado.

O `GET` permanecer aberto não significa que a mensagem foi enviada. Se não há
`POST` nos logs de acesso, o Core ainda não começou o processamento da mensagem.

## Evidência no código

`SseResponseChannel` define `Content-Type: text/event-stream`,
`Cache-Control: no-cache, no-transform` e `X-Accel-Buffering: no`; envia
`writeHead` e `flushHeaders` antes de escrever o frame `connection.opened`.
O heartbeat usa comentários SSE a cada 15 segundos, sem gerar eventos de chat.

O Nginx versionado encaminha `/api/` para `core:3000`, desabilita
`proxy_buffering` e tem timeouts de leitura e envio de 330 segundos. A lista de
tipos comprimidos não inclui `text/event-stream`. Essas configurações valem para
o Nginx do container web; não controlam um OpenResty ou balanceador externo.

## Como localizar a etapa que falhou

- `GET` não retorna `200`: investigar roteamento, rede e disponibilidade do
  Core.
- `GET 200`, mas sem `connection.opened` no corpo recebido pelo browser: verificar
  buffering/compressão no proxy externo e a entrega do primeiro frame.
- O browser recebe `connection.opened`, mas não há `POST`: investigar o bundle,
  parser e execução do cliente. Confirmar que o `requestId` do evento corresponde
  ao enviado no `X-Request-Id`.
- O log web mostra `POST`, mas não há `sse.message_received`: verificar rota e
  encaminhamento do proxy.
- Há `sse.message_received`, mas não `sse.message_started`: investigar validação,
  processamento, banco e provider no Core.
- Há `sse.message_started`, mas não deltas ou evento terminal: conferir
  `sse.message_failed`, timeout do provider e encerramento do canal.

Em DevTools, selecione **Network → All** e preserve o log. Inspecione o corpo do
`GET` e depois confirme o método, caminho e status do `POST`. Os comentários de
heartbeat (`: keep-alive`) não são mensagens da IA e devem ser ignorados pelo
parser.

## OpenResty externo

O repositório não contém configuração do OpenResty externo. A equipe de
infraestrutura deve verificar, na rota do stream, buffering e compressão
desativados, entrega em streaming sem transformação e timeout ocioso acima do
intervalo de heartbeat. Um header de resposta do Core não prova que o proxy
externo o respeitou. O heartbeat local pode evitar timeout por inatividade, mas
não corrige buffering externo.

## Autenticação atual

O backend atual não valida JWT. `@Identity()` retorna a identidade compartilhada
`anonymous`, e os endpoints da API são públicos, conforme o README do backend.
Assim, a ausência de `Authorization` no browser é compatível com a implementação
atual; não é evidência de que o OpenResty removeu um token. A checagem de
proprietário de `connectionId` não separa usuários enquanto todos usam a mesma
identidade. Não exponha este serviço publicamente até o mecanismo de autenticação
do produto ser definido e implementado. Não se deve adicionar um guard JWT sem
definir emissor, audience, claims, chaves e integração do frontend.

## Diagnóstico no cliente atualizado

Para coletar marcos do código atual sem registrar texto, JWT, cookies ou headers, abra a página com `?sse-debug=1` e envie uma mensagem. O console registra apenas requestId, durações, status HTTP, nomes de eventos permitidos, tamanho do connectionId e nome de erro. O diagnóstico fica desligado em produção por padrão; em desenvolvimento fica ativo. Desative removendo o parâmetro da URL.

Sequência normal: `sse.open.requested` → `sse.open.response_received` → `sse.event.received` (connection.opened) → `sse.connection_opened.parsed` → `sse.connection_id.validated` → `sse.post.requested` → `sse.post.response_received`. Se só houver `sse.open.response_received` e depois `sse.open.timeout`, o navegador não entregou ao parser um frame completo antes do timeout. Isso ainda pode ser proxy, resposta upstream ou browser; compare a aba Response/EventStream do GET para localizar a fronteira. Se surgir `sse.post.requested`, confira o POST na aba Network: `sse.post.failed` indica falha ao iniciar/receber a requisição; `sse.post.response_received` prova que o browser recebeu uma resposta HTTP do POST.

## Verificação do bundle e da imagem

O Dockerfile web compila `apps/chat-omnia` e copia o `dist` gerado para a imagem Nginx. O workflow de CD constrói/publica `chat-web:latest`, SHA e branch a partir do commit de `main` aprovado pelo CI; o deploy do Portainer é separado e opt-in. Isso descreve o pipeline, não identifica a imagem em execução. Para confirmá-la, no Portainer confira a imagem/digest do serviço web e compare com o SHA publicado; no browser, desabilite cache, force reload e confira o nome/hash do asset no HTML. Se `?sse-debug=1` não produzir sequer `sse.open.requested`, o bundle servido não contém a instrumentação atual ou o caminho de envio não foi executado. Não há Service Worker no código versionado localizado nesta auditoria.
