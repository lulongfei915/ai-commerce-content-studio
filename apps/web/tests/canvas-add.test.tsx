import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Canvas } from '../src/features/canvas/api';
import { CanvasPage } from '../src/features/canvas/CanvasPage';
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

function fixture(products = [cup], purposes: Draft['purpose'][] = ['detail'], canvas = emptyCanvas) {
  const onCreate = vi.fn(async () => undefined);
  const positions = products.flatMap((product) => purposes.map((purpose) => ({
    id: `${product.id}:${purpose}`, product_id: product.id, purpose,
  }))) as Task['positions'];
  function CanvasFixture() {
    const [busy, setBusy] = useState(false);
    return (
      <CanvasPage
        task={{ id: 'task', name: '新品', status: 'active', version: 1, products, positions }}
        categories={[]}
        session={{
          user_id: 'person', email: 'studio@example.test',
          tenant: { id: 'company', slug: 'studio', name: 'Studio' },
          role: 'designer', permissions: ['view', 'create'], csrf_token: 'csrf-test',
        }}
        active="" drafts={[]} edits={{}} busy={busy} onBusy={setBusy}
        canvas={canvas} reload={async () => canvas} onReferenceSaved={noop} onReady={noop}
        onSaved={noop} onSelect={noop} onEdit={noop} onDiscard={noop}
        onSpatialDirty={noop} onCreate={onCreate}
      />
    );
  }
  render(<CanvasFixture />);
  return onCreate;
}

test('a single SKU is shown as a static label', async () => {
  fixture();
  await screen.findByText('001 · 咖啡杯');
  expect(screen.queryByRole('button', { name: /画布 SKU/ })).not.toBeInTheDocument();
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
  expect(tools.queryByRole('button', { name: '节点列表' })).not.toBeInTheDocument();
  const list = screen.getByRole('button', { name: '节点列表' });
  expect(list).toHaveAttribute('aria-expanded', 'false');
  fireEvent.pointerOver(list, { pointerType: 'mouse' });
  await screen.findByRole('dialog', { name: '节点列表' });
  fireEvent.click(list);
  const dialog = screen.getByRole('dialog', { name: '节点列表' });
  const panel = within(dialog);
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
  fireEvent.click(await screen.findByRole('button', { name: '选择商品实拍' }));
  const picker = await screen.findByRole('dialog', { name: '选择商品实拍' });
  expect(within(picker).getByText('001 · 咖啡杯')).toBeInTheDocument();
  expect(within(picker).queryByRole('combobox')).not.toBeInTheDocument();
  expect(picker).toHaveAttribute('aria-modal', 'false');
});
