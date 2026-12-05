/* global console, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/production-setup');
const session = {
  role: 'designer', csrf_token: 'fixture', email: 'operator@example.test', user_id: 'fixture',
  permissions: ['view', 'create'],
  tenant: { id: 'fixture', name: '造物 Studio', slug: 'studio' },
};
const photos = ['sneaker-red.jpg', 'jacket.jpg', 'sneaker-white.jpg', 'sneaker-tan.jpg'];
const products = Array.from({ length: 13 }, (_, index) => ({
  id: `product-${index}`,
  sku: index < 2 ? `SKU-00${index + 1}` : `PRODUCT-${index}-${'LONG-SKU-'.repeat(6)}`,
  name: [
    '红色经典帆布鞋',
    '秋冬户外防风夹克',
    '白色轻便休闲鞋',
    '秋冬新款复古浅棕色户外休闲运动鞋轻便透气耐磨系列超长商品名称验证'.repeat(2),
  ][index] ?? `商品 ${index}`,
  category: 'apparel', facts: {},
  photos: index === 4 ? [] : [{ file_id: index === 5 ? 'broken' : photos[index % photos.length], version: 1 }],
  fact_version: 1, version: 1, readiness: {},
}));

async function verifyLayout(dialog, { scrollBody = false } = {}) {
  await expect(dialog).toBeInViewport({ ratio: 1 });
  for (const control of [
    dialog.getByRole('searchbox'),
    dialog.getByRole('heading', { name: '选择商品' }),
    dialog.getByRole('button', { name: '添加新商品' }),
    dialog.locator('.task-setup-purposes label'),
    dialog.getByRole('button', { name: '取消' }),
    dialog.getByRole('button', { name: '进入批量制作' }),
  ]) {
    for (const item of await control.all()) {
      if (scrollBody) await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: scrollBody ? 0.99 : 1 });
    }
  }
  const overflows = await dialog.evaluate((element) =>
    [element, ...element.querySelectorAll('.task-setup-body, .task-product-options')]
      .map(({ scrollWidth, clientWidth }) => scrollWidth - clientWidth));
  expect(overflows).toEqual([0, 0, 0]);
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [width, height, columns] of [[1280, 720, 3], [1024, 600, 3], [390, 520, 1], [320, 480, 1]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    page.setDefaultTimeout(20000);
    const errors = [];
    const submissions = [];
    const suggestions = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const { pathname, searchParams } = new URL(request.url());
      if (pathname.endsWith('/me')) return route.fulfill({ json: session });
      if (pathname.endsWith('/products/categories')) {
        return route.fulfill({ json: [{ id: 'apparel', label: '鞋服', fields: [] }] });
      }
      if (pathname.endsWith('/preview')) {
        const file = pathname.split('/').at(-2);
        if (file === 'broken') return route.fulfill({ status: 404 });
        return route.fulfill({
          path: resolve(import.meta.dirname, '../../../prototype/assets', file), contentType: 'image/jpeg',
        });
      }
      if (pathname.endsWith('/products')) {
        const query = searchParams.get('q') ?? '';
        const matches = products.filter(({ name, sku }) => `${name} ${sku}`.includes(query));
        const cursor = Number(searchParams.get('cursor'));
        const limit = Number(searchParams.get('limit') ?? 30);
        return route.fulfill({
          json: {
            items: matches.slice(cursor, cursor + limit),
            next_cursor: cursor + limit < matches.length ? String(cursor + limit) : null,
          },
        });
      }
      if (pathname.endsWith('/name-suggestion')) {
        suggestions.push(request.postDataJSON());
        return route.fulfill({ json: { name: products[0].name } });
      }
      if (pathname.endsWith('/tasks')) {
        if (request.method() === 'POST') {
          submissions.push(request.postDataJSON());
          return route.fulfill({ status: 409, json: { detail: 'version_conflict' } });
        }
        return route.fulfill({ json: { items: [], next_cursor: null } });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('button', { name: '新建制作', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: '新建制作' });
    const catalog = dialog.getByRole('group', { name: '可选商品' });
    const pageSize = columns * 2;
    await expect(catalog.getByRole('checkbox')).toHaveCount(pageSize);
    const search = dialog.getByRole('searchbox');
    const productsHeading = dialog.getByRole('heading', { name: '选择商品' });
    const contentsHeading = dialog.getByRole('heading', { name: '制作内容 可多选' });
    const productsBox = await productsHeading.boundingBox();
    const contentsBox = await contentsHeading.boundingBox();
    expect(contentsBox.x).toBe(productsBox.x);
    expect(contentsBox.y).toBeGreaterThan(productsBox.y);
    const cards = catalog.locator('.task-product-option');
    const firstCard = await cards.first().boundingBox();
    const firstCheckbox = await catalog.getByRole('checkbox').first().boundingBox();
    expect(firstCheckbox.y + firstCheckbox.height / 2)
      .toBeCloseTo(firstCard.y + firstCard.height / 2, 0);
    const addBox = await dialog.getByRole('button', { name: '添加新商品' }).boundingBox();
    const searchBox = await search.boundingBox();
    expect(addBox.y + addBox.height / 2).toBeCloseTo(searchBox.y + searchBox.height / 2, 0);
    const listBox = await catalog.boundingBox();
    expect(addBox.x + addBox.width).toBeCloseTo(listBox.x + listBox.width, 0);
    for (let index = 0; index < pageSize; index += 1) {
      const box = await cards.nth(index).boundingBox();
      expect(box.height).toBe(firstCard.height);
      expect(box.width).toBeCloseTo(firstCard.width, 0);
      const rowStart = await cards.nth(index - index % columns).boundingBox();
      const matchingColumn = await cards.nth(index % columns).boundingBox();
      expect(box.y).toBe(rowStart.y);
      expect(box.x).toBe(matchingColumn.x);
      if (index >= columns) expect(box.y).toBeGreaterThanOrEqual(firstCard.y + firstCard.height);
    }
    const thumbs = catalog.locator('.task-product-thumb');
    for (const thumb of await thumbs.all()) {
      const box = await thumb.boundingBox();
      expect(box.width).toBe(44);
      expect(box.height).toBe(44);
    }
    const images = catalog.getByRole('img', { name: '商品实拍' });
    await expect(images).toHaveCount(columns === 3 ? 4 : 2);
    for (const image of await images.all()) {
      await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
      await expect(image).toHaveCSS('object-fit', 'contain');
    }
    expect((await dialog.boundingBox()).width).toBeLessThanOrEqual(640);
    const contents = dialog.locator('.task-setup-purposes:not(.task-setup-modes) label');
    const modes = dialog.locator('.task-setup-modes label');
    for (let column = 0; column < 3; column += 1) {
      const content = await contents.nth(column).boundingBox();
      const mode = await modes.nth(column).boundingBox();
      if (columns === 3) {
        const card = await cards.nth(column).boundingBox();
        expect(card.x).toBe(content.x);
        expect(card.width).toBe(content.width);
      }
      expect(content.x).toBe(mode.x);
      expect(content.width).toBe(mode.width);
      expect(mode.y).toBeGreaterThan(content.y);
    }
    await page.screenshot({ path: resolve(output, `production-setup-first-page-${width}x${height}.png`) });

    const nextPage = dialog.getByRole('button', { name: '下一页' });
    if (columns === 1) await nextPage.click();
    const longCard = cards.filter({ has: page.getByRole('checkbox', { name: new RegExp(products[3].name) }) });
    const longName = longCard.locator('.task-product-name');
    await expect(longName).toHaveAttribute('title', products[3].name);
    await expect(longName).toHaveCSS('-webkit-line-clamp', '2');
    expect(await longName.evaluate((element) => {
      const { lineHeight } = element.ownerDocument.defaultView.getComputedStyle(element);
      return element.clientHeight / parseFloat(lineHeight);
    })).toBeCloseTo(2, 0);
    expect(await longName.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
    const sku = longCard.locator('.task-product-sku');
    await expect(sku).toHaveAttribute('title', products[3].sku);
    const skuValue = sku.getByText(products[3].sku);
    await expect(skuValue).toHaveCSS('white-space', 'nowrap');
    await expect(skuValue).toHaveCSS('text-overflow', 'ellipsis');
    expect(await skuValue.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    if (columns === 3) {
      expect((await sku.boundingBox()).width).toBeGreaterThan((await longName.boundingBox()).width);
    } else {
      await nextPage.click();
    }
    for (const text of ['暂无实拍', '加载失败']) {
      const fallback = catalog.getByText(text, { exact: true });
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveCSS('white-space', 'nowrap');
      expect(await fallback.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(44);
    }
    if (columns === 1) {
      const previousPage = dialog.getByRole('button', { name: '上一页' });
      await previousPage.click();
      await previousPage.click();
    }
    await catalog.getByRole('checkbox').first().check();
    await nextPage.click();
    await catalog.getByRole('checkbox', { name: new RegExp(products[pageSize].name) }).check();
    await dialog.getByRole('button', { name: '已选 2 件' }).click();
    const selection = dialog.getByRole('group', { name: '已选商品' });
    await expect(selection.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await dialog.getByRole('button', { name: '已选 2 件' }).click();
    await dialog.getByRole('checkbox', { name: '详情素材' }).check();
    await dialog.getByRole('checkbox', { name: '带货视频' }).check();
    await dialog.getByRole('radio', { name: '批量制作' }).check();
    await expect(dialog.getByText('制作名称', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('textbox', { name: '任务名称' })).toHaveCount(0);
    await page.screenshot({ path: resolve(output, `production-setup-${width}x${height}.png`) });
    await verifyLayout(dialog, { scrollBody: columns === 1 });

    await dialog.getByRole('button', { name: '进入批量制作' }).click();
    await expect(dialog.getByRole('alert')).toContainText('任务资料已变化');
    await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
    await verifyLayout(dialog, { scrollBody: columns === 1 });
    expect(submissions).toEqual([{
      product_ids: ['product-0', `product-${pageSize}`], contents: ['main', 'detail', 'video'],
    }]);
    expect(suggestions).toEqual([]);
    if (width === 320) {
      await page.setViewportSize({ width, height: 360 });
      const footer = dialog.getByRole('group', { name: '制作操作' });
      await expect(footer).toBeInViewport({ ratio: 1 });
      const before = await footer.boundingBox();
      const body = dialog.locator('.task-setup-body');
      await body.evaluate((element) => { element.scrollTop = 0; });
      await expect(search).toBeInViewport({ ratio: 1 });
      await dialog.getByRole('radio', { name: '批量制作' }).scrollIntoViewIfNeeded();
      expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      expect((await footer.boundingBox()).y).toBe(before.y);
      await expect(footer.getByRole('alert')).toBeInViewport({ ratio: 1 });
      await verifyLayout(dialog, { scrollBody: true });
    }
    expect(errors).toEqual([]);
    await page.close();
    console.log(`${width}x${height}: columns align, controls fit, and failure recovery works.`);
  }
} finally {
  await browser.close();
}
