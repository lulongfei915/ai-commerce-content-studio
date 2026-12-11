/* global Buffer, console, document, innerHeight, localStorage, process, requestAnimationFrame, scrollY, URL, window */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const screenshotDirectory = process.env.STUDIO_CANVAS_SCREENSHOTS;
const session = {
  tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
  email: 'test@example.test', csrf_token: 'test', role: 'admin',
  permissions: ['view', 'create', 'manage', 'review', 'adopt'],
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

async function openList(page, count, canvasRoute, fixture = {}) {
  await page.addInitScript(() => localStorage.setItem('zaowu-studio-task:studio:user', 'task'));
  await page.route('**/api/v1/**', route => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    const json = data => route.fulfill({ json: data });
    if (path === '/me') return json(fixture.session ?? session);
    if (fixture.nodeDownload && /\/canvas\/nodes\/[^/]+\/download$/.test(path)) {
      return route.fulfill({
        path: fixture.nodeDownload,
        headers: { 'content-disposition': 'attachment; filename="skincare.jpg"' },
      });
    }
    if (path === '/tasks/task') return fixture.taskRoute ? fixture.taskRoute(route) : json(fixture.task ?? task);
    if (path === '/tasks/task/canvas') return canvasRoute(route);
    if (path === '/cases') return json({ items: [], next_cursor: null });
    if (fixture.canvasWrite && path.startsWith('/tasks/task/canvas/')) return fixture.canvasWrite(route, path);
    if (path === '/tasks') return json({
      items: Array.from({ length: count }, (_, index) => ({
        ...task, id: index === 0 ? task.id : `task-${index}`, name: `咖啡杯任务 ${index + 1}`,
      })),
      next_cursor: null,
    });
    return json([]);
  });
  await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.getByText('咖啡杯任务 1', { exact: true }).waitFor();
}

async function checkEntryCriticalPath(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const taskGate = gate();
  const panelGate = gate();
  let taskStarted = false;
  let moduleStarted = false;
  let canvasRequests = 0;
  let panelRequests = 0;
  try {
    await page.route(url => url.pathname.endsWith('/canvas/CanvasPage.tsx'), route => {
      moduleStarted = true;
      return route.continue();
    });
    await page.route(url => url.pathname.endsWith('/cases/CanvasCasePicker.tsx'), async route => {
      panelRequests++;
      await panelGate.promise;
      await route.continue();
    });
    await openList(page, 3, route => {
      canvasRequests++;
      return route.fulfill({ json: {
        nodes: [node], edges: [], creations: [], audio_nodes: [],
        layout: { positions: [{ id: node.id, x: 36, y: 42 }], version: 1 },
        viewport: savedViewport,
      } });
    }, {
      taskRoute: async (route) => {
        taskStarted = true;
        await taskGate.promise;
        return route.fulfill({ json: task });
      },
    });
    await enter(page, '画布');
    await expect.poll(() => taskStarted).toBe(true);
    await expect.poll(() => moduleStarted, { message: '画布代码应在任务详情返回前开始加载' }).toBe(true);
    await expect.poll(() => canvasRequests, { message: '画布数据应在任务详情返回前开始加载' }).toBe(1);
    taskGate.resolve();
    await expect(page.getByRole('button', { name: '缩放', exact: true }))
      .toBeVisible({ timeout: 15000 });
    expect(panelRequests, '首次打开画布无需加载案例选择器').toBe(0);
    expect(canvasRequests, '挂载应复用已经发出的画布请求').toBe(1);
    await page.getByRole('button', { name: '添加节点' }).click();
    await page.getByRole('button', { name: '从案例灵感选取' }).click();
    await expect.poll(() => panelRequests).toBe(1);
    const picker = page.getByRole('dialog', { name: '案例灵感' });
    await expect(picker.getByRole('status')).toHaveText('正在加载案例…');
    panelGate.resolve();
    await expect(picker.getByRole('searchbox')).toBeVisible();
  } finally {
    taskGate.resolve();
    panelGate.resolve();
    await page.close();
  }
}

async function checkCanvasTimeout(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const firstResponse = gate();
  let waiting = 0;
  let retrying = false;
  let retried = 0;
  try {
    await page.clock.install();
    await openList(page, 3, async route => {
      if (retrying) {
        retried++;
      } else {
        waiting++;
        await firstResponse.promise;
      }
      return route.fulfill({ json: {
        nodes: [], edges: [], creations: [], audio_nodes: [],
        layout: { positions: [], version: 0 }, viewport: null,
      } });
    });
    await enter(page, '画布');
    await expect.poll(() => waiting).toBeGreaterThan(0);
    await page.clock.fastForward(16000);
    await expect(page.getByRole('alert')).toContainText('读取画布超时');
    retrying = true;
    await page.getByRole('button', { name: '重试读取画布' }).click();
    await expect(page.getByRole('region', { name: '制作画布' })).toHaveAttribute('data-ready', 'true');
    expect(retried).toBeGreaterThan(0);
  } finally {
    firstResponse.resolve();
    await page.close();
  }
}

async function checkViewportFallback(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  try {
    await page.clock.install();
    await page.addInitScript(() => {
      const observe = window.ResizeObserver.prototype.observe;
      window.ResizeObserver.prototype.observe = function (target, options) {
        if (!target.matches('.react-flow__node')) observe.call(this, target, options);
      };
    });
    await openList(page, 3, route => route.fulfill({ json: {
      nodes: [node], edges: [], creations: [], audio_nodes: [],
      layout: { positions: [{ id: node.id, x: 36, y: 42 }], version: 1 },
      viewport: null,
    } }));
    await enter(page, '画布');
    const frame = page.getByRole('region', { name: '制作画布' });
    await expect(frame.getByRole('button', { name: '缩放', exact: true })).toBeVisible();
    await expect(frame).toHaveAttribute('data-ready', 'false');
    await page.clock.fastForward(1100);
    await expect(frame).toHaveAttribute('data-ready', 'true');
    await expect(frame.getByText('正在加载画布…', { exact: true })).toHaveCount(0);
  } finally {
    await page.close();
  }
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
    await expect(page.getByRole('button', { name: '缩放', exact: true })).toBeEnabled({ timeout: 15000 });
    await expect(loading).toHaveCount(0);
    await expect(page.getByRole('button', { name: /切换制作方式|画布 SKU/ })).toHaveCount(0);
    await expect(page.getByText('已保存', { exact: true })).toHaveCount(0);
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
      const zoom = page.getByRole('button', { name: '缩放', exact: true });
      await zoom.click();
      await page.getByRole('button', { name: '放大', exact: true }).click();
      await expect(zoom).toContainText('90%');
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

async function checkNodeDrag(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  let layout = { positions: [{ id: node.id, x: 36, y: 42 }], version: 1 };
  let viewport = savedViewport;
  const flowNode = page.locator('.react-flow__node');
  const camera = page.locator('.react-flow__viewport');
  const move = page.getByRole('button', { name: '抓手工具' });
  async function drag(x, y, dx, dy) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  }

  try {
    await openList(page, 3, route => route.fulfill({
      json: { nodes: [node], edges: [], creations: [], layout, viewport },
    }));
    await page.route('**/canvas/layout', route => {
      const { expected_version, positions } = route.request().postDataJSON();
      expect(expected_version).toBe(layout.version);
      layout = { positions, version: layout.version + 1 };
      return route.fulfill({ json: layout });
    });
    await page.route('**/canvas/viewport', route => {
      const { x, y, zoom } = route.request().postDataJSON();
      viewport = { x, y, zoom, version: viewport.version + 1 };
      return route.fulfill({ json: viewport });
    });
    await enter(page, '画布');
    await expect(flowNode).toBeVisible();
    const before = await flowNode.boundingBox();
    await drag(before.x + before.width / 2, before.y + before.height / 2, 90, 60);
    await expect.poll(() => layout.version).toBe(2);
    const [position] = layout.positions;
    expect(position.id).toBe(node.id);
    expect(position.x).toBeGreaterThan(36);
    expect(position.y).toBeGreaterThan(42);
    await expect(camera).toHaveCSS('transform', 'matrix(0.75, 0, 0, 0.75, 44, 69)');
    await expect.poll(async () => (await flowNode.boundingBox()).x).toBeCloseTo(
      before.x + (position.x - 36) * viewport.zoom,
    );

    await move.click();
    await expect(move).toHaveAttribute('aria-pressed', 'true');
    const grabbed = await flowNode.boundingBox();
    await drag(grabbed.x + grabbed.width / 2, grabbed.y + grabbed.height / 2, 90, 60);
    await expect.poll(() => viewport).toEqual({ x: 134, y: 129, zoom: 0.75, version: 2 });
    expect(layout.version).toBe(2);
    await drag(850, 350, 75, 45);
    await expect.poll(() => viewport).toEqual({ x: 209, y: 174, zoom: 0.75, version: 3 });
    expect(layout.version).toBe(2);
    await expect(camera).toHaveCSS('transform', 'matrix(0.75, 0, 0, 0.75, 209, 174)');
    const zoom = page.getByRole('button', { name: '缩放', exact: true });
    await zoom.click();
    const zoomPanel = page.getByRole('group', { name: '画布缩放' });
    await zoomPanel.getByRole('button', { name: '缩放至 50%' }).click();
    await expect(zoom).toContainText('50%');
    await zoom.click();
    const percentage = zoomPanel.getByRole('spinbutton', { name: '缩放倍率' });
    await percentage.fill('85');
    await percentage.press('Enter');
    await expect.poll(() => viewport.zoom).toBe(0.85);
    await expect(zoom).toBeFocused();
    if (screenshotDirectory) {
      await zoom.click();
      await page.screenshot({ path: join(screenshotDirectory, 'canvas-zoom-1280.png') });
      await page.keyboard.press('Escape');
    }
    const afterPan = await flowNode.boundingBox();
    await page.getByRole('button', { name: '返回全部任务' }).click();
    await enter(page, '画布');
    await expect(flowNode).toBeVisible();
    await expect.poll(() => flowNode.boundingBox()).toEqual(afterPan);
  } finally {
    await page.close();
  }
}

async function checkSaveFeedback(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 740 }, hasTouch: width < 650 });
  const pending = gate();
  let viewport = savedViewport;
  let attempts = 0;
  try {
    await openList(page, 3, route => route.fulfill({
      json: {
        nodes: [node], edges: [], creations: [], viewport,
        layout: { positions: [{ id: node.id, x: 36, y: 42 }], version: 1 },
      },
    }));
    await page.route('**/canvas/viewport', async route => {
      attempts++;
      if (attempts === 1) {
        await pending.promise;
        return route.fulfill({ status: 503, json: { detail: 'fixture' } });
      }
      if (attempts === 3) return route.fulfill({ status: 409, json: { detail: 'version_conflict' } });
      const { x, y, zoom } = route.request().postDataJSON();
      viewport = { x, y, zoom, version: viewport.version + 1 };
      return route.fulfill({ json: viewport });
    });
    await enter(page, '画布');
    const zoom = page.getByRole('button', { name: '缩放', exact: true });
    const saves = page.locator('.canvas-saves');
    await expect(zoom).toBeEnabled();
    await expect(saves).toHaveCount(0);
    await zoom.click();
    await page.getByRole('button', { name: '缩放至 50%' }).click();
    await expect(saves.getByRole('status')).toHaveText('保存中');
    pending.resolve();
    await expect(saves.getByRole('status')).toContainText('视口未保存');
    const list = await page.getByRole('button', { name: '节点列表', exact: true }).boundingBox();
    const notice = await saves.boundingBox();
    expect(list.x + list.width).toBeLessThanOrEqual(notice.x);
    await saves.getByRole('button', { name: '重试' }).click();
    await expect(saves).toHaveCount(0);
    expect(viewport.zoom).toBe(0.5);
    await zoom.click();
    await page.getByRole('button', { name: '缩放至 100%' }).click();
    await expect(saves.getByRole('status')).toContainText('视口版本冲突');
    await saves.getByRole('button', { name: '载入服务器版本' }).click();
    await expect(saves).toHaveCount(0);
    await expect(zoom).toContainText('50%');
  } finally {
    pending.resolve();
    await page.close();
  }
}

async function checkResultPreview(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 760 } });
  const preview = page.getByRole('dialog', { name: '素材详情' });
  const draft = { ...node, id: 'creation:draft', source_id: 'draft', kind: 'creation', label: '图片生成' };
  const result = {
    ...node, id: 'result:result', source_id: 'result', kind: 'result', label: 'coffee-product-result-v1.png',
    source_creation_id: 'draft', execution_id: '451078c6-3be4-4c74-b4a9-9aff731f3908',
    file_version: 1, source_version: 1, previewable: true, purpose: 'main',
  };
  const resultNode = page.locator('.react-flow__node[data-id="result:result"]');
  const more = preview.getByRole('button', { name: '更多操作' });
  const adopt = preview.getByRole('button', { name: '采用至交付' });
  let status = 'approved';
  let receipt = null;
  let revokePayload;
  try {
    await openList(page, 3, route => route.fulfill({ json: {
      nodes: [draft, { ...result, status }], edges: [], creations: [],
      layout: { positions: [{ id: result.id, x: 36, y: 80 }, { id: draft.id, x: 300, y: 300 }], version: 1 },
      viewport: savedViewport,
    } }));
    await page.route('**/assets/result', route => route.fulfill({ json: {
      version: 1, media: 'image', status, product_id: product.id, purpose: 'main',
    } }));
    await page.route('**/assets/result/revoke', route => {
      revokePayload = route.request().postDataJSON();
      status = 'revoked';
      return route.fulfill({ json: { status } });
    });
    await page.route('**/delivery-positions/position/adoption', route => {
      if (route.request().method() === 'PUT') {
        expect(route.request().postDataJSON()).toEqual({
          version_id: 'result', expected_version_id: null,
        });
        receipt = { version_id: 'result', download: '/download' };
      }
      return route.fulfill({ json: receipt });
    });
    await page.route('**/canvas/preview/result%3Aresult?*', route => route.fulfill({
      path: fileURLToPath(new URL('../src/features/tasks/sneaker-white.jpg', import.meta.url)),
      contentType: 'image/jpeg',
    }));
    await enter(page, '画布');
    await resultNode.dblclick();
    const image = preview.getByRole('img', { name: '生成图片' });
    await expect.poll(() => image.evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
    await expect(image).toBeInViewport({ ratio: 0.999 });
    await expect(adopt).toBeInViewport({ ratio: 0.999 });
    expect(await preview.locator('.canvas-panel-content').evaluate(el => el.scrollWidth))
      .toBeLessThanOrEqual(await preview.locator('.canvas-panel-content').evaluate(el => el.clientWidth));
    const badgeBox = await preview.getByText('已批准', { exact: true }).boundingBox();
    const adoptBox = await adopt.boundingBox();
    if (width === 320) expect(adoptBox.y).toBeGreaterThan(badgeBox.y + badgeBox.height);
    else if (width > 700) expect(Math.abs(adoptBox.y - badgeBox.y)).toBeLessThan(8);
    await expect(preview.getByText('素材信息').locator('..')).not.toHaveAttribute('open', '');
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, `result-preview-${width}.png`) });

    await more.click();
    const locate = preview.getByRole('menuitem', { name: '定位来源节点' });
    await expect(locate).toBeInViewport({ ratio: 0.999 });
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await expect(preview).toBeVisible();

    await adopt.click();
    await expect(preview.getByText('已采用', { exact: true })).toBeVisible();
    await more.click();
    await preview.getByRole('menuitem', { name: '撤回批准' }).click();
    const reason = preview.getByRole('textbox', { name: '撤回原因' });
    await expect(reason).toBeFocused();
    const revoke = preview.getByRole('button', { name: '撤回该版本批准' });
    await expect(revoke).toBeDisabled();
    await reason.fill('需要更正商品文案');
    await revoke.click();
    await expect(preview.getByText('已撤回', { exact: true })).toBeVisible();
    await expect(adopt).toHaveCount(0);
    expect(revokePayload).toEqual({ version: 1, reason: '需要更正商品文案' });

    await more.click();
    await locate.click();
    await expect(preview).toBeHidden();
    await expect(page.getByRole('button', { name: '编辑节点' })).toBeVisible();
  } finally {
    await page.close();
  }
}

async function checkRemovedNode(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  const source = { ...node, id: 'creation:source', kind: 'creation', source_id: 'source',
    submitted: true, label: '已生成节点' };
  const target = { ...source, id: 'creation:target', source_id: 'target', label: '下游生成节点' };
  const result = { ...node, id: 'result:output', kind: 'result', source_id: 'output',
    source_creation_id: 'source' };
  const edges = [{ id: 'ref', source: result.id, target: target.id, usage: 'expression' }];
  let layout = { version: 1, positions: [
    { id: source.id, x: 90, y: 120 }, { id: target.id, x: 380, y: 150 },
  ] };
  let dialogText;
  const selector = (id) => page.locator(`.react-flow__node[data-id="${id}"]`);
  try {
    await openList(page, 3, route => route.fulfill({
      json: { nodes: [source, target, result], edges, creations: [], layout, viewport: savedViewport },
    }));
    await page.route('**/canvas/layout', route => {
      const { expected_version, positions } = route.request().postDataJSON();
      expect(expected_version).toBe(layout.version);
      layout = { positions, version: layout.version + 1 };
      return route.fulfill({ json: layout });
    });
    await enter(page, '画布');
    await selector(source.id).locator('.canvas-node').click({ button: 'right' });
    page.once('dialog', async (dialog) => {
      dialogText = dialog.message();
      await dialog.accept();
    });
    await page.getByRole('menuitem', { name: '从画布移除' }).click();
    expect(dialogText).toContain('下游生成节点');
    await expect.poll(() => layout.positions[0].hidden).toBe(true);
    await expect(selector(source.id)).toHaveCount(0);
    await expect(selector(result.id)).toBeVisible();
    await expect(page.locator('.react-flow__edge[data-id="ref"]')).toBeVisible();
    await page.getByRole('button', { name: '返回全部任务' }).click();
    await enter(page, '画布');
    await expect(selector(target.id)).toBeVisible();
    await expect(selector(source.id)).toHaveCount(0);
    await page.getByRole('button', { name: '添加节点' }).click();
    await page.getByRole('button', { name: '恢复已移除节点' }).click();
    await page.getByRole('button', { name: '恢复 已生成节点' }).click();
    await expect(selector(source.id)).toBeVisible();
    await expect.poll(() => layout.version).toBe(3);
    expect(layout.positions[0]).toEqual({ id: source.id, x: 90, y: 120 });
    await expect(page.locator('.react-flow__edge[data-id="ref"]')).toBeVisible();
  } finally {
    await page.close();
  }
}

async function checkNodeList(browser, width) {
  const desktop = width > 650;
  const page = await browser.newPage({ viewport: { width, height: 740 }, hasTouch: !desktop });
  const resultNode = {
    ...node, id: 'result:output', kind: 'result', source_id: 'output', source_version: 1,
    label: '咖啡杯主图', status: 'candidate', file_id: 'image', file_version: 1, previewable: true,
  };
  const cloneId = 'copy:sample';
  const nodes = [resultNode];
  const layout = { positions: [{ id: resultNode.id, x: 260, y: 180 }], version: 1 };
  const image = join(import.meta.dirname, '../src/features/cases/skincare.jpg');
  try {
    await openList(page, 3, route => route.fulfill({
      json: { nodes, creations: [], edges: [], viewport: savedViewport, layout },
    }), { nodeDownload: image });
    await page.route('**/canvas/preview/*', route => route.fulfill({ path: image }));
    await page.route('**/canvas/nodes/*/copy', route => {
      const { x, y, expected_version, source_name } = route.request().postDataJSON();
      expect(expected_version).toBe(layout.version);
      layout.version++;
      layout.positions.push({ id: cloneId, x, y });
      nodes.push({ ...resultNode, id: cloneId, source_id: 'sample',
        display_name: source_name && `${source_name}（1）` });
      return route.fulfill({ status: 201, json: { id: cloneId } });
    });
    await page.route(url => decodeURIComponent(url.pathname).endsWith(`/canvas/nodes/${cloneId}`), route => {
      const request = route.request();
      if (request.method() === 'PATCH') {
        const { name, expected_version } = request.postDataJSON();
        expect(expected_version).toBe(layout.version);
        nodes[1].display_name = name;
      } else {
        expect(Number(new URL(request.url()).searchParams.get('expected_version'))).toBe(layout.version);
        nodes.pop();
        layout.positions.pop();
      }
      layout.version++;
      return route.fulfill({ status: 204 });
    });
    await enter(page, '画布');
    const toggle = page.getByRole('button', { name: '节点列表', exact: true });
    const hand = page.getByRole('button', { name: '抓手工具' });
    await hand.click();
    const panel = page.getByRole('dialog', { name: '节点列表' });
    if (desktop) {
      await toggle.hover();
      await expect(panel).toBeVisible();
      await page.mouse.move(900, 400);
      await expect(panel).toBeHidden();
    }
    await toggle.click();
    await expect(panel.getByText('1 个节点', { exact: true })).toBeVisible();
    const original = panel.locator('[data-node-id="result:output"]');
    const row = original.getByRole('button', { name: /图片1/ });
    const preview = panel.getByRole('group', { name: '作品预览' });
    if (desktop) await row.hover(); else await row.tap();
    await expect.poll(() => preview.getByRole('img', { name: '图片1' })
      .evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    expect((await preview.boundingBox()).x + (await preview.boundingBox()).width).toBeLessThanOrEqual(width);
    await expect(panel.getByRole('button', { name: '引用到画布' })).toHaveCount(0);
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, `node-list-${width}.png`) });
    if (desktop) {
      await panel.getByRole('button', { name: '关闭节点列表' }).hover();
      await expect(preview).toBeHidden();
    }
    const more = original.getByRole('button', { name: '更多操作' });
    await more.click();
    const menu = panel.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveCount(4);
    await expect(preview).toBeHidden();
    const [file] = await Promise.all([
      page.waitForEvent('download'), menu.getByRole('menuitem', { name: '下载' }).click(),
    ]);
    expect(file.suggestedFilename(), file.url()).toBe('skincare.jpg');
    expect(await file.failure()).toBeNull();
    await more.click();
    await menu.getByRole('menuitem', { name: '复制' }).click();
    const canvasClone = page.locator(`.react-flow__node[data-id="${cloneId}"]`);
    await expect(canvasClone).toHaveClass(/canvas-focused/);
    await expect(panel.getByRole('listitem')).toHaveCount(2);
    const cloneRow = panel.locator(`[data-node-id="${cloneId}"]`);
    const cloneButton = cloneRow.getByRole('button', { name: /图片1（1）/ });
    if (desktop) await cloneButton.hover(); else await cloneButton.tap();
    const cloneMore = cloneRow.getByRole('button', { name: '更多操作' });
    const namePosition = await cloneRow.locator('.canvas-node-list-name').boundingBox();
    const rowHeight = (await cloneRow.boundingBox()).height;
    await cloneMore.click();
    await menu.getByRole('menuitem', { name: '重命名' }).click();
    const input = cloneRow.getByRole('textbox', { name: '节点名称' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('图片1（1）');
    expect(Math.abs((await input.boundingBox()).x - namePosition.x)).toBeLessThanOrEqual(1);
    expect((await cloneRow.boundingBox()).height).toBe(rowHeight);
    await input.fill('取消后的名字');
    await input.press('Escape');
    await expect(cloneButton).toBeVisible();
    await expect(cloneMore).toBeFocused();
    await cloneMore.click();
    await menu.getByRole('menuitem', { name: '重命名' }).click();
    await input.fill('咖啡杯副本');
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, `node-list-rename-${width}.png`) });
    await panel.getByRole('button', { name: '保存', exact: true }).click();
    await expect(canvasClone.getByText('咖啡杯副本')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('咖啡杯任务 1', { exact: true })).toBeVisible();
    await enter(page, '画布');
    await expect(canvasClone.getByText('咖啡杯副本')).toBeVisible();
    await toggle.click();
    const renamed = cloneRow.getByRole('button', { name: /咖啡杯副本/ });
    if (desktop) await renamed.hover(); else await renamed.tap();
    await cloneMore.click();
    const remove = menu.getByRole('menuitem', { name: '删除' });
    if (desktop) {
      await remove.hover();
      await expect(remove).toHaveCSS('color', 'rgb(255, 255, 255)');
    }
    page.once('dialog', dialog => dialog.accept());
    await remove.click();
    await expect(panel.getByRole('listitem')).toHaveCount(1);
    await expect(canvasClone).toHaveCount(0);
    await expect(original).toBeVisible();
    await panel.getByRole('button', { name: '关闭节点列表' }).press('Escape');
    await expect(panel).toBeHidden();
  } finally {
    await page.close();
  }
}

async function checkDraftRemoval(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 740 } });
  const audio = { ...node, id: 'creation:audio', kind: 'creation', media: 'audio',
    status: 'draft', source_id: 'audio', label: '音频生成' };
  let layout = { positions: [
    { id: node.id, x: 70, y: 80 }, { id: audio.id, x: 420, y: 120 },
  ], version: 1 };
  const flow = page.locator('.react-flow__viewport');
  const audioNode = flow.locator('[data-id="creation:audio"]');
  const editor = page.getByRole('dialog', { name: audio.label });
  const staleRead = gate();
  const freshRead = gate();
  let staleStarted = false;
  let freshStarted = false;
  let requests = 0;
  let deleted = false;
  try {
    await openList(page, 3, async route => {
      const read = ++requests;
      const snapshot = {
        nodes: deleted ? [node] : [node, audio], edges: [], creations: [],
        audio_nodes: deleted ? [] : [{
          id: 'audio', product_id: product.id, version: 1, prompt: '', runs: [],
          parameters: { model: 'seed-audio-1.5', output_format: 'wav', sample_rate: 44100 },
        }],
        viewport: savedViewport, layout,
      };
      if (read === 2) {
        staleStarted = true;
        await staleRead.promise;
      } else if (read === 3) {
        freshStarted = true;
        await freshRead.promise;
      }
      return route.fulfill({ json: snapshot });
    });
    await page.route('**/canvas/audio/audio?*', route => {
      expect(route.request().method()).toBe('DELETE');
      deleted = true;
      return route.fulfill({ status: 204 });
    });
    await page.route('**/canvas/layout', route => {
      const { expected_version, positions } = route.request().postDataJSON();
      expect(expected_version).toBe(layout.version);
      layout = { positions, version: layout.version + 1 };
      return route.fulfill({ json: layout });
    });
    await enter(page, '画布');
    await audioNode.click();
    await expect(editor).toBeVisible();
    await expect(flow).not.toHaveCSS('transform', 'matrix(0.75, 0, 0, 0.75, 44, 69)');
    await page.evaluate(() => window.dispatchEvent(new window.Event('online')));
    await expect.poll(() => staleStarted).toBe(true);
    await audioNode.press('Delete');
    await expect(audioNode).toHaveCount(0, { timeout: 2000 });
    await expect(editor).toHaveCount(0);
    await expect(flow).toHaveCSS('transform', 'matrix(0.75, 0, 0, 0.75, 44, 69)');
    await expect(flow.locator('[data-id="upload:sample"]')).toBeVisible();
    staleRead.resolve();
    await expect.poll(() => freshStarted).toBe(true);
    await expect(audioNode).toHaveCount(0);
    const refreshed = page.waitForResponse(response => response.url().endsWith('/canvas'));
    freshRead.resolve();
    await refreshed;
    await expect(audioNode).toHaveCount(0);
  } finally {
    staleRead.resolve();
    freshRead.resolve();
    await page.close();
  }
}

function waveFixture() {
  const rate = 8000;
  const wave = Buffer.alloc(44 + rate * 4);
  wave.write('RIFF', 0);
  wave.writeUInt32LE(wave.length - 8, 4);
  wave.write('WAVEfmt ', 8);
  wave.writeUInt32LE(16, 16);
  wave.writeUInt16LE(1, 20);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(rate, 24);
  wave.writeUInt32LE(rate * 2, 28);
  wave.writeUInt16LE(2, 32);
  wave.writeUInt16LE(16, 34);
  wave.write('data', 36);
  wave.writeUInt32LE(wave.length - 44, 40);
  for (let frame = 0; frame < rate * 2; frame++) {
    const strength = frame > rate * 0.4 && frame < rate * 0.9 || frame > rate * 1.2 && frame < rate * 1.7;
    wave.writeInt16LE(strength ? Math.round(Math.sin(frame / 5) * 22000) : 0, 44 + frame * 2);
  }
  return wave;
}

async function checkAudioPlayer(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 740 } });
  const wave = waveFixture();
  const audio = { ...node, id: 'creation:audio', kind: 'creation', media: 'audio',
    status: 'saved', source_id: 'audio', label: '音频生成' };
  try {
    await openList(page, 3, route => route.fulfill({ json: {
      nodes: [audio], edges: [], creations: [], viewport: { ...savedViewport, zoom: 1 },
      layout: { positions: [{ id: audio.id, x: 20, y: 70 }], version: 1 },
      audio_nodes: [{ id: 'audio', product_id: product.id, version: 1, prompt: '',
        runs: [{ id: 'run', status: 'saved', submitted_by: 'user', playable: true }] }],
    } }));
    await page.route(/\/canvas\/audio\/audio\/runs\/run\/content$/, route => {
      const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '');
      if (!range) return route.fulfill({
        body: wave, contentType: 'audio/wav', headers: { 'content-length': String(wave.length) },
      });
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), wave.length - 1) : wave.length - 1;
      return route.fulfill({
        status: 206, body: wave.subarray(start, end + 1), contentType: 'audio/wav',
        headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${wave.length}` },
      });
    });
    await enter(page, '画布');
    const player = page.locator('.canvas-audio-player');
    await expect(page.locator('.canvas-generation-node .canvas-node-heading').getByText('音频节点 1')).toBeVisible();
    await expect(player.getByLabel('总时长')).toHaveText('00:02');
    const bars = player.locator('.canvas-audio-waveform-bars > span');
    await expect.poll(() => bars.evaluateAll(items => new Set(items.map(bar => bar.style.height)).size))
      .toBeGreaterThan(1);
    const bounds = await player.boundingBox();
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, `audio-node-${width}.png`) });
    const slider = player.getByRole('slider', { name: '播放进度' });
    await slider.press('ArrowRight');
    await expect(player.getByLabel('已播时间')).toHaveText('00:01');
    await player.getByRole('button', { name: '播放' }).click();
    await expect(player.getByRole('button', { name: '暂停' })).toBeVisible();
    await player.getByRole('button', { name: '暂停' }).click();
    await expect(player.getByRole('button', { name: '播放' })).toBeVisible();
  } finally {
    await page.close();
  }
}

async function checkBatchRemoval(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
  const creation = (source_id, media, submitted = false) => ({
    ...node, id: `creation:${source_id}`, source_id, kind: 'creation', media,
    status: submitted ? 'saved' : 'draft', submitted, label: source_id,
  });
  const video = creation('video', 'video');
  const image = creation('image', 'image');
  const audio = creation('audio', 'audio');
  const submitted = creation('submitted', 'audio', true);
  const protectedNode = { ...node, id: 'upload:protected', source_id: 'protected' };
  const downstream = creation('downstream', 'video', true);
  const edge = { id: 'reference', source: protectedNode.id, target: downstream.id, usage: 'expression' };
  let nodes = [video, image, audio, submitted, protectedNode, downstream];
  let layout = { version: 1, positions: nodes.map(({ id }, index) => ({
    id, x: (index % 5) * 430, y: index === 5 ? 560 : 220,
  })) };
  const requests = [];
  let failAudio = true;
  const confirmations = [];
  let cancel = true;
  page.on('dialog', async (dialog) => {
    confirmations.push(dialog.message());
    if (cancel) await dialog.dismiss();
    else await dialog.accept();
  });
  try {
    await openList(page, 3, route => route.fulfill({ json: {
      nodes, edges: [edge], viewport: { x: 75, y: 110, zoom: 0.66, version: 1 }, layout,
      creations: nodes.filter(({ id }) => id === image.id || id === video.id).map(({ source_id, media }) => ({
        id: source_id, product_id: product.id, purpose: media === 'video' ? 'video' : 'main',
        version: 3, status: 'draft', prompt: '', parameters: {}, references: [],
      })),
      audio_nodes: nodes.filter(({ media }) => media === 'audio').map(({ source_id, submitted }) => ({
        id: source_id, product_id: product.id, version: 2, prompt: '', parameters: {},
        runs: submitted ? [{ id: 'saved-run', status: 'saved', submitted_by: 'user' }] : [],
      })),
    } }), {
      canvasWrite: (route, path) => {
        const request = route.request();
        if (path.endsWith('/layout') && request.method() === 'PUT') {
          const data = request.postDataJSON();
          expect(data.expected_version).toBe(layout.version);
          layout = { version: layout.version + 1, positions: data.positions };
          return route.fulfill({ json: layout });
        }
        if (request.method() === 'DELETE') {
          const id = path.split('/').at(-1);
          requests.push(id);
          expect(new URL(request.url()).searchParams.get('expected_version')).toBe(id === 'audio' ? '2' : '3');
          if (id === 'audio' && failAudio) {
            failAudio = false;
            return route.fulfill({ status: 409, json: { detail: 'version_conflict' } });
          }
          nodes = nodes.filter(({ source_id }) => source_id !== id);
          return route.fulfill({ status: 204 });
        }
        return route.fulfill({ json: [] });
      },
    });
    await enter(page, '画布');
    const locate = ({ id }) => page.locator(`.react-flow__node[data-id="${id}"]`);
    const frame = page.getByRole('region', { name: '制作画布' });
    const toolbar = page.getByRole('group', { name: '选中节点操作' });
    const remove = toolbar.getByRole('button', { name: '批量删除选中节点' });
    await expect(frame).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
    await expect(locate(video)).toBeVisible();
    await expect(locate(protectedNode)).toBeVisible();
    const drag = async (first, last, duringDrag) => {
      const start = await locate(first).boundingBox();
      const end = await locate(last).boundingBox();
      await page.mouse.move(start.x - 12, start.y - 16);
      await page.mouse.down();
      await page.mouse.move(end.x + end.width + 12, end.y + end.height + 12, { steps: 18 });
      await duringDrag?.();
      await page.mouse.up();
    };
    const marquee = page.locator('.react-flow__selection');
    const groupTarget = page.locator('.react-flow__nodesselection-rect');
    const expectSelectionRing = async (selectedNode) => {
      const card = locate(selectedNode).locator('.canvas-node');
      await expect(card).toHaveCSS('box-shadow', /^rgb\(138, 180, 255\) 0px 0px 0px [\d.]+px$/);
      const screenWidth = await card.evaluate(element => {
        const shadow = getComputedStyle(element).boxShadow;
        const viewport = element.closest('.react-flow__viewport');
        return parseFloat(shadow.split(' ').at(-1)) *
          new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a;
      });
      expect(screenWidth).toBeCloseTo(1, 1);
    };
    await expect(page.getByRole('button', { name: '缩放', exact: true })).toHaveText('66%');
    await drag(video, audio, async () => {
      await expect(marquee).toHaveCSS('border-top-width', '1px');
      await expect(marquee).toHaveCSS('border-top-style', 'solid');
      await expect(marquee).toHaveCSS('border-top-color', /\/ 0\.55\)$/);
      await expect(marquee).toHaveCSS('background-color', /\/ 0\.03\)$/);
      await expect(toolbar).toHaveCount(0);
      if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, 'canvas-selection-drag.png') });
    });
    await expect(marquee).toHaveCount(0);
    await expect(groupTarget).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(groupTarget).toHaveCSS('border-width', '0px');
    await expect(toolbar).toContainText('已选 3 个节点');
    for (const selected of [video, image, audio]) await expectSelectionRing(selected);
    await expect(locate(submitted).locator('.canvas-node')).toHaveCSS('box-shadow', 'none');
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, 'canvas-selection-complete.png') });
    await page.keyboard.press('Escape');
    await expect(toolbar).toHaveCount(0);
    await locate(protectedNode).click();
    await expectSelectionRing(protectedNode);
    await drag(video, protectedNode);
    await expect(toolbar).toContainText('已选 5 个节点');
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, 'canvas-batch-selection.png') });
    await page.keyboard.press('Escape');
    await expect(toolbar).toHaveCount(0);
    await drag(video, protectedNode);
    await remove.click();
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0]).toMatch(/删除 3 个草稿[\s\S]*移除 1 个节点[\s\S]*保留 1 个节点/);
    expect(requests).toEqual([]);
    cancel = false;
    await page.keyboard.press('Backspace');
    await expect(locate(video)).toHaveCount(0);
    await expect(locate(image)).toHaveCount(0);
    await expect(locate(submitted)).toHaveCount(0);
    await expect(locate(protectedNode)).toBeVisible();
    const reference = page.locator('.react-flow__edge[data-id="reference"]');
    await expect(reference).toBeVisible();
    await expect(toolbar).toContainText('已选 1 个节点');
    await expect(locate(audio)).toHaveClass(/selected/);
    await expect(page.getByRole('alert')).toContainText('1 个节点处理失败');
    await page.keyboard.press('Delete');
    await expect(locate(audio)).toHaveCount(0);
    expect(confirmations).toHaveLength(3);
    expect(requests.sort()).toEqual(['audio', 'audio', 'image', 'video']);
    expect(layout.positions).toContainEqual(expect.objectContaining({ id: submitted.id, hidden: true }));
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (!(await frame.isVisible())) {
      await enter(page, '画布');
    }
    await expect(frame).toHaveAttribute('data-ready', 'true', { timeout: 30000 });
    await expect(locate(protectedNode)).toBeVisible();
    for (const removed of [video, image, audio, submitted]) await expect(locate(removed)).toHaveCount(0);
    await expect(reference).toBeVisible();
    await page.getByRole('button', { name: '添加节点' }).click();
    await page.getByRole('button', { name: '恢复已移除节点' }).click();
    await page.getByRole('button', { name: '恢复 submitted' }).click();
    await expect(locate(submitted)).toBeVisible();
    await expect.poll(() => layout.positions.find(({ id }) => id === submitted.id)?.hidden).toBeUndefined();
  } finally {
    await page.close();
  }
}

async function checkInlineNodeRename(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 740 }, deviceScaleFactor: 1.5 });
  const nodes = [
    { ...node, id: 'creation:image', source_id: 'image', kind: 'creation', media: 'image', label: '图片生成', status: 'draft' },
    { ...node, id: 'creation:video', source_id: 'video', kind: 'creation', media: 'video', label: '视频生成', status: 'draft' },
    { ...node, id: 'creation:audio', source_id: 'audio', kind: 'creation', media: 'audio', label: '音频生成', status: 'draft' },
  ];
  const layout = { version: 1, positions: nodes.map(({ id }, index) => ({ id, x: 255 + index * 235, y: 242 })) };
  const writes = [];
  let failNext = false;
  try {
    await openList(page, 3, route => route.fulfill({
      json: { nodes, edges: [], creations: [], viewport: { ...savedViewport, zoom: 1 }, layout },
    }), {
      canvasWrite: (route, path) => {
        const entry = nodes.find(({ id }) => path.endsWith(encodeURIComponent(id)));
        expect(entry).toBeTruthy();
        expect(route.request().method()).toBe('PATCH');
        const { expected_version, name } = route.request().postDataJSON();
        expect(expected_version).toBe(layout.version);
        if (failNext) {
          failNext = false;
          layout.version++;
          return route.fulfill({ status: 409, json: { detail: 'version_conflict' } });
        }
        writes.push(entry.id);
        entry.display_name = name;
        layout.version++;
        return route.fulfill({ status: 204 });
      },
    });
    await enter(page, '画布');
    const title = name => page.getByRole('button', { name: `重命名节点：${name}` });
    const field = page.getByRole('textbox', { name: '节点名称' });
    await title('图片生成').click();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('图片生成');
    expect(await field.evaluate(input => [input.selectionStart, input.selectionEnd])).toEqual([0, 4]);
    await field.fill('  商品主图  ');
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, '01-inline-node-rename.png') });
    await field.press('Enter');
    await expect(title('商品主图')).toBeFocused();

    await title('视频生成').click();
    await field.fill('取消本次修改');
    await field.press('Escape');
    await expect(title('视频生成')).toBeFocused();
    expect(writes).toEqual(['creation:image']);
    await title('视频生成').click();
    await field.fill('商品展示视频');
    failNext = true;
    await page.getByRole('button', { name: '保存名称' }).click();
    await expect(page.locator('.canvas-node-rename').getByRole('alert')).toContainText('画布已同步');
    await expect(field).toHaveValue('商品展示视频');
    await field.press('Enter');
    await expect(title('商品展示视频')).toBeFocused();

    await title('音频节点 1').click();
    await field.fill('产品解说配音');
    await page.getByRole('button', { name: '保存名称' }).click();
    await expect(title('产品解说配音')).toBeFocused();
    expect(writes).toEqual(['creation:image', 'creation:video', 'creation:audio']);

    await page.reload({ waitUntil: 'domcontentloaded' });
    const restoreCanvas = page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name: '画布', exact: true });
    await expect(restoreCanvas.or(title('商品主图'))).toBeVisible();
    if (await restoreCanvas.isVisible()) await restoreCanvas.click();
    const names = ['商品主图', '商品展示视频', '产品解说配音'];
    for (const name of names) await expect(title(name)).toBeVisible();
    await page.getByRole('button', { name: '节点列表', exact: true }).click();
    const list = page.getByRole('dialog', { name: '节点列表' });
    for (const name of names) await expect(list.getByText(name, { exact: true })).toBeVisible();
    if (screenshotDirectory) await page.screenshot({ path: join(screenshotDirectory, '02-renamed-nodes.png') });
  } finally {
    await page.close();
  }
}

if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const inlineRename = () => checkInlineNodeRename(browser);
  const actions = [
    inlineRename,
    () => checkNodeList(browser, 1280), () => checkNodeList(browser, 320),
    () => checkAudioPlayer(browser, 1280), () => checkAudioPlayer(browser, 320),
  ];
  const saveFeedback = [() => checkSaveFeedback(browser, 1280), () => checkSaveFeedback(browser, 320)];
  const batch = () => checkBatchRemoval(browser);
  const criticalPath = () => checkEntryCriticalPath(browser);
  const timeout = () => checkCanvasTimeout(browser);
  const viewport = () => checkViewportFallback(browser);
  const draftRemoval = () => checkDraftRemoval(browser);
  const checks = process.argv.includes('--draft-removal-only') ? [draftRemoval]
    : process.argv.includes('--inline-rename-only') ? [inlineRename]
    : process.argv.includes('--save-feedback-only') ? saveFeedback
    : process.argv.includes('--timeout-only') ? [timeout]
    : process.argv.includes('--critical-path-only') ? [criticalPath]
    : process.argv.includes('--viewport-only') ? [viewport]
    : process.argv.includes('--batch-only') ? [batch] : process.argv.includes('--actions-only') ? actions : [
    ...actions, ...saveFeedback, draftRemoval,
    batch, criticalPath, timeout, viewport,
    () => checkNodeDrag(browser), () => checkRemovedNode(browser),
    () => checkResultPreview(browser, 1280), () => checkResultPreview(browser, 320),
    () => checkEntry(browser, 1280, true), () => checkEntry(browser, 390, false), () => checkEntry(browser, 320, false),
    () => checkScroll(browser, 1280, 3), () => checkScroll(browser, 1280, 32), () => checkScroll(browser, 390, 32),
  ];
  const failures = [];
  for (const check of checks) {
    try { await check(); } catch (error) { failures.push(error); }
  }
  if (failures.length) throw new AggregateError(failures, 'Canvas browser checks failed.');
  console.log(`Canvas browser checks passed (${checks.length}).`);
} finally {
  await browser.close();
}
