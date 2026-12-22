import { documentChanges, type Doc } from './adminDocuments';
import { useState, useEffect, useCallback } from 'react';
import {
  Files,
  Server,
  Layers,
  Users,
  LayoutDashboard,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { parentOrigin, requestCredential } from './embed/credential';
import { useTheme } from './hooks/useTheme';
import './admin.css';

type Account = {
  dailyLimit: number;
  actor: string;
  role: string;
  hosts: {
    id: string;
    name: string;
    baseId: string;
    integrated: boolean;
    documents: number;
    errors: number;
    published: boolean;
  }[];
  agents: { id: string; hostId: string; name: string }[];
};

type Board = {
  documents: Doc[];
  releases: {
    id: string;
    version: string;
    status: string;
    publishedAt: string | null;
    parent: string | null;
  }[];
  jobs: {
    id: string;
    filename: string;
    stage: string;
    failureMessage: string;
    retry: boolean;
    attempts: number;
    chunkCount: number;
    createdAt: string;
    status: string;
    mimeType: string;
    updatedAt: string;
    releaseId: string;
    publication: string;
  }[];
};
const labels: Record<string, string> = {
  received: 'Recebido',
  queued: 'Na fila',
  processing: 'Processando',
  extracting: 'Extraindo texto',
  embedding: 'Gerando vetores',
  ready: 'Processado',
  failed: 'Falhou',
  discarded: 'Descartado',
  validated: 'Validada',
  published: 'Publicada',
  building: 'Aguardando validação',
};
const sections = [
  'Visão geral',
  'Sistemas',
  'Agentes',
  'Documentos',
  'Publicações',
];
const icons = [LayoutDashboard, Server, Users, Files, Layers];
class SessionError extends Error {}
async function call<T>(
  host: string,
  actor?: string,
  path = '',
  method = 'GET',
  data?: File | string,
  progress?: (n: number) => void,
  replace?: string,
): Promise<T> {
  const origin = parentOrigin();
  if (!origin) throw Error('Abra o painel pelo sistema em que você entrou.');
  const token = await requestCredential(origin).catch(() => {
    throw new SessionError(
      'Sessão indisponível. Entre novamente pelo sistema de origem.',
    );
  });
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, '/api/knowledge/documents' + path);
    x.setRequestHeader('X-Omnia-Tenant-Token', token);
    if (actor) x.setRequestHeader('X-Knowledge-Actor', actor);
    x.timeout = 120000;
    x.ontimeout = () =>
      reject(
        Error('Tempo esgotado. Atualize o painel antes de repetir a operação.'),
      );
    if (host) x.setRequestHeader('X-Knowledge-Host', host);
    const binary = path.endsWith('/original');
    x.responseType = binary ? 'blob' : 'json';
    x.onload = () => {
      if (x.status === 401 || x.status === 403)
        return reject(
          new SessionError(
            x.status === 401
              ? 'Sessão expirada. Entre novamente.'
              : 'Acesso negado.',
          ),
        );
      if (x.status >= 200 && x.status < 300 && (binary || x.response?.success))
        return resolve(binary ? x.response : x.response.data);
      reject(
        Error(
          (
            {
              409: 'O estado mudou ou há um cadastro duplicado. Confira os dados antes de tentar novamente.',
              404: 'Recurso indisponível.',
              413: 'Arquivo acima de 20 MiB.',
            } as Record<number, string>
          )[x.status] ||
            x.response?.message ||
            x.response?.error ||
            'Operação indisponível. Tente novamente.',
        ),
      );
    };
    x.onerror = () => reject(Error('Falha de conexão. Tente novamente.'));
    if (data instanceof File) {
      const form = new FormData();
      form.append('file', data);
      x.setRequestHeader('Idempotency-Key', crypto.randomUUID());
      if (replace) x.setRequestHeader('X-Replace-Document', replace);
      x.upload.onprogress = (e) => {
        if (e.lengthComputable)
          progress?.(Math.round((100 * e.loaded) / e.total));
      };
      x.send(form);
    } else if (data) {
      x.setRequestHeader('Content-Type', 'application/json');
      x.send(JSON.stringify({ name: data }));
    } else x.send();
  });
}
export default function Admin() {
  useTheme();
  const [closed, setClosed] = useState('');
  if (closed)
    return (
      <main className="admin p-8" role="status">
        {closed}
      </main>
    );
  return <Panel close={setClosed} />;
}

function Panel({ close }: { close: (reason: string) => void }) {
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.source === window.parent &&
        event.origin === parentOrigin() &&
        event.data?.type === 'omnia:logout'
      )
        close(
          'Sessão encerrada. Abra o painel novamente pelo sistema de origem.',
        );
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [close]);
  const [account, setAccount] = useState<Account>();
  const [board, setBoard] = useState<Board>();
  const [host, setHost] = useState('');
  const [tab, setTab] = useState(0);
  const [agent, setAgent] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [replace, setReplace] = useState('');
  const actor = account?.actor;
  const load = useCallback(async () => {
    const a = await call<Account>('', actor, '/account');
    if (actor && actor !== a.actor)
      throw new SessionError(
        'Conta alterada. Reabra o painel pelo sistema de origem.',
      );
    const h = a.hosts.find((x) => x.id === host)?.id || a.hosts[0]?.id || '';
    const b = h ? await call<Board>(h, a.actor) : undefined;
    return { a, h, b };
  }, [host, actor]);
  const pending = board?.jobs.some((j) =>
    ['processing', 'received'].includes(j.status),
  );
  useEffect(() => {
    let active = true;
    let loading = false;
    const refresh = () => {
      if (loading) return;
      loading = true;
      void load()
        .then(({ a, h, b }) => {
          if (active) {
            setAccount(a);
            setHost(h);
            setBoard(b);
            setError('');
          }
        })
        .catch((e) => {
          if (active) {
            if (e instanceof SessionError) return close(e.message);
            setBoard(undefined);
            setError(e.message);
          }
        })
        .finally(() => {
          loading = false;
        });
    };
    if (!busy) refresh();
    const timer = setInterval(
      () => {
        if (!busy) refresh();
      },
      pending ? 4500 : 45000,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load, pending, busy, close]);
  async function act(path: string, data?: string | File, download?: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    setPercent(0);
    try {
      const result = await call<Blob>(
        host,
        actor,
        path,
        download ? 'GET' : 'POST',
        data,
        setPercent,
        replace,
      );
      if (download) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(result);
        a.download = download;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      } else {
        setMessage(
          data instanceof File
            ? 'Arquivo recebido. Acompanhe o processamento abaixo.'
            : path.endsWith('publish')
              ? 'Versão publicada.'
              : 'Alteração salva.',
        );
        setReplace('');
      }
    } catch (e) {
      if (e instanceof SessionError) return close(e.message);
      setMessage(e instanceof Error ? e.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  }
  if (!account || error)
    return (
      <main className="admin p-8" role="status">
        {error || 'Carregando painel…'}{' '}
        {error && (
          <button onClick={() => location.reload()}>Tentar novamente</button>
        )}
      </main>
    );
  const admin = account.role === 'admin',
    edit = account.role !== 'viewer';
  const hosts = account.hosts,
    agents = account.agents.filter((a) => a.hostId === host);
  const current = board?.releases.find((r) => r.status === 'published');
  const draft = board?.releases.find((r) => r.status !== 'published');
  const { active, future, rows } = documentChanges(
    board?.documents ?? [],
    current?.id,
    draft?.id,
  );
  const blocked = board?.jobs.some(
    (j) =>
      j.releaseId === draft?.id &&
      j.status !== 'ready' &&
      j.stage !== 'discarded',
  );
  const stale = !!draft && draft.parent !== (current?.id ?? null);
  const mutable = edit && !stale && draft?.status !== 'validated';
  const change = (id: string) => {
    if (host !== id) setBoard(undefined);
    setHost(id);
    setAgent('');
    setReplace('');
    setMessage('');
  };
  return (
    <div className="admin min-h-screen bg-background text-foreground md:grid md:grid-cols-[14rem_1fr]">
      <aside className="bg-sidebar border-r border-border p-5">
        <strong className="text-xl">Omnia</strong>
        <p className="text-muted-foreground mb-6">Administração</p>
        <nav>
          {sections.map((t, i) => {
            const Icon = icons[i];
            return (
              <button
                key={t}
                disabled={busy}
                aria-current={tab === i ? 'page' : undefined}
                onClick={() => {
                  setTab(i);
                  setMessage('');
                }}
              >
                <Icon size={17} />
                {t}
              </button>
            );
          })}
        </nav>
        <button
          disabled={busy}
          onClick={() => {
            const origin = parentOrigin();
            if (origin)
              window.parent.postMessage(
                { type: 'omnia:logout-request' },
                origin,
              );
            close('Painel fechado. Conclua a saída no sistema de origem.');
          }}
        >
          Sair do painel
        </button>
      </aside>
      <main className="min-w-0 p-4 md:p-9 mx-auto w-full max-w-6xl">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="text-2xl font-semibold">{sections[tab]}</h1>
          <button disabled={busy} onClick={() => location.reload()}>
            <RefreshCw size={15} />
            Atualizar
          </button>
        </header>
        <fieldset disabled={busy} className="min-w-0">
          {hosts.length > 0 && (
            <div className="flex gap-3 flex-wrap">
              <label>
                Sistema
                <select value={host} onChange={(e) => change(e.target.value)}>
                  {hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Agente
                <select
                  value={agent}
                  onChange={(e) => setAgent(e.target.value)}
                >
                  <option value="">Todos do sistema</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {!hosts.length && <p>Nenhum sistema cadastrado.</p>}
          {agent && (
            <p>Todos os agentes deste sistema usam a mesma publicação.</p>
          )}
          <p role="status" className="my-4">
            {busy
              ? percent
                ? 'Transferência ' + percent + '%'
                : 'Aguarde…'
              : message}
          </p>
          {tab === 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[
                'Sistemas',
                'Agentes',
                'Documentos publicados',
                'Falhas',
                'Publicações ativas',
              ].map((t, i) => (
                <article key={t}>
                  <span>{t}</span>
                  <strong className="block text-3xl mt-3">
                    {
                      [
                        hosts.length,
                        account.agents.length,
                        hosts.reduce((n, h) => n + h.documents, 0),
                        hosts.reduce((n, h) => n + h.errors, 0),
                        hosts.filter((h) => h.published).length,
                      ][i]
                    }
                  </strong>
                </article>
              ))}
            </div>
          )}
          {((tab === 1 && admin) || (tab === 2 && edit && host)) && (
            <form
              key={tab + host}
              onSubmit={(e) => {
                e.preventDefault();
                void act(
                  tab === 1 ? '/hosts' : '/agents',
                  String(new FormData(e.currentTarget).get('name')),
                );
                e.currentTarget.reset();
              }}
            >
              <label>
                Nome do {tab === 1 ? 'sistema' : 'agente'}
                <input name="name" required maxLength={100} pattern=".*\S.*" />
              </label>
              <button className="primary">Cadastrar</button>
            </form>
          )}
          {tab === 1 &&
            hosts.map((h) => (
              <article key={h.id}>
                <strong>{h.name}</strong> ·{' '}
                {h.integrated
                  ? 'Vinculado ao Registry'
                  : 'Cadastro administrativo'}
                <p>
                  {h.id} · Base {h.baseId}
                </p>
                <button
                  onClick={() => {
                    change(h.id);
                    setTab(2);
                  }}
                >
                  Ver agentes
                </button>
              </article>
            ))}
          {tab === 2 &&
            (!agents.length
              ? 'Nenhum agente cadastrado.'
              : agents.map((a) => (
                  <article key={a.id}>
                    <strong>{a.name}</strong>
                    <p>{a.id} · Cadastro administrativo</p>
                    <p>Base compartilhada do sistema {host}</p>
                    <button
                      onClick={() => {
                        setAgent(a.id);
                        setTab(3);
                      }}
                    >
                      Gerenciar documentos
                    </button>
                  </article>
                )))}

          {host && !board && tab >= 3 && (
            <p role="status">Carregando documentos e publicações…</p>
          )}
          {board && tab >= 3 && (
            <>
              <article>
                <h2>Publicação do sistema</h2>
                <p>
                  {current
                    ? current.version +
                      ' · ' +
                      new Date(current.publishedAt!).toLocaleString('pt-BR')
                    : 'Nenhuma publicação ativa'}
                </p>
                {draft ? (
                  <>
                    <p>
                      {draft.version} · {labels[draft.status]} · {future.length}{' '}
                      documentos
                    </p>
                    {blocked && (
                      <p>
                        Resolva as falhas e aguarde o processamento antes de
                        validar.
                      </p>
                    )}
                    {draft.parent !== (current?.id ?? null) && (
                      <p>
                        Versão desatualizada. Descarte a candidata e refaça as
                        alterações.
                      </p>
                    )}
                    {edit && draft.status === 'building' && (
                      <button
                        disabled={stale || blocked || !future.length}
                        onClick={() => void act('/' + draft.id + '/validate')}
                      >
                        Validar versão
                      </button>
                    )}
                    {admin && draft.status === 'validated' && (
                      <button
                        disabled={stale}
                        className="primary"
                        onClick={() => {
                          if (
                            confirm(
                              `Publicar esta versão para todos os agentes do sistema? Documentos removidos da versão ativa: ${rows.filter((r) => r.removed).length}.`,
                            )
                          )
                            void act('/' + draft.id + '/publish');
                        }}
                      >
                        Publicar
                      </button>
                    )}
                    {admin && (
                      <button
                        onClick={() => {
                          if (
                            confirm(
                              'Descartar todas as alterações desta candidata?',
                            )
                          )
                            void act('/' + draft.id + '/abandon');
                        }}
                      >
                        Descartar candidata
                      </button>
                    )}
                  </>
                ) : (
                  <p>Não há versão pronta para publicar.</p>
                )}
              </article>
              {tab === 3 && mutable && (
                <article>
                  <h2>
                    {replace
                      ? 'Substituir ' +
                        rows.find((d) => d.id === replace)?.title
                      : 'Adicionar documento'}
                  </h2>
                  <p>
                    PDF com texto, DOCX ou TXT em UTF-8 · até 20 MiB · 500
                    páginas de PDF · 500 mil caracteres · {account.dailyLimit}{' '}
                    envios por sistema a cada 24 horas
                  </p>
                  <form
                    key={host + replace}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget).get('file');
                      if (f instanceof File) void act('', f);
                      e.currentTarget.reset();
                    }}
                  >
                    <input
                      type="file"
                      aria-label="Arquivo"
                      name="file"
                      accept=".pdf,.txt,.docx"
                      required
                    />
                    <button className="primary">
                      <Upload size={16} />
                      Enviar arquivo
                    </button>
                    {replace && (
                      <button type="button" onClick={() => setReplace('')}>
                        Cancelar substituição
                      </button>
                    )}
                  </form>
                </article>
              )}
              <h2>Documentos da base</h2>
              {!rows.length && <p>Nenhum documento disponível.</p>}
              {rows.map((d) => {
                const { removed, label } = d;
                return (
                  <article key={d.id}>
                    <strong>{d.title}</strong> · {label}
                    <p>
                      {d.key} · {d.version.slice(0, 12)}
                    </p>
                    {d.original && (
                      <button
                        onClick={() =>
                          void act(
                            '/' + d.original + '/original',
                            undefined,
                            d.title,
                          )
                        }
                      >
                        Baixar original
                      </button>
                    )}
                    {mutable && !removed && (
                      <>
                        <button
                          onClick={() => {
                            setTab(3);
                            setReplace(d.id);
                            window.scrollTo(0, 0);
                          }}
                        >
                          Substituir
                        </button>
                        <button
                          onClick={() => {
                            if (
                              confirm(
                                'Remover ' + d.title + ' da próxima versão?',
                              )
                            )
                              void act('/' + d.id + '/remove');
                          }}
                        >
                          Remover
                        </button>
                      </>
                    )}
                  </article>
                );
              })}
              {tab === 3 && (
                <>
                  <h2>Histórico de envios</h2>
                  {board.jobs.map((j) => (
                    <article key={j.id}>
                      <strong>{j.filename}</strong> ·{' '}
                      {labels[j.stage || j.status]}
                      {j.status === 'ready' && (
                        <>
                          {' '}
                          ·{' '}
                          {active.some((d) => d.original === j.id)
                            ? 'Publicado'
                            : future.some((d) => d.original === j.id)
                              ? draft?.status === 'validated'
                                ? 'Validado'
                                : 'Pronto para validação'
                              : j.publication === 'superseded'
                                ? 'Substituído ou removido'
                                : 'Não publicado'}
                        </>
                      )}
                      <p>
                        {new Date(j.createdAt).toLocaleString('pt-BR')} ·
                        {j.mimeType} · Tentativas {j.attempts} ·{' '}
                        {j.chunkCount ?? 0} trechos
                      </p>
                      {['received', 'processing'].includes(j.status) && (
                        <progress aria-label="Processamento" />
                      )}
                      {j.failureMessage && (
                        <p role="alert" className="text-destructive">
                          {j.failureMessage}
                        </p>
                      )}
                      {edit &&
                        j.stage === 'failed' &&
                        j.releaseId === draft?.id && (
                          <>
                            {j.retry && (
                              <button
                                onClick={() => void act('/' + j.id + '/retry')}
                              >
                                Tentar novamente
                              </button>
                            )}
                            <button
                              onClick={() => void act('/' + j.id + '/discard')}
                            >
                              Descartar falha
                            </button>
                          </>
                        )}
                    </article>
                  ))}
                </>
              )}
            </>
          )}
        </fieldset>
      </main>
    </div>
  );
}
