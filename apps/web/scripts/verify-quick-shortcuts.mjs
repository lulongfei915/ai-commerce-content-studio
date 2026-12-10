/* global console, document, localStorage, process, URL */
import { Buffer } from 'node:buffer';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

const origin = process.env.STUDIO_QUICK_URL ?? 'http://127.0.0.1:5186';
const artifacts = resolve(import.meta.dirname, '../../../output/playwright/module04');
const image = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-white.jpg');
const product = {
  id: 'shoe', sku: 'SHOE-01', name: '浅色帆布鞋', category: 'apparel',
  version: 1, fact_version: 1, facts: {}, photos: [], readiness: {},
};
const sampleProducts = [
  { ...product, id: 'cup', sku: 'CUP-01', name: '咖啡杯', category: 'home' },
  { ...product, id: 'headphone', sku: 'HEADPHONE-01', name: '头戴式耳机', category: 'digital' },
];
const task = {
  id: 't', name: '快捷入口验收', products: [product, ...sampleProducts], version: 1, status: 'draft',
  positions: [
    ...['detail', 'video'].map((purpose) => ({
      id: purpose, product_id: product.id, purpose, status: 'unfilled',
    })),
    ...sampleProducts.map(({ id }) => ({ id, product_id: id, purpose: 'detail', status: 'unfilled' })),
  ],
};
const params = { provider: 'ark', model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 };
const video = { model: 'seedance-2.0', ratio: '16:9', resolution: '720p', duration: 5, count: 1 };
const draft = {
  id: 'draft', product_id: product.id, purpose: 'detail', prompt: '手写原文', parameters: params,
  task_id: task.id, version: 1, entry: 'quick', slot: 'primary',
  template_id: null, template_version: null, references: [],
};
const sampleDrafts = sampleProducts.map(({ id, name }) => ({
  ...draft, id: `draft-${id}`, product_id: id, prompt: `${name}原正文`,
}));
const undoKey = process.platform === 'darwin' ? 'Meta+z' : 'Control+z';
const licensed = {
  id: 'case', name: '鞋面侧光案例', source: '工作室', category: 'apparel', media: 'image',
  file_id: 'case-file', file_version: 1, version: 1, usage_scope: '内部使用',
  usage_purposes: ['detail'], can_add_reference: true, can_import_prompt: true,
};

const stockCases = [
  ['floating-sneaker', '留白之间，自在生长', 'apparel'],
  ['everyday-jacket', '把日常，穿成风格', 'apparel'],
  ['warm-vintage', '复古暖调 · 商品质感', 'apparel'],
  ['botanical-light', '一束光里的自然感', 'beauty'],
  ['soft-color-blocks', '色彩，恰到好处', 'beauty'],
].map(([id, name, category]) => ({
  ...licensed, id, name, category, file_id: id,
  can_add_reference: category === product.category, can_import_prompt: false,
}));
const casesFixture = [licensed, ...stockCases];
const artworkDirectory = resolve(import.meta.dirname, '../../../docs/案例素材');

await mkdir(artifacts, { recursive: true });
const videoFixture = resolve(artifacts, 'tool-video-fixture.mp4');
const ffmpeg = spawnSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-loop', '1', '-i', image,
  '-t', '4', '-vf', 'scale=640:-2', '-c:v', 'libx264',
  '-pix_fmt', 'yuv420p', '-movflags', '+faststart', videoFixture,
]);
const withVideo = ffmpeg.status === 0;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [1280, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width < 400 });
    const errors = [];
    const writes = [];
    let uploadNum = 0;
    let failRead = false;
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('zaowu-studio-entry:studio:user', 'quick');
      localStorage.setItem('zaowu-studio-task:studio:user', 't');
    });
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace('/api/v1', '');
      const method = request.method();
      const send = (json, status = 200) => route.fulfill({ json, status });
      if (method !== 'GET') writes.push({ path, method });
      if (path === '/me') return send({
        tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
        email: 'verify@example.test', csrf_token: 'test', role: 'admin',
        permissions: ['view', 'create', 'download', 'manage'],
      });
      if (path === '/tasks') return send({ items: [task], next_cursor: null });
      if (path === '/tasks/t') return send(task);
      if (path === '/tasks/t/canvas') return send({
        nodes: [], edges: [], creations: [], layout: { positions: [], version: 0 },
        viewport: { x: 0, y: 0, zoom: 1, version: 0 },
      });
      if (path === '/tasks/t/creations') return send([draft, ...sampleDrafts]);
      if (path === '/products/categories') return send([{ id: 'apparel', label: '鞋服', fields: [] }]);
      if (path === '/creation-capabilities') return send({
        model: params.model, sizes: [{ ratio: '1:1', resolution: '1K', width: 1024, height: 1024 }],
        models: [], max_outputs: 6, video_models: [video.model],
      });
      if (path === '/cases/featured') {
        expect(url.searchParams.get('purpose')).toBe('detail');
        const term = url.searchParams.get('q');
        return send({
          items: casesFixture.filter((item) => !term || item.name.includes(term)),
          next_cursor: null,
        });
      }
      if (path === '/cases/case/prompt') {
        expect(url.searchParams.get('product_id')).toBe(product.id);
        return send({ prompt: '以商品实拍为主体，柔和侧光照亮鞋面。' });
      }
      if (path === '/files/uploads' && method === 'POST') {
        const id = request.postDataJSON().content_type === 'video/mp4'
          ? 'video-source' : ++uploadNum === 1 ? 'source' : 'replacement';
        return send({ id, version: 1, upload_path: `/api/v1/files/${id}/upload` }, 201);
      }
      if (path.endsWith('/upload')) return route.fulfill({ status: 204 });
      if (/^\/files\/(source|replacement|video-source)(\/complete)?$/.test(path)) {
        const id = path.split('/')[2];
        return send(id === 'video-source' ? {
          id, filename: 'tool-video-fixture.mp4', status: 'ready',
          version: 1, width: 640, height: 512, content_type: 'video/mp4', duration_seconds: 4,
        } : {
          id, filename: id === 'source' ? 'sneaker-white.jpg' : 'another.jpg',
          status: 'ready', version: 1, width: 800, height: 600, content_type: 'image/jpeg',
        });
      }
      if (path.endsWith('/preview') && method === 'DELETE') return route.fulfill({ status: 204 });
      if (path === '/quick-tools/uploads/replacement/preview' && request.headers().range && !failRead) {
        failRead = true;
        return send({ detail: 'storage_unavailable' }, 503);
      }
      if (path === '/quick-tools/uploads/video-source/preview') {
        return route.fulfill({ path: videoFixture, contentType: 'video/mp4' });
      }
      if (path.endsWith('/preview')) {
        const [, , id] = path.split('/');
        const sample = stockCases.find((item) => item.id === id);
        return route.fulfill({
          path: sample ? resolve(artworkDirectory, `${sample.id}.jpg`) : image,
          contentType: 'image/jpeg',
        });
      }
      if (path === '/quick-tools') {
        const data = request.postDataJSON();
        if (data.kind === 'image-reverse') {
          return send({ id: 'reverse', kind: data.kind, status: 'ready', suggestion: '自然侧光展示商品结构。' });
        }
        expect(data.kind).toBe('image-edit');
        expect(data.regions).toHaveLength(1);
        expect(data.regions[0].kind).toBe('box');
        expect(data.prompt).toBe('移除区域 1 的道具');
        return send({ id: 'edited', kind: data.kind, status: 'ready', previewable: true });
      }
      if (path === '/quick-tools/edited/save') return send({ id: 'edited', status: 'ready' });
      if (path === '/products' || path === '/templates') return send({ items: [], next_cursor: null });
      return send([]);
    });
    await page.goto(origin, { waitUntil: 'networkidle' });
    const open = page.getByRole('button', { name: `继续制作：${task.name}` });
    const editor = page.getByRole('region', { name: '快捷创作' });
    await open.or(editor).first().waitFor({ state: 'visible' });
    if (await open.isVisible()) await open.click();
    const prompt = editor.getByRole('textbox', { name: '提示词' });
    const starter = editor.getByRole('button', { name: '规格说明图', exact: true });
    const featured = editor.getByRole('button', { name: '精选案例' });
    const tools = editor.getByRole('button', { name: '快捷工具' });
    const [starterBox, featuredBox, toolsBox] = await Promise.all(
      [starter, featured, tools].map((control) => control.boundingBox()),
    );
    expect(featuredBox.y).toBe(toolsBox.y);
    expect(featuredBox.height).toBe(starterBox.height);
    if (width > 400) expect(featuredBox.y).toBe(starterBox.y);
    else expect(featuredBox.y).toBeGreaterThan(starterBox.y);
    await page.screenshot({ path: resolve(artifacts, `entries-${width}.png`) });
    await expect(prompt).toHaveText('手写原文');
    if (width > 400) await starter.hover();
    else await editor.getByRole('button', { name: '预览规格说明图' }).click();
    const peek = editor.getByRole('tooltip');
    await expect(peek.getByText('规格说明图', { exact: true })).toBeVisible();
    await expect(peek.getByText('示例效果')).toBeVisible();
    await expect(peek).toBeInViewport({ ratio: 1 });
    await expect(prompt).toHaveText('手写原文');
    await page.screenshot({ path: resolve(artifacts, `shortcuts-${width}.png`) });
    await starter.click();
    const confirm = page.getByRole('dialog', { name: '预览提示词' });
    await expect(confirm).toHaveCount(0);
    await expect(prompt).toHaveText(/^以浅色帆布鞋为主体/);
    await expect(prompt).toBeFocused();
    await page.keyboard.press(undoKey);
    await expect(prompt).toHaveText('手写原文');

    await featured.click();
    const cases = page.getByRole('dialog', { name: '精选案例' });
    const search = cases.getByRole('searchbox');
    await expect(cases.locator('.featured-case-search')).toHaveCSS('border-top-color', 'rgb(255, 255, 255)');
    await expect(cases.getByRole('article')).toHaveCount(6);
    await expect(cases.getByText('详情素材案例', { exact: true })).toBeVisible();
    await expect(cases.getByText('6 个案例')).toBeVisible();
    await expect(cases.getByRole('article').nth(1)).toContainText('留白之间，自在生长');
    await expect(cases.getByRole('article').nth(4)).toContainText('仅供浏览');
    await expect.poll(() => cases.locator('.featured-case-cover img').first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await page.screenshot({ path: resolve(artifacts, `gallery-${width}.png`) });
    await search.fill('不存在');
    await expect(cases.getByRole('button', { name: '清除搜索词' })).toBeVisible();
    await cases.getByRole('button', { name: '清除搜索词' }).click();
    await search.fill('侧光');
    await cases.getByRole('button', { name: /鞋面侧光案例/ }).click();
    await expect(cases.getByText(/SHOE-01 · 详情素材/)).toBeVisible();
    await expect(cases.getByText('以商品实拍为主体，柔和侧光照亮鞋面。')).toBeVisible();
    await expect.poll(() => cases.getByRole('img', { name: '鞋面侧光案例成品' }).evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await page.screenshot({ path: resolve(artifacts, `case-${width}.png`) });
    await cases.getByRole('button', { name: '导入提示词' }).click();
    await expect(confirm.getByText(/柔和侧光照亮鞋面/)).toBeVisible();
    await expect(confirm.locator('[data-incoming] strong')).toHaveCSS('color', 'rgb(247, 247, 247)');
    await page.screenshot({ path: resolve(artifacts, `confirm-${width}.png`) });
    await confirm.getByRole('button', { name: '追加' }).click();
    await cases.getByRole('button', { name: '返回案例' }).click();
    await expect(search).toHaveValue('侧光');
    await page.keyboard.press('Escape');
    await expect(featured).toBeFocused();
    await expect(prompt).toHaveText(/手写原文[\s\S]*柔和侧光/);
    expect(writes.length).toBe(0);

    await tools.click();
    const reverseMenu = page.getByRole('menuitem', { name: '提示词反推' });
    await expect(reverseMenu).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '精准编辑' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '视频复刻' })).toHaveCount(0);
    await page.screenshot({ path: resolve(artifacts, `tool-menu-${width}.png`) });
    await reverseMenu.click();
    const reverse = page.getByRole('dialog', { name: '图片提示词反推' });
    await expect(reverse.getByRole('button', { name: '开始反推' })).toBeDisabled();
    await expect(reverse.getByRole('button', { name: '上传图片' })).toBeVisible();
    await expect(reverse.getByRole('button', { name: '从当前素材选择' })).toBeVisible();
    await expect(reverse.getByRole('img')).toHaveCount(0);
    await page.screenshot({ path: resolve(artifacts, `tool-select-${width}.png`) });
    await reverse.locator('input[type=file]').setInputFiles(image);
    await expect(reverse.getByText('sneaker-white.jpg')).toBeVisible();
    await expect(reverse.getByText('800 × 600')).toBeVisible();
    await expect(reverse.getByRole('button', { name: '更换素材' })).toHaveCount(1);
    await page.screenshot({ path: resolve(artifacts, `tool-source-ready-${width}.png`) });
    expect(writes.some(({ path }) => path === '/quick-tools')).toBe(false);
    await reverse.getByRole('button', { name: '开始反推' }).click();
    const suggestion = reverse.getByRole('textbox', { name: '提示词建议' });
    await expect(suggestion).toHaveValue('自然侧光展示商品结构。');
    await page.screenshot({ path: resolve(artifacts, `prompt-tool-${width}.png`) });
    await suggestion.fill('手动润色后的侧光建议。');
    await reverse.getByRole('button', { name: '引入提示词框' }).click();
    await confirm.getByRole('button', { name: '取消' }).click();
    await reverse.getByRole('button', { name: '更换素材' }).click();
    await reverse.locator('input[type=file]').setInputFiles({
      name: 'another.jpg', mimeType: 'image/jpeg',
      buffer: Buffer.from('test upload'),
    });
    await expect(reverse.getByRole('alert')).toContainText('素材读取失败');
    await expect(suggestion).toHaveValue('手动润色后的侧光建议。');
    await reverse.getByRole('button', { name: '重试', exact: true }).click();
    await expect(reverse.getByText('another.jpg')).toBeVisible();
    await expect(suggestion).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(tools).toBeFocused();

    if (width > 400) {
      await tools.click();
      await page.getByRole('menuitem', { name: '精准编辑' }).click();
      const edit = page.getByRole('dialog', { name: '精准编辑' });
      await edit.locator('input[type=file]').setInputFiles(image);
      const annotation = edit.getByLabel('图片标记区域');
      await expect(annotation).toBeVisible();
      await expect(edit.getByRole('button', { name: '框选' })).toHaveCSS('background-color', 'rgb(54, 54, 54)');
      await page.screenshot({ path: resolve(artifacts, `annotation-${width}.png`) });
      const box = await annotation.boundingBox();
      expect(box.width).toBeGreaterThan(100);
      await page.mouse.move(box.x + 25, box.y + 30);
      await page.mouse.down();
      await page.mouse.move(box.x + 130, box.y + 130, { steps: 8 });
      await page.mouse.up();
      await expect(edit.getByText('1/8 区域')).toBeVisible();
      await edit.getByRole('textbox', { name: '编辑提示词' }).fill('移除区域 1 的道具');
      await edit.getByRole('button', { name: '去人物' }).click();
      await expect(edit.getByRole('textbox', { name: '编辑提示词' })).toHaveValue(/移除区域 1 的道具\n移除区域 1 内的人物/);
      await edit.getByRole('textbox', { name: '编辑提示词' }).fill('移除区域 1 的道具');
      await edit.getByRole('button', { name: '生成编辑预览' }).click();
      await expect(edit.getByLabel('处理前后对比')).toBeVisible();
      await page.screenshot({ path: resolve(artifacts, `precise-edit-${width}.png`) });
      expect(writes.some(({ path }) => path === '/quick-tools/edited/save')).toBe(false);
      await edit.getByRole('button', { name: '另存为新素材' }).click();
      await expect(edit.getByText('已保存到资产库')).toBeVisible();
      await edit.getByRole('button', { name: '完成' }).click();
    }

    await page.getByRole('combobox', { name: '创作商品与用途' }).selectOption('new:video');
    await tools.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: '视频复刻' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '智能编辑' })).toBeVisible();
    const sequence = page.getByRole('menuitem', { name: '提示词反推' });
    await sequence.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: '视频复刻' })).toBeFocused();
    await page.keyboard.press('Enter');
    const remake = page.getByRole('dialog', { name: '视频复刻' });
    await expect(remake.getByRole('button', { name: '执行替换' })).toBeDisabled();
    if (withVideo) {
      await remake.locator('input[type=file]').setInputFiles(videoFixture);
      await expect(remake.getByText('tool-video-fixture.mp4')).toBeVisible();
      await expect.poll(() => remake.locator('video').evaluate((element) => element.readyState)).toBeGreaterThanOrEqual(2);
      await expect(remake.locator('.tool-replacement-row')).toHaveCount(4);
      await remake.getByRole('button', { name: '选择物品' }).click();
      await remake.locator('input[type=file]').setInputFiles(image);
      await expect(remake.getByRole('button', { name: '更换物品' })).toBeVisible();
      await expect(remake.getByRole('button', { name: '执行替换' })).toBeEnabled();
      await page.screenshot({ path: resolve(artifacts, `video-remake-${width}.png`) });
    }
    await page.keyboard.press('Escape');
    await expect(tools).toBeFocused();
    if (withVideo) {
      await tools.click();
      await page.getByRole('menuitem', { name: '智能编辑' }).click();
      const smartEdit = page.getByRole('dialog', { name: '智能编辑' });
      await smartEdit.locator('input[type=file]').setInputFiles(videoFixture);
      await expect(smartEdit.getByText('tool-video-fixture.mp4')).toBeVisible();
      await expect.poll(() => smartEdit.locator('video').evaluate((element) => element.readyState)).toBeGreaterThanOrEqual(2);
      await smartEdit.getByRole('textbox', { name: '编辑提示词' }).fill('移除 2–4 秒出现的道具，保留商品与运镜。');
      await expect(smartEdit.getByRole('button', { name: '生成编辑预览' })).toBeEnabled();
      await page.screenshot({ path: resolve(artifacts, `video-edit-${width}.png`) });
      await page.keyboard.press('Escape');
    }

    const scope = page.getByRole('combobox', { name: '创作商品与用途' });
    for (const { id, name } of sampleProducts) {
      await scope.selectOption(`draft-${id}`);
      const original = `${name}原正文`;
      await expect(prompt).toHaveText(original);
      const thumbnails = await editor.locator('.quick-starter-thumb').evaluateAll((images) => images.map((img) => img.src));
      expect(new Set(thumbnails).size).toBe(3);
      for (const label of ['单卖点展示', '卖点证据图', '规格说明图']) {
        const button = editor.getByRole('button', { name: label, exact: true });
        const thumbnail = button.locator('img');
        await expect.poll(() => thumbnail.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
        if (width > 400) await button.hover();
        else await editor.getByRole('button', { name: `预览${label}` }).tap();
        await expect(peek).toBeVisible();
        await expect(peek).toBeInViewport({ ratio: 1 });
        const example = peek.getByRole('img', { name: `${label}示例` });
        await expect.poll(() => example.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
        await expect(example).toHaveAttribute('src', await thumbnail.getAttribute('src'));
        await expect(prompt).toHaveText(original);
        if (label === '规格说明图') await page.screenshot({ path: resolve(artifacts, `starter-${id}-${width}.png`) });
        await button.click();
        await expect(peek).toHaveCount(0);
        await expect(confirm).toHaveCount(0);
        await expect(prompt).toHaveText(new RegExp(`^以${name}为主体`));
        await expect(prompt).toBeFocused();
        await page.keyboard.press(undoKey);
        await expect(prompt).toHaveText(original);
      }
    }

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(writes.some(({ path }) => path.includes('/creations') || path.includes('/executions'))).toBe(false);
    expect(errors).toEqual([]);
    await page.close();
    console.log(`快捷入口浏览器验证通过（${width}px）`);
  }
} finally {
  await browser.close();
}
