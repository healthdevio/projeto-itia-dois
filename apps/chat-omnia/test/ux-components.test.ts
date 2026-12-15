import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer, type ViteDevServer } from 'vite';

let viteServer: ViteDevServer;

before(async () => {
  viteServer = await createServer({
    configFile: './vite.config.ts',
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
});

after(async () => {
  await viteServer?.close();
});

async function loadComponent(path: string) {
  const module = await viteServer.ssrLoadModule(path);
  return module.default as ComponentType<Record<string, unknown>>;
}

test('feedback selection renders a highlighted, accessible full-size control', async () => {
  const MessageFeedback = await loadComponent(
    '/src/interface/messages/MessageFeedback.tsx',
  );
  const onSelect = () => undefined;

  const positive = renderToStaticMarkup(
    createElement(MessageFeedback, {
      state: { status: 'selected', rating: 'positive' },
      onSelect,
    }),
  );
  const negative = renderToStaticMarkup(
    createElement(MessageFeedback, {
      state: { status: 'selected', rating: 'negative' },
      onSelect,
    }),
  );

  assert.match(positive, /aria-pressed="true"/);
  assert.match(positive, /bg-emerald-600/);
  assert.match(negative, /aria-pressed="true"/);
  assert.match(negative, /bg-rose-600/);
  assert.match(positive, /focus-visible:ring-2/);
});

test('loading indicator is present only while the active generation is waiting for output', async () => {
  const ChatStateView = await loadComponent(
    '/src/interface/states/ChatStateView.tsx',
  );
  const visible = renderToStaticMarkup(
    createElement(ChatStateView, {
      state: 'streaming',
      mensagensCount: 2,
      showLoadingIndicator: true,
    }),
  );
  const hidden = renderToStaticMarkup(
    createElement(ChatStateView, {
      state: 'streaming',
      mensagensCount: 2,
      showLoadingIndicator: false,
    }),
  );

  assert.match(visible, /role="status"/);
  assert.match(visible, /animate-bounce/);
  assert.equal((visible.match(/animate-bounce/g) ?? []).length, 3);
  assert.doesNotMatch(hidden, /animate-bounce/);
});

test('message timestamp renders once from the supplied timestamp', async () => {
  const MessageItem = await loadComponent(
    '/src/interface/messages/MessageItem.tsx',
  );
  const timestamp = '2026-12-14T14:35:00';
  const html = renderToStaticMarkup(
    createElement(MessageItem, {
      message_id: 'message-1',
      author: 'user',
      content: 'Olá',
      date: timestamp,
    }),
  );

  assert.equal((html.match(/<time\b/g) ?? []).length, 1);
  assert.match(html, new RegExp(`dateTime="${timestamp}"`));
  assert.match(html, /14\/12\/2026, 14:35/);
});

test('input presents stop only for an active streaming state and keeps send otherwise', async () => {
  const ChatInput = await loadComponent(
    '/src/interface/components/ChatInput.tsx',
  );
  const onSendMessage = () => undefined;
  const onStopGeneration = () => undefined;

  const generating = renderToStaticMarkup(
    createElement(ChatInput, {
      onSendMessage,
      onStopGeneration,
      isSending: true,
    }),
  );
  const idle = renderToStaticMarkup(
    createElement(ChatInput, { onSendMessage, isSending: false }),
  );

  assert.match(generating, /aria-label="Parar geração da resposta"/);
  assert.doesNotMatch(generating, /aria-label="Enviar mensagem"/);
  assert.match(idle, /aria-label="Enviar mensagem"/);
  assert.doesNotMatch(idle, /aria-label="Parar geração da resposta"/);
});
