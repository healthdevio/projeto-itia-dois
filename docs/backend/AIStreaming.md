# Streaming independente de transporte da Omnia IA

`streamAI` é a interface pública progressiva da geração no backend. Ela não
conhece HTTP, SSE, cabeçalhos, estados da API ou persistência.

```ts
export type AIStreamEvent =
  | { type: 'delta'; index: number; text: string }
  | { type: 'done'; result: AIResponse };

export function streamAI(
  request: AIStreamRequest,
  provider?: AIProvider,
): AsyncGenerator<AIStreamEvent>;
```

`AIStreamRequest` tem os mesmos campos da geração completa (`message`,
`context`, `config`, `tenant` e `signal`), sem o callback `onDelta`. O resultado
de `done` é o mesmo `AIResponse` de `sendToAI`: `response` completa e
`suggestions` (ou `null`, conforme a configuração). O campo se chama
`response`, seguindo o contrato existente de `AIResponse`, em vez de introduzir
um segundo formato com `result.text`.

## Invariantes

- O iterador é de uso único e pull-based. No máximo um evento fica aguardando
  o próximo `next()`; o provider aguarda o consumidor antes de avançar.
- Cada `delta` contém apenas o novo fragmento. Os índices começam em zero e
  aumentam sem lacunas.
- A concatenação de `delta.text` é exatamente `done.result.response`.
- `done` ocorre uma única vez e é terminal. Não há evento após `done` ou erro.
- Erros e cancelamentos rejeitam a iteração como `AIError`; não são eventos de
  sucesso. `code: 'abort'` identifica cancelamento, `timeout` o teto total,
  `idle_timeout` a inatividade, `invalid_stream_payload` dados SSE malformados,
  `stream_incomplete` EOF sem `[DONE]`, e `response_too_large` o limite excedido.
- `break`, `return()` ou abortar o sinal interrompe a geração upstream. A
  resposta parcial já entregue permanece com o consumidor, mas não é resultado
  final nem deve ser persistida como resposta completa.
- Fragmentos e resposta são conteúdo não confiável do modelo. Consumidores
  devem tratá-los como dados e escapar/sanitizar ao inserir em HTML; a IA não
  interpreta markup nem escreve conteúdo em logs.

## Consumo

```ts
let resposta = '';
for await (const evento of streamAI(request, provider)) {
  if (evento.type === 'delta') {
    resposta += evento.text;
    // O transporte pode encaminhar o fragmento como dado.
  } else {
    // evento.result.response === resposta
    // evento.result.suggestions já inclui a segunda geração, se habilitada.
  }
}
```

O consumidor pode fornecer `signal` em `AIStreamRequest`. O cancelamento chega
ao fetch e ao reader do provider NVIDIA. NVIDIA usa `NVIDIA_TIMEOUT_MS` como
teto total por chamada e `AI_STREAM_IDLE_TIMEOUT_MS` como teto sem novos bytes
(padrão 30.000 ms). `AI_MAX_RESPONSE_CHARS` limita o texto acumulado (padrão
1.000.000 caracteres). `NVIDIA_MAX_TOKENS` continua limitando tokens gerados;
`finish_reason: 'length'` é aceito como truncamento normal e o resultado
contém o texto parcial sinalizado pelo provider. O parser exige `[DONE]` e
rejeita JSON inválido. Comentários, linhas vazias, eventos de usage e deltas
sem conteúdo são ignorados. O provider Echo divide por pontos de código
Unicode, sem cortar caracteres multibyte.

Sugestões não fazem parte dos deltas. Após o texto, a chamada secundária para
sugestões preenche `done.result.suggestions`; a falha dessa chamada deixa a
lista vazia e não derruba o texto principal. `AI_NO_SUGGESTIONS=1` desliga essa
etapa.

## Composição pelo Back-end

`MessageProcessingService.processMessage` mantém a assinatura existente. Quando
recebe `onDelta`, consome `streamAI`, encaminha cada `delta.text` ao callback e
usa o resultado de `done` para continuar o processamento. Sem callback, a rota
REST segue usando `sendToAI` completo. O `ProviderRouter` continua no caminho,
pois `streamAI` delega a geração a `sendToAI`.

A mensagem do usuário é persistida antes da geração. Só depois de receber
`done` o serviço persiste uma vez a resposta completa e processa sugestões. Em
erro ou cancelamento, a mensagem do usuário permanece e a resposta do assistente
não é gravada; a política de estados e o tratamento do canal continuam nos
serviços atuais do Back-end. Não há persistência de fragmentos parciais.

O `SseService` existente continua responsável pelo transporte e consome o
callback de `processMessage`; não é necessário criar outro endpoint nem uma
segunda implementação de persistência/estado. A camada de IA não serializa SSE.

## Verificação manual opcional com NVIDIA

Não é necessária para a suíte automatizada e não foi executada nesta tarefa.
Para uma verificação local que pode consumir créditos:

1. Crie `apps/chat-back/manual-stream.ts` temporariamente e cole o exemplo
   abaixo. Ele exige `AI_STREAM_MANUAL_TEST=1` antes de qualquer chamada.
2. No PowerShell, defina `NVIDIA_API_KEY` apenas no ambiente local e rode
   `npm run build` e `npx tsx .\manual-stream.ts` dentro de `apps/chat-back`.
   Defina também `AI_NO_SUGGESTIONS=1` para limitar o teste a uma chamada.
3. Confira os fragmentos e o resultado final. Apague o script temporário e
   remova as variáveis locais ao terminar. Não inclua a chave no arquivo.

```ts
import { DEFAULT_CHAT_CONFIG } from './src/models/chat-config.js';
import { createNvidiaProvider } from './src/services/ai/providers/nvidia.js';
import { streamAI } from './src/services/ai/index.js';

if (process.env.AI_STREAM_MANUAL_TEST !== '1') {
  throw new Error('Defina AI_STREAM_MANUAL_TEST=1 para autorizar o teste manual');
}
if (!process.env.NVIDIA_API_KEY) throw new Error('NVIDIA_API_KEY não configurada');

const provider = createNvidiaProvider(process.env);
const request = {
  message: {
    message_id: 'manual-stream-check',
    message: 'Responda em uma frase curta: como funciona streaming de texto?',
    origin: 'manual-test',
  },
  context: {
    conversation_id: 'manual-stream-check',
    state: 'idle' as const,
    previous_messages: [],
    history_ids: [],
    max_context_messages: 20,
  },
  config: DEFAULT_CHAT_CONFIG,
};

for await (const event of streamAI(request, provider)) {
  if (event.type === 'delta') process.stdout.write(event.text);
  else process.stdout.write(`\nConcluído; sugestões: ${event.result.suggestions?.length ?? 0}\n`);
}
```

Os testes automatizados usam respostas/fetch simulados e não precisam de chave.
