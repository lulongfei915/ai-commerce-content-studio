import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Session } from '../src/features/auth/session';
import type { TaskResult } from '../src/features/creation/results';
import { StudioResults } from '../src/features/tasks/StudioResults';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const session: Session = {
  csrf_token: 'csrf', permissions: ['view', 'create'], role: 'designer',
  user_id: 'user', email: 'operator@example.test',
  tenant: { id: 'team', name: 'Team', slug: 'team' },
};
const image = {
  version_id: 'image', asset_id: 'asset', task_id: 'task', creation_id: 'draft',
  execution_id: 'execution', product_id: 'product', purpose: 'main', label: '棚拍成品',
  sku: 'SKU', version: 1, status: 'candidate', media: 'image',
  file_id: 'file', file_version: 1, previewable: true, referenceable: false,
  removal: 'allowed',
} as const;
const failed = {
  ...image, version_id: 'video', media: 'video', status: 'result_unavailable',
  label: '失败视频', file_id: null, file_version: null, previewable: false,
  progress: { index: 0, can_cancel: false, can_retry: false, error: 'invalid_result' },
} as const;

test('removes one successful result and restores it without affecting its siblings', async () => {
  const write = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', write);
  const refresh = vi.fn();
  const sibling = { ...image, version_id: 'sibling', label: '备选成品' };
  render(<StudioResults taskId="task" scope="mine" session={session} refresh={refresh}
    results={[image, sibling, failed]} />);
  const card = screen.getByText('棚拍成品').closest('article')!;
  fireEvent.click(within(card).getByRole('button', { name: '删除结果' }));

  await waitFor(() => expect(screen.queryByText('棚拍成品')).not.toBeInTheDocument());
  expect(screen.getByText('备选成品')).toBeVisible();
  expect(screen.getByText('视频文件校验失败')).toBeVisible();
  expect(write).toHaveBeenCalledWith('/api/v1/tasks/task/results/image', expect.objectContaining({
    method: 'DELETE', headers: new Headers({ 'X-CSRF-Token': 'csrf' }),
  }));
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(await screen.findByText('棚拍成品', { exact: true })).toBeVisible();
  expect(write).toHaveBeenLastCalledWith('/api/v1/tasks/task/results/image/restore',
    expect.objectContaining({ method: 'POST' }));
});

test('shows deletion on failed outputs and explains protected results', () => {
  const review = { ...image, version_id: 'review', removal: 'under_review' } as const;
  const adopted = { ...image, version_id: 'delivery', removal: 'adopted' } as const;
  const colleague: TaskResult = { ...image, version_id: 'colleague', removal: null };
  render(<StudioResults taskId="task" scope="team" session={session} refresh={vi.fn()}
    results={[failed, review, adopted, colleague]} />);
  expect(screen.getByRole('button', { name: '删除结果' })).toBeVisible();
  expect(screen.getByText('已送审，暂不可删除')).toBeVisible();
  expect(screen.getByText('解除采用后可删除')).toBeVisible();
});

test('keeps the card when a result enters review before deletion', async () => {
  const refresh = vi.fn();
  vi.stubGlobal('fetch', async () => Response.json({ detail: 'result_under_review' }, { status: 409 }));
  render(<StudioResults taskId="task" scope="mine" session={session} refresh={refresh}
    results={[image]} />);
  fireEvent.click(screen.getByRole('button', { name: '删除结果' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('作品已送审，暂不可删除。');
  expect(screen.getByText('棚拍成品')).toBeVisible();
  expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  expect(refresh).toHaveBeenCalledOnce();
});
