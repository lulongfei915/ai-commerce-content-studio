import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { components } from '../src/shared/api/generated';
import { BatchCreation } from '../src/features/creation/BatchCreation';
import { BatchItemScope } from '../src/features/creation/BatchItemScope';
import { defaults, type Draft } from '../src/features/creation/api';
import type { BatchConfig, BatchExecution } from '../src/features/creation/useBatchProgress';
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

function setup(
  issues: { field: string; code: string }[] = [],
  item = draft,
  rows: BatchExecution[] = [],
  record?: () => Response,
  viewer = session,
  config: BatchConfig = { ...defaults, prompt: '公共提示词', version: 1 },
) {
  const media = item.purpose === 'video' ? 'video' : 'image';
  const submit = vi.fn<(body: unknown) => Response>(() => Response.json(rows));
  const restore = vi.fn(() => Response.json({
    ...item, version: 2, parameters: defaults, batch_overrides: ['prompt'],
  }));
  const readiness = vi.fn(() => Response.json({ issues }));
  const savePublic = vi.fn((body: BatchConfig) => Response.json({ ...body, version: config.version + 1 }));
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
    matches: query === '(min-width: 1100px)', addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(),
  })));
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/creations?entry=batch')) return Response.json([item]);
    if (url.includes('/creations?entry=')) return Response.json([]);
    if (url.includes('/templates?') || url.includes('/cases?')) return Response.json({ items: [] });
    if (url.endsWith(`/batches/${media}`)) {
      return init?.method === 'PUT' ? savePublic(JSON.parse(String(init.body))) : Response.json(config);
    }
    if (url.endsWith(`/batches/${media}/executions`)) {
      return init?.method === 'POST' ? submit(JSON.parse(String(init.body))) : Response.json(rows);
    }
    if (url.endsWith('/batches/image/executions/job/record') && record) return record();
    if (url.endsWith('/readiness')) return readiness();
    if (url.endsWith('/restore')) {
      expect(JSON.parse(String(init?.body))).toEqual({ expected_version: item.version, field: 'parameters' });
      return restore();
    }
    return Response.json([]);
  });
  const currentTask = { ...task, positions: task.positions.map((position) => ({ ...position, purpose: item.purpose })) };
  render(<BatchCreation task={currentTask} session={viewer} categories={[]} onDirty={() => {}}
    resultsError={false} refreshResults={() => {}} />);
  return { readiness, restore, submit, savePublic };
}

test('batch offers main-image white background inline and opens cases from the reference menu', async () => {
  setup();
  const prompt = await screen.findByRole('textbox', { name: '提示词' });
  expect(screen.queryByRole('button', { name: '更多灵感' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '白底棚拍' }));
  expect(prompt).toHaveTextContent('纯白背景');
  fireEvent.click(screen.getByRole('button', { name: '参考素材' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '从案例灵感选取' }));
  expect(await screen.findByRole('dialog', { name: '案例灵感' })).toBeVisible();
});

test.each(['main', 'video'] as const)('batch %s keeps public settings without an item creation settings menu', async (purpose) => {
  setup([], { ...draft, purpose });
  await screen.findByRole('textbox', { name: '提示词' });
  expect(screen.getByRole('button', { name: /^公共设置/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: '创作设置' })).not.toBeInTheDocument();
});

test('public settings can clear twenty reference images or reset the entire configuration', async () => {
  const references: NonNullable<BatchConfig['reference_images']> = Array.from({ length: 20 }, (_, index) => ({
    number: index + 1, id: `ref-${index}`, source_id: `file-${index}`, file_id: `file-${index}`,
    kind: 'upload', media: 'image', usage: 'expression', origin: 'independent',
    label: `图片 ${index + 1}`, file_version: 1, source_version: 1,
  }));
  const { savePublic } = setup([], draft, [], undefined, session, {
    ...defaults, ratio: '3:4', resolution: '2K', prompt: '商品特写', version: 3, reference_images: references,
  });
  const trigger = await screen.findByRole('button', { name: '公共设置' });
  await waitFor(() => expect(trigger).toBeEnabled());
  fireEvent.click(trigger);
  const panel = within(await screen.findByRole('complementary', { name: '公共设置' }));
  expect(panel.getByText('20 / 20')).toBeVisible();
  expect(panel.getByRole('button', { name: '上传参考图' })).toBeDisabled();
  expect(panel.getByRole('button', { name: '更换参考图 @图20' })).toBeEnabled();

  fireEvent.click(panel.getByRole('button', { name: '清空参考图' }));
  expect(panel.getByText('0 / 20')).toBeVisible();
  expect(panel.getByRole('button', { name: '上传参考图' })).toBeEnabled();
  expect(panel.getByRole('textbox', { name: '提示词' })).toHaveTextContent('商品特写');
  expect(panel.getByRole('button', { name: '画面规格，3:4 · 2K' })).toBeVisible();

  fireEvent.click(panel.getByRole('button', { name: '恢复默认' }));
  expect(panel.getByRole('textbox', { name: '提示词' })).toHaveTextContent(/^$/);
  expect(panel.getByRole('button', { name: '画面规格，1:1 · 1K' })).toBeVisible();
  expect(savePublic).toHaveBeenCalledTimes(0);
  fireEvent.click(panel.getByRole('button', { name: '应用设置' }));
  await waitFor(() => expect(savePublic).toHaveBeenCalledWith({
    expected_version: 3, count: 1, prompt: '', reference_images: [],
  }));
});

test('a batch image with a legacy output count still offers one image and no count selector', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: '画面规格，1:1 · 1K' }));
  expect(screen.getByRole('group', { name: '画面规格' })).toBeVisible();
  expect(screen.queryByRole('group', { name: '生成张数' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /生成 1 张图片/ })).toBeVisible();
});

test.each(['main', 'video'] as const)('Enter submits the current %s batch from its prompt', async (purpose) => {
  vi.stubGlobal('crypto', webcrypto);
  const { submit } = setup([], { ...draft, purpose });
  const prompt = await screen.findByRole('textbox', { name: '提示词' });
  await waitFor(() => expect(screen.getByRole('button', { name: /生成 \d+ [张条]/ })).toBeEnabled());
  fireEvent.keyDown(prompt, { key: 'Enter', keyCode: 13 });
  await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
  expect(submit).toHaveBeenCalledWith({
    idempotency_key: expect.any(String), items: [{ id: draft.id, expected_version: draft.version }],
  });
});

test('shows a short reference label in both the batch row and its result heading', async () => {
  const item = { ...draft, prompt: '主图，[[ref:10122f22-2eaa-4b00-82b3-3a051381598c]]，使用自然光' };
  setup([], item, [{
    item_id: item.id,
    execution: {
      id: 'job', media: 'image', submitted_by: session.user_id,
      outputs: [{
        id: 'output', status: 'queued', fee_state: 'reserved',
        error: null, provider_id: null, reserved_cents: 0, actual_cents: null,
        deleted: false,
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
  expect(screen.queryByRole('menuitem', { name: '查看生成信息' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: '导入已有配置' }));
  expect(await screen.findByText('暂无同用途的来源草稿')).toBeVisible();
});

test('shows the saved delivery position and applies a different compatible position', async () => {
  const target = { id: 'detail', purpose: 'detail' as const, product_id: 'cup', status: 'unfilled' as const };
  const scopeTask: Task = {
    ...task,
    name: '吸管杯',
    products: task.products.map((product) => ({
      ...product, facts: { color: { value: '粉色', evidence: '商品确认单' } },
    })),
    positions: [...task.positions, target, { ...target, id: 'video', purpose: 'video' }],
  };
  const saved = { ...draft, version: 2, purpose: target.purpose, batch_position_id: target.id };
  const onSaved = vi.fn();
  const fetch = vi.fn().mockResolvedValue(Response.json(saved));
  vi.stubGlobal('fetch', fetch);
  const props = { task: scopeTask, token: 'test', path: '/tasks/task/batches/image',
    busy: false, onBusy: vi.fn(), onSaved };
  const { rerender } = render(<BatchItemScope {...props} draft={draft} />);

  const current = screen.getByRole('group', { name: '当前交付位置' });
  expect(current).toHaveTextContent('吸管杯');
  expect(current).toHaveTextContent('001 · 主图');
  expect(screen.getByRole('region', { name: '当前商品资料' })).toHaveTextContent('粉色');
  const selector = screen.getByRole('combobox', { name: '目标交付位置' });
  expect(within(selector).getAllByRole('option').map((option) => option.textContent))
    .toEqual(['选择其他交付位置', '吸管杯 · 001 · 详情素材']);
  const save = screen.getByRole('button', { name: '更换并核对' });
  expect(save).toBeDisabled();
  fireEvent.change(selector, { target: { value: target.id } });
  expect(current).toHaveTextContent('001 · 主图');
  fireEvent.click(save);
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/batches/image/items/draft'), expect.objectContaining({
    method: 'PATCH', body: JSON.stringify({ expected_version: 1, position_id: target.id }),
  }));
  rerender(<BatchItemScope {...props} draft={saved} />);
  expect(current).toHaveTextContent('001 · 详情素材');
  expect(selector).toHaveValue('');
  expect(save).toBeDisabled();
});

test('shows when there are no other compatible delivery positions', () => {
  render(<BatchItemScope draft={draft} task={task} token="test" path="/batches/image"
    busy={false} onBusy={vi.fn()} onSaved={vi.fn()} />);
  expect(screen.getByText('暂无其他可选交付位置')).toBeVisible();
  expect(screen.getByRole('combobox', { name: '目标交付位置' })).toBeDisabled();
  expect(screen.queryByRole('region', { name: '当前商品资料' })).not.toBeInTheDocument();
});

const submitted: BatchExecution = {
  item_id: draft.id,
  execution: {
    id: 'job', media: 'image', submitted_by: session.user_id,
    outputs: [{
      id: 'output', status: 'pending_selection', fee_state: 'unverified',
      error: null, provider_id: null, reserved_cents: 0, actual_cents: null, deleted: false,
    }],
  },
};

test('opens a prompt and reference editor for regenerating a submitted batch item', async () => {
  setup([], draft, [submitted]);

  fireEvent.click(await screen.findByRole('button', { name: '第 01 项更多操作' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '编辑' }));

  expect(await screen.findByRole('textbox', { name: '提示词' })).toHaveTextContent('白底');
  expect(screen.getByRole('button', { name: '上传参考图' })).toBeEnabled();
  expect(screen.getByRole('button', { name: '保存并重新生成' })).toBeDisabled();
});

const reference: Draft['references'][number] = {
  id: 'ref-id', kind: 'upload', source_id: 'file', file_id: 'file', file_version: 1,
  source_version: 1, usage: 'product', origin: 'independent', label: '杯身实拍', media: 'image',
};
const snapshot: components['schemas']['BatchExecutionRecord'] = {
  execution: submitted.execution,
  submitted_at: '2026-12-01T02:06:15Z',
  inputs: {
    draft: { ...draft, prompt: '白底，[[ref:ref-id]]', references: [reference] },
    product_fact_version: 1,
    product_photos: [{ file_id: reference.file_id, version: 1 }],
    references: [reference],
  },
};

test('shows only useful generation inputs in the submitted record', async () => {
  const record = vi.fn(() => Response.json(snapshot));
  setup([], { ...draft, prompt: '当前清单提示词' }, [submitted], record);
  await screen.findByRole('heading', { name: '01 · 当前清单提示词' });
  expect(screen.queryByRole('button', { name: '输入与执行记录' })).not.toBeInTheDocument();
  expect(record).not.toHaveBeenCalled();
  const menu = screen.getByRole('button', { name: '第 01 项更多操作' });
  fireEvent.click(menu);
  const recordAction = await screen.findByRole('menuitem', { name: '查看生成信息' });
  await waitFor(() => expect(recordAction).toHaveFocus());
  fireEvent.click(recordAction);
  const info = within(screen.getByRole('dialog', { name: '生成信息' }));
  expect(await info.findByText('白底，「参考 1」')).toBeVisible();
  expect(info.getByRole('region', { name: '生成参数' })).toHaveTextContent('咖啡杯');
  expect(info.getByRole('region', { name: '生成参数' })).toHaveTextContent('001');
  expect(info.getByRole('region', { name: '生成参数' })).toHaveTextContent('1:1');
  expect(info.getByRole('region', { name: '提示词' })).toHaveTextContent('白底，「参考 1」');
  expect(info.getByRole('region', { name: '参考素材' })).toHaveTextContent('杯身实拍');
  expect(info.getByText('参考 1 · 杯身实拍')).toBeVisible();
  expect(info.queryByText('文件 V1')).not.toBeInTheDocument();
  expect(info.queryByText('提交时间')).not.toBeInTheDocument();
  expect(info.getByRole('list', { name: '提交时的素材' }).querySelector('img'))
    .toHaveAttribute('src', expect.stringContaining('/creations/draft/references/ref-id/preview'));
  expect(info.getAllByRole('listitem')).toHaveLength(1);
  expect(info.queryByText('job')).not.toBeInTheDocument();
  expect(info.queryByText('待选版')).not.toBeInTheDocument();
  fireEvent.click(info.getByRole('button', { name: '关闭' }));
  expect(menu).toHaveFocus();
});

test('hides the reference section when a submitted item has no reference materials', async () => {
  const record = vi.fn(() => Response.json({
    ...snapshot,
    inputs: { ...snapshot.inputs, draft: { ...draft, references: [] }, references: [], product_photos: [] },
  }));
  setup([], draft, [submitted], record);
  fireEvent.click(await screen.findByRole('button', { name: '第 01 项更多操作' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '查看生成信息' }));
  const info = within(screen.getByRole('dialog', { name: '生成信息' }));
  await info.findByRole('region', { name: '生成参数' });
  expect(info.queryByRole('region', { name: '参考素材' })).not.toBeInTheDocument();
});

test('allows a view-only member to retry loading submitted information', async () => {
  const record = vi.fn(() => Response.json(snapshot))
    .mockReturnValueOnce(new Response(null, { status: 503 }));
  setup([], draft, [submitted], record, { ...session, permissions: ['view'] });
  fireEvent.click(await screen.findByRole('button', { name: '第 01 项更多操作' }));
  expect(screen.queryByRole('menuitem', { name: '复制生成项' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('menuitem', { name: '查看生成信息' }));
  const info = within(screen.getByRole('dialog', { name: '生成信息' }));
  expect(await info.findByRole('alert')).toHaveTextContent('生成信息未加载');
  fireEvent.click(info.getByRole('button', { name: '重试' }));
  expect(await info.findByText('白底，「参考 1」')).toBeVisible();
  expect(record).toHaveBeenCalledTimes(2);
});

test('keeps a new blank prompt quiet and offers public settings for parameter overrides', async () => {
  const { readiness, restore } = setup([{ field: 'prompt', code: 'prompt_required' }], {
    ...draft, prompt: '', parameters: { ...defaults, ratio: '3:4', resolution: '2K' },
    batch_overrides: ['prompt', 'ratio', 'resolution'],
  });
  const prompt = await screen.findByRole('textbox', { name: '提示词' }, { timeout: 10000 });
  await waitFor(() => expect(readiness).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: '使用公共设置' }));
  await waitFor(() => expect(restore).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('button', { name: '使用公共设置' })).not.toBeInTheDocument());
  expect(prompt.textContent).toBe('');
  expect(screen.queryByText('请填写提示词。')).not.toBeInTheDocument();
});
