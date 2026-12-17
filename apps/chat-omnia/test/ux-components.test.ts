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

test('assistant messages render Markdown formatting and line breaks safely', async () => {
  const MessageItem = await loadComponent(
    '/src/interface/messages/MessageItem.tsx',
  );
  const content =
    '# Título\n\n**negrito** e *itálico*.\nOutra linha.\n\n- item um\n- item dois\n\n1. etapa um\n2. etapa dois';
  const html = renderToStaticMarkup(
    createElement(MessageItem, {
      message_id: 'assistant-markdown',
      author: 'omnia',
      content,
    }),
  );

  assert.match(html, /<h1[^>]*>Título<\/h1>/);
  assert.match(html, /<strong>negrito<\/strong>/);
  assert.match(html, /<em>itálico<\/em>/);
  assert.match(html, /<br\s*\/>/);
  assert.match(html, /Outra linha\./);
  assert.match(html, /<ul[^>]*>/);
  assert.match(html, /<ol[^>]*>/);
  assert.doesNotMatch(html, /\*\*negrito\*\*/);
});

test('assistant Markdown continues rendering as SSE deltas accumulate', async () => {
  const MessageItem = await loadComponent(
    '/src/interface/messages/MessageItem.tsx',
  );
  const streamedMessages = await viteServer.ssrLoadModule(
    '/src/interface/messages/streamed-message.ts',
  );
  let messages = streamedMessages.ensureAssistantMessage(
    [],
    'assistant-streamed-markdown',
  );
  for (const delta of ['# Tí', 'tulo\n**ne', 'grito**\nlinha final']) {
    messages = streamedMessages.appendAssistantDelta(
      messages,
      'assistant-streamed-markdown',
      delta,
    );
  }

  const html = renderToStaticMarkup(createElement(MessageItem, messages[0]));

  assert.match(html, /<h1[^>]*>Título<\/h1>/);
  assert.match(html, /<strong>negrito<\/strong>/);
  assert.match(html, /<br\s*\/>/);
  assert.match(html, /linha final/);
});

test('user messages stay plain text and assistant HTML is not injected', async () => {
  const MessageItem = await loadComponent(
    '/src/interface/messages/MessageItem.tsx',
  );
  const userHtml = renderToStaticMarkup(
    createElement(MessageItem, {
      message_id: 'user-markdown',
      author: 'user',
      content: '**texto literal**',
    }),
  );
  const assistantHtml = renderToStaticMarkup(
    createElement(MessageItem, {
      message_id: 'assistant-html',
      author: 'omnia',
      content: '<script>alert("x")</script>\n\n**seguro**',
    }),
  );

  assert.match(userHtml, /\*\*texto literal\*\*/);
  assert.doesNotMatch(userHtml, /<strong>/);
  assert.doesNotMatch(assistantHtml, /<\s*script\b/i);
  assert.match(assistantHtml, /<strong>seguro<\/strong>/);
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
  const ready = renderToStaticMarkup(
    createElement(ChatInput, { onSendMessage, initialValue: 'Olá' }),
  );

  assert.match(generating, /<button[^>]*aria-disabled="false"/);
  assert.match(idle, /<button[^>]*aria-disabled="true"/);
  assert.match(ready, /<button[^>]*aria-disabled="false"/);
  assert.match(generating, /aria-label="Parar geração da resposta"/);
  assert.doesNotMatch(generating, /aria-label="Enviar mensagem"/);
  assert.match(idle, /aria-label="Enviar mensagem"/);
  assert.doesNotMatch(idle, /aria-label="Parar geração da resposta"/);
});
