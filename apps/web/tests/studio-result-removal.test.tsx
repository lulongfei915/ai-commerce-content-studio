import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Session } from '../src/features/auth/session';
import type { TaskResult } from '../src/features/creation/results';
import type { ImageExecution } from '../src/features/creation/useImageExecution';
import { StudioResults } from '../src/features/tasks/StudioResults';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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
  removal: 'allowed', downloadable: false,
} as const;
const failed = {
  ...image, version_id: 'video', media: 'video', status: 'result_unavailable',
  label: '失败视频', file_id: null, file_version: null, previewable: false,
  progress: { index: 0, can_cancel: false, can_retry: false, error: 'invalid_result' },
} as const;

async function removeResult(label: string) {
  const card = screen.getByText(label, { exact: true }).closest('article')!;
  fireEvent.click(within(card).getByRole('button', { name: '更多操作' }));
  await act(async () => fireEvent.click(screen.getByRole('menuitem', { name: '删除结果' })));
}

function advanceTime(ms: number) {
  act(() => vi.advanceTimersByTime(ms));
}

test('removes one successful result and restores it without affecting its siblings', async () => {
  const write = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', write);
  const refresh = vi.fn();
  const sibling = { ...image, version_id: 'sibling', label: '备选成品' };
  render(<StudioResults taskId="task" scope="mine" session={session} refresh={refresh}
    results={[image, sibling, failed]} />);
  await removeResult('棚拍成品');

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

test('dismisses the deletion notice after eight seconds while keeping the result hidden', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
  render(<StudioResults taskId="task" scope="mine" session={session} results={[image]} />);

  await removeResult(image.label);
  advanceTime(7999);
  expect(screen.getByRole('button', { name: '撤销' })).toBeVisible();
  advanceTime(1);
  expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  expect(screen.queryByText(image.label, { exact: true })).not.toBeInTheDocument();
});

test('hides the local execution placeholder for a deleted output', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
  const job = {
    id: 'execution', submitted_by: session.user_id, media: 'video' as const,
    outputs: [{
      id: failed.version_id, status: failed.status, error: 'invalid_result', deleted: false,
      fee_state: 'released', provider_id: null, reserved_cents: 0, actual_cents: null,
    }],
  };
  const imageExecution: ImageExecution = {
    job, jobs: { draft: job }, inProgress: false, loadingHistory: false,
    submit: vi.fn(), update: vi.fn(),
  };
  render(<StudioResults taskId="task" scope="mine" session={session}
    results={[failed]} imageExecution={imageExecution} />);

  await removeResult('视频 1');
  advanceTime(8000);
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
});

test('merges consecutive deletions and restarts the notice timer', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
  const sibling = { ...image, version_id: 'sibling', label: '备选成品' };
  render(<StudioResults taskId="task" scope="mine" session={session} results={[image, sibling]} />);

  await removeResult(image.label);
  advanceTime(7000);
  await removeResult(sibling.label);
  expect(screen.getByRole('status')).toHaveTextContent('已删除 2 项');
  advanceTime(7999);
  expect(screen.getByRole('button', { name: '撤销全部' })).toBeVisible();
  advanceTime(1);
  expect(screen.queryByRole('button', { name: '撤销全部' })).not.toBeInTheDocument();
});

test('starts a fresh group after dismissal and restores only that group by result ID', async () => {
  vi.useFakeTimers();
  const write = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', write);
  const results = [
    image,
    { ...image, version_id: 'sibling', label: '备选成品' },
    { ...image, version_id: 'alternate', label: '备用主图' },
  ];
  render(<StudioResults taskId="task" scope="mine" session={session} results={results} />);

  await removeResult(image.label);
  advanceTime(8000);
  await removeResult(results[1].label);
  await removeResult(results[2].label);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '撤销全部' })));

  expect(write.mock.calls.slice(3)).toEqual([
    ['/api/v1/tasks/task/results/sibling/restore', expect.objectContaining({ method: 'POST' })],
    ['/api/v1/tasks/task/results/alternate/restore', expect.objectContaining({ method: 'POST' })],
  ]);
  expect(screen.getByText(results[1].label, { exact: true })).toBeVisible();
  expect(screen.getByText(results[2].label, { exact: true })).toBeVisible();
  expect(screen.queryByText(image.label, { exact: true })).not.toBeInTheDocument();
});

test('removes individually expired entries from an active group', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
  const results = Array.from({ length: 5 }, (_, index) => ({
    ...image, label: `主图 ${index}`, version_id: `image-${index}`,
  }));
  render(<StudioResults taskId="task" scope="mine" session={session} results={results} />);

  for (const result of results) {
    await removeResult(result.label);
    advanceTime(7000);
  }
  expect(screen.getByRole('status')).toHaveTextContent('已删除 4 项');
});

test.each([
  ['result_restore_expired', '已超过撤销时限。', false],
  ['result_under_review', '作品已送审，暂不可删除。', true],
])('preserves successful restores when another result returns %s', async (code, message, retryable) => {
  const write = vi.fn(async (path: string) => path.endsWith('/sibling/restore')
    ? Response.json({ detail: code }, { status: 409 })
    : new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', write);
  const sibling = { ...image, version_id: 'sibling', label: '备选成品' };
  render(<StudioResults taskId="task" scope="mine" session={session} results={[image, sibling]} />);

  await removeResult(image.label);
  await removeResult(sibling.label);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: '撤销全部' })));

  expect(screen.getByRole('alert')).toHaveTextContent(message);
  expect(screen.getByText(image.label, { exact: true })).toBeVisible();
  expect(screen.queryByText(sibling.label, { exact: true })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '撤销全部' })).not.toBeInTheDocument();
  if (retryable) expect(screen.getByRole('button', { name: '撤销' })).toBeEnabled();
  else expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
});

test('shows deletion on failed outputs and explains protected results', () => {
  const review = { ...image, version_id: 'review', label: '审核成品', removal: 'under_review' } as const;
  const adopted = { ...image, version_id: 'delivery', label: '交付成品', removal: 'adopted' } as const;
  const colleague: TaskResult = { ...image, version_id: 'colleague', removal: null };
  render(<StudioResults taskId="task" scope="team" session={session} refresh={vi.fn()}
    results={[failed, review, adopted, colleague]} />);
  fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
  expect(screen.getByRole('menuitem', { name: '删除结果' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '更多操作' }));
  fireEvent.click(screen.getByRole('button', { name: '查看 审核成品' }));
  expect(screen.getByText('已送审，暂不可删除')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '关闭' }));
  fireEvent.click(screen.getByRole('button', { name: '查看 交付成品' }));
  expect(screen.getByText('解除采用后可删除')).toBeVisible();
});

test('keeps the card when a result enters review before deletion', async () => {
  const refresh = vi.fn();
  vi.stubGlobal('fetch', async () => Response.json({ detail: 'result_under_review' }, { status: 409 }));
  render(<StudioResults taskId="task" scope="mine" session={session} refresh={refresh}
    results={[image]} />);
  await removeResult(image.label);
  expect(await screen.findByRole('alert')).toHaveTextContent('作品已送审，暂不可删除。');
  expect(screen.getByText('棚拍成品')).toBeVisible();
  expect(screen.queryByRole('button', { name: '撤销' })).not.toBeInTheDocument();
  expect(refresh).toHaveBeenCalledOnce();
});
