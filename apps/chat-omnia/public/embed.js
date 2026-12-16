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

  var source = option('src', '');
  var renderUrl;
  try {
    renderUrl = source ? new URL(source, scriptUrl) : new URL('./', scriptUrl);
  } catch (error) {
    return;
  }
  renderUrl.searchParams.set('embed', '1');

  var theme = option('theme', '');
  if (theme === 'light' || theme === 'dark') {
    renderUrl.searchParams.set('theme', theme);
  }

  var position =
    option('position', 'bottom-right') === 'bottom-left'
      ? 'bottom-left'
      : 'bottom-right';
  var label = option('label', 'Abrir chat Omnia');
  var title = option('title', 'Chat Omnia');

  var frame = null;
  var button = null;

  var mobileQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 640px)')
      : null;

  function isMobile() {
    return Boolean(mobileQuery && mobileQuery.matches);
  }

  function createIcon() {
    var namespace = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(namespace, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');

    var path = document.createElementNS(namespace, 'path');
    path.setAttribute('d', 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z');
    svg.appendChild(path);
    return svg;
  }

  function createButton() {
    button = document.createElement('button');
    button.id = 'omnia-embed-button';
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-haspopup', 'dialog');
    button.appendChild(createIcon());

    Object.assign(button.style, {
      position: 'fixed',
      bottom: 'calc(20px + env(safe-area-inset-bottom))',
      left:
        position === 'bottom-left'
          ? 'calc(20px + env(safe-area-inset-left))'
          : 'auto',
      right:
        position === 'bottom-right'
          ? 'calc(20px + env(safe-area-inset-right))'
          : 'auto',
      zIndex: '2147483000',
      width: '56px',
      height: '56px',
      padding: '0',
      border: '0',
      borderRadius: '9999px',
      background: '#171717',
      color: '#ffffff',
      cursor: 'pointer',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      boxShadow: '0 10px 30px rgba(0, 0, 0, 0.25)',
    });

    button.addEventListener('click', openWidget);
    document.body.appendChild(button);
  }

  function styleFrame() {
    if (!frame) return;

    if (isMobile()) {
      Object.assign(frame.style, {
        top: '0',
        right: '0',
        bottom: '0',
        left: '0',
        width: '100%',
        height: '100dvh',
        borderRadius: '0',
        boxShadow: 'none',
      });
      return;
    }

    Object.assign(frame.style, {
      top: 'auto',
      bottom: 'calc(20px + env(safe-area-inset-bottom))',
      left:
        position === 'bottom-left'
          ? 'calc(20px + env(safe-area-inset-left))'
          : 'auto',
      right:
        position === 'bottom-right'
          ? 'calc(20px + env(safe-area-inset-right))'
          : 'auto',
      width: 'min(400px, calc(100vw - 32px))',
      height: 'min(620px, calc(100dvh - 40px))',
      borderRadius: '12px',
      boxShadow: '0 20px 60px rgba(0, 0, 0, 0.25)',
    });
  }

  function createFrame() {
    frame = document.createElement('iframe');
    frame.id = 'omnia-embed-frame';
    frame.title = title;
    frame.src = renderUrl.toString();
    frame.setAttribute('allow', 'clipboard-write');

    Object.assign(frame.style, {
      position: 'fixed',
      zIndex: '2147483001',
      border: '0',
      display: 'block',
      background: '#ffffff',
    });

    frame.addEventListener('load', function () {
      if (frame && frame.contentWindow) {
        try {
          frame.contentWindow.focus();
        } catch (error) {
          // Ignora restrição de foco do navegador.
        }
      }
    });

    styleFrame();
    document.body.appendChild(frame);
  }

  function openWidget() {
    if (!frame) createFrame();
    styleFrame();
    frame.style.display = 'block';
    if (button) button.style.display = 'none';
    if (frame.contentWindow) {
      try {
        frame.contentWindow.focus();
      } catch (error) {
        // Ignora restrição de foco do navegador.
      }
    }
  }

  function closeWidget() {
    if (!frame) return;
    frame.remove();
    frame = null;
    if (button) {
      button.style.display = 'inline-flex';
      button.focus();
    }
  }

  function handleMessage(event) {
    if (!frame || event.source !== frame.contentWindow) return;
    var data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'omnia:close') {
      return;
    }
    closeWidget();
  }

  function init() {
    if (!document.body) return;
    if (document.getElementById('omnia-embed-button')) return;
    createButton();
    window.addEventListener('message', handleMessage);
    if (mobileQuery) {
      if (typeof mobileQuery.addEventListener === 'function') {
        mobileQuery.addEventListener('change', styleFrame);
      } else if (typeof mobileQuery.addListener === 'function') {
        mobileQuery.addListener(styleFrame);
      }
    }
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  }
})();
