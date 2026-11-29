import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { App } from '../src/app/App';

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

test('an empty workbench sends members to all tasks to create their first task', async () => {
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

  const toTasks = await screen.findByRole('button', { name: '前往全部任务' });
  expect(screen.queryByRole('button', { name: '新建制作' })).not.toBeInTheDocument();
  fireEvent.click(toTasks);
  expect(screen.getByRole('heading', { name: '全部任务' })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '新建制作' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '新建制作' }));
  const setup = screen.getByRole('dialog', { name: '新建制作' });
  expect(within(setup).getByRole('radio', { name: '快捷生成' })).toBeChecked();
  fireEvent.click(within(setup).getByRole('radio', { name: '画布' }));
  expect(within(setup).getByRole('button', { name: '创建并进入画布' })).toBeDisabled();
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
              name: '上新一组',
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
  expect(within(setup).getByText('已选 1 件：红色帆布鞋')).toBeVisible();
  fireEvent.click(within(setup).getByRole('checkbox', { name: '商品主图' }));
  expect(within(setup).getByRole('radio', { name: '快捷生成' })).toBeChecked();
  expect(within(setup).getByRole('button', { name: '创建并进入快捷生成' })).toBeDisabled();
  fireEvent.click(within(setup).getByRole('checkbox', { name: '商品主图' }));
  fireEvent.click(within(setup).getByRole('radio', { name: '批量制作' }));
  fireEvent.click(within(setup).getByText('制作名称', { exact: true }));
  fireEvent.change(within(setup).getByLabelText('任务名称'), { target: { value: '上新一组' } });
  fireEvent.click(await within(setup).findByRole('button', { name: '添加新商品' }));
  const editor = await screen.findByRole('dialog', { name: '添加新商品' });
  fireEvent.click(within(editor).getByRole('button', { name: '关闭' }));
  expect(within(setup).getByRole('checkbox', { name: /红色帆布鞋/ })).toBeChecked();
  expect(within(setup).getByRole('checkbox', { name: '商品主图' })).toBeChecked();
  expect(within(setup).getByLabelText('任务名称')).toHaveValue('上新一组');
  expect(within(setup).getByRole('radio', { name: '批量制作' })).toBeChecked();
  fireEvent.click(within(setup).getByRole('button', { name: '创建并进入批量制作' }));
  expect(await screen.findByRole('heading', { name: '上新一组' })).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: '批量制作' })).toHaveAttribute('aria-current', 'page');
  expect(payload).toEqual({ product_ids: ['red'], contents: ['main'], name: '上新一组' });
  expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);

  expect(screen.queryByRole('button', { name: '新建制作' })).not.toBeInTheDocument();
  fireEvent.click(within(nav).getByRole('button', { name: '全部任务' }));
  fireEvent.click(screen.getByRole('button', { name: '新建制作' }));
  expect(screen.getByRole('radio', { name: '快捷生成' })).toBeChecked();
});
