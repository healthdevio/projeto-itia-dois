import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { parentOrigin } from './embed/credential';
import Admin from './Admin';
import App from './App';

import './index.css';

const origin = parentOrigin();
if (origin) window.parent.postMessage({ type: 'omnia:ready' }, origin);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {window.location.pathname === '/admin' ? <Admin /> : <App />}
  </StrictMode>,
);
