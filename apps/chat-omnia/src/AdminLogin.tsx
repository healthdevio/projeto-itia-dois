import { useState, type FormEvent } from 'react';
import { ArrowRight, LockKeyhole, LoaderCircle } from 'lucide-react';

export function AdminLogin({
  notice,
  onLogin,
}: {
  notice: string;
  onLogin: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setError('');
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Omnia-Admin': '1' },
        body: JSON.stringify({
          login: data.get('login'),
          password: data.get('password'),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok && (await response.json()).success) {
        form.reset();
        onLogin();
        return;
      }
      setError(
        response.status === 401
          ? 'Usuário ou senha inválidos.'
          : response.status === 429
            ? 'Muitas tentativas. Aguarde 15 minutos antes de tentar novamente.'
            : response.status === 503
              ? 'Acesso direto indisponível. Consulte o administrador.'
              : 'Não foi possível entrar. Confira o endereço do painel.',
      );
    } catch {
      setError('Falha na conexão. Tente novamente.');
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="admin grid min-h-dvh place-items-center bg-background p-4 text-foreground">
      <section
        className="w-full min-w-0 max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8"
        aria-labelledby="login-title"
      >
        <div className="mb-7 flex items-center gap-2 font-semibold">
          <LockKeyhole className="text-primary" size={19} />
          Chat Omnia
        </div>
        <h1 id="login-title" className="text-2xl font-semibold tracking-tight">
          Entrar no painel
        </h1>
        <p className="my-2 text-muted-foreground">
          Use a conta fornecida pelo administrador.
        </p>
        <form onSubmit={submit} className="mt-6">
          <label className="w-full font-medium">
            Usuário
            <input
              autoComplete="username"
              name="login"
              required
              maxLength={128}
              autoCapitalize="none"
              spellCheck={false}
            />
          </label>
          <label className="w-full font-medium">
            Senha
            <input
              type="password"
              autoComplete="current-password"
              name="password"
              required
              maxLength={256}
            />
          </label>
          {(error || notice) && (
            <p role="alert" className="text-sm">
              {error || notice}
            </p>
          )}
          <button
            className="primary mt-3 w-full justify-center font-medium"
            disabled={pending}
          >
            {pending ? 'Entrando…' : 'Entrar'}
            {pending ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <ArrowRight size={16} />
            )}
          </button>
        </form>
      </section>
    </main>
  );
}
