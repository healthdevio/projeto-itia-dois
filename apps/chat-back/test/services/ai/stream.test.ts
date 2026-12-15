import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_CHAT_CONFIG } from '../../../src/models/chat-config.js';
import type { Message } from '../../../src/models/message.js';
import type { AIContext } from '../../../src/services/ai/context.js';
import { AIError } from '../../../src/services/ai/error.js';
import { sendToAI, streamAI } from '../../../src/services/ai/index.js';
import type { AIProvider } from '../../../src/services/ai/provider.js';
import { TEST_MANDATORY_GUIDANCE } from '../../helpers/knowledge-fixtures.js';

const context: AIContext = {
  conversation_id: 'stream-test',
  state: 'idle',
  previous_messages: [],
  history_ids: [],
  max_context_messages: 20,
  mandatory_guidance: TEST_MANDATORY_GUIDANCE,
};
const message: Message = {
  message_id: 'stream-test-message',
  message: 'oi',
  origin: 'frontend',
};

function fakeProvider(
  response: string,
  fragments: string[] = [response],
  options: {
    failAt?: number;
    signalSeen?: (signal?: AbortSignal) => void;
  } = {},
): AIProvider {
  return {
    name: 'controlled',
    describe: () => 'provider controlado de teste',
    async respond({ onDelta, signal }) {
      options.signalSeen?.(signal);
      for (let index = 0; index < fragments.length; index += 1) {
        if (options.failAt === index) {
          throw new AIError('Falha controlada', undefined, {
            code: 'provider_failure',
          });
        }
        if (signal?.aborted) {
          throw new AIError('Cancelado', undefined, { code: 'abort' });
        }
        await onDelta?.(fragments[index]!);
      }
      return { response, suggestions: [] };
    },
  };
}

function request(signal?: AbortSignal) {
  return { message, context, config: DEFAULT_CHAT_CONFIG, signal };
}

void describe('contrato streamAI', () => {
  void it('preserva ordem, índices, texto e equivalência com sendToAI', async () => {
    const parts = ['Olá ', '🌍\n', '<b>%s</b>'];
    const expected = parts.join('');
    const provider = fakeProvider(expected, parts);
    const events = [];
    for await (const event of streamAI(request(), provider)) events.push(event);

    assert.deepEqual(
      events.filter((event) => event.type === 'delta'),
      parts.map((text, index) => ({ type: 'delta', index, text })),
    );
    const done = events.at(-1);
    assert.equal(done?.type, 'done');
    if (done?.type !== 'done') return;
    assert.equal(parts.join(''), done.result.response);
    assert.deepEqual(done.result, await sendToAI(request(), provider));
    assert.equal(events.filter((event) => event.type === 'done').length, 1);
  });

  void it('propaga erro tipado antes e depois de fragmentos sem emitir done', async () => {
    for (const failAt of [0, 1]) {
      const provider = fakeProvider('never complete', ['first', 'second'], {
        failAt,
      });
      const events: string[] = [];
      await assert.rejects(
        async () => {
          for await (const event of streamAI(request(), provider)) {
            if (event.type === 'delta') events.push(event.text);
            else assert.fail('não deve emitir done');
          }
        },
        (error: unknown) =>
          error instanceof AIError && error.code === 'provider_failure',
      );
      assert.deepEqual(events, failAt === 0 ? [] : ['first']);
    }
  });

  void it('cancela o provider quando o consumidor interrompe com break', async () => {
    let observedSignal: AbortSignal | undefined;
    const provider: AIProvider = {
      name: 'controlled',
      describe: () => 'controlled',
      async respond({ onDelta, signal }) {
        observedSignal = signal;
        await onDelta?.('one');
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
        throw new AIError('Cancelado', undefined, { code: 'abort' });
      },
    };
    for await (const event of streamAI(request(), provider)) {
      if (event.type === 'delta') break;
    }
    assert.equal(observedSignal?.aborted, true);
  });

  void it('rejeita AbortSignal já cancelado e permite texto vazio', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      async () => {
        for await (const _event of streamAI(
          request(controller.signal),
          fakeProvider(''),
        )) {
          // Não deve iniciar o provider.
        }
      },
      (error: unknown) => error instanceof AIError && error.code === 'abort',
    );

    const events = [];
    for await (const event of streamAI(request(), fakeProvider('', ['']))) {
      events.push(event);
    }
    assert.deepEqual(events, [
      { type: 'delta', index: 0, text: '' },
      { type: 'done', result: { response: '', suggestions: [] } },
    ]);
  });

  void it('propaga cancelamento no meio e não altera um done já entregue', async () => {
    const controller = new AbortController();
    const provider: AIProvider = {
      name: 'controlled',
      describe: () => 'controlled',
      async respond({ onDelta, signal }) {
        await onDelta?.('partial');
        await new Promise<void>((resolve) => {
          signal?.addEventListener('abort', () => resolve(), { once: true });
        });
        throw new AIError('Cancelado', undefined, { code: 'abort' });
      },
    };
    const iterator = streamAI(request(controller.signal), provider);
    assert.deepEqual(await iterator.next(), {
      done: false,
      value: { type: 'delta', index: 0, text: 'partial' },
    });
    controller.abort();
    await assert.rejects(
      iterator.next(),
      (error: unknown) => error instanceof AIError && error.code === 'abort',
    );

    const afterDoneController = new AbortController();
    const completed = streamAI(
      request(afterDoneController.signal),
      fakeProvider('complete'),
    );
    const completedEvents = [];
    for await (const event of completed) completedEvents.push(event);
    afterDoneController.abort();
    assert.equal(completedEvents.at(-1)?.type, 'done');
  });
});
