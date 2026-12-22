import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import {
  parentOrigin,
  widgetScope,
  widgetRequest,
  reportWidget,
} from './embed/credential';
import WidgetInstallation from './WidgetInstallation';
import Admin from './Admin';
import App from './App';
import { readWidgetSessionConfig } from './agentConfig';
import type { PublicAgentConfig } from '../../packages/sdk/src/agent-config';

import './index.css';

const root = createRoot(document.getElementById('root')!);
async function start() {
  const origin = parentOrigin();
  if (origin) window.parent.postMessage({ type: 'omnia:ready' }, origin);
  if (location.pathname === '/admin') {
    root.render(
      <StrictMode>
        <Admin />
      </StrictMode>,
    );
    return;
  }
  const scope = widgetScope();
  if (location.pathname === '/instalar') {
    if (!scope) throw Error('Abra o gerador pelo sistema autorizado.');
    root.render(<WidgetInstallation id={scope.agent} />);
    return;
  }
  let initialAgentConfig: PublicAgentConfig | undefined;
  if (scope) {
    const response = await widgetRequest(
      '/api/widget/session',
      { signal: AbortSignal.timeout(10000) },
      fetch,
    );
    const session = response.ok ? await response.json() : undefined;
    if (!response.ok || session?.agentId !== scope.agent)
      throw Error('O agente selecionado está indisponível.');
    initialAgentConfig = readWidgetSessionConfig(session);
    reportWidget('agent', 'ok');
    reportWidget('token', 'ok');
  }
  root.render(
    <StrictMode>
      <App initialAgentConfig={initialAgentConfig} />
    </StrictMode>,
  );
}
void start().catch((error) =>
  root.render(
    <main role="alert" className="p-6">
      <p>
        {error instanceof Error
          ? error.message
          : 'Não foi possível abrir o widget.'}
      </p>
      <button onClick={() => location.reload()}>Tentar novamente</button>{' '}
      <button
        onClick={() => {
          const origin = parentOrigin();
          if (origin)
            window.parent.postMessage({ type: 'omnia:close' }, origin);
        }}
      >
        Fechar
      </button>
    </main>,
  ),
);
