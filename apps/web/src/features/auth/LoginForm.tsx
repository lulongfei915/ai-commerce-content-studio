import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { EyeInvisibleOutlined, EyeOutlined, FileTextOutlined, QuestionCircleOutlined } from '@ant-design/icons';

import { creationEntries, creationModes, navigation } from '../tasks/navigation';
import studioMark from '../tasks/studio-mark.svg';
import '../tasks/workspace.css';
import type { Credentials } from './session';
import './login.css';

function LoginBackdrop() {
  return (
    <div className="workspace login-backdrop" aria-hidden="true">
      <div className="work-mobile-bar"><strong>造物 Studio</strong></div>
      <aside className="work-sidebar">
        <div className="work-brand">
          <img src={studioMark} alt="" width={32} height={32} />
          <div className="work-brand-name"><strong>造物</strong><small>STUDIO</small></div>
        </div>
        <div className="work-sidebar-nav">
          <div className="work-creation-nav">
            <span className="login-nav-item" aria-current="page"><FileTextOutlined /> 全部任务</span>
            {creationEntries.map((id) => {
              const { Icon, label } = creationModes[id];
              return <span key={id} className="login-nav-item"><Icon /> {label}</span>;
            })}
          </div>
          {navigation.filter(({ view }) => view !== 'reviews' && view !== 'templates')
            .map(({ view, Icon, label }) =>
              <span key={view} className="login-nav-item"><Icon /> {label}</span>,
            )}
        </div>
        <div className="work-account">
          <span className="login-nav-item"><QuestionCircleOutlined /> 使用指南</span>
        </div>
      </aside>
      <div className="work-main">
        <div className="work-title"><h2>全部任务</h2></div>
        <div className="login-backdrop-filter" />
        <div className="login-backdrop-table" />
      </div>
    </div>
  );
}

export function LoginForm({ busy, error, onSubmit }: {
  busy: boolean;
  error: string | null;
  onSubmit: (credentials: Credentials) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [showPassword, setShowPassword] = useState(false);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    element.querySelector('h1')?.focus();
    return () => element.close();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    onSubmit({
      account: String(data.get('account') ?? '').trim(),
      password: String(data.get('password') ?? ''),
    });
  }

  return (
    <>
      <LoginBackdrop />
      <dialog ref={dialog} className="auth-card login-dialog" aria-labelledby="login-title"
        onCancel={(event) => event.preventDefault()}>
        <h1 id="login-title" tabIndex={-1}>
          <img src={studioMark} alt="" width={36} height={36} />造物 Studio
        </h1>
        <form onSubmit={submit}>
          <label>
            账号
            <input name="account" type="text" maxLength={254} autoComplete="username" autoCapitalize="none" spellCheck={false} required />
          </label>
          <div className="login-password">
            <label>
              密码
              <input name="password" type={showPassword ? 'text' : 'password'} maxLength={256} autoComplete="current-password" required />
            </label>
            <button type="button" aria-label={showPassword ? '隐藏密码' : '显示密码'}
              title={showPassword ? '隐藏密码' : '显示密码'} onClick={() => setShowPassword((visible) => !visible)}>
              {showPassword ? <EyeInvisibleOutlined aria-hidden="true" /> : <EyeOutlined aria-hidden="true" />}
            </button>
          </div>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-primary" disabled={busy} type="submit">{busy ? '登录中…' : '登录'}</button>
        </form>
      </dialog>
    </>
  );
}
