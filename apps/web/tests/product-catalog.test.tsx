import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ProductCatalog } from '../src/features/products/ProductCatalog';
import { ProductDetails } from '../src/features/products/ProductDetails';
import type { Product } from '../src/features/products/api';

const product: Product = {
  id: 'shoe',
  sku: 'SHOE-01',
  name: '低帮运动鞋',
  category: 'apparel',
  version: 1,
  fact_version: 1,
  facts: { specification: { value: '米白 · 36–44 码', evidence: '录入人已核对商品信息' } },
  photos: [{ file_id: 'photo', version: 1 }],
  readiness: { main: [] },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('keeps the card brief and opens the full editable record from the photo', async () => {
  const onEdit = vi.fn();
  const onStart = vi.fn();
  const draft: Product = { ...product, id: 'draft', facts: {}, photos: [], name: '商品草稿' };
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        items: [product, draft],
        next_cursor: null,
      }),
    ),
  );
  render(
    <ProductCatalog
      categories={[{ id: 'apparel', label: '鞋服', fields: [] }]}
      canCreate
      revision={0}
      token="csrf"
      onCreate={vi.fn()}
      onEdit={onEdit}
      onStart={onStart}
    />,
  );

  const [card, draftCard] = await screen.findAllByRole('article');
  expect(within(card).getByRole('heading', { name: product.name })).toBeVisible();
  expect(within(card).getByRole('img', { name: '商品实拍' })).toHaveAttribute(
    'src', expect.stringContaining('/photo/preview?detailed=true'),
  );
  expect(within(card).getByText(product.sku)).toBeVisible();
  expect(card).not.toHaveTextContent(/鞋服|米白|已确认/);
  expect(draftCard).not.toHaveTextContent(/待完善|尚未填写规格/);
  expect(within(card).getAllByRole('button')).toHaveLength(4);
  fireEvent.click(within(card).getByRole('button', { name: '用此商品制作' }));
  expect(onStart).toHaveBeenCalledWith(product);
  fireEvent.click(within(card).getByRole('button', { name: `查看资料：${product.name}` }));
  const photo = within(card).getByRole('button', { name: `查看资料：${product.name}` });
  const initialDetails = screen.getByRole('dialog', { name: '商品资料' });
  fireEvent.click(within(initialDetails).getAllByRole('button', { name: '关闭' })[0]);
  expect(photo).toHaveFocus();
  fireEvent.click(within(card).getByRole('button', { name: '查看商品资料' }));
  const details = screen.getByRole('dialog', { name: '商品资料' });
  expect(within(details).getByText('商品事实已确认')).toBeVisible();
  expect(within(details).getByText('鞋服')).toBeVisible();
  expect(within(details).getByText('确认规格')).toBeVisible();
  expect(within(details).getByText('录入人已核对商品信息')).toBeVisible();
  expect(within(details).queryByText('商品颜色')).not.toBeInTheDocument();
  fireEvent.click(within(details).getByRole('button', { name: '编辑资料' }));
  expect(onEdit).toHaveBeenCalledWith(product);

  fireEvent.click(within(draftCard).getByRole('button', { name: `查看资料：${draft.name}` }));
  const draftDetails = screen.getByRole('dialog', { name: '商品资料' });
  expect(within(draftDetails).getByText('商品资料待完善')).toBeVisible();
  expect(within(draftDetails).queryByText(/作为生成与人工审核的依据/)).not.toBeInTheDocument();
});

test('shows legacy color, specs and shared evidence in the details and keeps all photos available', () => {
  const onStart = vi.fn();
  render(
    <ProductDetails
      product={{
        ...product,
        photos: [...product.photos, { file_id: 'side', version: 1 }],
        facts: {
          color: { value: '米白', evidence: '商品确认单' },
          size: { value: '36–44 码', evidence: '商品确认单' },
          structure: { value: '低帮', evidence: '商品确认单' },
        },
      }}
      category={{ id: 'apparel', label: '鞋服', fields: [] }}
      onClose={vi.fn()}
      onStart={onStart}
    />,
  );

  expect(screen.getByText('所属品类')).toBeVisible();
  expect(screen.getByText(`SKU ${product.sku}`)).toBeVisible();
  expect(screen.getAllByText('米白', { exact: true })).toHaveLength(1);
  expect(screen.getByRole('region', { name: '已录入资料' })).toHaveTextContent('商品确认单');
  expect(screen.getByText('商品颜色')).toBeVisible();
  expect(screen.getByText('确认规格')).toBeVisible();
  expect(screen.getByText('商品确认单')).toBeVisible();
  expect(screen.getByText('应用边界')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '查看实拍 2' }));
  expect(screen.getByRole('img', { name: '低帮运动鞋实拍 2' })).toHaveAttribute(
    'src',
    expect.stringContaining('/side/preview?detailed=true'),
  );
  fireEvent.click(screen.getByRole('button', { name: '用此商品创作' }));
  expect(onStart).toHaveBeenCalledOnce();
});

test('cancels deletion from the card and confirms it from product details', async () => {
  let remaining = [product];
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'DELETE') {
      remaining = [];
      return new Response(null, { status: 204 });
    }
    return Response.json({ items: remaining, next_cursor: null });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<ProductCatalog categories={[]} canCreate revision={0} token="csrf"
    onCreate={vi.fn()} onEdit={vi.fn()} onStart={vi.fn()} />);

  const card = await screen.findByRole('article');
  fireEvent.click(within(card).getByRole('button', { name: '删除商品' }));
  const dialog = () => within(screen.getByRole('dialog', { name: '删除商品' }));
  expect(dialog().getByText('SKU SHOE-01')).toBeVisible();
  fireEvent.click(dialog().getByRole('button', { name: '取消' }));
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);

  fireEvent.click(within(card).getByRole('button', { name: '查看商品资料' }));
  const details = within(screen.getByRole('dialog', { name: '商品资料' }));
  fireEvent.click(details.getByRole('button', { name: '删除商品' }));
  fireEvent.click(dialog().getByRole('button', { name: '确认删除' }));
  expect(await screen.findByText('已删除「低帮运动鞋」')).toBeVisible();
  expect(screen.queryByRole('article')).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE')?.[0])
    .toBe('/api/v1/products/shoe');
});

test('keeps the delete dialog open with a retryable error after a server failure', async () => {
  let attempts = 0;
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
    if (init?.method === 'DELETE') {
      attempts += 1;
      return attempts === 1
        ? Response.json({ detail: 'server_error' }, { status: 500 })
        : new Response(null, { status: 204 });
    }
    return Response.json({ items: [product], next_cursor: null });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<ProductCatalog categories={[]} canCreate revision={0} token="csrf"
    onCreate={vi.fn()} onEdit={vi.fn()} onStart={vi.fn()} />);

  const card = await screen.findByRole('article');
  fireEvent.click(within(card).getByRole('button', { name: '删除商品' }));
  const dialog = () => within(screen.getByRole('dialog', { name: '删除商品' }));
  fireEvent.click(dialog().getByRole('button', { name: '确认删除' }));

  expect(await dialog().findByRole('alert')).toHaveTextContent('服务器暂时无法删除该商品');
  expect(dialog().getByRole('button', { name: '重试删除' })).toBeEnabled();
  fireEvent.click(dialog().getByRole('button', { name: '重试删除' }));
  expect(await screen.findByText('已删除「低帮运动鞋」')).toBeVisible();
  expect(attempts).toBe(2);
});
