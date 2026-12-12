/* global console, getComputedStyle, localStorage, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/batch-info-layout');
const photo = resolve(import.meta.dirname, '../../../prototype/ui-refresh/cup-01.jpg');
const secondPhoto = resolve(import.meta.dirname, '../../../prototype/ui-refresh/cup-02.jpg');
const product = {
  id: 'product', sku: 'CUP-012345678901234567890', name: '便携随行系列粉色咖啡杯',
  category: 'home', version: 1, fact_version: 1, readiness: {},
  facts: {
    color: { value: '粉色', evidence: '商品确认单' },
    specification: { value: '带盖随行杯', evidence: '商品确认单' },
  },
  photos: [{ file_id: 'front', version: 1 }, { file_id: 'side', version: 1 }],
};
const position = { id: 'main', product_id: product.id, purpose: 'main', status: 'unfilled' };
const task = {
  id: 'layout', name: `${product.name}制作`, version: 1, status: 'draft', products: [product],
  positions: [position, { ...position, id: 'detail', purpose: 'detail', module: '局部特写' }],
};
const parameters = { model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 };
const draft = {
  id: 'draft', task_id: task.id, product_id: product.id, entry: 'batch', purpose: 'main',
  batch_position_id: 'main', version: 1, references: [], prompt: '生成商品主图', parameters,
  batch_overrides: ['prompt'], template_id: null, template_version: null, video_parameters: null,
};
const submitted = { ...draft, id: 'submitted', prompt: '白底商品图' };
const execution = {
  id: '463adf97-8383-4431-884c-a7c2da2bc7e0', media: 'image', submitted_by: 'user',
  outputs: [{ id: 'result', status: 'pending_review' }],
};
const longPrompt = Array.from({ length: 12 }, (_, i) => `画面 ${i + 1}  保留杯身的颜色和轮廓。\n${'long-value-'.repeat(12)}`).join('\n');
const snapshot = {
  submitted_at: '2026-12-01T08:18:25Z', execution,
  inputs: {
    draft: submitted, references: [], product_photos: product.photos,
    product_fact_version: 1,
  },
};

async function openNav(page, name) {
  const toggle = page.getByRole('button', { name: '打开工作区导航' });
  if (page.viewportSize().width <= 700) await toggle.click();
  await page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name, exact: true }).click();
}

async function withinViewport(container, scrollArea) {
  await expect(container).toBeInViewport({ ratio: 1 });
  const [actual, available] = await container.locator(scrollArea).evaluate((el) => [el.scrollWidth, el.clientWidth]);
  expect(actual).toBe(available);
  await expect(container.getByRole('button', { name: '关闭', exact: true }).first()).toBeInViewport({ ratio: 1 });
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [width, height] of [[1440, 840], [390, 650], [320, 560]]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 700 });
    const errors = [];
    let active = draft;
    let recordPrompt = submitted.prompt;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('zaowu-studio-task:studio:user', 'layout');
      localStorage.setItem('zaowu-studio-entry:studio:user', 'batch');
    });
    await page.route('**/api/v1/**', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.slice('/api/v1'.length);
      const json = (data) => route.fulfill({ json: data });
      if (path === '/me') return json({
        tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
        email: 'test@example.test', csrf_token: 'test', role: 'admin', permissions: ['view', 'create'],
      });
      if (path === '/tasks') return json({ items: [task], next_cursor: null });
      if (path === '/products') return json({ items: [product], next_cursor: null });
      if (path === '/products/categories') return json([{ id: 'home', label: '家居日用', fields: [] }]);
      if (path === '/tasks/layout') return json(task);
      if (path === '/tasks/layout/creations') return json(url.searchParams.get('entry') === 'batch' ? [active, submitted] : []);
      if (path === '/tasks/layout/batches/image') return json({ ...parameters, prompt: '', version: 1 });
      if (path.endsWith('/image/executions')) return json([{ item_id: submitted.id, execution }]);
      if (path.endsWith('/record')) {
        return json({ ...snapshot, inputs: { ...snapshot.inputs, draft: { ...submitted, prompt: recordPrompt } } });
      }
      if (path.endsWith('/items/draft')) {
        expect(request.method()).toBe('PATCH');
        expect(request.postDataJSON()).toEqual({ expected_version: 1, position_id: 'detail' });
        active = { ...active, purpose: 'detail', batch_position_id: 'detail', version: 2 };
        return json(active);
      }
      if (path.endsWith('/readiness')) return json({ issues: [] });
      if (path.endsWith('/preview')) return route.fulfill({ path: path.includes('/side/') ? secondPhoto : photo });
      return json([]);
    });

    await page.goto(origin, { waitUntil: 'networkidle' });
    await expect(page.locator('.workspace')).toBeVisible({ timeout: 30000 });
    await openNav(page, '批量制作');
    await page.getByRole('list', { name: '生成项清单' }).getByRole('button', { name: '编辑', exact: true }).click();
    await page.getByRole('button', { name: '商品与用途' }).click();
    const scope = page.locator(width >= 1100 ? '.batch-panel' : '.batch-drawer');
    const current = scope.getByRole('group', { name: '当前交付位置' });
    await expect(current).toContainText('主图');
    await expect(scope.getByRole('region', { name: '当前商品资料' })).toContainText('商品确认单');
    await withinViewport(scope, '.batch-panel-body');
    const replacement = scope.getByRole('button', { name: '更换并核对' });
    await expect(replacement).toBeDisabled();
    await scope.getByRole('combobox', { name: '目标交付位置' }).selectOption('detail');
    await page.screenshot({ path: resolve(output, `scope-${width}.png`) });
    await replacement.click();
    await expect(current).toContainText('局部特写');
    await expect(replacement).toBeDisabled();
    await scope.getByRole('button', { name: '关闭', exact: true }).click();

    const menu = page.getByRole('button', { name: '第 02 项更多操作' });
    await menu.click();
    await page.getByRole('menuitem', { name: '查看信息' }).click();
    const info = page.getByRole('dialog', { name: '生成信息' });
    await expect(info.getByRole('region', { name: '生成参数' })).toContainText('Seedream 5.5');
    await expect(info.getByRole('region', { name: '提示词' })).toContainText(submitted.prompt);
    await expect.poll(() => info.getByRole('region', { name: '参考素材' }).locator('img').first()
      .evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    await withinViewport(info, '.batch-record-body');
    await info.screenshot({ path: resolve(output, `record-${width}.png`) });
    await expect(info.getByRole('button', { name: '关闭' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();

    recordPrompt = longPrompt;
    await menu.click();
    await page.getByRole('menuitem', { name: '查看信息' }).click();
    await expect(info.getByRole('region', { name: '提示词' })).toContainText('画面 12');
    await withinViewport(info, '.batch-record-body');
    await expect(info.getByRole('region', { name: '参考素材' })).toBeInViewport({ ratio: 1 });
    const body = info.locator('.batch-record-body');
    expect(await body.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(1);
    const prompt = info.locator('.batch-record-prompt');
    expect(await prompt.evaluate((element) => element.scrollHeight)).toBeGreaterThan(await prompt.evaluate((element) => element.clientHeight));
    await prompt.focus();
    await expect(prompt).toBeFocused();
    await page.keyboard.press('End');
    await expect.poll(() => prompt.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    await expect(info.getByRole('region', { name: '参考素材' })).toBeInViewport({ ratio: 1 });
    await expect(info.getByRole('button', { name: '关闭' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');

    await openNav(page, '商品资料');
    await page.getByRole('button', { name: `查看资料：${product.name}` }).click();
    const details = page.getByRole('dialog', { name: '商品资料' });
    await expect(details.getByText('商品事实已确认')).toBeVisible();
    await expect(details.getByText('粉色', { exact: true })).toHaveCount(1);
    await details.getByRole('button', { name: '查看实拍 2' }).click();
    const image = details.getByRole('img', { name: `${product.name}实拍 2` });
    await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
    await expect(image).toHaveCSS('object-fit', 'contain');
    await withinViewport(details, '.product-dialog-body');
    await expect(details.getByRole('button', { name: '用此商品创作' })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: resolve(output, `product-${width}.png`) });
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: `查看资料：${product.name}` })).toBeFocused();

    await openNav(page, '批量制作');
    await menu.click();
    await page.getByRole('menuitem', { name: '编辑', exact: true }).click();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    const editPanel = page.locator(width >= 1100 ? '.batch-panel' : '.batch-drawer');
    const promptEditor = editPanel.getByRole('textbox', { name: '提示词' });
    const editorPrompt = '保留商品实拍外观，使用自然光和干净背景。'.repeat(70);
    await promptEditor.fill(editorPrompt);
    await expect.poll(() => promptEditor.evaluate((element) => getComputedStyle(element).overflowY)).toBe('auto');
    await expect.poll(() => promptEditor.evaluate((element) => element.clientHeight)).toBeLessThanOrEqual(420);
    await expect(editPanel.getByRole('button', { name: '保存并重新生成' })).toBeVisible();
    await withinViewport(editPanel, '.batch-panel-body');
    await editPanel.screenshot({ path: resolve(output, `prompt-edit-${width}.png`) });

    expect(errors).toEqual([]);
    await page.close();
    console.log(`Batch scope, generation record, and product details passed at ${width}x${height}`);
  }
  console.log(output);
} finally {
  await browser.close();
}
