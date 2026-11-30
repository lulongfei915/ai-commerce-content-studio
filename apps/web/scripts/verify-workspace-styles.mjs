/* global Buffer, console, document, localStorage, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/workspace-styles');
const photo = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-white.jpg');
const product = {
  id: 'product', sku: 'CUP-01', name: '咖啡杯', category: 'apparel', version: 1,
  facts: {}, photos: [{ file_id: 'unavailable', version: 1 }, { file_id: 'available', version: 1 }],
};
const task = {
  id: 'task', name: '咖啡杯制作', version: 1, status: 'draft', products: [product],
  positions: [{ id: 'position', product_id: product.id, purpose: 'main', status: 'unfilled' }],
};
const parameters = { model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 };

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const errors = [];
    const sources = [];
    let showTaskResults = false;
    const drafts = ['first', 'second'].map((id, index) => ({
      id, task_id: task.id, product_id: product.id, entry: 'batch', purpose: 'main',
      batch_position_id: 'position', version: 1, references: [], prompt: index ? '展示商品细节' : '',
      parameters: index ? { ...parameters, ratio: '16:9', count: 2 } : parameters,
    }));
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('zaowu-studio-task:studio:user', 'task');
      localStorage.setItem('zaowu-studio-entry:studio:user', 'batch');
    });
    await page.route('**/api/v1/**', (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      const json = (data) => route.fulfill({ json: data });
      if (path === '/me') return json({
        tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
        email: 'test@example.test', csrf_token: 'test', role: 'admin',
        permissions: ['view', 'create', 'manage', 'review'],
      });
      if (path === '/tasks' || path === '/products' || path === '/cases') {
        return json({ items: path === '/tasks' ? [task] : [], next_cursor: null });
      }
      if (path === '/tasks/task') return json(task);
      if (path === '/tasks/task/batches/image') return json({ ...parameters, prompt: '', version: 0 });
      if (path === '/tasks/task/creations') return json(drafts);
      if (path === '/tasks/task/results' && showTaskResults) return json([{
        asset_id: 'result', version_id: 'v1', label: '咖啡杯主图', product_id: product.id,
        media: 'image', status: 'approved', version: 1, file_version: 1, previewable: true,
      }]);
      if (path === '/creations/first/readiness') return json({ blockers: [], warnings: [], ready: true });
      if (path.endsWith('/unavailable/preview')) return route.fulfill({ status: 404 });
      if (path.endsWith('/preview')) return route.fulfill({ path: photo, contentType: 'image/jpeg' });
      if (path === '/files/uploads') return json({ id: 'upload', upload_path: '/api/v1/test-upload' });
      if (path === '/test-upload') return route.fulfill({ status: 204 });
      if (path === '/files/upload/complete') return json({ id: 'upload' });
      if (path === '/creations/first/references') {
        const input = route.request().postDataJSON();
        sources.push(input.source_id);
        drafts[0] = {
          ...drafts[0], version: drafts[0].version + 1,
          references: [...drafts[0].references, {
            id: input.source_id, ...input, origin: 'independent', file_id: input.source_id,
            file_version: 1, media: 'image', label: input.source_id === 'upload' ? 'reference.jpg' : '商品实拍',
          }],
        };
        return json(drafts[0]);
      }
      return json([]);
    });
    await page.goto(origin);
    await expect(page.locator('.workspace')).toBeVisible();
    const nav = async (name) => {
      const open = page.getByRole('button', { name: '打开工作区导航' });
      if (await open.isVisible()) await open.click();
      await page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name, exact: true }).click();
    };
    for (const [key, view, searchName] of [
      ['cases', '案例灵感', '搜索案例'], ['review', '审核中心', '搜索资产'],
      ['library', '资产与交付', '搜索资产'],
    ]) {
      await nav(view);
      if (key === 'library') await page.getByRole('button', { name: '公司素材', exact: true }).click();
      const input = page.getByRole('searchbox', { name: searchName });
      const field = input.locator('..');
      await input.click();
      await expect(field).toHaveCSS('border-color', 'rgb(82, 126, 61)');
      await expect(field).toHaveCSS('height', '40px');
      await expect(input).toHaveCSS('outline-style', 'none');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(input).toBeFocused();
      await expect(field).toHaveCSS('border-color', 'rgb(82, 126, 61)');
      await page.screenshot({ path: resolve(output, `${key}-${width}.png`) });
    }
    await nav('批量制作');
    const list = page.getByRole('list', { name: '生成项清单' });
    const specs = list.locator('.batch-item-specs');
    await expect(specs).toHaveText(['1:1 · 1K · 1 张', '16:9 · 1K · 2 张']);
    const [firstSpec, secondSpec] = await Promise.all([specs.first().boundingBox(), specs.last().boundingBox()]);
    expect(firstSpec.x).toBeCloseTo(secondSpec.x);
    if (width < 700) {
      const context = await list.locator('.batch-item-context').first().boundingBox();
      expect(firstSpec.y).toBeGreaterThanOrEqual(context.y + context.height);
    }
    await list.getByRole('button', { name: '编辑', exact: true }).first().click();
    const openReference = () => page.getByRole('button', { name: /添加参考|参考 ·/ }).first().click();
    await openReference();
    await expect(page.getByRole('button', { name: '实拍 1 · 预览不可用', exact: true })).toBeVisible();
    const available = page.getByRole('button', { name: '实拍 2', exact: true });
    await expect.poll(() => available.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByText('暂无任务作品', { exact: true })).toBeVisible();
    await expect(page.locator('input[type=file]')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: resolve(output, `batch-${width}.png`) });
    await available.click();
    await expect(page.getByRole('button', { name: '实拍 2 · 已添加', exact: true })).toBeDisabled();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '本地上传', exact: true }).click();
    await (await chooser).setFiles({ name: 'reference.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('fixture') });
    await expect(page.getByRole('region', { name: '已添加参考' })).toContainText('reference.jpg');
    expect(sources).toEqual(['available', 'upload']);
    await page.getByRole('button', { name: '添加案例参考' }).click();
    await expect(page.getByRole('searchbox', { name: '搜索案例名称或来源' })).toBeVisible();
    showTaskResults = true;
    await page.getByRole('button', { name: '返回', exact: true }).click();
    await openReference();
    const taskResult = page.getByRole('button', { name: /咖啡杯主图/ });
    await expect.poll(() => taskResult.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
    await page.close();
    console.log(`${width}px search and batch styles passed`);
  }
} finally {
  await browser.close();
}
