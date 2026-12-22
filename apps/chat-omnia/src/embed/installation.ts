export interface Installation {
  id: string;
  name: string;
  hostName: string;
  origins: string[];
  system: string;
  active: boolean;
  published: boolean;
  requiresPublication: boolean;
  /** Configuração pública allowlisted do agente, quando disponível. */
  config?: unknown;
}
export interface Appearance {
  theme: string;
  position: string;
  title: string;
  label: string;
}
function secure(value: string) {
  try {
    return new URL(value).origin === value && value.startsWith('https://');
  } catch {
    return false;
  }
}
function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
export function snippet(
  item: Installation,
  site: string,
  chat: string,
  options: Appearance,
) {
  if (
    !item.active ||
    (!item.published && item.requiresPublication) ||
    !item.origins.includes(site) ||
    !secure(site) ||
    !secure(chat) ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(item.system) ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(item.id)
  )
    return '';
  if (
    !['light', 'dark', 'auto'].includes(options.theme) ||
    !['bottom-left', 'bottom-right'].includes(options.position) ||
    [options.label, options.title].some(
      (v) => !v.trim() || v.length > 80 || /\p{Cc}/u.test(v),
    )
  )
    return '';
  const attributes = {
    src: chat + '/embed.js',
    'data-auth': 'host',
    'data-system-id': item.system,
    'data-agent-id': item.id,
    'data-host-origin': site,
    'data-position': options.position,
    ...(options.theme === 'auto' ? {} : { 'data-theme': options.theme }),
    'data-title': options.title,
    'data-label': options.label,
  };
  return (
    '<script\n' +
    Object.entries(attributes)
      .map(([key, value]) => '  ' + key + '="' + escape(value) + '"')
      .join('\n') +
    '\n  defer></script>'
  );
}
