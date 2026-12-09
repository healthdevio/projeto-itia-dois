# Proposta: retomada segura de uma resposta SSE

**Documento de proposta. Não aplicado ao backend nem ao frontend.** A interface
atual encerra o fluxo em erro e não reconecta automaticamente.

## Contrato proposto

1. Cada evento de domínio recebe um `id` monotônico e único dentro da operação
   (`message.started`, cada `message.delta` e o evento terminal). O evento de
   abertura da conexão não substitui esses IDs.
2. O cliente reconecta à mesma operação incluindo `Last-Event-ID` com o último
   evento processado. O servidor reenvia somente eventos posteriores a esse ID,
   na ordem original, sem gerar novamente a mensagem nem repetir efeitos do
   provider ou de ferramentas do Host.
3. `request_id` é chave de idempotência por identidade/tenant. Repetir o mesmo
   `request_id` e o mesmo payload retorna/acessa a operação original; reutilizá-lo
   com payload diferente resulta em conflito. O servidor rejeita uma nova
   execução enquanto a operação original ainda está ativa.
4. A conexão reconectada valida a mesma identidade, tenant e operação. A
   autorização nunca depende apenas de conhecer o `connectionId`.
5. `message.completed` ou `message.error` é terminal e replayable. Depois do
   terminal, o servidor não aceita novos eventos para essa operação.

## Limites operacionais para discussão

- Reter o replay por até 10 minutos após o último evento e por no máximo 15
  minutos desde o início da operação; expirar buffers e conexões ao atingir o
  limite.
- Se `Last-Event-ID` não estiver no buffer, responder com erro explícito de
  cursor expirado; não reiniciar o processamento silenciosamente.
- Limitar tamanho do buffer, número de reconexões e duração total; publicar esses
  limites no contrato e em métricas sem registrar conteúdo da mensagem.
- Definir limpeza quando a operação expira e a política de recuperação do estado
  da conversa, incluindo operação ainda em `streaming`.

## Decisões necessárias do backend

O time precisa validar armazenamento durável ou em memória do replay, escopo de
idempotência, expiração após reinício do processo, autenticação/tenant, corrida
entre desconexão e evento terminal, e como uma operação de Host garante que
ferramentas não sejam executadas duas vezes. Até essas decisões e os testes do
backend existirem, o frontend deve continuar sem retentativa automática.
