/* global process, URL, document, MutationObserver, performance, PerformanceObserver, requestAnimationFrame, window, cancelAnimationFrame, console */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

const origin = process.env.STUDIO_CANVAS_URL ?? 'http://127.0.0.1:5176';
const root = resolve(import.meta.dirname, '../../..');
const artifacts = resolve(root, '.artifacts/module05/follow-up');
const assets = resolve(import.meta.dirname, '../../../prototype/assets');
const tenant = process.env.STUDIO_CANVAS_TENANT;
const email = process.env.STUDIO_CANVAS_EMAIL;
const password = process.env.STUDIO_CANVAS_PASSWORD;
assert(tenant && email && password, 'Provide credentials for an isolated test workspace.');
await mkdir(artifacts, { recursive: true });

const browser = await chromium.launch({
  executablePath: process.env.STUDIO_CANVAS_CHROMIUM || undefined,
});
const context = await browser.newContext({ viewport: { width: 1280, height: 600 } });
const page = await context.newPage();
context.setDefaultTimeout(7000);
const errors = [];
const modelRequests = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('request', (request) => {
  if (request.method() === 'POST' && /\/(executions|generate|ark)(?:\/|$)/.test(new URL(request.url()).pathname)) {
    modelRequests.push(request.url());
  }
});
const tag = Date.now().toString(36);
let token;

async function api(path, method = 'GET', data, status = 200) {
  const response = await context.request.fetch(`${origin}/api/v1${path}`, {
    method,
    data,
    headers: { 'X-CSRF-Token': token ?? '', Origin: origin },
  });
  assert.equal(response.status(), status, `${method} ${path}: ${await response.text()}`);
  return response.json();
}

async function upload(name, filename) {
  const bytes = await readFile(resolve(assets, filename));
  const item = await api(
    '/files/uploads',
    'POST',
    {
      filename: name,
      content_type: 'image/jpeg',
      size_bytes: bytes.length,
    },
    201,
  );
  const written = await context.request.put(`${origin}${item.upload_path}`, {
    data: bytes,
    headers: { 'Content-Type': 'image/jpeg', 'X-CSRF-Token': token, Origin: origin },
  });
  assert.equal(written.status(), 204, await written.text());
  const media = await api(`/files/${item.id}/complete`, 'POST');
  return { ...media, bytes: bytes.length };
}

async function navigateEntry(entry, client = page) {
  const returnButton = client.getByRole('button', { name: '返回工作台', exact: true });
  if (await returnButton.isVisible()) await returnButton.click();
  const destination = client.getByRole('button', { name: entry, exact: true });
  if (!(await destination.isVisible())) {
    await client.getByRole('button', { name: '打开工作区导航' }).click();
  }
  await destination.click();
}

async function openTask(name, client = page) {
  await expect(client.locator('.workspace')).toBeVisible();
  await navigateEntry('全部任务', client);
  const search = client.getByRole('searchbox', { name: '搜索任务、商品或 SKU' });
  await search.fill(name);
  await search.press('Enter');
  await client.getByRole('row', { name: new RegExp(name) }).getByRole('button', { name: /继续：/ }).click();
  await expect(client.getByRole('heading', { name, exact: true, level: 2 })).toBeVisible();
  if (!(await client.getByRole('button', { name: '返回工作台' }).isVisible())) {
    await navigateEntry('画布', client);
  }
  await expect(client.getByRole('region', { name: '制作画布' })).toBeVisible();
}

async function openBenchmark(task, client) {
  const start = performance.now();
  await openTask(task.name, client);
  await expect(client.locator('.react-flow__node:visible')).toHaveCount(50);
  await expect(client.locator('.react-flow__edge')).toHaveCount(100);
  await expectCanvasMedia(client);
  return Math.round(performance.now() - start);
}

const node = (id, client = page) => client.locator(`.react-flow__node[data-id="${id}"]:visible`);
const panel = () => page.getByRole('dialog');
const openTaskWorks = async () => {
  await page.getByRole('button', { name: '节点列表', exact: true }).click();
};
const zoomBy = async (label, client = page) => {
  await client.getByRole('button', { name: '缩放', exact: true }).click();
  await client.getByRole('button', { name: label, exact: true }).click();
};
const shoot = (name, client = page) =>
  client.screenshot({ path: resolve(artifacts, `${name}.png`) });

async function verifySharedResults(task, sku, canvasDraft, quickDraft) {
  const base = `/tasks/${task.id}`;
  const seed = async (version, draft, status, title) => {
    const file = await upload(`${title}.jpg`, 'sneaker-red.jpg');
    execFileSync(
      'uv',
      ['run', '--project', 'apps/server', 'python',
        'apps/server/tests/module05/browser_fixture.py', 'result', version, draft.id, file.id, status],
      { cwd: root, env: { ...process.env, PYTHONPATH: resolve(root, 'apps/server') } },
    );
    return version;
  };
  const fixtures = [
    { owner: canvasDraft, status: 'needs_review', name: '画布作品' },
    { owner: quickDraft, status: 'approved', name: '快捷作品' },
    { owner: quickDraft, status: 'needs_review', name: '快捷待审作品' },
  ];
  for (const [index, fixture] of fixtures.entries()) {
    fixture.version = await seed(
      `m105-${tag}-${index}`, fixture.owner, fixture.status, fixture.name,
    );
  }
  const results = await api(`${base}/results`);
  const [canvas, quick, pending] = fixtures.map((fixture) =>
    results.find((item) => item.version_id === fixture.version),
  );
  const locator = (client, result) => client.locator(`[data-version-id="${result.version_id}"]`);
  const preview = async (scope, result, previewScope = scope) => {
    await expect(locator(scope, result)).toHaveAttribute('data-asset-id', result.asset_id);
    await locator(scope, result).getByRole('button').first().click();
    const image = previewScope.locator('.canvas-node-list-media img')
      .or(previewScope.getByRole('img', { name: result.label, exact: true }));
    await expect.poll(() => image.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
    return (await image.getAttribute('src')).replace('&detailed=true', '');
  };

  await openTask(task.name);
  await navigateEntry('快捷生成');
  await page.getByRole('button', { name: '收起侧栏' }).click();
  await expect(page.locator('.workspace')).toHaveAttribute('data-sidebar-collapsed', 'true');
  const quickResults = page.getByRole('region', { name: '创作结果' });
  const sharedUrl = await preview(quickResults, canvas, panel());
  await page.keyboard.press('Escape');
  const count = (await api(`${base}/canvas`)).nodes.length;
  await navigateEntry('画布');
  await expect(page.getByRole('region', { name: '制作画布' })).toBeVisible();
  await openTaskWorks();
  const nodeList = page.getByRole('dialog', { name: '节点列表' });
  const rows = nodeList.getByRole('listitem');
  const graph = page.locator('.react-flow__node:visible');
  await expect.poll(async () => rows.count()).toBe(await graph.count());
  await expect(nodeList.locator(`[data-node-id="result:${pending.version_id}"]`)).toHaveCount(0);
  await expect(nodeList.locator(`[data-node-id="result:${quick.version_id}"]`)).toHaveCount(0);
  await expect(nodeList.getByRole('button', { name: '引用到画布' })).toHaveCount(0);
  await shoot('08-canvas-shared-results');
  const creation = nodeList.locator(`[data-node-id="creation:${canvasDraft.id}"]`);
  await creation.getByRole('button').first().hover();
  await creation.getByRole('button', { name: '更多操作' }).click();
  await nodeList.getByRole('menuitem', { name: '复制' }).click();
  await expect.poll(async () => (await api(`${base}/canvas`)).nodes.length).toBe(count + 1);
  const copy = nodeList.locator('[data-node-id^="copy:"]');
  await copy.getByRole('button').first().hover();
  await copy.getByRole('button', { name: '更多操作' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await nodeList.getByRole('menuitem', { name: '删除' }).click();
  await expect.poll(async () => (await api(`${base}/canvas`)).nodes.length).toBe(count);
  assert.deepEqual(await api(`${base}/results`), results);
  await navigateEntry('快捷生成');
  await preview(quickResults, quick, panel());
  await page.keyboard.press('Escape');
  await navigateEntry('批量制作');
  const position = task.positions.find((item) => (
    item.purpose === 'main' && item.product_id === quickDraft.product_id
  ));
  assert(position);
  const item = await api(`${base}/creations`, 'POST', {
    product_id: position.product_id, purpose: position.purpose, position_id: position.id,
    entry: 'batch', primary: false, prompt: quickDraft.prompt,
  }, 201);
  await page.reload();
  await navigateEntry('批量制作');
  const target = page.locator(`#batch-${item.id}`);
  await expect(target).toContainText(sku);
  const batchPanel = page.locator('.batch-panel');
  await target.getByRole('button', { name: '编辑', exact: true }).click();
  await batchPanel.getByLabel('提示词', { exact: true }).fill('批量单项覆盖');
  await batchPanel.getByRole('button', { name: '管理参考' }).click();
  await expect(target).toContainText('批量单项覆盖');
  assert.equal((await api(`/creations/${quickDraft.id}`)).prompt, quickDraft.prompt);
  assert.equal(await preview(batchPanel, canvas), sharedUrl);
  await shoot('09-batch-shared-results');
  await preview(batchPanel, quick);
  await batchPanel.getByRole('button', { name: '引用到此项' }).click();
  await expect.poll(async () => (await api(`/creations/${item.id}`)).references.some(
    (ref) => ref.source_id === quick.version_id,
  )).toBe(true);
  const batchDraft = await api(`/creations/${item.id}`);
  assert.equal(batchDraft.references[0].source_id, quick.version_id);
  assert.equal(batchDraft.references[0].file_id, quick.file_id);
  assert.deepEqual(await api(`${base}/results`), results);
  assert.equal((await api(`${base}/canvas`)).nodes.length, count);

  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(origin);
  await navigateEntry('批量制作', mobile);
  await expect(mobile.getByRole('tab', { name: '批量图片' })).toBeVisible();
  await mobile.locator(`#batch-${item.id}`).getByRole('button', { name: '编辑', exact: true }).click();
  await mobile.getByRole('dialog').getByRole('button', { name: /^参考 · 1$/ }).click();
  assert.equal(await preview(mobile.getByRole('dialog'), canvas), sharedUrl);
  await shoot('10-mobile-shared-results', mobile);
  await mobile.keyboard.press('Escape');
  await navigateEntry('画布', mobile);
  await expect(mobile.getByRole('region', { name: '制作画布' })).toBeVisible();
  await mobile.getByRole('button', { name: '返回工作台' }).click();
  await expect(mobile.getByRole('heading', { name: task.name, exact: true })).toBeVisible();
  await mobile.close();
  const batchVersion = await seed(`m105-${tag}-batch`, batchDraft, 'approved', '批量作品');
  const finalResults = await api(`${base}/results`);
  const batch = finalResults.find((item) => item.version_id === batchVersion);
  await navigateEntry('快捷生成');
  const batchUrl = await preview(quickResults, batch, panel());
  await page.keyboard.press('Escape');
  await navigateEntry('画布');
  await expect(page.getByRole('region', { name: '制作画布' })).toBeVisible();
  await openTaskWorks();
  assert.equal(await preview(panel(), batch), batchUrl);
  await page.keyboard.press('Escape');
  assert.equal((await api(`${base}/canvas`)).nodes.length, count);
  assert.deepEqual(await api(`${base}/results`), finalResults);
  return {
    versions: finalResults.map(({ asset_id, version_id, file_id, status }) => ({
      asset_id,
      version_id,
      file_id,
      status,
    })),
    nodesBefore: count,
    nodesAfterPreview: count,
    nodesWithReference: count + 1,
    nodesAfter: count,
  };
}

async function expectCanvasMedia(client) {
  await expect
    .poll(
      () =>
        client
          .locator('.canvas-node img')
          .evaluateAll(
            (images) => images.filter((image) => image.complete && image.naturalWidth > 0).length,
          ),
      { timeout: 20_000 },
    )
    .toBe(20);
}

async function measure(client) {
  await client.evaluate(() => {
    const times = [];
    const frames = [];
    const long = [];
    let operation;
    let lastFrame;
    let frame;
    const stage = document.querySelector('.canvas-stage');
    const viewport = stage.querySelector('.react-flow__viewport');
    const changed = new MutationObserver(() => {
      if (operation !== undefined) {
        times.push(performance.now() - operation);
        operation = undefined;
      }
    });
    changed.observe(viewport, { attributes: true, subtree: true, attributeFilter: ['style'] });
    const sample = (event) => {
      if (event.type !== 'pointermove' || event.buttons) operation = performance.now();
    };
    stage.addEventListener('wheel', sample, true);
    stage.addEventListener('pointermove', sample, true);
    const tasks = new PerformanceObserver((list) =>
      long.push(...list.getEntries().map((entry) => entry.duration)),
    );
    tasks.observe({ entryTypes: ['longtask'] });
    function tick(at) {
      if (lastFrame !== undefined) frames.push(at - lastFrame);
      lastFrame = at;
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    window.finishCanvasMeasure = () => {
      cancelAnimationFrame(frame);
      changed.disconnect();
      tasks.disconnect();
      stage.removeEventListener('wheel', sample, true);
      stage.removeEventListener('pointermove', sample, true);
      const sorted = times.toSorted((a, b) => a - b);
      return {
        samples: times.length,
        p95Ms: Number((sorted[Math.ceil(sorted.length * 0.95) - 1] ?? Infinity).toFixed(2)),
        fps: Number(((1000 * frames.length) / frames.reduce((sum, ms) => sum + ms, 0)).toFixed(1)),
        longestTaskMs: Math.max(0, ...long),
        heapBytes: performance.memory?.usedJSHeapSize ?? null,
      };
    };
  });
  const canvas = await client.locator('.canvas-stage').boundingBox();
  const x = canvas.x + canvas.width * 0.55;
  const y = canvas.y + canvas.height * 0.45;
  await client.mouse.move(x, y);
  for (let i = 0; i < 25; i++) await client.mouse.wheel(0, i % 2 ? 60 : -60);
  await client.mouse.move(x, y);
  await client.mouse.down({ button: 'middle' });
  await client.mouse.move(x + 110, y + 15, { steps: 20 });
  await client.mouse.move(x, y, { steps: 20 });
  await client.mouse.up({ button: 'middle' });
  const dragTarget = () => client.locator('.canvas-node-creation').evaluateAll((cards, canvasBox) => {
    for (const card of cards) {
      const bounds = card.getBoundingClientRect();
      const left = Math.max(bounds.left, canvasBox.x);
      const right = Math.min(bounds.right, canvasBox.x + canvasBox.width - 35);
      const top = Math.max(bounds.top, canvasBox.y + 70);
      const bottom = Math.min(bounds.bottom, canvasBox.y + canvasBox.height - 30);
      const x = (left + right) / 2;
      const y = (top + bottom) / 2;
      if (right > left && bottom > top && card.contains(document.elementFromPoint(x, y))) {
        const wrapper = card.closest('.react-flow__node');
        return { x, y, id: wrapper.dataset.id, transform: wrapper.style.transform };
      }
    }
    return null;
  }, canvas);
  let drag = await dragTarget();
  if (!drag) {
    await zoomBy('适合屏幕', client);
    await expect.poll(async () => Boolean((drag = await dragTarget()))).toBe(true);
  }
  assert(drag, 'Expected a generation node inside the test viewport.');
  await client.mouse.move(drag.x, drag.y);
  await client.mouse.down();
  await client.mouse.move(drag.x + 32, drag.y + 18, { steps: 16 });
  await client.mouse.up();
  assert.notEqual(
    await node(drag.id, client).evaluate((item) => item.style.transform),
    drag.transform,
  );
  return client.evaluate(() => window.finishCanvasMeasure());
}

try {
  await page.goto(origin);
  await page.getByLabel('账号', { exact: true }).fill(email);
  await page.getByLabel('密码', { exact: true }).fill(password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page.locator('.workspace')).toBeVisible();
  token = (await api('/me')).csrf_token;
  const redPhoto = await upload('红色实拍.jpg', 'sneaker-red.jpg');
  const bluePhoto = await upload('蓝色样品.jpg', 'sneaker-white.jpg');
  const facts = Object.fromEntries(
    ['color', 'size', 'structure', 'selling_point'].map((key) => [
      key,
      { value: '样品已核对', evidence: '样品记录' },
    ]),
  );
  const red = await api(
    '/products',
    'POST',
    {
      sku: `RED-${tag}`,
      name: '红色帆布鞋',
      category: 'apparel',
      photo_ids: [redPhoto.id],
      facts,
    },
    201,
  );
  const blue = await api(
    '/products',
    'POST',
    {
      sku: `BLUE-${tag}`,
      name: '浅色帆布鞋',
      category: 'apparel',
      photo_ids: [bluePhoto.id],
    },
    201,
  );
  const createTask = (name) =>
    api(
      '/tasks',
      'POST',
      {
        name: `${name} ${tag}`,
        product_ids: [red.id, blue.id],
        contents: ['main', 'video'],
      },
      201,
    );
  const scenario = await createTask('M1-05 图片和视频');
  const benchmark = await createTask('M1-05 容量验证');
  await openTask(scenario.name);
  await expect(page.getByRole('navigation', { name: '工作区' })).toBeHidden();
  await expect(page.getByRole('button', { name: '返回工作台' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: '创作入口' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '缩放', exact: true })).toContainText('%');
  const stage = page.locator('.canvas-stage');
  const stageBox = await stage.boundingBox();
  assert(stageBox.width === 1280 && stageBox.height === 600, 'Canvas should fill the workspace.');
  await page.mouse.dblclick(stageBox.x + stageBox.width - 12, stageBox.y + stageBox.height - 110);
  const pointerMenu = page.getByRole('group', { name: '添加节点' });
  await expect(pointerMenu).toBeVisible();
  const menuBox = await pointerMenu.boundingBox();
  assert(menuBox.x > stageBox.x + stageBox.width / 2);
  assert(menuBox.x + menuBox.width <= stageBox.x + stageBox.width);
  assert(menuBox.y + menuBox.height <= stageBox.y + stageBox.height);
  await page.keyboard.press('Escape');
  await expect(pointerMenu).toHaveCount(0);
  await shoot('01-empty');
  await page.getByRole('button', { name: '选择商品实拍', exact: true }).click();
  await panel()
    .getByRole('button', { name: /实拍 1/ })
    .click();
  await expect(node(`upload:${redPhoto.id}`)).toBeVisible();
  await expect
    .poll(() =>
      node(`upload:${redPhoto.id}`)
        .locator('img')
        .evaluate((image) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: '添加节点', exact: true }).click();
  await shoot('03-add-menu');
  await page.getByRole('button', { name: '图片生成', exact: true }).click();
  await expect(panel().getByLabel('提示词')).toBeVisible();
  const prompt = '红帆布鞋棚拍，保留商品实际颜色与鞋型。';
  await panel().getByLabel('提示词').fill(prompt);
  await panel().getByLabel('提示词').press('Backspace');
  await panel().getByLabel('提示词').fill(prompt);
  await shoot('02-image-editor');
  await panel().getByRole('button', { name: /^画面规格，/ }).click();
  await expect(panel().getByRole('group', { name: '画面比例' })).toBeVisible();
  await page.keyboard.press('Escape');
  const editorBox = await panel().boundingBox();
  const selectedBox = await page.locator('.react-flow__node.canvas-focused').boundingBox();
  assert(
    editorBox.y >= selectedBox.y + selectedBox.height ||
      editorBox.y + editorBox.height <= selectedBox.y ||
      editorBox.x >= selectedBox.x + selectedBox.width ||
      editorBox.x + editorBox.width <= selectedBox.x,
    'Expanded editor must leave the selected node visible.',
  );
  await expect(panel().getByRole('button', { name: '保存草稿', exact: true })).toHaveCount(0);
  await panel().getByRole('button', { name: '关闭画布浮层', exact: true }).click();
  await expect(panel()).toHaveCount(0);
  const canvasPath = `/tasks/${scenario.id}/canvas`;
  const firstDraft = (await api(canvasPath)).creations[0];
  await expect(node(`creation:${firstDraft.id}`)).toBeFocused();
  await page.getByRole('button', { name: '返回工作台' }).click();
  const quickPrompt = '快捷草稿使用独立提示词';
  await expect(page.getByRole('textbox', { name: '提示词', exact: true })).toHaveText('');
  const quickDraft = await api(`/tasks/${scenario.id}/creations`, 'POST', {
    product_id: firstDraft.product_id,
    purpose: firstDraft.purpose,
    entry: 'quick',
    primary: true,
    prompt: quickPrompt,
  }, 201);
  await page.reload();
  await navigateEntry('快捷生成');
  await expect(page.getByRole('textbox', { name: '提示词', exact: true })).toHaveText(quickPrompt);
  assert.notEqual(quickDraft.id, firstDraft.id);
  assert.equal(firstDraft.prompt, prompt);
  await navigateEntry('画布');
  await zoomBy('适合屏幕');
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  await node(`creation:${firstDraft.id}`).click();
  await expect(panel().getByLabel('提示词')).toHaveText(prompt);
  await page.keyboard.press('Escape');
  await node(`upload:${redPhoto.id}`).click();
  const nodeBox = await node(`upload:${redPhoto.id}`).boundingBox();
  const toolBox = await node(`upload:${redPhoto.id}`).getByRole('group', { name: '图片操作' }).boundingBox();
  assert(Math.abs(toolBox.x + toolBox.width / 2 - nodeBox.x - nodeBox.width / 2) < 30);
  await node(`upload:${redPhoto.id}`).click({ button: 'right' });
  await page.getByRole('menuitem', { name: '引用到生成节点' }).click();
  await node(`creation:${firstDraft.id}`).click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await node(`creation:${firstDraft.id}`).click();
  await panel().getByRole('button', { name: '插入参考 1 标签' }).click();
  await panel().getByRole('button', { name: /^画面规格，/ }).click();
  await expect(panel().getByRole('button', { name: '核对生成输入', exact: true })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel()).toHaveCount(1);
  await panel().getByRole('button', { name: '插入参考 1 标签' }).hover();
  await panel().getByRole('button', { name: '移除参考 1' }).click();
  await expect(panel().getByText('提示词含已移除的引用标签。')).toBeVisible();
  await expect(panel().getByRole('button', { name: '关闭画布浮层' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(panel()).toHaveCount(0);
  await expect(page.locator('.react-flow__edge')).toHaveCount(0);
  await page.getByRole('button', { name: '添加节点', exact: true }).click();
  await page.getByRole('button', { name: '视频生成', exact: true }).click();
  await expect(panel().getByRole('button', { name: /^生成模型，/ })).toBeVisible();
  await expect(panel().getByRole('button', { name: /^画面规格，/ })).toBeVisible();
  await shoot('04-video-editor');
  await page.keyboard.press('Escape');
  await expect(panel()).toHaveCount(0);

  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  const beforeConflict = await api(canvasPath);
  await api(`${canvasPath}/layout`, 'PUT', {
    expected_version: beforeConflict.layout.version,
    positions: beforeConflict.layout.positions.map((point) =>
      point.id === `creation:${firstDraft.id}` ? { ...point, x: point.x + 48 } : point,
    ),
  });
  await page.getByRole('button', { name: '整理节点' }).click();
  await expect(page.getByText('布局版本冲突')).toBeVisible();
  await page.getByRole('button', { name: '载入服务器版本', exact: true }).click();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  const intercept = '**/canvas/layout';
  await page.route(
    intercept,
    (route) => route.fulfill({ status: 503, json: { detail: 'fixture' } }),
    { times: 1 },
  );
  await page.getByRole('button', { name: '整理节点' }).click();
  await expect(page.getByText('布局未保存')).toBeVisible();
  await page
    .locator('.canvas-save-error')
    .getByRole('button', { name: '重试', exact: true })
    .click();
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  const beforeZoom = (await api(canvasPath)).viewport;
  await zoomBy('缩小');
  await expect
    .poll(async () => (await api(canvasPath)).viewport?.zoom)
    .toBeLessThan(beforeZoom.zoom);
  await expect(page.getByText('已保存', { exact: true })).toBeVisible();
  const restored = await api(canvasPath);
  await page.reload();
  await navigateEntry('画布');
  await expect(page.getByRole('heading', { name: scenario.name, exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '制作画布' })).toBeVisible();
  assert.deepEqual(await api(canvasPath), restored);
  const spatial = await page.locator('.react-flow__viewport').evaluate((element) => {
    const matrix = new window.DOMMatrix(window.getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f, zoom: matrix.a };
  });
  for (const key of ['x', 'y', 'zoom'])
    assert(Math.abs(spatial[key] - restored.viewport[key]) < 0.01);

  const media = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      upload(
        `参考图 ${index + 1}.jpg`,
        ['jacket.jpg', 'sneaker-red.jpg', 'sneaker-studio.jpg', 'sneaker-tan.jpg'][index % 4],
      ),
    ),
  );
  const benchPath = `/tasks/${benchmark.id}/canvas`;
  const baseDrafts = await Promise.all(
    Array.from({ length: 30 }, (_, index) =>
      api(
        `/tasks/${benchmark.id}/creations`,
        'POST',
        {
          product_id: red.id,
          purpose: index === 0 ? 'video' : 'main',
          primary: false,
          entry: 'canvas',
          prompt: `素材组合 ${index + 1}`,
        },
        201,
      ),
    ),
  );
  await Promise.all(
    baseDrafts.slice(0, 20).map(async (draft, index) => {
      for (let offset = 0; offset < 5; offset++) {
        draft = await api(`/creations/${draft.id}/references`, 'POST', {
          expected_version: draft.version,
          kind: 'upload',
          source_id: media[(index + offset) % 20].id,
        });
      }
    }),
  );
  const positions = [
    ...media.map((file, index) => ({
      id: `upload:${file.id}`,
      x: (index % 4) * 250,
      y: Math.floor(index / 4) * 190,
    })),
    ...baseDrafts.map((draft, index) => ({
      id: `creation:${draft.id}`,
      x: 1150 + (index % 6) * 255,
      y: Math.floor(index / 6) * 190,
    })),
  ];
  await api(`${benchPath}/layout`, 'PUT', { expected_version: 0, positions });
  const desktopOpenMs = await openBenchmark(benchmark, page);
  await node(`creation:${baseDrafts[0].id}`).dblclick();
  await expect(panel().getByRole('button', { name: /插入参考 .* 标签/ })).toHaveCount(5);
  await panel()
    .getByRole('button', { name: /插入参考 .* 标签/ })
    .first()
    .scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      panel()
        .locator('.creative-references img')
        .first()
        .evaluate((image) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await shoot('05-video-references');
  await page.keyboard.press('Escape');
  await node(`creation:${baseDrafts[10].id}`).dblclick();
  await expect(panel().getByRole('button', { name: /插入参考 .* 标签/ })).toHaveCount(5);
  await panel()
    .getByRole('button', { name: /插入参考 .* 标签/ })
    .first()
    .scrollIntoViewIfNeeded();
  await shoot('06-image-assets');
  await page.keyboard.press('Escape');
  await node(`creation:${baseDrafts[10].id}`).locator('.canvas-node').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '仅显示选中关系', exact: true }).click();
  await expect(page.locator('.react-flow__edge')).toHaveCount(5);
  await page.getByRole('button', { name: '显示全部节点', exact: true }).click();
  await zoomBy('适合屏幕');
  const desktop = await measure(page);

  const shared = process.env.DATABASE_URL
    ? await verifySharedResults(scenario, red.sku, firstDraft, quickDraft)
    : undefined;
  const mobilePage = await context.newPage();
  await mobilePage.setViewportSize({ width: 390, height: 844 });
  await mobilePage.goto(origin);
  const mobileOpenMs = await openBenchmark(benchmark, mobilePage);
  await zoomBy('适合屏幕', mobilePage);
  await expectCanvasMedia(mobilePage);
  const mobile = await measure(mobilePage);
  const mobileNode = node(`creation:${baseDrafts[10].id}`, mobilePage);
  await zoomBy('适合屏幕', mobilePage);
  await mobileNode.dblclick();
  const mobilePanel = mobilePage.getByRole('dialog');
  await expect(mobilePanel.getByLabel('提示词')).toBeInViewport();
  await mobilePanel
    .getByRole('button', { name: /^画面规格，/ })
    .scrollIntoViewIfNeeded();
  await expect(
    mobilePanel.getByRole('button', { name: /^画面规格，/ }),
  ).toBeInViewport();
  const bounds = await mobilePanel.boundingBox();
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y + bounds.height <= 845);
  await shoot('07-mobile', mobilePage);
  const result = {
    browser: browser.version(),
    nodes: 50,
    edges: 100,
    thumbnails: 20,
    inputBytes: media.reduce((total, item) => total + item.bytes, 0),
    desktop: { openMs: desktopOpenMs, ...desktop },
    mobile: { openMs: mobileOpenMs, ...mobile },
    modelRequests,
    errors,
    shared,
  };
  await writeFile(resolve(artifacts, 'results.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(result);
  assert.deepEqual(errors, []);
  assert.deepEqual(modelRequests, []);
  for (const stats of [desktop, mobile]) {
    assert(
      stats.samples >= 10 && stats.p95Ms <= 100 && stats.fps >= 30 && stats.longestTaskMs <= 200,
    );
  }
} catch (error) {
  await shoot('failure').catch(() => {});
  throw error;
} finally {
  await browser.close();
}
