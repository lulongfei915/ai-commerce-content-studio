import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import type { Session } from '../src/features/auth/session';
import { Workspace } from '../src/features/tasks/Workspace';

const session: Session = {
  tenant: { id: 'studio', slug: 'studio', name: '造物' },
  user_id: 'user',
  email: 'test@example.test',
  role: 'admin',
  permissions: ['view', 'create', 'manage'],
  csrf_token: 'test',
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

test('task rows confirm lifecycle changes and preserve the empty table after the last removal', async () => {
  const tasks = [
    { id: 'draft', name: '误建草稿', action: 'delete', version: 1 },
    { id: 'finished', name: '已出图任务', action: 'archive', version: 1 },
    { id: 'running', name: '制作中任务', action: 'blocked', version: 1 },
  ];
  const writes = vi.fn();
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input), location.origin);
    if (url.pathname === '/api/v1/tasks') {
      const archived = url.searchParams.get('scope') === 'archived';
      const items = tasks.filter(({ action }) =>
        action !== 'deleted' && (action === 'restore') === archived,
      ).map(({ action, ...task }) => ({
        ...task, status: archived ? 'archived' : 'draft', lifecycle_action: action,
      }));
      return Response.json({ items });
    }
    if (url.pathname === '/api/v1/tasks/finished') {
      return Response.json({
        id: 'finished', name: '已出图任务', status: 'archived', version: 2,
        products: [], positions: [],
      });
    }
    if (url.pathname.endsWith('/lifecycle')) {
      const task = tasks.find(({ id }) => url.pathname === `/api/v1/tasks/${id}/lifecycle`);
      const data = JSON.parse(String(init?.body)) as {
        action: 'delete' | 'archive' | 'restore'; expected_version: number;
      };
      writes(task?.id, data, new Headers(init?.headers).get('X-CSRF-Token'));
      if (task && data.expected_version === task.version) {
        task.action = { delete: 'deleted', archive: 'restore', restore: 'archive' }[data.action];
        task.version += 1;
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 409 });
    }
    if (url.pathname.endsWith('/review-submission')) return Response.json(null);
    return Response.json([]);
  }));
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);
  const nav = screen.getByRole('navigation', { name: '工作区' });
  fireEvent.click(within(nav).getByRole('button', { name: '全部任务' }));
  const table = () => screen.getByRole('table', { name: '任务进度' });

  async function open(name: string, action: string) {
    const row = await within(table()).findByRole('row', { name: new RegExp(name) });
    fireEvent.click(within(row).getByRole('button', { name: `更多任务操作：${name}` }));
    return screen.findByRole('menuitem', { name: action });
  }
  expect(await open('制作中任务', '有未完成事项')).toHaveAttribute('aria-disabled', 'true');
  expect(writes).not.toHaveBeenCalled();
  fireEvent.click(await open('误建草稿', '删除草稿'));
  let dialog = screen.getByRole('dialog', { name: '删除草稿' });
  expect(within(dialog).getByText('误建草稿')).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  expect(writes).not.toHaveBeenCalled();
  fireEvent.click(await open('误建草稿', '删除草稿'));
  dialog = screen.getByRole('dialog', { name: '删除草稿' });
  fireEvent.click(within(dialog).getByRole('button', { name: '确认删除' }));
  await screen.findByText('草稿已删除');
  expect(writes).toHaveBeenCalledWith('draft', { action: 'delete', expected_version: 1 }, 'test');
  expect(within(table()).queryByRole('row', { name: /误建草稿/ })).not.toBeInTheDocument();

  fireEvent.click(await open('已出图任务', '归档任务'));
  fireEvent.click(within(screen.getByRole('dialog', { name: '归档任务' }))
    .getByRole('button', { name: '确认归档' }));
  await screen.findByText('任务已归档');
  fireEvent.click(screen.getByRole('button', { name: '已归档' }));
  expect(await within(table()).findByRole('row', { name: /已出图任务/ })).toBeVisible();
  fireEvent.click(within(table()).getByRole('button', { name: '查看交付：已出图任务' }));
  await screen.findByRole('heading', { name: '资产与交付' });
  expect(screen.getByRole('button', { name: '查看交付要求' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '返回此任务创作' })).not.toBeInTheDocument();
  fireEvent.click(within(screen.getByRole('group', { name: '交付任务' }))
    .getByRole('button', { name: '全部任务' }));
  const archivedTable = await screen.findByRole('table', { name: '任务进度' });
  expect(await within(archivedTable).findByRole('row', { name: /已出图任务/ })).toBeVisible();
  fireEvent.click(await open('已出图任务', '恢复任务'));
  fireEvent.click(within(screen.getByRole('dialog', { name: '恢复任务' }))
    .getByRole('button', { name: '确认恢复' }));
  expect(await within(table()).findByText('暂无归档任务')).toBeVisible();
  expect(within(table()).getByRole('columnheader', { name: '已批准' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '未归档' }));
  expect(await within(table()).findByRole('row', { name: /已出图任务/ })).toBeVisible();
});
