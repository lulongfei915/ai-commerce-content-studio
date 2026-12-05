/* global console, document, getComputedStyle, localStorage, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/canvas-case-picker');
const fixtures = resolve(import.meta.dirname, '../../../docs/案例素材');
const product = {
  id: 'cup', sku: 'CUP-01', name: '咖啡杯', category: 'home', version: 1, fact_version: 1,
  facts: {}, photos: [], readiness: {},
};
const task = {
  id: 'task', name: '咖啡杯制作', version: 1, status: 'draft', products: [product],
  positions: [{ id: 'position', product_id: product.id, purpose: 'main', status: 'unfilled' }],
};
const categories = [
  { id: 'home', label: '家居日用', fields: [] },
  { id: 'apparel', label: '鞋服', fields: [] },
];
const assets = ['botanical-light', 'soft-color-blocks', 'floating-sneaker', 'everyday-jacket', 'whole-to-detail', 'warm-vintage'];
const cases = ['自然侧光 · 商品棚拍', '柔和配色 · 细节图', '留白之间，自在生长', '把日常，穿成风格',
  '从全貌，到每处细节', '复古暖调 · 商品质感', '居家场景 · 商品短片', '自然光下的质感研究',
].map((name, index) => ({
  id: `case-${index}`, name, category: index < 2 || index > 5 ? 'home' : 'apparel',
  media: index === 6 ? 'video' : 'image', source: '公司案例库',
  usage_scope: index === 3 ? null : '公司内部 AI 创作参考',
  usage_purposes: index === 3 ? [] : ['main'], version: 1, file_version: 1, file_id: `file-${index}`,
}));

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const [width, columns] of [[1280, 3], [640, 2], [390, 1], [320, 1]]) {
    const page = await browser.newPage({ viewport: { width, height: 760 }, hasTouch: width < 480 });
    const errors = [];
    const requests = [];
    let empty = false;
    let layout = { version: 1, positions: [] };
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('zaowu-studio-task:studio:user', 'task'));
    await page.route('**/api/v1/**', (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace('/api/v1', '');
      const json = (data) => route.fulfill({ json: data });
      if (path === '/me') return json({
        tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
        email: 'test@example.test', csrf_token: 'test', role: 'admin',
        permissions: ['view', 'create', 'manage'],
      });
      if (path === '/tasks') return json({ items: [task], next_cursor: null });
      if (path === '/tasks/task') return json(task);
      if (path === '/products/categories') return json(categories);
      if (path === '/tasks/task/canvas') return json({
        nodes: layout.positions.map(({ id }) => {
          const item = cases.find((entry) => `case:${entry.id}` === id);
          return {
            id, kind: 'case', source_id: item.id, label: item.name, media: item.media,
            status: 'ready', previewable: true, referenceable: true, file_version: item.file_version,
          };
        }),
        edges: [], creations: [], layout, viewport: { version: 1, x: 0, y: 0, zoom: 1 },
      });
      if (path === '/tasks/task/canvas/layout') {
        layout = { version: layout.version + 1, positions: route.request().postDataJSON().positions };
        return json(layout);
      }
      if (path === '/cases') {
        const filters = Object.fromEntries(url.searchParams);
        requests.push(filters);
        return json({ items: empty ? [] : cases.filter((item) =>
          (!filters.category || item.category === filters.category)
          && (!filters.media || item.media === filters.media)
          && (!filters.q || item.name.includes(filters.q))), next_cursor: null });
      }
      if (path.endsWith('/preview')) {
        const index = Number(path.match(/case-(\d+)/)?.[1] ?? 0);
        return route.fulfill({ path: resolve(fixtures, `${assets[index % assets.length]}.jpg`), contentType: 'image/jpeg' });
      }
      return json([]);
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const mobileNav = page.getByRole('button', { name: '打开工作区导航' });
    await page.getByText(task.name, { exact: true }).first().waitFor();
    if (await mobileNav.isVisible()) await mobileNav.click();
    await page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name: '画布', exact: true }).click();

    const add = page.getByRole('button', { name: '添加节点', exact: true });
    const picker = page.getByRole('dialog', { name: '案例灵感', exact: true });
    const toolbar = picker.locator('.case-picker-toolbar');
    const results = picker.locator('.case-picker-results');
    const search = picker.getByRole('searchbox', { name: '搜索案例名称或来源' });
    const category = picker.getByRole('combobox', { name: '筛选案例品类' });
    async function openPicker() {
      await add.click();
      await page.getByRole('button', { name: '从案例灵感选取' }).click();
      await expect(picker).toBeVisible();
    }
    await openPicker();
    await expect(picker.getByRole('article')).toHaveCount(cases.length);
    await expect(page.getByRole('tooltip', { name: '添加节点' })).toBeHidden();
    expect(await picker.getByRole('heading', { name: '案例灵感' }).evaluate((heading) => {
      const { left, top, width, height } = heading.getBoundingClientRect();
      return heading.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    })).toBe(true);
    const [searchBox, categoryBox, mediaBox] = await Promise.all([
      search.boundingBox(), category.boundingBox(), picker.getByRole('group', { name: '筛选案例媒体' }).boundingBox(),
    ]);
    expect(Math.abs(categoryBox.y - mediaBox.y)).toBeLessThan(2);
    if (columns === 3) expect(Math.abs(searchBox.y + searchBox.height / 2 - (categoryBox.y + categoryBox.height / 2))).toBeLessThan(2);
    else expect(searchBox.y + searchBox.height).toBeLessThan(categoryBox.y);
    expect(await picker.locator('.case-picker-grid').evaluate((grid) =>
      getComputedStyle(grid).gridTemplateColumns.split(' ').length)).toBe(columns);
    expect(await picker.evaluate((dialog) => {
      const bounds = dialog.getBoundingClientRect();
      return bounds.left >= 0 && bounds.right <= document.documentElement.clientWidth;
    })).toBe(true);
    expect(await results.evaluate((el) => el.scrollWidth)).toBe(await results.evaluate((el) => el.clientWidth));
    await expect.poll(() => results.locator('img').first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    if (width === 1280 || width === 390) await page.screenshot({ path: resolve(output, `cases-${width}.png`) });

    await search.fill('质感');
    await search.press('Enter');
    await expect(picker.getByRole('article')).toHaveCount(2);
    await picker.getByRole('button', { name: '视频', exact: true }).click();
    await picker.getByRole('button', { name: '清除筛选' }).click();
    await expect(picker.getByRole('article')).toHaveCount(cases.length);
    await picker.getByRole('button', { name: '图片', exact: true }).click();
    await expect(picker.getByRole('article')).toHaveCount(cases.length - 1);
    const last = picker.getByRole('button', { name: `预览 ${cases.at(-1).name}` });
    const toolbarBefore = await toolbar.boundingBox();
    await last.scrollIntoViewIfNeeded();
    const scroll = await results.evaluate((el) => el.scrollTop);
    expect(scroll).toBeGreaterThan(0);
    expect(await toolbar.boundingBox()).toEqual(toolbarBefore);
    await last.click();
    const preview = page.getByRole('dialog', { name: cases.at(-1).name });
    await expect(preview.getByText('公司内部 AI 创作参考')).toBeVisible();
    const previewBox = await preview.boundingBox();
    expect(Math.abs(previewBox.x + previewBox.width / 2 - width / 2)).toBeLessThan(2);
    if (width === 1280) await page.screenshot({ path: resolve(output, 'preview-1280.png') });
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(last).toBeFocused();
    expect(await results.evaluate((el) => el.scrollTop)).toBe(scroll);
    await expect(picker.getByRole('button', { name: '图片', exact: true })).toHaveAttribute('aria-pressed', 'true');

    const first = picker.getByRole('article', { name: cases[0].name });
    await first.getByRole('button', { name: '添加到画布' }).click();
    await expect(picker).toHaveCount(0);
    await expect(page.locator('.react-flow__node[data-id="case:case-0"]')).toHaveClass(/canvas-focused/);
    expect(layout.positions.map(({ id }) => id)).toEqual(['case:case-0']);
    await openPicker();
    await expect(first.getByRole('button', { name: '已在画布' })).toBeDisabled();
    await picker.getByRole('button', { name: '关闭画布浮层' }).click();
    empty = true;
    await openPicker();
    await expect(picker.getByText('公司案例库还没有案例')).toBeVisible();
    if (width === 1280 || width === 390) await page.screenshot({ path: resolve(output, `empty-${width}.png`) });
    await picker.getByRole('button', { name: '前往案例库' }).click();
    await expect(page.getByRole('button', { name: '新增案例' })).toBeVisible();
    expect(requests).toContainEqual({ q: '质感', media: 'video' });
    expect(errors).toEqual([]);
    console.log(`${width}px: ${columns} columns, fixed filters, preview return, placement and empty state passed`);
    await page.close();
  }
} finally {
  await browser.close();
}
