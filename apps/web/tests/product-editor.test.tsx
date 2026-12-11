import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { ProductEditor } from '../src/features/products/ProductEditor';
import type { Category, Product } from '../src/features/products/api';

const categories: Category[] = [
  {
    id: 'apparel',
    label: '鞋服',
    fields: [
      { key: 'color', label: '颜色', required_for: ['main'] },
      { key: 'material', label: '材质', required_for: [] },
    ],
  },
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('reports both required fields and focuses the first one on save', () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  render(<ProductEditor categories={categories} token="test" inSetup onClose={vi.fn()} onSave={vi.fn()} />);

  const name = screen.getByRole('textbox', { name: '商品名称' });
  const sku = screen.getByRole('textbox', { name: 'SKU 编码' });
  expect(name).toBeRequired();
  expect(sku).toBeRequired();
  expect(name).not.toHaveAttribute('aria-invalid', 'true');
  expect(sku).not.toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(name, { target: { value: '  ' } });
  fireEvent.click(screen.getByRole('button', { name: '保存并选中' }));

  expect(name).toHaveAttribute('aria-invalid', 'true');
  expect(name).toHaveAccessibleDescription('请输入商品名称');
  expect(sku).toHaveAttribute('aria-invalid', 'true');
  expect(sku).toHaveAccessibleDescription('请输入 SKU 编码');
  expect(name).toHaveFocus();
  fireEvent.change(name, { target: { value: '运动鞋' } });
  expect(name).not.toHaveAttribute('aria-invalid', 'true');
  expect(sku).toHaveAccessibleDescription('请输入 SKU 编码');
  expect(request).not.toHaveBeenCalled();
});

test('keeps the entered name and selected photo when only the SKU is missing', () => {
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: () => 'blob:photo',
    revokeObjectURL: vi.fn(),
  }));
  render(<ProductEditor categories={categories} token="test" inSetup onClose={vi.fn()} onSave={vi.fn()} />);

  const name = screen.getByLabelText('商品名称');
  const sku = screen.getByLabelText('SKU 编码');
  const photo = new File(['photo'], 'front.png', { type: 'image/png' });
  fireEvent.change(name, { target: { value: '运动鞋' } });
  fireEvent.change(screen.getByLabelText('上传商品实拍'), { target: { files: [photo] } });
  fireEvent.click(screen.getByRole('button', { name: '保存并选中' }));

  expect(sku).toHaveAccessibleDescription('请输入 SKU 编码');
  expect(sku).toHaveFocus();
  expect(name).toHaveValue('运动鞋');
  expect(name).not.toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByText('已选 1 / 8')).toBeVisible();
  expect(screen.queryByText('请核对并确认已填写的事实和实拍。')).not.toBeInTheDocument();
  expect(request).not.toHaveBeenCalled();
});

test('associates the duplicate SKU response with the editable SKU field', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({ detail: 'product_sku_duplicate' }, { status: 409 }),
  );
  vi.stubGlobal('fetch', request);
  const onSave = vi.fn();
  render(<ProductEditor categories={categories} token="test" onClose={vi.fn()} onSave={onSave} />);

  fireEvent.change(screen.getByLabelText('商品名称'), { target: { value: '运动鞋' } });
  const sku = screen.getByLabelText('SKU 编码');
  fireEvent.change(sku, { target: { value: 'SHOE-01' } });
  fireEvent.click(screen.getByRole('button', { name: /保存并开始制作/ }));

  await vi.waitFor(() => expect(sku).toHaveAccessibleDescription(/此 SKU 已存在/));
  expect(sku).toHaveAttribute('aria-invalid', 'true');
  expect(sku).toHaveFocus();
  expect(sku).toHaveValue('SHOE-01');
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.change(sku, { target: { value: 'SHOE-02' } });
  expect(sku).not.toHaveAttribute('aria-invalid', 'true');
});

test('saves the single specification field after one confirmation', async () => {
  const onSave = vi.fn();
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: 'shoe' }));
  vi.stubGlobal('fetch', request);
  render(<ProductEditor categories={categories} token="test" onClose={vi.fn()} onSave={onSave} />);

  fireEvent.change(screen.getByLabelText('商品名称'), { target: { value: '运动鞋' } });
  fireEvent.change(screen.getByLabelText('SKU 编码'), { target: { value: 'SHOE-01' } });
  fireEvent.change(screen.getByLabelText('颜色 / 规格等已知信息'), {
    target: { value: '米白色、低帮、36–44 码' },
  });
  expect(screen.queryByLabelText('颜色的确认依据')).not.toBeInTheDocument();
  const confirmation = screen.getByRole('checkbox', { name: /我已核对/ });
  fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
  expect(confirmation).toHaveAccessibleDescription('请核对并确认已填写的事实和实拍。');
  expect(confirmation).toHaveFocus();
  expect(request).not.toHaveBeenCalled();
  fireEvent.click(confirmation);
  expect(confirmation).not.toHaveAttribute('aria-invalid', 'true');
  fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
  await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith({ id: 'shoe' }, false));
  expect(JSON.parse(String(request.mock.calls[0][1]?.body)).facts).toEqual({
    specification: { value: '米白色、低帮、36–44 码', evidence: '录入人已核对商品信息' },
  });
});

test('keeps legacy fact values and sources when the displayed specification is unedited', async () => {
  const product: Product = {
    id: 'shoe',
    sku: 'SHOE-01',
    name: '运动鞋',
    category: 'apparel',
    version: 1,
    fact_version: 1,
    facts: { color: { value: '米白色', evidence: '鞋盒标签' } },
    photos: [],
    readiness: {},
  };
  const onSave = vi.fn();
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(product));
  vi.stubGlobal('fetch', request);
  render(
    <ProductEditor
      categories={categories}
      product={product}
      token="test"
      onClose={vi.fn()}
      onSave={onSave}
    />,
  );

  expect(screen.getByLabelText('颜色 / 规格等已知信息')).toHaveValue('颜色：米白色');
  expect(screen.getByText('已选 0 / 8')).toBeVisible();
  expect(screen.queryByLabelText('颜色的确认依据')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: /我已核对/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
  await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(JSON.parse(String(request.mock.calls[0][1]?.body)).facts).toEqual(product.facts);
});

test('counts and removes selected photos before saving and selecting a new product', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: 'photo', upload_path: '/upload/photo' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ id: 'photo' }))
    .mockResolvedValueOnce(Response.json({ id: 'shoe' }));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: () => 'blob:photo',
    revokeObjectURL: vi.fn(),
  }));
  const onSave = vi.fn();
  render(<ProductEditor categories={categories} token="test" inSetup onClose={vi.fn()} onSave={onSave} />);

  const files = ['front.png', 'side.png'].map((name) => new File(['photo'], name, { type: 'image/png' }));
  fireEvent.change(screen.getByLabelText('上传商品实拍'), { target: { files } });
  expect(screen.getByText('已选 2 / 8')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '移除 side.png' }));
  expect(screen.getByText('已选 1 / 8')).toBeVisible();
  fireEvent.change(screen.getByLabelText('商品名称'), { target: { value: '运动鞋' } });
  fireEvent.change(screen.getByLabelText('SKU 编码'), { target: { value: 'SHOE-01' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /我已核对/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存并选中' }));

  await vi.waitFor(() => expect(onSave).toHaveBeenCalledWith({ id: 'shoe' }, false));
  expect(request).toHaveBeenCalledTimes(4);
  expect(request.mock.calls[1][1]?.body).toBe(files[0]);
  expect(JSON.parse(String(request.mock.calls[3][1]?.body)).photo_ids).toEqual(['photo']);
});

test('previews and restores an existing photo in the edit gallery', () => {
  const product: Product = {
    id: 'shoe', sku: 'SHOE-01', name: '运动鞋', category: 'apparel',
    version: 1, fact_version: 1, facts: {}, readiness: {},
    photos: [{ file_id: 'front' }, { file_id: 'side' }] as Product['photos'],
  };
  render(<ProductEditor categories={categories} product={product} token="test" onClose={vi.fn()} onSave={vi.fn()} />);
  expect(screen.getByText('已选 2 / 8')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '预览 实拍 1' }));
  const preview = screen.getByRole('dialog', { name: '实拍 1' });
  expect(preview.querySelector('img')).toHaveAttribute('src', '/api/v1/products/shoe/photos/front/preview?detailed=true');
  fireEvent.click(screen.getByRole('dialog', { name: '实拍 1' }).querySelector('button')!);
  fireEvent.click(screen.getByRole('button', { name: '移除实拍 1' }));
  expect(screen.getByText('已选 1 / 8')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '撤销' }));
  expect(screen.getByText('已选 2 / 8')).toBeVisible();
  expect(screen.getByRole('button', { name: '预览 实拍 1' }).querySelector('img')).toHaveAttribute('src', expect.stringContaining('/front/preview'));
});

test('accepts dropped images and disables adding at the limit', () => {
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: () => 'blob:photo',
    revokeObjectURL: vi.fn(),
  }));
  render(<ProductEditor categories={categories} token="test" onClose={vi.fn()} onSave={vi.fn()} />);
  const gallery = screen.getByRole('region', { name: '商品实拍' });
  const files = Array.from({ length: 8 }, (_, index) => new File(['photo'], `${index}.png`, { type: 'image/png' }));
  fireEvent.drop(gallery, { dataTransfer: { files, types: ['Files'] } });
  expect(screen.getByText('已选 8 / 8')).toBeVisible();
  expect(screen.getByLabelText('上传商品实拍')).toBeDisabled();
  fireEvent.drop(gallery, { dataTransfer: { files: [files[0]], types: ['Files'] } });
  expect(screen.getByRole('alert')).toHaveTextContent('最多 8 张');
});

test('keeps selected photos after an upload failure and retries on save', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: 'first', upload_path: '/upload/first' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ id: 'first' }))
    .mockRejectedValueOnce(new Error('上传失败'))
    .mockResolvedValueOnce(Response.json({ id: 'second', upload_path: '/upload/second' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ id: 'second' }))
    .mockResolvedValueOnce(Response.json({ id: 'shoe' }));
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: () => 'blob:photo',
    revokeObjectURL: vi.fn(),
  }));
  const onSave = vi.fn();
  const product: Product = {
    id: 'shoe', sku: 'SHOE-01', name: '运动鞋', category: 'apparel',
    version: 1, fact_version: 1, facts: {}, readiness: {}, photos: [],
  };
  render(<ProductEditor categories={categories} product={product} token="test" onClose={vi.fn()} onSave={onSave} />);
  const files = ['front.png', 'side.png'].map((name) => new File(['photo'], name, { type: 'image/png' }));
  fireEvent.change(screen.getByLabelText('上传商品实拍'), { target: { files } });
  fireEvent.click(screen.getByRole('checkbox', { name: /我已核对/ }));
  fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
  expect(await screen.findByText('上传失败，请重新保存')).toBeVisible();
  expect(screen.getByText('已选 2 / 8')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '保存商品' }));
  await vi.waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(request).toHaveBeenCalledTimes(8);
  expect(JSON.parse(String(request.mock.calls[7][1]?.body)).photo_ids).toEqual(['first', 'second']);
});
