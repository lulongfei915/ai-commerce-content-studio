import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { BatchCreation } from '../src/features/creation/BatchCreation';
import { defaults, type Draft } from '../src/features/creation/api';
import type { BatchExecution } from '../src/features/creation/useBatchProgress';
import type { Session } from '../src/features/auth/session';
import type { Task } from '../src/features/tasks/api';

const task: Task = {
  id: 'task', name: '咖啡杯', status: 'draft', version: 1,
  products: [{
    id: 'cup', name: '咖啡杯', sku: '001', version: 1, category: 'home',
    facts: {}, photos: [], fact_version: 1, readiness: {},
  }],
  positions: [{ id: 'slot', purpose: 'main', product_id: 'cup', status: 'adopted' }],
};
const session: Session = {
  role: 'admin', csrf_token: 'test', permissions: ['view', 'create'],
  email: 'admin@example.test', user_id: 'admin', tenant: { id: 't', name: '造物', slug: 't' },
};
const draft: Draft = {
  id: 'draft', task_id: task.id, version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
  entry: 'batch', slot: 'draft', parameters: { ...defaults, count: 2 }, batch_overrides: ['prompt', 'count'],
  batch_position_id: 'slot', references: [], template_id: null, template_version: null, video_parameters: null,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup(issues: { field: string; code: string }[] = [], item = draft, rows: BatchExecution[] = []) {
  const restore = vi.fn(() => Response.json({
    ...item, version: 2, parameters: defaults, batch_overrides: ['prompt'],
  }));
  const readiness = vi.fn(() => Response.json({ issues }));
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query === '(min-width: 1100px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(),
  })));
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/creations?entry=batch')) return Response.json([item]);
    if (url.includes('/creations?entry=')) return Response.json([]);
    if (url.endsWith('/batches/image')) return Response.json({ ...defaults, prompt: '公共提示词', version: 1 });
    if (url.endsWith('/batches/image/executions')) return Response.json(rows);
    if (url.endsWith('/readiness')) return readiness();
    if (url.endsWith('/restore')) {
      expect(JSON.parse(String(init?.body))).toEqual({ expected_version: item.version, field: 'parameters' });
      return restore();
    }
    return Response.json([]);
  });
  render(<BatchCreation task={task} session={session} categories={[]} onDirty={() => {}}
    resultsError={false} refreshResults={() => {}} />);
  return { readiness, restore };
}

test('shows a short reference label in both the batch row and its result heading', async () => {
  const item = { ...draft, prompt: '主图，[[ref:10122f22-2eaa-4b00-82b3-3a051381598c]]，使用自然光' };
  setup([], item, [{
    item_id: item.id,
    execution: {
      id: 'job', media: 'image', submitted_by: session.user_id,
      outputs: [{
        id: 'output', status: 'queued', fee_state: 'reserved',
        error: null, provider_id: null, reserved_cents: 0, actual_cents: null,
      }],
    },
  }]);

  const list = within(await screen.findByRole('list', { name: '生成项清单' }));
  fireEvent.click(await screen.findByRole('button', { name: /^关闭$/ }));
  const title = '主图，参考素材，使用自然光';
  fireEvent.click(await list.findByTitle(title));
  expect(list.getByRole('button', { name: '结果' })).toHaveAttribute('aria-pressed', 'true');
  expect(list.getByTitle(title)).toHaveTextContent(title);
  expect(screen.getByRole('heading', { name: `01 · ${title}` })).toBeVisible();
});

test('keeps successful checks silent and moves configuration import to the row menu', async () => {
  const { readiness } = setup();
  await screen.findByRole('textbox', { name: '提示词' }, { timeout: 5000 });
  await waitFor(() => expect(readiness).toHaveBeenCalled());
  expect(screen.queryByText('输入已核对')).not.toBeInTheDocument();
  const editor = screen.getByRole('button', { name: '商品与用途' }).closest('.batch-editor')!;
  expect(within(editor as HTMLElement).queryByLabelText('更多操作')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '第 01 项更多操作' }));
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '复制生成项' })).toBeVisible());
  fireEvent.click(screen.getByRole('menuitem', { name: '导入已有配置' }));
  expect(await screen.findByText('暂无同用途的来源草稿')).toBeVisible();
});

test('reports readiness problems and offers public settings for parameter overrides', async () => {
  const { restore } = setup([{ field: 'prompt', code: 'prompt_required' }]);
  expect(await screen.findByText('请填写提示词。')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '使用公共设置' }));
  await waitFor(() => expect(restore).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('button', { name: '使用公共设置' })).not.toBeInTheDocument());
  expect(screen.getByRole('textbox', { name: '提示词' })).toHaveTextContent('白底');
});
