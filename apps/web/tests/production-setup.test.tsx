import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../src/app/App';
import { TaskSetup } from '../src/features/tasks/TaskSetup';
import type { Task } from '../src/features/tasks/api';

const selectedProduct = {
  id: 'red',
  sku: 'SHOE-RED',
  name: '红色帆布鞋',
  category: 'apparel',
  version: 1,
  fact_version: 1,
  facts: {},
  photos: [],
  readiness: { main: ['photo_required'] },
};
const session = {
  user_id: 'person',
  email: 'studio@example.test',
  tenant: { id: 'company', slug: 'studio', name: '造物电商' },
  role: 'designer',
  permissions: ['view', 'create'],
  csrf_token: 'csrf-test',
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

test('an empty workbench starts creation in the selected mode without showing sample results', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url) => {
    switch (String(url).split('?')[0]) {
      case '/api/v1/me':
        return Response.json(session);
      case '/api/v1/tasks':
      case '/api/v1/products':
        return Response.json({ items: [], next_cursor: null });
      default:
        return Response.json([]);
    }
  }));
  render(<App />);

  const nav = await screen.findByRole('navigation', { name: '工作区' });
  for (const mode of ['快捷生成', '画布', '批量制作']) {
    fireEvent.click(within(nav).getByRole('button', { name: mode }));
    fireEvent.click(await screen.findByRole('button', { name: '新建制作' }));
    const setup = screen.getByRole('dialog', { name: '新建制作' });
    expect(within(setup).getByRole('radio', { name: mode })).toBeChecked();
    expect(within(setup).getByRole('button', { name: `进入${mode}` })).toBeDisabled();
    expect(await within(setup).findByText('还没有可用商品')).toBeVisible();
    expect(within(setup).queryByText('尚未选择商品')).not.toBeInTheDocument();
    fireEvent.click(within(setup).getByRole('button', { name: '取消' }));
  }
  expect(screen.queryByText('原型示例')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '查看全部任务' }));
  expect(screen.getByRole('heading', { name: '全部任务' })).toBeVisible();
  const table = screen.getByRole('table', { name: '任务进度' });
  expect(within(table).getByRole('columnheader', { name: '交付配齐' })).toBeVisible();
  expect(await within(table).findByRole('cell', { name: '暂无任务' })).toBeVisible();

  const search = screen.getByRole('searchbox', { name: '搜索任务、商品或 SKU' });
  fireEvent.change(search, { target: { value: '不存在的 SKU' } });
  fireEvent.submit(screen.getByRole('search'));
  expect(await within(table).findByText('未找到匹配的任务')).toBeVisible();
  expect(within(table).getByRole('columnheader', { name: '交付配齐' })).toBeVisible();
});

test('starting from a catalog product preselects it and keeps the chosen scope when returning from the editor', async () => {
  let payload: unknown;
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url).split('?')[0];
    switch (path) {
      case '/api/v1/me':
        return Response.json(session);
      case '/api/v1/products/categories':
        return Response.json([{ id: 'apparel', label: '鞋服', fields: [] }]);
      case '/api/v1/products':
        return Response.json({ items: [selectedProduct], next_cursor: null });
      case '/api/v1/tasks':
        if (init?.method === 'POST') {
          payload = JSON.parse(String(init.body));
          return Response.json(
            {
              id: 'task',
              name: '红色帆布鞋',
              status: 'draft',
              version: 1,
              products: [selectedProduct],
              positions: [
                { id: 'position', product_id: 'red', purpose: 'main', status: 'unfilled' },
              ],
            },
            { status: 201 },
          );
        }
        return Response.json({ items: [], next_cursor: null });
      default:
        return new Response(null, { status: 404 });
    }
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);

  const nav = await screen.findByRole('navigation', { name: '工作区' });
  fireEvent.click(within(nav).getByRole('button', { name: '商品资料' }));
  fireEvent.click(await screen.findByRole('button', { name: '用此商品制作' }));
  const setup = screen.getByRole('dialog', { name: '新建制作' });
  expect(await within(setup).findByRole('checkbox', { name: /红色帆布鞋/ })).toBeChecked();
  expect(within(setup).getByRole('checkbox', { name: '商品主图' })).toBeChecked();
  expect(within(setup).getByText('已选 1 件商品')).toBeVisible();
  fireEvent.click(within(setup).getByRole('checkbox', { name: '商品主图' }));
  expect(within(setup).getByRole('radio', { name: '快捷生成' })).toBeChecked();
  expect(within(setup).getByRole('button', { name: '进入快捷生成' })).toBeDisabled();
  fireEvent.click(within(setup).getByRole('checkbox', { name: '商品主图' }));
  fireEvent.click(within(setup).getByRole('radio', { name: '批量制作' }));
  expect(within(setup).queryByText('制作名称')).not.toBeInTheDocument();
  expect(within(setup).queryByRole('textbox', { name: '任务名称' })).not.toBeInTheDocument();
  fireEvent.click(await within(setup).findByRole('button', { name: '添加新商品' }));
  const editor = await screen.findByRole('dialog', { name: '添加新商品' });
  fireEvent.click(within(editor).getByRole('button', { name: '关闭' }));
  expect(within(setup).getByRole('checkbox', { name: /红色帆布鞋/ })).toBeChecked();
  expect(within(setup).getByRole('checkbox', { name: '商品主图' })).toBeChecked();
  expect(within(setup).getByText('红色帆布鞋')).toBeVisible();
  expect(within(setup).getByRole('radio', { name: '批量制作' })).toBeChecked();
  fireEvent.click(within(setup).getByRole('button', { name: '进入批量制作' }));
  expect(await screen.findByRole('heading', { name: '红色帆布鞋', level: 2 })).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: '批量制作' })).toHaveAttribute('aria-current', 'page');
  expect(payload).toEqual({ product_ids: ['red'], contents: ['main'] });
  expect(fetchMock.mock.calls.filter(([url, init]) =>
    url === '/api/v1/tasks' && init?.method === 'POST',
  )).toHaveLength(1);

  expect(screen.queryByRole('button', { name: '新建制作' })).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole('button', { name: '全部任务' }));
  fireEvent.click(screen.getByRole('button', { name: '新建制作' }));
  expect(screen.getByRole('radio', { name: '快捷生成' })).toBeChecked();
});

test('creation omits the name preview and uses the server-assigned product name', async () => {
  const persisted = selectedProduct.name;
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    if (url === '/api/v1/tasks' && init?.method === 'POST') return Response.json({
      id: 'task', name: persisted, status: 'draft', version: 1, products: [selectedProduct], positions: [],
    });
    return Response.json({ items: [selectedProduct], next_cursor: null });
  });
  vi.stubGlobal('fetch', fetchMock);
  const onSave = vi.fn();
  render(<TaskSetup categories={[]} token="csrf-test" onClose={vi.fn()} onSave={onSave} />);

  expect(screen.queryByText('制作名称')).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('checkbox', { name: /红色帆布鞋/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: '详情素材' }));
  expect(screen.queryByText('制作名称')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '进入快捷生成' }));
  const request = fetchMock.mock.calls.find(([url]) => url === '/api/v1/tasks');
  expect(JSON.parse(String(request?.[1]?.body))).toEqual({
    product_ids: ['red'], contents: ['main', 'detail'],
  });
  await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: persisted }), 'quick'));
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/v1/tasks/name-suggestion')).toBe(false);
});

test('the action footer shows what is missing and summarizes the current selection', async () => {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () =>
    Response.json({ items: [selectedProduct], next_cursor: null })));
  render(<TaskSetup categories={[]} token="csrf-test" onClose={vi.fn()} onSave={vi.fn()} />);

  const footer = within(screen.getByRole('group', { name: '制作操作' }));
  const create = footer.getByRole('button', { name: '进入快捷生成' });
  expect(create).toBeDisabled();
  expect(footer.getByText('请先选择商品')).toBeVisible();
  fireEvent.click(await screen.findByRole('checkbox', { name: /红色帆布鞋/ }));
  expect(create).toBeEnabled();
  expect(footer.getByText('已选 1 件商品')).toBeVisible();
  expect(footer.queryByText('1 类内容')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: '商品主图' }));
  expect(create).toBeDisabled();
  expect(footer.getByText('请选择制作内容')).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox', { name: '带货视频' }));
  fireEvent.click(screen.getByRole('radio', { name: '画布' }));
  expect(footer.getByRole('button', { name: '进入画布' })).toBeEnabled();
});

test('selected products can be reviewed and removed across product pages and searches', async () => {
  const catalog = Array.from({ length: 8 }, (_, index) => ({
    ...selectedProduct, id: `product-${index}`, name: `商品 ${index}`,
  }));
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const params = new URL(String(url), 'http://localhost').searchParams;
    const offset = Number(params.get('cursor'));
    const limit = Number(params.get('limit')) || 30;
    const items = catalog.filter((product) => product.name.includes(params.get('q') ?? ''));
    return Response.json({
      items: items.slice(offset, offset + limit),
      next_cursor: offset + limit < items.length ? String(offset + limit) : null,
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<TaskSetup categories={[]} token="csrf-test" onClose={vi.fn()} onSave={vi.fn()} />);

  fireEvent.click(await screen.findByRole('checkbox', { name: /商品 0/ }));
  expect(within(screen.getByRole('group', { name: '可选商品' })).getAllByRole('checkbox')).toHaveLength(6);
  fireEvent.click(screen.getByRole('button', { name: '下一页' }));
  fireEvent.click(await screen.findByRole('checkbox', { name: /商品 6/ }));
  fireEvent.click(screen.getByRole('button', { name: '上一页' }));
  expect(await screen.findByRole('checkbox', { name: /商品 0/ })).toBeChecked();
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索可选商品' }), {
    target: { value: '不存在' },
  });
  expect(await screen.findByText('没有匹配的可选商品')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '只看已选' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /商品 0/ }));
  expect(screen.queryByRole('checkbox', { name: /商品 0/ })).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /商品 6/ })).toBeChecked();
  expect(screen.getByRole('button', { name: '只看已选' })).toHaveAttribute('aria-pressed', 'true');
});

test('a newly saved product stays available when its card is deselected', async () => {
  const added = { ...selectedProduct, id: 'new', sku: 'NEW-002', name: '珊瑚粉唇膏' };
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (_url, init) => init?.method === 'POST'
    ? Response.json(added)
    : Response.json({ items: [selectedProduct], next_cursor: null })));
  render(<TaskSetup categories={[{ id: 'apparel', label: '鞋服', fields: [] }]}
    token="csrf-test" onClose={vi.fn()} onSave={vi.fn()} />);

  fireEvent.click(await screen.findByRole('checkbox', { name: /红色帆布鞋/ }));
  fireEvent.change(screen.getByRole('searchbox', { name: '搜索可选商品' }), { target: { value: '鞋' } });
  fireEvent.click(screen.getByRole('button', { name: '添加新商品' }));
  const editor = within(screen.getByRole('dialog', { name: '添加新商品' }));
  fireEvent.change(editor.getByRole('textbox', { name: '商品名称' }), { target: { value: added.name } });
  fireEvent.change(editor.getByRole('textbox', { name: 'SKU 编码' }), { target: { value: added.sku } });
  fireEvent.click(editor.getByRole('button', { name: '保存并选中' }));

  const card = await screen.findByRole('checkbox', { name: /珊瑚粉唇膏/ });
  expect(card).toBeChecked();
  await waitFor(() => expect(card).toHaveFocus());
  expect(screen.getByRole('searchbox', { name: '搜索可选商品' })).toHaveValue('');
  const catalog = within(screen.getByRole('group', { name: '可选商品' }));
  const existing = await catalog.findByRole('checkbox', { name: /红色帆布鞋/ });
  expect(existing).toBeChecked();
  fireEvent.click(existing);
  fireEvent.click(card);
  expect(screen.getByRole('checkbox', { name: /珊瑚粉唇膏/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: '进入快捷生成' })).toBeDisabled();
  fireEvent.click(card);
  expect(screen.getByRole('button', { name: '进入快捷生成' })).toBeEnabled();
});

test('adding products to a task removes duplicate helper copy from the picker and footer', async () => {
  const task: Task = {
    id: 'task', name: '吸管杯', status: 'draft', version: 1, products: [], positions: [],
  };
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () =>
    Response.json({ items: [selectedProduct], next_cursor: null })));
  render(<TaskSetup task={task} categories={[]} token="csrf-test" onClose={vi.fn()} onSave={vi.fn()} />);

  const dialog = screen.getByRole('dialog', { name: '添加商品到本次制作' });
  await within(dialog).findByRole('checkbox', { name: /红色帆布鞋/ });
  expect(within(dialog).queryByRole('heading', { name: '选择要加入的商品' })).not.toBeInTheDocument();
  expect(within(dialog).queryByText('请先选择商品')).not.toBeInTheDocument();
  expect(within(dialog).getByRole('group', { name: '可选商品' })).toBeVisible();
});

test('product cards distinguish available photos, failed previews and missing photos', async () => {
  const photographed = { ...selectedProduct, photos: [{ file_id: 'red-photo', version: 1 }] };
  const missing = { ...selectedProduct, id: 'blue', name: '蓝色帆布鞋', photos: [] };
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () =>
    Response.json({ items: [photographed, missing], next_cursor: null })));
  render(<TaskSetup categories={[]} token="csrf-test" onClose={vi.fn()} onSave={vi.fn()} />);

  const group = screen.getByRole('group', { name: '可选商品' });
  const photo = await within(group).findByRole('img', { name: '商品实拍' });
  expect(photo).toHaveAttribute('src', '/api/v1/products/red/photos/red-photo/preview');
  expect(within(group).getByText('暂无实拍')).toBeVisible();
  fireEvent.error(photo);
  expect(within(group).getByText('加载失败')).toBeVisible();
  expect(within(group).getAllByRole('checkbox')).toHaveLength(2);
});
