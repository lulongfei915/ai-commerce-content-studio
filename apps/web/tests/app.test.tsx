import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../src/app/App';

const session = {
  user_id: 'person',
  email: 'studio@example.test',
  tenant: { id: 'company', slug: 'legacy-company', name: '造物电商' },
  role: 'reviewer',
  permissions: ['view', 'review'],
  csrf_token: 'csrf-test',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test('signs in to the company and sends the session token for logout', async () => {
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    switch (String(url).split('?')[0]) {
      case '/api/v1/me': return new Response(null, { status: 401 });
      case '/api/v1/sessions': return Response.json(session, { status: 201 });
      case '/api/v1/sessions/current': return new Response(null, { status: 204 });
      case '/api/v1/tasks': return Response.json({ items: [], next_cursor: null });
      default: return Response.json([]);
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  localStorage.setItem('zaowu-sidebar-collapsed', 'false');
  render(<App />);

  expect(await screen.findByRole('dialog', { name: '造物 Studio' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('账号'), { target: { value: session.email } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  const account = await screen.findByRole('button', { name: 'studio，审核员，账号菜单' });
  const expandSidebar = screen.getByRole('button', { name: '展开侧栏' });
  expect(expandSidebar).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(expandSidebar);
  expect(screen.getByRole('button', { name: '收起侧栏' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByText('退出登录')).not.toBeInTheDocument();
  expect(screen.getByText('审核员')).toBeInTheDocument();
  expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('X-Studio-Login')).toBe('1');
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
    account: session.email, password: 'test-password',
  });

  fireEvent.click(account);
  await waitFor(() => expect(screen.getByText('造物电商')).toBeVisible());
  fireEvent.click(await screen.findByRole('menuitem', { name: /退出登录/ }));
  await waitFor(() =>
    expect(screen.getByRole('dialog', { name: '造物 Studio' })).toBeInTheDocument(),
  );
  const logout = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/sessions/current'));
  expect(new Headers(logout?.[1]?.headers).get('X-CSRF-Token')).toBe('csrf-test');

  fireEvent.change(screen.getByLabelText('账号'), { target: { value: session.email } });
  fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'test-password' } });
  fireEvent.click(screen.getByRole('button', { name: '登录' }));
  expect(await screen.findByRole('button', { name: '展开侧栏' })).toHaveAttribute('aria-expanded', 'false');
});

test('an expired workspace session prompts for login and ignores late 401s from that session', async () => {
  const creator = { ...session, role: 'designer', permissions: ['view', 'create'] };
  const task = { id: 'coffee', name: '咖啡杯', products: [], positions: [], status: 'draft' };
  const expired = () => Response.json({ detail: 'authentication_required' }, { status: 401 });
  let expire = false;
  let releaseResults: ((response: Response) => void) | undefined;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    switch (url.split('?')[0]) {
      case '/api/v1/me': return Response.json(creator);
      case '/api/v1/sessions':
        expire = false;
        return Response.json(creator, { status: 201 });
      case '/api/v1/tasks': return Response.json({ items: [task], next_cursor: null });
      case '/api/v1/tasks/coffee': return Response.json(task);
      case '/api/v1/tasks/coffee/results':
        if (expire) return new Promise<Response>((resolve) => { releaseResults = resolve; });
        return Response.json([]);
      case '/api/v1/tasks/coffee/creations':
        return expire ? expired() : Response.json([]);
      default: return Response.json([]);
    }
  }));
  render(<App />);
  const taskButton = () => screen.findByRole('button', { name: '继续制作：咖啡杯' });
  const first = await taskButton();
  expire = true;
  fireEvent.click(first);

  const login = await screen.findByRole('dialog', { name: '造物 Studio' });
  expect(within(login).getByRole('alert')).toHaveTextContent('登录已失效，请重新登录。');
  expect(screen.queryByText('创作结果未加载。')).not.toBeInTheDocument();
  expect(releaseResults).toBeDefined();

  fireEvent.change(within(login).getByLabelText('账号'), { target: { value: creator.email } });
  fireEvent.change(within(login).getByLabelText('密码'), { target: { value: 'test-password' } });
  fireEvent.click(within(login).getByRole('button', { name: '登录' }));
  fireEvent.click(await taskButton());
  const workspace = await screen.findByRole('button', { name: '切换任务，当前：咖啡杯' });
  await act(async () => { releaseResults?.(expired()); });
  expect(workspace).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '造物 Studio' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '重试读取草稿' })).not.toBeInTheDocument();
});

test('each member starts on all tasks and uses their last available mode only when opening a task', async () => {
  const creator = { ...session, role: 'designer', permissions: ['view', 'create'] };
  const task = { id: 'coffee', name: '咖啡杯', products: [], positions: [], status: 'draft' };
  let member = creator;
  const fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith('/me')) return Response.json(member);
    if (url.split('?')[0].endsWith('/tasks')) return Response.json({ items: [task], next_cursor: null });
    if (url.endsWith('/tasks/coffee')) return Response.json(task);
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  const sidebar = () => within(screen.getByRole('navigation', { name: '工作区' }));
  const active = (name: string) =>
    expect(sidebar().getByRole('button', { name })).toHaveAttribute(
      'aria-current',
      'page',
    );
  const first = render(<App />);
  await screen.findByRole('row', { name: /咖啡杯/ });
  active('全部任务');
  expect(fetchMock.mock.calls.some(([url]) => url.includes('/tasks/coffee'))).toBe(false);
  fireEvent.click(sidebar().getByRole('button', { name: '画布' }));
  active('画布');
  expect(await screen.findByRole('button', { name: '查看全部任务' })).toBeVisible();
  expect(fetchMock.mock.calls.some(([url]) => url.includes('/tasks/coffee'))).toBe(false);
  first.unmount();

  member = { ...creator, user_id: 'other' };
  const second = render(<App />);
  await screen.findByRole('button', { name: '继续制作：咖啡杯' });
  active('全部任务');
  second.unmount();

  member = creator;
  const restored = render(<App />);
  await screen.findByRole('button', { name: '继续制作：咖啡杯' });
  active('全部任务');
  fireEvent.click(sidebar().getByRole('button', { name: '批量制作' }));
  restored.unmount();

  member = session;
  render(<App />);
  await screen.findByRole('button', { name: '查看任务：咖啡杯' });
  active('全部任务');
  expect(sidebar().getByRole('button', { name: '批量制作' })).toBeDisabled();
});

test('ordinary operators can make work and do not have a review center', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/me')) return Response.json({
      ...session, role: 'designer', permissions: ['view', 'create'],
      tenant: { ...session.tenant, slug: 'studio' },
    });
    if (url.split('?')[0].endsWith('/tasks')) return Response.json({ items: [], next_cursor: null });
    return Response.json([]);
  }));
  render(<App />);
  const navigation = within(await screen.findByRole('navigation', { name: '工作区' }));
  expect(navigation.getByRole('button', { name: '快捷生成' })).toBeEnabled();
  expect(navigation.queryByRole('button', { name: '审核中心' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /普通运营，账号菜单/ })).toBeInTheDocument();
});
