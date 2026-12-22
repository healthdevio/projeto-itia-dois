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
  href = '';
  rel = '';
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
    location: {
      origin: 'https://host.example.test',
      protocol: 'https:',
      pathname: '/pagina',
      href: 'https://host.example.test/pagina',
    },
    matchMedia: (query: string) => ({
      matches: query === '(max-width: 767px)' ? mobile : false,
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
    setTimeout,
    clearTimeout,
  });

  return {
    document,
    windowListeners,
    window,
    button: document.getElementById('omnia-embed-button'),
    frame: () => document.getElementById('omnia-embed-frame'),
    styles: () => document.getElementById('omnia-embed-styles'),
  };
}

describe('embed mode', () => {
  it('detecta embed=1, tema válido e layout desktop', () => {
    assert.deepEqual(readEmbedMode('?embed=1&theme=dark'), {
      enabled: true,
      theme: 'dark',
      desktopLayout: false,
    });
    assert.deepEqual(readEmbedMode('?embed=1&theme=light&layout=desktop'), {
      enabled: true,
      theme: 'light',
      desktopLayout: true,
    });
  });

  it('mantém modo normal sem embed e ignora tema inválido', () => {
    assert.deepEqual(readEmbedMode(''), {
      enabled: false,
      theme: null,
      desktopLayout: false,
    });
    assert.deepEqual(readEmbedMode('?embed=0&theme=blue'), {
      enabled: false,
      theme: null,
      desktopLayout: false,
    });
    assert.deepEqual(readEmbedMode('?embed=1&theme=blue'), {
      enabled: true,
      theme: null,
      desktopLayout: false,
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
  it('encaminha somente data-title explícito e válido para o widget', async () => {
    const withTitle = await loadEmbed({ title: '  Comercial  ' });
    withTitle.button?.dispatch('click');
    assert.match(withTitle.frame()?.src ?? '', /[?&]title=Comercial(?:&|$)/);

    const withoutTitle = await loadEmbed();
    withoutTitle.button?.dispatch('click');
    assert.doesNotMatch(withoutTitle.frame()?.src ?? '', /[?&]title=/);

    const invalidTitle = await loadEmbed({ title: 'x'.repeat(81) });
    invalidTitle.button?.dispatch('click');
    assert.doesNotMatch(invalidTitle.frame()?.src ?? '', /[?&]title=/);
  });

  it('injeta o CSS compartilhado, o botão e o iframe configurado', async () => {
    const { button, frame, styles } = await loadEmbed({
      theme: 'dark',
      label: 'Fale conosco',
      position: 'bottom-left',
    });

    const link = styles();
    assert.ok(link);
    assert.equal(link.rel, 'stylesheet');
    assert.equal(link.href, 'https://chat.example.test/embed-widget.css');

    assert.ok(button);
    assert.equal(
      button.getAttribute('class'),
      'omnia-widget-launcher omnia-widget-theme-dark',
    );
    assert.equal(button.getAttribute('data-omnia-position'), 'bottom-left');
    assert.equal(button.getAttribute('data-omnia-open'), 'false');
    assert.equal(button.getAttribute('aria-label'), 'Fale conosco');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(button.getAttribute('aria-controls'), 'omnia-embed-frame');
    assert.equal(button.style.zIndex, '2147483000');
    assert.equal(button.children.length, 2);
    assert.equal(button.children[0]?.getAttribute('data-omnia-icon'), 'chat');
    assert.equal(button.children[1]?.getAttribute('data-omnia-icon'), 'close');

    button.dispatch('click');

    const iframe = frame();
    assert.ok(iframe);
    assert.equal(
      iframe.src,
      'https://chat.example.test/?embed=1&theme=dark&layout=desktop',
    );
    assert.equal(iframe.title, 'Chat Omnia');
    assert.equal(
      iframe.getAttribute('class'),
      'omnia-widget-panel omnia-widget-theme-dark',
    );
    assert.equal(iframe.getAttribute('data-omnia-position'), 'bottom-left');
    assert.equal(iframe.style.zIndex, '2147483001');
    assert.equal(button.getAttribute('data-omnia-open'), 'true');
    assert.equal(button.getAttribute('aria-expanded'), 'true');
    assert.equal(button.getAttribute('aria-label'), 'Fechar chat Omnia');
  });

  it('usa a paleta clara e posição à direita por padrão no desktop', async () => {
    const { button, frame } = await loadEmbed();
    assert.ok(button);
    assert.equal(
      button.getAttribute('class'),
      'omnia-widget-launcher omnia-widget-theme-light',
    );
    assert.equal(button.getAttribute('data-omnia-position'), 'bottom-right');

    button.dispatch('click');
    const iframe = frame();
    assert.ok(iframe);
    assert.equal(
      iframe.getAttribute('class'),
      'omnia-widget-panel omnia-widget-theme-light',
    );
    assert.equal(iframe.getAttribute('data-omnia-position'), 'bottom-right');
    assert.equal(
      iframe.src,
      'https://chat.example.test/?embed=1&layout=desktop',
    );
  });

  it('mantém o visual do widget no CSS compartilhado', async () => {
    const css = await readFile(
      new URL('../public/embed-widget.css', import.meta.url),
      'utf8',
    );

    for (const token of [
      '--omnia-widget-surface',
      '#2563eb',
      '#141416',
      '#323237',
      'border: 1px solid rgba(29, 78, 216, 0.4)',
      '.omnia-widget-launcher',
      'width: 3rem',
      'height: 3rem',
      'border-radius: 9999px',
      'border-radius: 0.625rem',
      '@media (max-width: 767px)',
      '@media (min-width: 768px)',
      'width: min(380px, calc(100vw - 2rem))',
      'height: min(500px, calc(100dvh - 6rem - env(safe-area-inset-bottom)))',
      '.omnia-widget-panel--expanded',
    ]) {
      assert.ok(css.includes(token), `CSS sem ${token}`);
    }
    assert.doesNotMatch(css, /gradient/);
    assert.doesNotMatch(css, /omnia-widget-header/);
  });

  it('mantém o cookie de sessão utilizável no iframe de outra origem', async () => {
    const nginx = await readFile(
      new URL('../../docker/nginx.conf', import.meta.url),
      'utf8',
    );
    assert.match(
      nginx,
      /proxy_cookie_flags\s+omnia_sid\s+samesite=none\s+secure;/,
    );
  });

  it('valida o layout do app e as cores compartilhadas com o embed', async () => {
    const read = (relative: string) =>
      readFile(new URL(relative, import.meta.url), 'utf8');
    const [button, miniChat, expandedChat, header, indexCss, indexHtml, css] =
      await Promise.all([
        read('../src/interface/chat/FloatingChatButton.tsx'),
        read('../src/interface/chat/MiniChat.tsx'),
        read('../src/interface/chat/ExpandedChat.tsx'),
        read('../src/interface/components/ChatHeader.tsx'),
        read('../src/index.css'),
        read('../index.html'),
        read('../public/embed-widget.css'),
      ]);

    assert.match(button, /bg-widget-surface/);
    assert.match(button, /border-widget-foreground\/20/);
    assert.match(button, /size-12/);
    assert.match(button, /hidden md:inline-flex/);
    assert.doesNotMatch(button, /gradient/);
    assert.match(
      header,
      /<header className="[^"]*border-border bg-background text-foreground/,
    );
    assert.doesNotMatch(header, /gradient/);

    // O app expandido ocupa a área disponível. A moldura do iframe tem limites próprios.
    assert.match(miniChat, /md:w-\[min\(440px,calc\(100vw-2rem\)\)\]/);
    assert.match(miniChat, /md:h-\[min\(540px,calc\(100dvh-6rem/);
    assert.match(expandedChat, /fixed inset-0/);
    assert.doesNotMatch(expandedChat, /md:(?:max-h|w)-\[/);

    assert.doesNotMatch(indexCss, /--widget-gradient/);
    assert.match(indexCss, /--color-widget-surface: var\(--widget-surface\)/);

    // A casca externa acompanha os tokens do app nos temas claro e escuro.
    const lightBlock = indexCss.slice(
      indexCss.indexOf(':root {'),
      indexCss.indexOf('.dark {'),
    );
    const darkBlock = indexCss.slice(
      indexCss.indexOf('.dark {'),
      indexCss.indexOf('@layer base'),
    );
    const cssVar = (block: string, name: string) =>
      block.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]?.trim();
    for (const [theme, block] of [
      ['light', lightBlock],
      ['dark', darkBlock],
    ] as const) {
      const embedBlock = css
        .split('.omnia-widget-theme-' + theme + ' {')[1]
        ?.split('}')[0];
      assert.ok(embedBlock);
      for (const token of ['surface', 'background', 'border', 'ring']) {
        const appToken =
          token === 'surface' ? '--widget-surface' : '--' + token;
        const value = cssVar(block, appToken);
        assert.ok(value);
        assert.equal(cssVar(embedBlock, '--omnia-widget-' + token), value);
      }
    }

    // O fork embed só adiciona overrides de layout em index.css.
    assert.match(indexCss, /\[data-embed-layout='desktop'\]/);
    assert.match(indexCss, /\[class\*='xl:hidden'\]/);
    assert.match(indexCss, /\[class\*='xl:flex-row'\]/);
    assert.match(indexCss, /aria-label='Sugestões'/);
    assert.doesNotMatch(indexCss, /omnia-widget-launcher/);

    // O CSS da casca externa não é carregado pelo app.
    assert.doesNotMatch(indexHtml, /embed-widget\.css/);
  });

  it('fecha o iframe ao receber a mensagem do app e permite reabrir', async () => {
    const { button, frame, windowListeners } = await loadEmbed();
    assert.ok(button);
    button.dispatch('click');
    const iframe = frame();
    assert.ok(iframe);

    const hostListener = windowListeners.get('message')?.[0];
    assert.ok(hostListener);

    hostListener({
      source: iframe.contentWindow,
      origin: 'https://untrusted.test',
      data: { type: 'omnia:close' },
    });
    hostListener({ source: {}, data: { type: 'omnia:close' } });
    assert.ok(frame());

    hostListener({
      source: iframe.contentWindow,
      origin: 'https://chat.example.test',
      data: { type: 'omnia:close' },
    });
    assert.equal(frame(), null);
    assert.equal(button.getAttribute('data-omnia-open'), 'false');
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(button.getAttribute('aria-label'), 'Abrir chat Omnia');
    assert.equal(button.focused, true);

    button.dispatch('click');
    assert.ok(frame());
  });

  it('expande e restaura o painel externo conforme o app', async () => {
    const { button, frame, windowListeners } = await loadEmbed();
    assert.ok(button);
    button.dispatch('click');
    const iframe = frame();
    assert.ok(iframe);
    const hostListener = windowListeners.get('message')?.[0];
    assert.ok(hostListener);

    hostListener({
      source: iframe.contentWindow,
      origin: 'https://chat.example.test',
      data: { type: 'omnia:embed-expanded', expanded: true },
    });
    assert.match(
      iframe.getAttribute('class') ?? '',
      /omnia-widget-panel--expanded/,
    );

    hostListener({
      source: iframe.contentWindow,
      origin: 'https://chat.example.test',
      data: { type: 'omnia:embed-expanded', expanded: false },
    });
    assert.doesNotMatch(
      iframe.getAttribute('class') ?? '',
      /omnia-widget-panel--expanded/,
    );

    hostListener({
      source: iframe.contentWindow,
      origin: 'https://chat.example.test',
      data: { type: 'omnia:close' },
    });
    button.dispatch('click');
    const reopened = frame();
    assert.ok(reopened);
    assert.doesNotMatch(
      reopened.getAttribute('class') ?? '',
      /omnia-widget-panel--expanded/,
    );
  });

  it('no mobile abre o iframe sem layout desktop', async () => {
    const { button, frame } = await loadEmbed({ theme: 'dark' }, true);
    assert.ok(button);
    assert.equal(button.getAttribute('data-omnia-open'), 'false');
    button.dispatch('click');
    const iframe = frame();
    assert.ok(iframe);
    assert.equal(iframe.src, 'https://chat.example.test/?embed=1&theme=dark');
    assert.equal(
      iframe.getAttribute('class'),
      'omnia-widget-panel omnia-widget-theme-dark',
    );
    assert.equal(button.getAttribute('data-omnia-open'), 'true');
  });
});

it('envia o token do tenant somente no fragmento do iframe', async () => {
  const widget = await loadEmbed({ 'tenant-token': 'loja.user.exp.sig' });
  widget.button!.dispatch('click');
  const url = new URL(widget.frame()!.src);
  assert.equal(url.hash, '#omniaTenant=loja.user.exp.sig');
  assert.equal(url.search.includes('loja'), false);
});
it('rejeita origem, agente e janela incorretos e mantém segredos fora da URL', async () => {
  const id = 'ea4cfcf3-1242-4517-9167-638965cbd521';
  const attrs = {
    'agent-id': id,
    'system-id': 'portal',
    auth: 'host',
    'host-origin': 'https://host.example.test',
  };
  await assert.rejects(
    loadEmbed({ ...attrs, 'host-origin': 'https://wrong.example' }),
  );
  await assert.rejects(loadEmbed({ ...attrs, 'tenant-token': 'legacy' }));
  await assert.rejects(loadEmbed({ ...attrs, src: 'https://other.example' }));
  const widget = await loadEmbed(attrs);
  const api = (
    widget.window as unknown as {
      Omnia: { init(o: object): void; open(): void; close(): void };
    }
  ).Omnia;
  let calls = 0;
  const provider = async () => {
    calls++;
    return 'sensitive';
  };
  assert.throws(() =>
    api.init({ agentId: 'other', systemId: 'portal', tokenProvider: provider }),
  );
  api.init({ agentId: id, systemId: 'portal', tokenProvider: provider });
  api.open();
  const frame = widget.frame()!;
  assert.equal(new URL(frame.src).searchParams.get('agentId'), id);
  assert.doesNotMatch(frame.src, /sensitive|token|#/);
  const receive = widget.windowListeners.get('message')![0];
  const data = { type: 'omnia:request', id };
  receive({ origin: 'https://chat.example.test', source: {}, data });
  receive({ origin: 'https://evil.test', source: frame.contentWindow, data });
  assert.equal(calls, 0);
  receive({
    origin: 'https://chat.example.test',
    source: frame.contentWindow,
    data,
  });
  assert.equal(calls, 1);
  api.close();
});
