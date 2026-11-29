import type { FormEvent } from 'react';

import type { Credentials } from './session';

export function LoginForm({ busy, error, onSubmit }: {
  busy: boolean;
  error: string | null;
  onSubmit: (credentials: Credentials) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onSubmit({
      account: String(data.get('account') ?? '').trim(),
      password: String(data.get('password') ?? ''),
    });
  }

  return (
    <section className="auth-card" aria-labelledby="login-title">
      <h1 id="login-title">登录工作台</h1>
      <form onSubmit={submit}>
        <label>账号<input name="account" type="text" maxLength={254} autoComplete="username" autoCapitalize="none" spellCheck={false} required /></label>
        <label>密码<input name="password" type="password" maxLength={256} autoComplete="current-password" required /></label>
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-primary" disabled={busy} type="submit">{busy ? '登录中…' : '登录'}</button>
      </form>
    </section>
  );
}
