import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  EMBED_CLOSE_MESSAGE,
  notifyHostClose,
  readEmbedMode,
} from '../src/embed/embed-mode.ts';

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  style: Record<string, string> = {};
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  listeners = new Map<string, Listener[]>();
  parentNode: FakeElement | null = null;
  contentWindow: { focus: () => void } | null = null;
  id = '';
  title = '';
  src = '';
  type = '';
  focused = false;
  tagName: string;

  constructor(tagName: string) {
    this.tagName = tagName;
    if (tagName === 'iframe') {
      this.contentWindow = { focus: () => undefined };
    }
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatch(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  focus(): void {
    this.focused = true;
  }

  remove(): void {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(
      (child) => child !== this,
    );
    this.parentNode = null;
  }
}

async function loadEmbed(
  attributes: Record<string, string> = {},
  mobile = false,
) {
  const script = new FakeElement('script');
  script.src = 'https://chat.example.test/embed.js';
  for (const [name, value] of Object.entries(attributes)) {
    script.setAttribute(`data-${name}`, value);
  }

  const body = new FakeElement('body');
  const elements: FakeElement[] = [];
  const windowListeners = new Map<string, Listener[]>();
  const isConnected = (element: FakeElement): boolean => {
    let current: FakeElement | null = element;
    while (current) {
      if (current === body) return true;
      current = current.parentNode;
    }
    return false;
  };
  const document = {
    currentScript: script,
    body,
    createElement: (tag: string) => {
      const element = new FakeElement(tag);
      elements.push(element);
      return element;
    },
    createElementNS: (_namespace: string, tag: string) => {
      const element = new FakeElement(tag);
      elements.push(element);
      return element;
    },
    getElementById: (id: string) =>
      elements.find((element) => element.id === id && isConnected(element)) ??
      null,
    querySelector: () => null,
    addEventListener: () => undefined,
  };
  const window = {
    location: { href: 'https://host.example.test/pagina' },
    matchMedia: () => ({
      matches: mobile,
      addEventListener: () => undefined,
    }),
    addEventListener: (type: string, listener: Listener) => {
      const list = windowListeners.get(type) ?? [];
      list.push(listener);
      windowListeners.set(type, list);
    },
  };

  const code = await readFile(
    new URL('../public/embed.js', import.meta.url),
    'utf8',
  );
  runInNewContext(code, {
    document,
    window,
    URL,
    URLSearchParams,
    console,
  });

  return {
    document,
    windowListeners,
    button: document.getElementById('omnia-embed-button'),
    frame: () => document.getElementById('omnia-embed-frame'),
  };
}

describe('embed mode', () => {
  it('detecta embed=1 e tema válido', () => {
    assert.deepEqual(readEmbedMode('?embed=1&theme=dark'), {
      enabled: true,
      theme: 'dark',
    });
    assert.deepEqual(readEmbedMode('?embed=1&theme=light'), {
      enabled: true,
      theme: 'light',
    });
  });

  it('mantém modo normal sem embed e ignora tema inválido', () => {
    assert.deepEqual(readEmbedMode(''), { enabled: false, theme: null });
    assert.deepEqual(readEmbedMode('?embed=0&theme=blue'), {
      enabled: false,
      theme: null,
    });
    assert.deepEqual(readEmbedMode('?embed=1&theme=blue'), {
      enabled: true,
      theme: null,
    });
  });
});

describe('mensagem de fechamento do embed', () => {
  it('avisa a janela hospedeira', () => {
    const calls: Array<{ message: unknown; targetOrigin: string }> = [];
    notifyHostClose({
      postMessage: (message, targetOrigin) => {
        calls.push({ message, targetOrigin });
      },
    });
    assert.deepEqual(calls, [
      { message: EMBED_CLOSE_MESSAGE, targetOrigin: '*' },
    ]);
  });

  it('não tenta avisar quando não há janela hospedeira', () => {
    assert.doesNotThrow(() => notifyHostClose(null));
    assert.doesNotThrow(() => notifyHostClose(undefined));
  });
});

describe('loader embed.js', () => {
  it('injeta o botão e abre o iframe configurado', async () => {
    const { button, frame } = await loadEmbed({
      theme: 'dark',
      label: 'Fale conosco',
      position: 'bottom-left',
    });

    assert.ok(button);
    assert.equal(button.getAttribute('aria-label'), 'Fale conosco');
    assert.equal(button.style.left, 'calc(20px + env(safe-area-inset-left))');
    assert.equal(button.style.right, 'auto');

    button.dispatch('click');

    const iframe = frame();
    assert.ok(iframe);
    assert.equal(iframe.src, 'https://chat.example.test/?embed=1&theme=dark');
    assert.equal(iframe.title, 'Chat Omnia');
    assert.equal(iframe.style.display, 'block');
    assert.equal(button.style.display, 'none');
    assert.equal(iframe.style.left, 'calc(20px + env(safe-area-inset-left))');
  });

  it('fecha o iframe ao receber a mensagem do app e permite reabrir', async () => {
    const { button, frame, windowListeners } = await loadEmbed();
    assert.ok(button);
    button.dispatch('click');
    const iframe = frame();
    assert.ok(iframe);

    const hostListener = windowListeners.get('message')?.[0];
    assert.ok(hostListener);

    hostListener({ source: {}, data: { type: 'omnia:close' } });
    assert.ok(frame());

    hostListener({
      source: iframe.contentWindow,
      data: { type: 'omnia:close' },
    });
    assert.equal(frame(), null);
    assert.equal(button.style.display, 'inline-flex');
    assert.equal(button.focused, true);

    button.dispatch('click');
    assert.ok(frame());
  });

  it('usa iframe em tela cheia no mobile', async () => {
    const { button, frame } = await loadEmbed({}, true);
    assert.ok(button);
    button.dispatch('click');
    const iframe = frame();
    assert.ok(iframe);
    assert.equal(iframe.style.height, '100dvh');
    assert.equal(iframe.style.borderRadius, '0');
  });
});
