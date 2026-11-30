/* global console, document, innerHeight, localStorage, process, requestAnimationFrame, scrollY, URL, window */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const screenshotDirectory = process.env.STUDIO_CANVAS_SCREENSHOTS;
const session = {
  tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
  email: 'test@example.test', csrf_token: 'test', role: 'admin',
  permissions: ['view', 'create', 'manage', 'review'],
};
const product = {
  id: 'product', sku: 'CUP-01', name: '咖啡杯', category: 'apparel', version: 1, facts: {}, photos: [],
};
const task = {
  id: 'task', name: '咖啡杯制作', version: 1, status: 'draft', products: [product],
  positions: [{ id: 'position', product_id: product.id, purpose: 'main', status: 'unfilled' }],
};
const node = {
  id: 'upload:sample', kind: 'upload', source_id: 'sample', label: '咖啡杯素材', media: 'image',
  product_id: product.id, status: 'ready', previewable: false, referenceable: true,
};
const savedViewport = { x: 44, y: 69, zoom: 0.75, version: 1 };

function gate() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

async function enter(page, name) {
  const mobileNav = page.getByRole('button', { name: '打开工作区导航' });
  if (await mobileNav.isVisible()) await mobileNav.click();
  await page.getByRole('navigation', { name: '工作区' })
    .getByRole('button', { name, exact: true }).click();
}

async function openList(page, count, canvasRoute) {
  await page.addInitScript(() => localStorage.setItem('zaowu-studio-task:studio:user', 'task'));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const json = data => route.fulfill({ json: data });
    if (path === '/me') return json(session);
    if (path === '/tasks/task') return json(task);
    if (path === '/tasks/task/canvas') return canvasRoute(route);
    if (path === '/tasks') return json({
      items: Array.from({ length: count }, (_, index) => ({
        ...task, id: index === 0 ? task.id : `task-${index}`, name: `咖啡杯任务 ${index + 1}`,
      })),
      next_cursor: null,
    });
    return json([]);
  });
  await page.goto(origin);
  await page.getByRole('heading', { name: task.name }).waitFor();
  await enter(page, '全部任务');
  await page.getByText('咖啡杯任务 1', { exact: true }).waitFor();
}

async function checkEntry(browser, width, stored) {
  const page = await browser.newPage({ viewport: { width, height: 760 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const moduleGate = gate();
  const dataGate = gate();
  let moduleStarted = false;
  let attempts = 0;
  let failInitialRequest = !stored;
  const loading = page.getByRole('status').filter({ hasText: '正在加载画布' });
  const frame = page.getByRole('region', { name: '制作画布' });
  const back = page.getByRole('button', { name: '返回全部任务' });
  try {
    await page.route(url => url.pathname.endsWith('/canvas/CanvasPage.tsx'), async route => {
      moduleStarted = true;
      await moduleGate.promise;
      await route.continue();
    });
    await openList(page, 3, async route => {
      attempts++;
      if (failInitialRequest) {
        await dataGate.promise;
        return route.fulfill({ status: 503, json: { detail: '暂时无法读取画布' } });
      }
      return route.fulfill({ json: {
        nodes: [node], edges: [], creations: [],
        layout: { positions: [{ id: node.id, x: stored ? 36 : 6000, y: stored ? 42 : 3600 }], version: 1 },
        viewport: stored ? savedViewport : null,
      } });
    });
    await enter(page, '画布');
    await expect.poll(() => moduleStarted).toBe(true);
    if (!stored) {
      // A request arriving while the module is still gated proves the two loads overlap.
      await expect.poll(() => attempts, { timeout: 1500 }).toBeGreaterThan(0);
    }
    await expect(frame).toBeVisible();
    await expect(loading).toHaveCount(1);
    await expect(loading).toBeVisible();
    await expect(frame).toHaveCSS('background-image', /radial-gradient/);
    const backBox = await back.boundingBox();
    const loadingBox = await loading.boundingBox();
    const toolGroups = page.locator('.canvas-tool-group');
    const initialTools = await Promise.all((await toolGroups.all()).map(group => group.boundingBox()));
    expect(loadingBox.y).toBeGreaterThan(200);
    expect(await frame.boundingBox()).toEqual({ x: 0, y: 0, width, height: 760 });
    if (screenshotDirectory) {
      await page.screenshot({ path: join(screenshotDirectory, `loading-${width}.png`) });
    }
    await page.evaluate(() => {
      window.canvasFirstPaint = new Promise(resolve => {
        const frame = () => {
          const node = document.querySelector('.react-flow__node');
          if (node && node.checkVisibility({ visibilityProperty: true })) {
            const { x, y, right, bottom } = node.getBoundingClientRect();
            resolve({ x, y, right, bottom });
          } else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      });
    });
    moduleGate.resolve();
    if (!stored) {
      dataGate.resolve();
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(back).toBeVisible();
      failInitialRequest = false;
      await page.getByRole('button', { name: '重试读取画布' }).click();
    }
    await expect(page.getByRole('button', { name: '放大', exact: true })).toBeEnabled();
    await expect(loading).toHaveCount(0);
    expect(await back.boundingBox()).toEqual(backBox);
    expect(await frame.boundingBox()).toEqual({ x: 0, y: 0, width, height: 760 });
    const readyTools = await Promise.all((await toolGroups.all()).map(group => group.boundingBox()));
    expect(initialTools).toEqual(readyTools);
    const firstPaint = await page.evaluate(() => window.canvasFirstPaint);
    expect(firstPaint.x).toBeGreaterThan(0);
    expect(firstPaint.y).toBeGreaterThan(0);
    expect(firstPaint.right).toBeLessThan(width);
    expect(firstPaint.bottom).toBeLessThan(760);
    if (screenshotDirectory) {
      await page.screenshot({ path: join(screenshotDirectory, `ready-${width}.png`) });
    }
    if (stored) {
      await expect(page.locator('.react-flow__viewport')).toHaveCSS('transform', 'matrix(0.75, 0, 0, 0.75, 44, 69)');
      await page.route('**/canvas/viewport', route => route.fulfill({ json: { ...route.request().postDataJSON(), version: 2 } }));
      await page.getByRole('button', { name: '放大', exact: true }).click();
      await expect(page.locator('.canvas-zoom')).toHaveText('90%');
    }
    await back.click();
    await expect(page.getByRole('heading', { name: '全部任务' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    moduleGate.resolve();
    dataGate.resolve();
    await page.close();
  }
}

async function checkScroll(browser, width, count) {
  const height = 760;
  const page = await browser.newPage({ viewport: { width, height } });
  try {
    await openList(page, count);
    const root = page.locator('html');
    await expect(root).toHaveCSS('overscroll-behavior-y', 'none');
    const scrollRange = await root.evaluate(el => el.scrollHeight - innerHeight);
    if (count === 3 && width > 700) expect(scrollRange).toBe(0);
    else expect(scrollRange).toBeGreaterThan(0);
    await page.mouse.move(width - 32, height - 60);
    await page.mouse.wheel(0, 10000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrollRange);
    await page.mouse.wheel(0, 10000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(scrollRange);
    await page.mouse.wheel(0, -20000);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    expect(await root.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
  } finally {
    await page.close();
  }
}

if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const results = await Promise.allSettled([
    checkEntry(browser, 1280, true), checkEntry(browser, 390, false), checkEntry(browser, 320, false),
    checkScroll(browser, 1280, 3), checkScroll(browser, 1280, 32), checkScroll(browser, 390, 32),
  ]);
  const failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : []);
  if (failures.length) throw new AggregateError(failures, 'Canvas entry and scroll checks failed.');
  console.log('Canvas entry and scroll checks passed.');
} finally {
  await browser.close();
}
