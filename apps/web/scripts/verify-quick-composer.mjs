/* global console, document, FormData, getComputedStyle, localStorage, NodeFilter, process, URL */
import { Buffer } from 'node:buffer';
import { mkdir, readFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { resolve } from 'node:path';
import { chromium, expect } from '@playwright/test';

const origin = process.env.STUDIO_QUICK_URL ?? 'http://127.0.0.1:5179';
const modelsOnly = process.argv.includes('--models-only');
const appearanceOnly = process.argv.includes('--appearance-only');
const countsOnly = process.argv.includes('--counts-only');
const materialsOnly = process.argv.includes('--materials-only');
const promptOnly = process.argv.includes('--prompt-only');
const mentionsOnly = process.argv.includes('--mentions-only');
const downloadsOnly = process.argv.includes('--result-download-only');
const resultActionsOnly = process.argv.includes('--result-actions-only');
const emptyOnly = process.argv.includes('--result-empty-only');
const artifacts = resolve(import.meta.dirname, '../../../output/playwright/quick-composer');
const fixtureAssets = resolve(import.meta.dirname, '../../../prototype/assets');
const fixturePhoto = resolve(fixtureAssets, 'sneaker-white.jpg');
const artwork = ['sneaker-white', 'sneaker-studio', 'sneaker-pair', 'sneaker-tan'];
const product = {
  id: 'p', sku: 'SHOE-01', name: '浅色帆布鞋', category: 'apparel', version: 1,
  fact_version: 1, facts: {}, readiness: {}, photos: [],
};
const square = { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 };
const wide = { ratio: '16:9', resolution: '2K', width: 2560, height: 1440 };
const portrait = { ratio: '9:16', resolution: '2K', width: 1440, height: 2560 };
const parameters = { provider: 'ark', model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 };
const videoParameters = { model: 'seedance-2.0', ratio: '16:9', resolution: '720p', duration: 5, count: 1 };
const capabilities = {
  model: parameters.model, sizes: [square, wide, portrait], max_outputs: 6,
  video_models: ['seedance-2.0', 'seedance-2.5'],
  models: [
    { provider: 'ark', model: parameters.model, label: 'Seedream 5.5',
      sizes: [square, wide, portrait], qualities: [], default_quality: null },
    { provider: 'gpt-image', model: 'gpt-image-2', label: 'GPT Image 2',
      sizes: [square], qualities: ['low', 'high'], default_quality: 'low' },
  ],
};
const reference = {
  id: 'reference', kind: 'upload', origin: 'independent', usage: 'expression',
  source_id: 'file', file_id: 'file', file_version: 1, source_version: 1,
  label: 'sneaker-white.jpg', media: 'image',
};
const secondReference = {
  ...reference, id: 'reference-two', source_id: 'file-two', file_id: 'file-two', label: 'sneaker-studio.jpg',
};
const licensedCase = {
  id: 'side-light', name: '柔和侧光构图', source: 'Studio 测试素材', category: 'apparel',
  media: 'image', file_id: 'case-file', file_version: 1, version: 1,
  usage_scope: '内部制作', usage_purposes: ['main'],
};
const skuPhotos = [reference, secondReference].map((item, index) => ({
  ...item, id: `sku-ref-${index}`, file_id: `sku-file-${index}`, source_id: `sku-file-${index}`,
  usage: 'product',
}));

async function checkSelectStyle(select, screenshot, focusColor = 'rgb(255, 255, 255)') {
  const page = select.page();
  await expect(select).toHaveCSS('appearance', 'base-select');
  await select.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(select).toBeFocused();
  await expect(select).toHaveCSS('outline-color', focusColor);
  await expect(select).toHaveCSS('outline-width', '1px');
  await expect(select).toHaveCSS('outline-offset', '-1px');
  await select.click();
  await expect.poll(() => select.evaluate((field) => field.matches(':open'))).toBe(true);
  expect(await select.evaluate((field) =>
    getComputedStyle(field, '::picker(select)').borderRadius)).toBe('8px');
  const focused = select.locator('option:focus-visible');
  const selected = select.locator('option:checked');
  await expect(focused).toHaveCSS('outline-style', 'none');
  await expect(focused).toHaveCSS('border-top-width', '0px');
  expect(await selected.evaluate((option) => getComputedStyle(option, '::checkmark').display)).toBe('none');
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ArrowDown');
  expect(await focused.evaluate((option) => getComputedStyle(option).backgroundColor))
    .not.toBe(await selected.evaluate((option) => getComputedStyle(option).backgroundColor));
  await page.keyboard.press('ArrowUp');
  await page.screenshot({ path: resolve(artifacts, screenshot) });
  await page.keyboard.press('Escape');
  await expect.poll(() => select.evaluate((field) => field.matches(':open'))).toBe(false);
  await expect(select).toBeFocused();
}

await mkdir(artifacts, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
let downloadServer;
try {
  let pageOrigin = origin;
  if (downloadsOnly) {
    const original = await readFile(fixturePhoto);
    downloadServer = createServer((request, response) => {
      const url = new URL(request.url, origin);
      if (url.pathname === '/api/v1/tasks/t/results/sneaker-white/download') {
        if (url.search !== '?file_version=1&source_version=1') {
          response.writeHead(404).end();
          return;
        }
        response.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Content-Disposition': 'attachment; filename="sneaker-original.jpg"',
        }).end(original);
        return;
      }
      const upstream = httpRequest(url, { method: request.method }, (result) => {
        response.writeHead(result.statusCode, result.headers);
        result.pipe(response);
      });
      upstream.on('error', () => response.writeHead(502).end());
      request.pipe(upstream);
    });
    await new Promise((ready, reject) => {
      downloadServer.once('error', reject).listen(0, '127.0.0.1', ready);
    });
    pageOrigin = `http://127.0.0.1:${downloadServer.address().port}`;
  }
  for (const [width, media] of [[1600, 'image'], [1280, 'image'], [390, 'image'], [320, 'image'], [390, 'video']]) {
    if (mentionsOnly && ![1600, 390].includes(width)) continue;
    if (materialsOnly && media === 'video') continue;
    if ((downloadsOnly || resultActionsOnly) && ![1600, 320].includes(width)) continue;
    if (emptyOnly && ![1600, 320].includes(width)) continue;
    const purpose = media === 'image' ? 'main' : 'video';
    const photos = media === 'image' && (width === 1280 || width === 390) ? skuPhotos : [];
    const task = {
      id: 't', name: '快捷生成验收', products: [{
        ...product, photos: photos.map((photo) => ({ file_id: photo.file_id, version: photo.file_version })),
      }], version: 1, status: 'draft',
      positions: [{ id: 'slot', product_id: product.id, purpose, status: 'unfilled' }],
    };
    const galleryResults = artwork.map((name, index) => ({
      asset_id: `asset-${index}`, version_id: name, label: `帆布鞋 · 方案 ${index + 1}`,
      task_id: task.id, product_id: product.id, file_id: `result-file-${index}`,
      sku: product.sku, purpose: 'main',
      media: 'image', status: 'pending_review', version: 1, file_version: 1, previewable: true,
      ...(downloadsOnly && index === 0 ? {
        status: 'candidate', downloadable: true, removal: 'allowed',
      } : {}),
      ...(resultActionsOnly ? {
        downloadable: index !== 3,
        ...(index === 0 ? {
          label: 'd2889e7e-e8bd-487f-bf3b-be527f02b244.png', display_name: '帆布鞋 · 方案 1',
        } : {}),
        ...(index === 2 ? { label: '5fec9e01-0d98-4795-941b-4b6933e03c08.png', status: 'candidate' } : {}),
      } : {}),
    }));
    let draft = {
      id: 'd', task_id: 't', product_id: product.id, entry: 'quick', purpose, slot: 'primary',
      version: 1, prompt: '', parameters, references: [], template_id: null, template_version: null,
      video_parameters: media === 'video' ? videoParameters : null,
    };
    const writes = [];
    const errors = [];
    let failTeamResults = emptyOnly;
    let draftCreated = modelsOnly || countsOnly || width !== 1600;
    let job;
    const originalPrompt = '柔和自然光下展示鞋面细节。';
    const optimizedPrompt = '在柔和自然光下近距离拍摄帆布鞋，清晰呈现鞋面的纹理与轮廓。';
    const imagePrompt = '展示鞋面细节。';
    const page = await browser.newPage({
      viewport: { width, height: width === 320 ? 568 : 800 },
      hasTouch: downloadsOnly && width === 320,
    });
    page.on('pageerror', (error) => errors.push(error.message));
    const longTask = '这是一个很长的商品制作任务名称，用来核对窄屏下拉选项的省略显示';
    await page.addInitScript((recentName) => {
      localStorage.setItem('zaowu-studio-entry:studio:user', 'quick');
      localStorage.setItem('zaowu-studio-task:studio:user', 't');
      if (recentName) {
        localStorage.setItem('zaowu-studio-recent-tasks:studio:user', JSON.stringify([
          { id: 'recent', name: recentName },
        ]));
      }
    }, width === 1600 ? null : longTask);
    await page.route('**/api/v1/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname.replace('/api/v1', '');
      const method = request.method();
      const reply = (json) => route.fulfill({ json });
      if (path === '/me') return reply({
        tenant: { id: 'studio', slug: 'studio', name: '造物' }, user_id: 'user',
        email: 'test@example.test', csrf_token: 'test', role: downloadsOnly ? 'designer' : 'admin',
        permissions: [
          'view', 'create', downloadsOnly || resultActionsOnly ? 'download' : 'manage',
          ...(resultActionsOnly ? ['review'] : []),
        ],
      });
      if (path === '/tasks') {
        const ids = new URL(request.url()).searchParams.getAll('ids');
        const items = ids.includes('recent') ? [{ id: 'recent', name: longTask, status: 'draft' }] : [task];
        return reply({ items, next_cursor: null });
      }
      if (path === '/products/categories') return reply([
        { id: 'apparel', label: '鞋服' }, { id: 'beauty', label: '美妆个护' },
      ]);
      if (path === '/products') return reply({ items: [], next_cursor: null });
      if (path === '/tasks/t') return reply(task);
      if (path === '/tasks/t/canvas') return reply({
        nodes: [], edges: [], creations: [], layout: { positions: [], version: 0 },
        viewport: { x: 0, y: 0, zoom: 1, version: 0 },
      });
      if (path === '/tasks/t/batches/image') return reply({
        prompt: '', ratio: '1:1', resolution: '1K', count: 1, version: 0,
      });
      if (path === '/tasks/t/results') {
        const params = new URL(request.url()).searchParams;
        const historyProduct = params.get('history_product');
        if (emptyOnly && params.get('scope') === 'mine') return reply([]);
        if (emptyOnly && params.get('scope') === 'team' && failTeamResults) {
          failTeamResults = false;
          return route.fulfill({ status: 503, json: { detail: 'temporarily unavailable' } });
        }
        if (historyProduct) expect(historyProduct).toBe(product.id);
        return reply(historyProduct ? galleryResults.slice(0, 1) : galleryResults);
      }
      if (downloadsOnly && path === '/assets/sneaker-white') return reply(galleryResults[0]);
      if (resultActionsOnly && path.startsWith('/assets/')) {
        const asset = galleryResults.find(({ version_id }) => path === `/assets/${version_id}`);
        return reply(asset ?? {});
      }
      if (resultActionsOnly && path === '/tasks/t/results/batch-download' && method === 'POST') {
        expect(request.postDataJSON().items.map(({ version_id }) => version_id)).toEqual(artwork.slice(0, 2));
        return route.fulfill({ contentType: 'application/zip', body: Buffer.from('504b0506' + '00'.repeat(18), 'hex') });
      }
      if (downloadsOnly && (
        (method === 'DELETE' && path === '/tasks/t/results/sneaker-white') ||
        (method === 'POST' && path === '/tasks/t/results/sneaker-white/restore')
      )) {
        writes.push(`${method} ${path}`);
        return route.fulfill({ status: 204 });
      }
      const artworkName = path.split('/').at(-2);
      if (downloadsOnly && path === '/tasks/t/results/sneaker-white/download') return route.continue();
      if (path.startsWith('/tasks/t/results/') && artwork.includes(artworkName)) {
        return route.fulfill({ path: resolve(fixtureAssets, `${artworkName}.jpg`), contentType: 'image/jpeg' });
      }
      if (path === '/tasks/t/creations' && method === 'GET') return reply(draftCreated ? [draft] : []);
      if (path === '/creation-capabilities') return reply(capabilities);
      if (path === '/cases/featured') return reply({
        items: [{ ...licensedCase, can_add_reference: true, can_import_prompt: false }],
        next_cursor: null,
      });
      if (path === '/cases') return reply({
        items: new URL(request.url()).searchParams.get('media') === 'video' ? [] : [licensedCase], next_cursor: null,
      });
      if (path.endsWith('/preview')) return route.fulfill({
        path: [secondReference.id, skuPhotos[1].id, skuPhotos[1].file_id].some((id) => path.endsWith(`/${id}/preview`))
          ? resolve(fixtureAssets, secondReference.label) : fixturePhoto,
        contentType: 'image/jpeg',
      });
      if (path === '/executions/job') return reply(job);
      if (path === '/files/uploads' && method === 'GET') return reply([{
        id: 'library-file', filename: '上传参考.jpg', content_type: 'image/jpeg', version: 2,
      }]);
      if (method === 'GET') return reply([]);

      writes.push(`${method} ${path}`);
      if (path === '/tasks/t/creations') {
        expect(draftCreated).toBe(false);
        expect(request.postDataJSON()).toMatchObject({ product_id: product.id, purpose, entry: 'quick' });
        draftCreated = true;
        return reply(draft);
      }
      if (path === '/files/uploads') return reply({
        id: draft.references.length ? secondReference.file_id : reference.file_id,
        upload_path: '/api/v1/upload-fixture',
      });
      if (path === '/upload-fixture') return route.fulfill({ status: 204 });
      if (path === '/files/file/complete') return reply({ id: 'file' });
      if (path === '/files/file-two/complete') return reply({ id: 'file-two' });
      if (path === '/creations/d/references') {
        const data = request.postDataJSON();
        if (data.kind === 'result') {
          expect(data).toEqual({
            kind: 'result', source_id: artwork[0], source_version: 1, file_version: 1,
            expected_version: draft.version,
          });
          const added = {
            ...reference, kind: 'result', id: 'history-ref', source_id: artwork[0],
            file_id: 'result-file-0', label: '帆布鞋 · 方案 1',
          };
          draft = { ...draft, references: [...draft.references, added], version: draft.version + 1 };
          return reply(draft);
        }
        if (data.kind === 'case') {
          expect(data).toEqual({
            kind: 'case', source_id: licensedCase.id, expected_version: draft.version,
            source_version: licensedCase.version, file_version: licensedCase.file_version,
          });
          const added = {
            ...reference, kind: 'case', id: 'case-reference', source_id: licensedCase.id,
            file_id: licensedCase.file_id, label: licensedCase.name,
          };
          draft = { ...draft, references: [...draft.references, added], version: draft.version + 1 };
          return reply(draft);
        }
        if (data.source_id === 'library-file') {
          expect(data).toEqual({
            kind: 'upload', source_id: 'library-file', source_version: 2, file_version: 2,
            expected_version: draft.version,
          });
          draft = { ...draft, version: draft.version + 1, references: [...draft.references, {
            ...reference, id: 'library-ref', file_id: 'library-file', source_id: 'library-file',
            file_version: 2, source_version: 2, label: '上传参考.jpg',
          }] };
          return reply(draft);
        }
        const added = skuPhotos.find((photo) => photo.file_id === data.source_id) ??
          (draft.references.length ? secondReference : reference);
        expect(data).toEqual({
          kind: 'upload', source_id: added.source_id, expected_version: draft.version,
          ...(added.usage === 'product' ? { usage: 'product', file_version: added.file_version } : {}),
        });
        draft = { ...draft, references: [...draft.references, added], version: draft.version + 1 };
        return reply(draft);
      }
      if (path.startsWith('/creations/d/references/') && method === 'DELETE') {
        expect(new URL(request.url()).searchParams.get('expected_version')).toBe(String(draft.version));
        const id = path.split('/').at(-1);
        draft = { ...draft, references: draft.references.filter((ref) => ref.id !== id), version: draft.version + 1 };
        return reply(draft);
      }
      if (path === '/creations/d' && method === 'PATCH') {
        const { expected_version, ...changes } = request.postDataJSON();
        expect(expected_version).toBe(draft.version);
        draft = { ...draft, ...changes, version: draft.version + 1 };
        return reply(draft);
      }
      if (path === '/creations/d/assistances') {
        expect(draft.prompt).toBe(originalPrompt);
        expect(request.postDataJSON()).toEqual({
          kind: 'optimize', expected_version: draft.version,
        });
        return reply({ id: 'assist', source_version: draft.version, status: 'ready', suggestion: optimizedPrompt });
      }
      if (path === '/assistances/assist/apply') {
        draft = { ...draft, version: draft.version + 1, prompt: optimizedPrompt };
        return reply(draft);
      }
      if (path === '/creations/d/executions') {
        expect(request.postDataJSON()).toMatchObject({ expected_version: draft.version, idempotency_key: expect.any(String) });
        const count = media === 'video' ? draft.video_parameters.count : draft.parameters.count;
        job = { id: 'job', media, outputs: Array.from({ length: count }, (_, i) => ({ id: `out-${i}`, status: 'queued' })) };
        return reply(job);
      }
      throw new Error(`Unexpected write ${method} ${path}`);
    });

    const openTask = () => page.getByRole('button', { name: `继续制作：${task.name}` }).click();
    await page.goto(pageOrigin, downloadsOnly || resultActionsOnly ? { waitUntil: 'domcontentloaded', timeout: 120_000 } : {});
    await openTask();
    if (resultActionsOnly) {
      const results = page.getByRole('region', { name: '创作结果' });
      const header = results.locator('header');
      const download = header.getByRole('button', { name: '下载已选', exact: true });
      const compare = header.getByRole('button', { name: '并排对比', exact: true });
      await expect(download).toBeEnabled();
      await results.getByRole('article').first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(artifacts, `result-actions-${width}.png`) });
      await download.click();
      await expect(download).toBeDisabled();
      await expect(results.getByRole('button', { name: /^选择 / })).toHaveCount(3);
      const select = (number) => results.getByRole('button', {
        name: number === 3 ? '选择 浅色帆布鞋 · 主图' : `选择 帆布鞋 · 方案 ${number}`,
        exact: true,
      });
      await select(1).click();
      await select(2).click();
      const selectedDownload = header.getByRole('button', { name: '下载已选（2）' });
      await expect(selectedDownload).toBeEnabled();
      await page.screenshot({ path: resolve(artifacts, `result-download-selection-${width}.png`) });
      const [archive] = await Promise.all([page.waitForEvent('download'), selectedDownload.click()]);
      expect(archive.suggestedFilename()).toBe('studio-originals.zip');
      await expect(download).toBeFocused();
      await expect(results.getByText('已开始下载 2 张原图')).toBeVisible();
      await results.getByRole('button', { name: '关闭下载提示' }).click();

      await compare.scrollIntoViewIfNeeded();
      const anchor = await compare.boundingBox();
      await compare.click();
      await expect(compare).toBeDisabled();
      expect(await compare.boundingBox()).toEqual(anchor);
      await select(3).click();
      await select(1).click();
      await expect(compare).toBeEnabled();
      await page.screenshot({ path: resolve(artifacts, `result-compare-selection-${width}.png`) });
      await compare.click();
      const dialog = page.getByRole('dialog', { name: '并排对比' });
      const panes = dialog.getByRole('figure');
      await expect(panes.nth(0)).toContainText('浅色帆布鞋 · 主图');
      await expect(panes.nth(0).getByText('待选版', { exact: true })).toBeVisible();
      await expect(panes.nth(1)).toContainText('帆布鞋 · 方案 1');
      await expect(panes.nth(1).getByText('V1', { exact: true })).toBeVisible();
      const versionActions = dialog.getByText('版本操作', { exact: true });
      await expect(versionActions).toHaveCount(1);
      const reviewInput = dialog.getByRole('textbox', { name: '审核意见', exact: true });
      await expect(reviewInput).toBeHidden();
      await versionActions.click();
      await expect(reviewInput).toBeVisible();
      await reviewInput.fill('主体与实拍一致');
      await versionActions.click();
      await expect(reviewInput).toBeHidden();
      const pictures = dialog.getByRole('img');
      await expect(pictures).toHaveCount(2);
      for (const picture of await pictures.all()) {
        await expect(picture).toHaveCSS('object-fit', 'contain');
        await expect.poll(() => picture.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
      }
      const [left, right] = await Promise.all([panes.nth(0).boundingBox(), panes.nth(1).boundingBox()]);
      expect(left.x + left.width).toBeLessThan(right.x);
      expect(right.x + right.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: resolve(artifacts, `result-comparison-${width}.png`) });
      const preview = panes.nth(1).getByRole('button', { name: '预览 B：帆布鞋 · 方案 1' });
      const [previewBounds, pictureBounds] = await Promise.all([preview.boundingBox(), pictures.nth(1).boundingBox()]);
      expect(previewBounds.y - pictureBounds.y).toBeLessThan(12);
      expect(pictureBounds.x + pictureBounds.width - previewBounds.x - previewBounds.width).toBeLessThan(12);
      await preview.click();
      const lightbox = page.getByRole('dialog', { name: '帆布鞋 · 方案 1预览' });
      await expect(lightbox.getByRole('img')).toHaveAttribute('src', /sneaker-white\/preview\?.*detailed=true/);
      await expect.poll(() => lightbox.getByRole('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await page.screenshot({ path: resolve(artifacts, `result-comparison-preview-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(preview).toBeFocused();
      await expect(dialog).toBeVisible();
      await versionActions.click();
      await expect(reviewInput).toHaveValue('主体与实拍一致');
      await page.keyboard.press('Escape');
      await expect(compare).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(compare).toBeFocused();
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px: result download and comparison passed`);
      continue;
    }
    if (emptyOnly) {
      const results = page.getByRole('region', { name: '创作结果' });
      const title = results.getByRole('heading', { name: '暂无创作结果' });
      await expect(title).toBeVisible();
      const [panel, heading, header] = await Promise.all([
        results.boundingBox(), title.boundingBox(), results.locator('header').boundingBox(),
      ]);
      expect(Math.abs((heading.x + heading.width / 2) - (panel.x + panel.width / 2))).toBeLessThan(2);
      expect(heading.y - (header.y + header.height)).toBeGreaterThan(60);
      await results.screenshot({ path: resolve(artifacts, `result-empty-${width}.png`) });
      await results.getByRole('button', { name: '查看本任务全部结果' }).click();
      await expect(results.getByRole('alert')).toHaveText('创作结果加载失败');
      await results.getByRole('button', { name: '重试' }).click();
      await expect(results.getByRole('article')).toHaveCount(galleryResults.length);
      await results.getByRole('button', { name: '视频', exact: true }).click();
      await expect(results.getByRole('heading', { name: '没有匹配的结果' })).toBeVisible();
      await results.getByRole('button', { name: '清除筛选' }).click();
      await expect(results.getByRole('article')).toHaveCount(galleryResults.length);
      await expect(results.getByRole('combobox', { name: '结果范围' })).toHaveValue('team');
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px: quick result empty states passed`);
      continue;
    }
    if (downloadsOnly) {
      const results = page.getByRole('region', { name: '创作结果' });
      const card = results.getByRole('article').filter({ hasText: '待选版' });
      const image = card.getByRole('button', { name: '查看 帆布鞋 · 方案 1' });
      const preview = card.getByRole('button', { name: '预览', exact: true });
      const more = card.getByRole('button', { name: '更多操作' });
      const actions = card.locator('.studio-result-actions');
      await card.scrollIntoViewIfNeeded();
      await expect(card.getByRole('img')).toBeVisible();
      for (const button of [preview, more]) {
        await expect(button).toHaveCSS('width', width === 320 ? '40px' : '26px');
        await expect(button.locator('svg')).toHaveCSS('width', '14px');
      }
      const box = await card.boundingBox();
      expect(box.width).toBeCloseTo(box.height, 0);
      await expect(card.getByText('V1')).toHaveCount(0);
      await expect(card.getByRole('link', { name: '下载原图' })).toHaveCount(0);
      if (width === 1600) {
        await page.mouse.move(0, 0);
        await expect(actions).toHaveCSS('opacity', '0');
        await card.screenshot({ path: resolve(artifacts, 'result-card-idle.png') });
        await card.hover();
        await expect(actions).toHaveCSS('opacity', '1');
        await page.mouse.move(0, 0);
        await expect(actions).toHaveCSS('opacity', '0');
        await results.getByRole('button', { name: '并排对比', exact: true }).focus();
        await page.keyboard.press('Tab');
        await expect(image).toBeFocused();
        await expect(actions).toHaveCSS('opacity', '1');
        await page.keyboard.press('Tab');
        await expect(preview).toBeFocused();
      } else {
        await expect(actions).toHaveCSS('opacity', '1');
      }

      for (const trigger of [image, preview]) {
        if (width === 1600) await card.hover();
        if (width === 320) await trigger.tap();
        else await trigger.click();
        const dialog = page.getByRole('dialog', { name: '素材详情' });
        await expect(dialog.getByRole('img', { name: '帆布鞋 · 方案 1' })).toHaveCSS('object-fit', 'contain');
        await expect(dialog.getByRole('link', { name: '下载原图' })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(trigger).toBeFocused();
      }

      if (width === 1600) await card.hover();
      if (width === 320) await more.tap();
      else await more.click();
      const menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitem')).toHaveText(['下载原图', '删除结果']);
      const downloadLink = menu.getByRole('link', { name: '下载原图' });
      const [download] = await Promise.all([page.waitForEvent('download'), downloadLink.click()]);
      expect(download.suggestedFilename()).toBe('sneaker-original.jpg');
      expect(await readFile(await download.path())).toEqual(await readFile(fixturePhoto));
      await expect(menu).toBeHidden();
      if (width === 1600) {
        await expect(more).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(menu.getByRole('menuitem', { name: '下载原图' })).toBeFocused();
        const [keyboardDownload] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
        expect(keyboardDownload.suggestedFilename()).toBe('sneaker-original.jpg');
        await expect(more).toBeFocused();
        await expect(menu).toBeHidden();
      }

      await results.getByRole('button', { name: '对比', exact: true }).click();
      if (width === 1600) await card.hover();
      const checkBox = await card.getByRole('button', { name: /^选择 / }).boundingBox();
      const actionsBox = await actions.boundingBox();
      expect(checkBox.x + checkBox.width).toBeLessThan(actionsBox.x);
      await card.screenshot({ path: resolve(artifacts, `result-card-actions-${width}.png`), animations: 'disabled' });
      await more.click();
      await menu.getByRole('menuitem', { name: '删除结果' }).click();
      await expect(card).toHaveCount(0);
      await results.getByRole('button', { name: '撤销', exact: true }).click();
      await expect(card).toBeVisible();
      expect(writes).toEqual(['DELETE /tasks/t/results/sneaker-white', 'POST /tasks/t/results/sneaker-white/restore']);
      await page.close();
      console.log(`${width}px: result preview, menu, download and removal passed`);
      continue;
    }
    const editor = page.getByRole('region', { name: '快捷创作' });
    const results = page.getByRole('region', { name: '创作结果' });
    const composer = editor.locator('.studio-composer');
    const prompt = editor.getByRole('textbox', { name: '提示词' });
    await expect(prompt).toBeEnabled();
    if (appearanceOnly || !(countsOnly || modelsOnly || mentionsOnly)) {
      const shortcutBar = editor.locator('.studio-shortcuts');
      const [frame, resultsBox, shortcuts] = await Promise.all([
        composer.boundingBox(), results.boundingBox(), shortcutBar.boundingBox(),
      ]);
      const leftGutter = frame.x - resultsBox.x;
      const rightGutter = resultsBox.x + resultsBox.width - frame.x - frame.width;
      expect(leftGutter).toBeCloseTo(rightGutter, 0);
      expect(shortcuts.x).toBeCloseTo(frame.x);
      expect(shortcuts.width).toBeCloseTo(frame.width);
      await expect(shortcutBar).toHaveCSS('border-bottom-width', '0px');
      await expect(page.locator('.work-main')).toHaveCSS('background-image', /^radial-gradient\(/);
      await expect(composer).toHaveCSS('background-image', /^linear-gradient\(/);
      const toolbar = editor.locator('.studio-toolbar');
      const model = toolbar.getByRole('button', { name: /^生成模型/ });
      await expect(toolbar.getByText(media === 'video' ? '视频生成' : '图片生成', { exact: true }))
        .toHaveCSS('color', 'rgb(247, 247, 247)');
      await expect(model).toHaveCSS('color', 'rgb(247, 247, 247)');
      await expect(toolbar.getByRole('button', { name: /^画面规格/ })).toHaveCSS('color', 'rgb(247, 247, 247)');
      await expect(model.locator('.anticon-down')).toHaveCSS('color', 'rgb(160, 160, 160)');
      if (width >= 1280) {
        expect(frame.width / resultsBox.width).toBeCloseTo(0.86);
        expect(frame.height).toBeLessThanOrEqual(175);
        const generate = await editor.getByRole('button', { name: '生成图片', exact: true }).boundingBox();
        expect(Math.abs(frame.x + frame.width - generate.x - generate.width)).toBeLessThanOrEqual(16);
      } else {
        expect(leftGutter).toBeCloseTo(0);
      }
    }
    if (appearanceOnly) {
      await expect(results.getByRole('article')).toHaveCount(artwork.length);
      await expect.poll(() => results.locator('.studio-art img')
        .evaluateAll((images) => images.length > 0 && images.every((image) => image.naturalWidth > 0))).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: resolve(artifacts, `${media}-${width}-appearance.png`) });
      const optimize = editor.getByRole('button', { name: '优化提示词' });
      await expect(optimize).toBeDisabled();
      await expect(optimize).toHaveCSS('opacity', '0.55');
      await prompt.fill('柔和自然光下展示商品。');
      await expect(optimize).toBeEnabled();
      await expect(optimize).toHaveCSS('color', 'rgb(196, 196, 196)');
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px ${media}: quick composer appearance passed`);
      continue;
    }
    if (width === 1280) {
      const avatar = page.locator('.work-profile .work-avatar');
      await expect(avatar).toBeVisible();
      await expect(avatar).toHaveCSS('background-color', 'rgb(169, 155, 255)');
      await expect(avatar).toHaveCSS('color', 'rgb(18, 18, 18)');
    }
    async function verifyCountGrid() {
      const image = media === 'image';
      const countLabel = image ? '生成张数' : '生成条数';
      const trigger = editor.getByRole('button', { name: image ? /^画面规格/ : /^生成条数/ });
      await trigger.click();
      const options = editor.getByRole('group', { name: countLabel });
      if (image) {
        const settings = editor.getByRole('group', { name: '画面规格', exact: true });
        await expect(settings.getByRole('group', { name: '画面比例' })).toBeVisible();
        await expect(settings.getByRole('group', { name: countLabel })).toBeVisible();
        await expect(editor.getByRole('button', { name: /^生成张数/ })).toHaveCount(0);
      }
      await expect(options).toBeInViewport({ ratio: 1 });
      const buttons = options.getByRole('button');
      const columns = image ? 2 : 3;
      await expect(buttons).toHaveText(image
        ? ['1 张', '2 张', '4 张', '6 张']
        : ['1 条', '2 条', '3 条', '4 条', '5 条', '6 条']);
      const boxes = await Promise.all((await buttons.all()).map((option) => option.boundingBox()));
      expect(boxes.slice(0, columns).map((box) => box.y)).toEqual(Array(columns).fill(boxes[0].y));
      expect(boxes.slice(columns).map((box) => box.y)).toEqual(Array(columns).fill(boxes[columns].y));
      expect(boxes[columns].y).toBeGreaterThan(boxes[0].y);
      await page.screenshot({ path: resolve(artifacts, `${media}-${width}-count.png`) });
      const label = image ? '2 张' : '2 条';
      await options.getByRole('button', { name: label, exact: true }).click();
      if (image) {
        await expect(options.getByRole('button', { name: label, pressed: true })).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      }
      if (image) await expect(trigger).toHaveAccessibleName(/ · 2 张$/);
      else await expect(trigger).toHaveText(label);
    }
    if (countsOnly) {
      await verifyCountGrid();
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px ${media}: count grid passed`);
      continue;
    }
    if (media === 'image') {
      const taskTrigger = page.getByRole('button', { name: /切换任务，当前/ });
      const taskMenu = page.locator('.studio-task-menu');
      await taskTrigger.click();
      await expect(taskMenu).toBeInViewport({ ratio: 1 });
      await expect.poll(async () => {
        const triggerBox = await taskTrigger.boundingBox();
        const menuBox = await taskMenu.boundingBox();
        return Math.max(Math.abs(triggerBox.width - menuBox.width), Math.abs(triggerBox.x - menuBox.x));
      }).toBeLessThanOrEqual(1);
      if (width !== 1600) {
        const option = taskMenu.getByText(longTask, { exact: true });
        await expect(option).toHaveAttribute('title', longTask);
        await expect(option).toHaveCSS('text-overflow', 'ellipsis');
        expect(await option.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(taskMenu).toBeHidden();
    }
    const model = editor.getByRole('button', { name: /生成模型/ });
    async function verifyModelMenu() {
      await page.mouse.move(0, 0);
      await expect.poll(() => model.evaluate((button) =>
        [button, ...button.querySelectorAll('*')].map((element) => getComputedStyle(element).color),
      )).not.toContain('rgb(169, 155, 255)');
      await model.click();
      const menu = editor.getByRole('group', { name: '生成模型' });
      await expect(model).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(menu.getByRole('button', { pressed: true })).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(menu.getByRole('button', { pressed: true })).toHaveCSS('background-color', 'rgb(36, 36, 36)');
      await expect(menu).toBeInViewport({ ratio: 1 });
      await expect(menu).toHaveCSS('width', '160px');
      await expect(menu).toHaveAttribute('data-above', 'false');
      if (media === 'video') {
        await menu.getByRole('button', { name: 'Seedance 2.5', exact: true }).click();
        await expect(model).toHaveText('Seedance 2.5');
      } else {
        const selected = menu.getByRole('button', { name: 'Seedream 5.5', exact: true, pressed: true });
        const gpt = menu.getByRole('button', { name: 'GPT Image 2', exact: true });
        await expect(selected).toHaveCSS('height', '36px');
        await expect(selected).toHaveCSS('border-top-width', '0px');
        if (width === 1280) await page.screenshot({ path: resolve(artifacts, 'image-models.png') });
        await selected.press('ArrowDown');
        await expect(gpt).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(model).toHaveText('GPT Image 2');
      }
      await expect(menu).toHaveCount(0);
      await expect(model).toBeFocused();
      if (media === 'image') {
        await model.click();
        await menu.getByRole('button', { name: 'Seedream 5.5', exact: true }).click();
      }
    }
    if (modelsOnly) {
      await verifyModelMenu();
      await page.close();
      console.log(`${width}px ${media}: quick model menu passed`);
      continue;
    }
    const mentions = editor.getByRole('listbox', { name: '已添加图片' });
    const inline = prompt.locator('[data-prompt-reference]');
    const attachment = editor.getByRole('button', { name: '参考素材' });
    const materialMenu = page.getByRole('menu', { name: '添加素材' });
    const photoPicker = page.getByRole('dialog', { name: '选择商品实拍' });
    const thumbnails = editor.getByRole('list', { name: '本次生成素材' });
    async function uploadFrom(button, photo) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
      await chooser.setFiles(photo);
    }
    async function uploadLocal(photo) {
      await attachment.click();
      await uploadFrom(materialMenu.getByRole('menuitem', { name: '本地上传' }), photo);
    }
    if (mentionsOnly) {
      await uploadLocal(fixturePhoto);
      await expect(thumbnails.locator('img')).toHaveCount(1);
      await uploadLocal(resolve(fixtureAssets, secondReference.label));
      await expect(thumbnails.locator('img')).toHaveCount(2);
      await prompt.fill('保持参考图中商品的原有材质。');
      await prompt.press('End');
      await prompt.press('Shift+Enter');
      await page.keyboard.insertText('商品构图与光影参考');
      await page.keyboard.insertText('@');
      await expect(mentions.getByRole('option')).toHaveCount(2);
      const marker = await prompt.evaluate((field) => {
        const { focusNode, focusOffset } = document.getSelection();
        const range = field.ownerDocument.createRange();
        range.setStart(focusNode, focusOffset - 1);
        range.setEnd(focusNode, focusOffset);
        const { left, top, bottom } = range.getBoundingClientRect();
        return { left, top, bottom };
      });
      const menu = editor.locator('.canvas-mention-popup');
      await expect(menu).toBeInViewport({ ratio: 1 });
      const box = await menu.boundingBox();
      expect(Math.abs(box.x - marker.left)).toBeLessThan(3);
      const field = await prompt.boundingBox();
      const fitsBelow = marker.bottom + 6 + box.height <= field.y + field.height;
      const gap = fitsBelow ? box.y - marker.bottom : marker.top - box.y - box.height;
      expect(gap).toBeGreaterThanOrEqual(3);
      expect(gap).toBeLessThan(12);
      expect(box.width).toBeLessThanOrEqual(184);
      await composer.screenshot({ path: resolve(artifacts, `quick-mention-menu-${media}-${width}.png`),
        animations: 'disabled' });
      const viewport = page.viewportSize();
      await page.setViewportSize({ width, height: Math.ceil(marker.bottom + 18) });
      await expect(menu).toBeInViewport({ ratio: 1 });
      await expect.poll(async () => {
        const resized = await menu.boundingBox();
        return marker.top - resized.y - resized.height;
      }).toBeGreaterThanOrEqual(3);
      await page.setViewportSize(viewport);
      await prompt.press('ArrowDown');
      await expect(mentions.getByRole('option', { name: '图片 2' })).toHaveAttribute('aria-selected', 'true');
      await prompt.press('Enter');
      await expect(inline).toHaveAttribute('data-prompt-reference', secondReference.id);
      await expect(mentions).toHaveCount(0);
      await expect.poll(() => inline.locator('img').evaluate((item) => item.naturalWidth)).toBeGreaterThan(0);
      await composer.screenshot({ path: resolve(artifacts, `quick-mention-selected-${media}-${width}.png`),
        animations: 'disabled' });
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px ${media}: quick mention menu passed`);
      continue;
    }
    const frame = await composer.boundingBox();
    const input = await prompt.boundingBox();
    const fourLineHeight = await prompt.evaluate((field) => {
      const style = getComputedStyle(field);
      return 4 * parseFloat(style.lineHeight) +
        parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    });
    expect(input.height).toBeCloseTo(fourLineHeight);
    const longPrompt = '测试提示词滚动。'.repeat(70);
    await prompt.fill(longPrompt);
    await expect(prompt).toHaveText(longPrompt);
    await expect.poll(() => prompt.evaluate((field) => {
      field.scrollTop = field.scrollHeight;
      return field.scrollTop;
    })).toBeGreaterThan(0);
    expect((await prompt.boundingBox()).height).toBe(input.height);
    expect((await composer.boundingBox()).height).toBe(frame.height);
    await prompt.fill('');
    if (promptOnly && media === 'video') {
      await uploadLocal(fixturePhoto);
      await expect(thumbnails.getByRole('img', { name: '图片 1' })).toBeVisible();
      await expect(inline).toHaveCount(0);
      await prompt.fill('镜头环绕@');
      await mentions.getByRole('option', { name: '图片 1' }).click();
      await expect(inline.locator('img')).toBeVisible();
      await editor.getByRole('button', { name: '生成视频', exact: true }).click();
      await expect(page.getByRole('button', { name: '取消排队' })).toBeVisible();
      expect(draft.prompt).toBe(`镜头环绕[[ref:${reference.id}]]`);
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px ${media}: quick prompt passed`);
      continue;
    }
    const cards = results.getByRole('article');
    await expect(cards).toHaveCount(4);
    await expect(results.getByRole('button', { name: /筛选$/ })).toHaveCount(0);
    const status = results.locator(':scope > header').getByRole('combobox', { name: '审核状态' });
    await expect(status).toBeVisible();
    await expect(status).toHaveValue('');
    const purposeSelect = page.getByRole('combobox', { name: '创作商品与用途' });
    await expect(purposeSelect).toHaveCSS('height', '36px');
    await expect(purposeSelect).toHaveCSS('appearance', 'base-select');
    await purposeSelect.click();
    await expect.poll(() => purposeSelect.evaluate((field) => field.matches(':open'))).toBe(true);
    await expect(purposeSelect).toHaveCSS('border-top-color', 'rgb(49, 49, 49)');
    await expect(purposeSelect).toHaveCSS('outline-style', 'none');
    await page.screenshot({ path: resolve(artifacts, `purpose-open-${width}-${media}.png`) });
    await page.keyboard.press('Escape');
    await expect(status).toHaveCSS('height', '36px');
    if (!materialsOnly && !promptOnly) {
      const tabsBox = await results.locator('.studio-tabs').boundingBox();
      const statusBox = await status.boundingBox();
      if (width <= 350) {
        expect(statusBox.y + statusBox.height).toBeLessThanOrEqual(tabsBox.y);
      } else {
        expect(statusBox.y).toBeLessThan(tabsBox.y + tabsBox.height);
      }
    }
    const firstCardTop = await cards.first().evaluate((card) => card.offsetTop);
    await status.click();
    await expect.poll(() => status.evaluate((field) => field.matches(':open'))).toBe(true);
    expect(await cards.first().evaluate((card) => card.offsetTop)).toBe(firstCardTop);
    await page.keyboard.press('Escape');
    await checkSelectStyle(status, `select-review-${width}-${media}.png`);
    await page.keyboard.press('Space');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await expect(status).toHaveValue('rejected');
    await expect(cards).toHaveCount(0);
    await status.selectOption('');
    await expect(cards).toHaveCount(4);
    const boxes = await Promise.all((await cards.all()).map((card) => card.boundingBox()));
    if (width >= 1280) {
      expect(boxes.every((box) => box.y === boxes[0].y && box.width >= 230)).toBe(true);
    } else {
      expect(boxes[0].y).toBe(boxes[1].y);
      expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
      expect(boxes[2].y).toBe(boxes[3].y);
    }
    await expect.poll(() => results.locator('.studio-art img')
      .evaluateAll((images) => images.every((image) => image.naturalWidth > 0))).toBe(true);
    const tile = await attachment.boundingBox();
    const currentInput = await prompt.boundingBox();
    expect(tile.x).toBeCloseTo(currentInput.x);
    expect(tile.y).toBeGreaterThanOrEqual(currentInput.y + currentInput.height);
    const submitBox = await editor.getByRole('button', {
      name: media === 'video' ? '生成视频' : '生成图片', exact: true,
    }).boundingBox();
    expect(tile.y + tile.height / 2).toBeCloseTo(submitBox.y + submitBox.height / 2);
    const toolbar = editor.locator('.studio-toolbar');
    await expect(toolbar).toHaveCSS('border-top-width', '0px');
    await expect(toolbar).toHaveCSS('column-gap', '4px');
    await expect(editor.getByRole('button', { name: '更多创作操作' })).toHaveCount(0);
    const optimize = toolbar.getByRole('button', { name: '优化提示词', exact: true });
    const creationSettings = toolbar.getByRole('button', { name: '创作设置', exact: true });
    await expect(optimize).toBeVisible();
    await expect(optimize).toBeDisabled();
    await expect(creationSettings).toHaveCount(0);
    await page.screenshot({ path: resolve(artifacts, `${media}-${width}-composer.png`) });
    const specs = editor.getByRole('button', { name: /画面规格/ });
    await verifyModelMenu();
    if (media === 'video') {
      await editor.getByRole('button', { name: /视频时长/ }).click();
      await editor.getByRole('button', { name: '10 秒', exact: true }).click();
    }
    await specs.click();
    const dimensions = editor.getByRole('group', { name: '画面规格', exact: true });
    await dimensions.getByRole('button', { name: '9:16', exact: true }).click();
    if (media === 'image') {
      await expect(specs).toHaveText('9:16 · 2K · 1 张');
      await expect(dimensions.getByText('1440 × 2560')).toBeVisible();
    } else {
      await dimensions.getByRole('button', { name: '1080p', exact: true }).click();
      await expect(specs).toHaveText('9:16 · 1080p');
    }
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(dimensions).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: resolve(artifacts, `${media}-${width}-specs.png`) });
    await page.keyboard.press('Escape');
    await expect(dimensions).toHaveCount(0);
    await expect(specs).toBeFocused();
    if (!materialsOnly) await verifyCountGrid();
    expect(writes).toEqual([]);
    await specs.click();
    await prompt.click();
    await expect(dimensions).toHaveCount(0);
    await expect(prompt).toHaveCSS('outline-style', 'none');
    await expect(composer).toHaveCSS('border-top-color', 'rgb(255, 255, 255)');
    await prompt.fill('@');
    await expect(editor.getByText('没有匹配的图片')).toBeVisible();
    await prompt.press('Escape');
    await expect(mentions).toHaveCount(0);
    await prompt.fill(originalPrompt);
    if (width === 1280) {
      await prompt.blur();
      await page.screenshot({ path: resolve(artifacts, 'image-1280-prompt.png') });
    }

    if (media === 'image') {
      await optimize.click();
      await expect(prompt).toHaveText(optimizedPrompt);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      expect(draft.prompt).toBe(optimizedPrompt);
      expect(writes).toEqual([
        ...(width === 1600 ? ['POST /tasks/t/creations'] : []),
        'PATCH /creations/d',
        'POST /creations/d/assistances',
        'POST /assistances/assist/apply',
      ]);

      await attachment.click();
      await expect(materialMenu.getByRole('menuitem')).toHaveText([
        '选择商品实拍', '本地上传', '资产库',
      ]);
      await expect(materialMenu).toBeInViewport({ ratio: 1 });
      await expect(page.locator('.studio-material-menu').filter({ visible: true })).toHaveCSS('opacity', '1');
      await page.screenshot({ path: resolve(artifacts, `material-menu-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(materialMenu).toBeHidden();
      await expect(attachment).toBeFocused();
      await attachment.click();
      await materialMenu.getByRole('menuitem', { name: '资产库' }).click();
      const history = page.getByRole('dialog', { name: '资产库' });
      await expect(history).toBeInViewport({ ratio: 1 });
      await expect(history.getByRole('button', { name: '历史生成' })).toHaveAttribute('aria-pressed', 'true');
      await history.getByRole('button', { name: /帆布鞋 · 方案 1/ }).click();
      await page.screenshot({ path: resolve(artifacts, `asset-library-${width}.png`), animations: 'disabled' });
      await expect(history.getByRole('button', { name: '添加为参考' })).toBeEnabled();
      await history.getByRole('button', { name: '添加为参考' }).click();
      await expect(history).toBeHidden();
      await expect(thumbnails.locator('img')).toHaveCount(1);
      await expect(prompt).toHaveText(optimizedPrompt);
      await attachment.click();
      await materialMenu.getByRole('menuitem', { name: '资产库' }).click();
      await history.getByRole('button', { name: /帆布鞋 · 方案 1/ }).click();
      await expect(history.getByRole('button', { name: '已添加' })).toBeDisabled();
      await page.keyboard.press('Escape');
      await thumbnails.getByRole('button', { name: '移除图片 1' }).click();
      await expect(thumbnails).toHaveCount(0);
      await attachment.click();
      await materialMenu.getByRole('menuitem', { name: '资产库' }).click();
      await history.getByRole('button', { name: '我上传的' }).click();
      await history.getByRole('button', { name: '上传参考.jpg', exact: true }).click();
      await history.getByRole('button', { name: '添加为参考' }).click();
      await expect(history).toBeHidden();
      await expect(thumbnails.locator('img')).toHaveCount(1);
      await expect(prompt).toHaveText(optimizedPrompt);
      await thumbnails.getByRole('button', { name: '移除图片 1' }).click();
      await expect(thumbnails).toHaveCount(0);
      if (photos.length) {
        await attachment.click();
        await materialMenu.getByRole('menuitem', { name: '选择商品实拍' }).click();
        await expect(photoPicker.getByText(product.sku, { exact: false })).toBeVisible();
        await expect(page.locator('.studio-material-menu').filter({ visible: true })).toHaveCount(0);
        await expect(photoPicker.getByRole('button', { name: '添加实拍' })).toBeDisabled();
        await photoPicker.getByRole('button', { name: '实拍 1', exact: true }).click();
        await photoPicker.getByRole('button', { name: '实拍 2', exact: true }).click();
        await page.screenshot({ path: resolve(artifacts, `sku-photo-picker-${width}.png`) });
        await photoPicker.getByRole('button', { name: '添加 2 张' }).click();
        await expect(photoPicker).toHaveCount(0);
        await expect(thumbnails.locator('img')).toHaveCount(2);
        await prompt.fill('展示@');
        await mentions.getByRole('option', { name: '图片 2' }).click();
        await expect(inline).toHaveAttribute('data-prompt-reference', photos[1].id);
        await expect.poll(() => inline.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
        await attachment.click();
        await materialMenu.getByRole('menuitem', { name: '选择商品实拍' }).click();
        await expect(photoPicker.getByRole('button', { name: '实拍 1 · 已添加' })).toBeDisabled();
        await expect(photoPicker.getByRole('button', { name: '实拍 2 · 已添加' })).toBeDisabled();
        await photoPicker.getByRole('button', { name: '取消' }).click();
        for (const remaining of [1, 0]) {
          await thumbnails.getByRole('button', { name: '移除图片 1' }).click();
          await expect(thumbnails.locator('img')).toHaveCount(remaining);
        }
      }
      await prompt.fill(optimizedPrompt);
      if (width === 320) {
        await attachment.click();
        await materialMenu.getByRole('menuitem', { name: '选择商品实拍' }).click();
        await expect(photoPicker.getByText('当前商品暂无实拍。')).toBeVisible();
        await uploadFrom(photoPicker.getByRole('button', { name: '本地上传' }), fixturePhoto);
        await expect(photoPicker).toHaveCount(0);
      } else {
        await uploadLocal(fixturePhoto);
      }
      await expect(thumbnails.locator('img')).toHaveCount(1);
      await uploadLocal(resolve(fixtureAssets, secondReference.label));
      await expect(thumbnails).toHaveText('');
      await expect(thumbnails.locator('img')).toHaveCount(2);
      await expect(prompt).toHaveText(optimizedPrompt);
      const thumbnail = thumbnails.locator('li').first();
      await expect(prompt.getByRole('list', { name: '本次生成素材' })).toHaveCount(0);
      await expect(inline).toHaveCount(0);
      const thumbBox = await thumbnail.boundingBox();
      const firstText = await prompt.evaluate((field, text) => {
        const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (walker.currentNode.textContent.startsWith(text)) {
            const range = document.createRange();
            range.setStart(walker.currentNode, 0);
            range.setEnd(walker.currentNode, 1);
            const { x, y, height } = range.getBoundingClientRect();
            return { x, y, height };
          }
        }
      }, optimizedPrompt);
      expect(firstText.y).toBeGreaterThan(thumbBox.y + thumbBox.height);
      await expect(page.locator('.studio-material-menu').filter({ visible: true })).toHaveCount(0);
      await composer.screenshot({ path: resolve(artifacts, `quick-materials-above-prompt-${width}.png`),
        animations: 'disabled' });
      await thumbnail.hover();
      const hoverPreview = page.locator(`.studio-material-preview img[src$="/${reference.id}/preview"]`);
      await expect(hoverPreview).toBeVisible();
      await expect(hoverPreview).toBeInViewport({ ratio: 1 });
      await expect.poll(() => hoverPreview.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await expect.poll(async () => (await hoverPreview.boundingBox())?.width ?? 0)
        .toBeGreaterThan(thumbBox.width);
      await page.screenshot({ path: resolve(artifacts, `material-preview-${width}.png`), animations: 'disabled' });
      await prompt.hover();
      await expect(hoverPreview).toBeHidden();
      expect(writes.some((path) => path.endsWith('/facts'))).toBe(false);
      const casePrompt = '保留当前草稿的手写提示词。';
      await prompt.fill(casePrompt);
      await expect(editor.locator('.studio-shortcuts button[aria-pressed]')).toHaveCount(3);
      const featured = editor.getByRole('button', { name: '精选案例' });
      await featured.click();
      const inspiration = page.getByRole('dialog', { name: '精选案例' });
      await expect(inspiration.getByRole('region', { name: '案例列表' })).toBeVisible();
      await inspiration.getByRole('button', { name: /柔和侧光构图/ }).click();
      const addCase = inspiration.getByRole('button', { name: '添加为参考' });
      await expect(addCase).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `case-picker-${width}.png`) });
      await addCase.click();
      await expect(inspiration.getByRole('button', { name: '已添加为参考' })).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(inspiration).toBeHidden();
      await expect(thumbnails.locator('img')).toHaveCount(3);
      await expect(prompt).toHaveText(casePrompt);
      await thumbnails.getByRole('button', { name: '移除图片 3' }).click();
      await expect(thumbnails.locator('img')).toHaveCount(2);
      await featured.click();
      await page.keyboard.press('Escape');
      await expect(featured).toBeFocused();
      await expect.poll(() => thumbnails.locator('img')
        .evaluateAll((images) => images.every((image) => image.naturalWidth > 0))).toBe(true);
      if (materialsOnly) {
        expect(errors).toEqual([]);
        await page.close();
        console.log(`${width}px: quick materials passed`);
        continue;
      }
      await prompt.fill('以@');
      await expect(mentions.getByRole('option')).toHaveCount(2);
      await expect(mentions).not.toContainText('.jpg');
      await expect(mentions).toBeInViewport({ ratio: 1 });
      await page.screenshot({ path: resolve(artifacts, `mentions-${width}.png`) });
      await prompt.press('ArrowDown');
      await prompt.press('Enter');
      await expect(inline).toHaveAttribute('data-prompt-reference', secondReference.id);
      await expect.poll(() => inline.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await page.keyboard.insertText('@');
      await mentions.getByRole('option', { name: '图片 1' }).click();
      await expect(inline).toHaveCount(2);
      await prompt.press('Backspace');
      await expect(inline).toHaveCount(1);
      await expect(inline).toHaveAttribute('data-prompt-reference', secondReference.id);
      await page.keyboard.insertText('＠');
      await mentions.getByRole('option', { name: '图片 1' }).click();
      await expect(inline.last()).toHaveAttribute('data-prompt-reference', reference.id);
      await thumbnails.getByRole('button', { name: '移除图片 1' }).click();
      await expect(inline).toHaveCount(1);
      await expect(inline).toHaveAttribute('data-prompt-reference', secondReference.id);
      await expect(prompt).toHaveText('以图片 1');
      await prompt.fill(`${imagePrompt}@`);
      await mentions.getByRole('option', { name: '图片 1' }).click();
      await expect(inline).toHaveAttribute('data-prompt-reference', secondReference.id);
      await expect(mentions).toHaveCount(0);
      await expect.poll(() => inline.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await composer.screenshot({ path: resolve(artifacts, `quick-materials-with-reference-${width}.png`),
        animations: 'disabled' });
      await page.screenshot({ path: resolve(artifacts, `inline-reference-${width}.png`) });
    } else {
      await uploadLocal(fixturePhoto);
      await expect(thumbnails.locator('img')).toHaveCount(1);
      await prompt.fill('镜头环绕@');
      await mentions.getByRole('option', { name: '图片 1' }).click();
      await expect(inline.locator('img')).toBeVisible();
      await expect(editor.getByRole('button', { name: /成片分镜|已确认分镜/ })).toHaveCount(0);
    }

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await editor.getByRole('button', { name: media === 'image' ? '生成图片' : '生成视频', exact: true }).click();
    await expect(page.getByRole('button', { name: '取消排队' })).toBeVisible();
    expect(writes.filter((item) => /^PATCH |\/executions$/.test(item)).slice(-2))
      .toEqual(['PATCH /creations/d', 'POST /creations/d/executions']);
    if (media === 'image') {
      expect(draft.parameters).toMatchObject({ ratio: '9:16', resolution: '2K', count: 2 });
      expect(draft.prompt).toBe(`${imagePrompt}[[ref:${secondReference.id}]]`);
      await page.reload();
      await openTask();
      await expect(prompt.locator('[data-prompt-reference] img')).toBeVisible();
    } else {
      expect(draft.video_parameters).toEqual({
        model: 'seedance-2.5', ratio: '9:16', resolution: '1080p', duration: 10, count: 2,
      });
      expect(draft.prompt).toBe(`镜头环绕[[ref:${reference.id}]]`);
    }
    if (promptOnly) {
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px ${media}: quick prompt passed`);
      continue;
    }
    const nav = async (name) => {
      const openNav = page.getByRole('button', { name: '打开工作区导航' });
      if (await openNav.isVisible()) await openNav.click();
      await page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name, exact: true }).click();
    };
    await nav('全部任务');
    const taskSearch = page.getByRole('searchbox', { name: '搜索任务、商品或 SKU' });
    await taskSearch.click();
    await expect(taskSearch).toBeFocused();
    await expect(taskSearch).toHaveCSS('outline-width', '1px');
    await expect(taskSearch).toHaveCSS('outline-offset', '-1px');
    await page.screenshot({ path: resolve(artifacts, `task-search-${width}-${media}.png`) });
    await page.keyboard.press('Tab');
    const searchButton = page.getByRole('button', { name: '搜索', exact: true });
    await expect(searchButton).toBeFocused();
    await expect(searchButton).toHaveCSS('outline-style', 'solid');
    await expect(searchButton).toHaveCSS('outline-offset', '-2px');
    await nav('案例灵感');
    await expect(page.getByRole('region', { name: '案例列表' }).getByRole('combobox')).toHaveCount(0);
    const caseCards = page.locator('.resource-card');
    await expect(caseCards).toHaveCount(1);
    await page.getByRole('group', { name: '案例媒体' }).getByRole('button', { name: '视频' }).click();
    await expect(caseCards).toHaveCount(0);
    if (media === 'image' && (width === 1280 || width === 390)) {
      await page.getByRole('button', { name: '新增案例' }).click();
      const dialog = page.getByRole('dialog', { name: '新增案例' });
      const formCategory = dialog.getByRole('combobox', { name: '案例品类' });
      await checkSelectStyle(formCategory, `select-case-dialog-${width}.png`);
      await formCategory.click();
      await formCategory.getByRole('option', { name: '美妆个护' }).click();
      expect(await formCategory.evaluate((field) => new FormData(field.form).get('category'))).toBe('beauty');
      await dialog.getByRole('button', { name: '取消' }).click();
      await nav('商品资料');
      await page.getByRole('button', { name: '添加商品' }).click();
      const productDialog = page.getByRole('dialog', { name: '添加新商品' });
      await checkSelectStyle(productDialog.getByRole('combobox', { name: '商品品类' }),
        `select-product-${width}.png`);
      await productDialog.getByRole('button', { name: '关闭', exact: true }).click();
      await nav('公司管理');
      await checkSelectStyle(page.getByRole('combobox', { name: '模板状态' }),
        `select-template-${width}.png`);
      await nav('资产与交付');
      await page.getByRole('button', { name: '公司素材', exact: true }).click();
      await checkSelectStyle(page.getByRole('combobox', { name: '素材类型' }),
        `select-library-${width}.png`);
      await nav('批量制作');
      await page.getByRole('button', { name: /^公共设置/ }).click();
      const batchSize = page.getByRole('combobox', { name: '比例 / 清晰度' });
      await checkSelectStyle(batchSize, `select-batch-${width}.png`);
      await page.keyboard.press('Escape');
      await expect(batchSize).toHaveCount(0);
      await nav('画布');
      await expect(page.locator('.canvas-sku-label')).toBeVisible();
      await expect(page.getByRole('button', { name: /画布 SKU/ })).toHaveCount(0);
      await page.screenshot({ path: resolve(artifacts, `select-canvas-${width}.png`) });
    }
    expect(errors).toEqual([]);
    await page.close();
    console.log(`${width}px ${media}: quick composer passed`);
  }
} finally {
  await browser.close();
  downloadServer?.close();
}
