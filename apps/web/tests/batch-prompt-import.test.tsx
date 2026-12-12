import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import type { Session } from '../src/features/auth/session';
import { BatchCreation } from '../src/features/creation/BatchCreation';
import { defaults, type Draft } from '../src/features/creation/api';
import { promptExcerpt, syncImageRatio } from '../src/features/creation/batch-prompt-import';
import type { Task } from '../src/features/tasks/api';

const session: Session = {
  role: 'admin', csrf_token: 'test', permissions: ['view', 'create'],
  email: 'admin@example.test', user_id: 'admin', tenant: { id: 't', name: '造物', slug: 't' },
};
const task: Task = {
  id: 'task', name: '咖啡杯', status: 'draft', version: 1,
  products: [{
    id: 'cup', name: '咖啡杯', sku: '001', version: 1, category: 'home',
    facts: {}, photos: [{ file_id: 'photo', version: 1 }], fact_version: 1, readiness: {}, deleted: false,
  }],
  positions: [
    { id: 'slot', purpose: 'main', product_id: 'cup', status: 'unfilled' },
    { id: 'video-slot', purpose: 'video', product_id: 'cup', status: 'unfilled' },
  ],
};
const original: Draft = {
  id: 'original', task_id: task.id, version: 1, prompt: '现有草稿', product_id: 'cup', purpose: 'main',
  entry: 'batch', slot: 'draft', parameters: { ...defaults, count: 2 },
  batch_position_id: 'slot', references: [], template_id: null, template_version: null,
};
const items = [
  { number: 0, prompt: '只生成一张 3:1 横向纯白底商品图。杯柄横向伸出。', images: [] },
  { number: 1, prompt: '参考@图1。1:1 方形白底商品图。', images: [1] },
  { number: 2, prompt: '参考@图1。台面场景。', images: [1] },
];
const filename = '咖啡杯.md';
const imported: Draft[] = items.slice(0, 2).map((item, index) => ({
  ...original, id: `import-${index}`, prompt: item.prompt, parameters: defaults,
  batch_import: { id: 'upload', filename, number: item.number, missing_images: item.images, bound_images: [] },
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('keeps reference-only and arbitrary video prompts readable in the excerpt', () => {
  expect(promptExcerpt('参考@图1。')).toEqual({ title: '参考@图1', summary: '' });
  expect(promptExcerpt('00:00 产品入镜。对白：打开杯盖。')).toEqual({
    title: '00:00 产品入镜', summary: '对白：打开杯盖',
  });
  expect(promptExcerpt(' \n ')).toEqual({ title: '空提示词', summary: '' });
});

test('uses the selected image ratio in a single-image expert prompt preview', () => {
  const prompt = '生成一张宽高比为 1:1 的深棕 POLO 衫尺码说明图。\n\n商品图参考：@图8。';
  expect(syncImageRatio(prompt, '3:4')).toBe(
    '生成一张宽高比为 3:4 的深棕 POLO 衫尺码说明图。\n\n商品图参考：@图8。',
  );
  expect(promptExcerpt(prompt)).toEqual({ title: '深棕 POLO 衫尺码说明图', summary: '' });
});

function setup(options: { beforeConfirm?: () => Response; confirm?: Draft[]; viewer?: Session; task?: Task } = {}) {
  const preview = vi.fn(() => Response.json({ filename, items }));
  const add = vi.fn<(body: unknown) => Response>(() => Response.json(options.confirm ?? imported));
  if (options.beforeConfirm) add.mockImplementationOnce(options.beforeConfirm);
  const bind = vi.fn<(body: unknown) => Response>(() => Response.json([{
    ...imported[1], version: 2, batch_import: { ...imported[1].batch_import, missing_images: [] },
  }]));
  const generate = vi.fn<(body: unknown) => Response>(() => Response.json([]));
  vi.stubGlobal('matchMedia', vi.fn().mockImplementation(() => ({
    matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(),
  })));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/prompt-imports/preview')) return preview();
    if (url.endsWith('/prompt-imports')) return add(JSON.parse(String(init?.body)));
    if (url.endsWith('/prompt-imports/upload/references')) return bind(JSON.parse(String(init?.body)));
    if (url.endsWith('/executions') && init?.method === 'POST') return generate(JSON.parse(String(init.body)));
    if (url.includes('/creations?')) return Response.json([original]);
    if (url.endsWith('/tasks/task/results?history_product=cup')) return Response.json([{
      version_id: 'result', file_id: 'generated-file', display_name: '历史商品图',
      media: 'image', version: 3, file_version: 2, previewable: true,
    }]);
    if (url.endsWith('/files/uploads')) return Response.json([
      { id: 'upload-file', filename: '我的商品图.png', content_type: 'image/png', version: 4 },
    ]);
    if (url.endsWith('/creation-capabilities')) return Response.json({
      sizes: [
        { ratio: '1:1', resolution: '1K' }, { ratio: '1:1', resolution: '1.5K' },
        { ratio: '1:1', resolution: '2K' }, { ratio: '3:4', resolution: '2K' },
        { ratio: '9:16', resolution: '2K' },
      ],
      video_models: ['seedance-2.0'], video_resolutions: { 'seedance-2.0': ['720p'] },
    });
    if (/\/batches\/(image|video)$/.test(url)) return Response.json({ count: 1, version: 0 });
    return Response.json([]);
  }));
  render(<BatchCreation task={options.task ?? task} session={options.viewer ?? session} categories={[]}
    resultsError={false} refreshResults={() => {}} onDirty={() => {}} />);
  return { preview, add, bind, generate };
}

async function openDocument() {
  const trigger = await screen.findByRole('button', { name: '导入提示词' });
  await waitFor(() => expect(trigger).toBeEnabled());
  trigger.focus();
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText('提示词文档'), { target: { files: [new File(['...'], filename)] } });
  await screen.findByText('识别到 3 条提示词');
  return trigger;
}

test('offers only 1K and 2K image sizes when importing prompts', async () => {
  setup();
  await openDocument();
  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  const size = within(dialog).getByRole('combobox', { name: '图片画幅' });
  await waitFor(() => expect(size).toBeEnabled());
  expect(within(size).getAllByRole('option').map((option) => option.textContent)).toEqual([
    '1:1 · 1K', '1:1 · 2K', '3:4 · 2K', '9:16 · 2K',
  ]);
});

test('shows an existing locked delivery size without offering it in the dropdown', async () => {
  const { add } = setup({ task: {
    ...task,
    positions: task.positions.map((position) => position.id === 'slot'
      ? { ...position, ratio: '1:1', resolution: '1.5K' } : position),
  } });
  await openDocument();
  const dialog = within(screen.getByRole('dialog', { name: '确认导入图片项' }));
  expect(await dialog.findByRole('textbox', { name: '图片画幅' })).toHaveValue('1:1 · 1.5K');
  expect(dialog.queryByRole('combobox', { name: '图片画幅' })).not.toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: '添加 3 个图片项' }));
  await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({
    image_size: { ratio: '1:1', resolution: '1.5K' },
  })));
});

test('imports the edited selection once, keeps the existing draft and restores focus', async () => {
  const { add, preview } = setup({ beforeConfirm: () => Response.json(
    { detail: 'temporarily_unavailable' }, { status: 503 },
  ) });
  const trigger = await openDocument();
  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  expect(within(dialog).getByRole('status')).toHaveTextContent('已选 3 项 · 2 项待补参考图');
  fireEvent.change(within(dialog).getByLabelText('图片画幅'), { target: { value: '3:4|2K' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '编辑第 0 条提示词' }));
  const prompt = within(dialog).getByRole<HTMLTextAreaElement>('textbox', { name: '第 0 条提示词' });
  expect(prompt.value).toBe('只生成一张 3:4 竖向纯白底商品图。杯柄横向伸出。');
  fireEvent.change(prompt, { target: { value: `${prompt.value}\n补充文字` } });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: '选择第 2 条' }));
  const confirm = within(dialog).getByRole('button', { name: '添加 2 个图片项' });
  fireEvent.click(confirm);
  await within(dialog).findByRole('alert');
  expect(prompt.value).toContain('补充文字');
  fireEvent.click(within(dialog).getByRole('button', { name: '重试添加 2 个图片项' }));
  await screen.findByText('已添加 2 个图片项');
  expect(trigger).toHaveFocus();
  expect(preview).toHaveBeenCalledTimes(1);
  expect(add.mock.calls[0][0]).toEqual(add.mock.calls[1][0]);
  expect(add.mock.calls[0][0]).toMatchObject({
    position_id: 'slot', image_size: { ratio: '3:4', resolution: '2K' },
    items: [
      { number: 0, prompt: '只生成一张 3:4 竖向纯白底商品图。杯柄横向伸出。\n补充文字' },
      { number: 1, prompt: '参考@图1。3:4 竖向白底商品图。' },
    ],
  });
  expect(screen.getByText('现有草稿')).toBeVisible();
  expect(screen.getByRole('button', { name: /生成 3 张图片/ })).toBeDisabled();
});

test('repairs a shared numbered photo from the existing photo picker', async () => {
  const { bind } = setup();
  await openDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: '选择第 2 条' }));
  fireEvent.click(screen.getByRole('button', { name: '添加 2 个图片项' }));
  fireEvent.click(await screen.findByRole('button', { name: '补齐参考图' }));
  const dialog = screen.getByRole('dialog', { name: '补齐参考图' });
  fireEvent.click(within(dialog).getByRole('button', { name: '选择参考图 @图1' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '选择商品实拍' }));
  const picker = await screen.findByRole('dialog', { name: '选择商品实拍' });
  fireEvent.click(within(picker).getByRole('button', { name: '实拍 1' }));
  fireEvent.click(within(picker).getByRole('button', { name: '添加 1 张' }));
  fireEvent.click(within(dialog).getByRole('button', { name: '保存参考图' }));
  await waitFor(() => expect(screen.getByRole('button', { name: /生成 3 张图片/ })).toBeEnabled());
  expect(bind).toHaveBeenCalledWith({
    items: [{ id: 'import-1', expected_version: 1 }],
    bindings: [{ number: 1, kind: 'upload', usage: 'product', source_id: 'photo', file_version: 1 }],
  });
});

test('after importing, the generation count and payload follow the selected pending rows', async () => {
  const { generate } = setup();
  await openDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: '选择第 2 条' }));
  fireEvent.click(screen.getByRole('button', { name: '添加 2 个图片项' }));
  await screen.findByText('已添加 2 个图片项');

  const all = screen.getByRole('checkbox', { name: '全选未提交项' });
  expect(all).toBeChecked();
  expect(screen.getByRole('checkbox', { name: '选择第 02 项' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: '选择第 03 项' })).toBeChecked();
  fireEvent.click(all);
  expect(screen.getByRole('button', { name: /生成 0 张图片/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: '选择第 02 项' }));
  expect(all).toBePartiallyChecked();
  expect(screen.getByText('1 个 SKU · 已选 1 项 · 共 1 张')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /生成 1 张图片/ }));
  await waitFor(() => expect(generate).toHaveBeenCalledWith(expect.objectContaining({
    items: [{ id: 'import-0', expected_version: 1 }],
  })));
});

test('shows a compact preview with static unique scope and editable full prompts', async () => {
  setup();
  await openDocument();
  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  expect(within(dialog).getByText(filename)).toBeVisible();
  expect(within(dialog).queryByText(/最大 5 MB/)).toBeNull();
  expect(within(dialog).queryByRole('combobox', { name: '商品（SKU）' })).toBeNull();
  expect(within(dialog).queryByRole('combobox', { name: '用途' })).toBeNull();
  expect(within(dialog).getByText('咖啡杯', { exact: true })).toBeVisible();
  expect(within(dialog).getByText('001', { exact: true })).toBeVisible();
  expect(within(dialog).getByText('主图', { exact: true })).toBeVisible();
  expect(within(dialog).getByText('2 项共用')).toBeVisible();
  expect(within(dialog).getAllByText('白底商品图', { exact: true })).toHaveLength(2);
  expect(within(dialog).queryByRole('textbox')).toBeNull();
  const edit = within(dialog).getByRole('button', { name: '编辑第 1 条提示词' });
  expect(edit).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(edit);
  expect(edit).toHaveAttribute('aria-expanded', 'true');
  const editor = within(dialog).getByRole('textbox', { name: '第 1 条提示词' });
  expect(editor).toHaveValue(items[1].prompt);
  const counter = within(dialog).getByText(/\/ 6,000/);
  expect(editor).toHaveAccessibleDescription(counter.textContent);
  fireEvent.change(editor, { target: { value: '商品图📷' } });
  expect(counter).toHaveTextContent('4 / 6,000');
  fireEvent.click(edit);
  expect(within(dialog).queryByRole('textbox')).toBeNull();
});

test('uses the task name and chooses the main image position without asking for a purpose', async () => {
  const multiPurposeTask: Task = {
    ...task,
    name: '吸管杯',
    positions: [...task.positions, {
      id: 'detail-slot', purpose: 'detail', product_id: 'cup', status: 'unfilled',
    }],
  };
  const { add } = setup({ task: multiPurposeTask });
  await openDocument();

  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  expect(within(dialog).queryByRole('combobox', { name: '用途' })).not.toBeInTheDocument();
  expect(within(dialog).getByText('吸管杯', { exact: true })).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button', { name: '添加 3 个图片项' }));
  await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({ position_id: 'slot' })));
});

test('previews a shared reference and restores missing counts after removal', async () => {
  const { add } = setup();
  await openDocument();
  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  fireEvent.click(within(dialog).getByRole('button', { name: '选择参考图 @图1' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '选择商品实拍' }));
  const picker = await screen.findByRole('dialog', { name: '选择商品实拍' });
  fireEvent.click(within(picker).getByRole('button', { name: '实拍 1' }));
  fireEvent.click(within(picker).getByRole('button', { name: '添加 1 张' }));
  const reference = within(dialog).getByRole('region', { name: '编号参考图' });
  expect(reference.querySelector('img')).toHaveAttribute('src', '/api/v1/products/cup/photos/photo/preview');
  expect(within(reference).getByText('商品实拍 1')).toBeVisible();
  expect(within(dialog).getByRole('status')).not.toHaveTextContent('待补参考图');
  fireEvent.click(within(reference).getByRole('button', { name: '移除 @图1 的绑定' }));
  expect(within(dialog).getByRole('status')).toHaveTextContent('2 项待补参考图');
  expect(reference.querySelector('img')).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: '添加 3 个图片项' }));
  await waitFor(() => expect(add).toHaveBeenCalled());
  expect(add.mock.calls[0][0]).toMatchObject({ bindings: [] });
});

test.each([
  ['历史生成', '历史商品图', { kind: 'result', source_id: 'result', source_version: 3, file_version: 2 }],
  ['我上传的', '我的商品图.png', { kind: 'upload', source_id: 'upload-file', file_version: 4 }],
])('binds a numbered reference from the shared asset library source %s', async (source, name, asset) => {
  const { add } = setup();
  await openDocument();
  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  const referenceTrigger = within(dialog).getByRole('button', { name: '选择参考图 @图1' });
  fireEvent.click(referenceTrigger);
  fireEvent.click(await screen.findByRole('menuitem', { name: '资产库' }));
  const library = within(screen.getByRole('dialog', { name: '资产库' }));
  fireEvent.click(library.getByRole('button', { name: source }));
  fireEvent.click(await library.findByRole('button', { name }));
  fireEvent.click(library.getByRole('button', { name: '添加为参考' }));
  expect(screen.queryByRole('dialog', { name: '资产库' })).not.toBeInTheDocument();
  expect(within(dialog).getByRole('region', { name: '编号参考图' })).toHaveTextContent(name);
  fireEvent.click(within(dialog).getByRole('button', { name: '添加 3 个图片项' }));
  await waitFor(() => expect(add).toHaveBeenCalledWith(expect.objectContaining({
    bindings: [expect.objectContaining({ number: 1, usage: 'expression', ...asset })],
  })));
});

test('keeps product selection and automatically uses main when multiple purposes are available', async () => {
  setup({ task: {
    ...task,
    products: [...task.products, { ...task.products[0], id: 'cup2', name: '随行杯', sku: '002' }],
    positions: [...task.positions,
      { id: 'slot2', purpose: 'main', product_id: 'cup2', status: 'unfilled' },
      { id: 'detail', purpose: 'detail', product_id: 'cup', status: 'unfilled' },
    ],
  } });
  await openDocument();
  const dialog = screen.getByRole('dialog', { name: '确认导入图片项' });
  fireEvent.change(within(dialog).getByRole('combobox', { name: '商品（SKU）' }), { target: { value: 'cup' } });
  expect(within(dialog).queryByRole('combobox', { name: '用途' })).not.toBeInTheDocument();
  expect(within(dialog).getByText('主图', { exact: true })).toBeVisible();
  expect(within(dialog).getByRole('button', { name: '添加 3 个图片项' })).toBeEnabled();
});

test('closes on Escape without changing drafts and hides import for viewers', async () => {
  const { add } = setup();
  const trigger = await openDocument();
  fireEvent(screen.getByRole('dialog', { name: '确认导入图片项' }), new Event('cancel', { cancelable: true }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(trigger).toHaveFocus();
  expect(add).not.toHaveBeenCalled();
  cleanup();
  setup({ viewer: { ...session, permissions: ['view'] } });
  await screen.findByText('现有草稿');
  expect(screen.queryByRole('button', { name: '导入提示词' })).toBeNull();
});
