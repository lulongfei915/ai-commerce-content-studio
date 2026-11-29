import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  ApartmentOutlined, AppstoreOutlined, EyeInvisibleOutlined, EyeOutlined, FileTextOutlined,
  PictureOutlined, PlusOutlined, QuestionCircleOutlined, SearchOutlined, ThunderboltOutlined,
} from '@ant-design/icons';

import studioMark from '../tasks/studio-mark.svg';
import type { Credentials } from './session';
import './login.css';

const navigation = [
  [FileTextOutlined, '全部任务'], [ThunderboltOutlined, '快捷生成'],
  [ApartmentOutlined, '画布'], [AppstoreOutlined, '批量制作'],
  [AppstoreOutlined, '商品资料'], [PictureOutlined, '案例灵感'], [AppstoreOutlined, '资产与交付'],
] as const;

function LoginBackdrop() {
  return (
    <div className="login-backdrop" aria-hidden="true">
      <aside>
        <strong><img src={studioMark} alt="" width={32} height={32} />造物 Studio</strong>
        <ul>
          {navigation.map(([Icon, label]) => <li key={label}><Icon />{label}</li>)}
        </ul>
        <small><QuestionCircleOutlined /> 使用指南</small>
      </aside>
      <div className="login-backdrop-main">
        <header><strong>全部任务</strong><span><PlusOutlined /> 新建制作</span></header>
        <div className="login-backdrop-search">
          <span><SearchOutlined /> 搜索任务、商品或 SKU</span><small>3 项任务</small>
        </div>
        <table>
          <thead>
            <tr>{['任务 / 商品', '制作内容', '制作中', '待审核', '已批准', '交付配齐', ''].map((label) =>
              <th key={label}>{label}</th>)}</tr>
          </thead>
          <tbody>
            {[
              ['新品主图制作', '主图', 2, 1, 0, '0/3'],
              ['商品详情更新', '详情图', 0, 0, 3, '2/3'],
              ['短视频制作', '视频', 1, 0, 1, '1/2'],
            ].map(([name, ...cells], index) => (
              <tr key={name}>
                <td><b>示例 · {name}</b><small>示例商品 {String.fromCharCode(65 + index)} · DEMO-00{index + 1}</small></td>
                {cells.map((cell, column) => <td key={column}>{cell}</td>)}
                <td>继续创作 →</td>
              </tr>
            ))}
          </tbody>
        </table>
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
