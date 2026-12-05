/* global console, document, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/catalog-delivery-layout');
const fixture = (name) => resolve(import.meta.dirname, '../../../prototype/assets', name);
const session = {
  role: 'designer', csrf_token: 'fixture', email: 'operator@example.test', user_id: 'fixture',
  permissions: ['view', 'create', 'download'],
  tenant: { id: 'fixture', name: '造物 Studio', slug: 'studio' },
};
const product = {
  id: 'shoe', name: '帆布鞋', sku: 'SHOE-001', category: 'apparel',
  facts: { specification: { value: '红色 · 低帮' } },
  photos: [{ file_id: 'landscape', version: 1 }], fact_version: 1, version: 1, readiness: {},
};
const portrait = {
  ...product, id: 'jacket', sku: 'JACKET-002-LONG-SKU-FOR-LAYOUT-CHECK',
  name: '秋冬新款户外防风系列长名称商品资料核对用样品',
  photos: [{ file_id: 'portrait', version: 1 }],
};
const task = {
  id: 'delivery', name: '秋冬新款电商全渠道素材交付与商品主图详情页长标题展示验证',
  status: 'draft', version: 1, products: [product],
  positions: [{ id: 'main', product_id: product.id, purpose: 'main', status: 'unfilled' }],
};
const asset = {
  version_id: 'v1', asset_id: 'asset', task_id: task.id, task_name: task.name,
  product_id: product.id, purpose: 'main', sku: product.sku, label: '商品实拍.png',
  version: 1, status: 'pending_review', media: 'image', previewable: true,
  file_version: 1, file_id: 'photo', width: 1100, height: 733,
  creation_id: 'creation', execution_id: 'execution', matching_positions: ['main'],
};
const submission = {
  id: 'round-1', task_id: task.id, task_name: task.name, round: 1, status: 'pending_review',
  selections: { main: asset.version_id }, item_statuses: { v1: 'pending_review' },
};

async function enter(page, name) {
  await page.locator('.workspace').waitFor();
  const toggle = page.getByRole('button', { name: '打开工作区导航' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('navigation', { name: '工作区' })
    .getByRole('button', { name, exact: true }).click();
}

async function checkCatalog(page, width, height) {
  await enter(page, '商品资料');
  const cards = page.getByRole('region', { name: '商品资料' }).getByRole('article');
  await expect(cards).toHaveCount(2);
  const covers = await cards.locator('.product-cover').all();
  const heights = [];
  for (const cover of covers) {
    const image = cover.getByRole('img');
    await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(image).toHaveCSS('object-fit', 'contain');
    const size = await cover.boundingBox();
    expect(size.height).toBeCloseTo(size.width * 3 / 4, 0);
    expect(size.x).toBeGreaterThanOrEqual(0);
    expect(size.x + size.width).toBeLessThanOrEqual(width);
    heights.push(size.height);
  }
  if (width >= 1280) {
    const boxes = await Promise.all((await cards.all()).map((card) => card.boundingBox()));
    expect(boxes[0].width).toBeGreaterThanOrEqual(240);
    expect(boxes[0].width).toBeLessThanOrEqual(260);
    expect(boxes[0].y).toBe(boxes[1].y);
    const actions = await Promise.all((await cards.getByRole('button', { name: '用此商品制作' }).all())
      .map((button) => button.boundingBox()));
    expect(actions[0].y).toBe(actions[1].y);
    await page.setViewportSize({ width, height: 520 });
    expect((await covers[0].boundingBox()).height).toBe(heights[0]);
    await page.setViewportSize({ width, height });
  }
  await expect(cards.last().getByRole('heading')).toHaveAttribute('title', portrait.name);
  await expect(covers[0]).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: resolve(output, `catalog-${width}.png`) });
  const detailsTrigger = cards.first().getByRole('button', { name: `查看资料：${product.name}` });
  await detailsTrigger.click();
  await expect(page.getByRole('dialog')).toContainText(product.name);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(detailsTrigger).toBeFocused();
}

async function checkDelivery(page, width) {
  await enter(page, '资产与交付');
  await page.getByRole('button', { name: '选择任务', exact: true }).click();
  await page.getByRole('button', { name: `查看交付：${task.name}` }).click();
  await expect(page.getByRole('region', { name: '切换交付任务' })).toBeHidden();
  const segments = page.getByRole('group', { name: '资产与交付视图' });
  const pending = page.getByText('第 1 轮 · 待审核', { exact: true });
  const status = page.getByRole('status').filter({ has: pending });
  const requirements = page.getByRole('button', { name: '查看交付要求' });
  const exportPack = page.getByRole('button', { name: '导出交付包', exact: true });
  const breadcrumb = page.getByRole('group', { name: '交付任务' });
  await expect(status).toHaveText(/第 1 轮 · 待审核.*1\/1 个位置已选/);
  await expect(exportPack).toBeDisabled();
  const [tabsBox, statusBox, requirementsBox] = await Promise.all([
    segments.boundingBox(), status.boundingBox(), requirements.boundingBox(),
  ]);
  if (width >= 1280) {
    const center = ({ y, height }) => y + height / 2;
    expect(center(statusBox)).toBeCloseTo(center(tabsBox), 0);
    expect(center(requirementsBox)).toBeCloseTo(center(tabsBox), 0);
    expect(statusBox.x).toBeGreaterThanOrEqual(tabsBox.x + tabsBox.width);
    expect(requirementsBox.x).toBeGreaterThanOrEqual(statusBox.x + statusBox.width);
  } else {
    expect(statusBox.y).toBeGreaterThanOrEqual(tabsBox.y);
    expect(requirementsBox.y).toBeGreaterThanOrEqual(statusBox.y + statusBox.height);
  }
  await expect(pending).toHaveCSS('background-color', 'rgb(245, 240, 223)');
  const taskTrigger = breadcrumb.getByRole('button', { name: task.name });
  const taskBox = await taskTrigger.boundingBox();
  expect(taskBox.x).toBeGreaterThanOrEqual(0);
  expect(taskBox.x + taskBox.width).toBeLessThanOrEqual(width);
  await page.evaluate(() => document.scrollingElement.scrollTo(0, 0));
  for (const control of [taskTrigger, requirements, exportPack, status]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await page.screenshot({ path: resolve(output, `delivery-${width}.png`), animations: 'disabled' });
  await requirements.click();
  await expect(page.getByRole('dialog', { name: '当前交付要求' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(requirements).toBeFocused();
  await segments.getByRole('button', { name: '公司素材' }).click();
  await expect(status).toHaveCount(0);
  const deliveryTab = segments.getByRole('button', { name: '本次交付' });
  await deliveryTab.click();
  await expect(status).toBeVisible();
  await expect(deliveryTab).toBeFocused();
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  executablePath: process.env.STUDIO_BROWSER_EXECUTABLE,
  timeout: 30_000,
});
try {
  for (const width of [1280, 390, 320]) {
    const height = width >= 1280 ? 760 : 640;
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const json = (data) => route.fulfill({ json: data });
      if (path === '/me') return json(session);
      if (path === '/products') return json({ items: [product, portrait], next_cursor: null });
      if (path === '/products/categories') return json([{ id: 'apparel', label: '鞋服', fields: [] }]);
      if (path.includes('/photos/')) return route.fulfill({
        path: fixture(path.includes('landscape') ? 'sneaker-red.jpg' : 'jacket.jpg'),
      });
      if (path === '/tasks') return json({ items: [task], next_cursor: null });
      if (path === `/tasks/${task.id}`) return json(task);
      if (path === `/tasks/${task.id}/review-submission`) return json(submission);
      if (path === '/delivery-positions/main/adoption') return json(null);
      if (path === '/assets') return json(url.searchParams.get('task_id') ? [asset] : []);
      if (path.endsWith('/preview')) return route.fulfill({ path: fixture('sneaker-red.jpg') });
      return json([]);
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await checkCatalog(page, width, height);
    console.log(`Catalog layout passed at ${width} px`);
    await checkDelivery(page, width);
    console.log(`Delivery layout passed at ${width} px`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    await page.close();
  }
  console.log('Screenshots:', output);
} finally {
  await browser.close();
}
