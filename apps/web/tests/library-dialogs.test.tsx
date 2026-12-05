import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Session } from '../src/features/auth/session';
import type { Draft, Reference } from '../src/features/creation/api';
import type { TaskResult } from '../src/features/creation/results';
import type { Task } from '../src/features/tasks/api';
import { CompanyResults } from '../src/features/tasks/CompanyResults';

const item: TaskResult = {
  version_id: 'asset-version', asset_id: 'asset', task_id: 'source', task_name: '棚拍素材',
  creation_id: 'source-draft', execution_id: 'execution', product_id: 'mug', purpose: 'main',
  label: '41e37277-6d09-4d5b-9784-fafeda4eb62d.png', sku: 'MUG-001', version: 2,
  status: 'approved', media: 'image', file_id: 'file', file_version: 3, previewable: true, referenceable: true,
};
const product = {
  id: 'mug', name: '陶瓷杯', sku: item.sku, category: 'home' as const, facts: {}, photos: [],
  fact_version: 1, version: 1, readiness: {},
};
const task: Task = {
  id: 'target', name: '双十二素材', status: 'draft', version: 4, products: [product],
  positions: [
    { id: 'main', product_id: 'mug', purpose: 'main', status: 'unfilled' },
    { id: 'detail', product_id: 'mug', purpose: 'detail', status: 'unfilled' },
  ],
};
const session: Session = {
  role: 'designer', csrf_token: 'test', permissions: ['view', 'create'],
  email: 'designer@example.test', user_id: 'designer',
  tenant: { id: 't', name: '测试公司', slug: 't' },
};
const quick: Draft = {
  id: 'quick', task_id: task.id, product_id: 'mug', purpose: 'main', slot: 'quick',
  entry: 'quick', prompt: '桌面自然光', version: 5, references: [],
  template_id: null, template_version: null,
  parameters: { provider: 'ark', model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 },
};
const old: Reference = {
  id: 'old', kind: 'upload', source_id: 'old-source', origin: 'independent', usage: 'expression',
  file_id: 'old-file', file_version: 1, source_version: 1, label: '旧版自然光参考', media: 'image',
};
const batch: Draft = { ...quick, id: 'batch', entry: 'batch', prompt: '批量草稿', references: [old] };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openLibrary(targets: Draft[], current = task, rejectFirstWrite = false) {
  const writes = vi.fn();
  const onReferenced = vi.fn();
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.includes('/assets?')) return Response.json([item]);
    if (url.endsWith('/adoption')) return Response.json(null);
    if (url.endsWith('/source')) return Response.json({
      task: item.task_name, product: `${product.name} · ${product.sku}`, status: item.status,
      creator: 'retired-49cc11f6-9ab0-4e48-be67-39823d601fde', template: '商品主图 · V3',
      evidence: '商品事实 V1 · 0 份商品实拍 · 2 份输入引用', referenceable: true,
    });
    if (url.includes('/reference-targets?')) return Response.json(targets);
    if (init?.method === 'POST') {
      writes(url, JSON.parse(String(init.body)));
      if (rejectFirstWrite && writes.mock.calls.length === 1) {
        return Response.json({ detail: 'reference_version_invalid' }, { status: 409 });
      }
      if (url.endsWith('/reference-draft')) return Response.json({ draft: quick, task });
      return Response.json(targets.find((draft) => url.endsWith(`/${draft.id}/references`)));
    }
    return new Response(null, { status: 404 });
  });
  render(<CompanyResults review={false} current={current} session={session} onReturn={() => {}}
    onReferenced={onReferenced} />);
  fireEvent.click(screen.getByRole('button', { name: '公司素材' }));
  const action = await screen.findByRole('button', { name: '引用至制作' });
  return { writes, onReferenced, action };
}

test('directly appends to the only eligible draft without opening a dialog', async () => {
  const { action, writes, onReferenced } = await openLibrary([quick]);
  fireEvent.click(action);
  await waitFor(() => expect(onReferenced).toHaveBeenCalledWith(quick));
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes).toHaveBeenCalledWith(expect.stringMatching(/\/quick\/references$/), {
    expected_version: 5, kind: 'result', source_id: item.version_id,
    source_version: item.version, file_version: item.file_version, company_library: true,
  });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByText('已引用至草稿')).toBeVisible();
});

test('a failed direct write waits for explicit confirmation before retrying', async () => {
  const { action, writes, onReferenced } = await openLibrary([quick], task, true);
  fireEvent.click(action);
  const dialog = within(await screen.findByRole('dialog', { name: '引用到当前制作' }));
  expect(await dialog.findByRole('alert')).toBeVisible();
  const retry = await dialog.findByRole('button', { name: '确认引用' });
  await waitFor(() => expect(retry).toBeEnabled());
  expect(writes).toHaveBeenCalledTimes(1);
  fireEvent.click(retry);
  await waitFor(() => expect(onReferenced).toHaveBeenCalledWith(quick));
  expect(writes).toHaveBeenCalledTimes(2);
});

test('only warns about replacements when the selected batch draft has replaceable references', async () => {
  const { action, writes } = await openLibrary([quick, batch]);
  fireEvent.click(action);
  const dialog = within(await screen.findByRole('dialog', { name: '引用到当前制作' }));
  const select = dialog.getByRole('combobox', { name: '引用至' });
  expect(dialog.queryByText(/将替换/)).not.toBeInTheDocument();
  fireEvent.change(select, { target: { value: 'batch' } });
  expect(dialog.getByText(/将替换.*旧版自然光参考/)).toBeVisible();
  expect(writes).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: '替换并引用' }));
  await waitFor(() => expect(writes).toHaveBeenCalledWith(
    expect.stringMatching(/\/batch\/references$/), expect.objectContaining({ expected_version: 5 }),
  ));
});

test('confirms a replacement even when the affected batch draft is the only target', async () => {
  const { action, writes } = await openLibrary([batch]);
  fireEvent.click(action);
  const dialog = within(await screen.findByRole('dialog', { name: '引用到当前制作' }));
  expect(dialog.getByText(/将替换.*旧版自然光参考/)).toBeVisible();
  expect(dialog.queryByRole('combobox')).not.toBeInTheDocument();
  expect(writes).not.toHaveBeenCalled();
});

test('names the product and the delivery positions before expanding a task', async () => {
  const current = {
    ...task, products: [{ ...product, id: 'other' }],
    positions: task.positions.map((position) => ({ ...position, product_id: 'other' })),
  };
  const { action, writes, onReferenced } = await openLibrary([], current);
  fireEvent.click(action);
  const dialog = within(await screen.findByRole('dialog', { name: '引用到当前制作' }));
  expect(await dialog.findByText(/陶瓷杯.*主图、详情素材.*交付位置/)).toBeVisible();
  expect(dialog.getByText(task.name)).toBeVisible();
  expect(dialog.queryByText(item.sku, { exact: false })).not.toBeInTheDocument();
  expect(writes).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: '加入商品并引用' }));
  await waitFor(() => expect(onReferenced).toHaveBeenCalledWith(quick));
  expect(writes).toHaveBeenCalledWith(
    expect.stringMatching(/\/reference-draft$/), expect.objectContaining({ add_product: true }),
  );
});

test('shows a readable asset summary and reveals provenance on demand', async () => {
  await openLibrary([]);
  fireEvent.click(screen.getByRole('button', { name: '查看素材详情' }));
  const dialog = within(screen.getByRole('dialog', { name: '公司素材详情' }));
  expect(dialog.getByRole('img', { name: '主图' })).toBeVisible();
  expect(dialog.getByText('主图 · V2')).toBeVisible();
  expect(await dialog.findByText(product.name)).toBeVisible();
  expect(dialog.getByText(item.task_name!)).toBeVisible();
  expect(dialog.getByText('已批准，可作为表达参考')).toBeVisible();
  expect(dialog.queryByText(item.label, { exact: false })).not.toBeInTheDocument();
  expect(dialog.getByText(item.sku, { exact: true })).not.toBeVisible();
  expect(dialog.getByText('输入依据')).not.toBeVisible();
  fireEvent.click(dialog.getByText('来源与版本', { exact: true }));
  expect(await dialog.findByText('历史成员')).toBeVisible();
  expect(dialog.getByText('商品事实 V1 · 2 份输入引用')).toBeVisible();
  expect(dialog.queryByText(/retired-/)).not.toBeInTheDocument();
  expect(dialog.getAllByRole('button', { name: '关闭' })).toHaveLength(1);
});
