import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Canvas } from '../src/features/canvas/api';
import { CanvasPage } from '../src/features/canvas/CanvasPage';
import type { CreativeCase } from '../src/features/cases/api';
import type { Draft } from '../src/features/creation/api';
import type { Product } from '../src/features/products/api';
import type { Task } from '../src/features/tasks/api';

const cup: Product = {
  id: 'cup', sku: '001', name: '咖啡杯', category: 'home', version: 1,
  fact_version: 1, facts: {}, photos: [], readiness: {},
};
const bottle = { ...cup, id: 'bottle', sku: '002', name: '玻璃瓶' };
const noop = () => {};
const emptyCanvas: Canvas = {
  nodes: [], creations: [], edges: [], layout: { version: 1, positions: [] },
  viewport: { version: 1, x: 0, y: 0, zoom: 1 },
};

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('fetch', async () => Response.json(emptyCanvas));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fixture(products = [cup], purposes: Draft['purpose'][] = ['detail'], canvas = emptyCanvas,
  { manage = false, download = false, onOpenCases }: {
    manage?: boolean; download?: boolean; onOpenCases?: () => void;
  } = {}) {
  const onCreate = vi.fn(async () => undefined);
  const positions = products.flatMap((product) => purposes.map((purpose) => ({
    id: `${product.id}:${purpose}`, product_id: product.id, purpose,
  }))) as Task['positions'];
  function CanvasFixture() {
    const [busy, setBusy] = useState(false);
    return (
      <CanvasPage
        task={{ id: 'task', name: '新品', status: 'active', version: 1, products, positions }}
        categories={[{ id: 'home', label: '家居日用', fields: [] }]}
        session={{
          user_id: 'person', email: 'studio@example.test',
          tenant: { id: 'company', slug: 'studio', name: 'Studio' },
          role: manage ? 'admin' : 'designer',
          permissions: ['view', 'create', ...(manage ? ['manage' as const] : []), ...(download ? ['download' as const] : [])],
          csrf_token: 'csrf-test',
        }}
        active="" drafts={[]} edits={{}} busy={busy} onBusy={setBusy}
        canvas={canvas} reload={async () => canvas} onReferenceSaved={noop} onReady={noop}
        onSaved={noop} onSelect={noop} onEdit={noop} onDiscard={noop}
        onSpatialDirty={noop} onCreate={onCreate} onOpenCases={onOpenCases}
      />
    );
  }
  render(<CanvasFixture />);
  return onCreate;
}

test('a single-product canvas hides SKU context in its header', async () => {
  fixture();
  await screen.findByRole('button', { name: '缩放' });
  expect(screen.queryByText('001 · 咖啡杯')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /画布 SKU/ })).not.toBeInTheDocument();
});

test('a saved canvas hides the save status', async () => {
  fixture();
  await screen.findByRole('button', { name: '缩放' });
  expect(screen.queryByText('已保存', { exact: true })).not.toBeInTheDocument();
});

test('an empty canvas offers the four generation entries in order', async () => {
  fixture();
  const start = within(await screen.findByRole('group', { name: '开始创作' }));
  expect(start.getAllByRole('button').map((button) => button.textContent)).toEqual([
    '生成文本', '图片生成', '视频生成', '音频生成',
  ]);
  expect(start.getByRole('button', { name: '生成文本' })).toBeDisabled();
});

test('an image node inherits the only image purpose in the delivery scope', async () => {
  const create = fixture();
  fireEvent.click(await screen.findByRole('button', { name: '图片生成' }));
  expect(create).toHaveBeenCalledWith(cup.id, 'detail', true);
});

test('a known SKU creates a video node in one click', async () => {
  const create = fixture();
  fireEvent.click(await screen.findByRole('button', { name: '视频生成' }));
  expect(create).toHaveBeenCalledWith(cup.id, 'video', true);
});

test('all-SKU view requires an explicit product before creating a video node', async () => {
  const create = fixture([cup, bottle]);
  fireEvent.click(await screen.findByRole('button', { name: /画布 SKU/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '全部 SKU' }));
  fireEvent.click(screen.getByRole('button', { name: '视频生成' }));
  expect(create).not.toHaveBeenCalled();
  const chooser = await screen.findByRole('dialog', { name: '选择商品 SKU' });
  fireEvent.click(within(chooser).getByRole('button', { name: '002 · 玻璃瓶' }));
  expect(create).toHaveBeenCalledWith(bottle.id, 'video', true);
  expect(screen.getByRole('button', { name: /画布 SKU.*全部 SKU/ })).toBeInTheDocument();
});

test('two image purposes are chosen before creating the node', async () => {
  const create = fixture([cup], ['main', 'detail']);
  fireEvent.click(await screen.findByRole('button', { name: '图片生成' }));
  expect(create).not.toHaveBeenCalled();
  const chooser = await screen.findByRole('dialog', { name: '选择图片用途' });
  fireEvent.click(within(chooser).getByRole('button', { name: '主图' }));
  expect(create).toHaveBeenCalledWith(cup.id, 'main', true);
});

test('the add menu groups the same material sources as quick creation', async () => {
  fixture();
  fireEvent.click(await screen.findByRole('button', { name: '添加节点' }));
  const menu = within(screen.getByRole('group', { name: '添加节点' }));
  expect(menu.queryByRole('button', { name: '选择图片用途' })).not.toBeInTheDocument();
  expect(menu.queryByRole('button', { name: '本任务作品' })).not.toBeInTheDocument();
  for (const name of ['选择商品实拍', '从案例灵感选取', '本地上传']) {
    expect(menu.getByRole('button', { name })).toBeVisible();
  }
  expect(screen.queryByRole('button', { name: /^任务作品$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^仅显示选中关系$/ })).not.toBeInTheDocument();
});

const caseImage: CreativeCase = {
  id: 'case-one', name: '咖啡杯自然光', category: 'home', media: 'image',
  source: '公司素材', usage_scope: '公司内部 AI 创作参考', usage_purposes: ['main'],
  version: 1, file_version: 1, file_id: 'image-file',
};

async function openCasePicker() {
  fireEvent.click(await screen.findByRole('button', { name: '添加节点' }));
  fireEvent.click(screen.getByRole('button', { name: '从案例灵感选取' }));
  return within(await screen.findByRole('dialog', { name: '案例灵感' }));
}

test('case picker retries with the selected filters and can clear a no-match search', async () => {
  let fail = true;
  const request = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost');
    if (!url.pathname.endsWith('/cases')) return Response.json(emptyCanvas);
    if (url.searchParams.get('media') === 'video' && fail) {
      return Response.json({}, { status: 503 });
    }
    return Response.json({ items: url.searchParams.get('media') ? [] : [caseImage], next_cursor: null });
  });
  vi.stubGlobal('fetch', request);
  fixture();
  const picker = await openCasePicker();
  await picker.findByRole('heading', { name: caseImage.name });
  fireEvent.change(picker.getByRole('combobox', { name: '筛选案例品类' }), { target: { value: 'home' } });
  const search = picker.getByRole('searchbox', { name: '搜索案例名称或来源' });
  fireEvent.change(search, { target: { value: '杯' } });
  fireEvent.submit(search.closest('form')!);
  fireEvent.click(picker.getByRole('button', { name: '视频' }));
  expect(await picker.findByRole('alert')).toHaveTextContent('案例加载失败');
  fail = false;
  fireEvent.click(picker.getByRole('button', { name: '重试' }));
  const retried = new URL(request.mock.calls.at(-1)![0], 'http://localhost');
  expect(Object.fromEntries(retried.searchParams)).toEqual({ q: '杯', category: 'home', media: 'video' });
  fireEvent.click(await picker.findByRole('button', { name: '清除筛选' }));
  expect(search).toHaveValue('');
  expect(picker.getByRole('button', { name: '全部' })).toHaveAttribute('aria-pressed', 'true');
  expect(await picker.findByRole('heading', { name: caseImage.name })).toBeVisible();
});

test('an empty case library offers a management link only to authorized users', async () => {
  vi.stubGlobal('fetch', async (input: string) => Response.json(input.includes('/cases') ? { items: [] } : emptyCanvas));
  fixture();
  let picker = await openCasePicker();
  expect(await picker.findByText('公司案例库还没有案例')).toBeVisible();
  expect(picker.queryByRole('button', { name: '前往案例库' })).not.toBeInTheDocument();
  cleanup();
  const onOpenCases = vi.fn();
  fixture([cup], ['detail'], emptyCanvas, { manage: true, onOpenCases });
  picker = await openCasePicker();
  fireEvent.click(await picker.findByRole('button', { name: '前往案例库' }));
  expect(onOpenCases).toHaveBeenCalledOnce();
});

test.each([false, true])('case video preview respects download permission (%s)', async (download) => {
  const item: CreativeCase = { ...caseImage, name: '场景视频', media: 'video' };
  vi.stubGlobal('fetch', async (input: string) => Response.json(input.includes('/cases') ? { items: [item] } : emptyCanvas));
  fixture([cup], ['detail'], emptyCanvas, { download });
  const picker = await openCasePicker();
  fireEvent.click(await picker.findByRole('button', { name: `预览 ${item.name}` }));
  const preview = within(await screen.findByRole('dialog', { name: item.name }));
  if (download) {
    expect(preview.getByLabelText('场景视频预览')).toHaveAttribute('src', '/api/v1/cases/case-one/preview');
  } else {
    expect(preview.getByText('当前账号无法播放此视频')).toBeVisible();
    expect(preview.queryByLabelText('场景视频预览')).not.toBeInTheDocument();
  }
});

test('only authorized cases can be added to the canvas layout', async () => {
  const locked: CreativeCase = { ...caseImage, id: 'locked', name: '外部案例', usage_scope: null, usage_purposes: [] };
  const request = vi.fn(async (input: string, init?: RequestInit) => {
    if (input.includes('/cases')) return Response.json({ items: [locked, caseImage] });
    if (input.endsWith('/layout')) return Response.json({ ...JSON.parse(String(init?.body)), version: 2 });
    return Response.json(emptyCanvas);
  });
  vi.stubGlobal('fetch', request);
  fixture();
  const picker = await openCasePicker();
  expect(await picker.findByText('仅供浏览')).toBeVisible();
  const lockedCard = within(picker.getByRole('article', { name: locked.name }));
  expect(lockedCard.getByRole('button', { name: '添加到画布' })).toBeDisabled();
  fireEvent.click(within(picker.getByRole('article', { name: caseImage.name }))
    .getByRole('button', { name: '添加到画布' }));
  expect(screen.queryByRole('dialog', { name: '案例灵感' })).not.toBeInTheDocument();
  await vi.waitFor(() => {
    const saved = request.mock.calls.find(([url]) => url.endsWith('/layout'));
    expect(JSON.parse(String(saved?.[1]?.body)).positions).toEqual([
      expect.objectContaining({ id: `case:${caseImage.id}` }),
    ]);
  });
});

test('the empty node list shows a decorative icon and no add action', async () => {
  fixture();
  fireEvent.click(await screen.findByRole('button', { name: '节点列表' }));
  const panel = within(await screen.findByRole('dialog', { name: '节点列表' }));
  const message = panel.getByText('暂无节点');
  expect(message).toBeVisible();
  expect(within(message.parentElement!).getByRole('img', { hidden: true })).toHaveAttribute('aria-hidden', 'true');
  expect(panel.queryByRole('button', { name: '添加节点' })).not.toBeInTheDocument();
});

test('the independent node list toggles without changing the hand tool mode', async () => {
  const result: Canvas['nodes'][number] = {
    id: 'result:output', kind: 'result', source_id: 'output', product_id: 'cup',
    media: 'image', status: 'candidate', label: 'opaque.png',
    file_id: 'output', file_version: 1, previewable: true, referenceable: true,
  };
  fixture([cup, bottle], ['detail'], { ...emptyCanvas, nodes: [
    result,
    { ...result, id: 'result:other', product_id: 'bottle' },
    { id: 'creation:audio', kind: 'creation', source_id: 'audio', media: 'audio',
      label: '音频生成', status: 'draft', product_id: 'cup', previewable: false, referenceable: false },
  ] });
  const tools = within(await screen.findByLabelText('画布工具'));
  const hand = tools.getByRole('button', { name: '抓手工具' });
  fireEvent.click(hand);
  expect(screen.queryByText(/\d+ 个节点/)).not.toBeInTheDocument();
  expect(tools.queryByRole('button', { name: '节点列表' })).not.toBeInTheDocument();
  const list = screen.getByRole('button', { name: '节点列表' });
  expect(list).toHaveAttribute('aria-expanded', 'false');
  fireEvent.pointerOver(list, { pointerType: 'mouse' });
  await screen.findByRole('dialog', { name: '节点列表' });
  fireEvent.click(list);
  const dialog = screen.getByRole('dialog', { name: '节点列表' });
  const panel = within(dialog);
  expect(panel.getByText('2 个节点')).toBeVisible();
  expect(panel.queryByLabelText('作品预览')).not.toBeInTheDocument();
  expect(panel.getAllByRole('listitem').map((item) => item.dataset.nodeId))
    .toEqual(['result:output', 'creation:audio']);
  const row = await panel.findByRole('button', { name: /图片1/ });
  fireEvent.pointerOver(row, { pointerType: 'mouse' });
  expect(panel.getByRole('img', { name: '图片1' })).toHaveAttribute('src', expect.stringContaining('detailed=true'));
  expect(panel.queryByRole('button', { name: '引用到画布' })).not.toBeInTheDocument();
  fireEvent.pointerOut(row.closest('li')!, { relatedTarget: dialog });
  expect(panel.queryByRole('group', { name: '作品预览' })).not.toBeInTheDocument();
  fireEvent.pointerOver(row, { pointerType: 'mouse' });
  const actions = within(row.closest('li')!).getByRole('group', { name: '作品操作' });
  expect(within(actions).getByRole('button', { name: '定位到画布' })).toBeInTheDocument();
  expect(within(panel.getByRole('group', { name: '作品预览' })).queryByRole('button', { name: '更多操作' })).not.toBeInTheDocument();
  expect(panel.queryByRole('menu')).not.toBeInTheDocument();
  fireEvent.click(within(actions).getByRole('button', { name: '更多操作' }));
  expect(await panel.findByRole('menu')).toHaveTextContent(/重命名.*复制.*下载.*删除/);
  expect(panel.getAllByRole('menuitem').every((item) => item.getAttribute('aria-disabled') !== 'true')).toBe(true);
  expect(panel.queryByRole('group', { name: '作品预览' })).not.toBeInTheDocument();
  expect(list).toHaveAttribute('aria-expanded', 'true');
  expect(list).toHaveAttribute('aria-controls', dialog.id);
  expect(hand).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(panel.getByRole('button', { name: '关闭节点列表' }), { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: '节点列表' })).not.toBeInTheDocument();
  expect(list).toHaveAttribute('aria-expanded', 'false');
  expect(hand).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: /画布 SKU/ }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '全部 SKU' }));
  fireEvent.click(list);
  expect(within(await screen.findByRole('dialog', { name: '节点列表' })).getByText('3 个节点')).toBeVisible();
});

test('the zoom control opens the requested display options', async () => {
  fixture();
  fireEvent.click(await screen.findByRole('button', { name: '缩放' }));
  const panel = within(screen.getByRole('group', { name: '画布缩放' }));
  expect(panel.getByRole('spinbutton', { name: '缩放倍率' })).toHaveValue(100);
  expect(panel.getAllByRole('button').map((button) => button.textContent)).toEqual([
    '放大', '缩小', '适合屏幕', '缩放至 50%', '缩放至 100%',
  ]);
});

test('the material picker displays product context without repeating the SKU selector', async () => {
  fixture();
  fireEvent.click(await screen.findByRole('button', { name: '添加节点' }));
  const menu = within(screen.getByRole('group', { name: '添加节点' }));
  fireEvent.click(menu.getByRole('button', { name: '选择商品实拍' }));
  const picker = await screen.findByRole('dialog', { name: '选择商品实拍' });
  expect(within(picker).getByText('001 · 咖啡杯')).toBeInTheDocument();
  expect(within(picker).queryByRole('combobox')).not.toBeInTheDocument();
  expect(picker).toHaveAttribute('aria-modal', 'false');
});
