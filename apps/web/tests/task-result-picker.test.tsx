import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Reference } from '../src/features/creation/api';
import { TaskResultPicker } from '../src/features/creation/TaskResultPicker';
import type { TaskResult } from '../src/features/creation/results';
import type { Task } from '../src/features/tasks/api';

const cup: Task['products'][number] = {
  id: 'cup', sku: 'CUP-001', name: '咖啡杯', category: 'home', version: 1,
  fact_version: 1, facts: {}, photos: [], readiness: {},
};
const bag = { ...cup, id: 'bag', sku: 'BAG-002', name: '帆布袋' };
const task: Task = { id: 'task', name: '商品素材', status: 'draft', version: 1, products: [cup, bag], positions: [] };
const item: TaskResult = {
  asset_id: 'asset', version_id: 'result', task_id: 'task', product_id: cup.id, sku: '',
  label: '00be375f-bb69-449d-ae59-0b6324e37bc4.png', purpose: 'main', media: 'image',
  status: 'approved', version: 3, file_version: 4, file_id: 'file',
  execution_id: 'execution', creation_id: 'source', previewable: true, referenceable: true,
};

const props = {
  task, productId: cup.id, draftId: 'draft', allowVideo: true, canPlayVideo: true, references: [],
  onReference: () => {},
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('opens on the current product with a readable title and the exact saved version selected', async () => {
  const other = { ...item, product_id: bag.id, version_id: 'other', display_name: '亚麻陈列' };
  const onReference = vi.fn();
  vi.stubGlobal('fetch', async () => Response.json([other, item]));
  render(<TaskResultPicker {...props} onReference={onReference} />);

  const list = await screen.findByRole('list', { name: '任务作品' });
  const row = within(list).getByRole('button', { name: /咖啡杯 · 主图/ });
  expect(row).toHaveAttribute('aria-pressed', 'true');
  expect(row).not.toHaveTextContent(item.label);
  expect(within(list).queryByText('亚麻陈列')).not.toBeInTheDocument();
  const preview = screen.getByRole('region', { name: '作品预览' });
  expect(within(preview).getByRole('img')).toHaveAttribute('src', expect.stringContaining('file_version=4&source_version=3'));
  fireEvent.click(screen.getByRole('button', { name: '引用到此项' }));
  expect(onReference).toHaveBeenCalledWith(item);
});

test('searches by filename or SKU and disables cross-product references', async () => {
  vi.stubGlobal('fetch', async () => Response.json([
    item,
    { ...item, product_id: bag.id, version_id: 'other', label: 'linen.png', display_name: '亚麻陈列' },
  ]));
  render(<TaskResultPicker {...props} onReference={vi.fn()} />);

  const search = await screen.findByRole('searchbox', { name: '搜索作品' });
  fireEvent.change(search, { target: { value: ' 00BE375F ' } });
  expect(screen.getByRole('list')).toBeVisible();
  fireEvent.change(search, { target: { value: 'bag-002' } });
  expect(screen.getByText('没有匹配的作品')).toBeVisible();
  expect(screen.getByRole('button', { name: '引用到此项' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '全部作品' }));
  fireEvent.click(within(screen.getByRole('list')).getByRole('button', { name: /亚麻陈列/ }));
  expect(screen.getByText('仅可引用当前商品的作品')).toBeVisible();
  expect(screen.getByRole('button', { name: '引用到此项' })).toBeDisabled();
});

test('explains why a pending or already referenced work cannot be added', async () => {
  const pending = { ...item, version_id: 'pending', display_name: '待审样图', status: 'pending_review', referenceable: false };
  const reference: Reference = {
    id: 'ref', kind: 'result', source_id: item.version_id, source_version: 3, file_version: 4,
    usage: 'expression', origin: 'independent', file_id: 'file', label: item.label, media: 'image',
  };
  vi.stubGlobal('fetch', async () => Response.json([{ ...pending, file_id: 'pending-file' }, item]));
  render(<TaskResultPicker {...props} references={[reference]} />);

  const list = await screen.findByRole('list', { name: '任务作品' });
  fireEvent.click(within(list).getByRole('button', { name: /待审样图/ }));
  expect(screen.getByText('作品批准后可引用')).toBeVisible();
  expect(screen.getByRole('button', { name: '引用到此项' })).toBeDisabled();
  fireEvent.click(within(list).getByRole('button', { name: /咖啡杯 · 主图/ }));
  expect(screen.getByRole('button', { name: '已添加' })).toBeDisabled();
});

test('blocks video and self references for a batch image item', async () => {
  vi.stubGlobal('fetch', async () => Response.json([
    { ...item, version_id: 'video', display_name: '展示视频', media: 'video', purpose: 'video' },
    { ...item, version_id: 'self', display_name: '本项输出', creation_id: 'draft' },
  ]));
  render(<TaskResultPicker {...props} draftId="draft" allowVideo={false} onReference={vi.fn()} />);

  const list = await screen.findByRole('list', { name: '任务作品' });
  fireEvent.click(within(list).getByRole('button', { name: /展示视频/ }));
  expect(screen.getByText('图片项仅支持引用图片')).toBeVisible();
  expect(screen.getByRole('button', { name: '引用到此项' })).toBeDisabled();
  fireEvent.click(within(list).getByRole('button', { name: /本项输出/ }));
  expect(screen.getByText('不能引用此项自身的作品')).toBeVisible();
  expect(screen.getByRole('button', { name: '引用到此项' })).toBeDisabled();
});

test('retries after loading fails and preserves the empty task state', async () => {
  let reads = 0;
  vi.stubGlobal('fetch', async () => ++reads === 1
    ? Response.json({ detail: 'server_error' }, { status: 500 }) : Response.json([]));
  render(<TaskResultPicker {...props} />);
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  expect(await screen.findByText('暂无任务作品')).toBeVisible();
});
