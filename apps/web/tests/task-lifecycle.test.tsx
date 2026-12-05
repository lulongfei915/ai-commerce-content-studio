import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import type { Session } from '../src/features/auth/session';
import { Workspace } from '../src/features/tasks/Workspace';
import { TaskList } from '../src/features/tasks/TaskList';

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

test.each([
  ['not_task_owner', '仅任务负责人或主管可归档或删除'],
  ['task_delivery_incomplete', '交付未完成。需要提前结束任务时，请联系主管归档'],
  [null, '暂无可用操作'],
])('shows the restriction in task details without a row action (%s)', async (reason, label) => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    items: [{
      id: 'draft', name: '咖啡杯', status: 'draft', version: 1,
      created_at: '2026-11-30T08:30:45Z',
      lifecycle_action: null, lifecycle_reason: reason,
      products: [{ name: '咖啡杯', sku: '001' }], contents: ['main'],
      progress: { in_progress: 0, pending_review: 0, approved: 0, adopted: 0, positions: 1 },
    }],
  }));
  vi.stubGlobal('fetch', request);
  render(<TaskList showProgressTable onOpen={vi.fn()} lifecycle={{
    token: 'test', archived: false, onScopeChange: vi.fn(),
    onViewArchived: vi.fn(), onChanged: vi.fn(),
  }} />);

  fireEvent.click(await screen.findByRole('button', { name: '查看完整任务和商品信息：咖啡杯' }));
  expect(screen.queryByRole('button', { name: /更多任务操作/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /删除草稿/ })).not.toBeInTheDocument();
  const details = await screen.findByRole('region', { name: '完整任务和商品信息' });
  await waitFor(() => expect(within(details).getByText(label)).toBeVisible());
  expect(request.mock.calls.every(([, init]) => init?.method !== 'POST')).toBe(true);
});

test('keeps archive loading, retry and empty feedback inside the task table', async () => {
  let finishArchivedRequest: (response: Response) => void = () => {};
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input), location.origin);
    if (url.searchParams.get('scope') === 'archived') {
      return new Promise<Response>((resolve) => { finishArchivedRequest = resolve; });
    }
    return Response.json({
      items: [{ id: 'draft', name: '未归档任务', status: 'draft', version: 1,
        created_at: '2026-11-30T08:30:45Z' }],
    });
  }));
  const props = {
    onOpen: vi.fn(),
    lifecycle: { token: 'test', archived: false, onScopeChange: vi.fn(),
      onViewArchived: vi.fn(), onChanged: vi.fn() },
  };
  const { rerender } = render(<TaskList {...props} showProgressTable />);
  const table = within(screen.getByRole('table', { name: '任务进度' }));
  const header = table.getByRole('columnheader', { name: '任务 / 商品' });
  expect(table.getByRole('status')).toHaveTextContent('正在加载任务');
  expect(await table.findByRole('row', { name: /未归档任务/ })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '已归档' }));
  expect(props.lifecycle.onScopeChange).toHaveBeenCalledWith(true);
  rerender(<TaskList {...props} showProgressTable lifecycle={{ ...props.lifecycle, archived: true }} />);
  const loading = table.getByRole('status');
  expect(loading).toHaveTextContent('正在加载任务');
  expect(loading.closest('td')).toHaveAttribute('colspan', '7');
  expect(table.queryByRole('row', { name: /未归档任务/ })).not.toBeInTheDocument();
  expect(table.queryByText('暂无归档任务')).not.toBeInTheDocument();

  finishArchivedRequest(Response.json({}, { status: 500 }));
  const error = await table.findByRole('alert');
  expect(error).toHaveTextContent('任务未加载');
  expect(table.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.click(within(error).getByRole('button', { name: '重试' }));
  expect(table.getByRole('status')).toHaveTextContent('正在加载任务');
  finishArchivedRequest(Response.json({ items: [] }));
  expect(await table.findByText('暂无归档任务')).toBeVisible();
  expect(table.queryByRole('status')).not.toBeInTheDocument();
  expect(table.getByRole('columnheader', { name: '任务 / 商品' })).toBe(header);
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
        created_at: '2026-11-30T08:30:45Z',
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
  fireEvent.click(await screen.findByRole('button', { name: '查看完整任务和商品信息：制作中任务' }));
  expect(screen.queryByRole('button', { name: '更多任务操作：制作中任务' })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByText('有未完成事项')).toBeVisible());
  expect(writes).not.toHaveBeenCalled();
  const draftRow = await within(table()).findByRole('row', { name: /误建草稿/ });
  const deleteDraft = within(draftRow).getByRole('button', { name: '删除草稿：误建草稿' });
  expect(deleteDraft.textContent).toBe('');
  expect(deleteDraft.querySelector('[data-icon="delete"]')).toBeInTheDocument();
  expect(within(draftRow).queryByRole('button', { name: /更多任务操作/ })).not.toBeInTheDocument();
  deleteDraft.focus();
  fireEvent.click(deleteDraft);
  let dialog = screen.getByRole('dialog', { name: '删除草稿' });
  expect(within(dialog).getByText('误建草稿')).toBeVisible();
  expect(within(dialog).getByText(/创建时间/)).toBeVisible();
  expect(dialog.querySelector('time')).toHaveAttribute('datetime', '2026-11-30T08:30:45Z');
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
  expect(writes).not.toHaveBeenCalled();
  expect(deleteDraft).toHaveFocus();
  fireEvent.click(deleteDraft);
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
