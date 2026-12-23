import { documentChanges, type Doc } from './adminDocuments';
import {
  agentConfigCounter,
  agentConfigThemeLabel,
  agentConfigValuesFromRecord,
  agentConfigsEqual,
  validateAgentConfigDraft,
  type AgentConfigFormErrors,
} from './adminAgentConfig';
import { useState, useEffect, useCallback } from 'react';
import {
  Files,
  Server,
  Layers,
  Users,
  LayoutDashboard,
  RefreshCw,
  Upload,
  Settings,
} from 'lucide-react';
import { parentOrigin, requestCredential } from './embed/credential';
import { useTheme } from './hooks/useTheme';
import {
  AGENT_CONFIG_LIMITS,
  type AgentConfigField,
  type AgentConfigRecord,
  type AgentConfigValues,
} from '../../packages/sdk/src/agent-config';
import { AdminLogin } from './AdminLogin';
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
  'Configuração do agente',
];
const icons = [LayoutDashboard, Server, Users, Files, Layers, Settings];
const CONFIG_ROOT = '/api/knowledge/agents';
class SessionError extends Error {}
async function call<T>(
  host: string,
  actor?: string,
  path = '',
  method = 'GET',
  data?: File | string | AgentConfigValues,
  progress?: (n: number) => void,
  replace?: string,
  root = '/api/knowledge/documents',
): Promise<T> {
  const origin = parentOrigin();
  if (!origin && window.parent !== window)
    throw new SessionError('Abra o painel pelo sistema de origem.');
  const token = origin
    ? await requestCredential(origin).catch(() => {
        throw new SessionError(
          'Sessão indisponível. Entre novamente pelo sistema de origem.',
        );
      })
    : null;
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open(method, root + path);
    if (token) x.setRequestHeader('X-Omnia-Tenant-Token', token);
    else x.setRequestHeader('X-Omnia-Admin', '1');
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
            x.response?.error ||
            x.response?.message ||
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
    } else if (typeof data === 'string') {
      x.setRequestHeader('Content-Type', 'application/json');
      x.send(JSON.stringify({ name: data }));
    } else if (data !== undefined) {
      x.setRequestHeader('Content-Type', 'application/json');
      x.send(JSON.stringify(data));
    } else x.send();
  });
}

interface ConfigFieldProps {
  field: AgentConfigField;
  label: string;
  value: string;
  error?: string;
  multiline?: boolean;
  rows?: number;
  hint?: string;
  onChange: (value: string) => void;
}

function ConfigField({
  field,
  label,
  value,
  error,
  multiline,
  rows,
  hint,
  onChange,
}: ConfigFieldProps) {
  const limit = AGENT_CONFIG_LIMITS[field as keyof typeof AGENT_CONFIG_LIMITS];
  const id = `agent-config-${field}`;
  return (
    <label htmlFor={id} className="agent-config-field">
      <span>{label}</span>
      {multiline ? (
        <textarea
          id={id}
          value={value}
          rows={rows ?? 3}
          maxLength={limit}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <input
          id={id}
          value={value}
          maxLength={limit}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <small>
        {hint}
        <span className="agent-config-counter">
          {agentConfigCounter(value, field as keyof typeof AGENT_CONFIG_LIMITS)}
        </span>
      </small>
      {error && (
        <span id={`${id}-error`} role="alert" className="agent-config-error">
          {error}
        </span>
      )}
    </label>
  );
}
export default function Admin() {
  useTheme();
  const [closed, setClosed] = useState('');
  const direct = window.parent === window;
  const [ready, setReady] = useState(!direct);
  useEffect(() => {
    if (!direct) return;
    const controller = new AbortController();
    void fetch('/api/admin/session', {
      headers: { 'X-Omnia-Admin': '1' },
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!controller.signal.aborted && !data.authenticated)
          setClosed('login');
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setClosed(
            'Não foi possível verificar o acesso. Consulte o administrador.',
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setReady(true);
      });
    return () => controller.abort();
  }, [direct]);
  if (!ready)
    return (
      <main className="admin p-8" role="status">
        Verificando sessão…
      </main>
    );
  if (direct && closed)
    return (
      <AdminLogin
        notice={closed === 'login' ? '' : closed}
        onLogin={() => setClosed('')}
      />
    );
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
  const [configReload, setConfigReload] = useState(0);
  const [configRecord, setConfigRecord] = useState<AgentConfigRecord>();
  const [configDraft, setConfigDraft] = useState<AgentConfigValues>();
  const [configSaving, setConfigSaving] = useState(false);
  const [configError, setConfigError] = useState('');
  const [configSaved, setConfigSaved] = useState('');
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
  useEffect(() => {
    if (!agent || tab !== 5) return;
    let active = true;
    void call<AgentConfigRecord>(
      host,
      actor,
      `/agents/${agent}/config`,
      'GET',
      undefined,
      undefined,
      undefined,
      CONFIG_ROOT,
    )
      .then((record) => {
        if (!active) return;
        setConfigRecord(record);
        setConfigDraft(agentConfigValuesFromRecord(record));
        setConfigError('');
      })
      .catch((e) => {
        if (!active) return;
        if (e instanceof SessionError) return close(e.message);
        setConfigError(
          e instanceof Error ? e.message : 'Não foi possível carregar.',
        );
      });
    return () => {
      active = false;
    };
  }, [host, agent, actor, tab, configReload, close]);
  const configDirty = Boolean(
    configRecord &&
    configDraft &&
    !agentConfigsEqual(configRecord, configDraft),
  );
  const configValidation = configDraft
    ? validateAgentConfigDraft(configDraft)
    : undefined;
  const configFieldErrors: AgentConfigFormErrors =
    configValidation && !configValidation.ok ? configValidation.errors : {};
  const configValid = !configValidation || configValidation.ok;
  useEffect(() => {
    if (!configDirty || typeof window === 'undefined') return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [configDirty]);
  const clearConfigState = () => {
    setConfigRecord(undefined);
    setConfigDraft(undefined);
    setConfigError('');
    setConfigSaved('');
  };
  const canLeaveConfig = () => {
    if (!configDirty) return true;
    if (
      !window.confirm(
        'Há alterações não salvas na configuração do agente. Descartar e continuar?',
      )
    )
      return false;
    clearConfigState();
    return true;
  };
  const updateConfigField = (field: AgentConfigField, value: string) => {
    setConfigSaved('');
    setConfigError('');
    setConfigDraft((previous) =>
      previous ? { ...previous, [field]: value } : previous,
    );
  };
  async function saveConfig() {
    if (!configDraft || !configValidation?.ok || configSaving || !agent) return;
    setConfigSaving(true);
    setConfigError('');
    setConfigSaved('');
    try {
      const saved = await call<AgentConfigRecord>(
        host,
        actor,
        `/agents/${agent}/config`,
        'PUT',
        configValidation.value,
        undefined,
        undefined,
        CONFIG_ROOT,
      );
      setConfigRecord(saved);
      setConfigDraft(agentConfigValuesFromRecord(saved));
      setConfigSaved('Configuração salva.');
      const updatedAccount = await call<Account>('', actor, '/account').catch(
        () => undefined,
      );
      if (updatedAccount) setAccount(updatedAccount);
    } catch (e) {
      if (e instanceof SessionError) return close(e.message);
      setConfigError(
        e instanceof Error ? e.message : 'Não foi possível salvar.',
      );
    } finally {
      setConfigSaving(false);
    }
  }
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
    if (id === host) return true;
    if (!canLeaveConfig()) return false;
    setBoard(undefined);
    setHost(id);
    setAgent('');
    setReplace('');
    setMessage('');
    clearConfigState();
    return true;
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
                  if (i !== tab && !canLeaveConfig()) return;
                  if (i !== tab) clearConfigState();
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
            if (!origin) {
              if (!canLeaveConfig()) return;
              setBusy(true);
              void fetch('/api/admin/logout', {
                method: 'POST',
                headers: { 'X-Omnia-Admin': '1' },
                signal: AbortSignal.timeout(15000),
              })
                .then((r) => {
                  if (!r.ok) throw Error();
                  close('login');
                })
                .catch(() => {
                  setMessage(
                    'Não foi possível encerrar a sessão. Tente sair novamente.',
                  );
                  setBusy(false);
                });
              return;
            }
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
                <select
                  value={host}
                  onChange={(e) => {
                    if (!change(e.target.value)) e.currentTarget.value = host;
                  }}
                >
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
                  onChange={(e) => {
                    const next = e.target.value;
                    if (next !== agent && !canLeaveConfig()) {
                      e.currentTarget.value = agent;
                      return;
                    }
                    clearConfigState();
                    setAgent(next);
                    setConfigSaved('');
                    setConfigError('');
                  }}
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
                        if (!canLeaveConfig()) return;
                        setAgent(a.id);
                        setTab(3);
                      }}
                    >
                      Gerenciar documentos
                    </button>
                    <button
                      onClick={() => {
                        if (!canLeaveConfig()) return;
                        clearConfigState();
                        setAgent(a.id);
                        setTab(5);
                      }}
                    >
                      Configurar agente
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
          {tab === 5 && (
            <section
              className="agent-config"
              aria-label="Configuração do agente"
            >
              {!agent ? (
                <article>
                  <p>Selecione um agente para editar sua configuração.</p>
                </article>
              ) : configError && !configDraft ? (
                <article>
                  <p role="alert" className="agent-config-error">
                    {configError}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setConfigError('');
                      setConfigReload((value) => value + 1);
                    }}
                  >
                    Tentar novamente
                  </button>
                </article>
              ) : configDraft ? (
                <fieldset
                  disabled={!edit || configSaving}
                  className="agent-config-editor"
                >
                  <div className="agent-config-heading">
                    <p>
                      Configuração editorial do agente selecionado. Regras de
                      segurança, autorização e uso da base de conhecimento do
                      Omnia continuam obrigatórias e não podem ser alteradas
                      aqui.
                    </p>
                    {!edit && (
                      <p role="status">
                        Seu perfil tem acesso somente leitura a esta
                        configuração.
                      </p>
                    )}
                    {configDirty && (
                      <p role="status" className="agent-config-dirty">
                        Há alterações não salvas.
                      </p>
                    )}
                  </div>
                  <div className="agent-config-layout">
                    <div className="agent-config-form">
                      <article>
                        <h2>Identidade e aparência</h2>
                        <ConfigField
                          field="name"
                          label="Nome do agente"
                          value={configDraft.name}
                          error={configFieldErrors.name}
                          hint="Nome de exibição do agente no painel e no widget."
                          onChange={(value) => updateConfigField('name', value)}
                        />
                        <ConfigField
                          field="description"
                          label="Descrição"
                          value={configDraft.description}
                          error={configFieldErrors.description}
                          hint="Resumo curto exibido abaixo do título do widget."
                          onChange={(value) =>
                            updateConfigField('description', value)
                          }
                        />
                        <ConfigField
                          field="widgetTitle"
                          label="Título do widget"
                          value={configDraft.widgetTitle}
                          error={configFieldErrors.widgetTitle}
                          hint="Título exibido no cabeçalho do widget incorporado."
                          onChange={(value) =>
                            updateConfigField('widgetTitle', value)
                          }
                        />
                        <ConfigField
                          field="welcomeMessage"
                          label="Mensagem de boas-vindas"
                          value={configDraft.welcomeMessage}
                          error={configFieldErrors.welcomeMessage}
                          multiline
                          rows={2}
                          hint="Saudação exibida uma vez no início de cada nova conversa."
                          onChange={(value) =>
                            updateConfigField('welcomeMessage', value)
                          }
                        />
                        <label
                          htmlFor="agent-config-theme"
                          className="agent-config-field"
                        >
                          <span>Tema do widget</span>
                          <select
                            id="agent-config-theme"
                            value={configDraft.theme}
                            aria-invalid={Boolean(configFieldErrors.theme)}
                            aria-describedby={
                              configFieldErrors.theme
                                ? 'agent-config-theme-error'
                                : undefined
                            }
                            onChange={(event) =>
                              updateConfigField(
                                'theme' as AgentConfigField,
                                event.target.value,
                              )
                            }
                          >
                            <option value="auto">Automático</option>
                            <option value="light">Claro</option>
                            <option value="dark">Escuro</option>
                          </select>
                          <small>
                            Preferência inicial do widget. Opções explícitas de
                            incorporação podem sobrescrever o tema.
                          </small>
                          {configFieldErrors.theme && (
                            <span
                              id="agent-config-theme-error"
                              role="alert"
                              className="agent-config-error"
                            >
                              {configFieldErrors.theme}
                            </span>
                          )}
                        </label>
                      </article>
                      <article>
                        <h2>Comportamento</h2>
                        <ConfigField
                          field="customInstructions"
                          label="Instruções personalizadas"
                          value={configDraft.customInstructions}
                          error={configFieldErrors.customInstructions}
                          multiline
                          rows={5}
                          hint="Orientações de tom e conduta subordinadas às políticas obrigatórias do Omnia."
                          onChange={(value) =>
                            updateConfigField('customInstructions', value)
                          }
                        />
                        <ConfigField
                          field="scope"
                          label="Escopo de atuação"
                          value={configDraft.scope}
                          error={configFieldErrors.scope}
                          multiline
                          rows={3}
                          hint="Assuntos e tarefas que este agente deve atender."
                          onChange={(value) =>
                            updateConfigField('scope', value)
                          }
                        />
                        <ConfigField
                          field="boundaries"
                          label="Limites e restrições"
                          value={configDraft.boundaries}
                          error={configFieldErrors.boundaries}
                          multiline
                          rows={3}
                          hint="O que o agente não deve fazer ou responder."
                          onChange={(value) =>
                            updateConfigField('boundaries', value)
                          }
                        />
                      </article>
                      <article>
                        <h2>Resposta sem evidência</h2>
                        <ConfigField
                          field="insufficientEvidenceMessage"
                          label="Mensagem quando não houver evidência suficiente"
                          value={configDraft.insufficientEvidenceMessage}
                          error={configFieldErrors.insufficientEvidenceMessage}
                          multiline
                          rows={4}
                          hint="Usada quando a base de conhecimento é consultada e não há evidência suficiente. Falhas de recuperação e do modelo têm tratamento próprio."
                          onChange={(value) =>
                            updateConfigField(
                              'insufficientEvidenceMessage',
                              value,
                            )
                          }
                        />
                      </article>
                    </div>
                    <aside className="agent-config-preview">
                      <div className="agent-config-preview-label">
                        <span>Prévia do widget</span>
                        <strong>
                          {agentConfigThemeLabel(configDraft.theme)}
                        </strong>
                      </div>
                      <div
                        className={`agent-config-preview-window agent-config-preview-theme-${configDraft.theme}`}
                        aria-label="Prévia visual do widget"
                      >
                        <header>
                          <strong>
                            {configDraft.widgetTitle ||
                              configDraft.name ||
                              'Chat Omnia'}
                          </strong>
                          <span>
                            {configDraft.description || 'Seu assistente de IA'}
                          </span>
                        </header>
                        <div className="agent-config-preview-body">
                          <p>
                            {configDraft.welcomeMessage ||
                              'Olá, como posso ajudar hoje?'}
                          </p>
                          <span>Faça uma pergunta ou descreva uma tarefa.</span>
                        </div>
                        <footer>Digite sua mensagem…</footer>
                      </div>
                    </aside>
                  </div>
                  {configError && (
                    <p role="alert" className="agent-config-error">
                      {configError}
                    </p>
                  )}
                  {configSaved && (
                    <p role="status" className="agent-config-saved">
                      {configSaved}
                    </p>
                  )}
                  {edit && (
                    <div className="agent-config-actions">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => void saveConfig()}
                        disabled={!configValid || !configDirty || configSaving}
                      >
                        {configSaving ? 'Salvando…' : 'Salvar configuração'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!configRecord) return;
                          setConfigDraft(
                            agentConfigValuesFromRecord(configRecord),
                          );
                          setConfigError('');
                          setConfigSaved('');
                        }}
                        disabled={!configDirty || configSaving}
                      >
                        Descartar alterações
                      </button>
                    </div>
                  )}
                </fieldset>
              ) : (
                <p role="status">Carregando configuração do agente…</p>
              )}
            </section>
          )}
        </fieldset>
      </main>
    </div>
  );
}
