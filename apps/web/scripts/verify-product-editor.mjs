/* global console, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/product-editor');
const sample = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-red.jpg');
const session = {
  role: 'designer', csrf_token: 'fixture', email: 'operator@example.test', user_id: 'fixture',
  permissions: ['view', 'create'],
  tenant: { id: 'fixture', slug: 'studio', name: '造物 Studio' },
};

async function verifyLayout(dialog) {
  await expect(dialog).toBeInViewport({ ratio: 1 });
  const panel = await dialog.boundingBox();
  const field = await dialog.getByRole('textbox', { name: '商品名称' }).boundingBox();
  const gallery = await dialog.locator('.new-product-photos').boundingBox();
  expect(Math.abs(field.x - panel.x - (panel.width - field.width) / 2)).toBeLessThanOrEqual(1);
  expect(Math.abs(gallery.x - field.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(gallery.width - field.width)).toBeLessThanOrEqual(1);
  for (const control of [
    dialog.getByRole('textbox'),
    dialog.getByRole('combobox'),
    dialog.getByRole('checkbox'),
    dialog.locator('.new-product-photos li:visible'),
    dialog.locator('.product-field-error:visible, [role="alert"]:visible'),
    dialog.getByRole('button', { name: '返回选择' }),
    dialog.getByRole('button', { name: '保存并选中' }),
  ]) {
    for (const item of await control.all()) await expect(item).toBeInViewport({ ratio: 1 });
  }
  const overflow = await dialog.evaluate((element) =>
    [element, ...element.querySelectorAll('.product-dialog-body, .new-product-photos, .new-product-photos ul')]
      .map(({ scrollHeight, clientHeight, scrollWidth, clientWidth }) =>
        [scrollHeight - clientHeight, scrollWidth - clientWidth]));
  expect(overflow).toEqual([[0, 0], [0, 0], [0, 0], [0, 0]]);
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [width, height] of [[1280, 720], [1024, 600], [390, 520], [320, 480]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    const saved = [];
    const products = [];
    let upload = 0;
    let failSave = true;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const { pathname } = new URL(request.url());
      if (pathname.endsWith('/me')) return route.fulfill({ json: session });
      if (pathname.endsWith('/products/categories')) {
        return route.fulfill({ json: [
          { id: 'apparel', label: '鞋服', fields: [] },
          { id: 'beauty', label: '美妆个护', fields: [] },
        ] });
      }
      if (pathname.endsWith('/files/uploads')) {
        const id = `photo-${++upload}`;
        return route.fulfill({ json: { id, upload_path: `/api/v1/test-upload/${id}` } });
      }
      if (pathname.includes('/test-upload/')) return route.fulfill({ status: 204 });
      if (pathname.endsWith('/complete')) return route.fulfill({ json: { id: pathname.split('/').at(-2) } });
      if (pathname.endsWith('/preview')) return route.fulfill({ path: sample, contentType: 'image/jpeg' });
      if (pathname.endsWith('/products')) {
        if (request.method() === 'POST') {
          const body = request.postDataJSON();
          if (failSave) {
            failSave = false;
            return route.fulfill({ status: 422, json: { detail: 'invalid_product' } });
          }
          saved.push(body);
          const product = {
            ...body, id: 'new-product', version: 1, fact_version: 1,
            photos: body.photo_ids.map((file_id) => ({ file_id, version: 1 })), readiness: {},
          };
          products.push(product);
          return route.fulfill({ status: 201, json: product });
        }
        return route.fulfill({ json: { items: products, next_cursor: null } });
      }
      if (pathname.endsWith('/tasks')) return route.fulfill({ json: { items: [], next_cursor: null } });
      return route.fulfill({ json: [] });
    });

    page.setDefaultTimeout(20000);
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('button', { name: '新建制作', exact: true }).click();
    await page.getByRole('button', { name: '添加新商品' }).click();
    const dialog = page.getByRole('dialog', { name: '添加新商品' });
    const name = dialog.getByRole('textbox', { name: '商品名称' });
    const sku = dialog.getByRole('textbox', { name: 'SKU 编码' });
    const category = dialog.getByRole('combobox', { name: '商品品类' });
    const specification = dialog.getByRole('textbox', { name: '颜色 / 规格等已知信息' });
    const submit = dialog.getByRole('button', { name: '保存并选中' });
    const input = dialog.getByLabel('上传商品实拍');
    const add = dialog.locator('.product-upload');
    await expect(name).toBeVisible();
    expect((await dialog.boundingBox()).width).toBeLessThanOrEqual(420);
    expect((await name.boundingBox()).width).toBeLessThanOrEqual(360);
    expect((await sku.boundingBox()).width).toBeLessThanOrEqual(220);
    expect((await category.boundingBox()).width).toBeLessThanOrEqual(128);
    expect((await specification.boundingBox()).width).toBeLessThanOrEqual(360);
    expect((await specification.boundingBox()).height).toBeLessThanOrEqual(64);
    expect((await sku.boundingBox()).y).toBe((await category.boundingBox()).y);
    expect((await name.boundingBox()).x).toBe((await sku.boundingBox()).x);
    expect((await add.boundingBox()).width).toBeLessThanOrEqual(80);
    const hint = await dialog.locator('.product-photo-hint').boundingBox();
    expect(hint.x).toBeGreaterThan((await add.boundingBox()).x);
    if (width >= 1024) expect((await dialog.boundingBox()).height).toBeLessThanOrEqual(460);
    await verifyLayout(dialog);
    await page.screenshot({ path: resolve(output, `empty-${width}x${height}.png`) });

    await submit.click();
    await expect(name).toHaveAccessibleDescription('请输入商品名称');
    await expect(sku).toHaveAccessibleDescription('请输入 SKU 编码');
    await verifyLayout(dialog);
    await input.setInputFiles(Array(8).fill(sample));
    await expect(dialog.getByText('已选 8 / 8')).toBeVisible();
    await expect(dialog.locator('.product-photo-image')).toHaveCount(8);
    for (const img of await dialog.locator('.product-photo-image img').all()) {
      await expect.poll(() => img.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    }
    await verifyLayout(dialog);
    await page.screenshot({ path: resolve(output, `full-validation-${width}x${height}.png`) });

    await name.fill('轻行低帮运动鞋'.repeat(8));
    await sku.fill('NEW-001');
    await category.selectOption('beauty');
    await specification.fill('米白色、低帮、36–44 码');
    await submit.click();
    await expect(dialog.getByRole('checkbox')).toHaveAccessibleDescription(/请核对/);
    await verifyLayout(dialog);
    await dialog.getByRole('button', { name: '预览 sneaker-red.jpg' }).first().click();
    const preview = page.getByRole('dialog', { name: 'sneaker-red.jpg' });
    await expect(preview.getByRole('img')).toBeVisible();
    await preview.getByRole('button', { name: '关闭' }).click();
    await dialog.getByRole('button', { name: '移除 sneaker-red.jpg' }).last().click();
    await expect(dialog.getByText('已选 7 / 8')).toBeVisible();
    await verifyLayout(dialog);
    await dialog.getByRole('button', { name: '撤销' }).click();
    await expect(dialog.getByText('已选 8 / 8')).toBeVisible();
    await dialog.getByRole('checkbox').check();
    await verifyLayout(dialog);
    await page.screenshot({ path: resolve(output, `filled-${width}x${height}.png`) });
    await submit.click();
    await expect(dialog.getByRole('alert')).toHaveText('资料未通过校验，请检查字段与实拍。');
    await verifyLayout(dialog);
    await submit.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: '新建制作' }).getByText('已选 1 件')).toBeVisible();
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('轻行低帮运动鞋'.repeat(8));
    expect(saved[0].category).toBe('beauty');
    expect(saved[0].photo_ids).toHaveLength(8);
    expect(upload).toBe(8);
    expect(errors).toEqual([]);
    await page.close();
    console.log(`${width}x${height}: product editor layout, validation, gallery and save passed.`);
  }
} finally {
  await browser.close();
}
