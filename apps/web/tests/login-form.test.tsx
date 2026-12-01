import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { LoginForm } from '../src/features/auth/LoginForm';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

test('uses the workspace sidebar without showing task data behind the login form', () => {
  const { container } = render(<LoginForm busy={false} error={null} onSubmit={vi.fn()} />);
  const backdrop = container.querySelector('.login-backdrop');
  expect(backdrop).toHaveAttribute('aria-hidden', 'true');
  expect(backdrop?.querySelector('.work-sidebar')).toBeInTheDocument();
  expect(backdrop).not.toHaveTextContent('暂无任务');
  expect(backdrop).not.toHaveTextContent('项任务');
  expect(backdrop).not.toHaveTextContent('DEMO-');
});

test('submits only an account and password without demo defaults', () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_STUDIO_DEMO_PASSWORD', 'demo-password');
  const submit = vi.fn();
  render(<LoginForm busy={false} error={null} onSubmit={submit} />);
  const account = screen.getByLabelText('账号');
  const password = screen.getByLabelText('密码');
  expect(account).toHaveValue('');
  expect(password).toHaveValue('');
  expect(screen.queryByLabelText('公司标识')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('动态验证码')).not.toBeInTheDocument();
  fireEvent.change(account, { target: { value: ' creator ' } });
  fireEvent.change(password, { target: { value: ' test-password ' } });
  fireEvent.click(screen.getByRole('button', { name: '显示密码' }));
  expect(password).toHaveAttribute('type', 'text');
  fireEvent.click(screen.getByRole('button', { name: '隐藏密码' }));
  expect(password).toHaveAttribute('type', 'password');
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  expect(submit).toHaveBeenCalledWith({ account: 'creator', password: ' test-password ' });
});
