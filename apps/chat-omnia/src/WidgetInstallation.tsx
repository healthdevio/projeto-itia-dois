import { useState, useEffect } from 'react';
import { Copy, MessageCircle, Check } from 'lucide-react';
import { widgetRequest } from './embed/credential';
import './widget-installation.css';
import { snippet, type Installation } from './embed/installation';
import { readPublicAgentConfig } from '../../packages/sdk/src/agent-config';

export default function WidgetInstallation({ id }: { id: string }) {
  const [item, setItem] = useState<Installation>();
  const [error, setError] = useState('');

  const [theme, setTheme] = useState('auto'),
    [position, setPosition] = useState('bottom-right');
  const [title, setTitle] = useState('Chat Omnia'),
    [label, setLabel] = useState('Abrir chat Omnia');
  const [notice, setNotice] = useState(''),
    [assets, setAssets] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void widgetRequest(
      '/api/widget/installation',
      { signal: AbortSignal.timeout(10000) },
      fetch,
    )
      .then(async (response) => {
        if (!response.ok)
          throw Error(
            'Não foi possível consultar o agente. Confira a publicação e a permissão de instalação.',
          );
        return (await response.json()) as Installation;
      })
      .then((data) => {
        if (!live) return;
        if (data.id !== id)
          throw Error('O agente não pertence ao sistema selecionado.');
        setItem(data);
        const config = readPublicAgentConfig(data.config, data.name);
        setTitle(config.widgetTitle);
        if (config.theme !== 'auto') setTheme(config.theme);
      })
      .catch((e) => {
        if (live)
          setError(
            e instanceof Error ? e.message : 'Falha ao consultar o agente.',
          );
      });
    return () => {
      live = false;
    };
  }, [id]);
  if (!item) return <p role="status">{error || 'Consultando instalação…'}</p>;
  const site = item.origins[0] ?? '';
  const code = snippet(item, site, location.origin, {
    theme,
    position,
    title,
    label,
  });
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setNotice('Código copiado.');
    } catch {
      setNotice('Selecione o código e copie com Ctrl+C ou ⌘C.');
    }
  }
  async function inspect() {
    setAssets(
      await Promise.all(
        ['embed.js', 'embed-widget.css'].map(async (file) => {
          try {
            const res = await fetch('/' + file, {
              cache: 'no-store',
              redirect: 'error',
              signal: AbortSignal.timeout(6000),
            });
            const mime = res.headers.get('content-type') ?? '';
            if (
              res.ok &&
              mime.includes(file.endsWith('js') ? 'javascript' : 'css') &&
              (await res.text()).trim()
            )
              return file + ' disponível no Omnia';
          } catch {
            /* A origem pode estar indisponível. */
          }
          return 'Não foi possível carregar ' + file;
        }),
      ),
    );
  }
  return (
    <article className="widget-install" onChange={() => setNotice('')}>
      <h2>Instalação do widget</h2>
      <strong>{item.name}</strong> · {item.hostName} ·{' '}
      {item.active ? 'Ativo' : 'Desativado'}
      <p>Identificador público {item.id}</p>
      <p>
        {item.published
          ? 'Publicação ativa'
          : item.requiresPublication
            ? 'Publique uma versão do conhecimento antes de instalar.'
            : 'Base privada opcional sem publicação.'}
      </p>
      {!item.origins.length ? (
        <p role="alert">Cadastre uma origem HTTPS no Registry deste sistema.</p>
      ) : (
        <>
          <p>
            Origem autorizada <strong>{site}</strong>
          </p>
          <p>
            Para usar outro domínio, autorize a origem no Registry e no emissor.
            Abra o gerador pelo novo domínio.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              Posição
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value)}
              >
                <option value="bottom-right">Inferior direita</option>
                <option value="bottom-left">Inferior esquerda</option>
              </select>
            </label>
            <label>
              Tema
              <select
                aria-label="Tema"
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
              >
                <option value="auto">Do navegador</option>
                <option value="light">Claro</option>
                <option value="dark">Escuro</option>
              </select>
            </label>
            <label>
              Título do iframe
              <input
                value={title}
                maxLength={80}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Nome acessível do botão
              <input
                value={label}
                maxLength={80}
                onChange={(e) => setLabel(e.target.value)}
              />
            </label>
          </div>
          <div
            className="widget-preview"
            data-theme={theme}
            style={{
              justifyContent: position === 'bottom-left' ? 'start' : 'end',
            }}
          >
            <MessageCircle aria-label={label} size={38} />
            <span>Prévia · {title}</span>
          </div>
          {code ? (
            <>
              <h3>1. Configure a autenticação no servidor</h3>
              <p>
                Valide a sessão e a origem em cada POST para{' '}
                <code>/api/omnia/widget-token/{id}</code>. Retorne JSON com o
                campo token contendo uma credencial v2 nova, assinada com
                agentId. Nunca coloque a chave no site.
              </p>
              <h3>2. Cole antes de fechar o body do site HTTPS</h3>
              <textarea
                aria-label="Código de instalação"
                readOnly
                rows={11}
                value={code}
                onFocus={(e) => e.target.select()}
              />
              <button
                type="button"
                className="primary"
                onClick={() => void copy()}
              >
                {notice === 'Código copiado.' ? (
                  <Check size={16} />
                ) : (
                  <Copy size={16} />
                )}
                Copiar código
              </button>{' '}
              <span role="status">{notice}</span>
              <p>
                Na CSP do site, permita {location.origin} em script-src,
                style-src e frame-src. Permita o próprio site em connect-src.
              </p>
              <p>
                Para atualizar, substitua o trecho. Chame Omnia.destroy() ao
                sair e remova o script para desinstalar.
              </p>
            </>
          ) : (
            <p role="alert">
              Instalação indisponível. Confira HTTPS, agente, publicação e
              campos obrigatórios.
            </p>
          )}
        </>
      )}
      <h3>3. Confira a instalação</h3>
      <p>
        Configuração do agente verificada. Teste o widget no site autorizado e
        envie uma mensagem. Iframe, credencial do widget, REST e SSE ainda não
        verificados neste gerador.
      </p>
      <button type="button" onClick={() => void inspect()}>
        Testar arquivos
      </button>
      <ul role="status">
        {assets.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <details>
        <summary>Como identificar falhas no site</summary>
        <p>
          Consulte Omnia.diagnostics() no console do site. Se Omnia não existir,
          confira a URL do script e a CSP. Se o iframe não responder, confira
          frame-src e frame-ancestors. Em caso de credencial rejeitada, entre
          novamente e confira agente, domínio e sessão no servidor.
        </p>
      </details>
    </article>
  );
}
