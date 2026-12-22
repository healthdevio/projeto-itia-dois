(function () {
  'use strict';

  var script =
    document.currentScript || document.querySelector('script[src*="embed.js"]');
  if (!script || !script.src) return;

  var scriptUrl;
  try {
    scriptUrl = new URL(script.src, window.location.href);
  } catch (error) {
    return;
  }

  function option(name, fallback) {
    var value = script.getAttribute('data-' + name);
    return value === null || value === '' ? fallback : value;
  }

  if (document.getElementById('omnia-embed-button'))
    throw Error('Já existe um widget Omnia nesta página.');
  var agent = option('agent-id', '');
  var expectedOrigin = option('host-origin', '');
  var automatic = option('auth', '') === 'host';
  var diagnostic = {
    script: 'ok',
    css: 'unchecked',
    iframe: 'unchecked',
    origin: 'unchecked',
    token: 'unchecked',
    agent: 'unchecked',
    api: 'unchecked',
    rest: 'unchecked',
    sse: 'unchecked',
  };
  var frameTimer;
  function report(step, state) {
    if (!Object.hasOwn(diagnostic, step)) return;
    diagnostic[step] = state;
    emit('diagnostic', { step, state });
  }
  var source = option('src', '');
  var renderUrl;
  try {
    renderUrl = source ? new URL(source, scriptUrl) : new URL('./', scriptUrl);
  } catch (error) {
    return;
  }
  renderUrl.searchParams.set('embed', '1');

  // Keep the bearer token out of HTTP URLs and referrers.
  var tenantToken = option('tenant-token', '');
  if (tenantToken) {
    renderUrl.hash = 'omniaTenant=' + encodeURIComponent(tenantToken);
  }

  var themeOption = option('theme', '');
  var theme =
    themeOption === 'light' || themeOption === 'dark' ? themeOption : null;
  if (theme) {
    renderUrl.searchParams.set('theme', theme);
  }

  // Só envia o título explícito; sem ele o widget usa o título persistido.
  var explicitTitle = script.getAttribute('data-title');
  if (explicitTitle !== null) {
    var normalizedTitle = explicitTitle.trim();
    if (
      normalizedTitle &&
      normalizedTitle.length <= 80 &&
      !/[\u0000-\u001f\u007f]/.test(normalizedTitle)
    ) {
      renderUrl.searchParams.set('title', normalizedTitle);
    }
  }

  var position =
    option('position', 'bottom-right') === 'bottom-left'
      ? 'bottom-left'
      : 'bottom-right';
  var label = option('label', 'Abrir chat Omnia');
  var title = option('title', 'Chat Omnia');

  var BUTTON_ID = 'omnia-embed-button';
  var FRAME_ID = 'omnia-embed-frame';
  var STYLE_LINK_ID = 'omnia-embed-styles';

  function prefersDark() {
    return Boolean(
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
    );
  }

  function isMobile() {
    return Boolean(
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 767px)').matches,
    );
  }

  var widgetTheme = theme || (prefersDark() ? 'dark' : 'light');

  var frame = null;
  var button = null;
  var expanded = false;

  function buildEmbedUrl() {
    var url = new URL(renderUrl.toString());
    if (!isMobile()) {
      url.searchParams.set('layout', 'desktop');
    } else {
      url.searchParams.delete('layout');
    }
    return url.toString();
  }

  function createIcon(kind) {
    var namespace = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-omnia-icon', kind);

    if (kind === 'close') {
      var first = document.createElementNS(namespace, 'path');
      first.setAttribute('d', 'M18 6 6 18');
      svg.appendChild(first);
      var second = document.createElementNS(namespace, 'path');
      second.setAttribute('d', 'M6 6l12 12');
      svg.appendChild(second);
    } else {
      var path = document.createElementNS(namespace, 'path');
      path.setAttribute(
        'd',
        'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719',
      );
      svg.appendChild(path);
    }
    return svg;
  }

  function injectWidgetStyles() {
    var previousStyles = document.getElementById(STYLE_LINK_ID);
    if (previousStyles) {
      if (previousStyles.sheet) report('css', 'ok');
      return;
    }
    var link = document.createElement('link');
    link.id = STYLE_LINK_ID;
    link.rel = 'stylesheet';
    link.href = new URL('./embed-widget.css', scriptUrl).toString();
    link.addEventListener('load', function () {
      report('css', 'ok');
    });
    link.addEventListener('error', function () {
      report('css', 'error');
    });
    (document.head || document.body).appendChild(link);
  }

  function setButtonState(isOpen) {
    if (!button) return;
    button.setAttribute('data-omnia-open', isOpen ? 'true' : 'false');
    button.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    button.setAttribute('aria-label', isOpen ? 'Fechar chat Omnia' : label);
  }

  function createButton() {
    button = document.createElement('button');
    button.id = BUTTON_ID;
    button.type = 'button';
    button.setAttribute(
      'class',
      'omnia-widget-launcher omnia-widget-theme-' + widgetTheme,
    );
    button.setAttribute('data-omnia-position', position);
    button.setAttribute('data-omnia-open', 'false');
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', FRAME_ID);
    button.appendChild(createIcon('chat'));
    button.appendChild(createIcon('close'));
    button.style.zIndex = '2147483000';
    button.addEventListener('click', toggleWidget);
    document.body.appendChild(button);
  }

  function frameClasses() {
    var classes = 'omnia-widget-panel omnia-widget-theme-' + widgetTheme;
    if (expanded) classes += ' omnia-widget-panel--expanded';
    return classes;
  }

  function syncFrameClasses() {
    if (frame) frame.setAttribute('class', frameClasses());
  }

  function createFrame() {
    frame = document.createElement('iframe');
    frame.id = FRAME_ID;
    frame.title = title;
    frame.src = buildEmbedUrl();
    frame.setAttribute('allow', 'clipboard-write');
    frame.setAttribute('class', frameClasses());
    frame.setAttribute('data-omnia-position', position);
    frame.style.zIndex = '2147483001';

    frame.addEventListener('load', function () {
      if (frame && frame.contentWindow) {
        try {
          frame.contentWindow.focus();
        } catch (error) {
          // Ignora restrição de foco do navegador.
        }
      }
    });

    document.body.appendChild(frame);
    if (agent) {
      for (var key of ['iframe', 'agent', 'token', 'api', 'rest', 'sse'])
        report(key, 'unchecked');
      frameTimer = setTimeout(function () {
        if (frame) report('iframe', 'warning');
      }, 8000);
    }
  }

  function focusFrame() {
    if (!frame || !frame.contentWindow) return;
    try {
      frame.contentWindow.focus();
    } catch (error) {
      // Ignora restrição de foco do navegador.
    }
  }

  function openWidget() {
    if ((agent || system) && !provider)
      throw new Error('Call Omnia.init first');
    if (!frame) createFrame();
    setButtonState(true);
    focusFrame();
  }

  function closeWidget() {
    if (!frame) return;
    if (frameTimer) clearTimeout(frameTimer);
    frame.remove();
    frame = null;
    expanded = false;
    setButtonState(false);
    if (button) button.focus();
  }

  function toggleWidget() {
    if (frame) {
      closeWidget();
    } else {
      openWidget();
    }
  }

  var provider = null;
  var context = {};
  var listeners = new Map();
  var system = option('system-id', '');
  function emit(name, value) {
    var callbacks = listeners.get(name);
    if (callbacks)
      callbacks.forEach(function (callback) {
        callback(value);
      });
  }
  function setContext(value) {
    context = {};
    ['page', 'module', 'route'].forEach(function (key) {
      if (
        typeof value?.[key] === 'string' &&
        /^[a-zA-Z0-9_/-]{1,100}$/.test(value[key])
      )
        context[key] = value[key];
    });
    emit('context.updated', { ...context });
  }
  function routeChanged() {
    setContext({ route: window.location.pathname });
  }
  function destroy() {
    closeWidget();
    document.removeEventListener('DOMContentLoaded', init);
    if (button) button.remove();
    button = null;
    provider = null;
    diagnostic.token = 'unchecked';
    diagnostic.agent = 'unchecked';
    diagnostic.iframe = 'unchecked';
    context = {};
    listeners.clear();
    window.removeEventListener('message', handleMessage);
    window.removeEventListener('popstate', routeChanged);
  }
  window.Omnia = {
    init: function (options) {
      if (
        !options ||
        typeof options.tokenProvider !== 'function' ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(options.systemId || '')
      )
        throw new Error('Invalid integration');
      if (options.agentId && agent && agent !== options.agentId)
        throw Error('Agente incompatível.');
      var selected = options.agentId || agent;
      if (selected) {
        if (
          !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(selected) ||
          tenantToken ||
          source ||
          scriptUrl.protocol !== 'https:' ||
          window.location.protocol !== 'https:' ||
          (expectedOrigin && expectedOrigin !== window.location.origin)
        ) {
          report('origin', 'error');
          throw Error('Confira o agente, HTTPS e a origem autorizada.');
        }
        agent = selected;
        renderUrl.searchParams.set('agentId', agent);
        report('origin', 'ok');
      }
      closeWidget();
      if (system && system !== options.systemId)
        throw new Error('System mismatch');
      provider = options.tokenProvider;
      system = options.systemId;
      renderUrl.hash = '';
      renderUrl.searchParams.set('parentOrigin', window.location.origin);
      renderUrl.searchParams.set('system', system);
      init();
      routeChanged();
      window.addEventListener('popstate', routeChanged);
    },
    diagnostics: function () {
      return { ...diagnostic };
    },
    open: openWidget,
    close: closeWidget,
    toggle: toggleWidget,
    destroy: destroy,
    setContext: setContext,
    updateContext: function (v) {
      setContext({ ...context, ...v });
    },
    clearContext: function () {
      setContext({});
    },
    on: function (name, callback) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      var handlers = listeners.get(name);
      handlers.add(callback);
      return function () {
        handlers.delete(callback);
      };
    },
    decide: async function (id, confirmed, submit) {
      try {
        var result = await submit(id, confirmed);
        if (
          result.status === 'completed' &&
          typeof result.resource === 'string'
        )
          emit('action.completed', { resource: result.resource });
        else if (result.status !== 'cancelled')
          throw new Error('Unverified action');
        return result;
      } catch (error) {
        emit('action.failed', {});
        throw error;
      }
    },
  };
  async function sendToken(target, id) {
    var start = Date.now();
    var token = null;
    try {
      token = await provider({ ...context });
    } catch {
      token = null;
    }
    if (frame && frame.contentWindow === target && Date.now() - start < 5000)
      target.postMessage(
        {
          type: 'omnia:credential',
          id: id,
          token: typeof token === 'string' ? token : null,
        },
        renderUrl.origin,
      );
  }
  function handleMessage(event) {
    if (event.origin !== renderUrl.origin) return;

    if (!frame || event.source !== frame.contentWindow) return;
    if (
      !event.data ||
      typeof event.data !== 'object' ||
      Array.isArray(event.data)
    )
      return;
    var data = event.data;
    if (typeof data.type !== 'string') return;
    if (
      provider &&
      data.type === 'omnia:request' &&
      typeof data.id === 'string' &&
      /^[a-f0-9-]{36}$/.test(data.id)
    ) {
      void sendToken(event.source, data.id);
      return;
    }
    if (
      agent &&
      data.type === 'omnia:diagnostic' &&
      ['ok', 'error', 'warning'].includes(data.state) &&
      ['agent', 'token', 'api', 'rest', 'sse'].includes(data.step)
    ) {
      report(data.step, data.state);
      return;
    }
    if (data.type === 'omnia:ready') {
      if (frameTimer) clearTimeout(frameTimer);
      report('iframe', 'ok');
      emit('ready', {});
      return;
    }
    if (data.type === 'omnia:close') {
      closeWidget();
      return;
    }
    if (
      data.type === 'omnia:embed-expanded' &&
      typeof data.expanded === 'boolean'
    ) {
      expanded = Boolean(data.expanded);
      syncFrameClasses();
    }
  }

  function init() {
    if (!document.body || ((agent || system) && !provider)) return;
    if (document.getElementById(BUTTON_ID)) return;
    injectWidgetStyles();
    createButton();
    window.addEventListener('message', handleMessage);
  }

  if (automatic) {
    if (!agent || !system || !expectedOrigin)
      throw Error('Configuração do widget incompleta.');
    window.Omnia.init({
      systemId: system,
      agentId: agent,
      tokenProvider: async function (ctx) {
        var response = await fetch('/api/omnia/widget-token/' + agent, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ page: ctx.page }),
          credentials: 'same-origin',
          mode: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
        });
        if (!response.ok) {
          report('token', 'error');
          throw Error('Sessão do sistema indisponível.');
        }
        return (await response.json()).token;
      },
    });
  }
  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }
})();
