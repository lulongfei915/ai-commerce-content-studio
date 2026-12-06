/* global Buffer, console, document, localStorage, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const batchEditingOnly = process.argv.includes('--batch-editing-only');
const batchComposerOnly = process.argv.includes('--batch-composer-only');
const batchPublicOnly = process.argv.includes('--batch-public-only');
const feedbackOnly = process.argv.includes('--feedback-only');
const taskWorksOnly = process.argv.includes('--task-works-only');
const output = resolve(import.meta.dirname, '../../../output/playwright/workspace-styles');
const photo = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-white.jpg');
const portrait = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-pair.jpg');
const firstCup = resolve(import.meta.dirname, '../../../prototype/ui-refresh/cup-01.jpg');
const secondCup = resolve(import.meta.dirname, '../../../prototype/ui-refresh/cup-02.jpg');
const uploadName = '微信图片_20261129175037_251_60_reference.jpg';
const product = {
  id: 'product', sku: feedbackOnly ? 'SHOE-01' : 'CUP-01', name: feedbackOnly ? '轻行运动鞋' : '咖啡杯',
  category: 'apparel', version: 1,
  facts: {}, photos: [{ file_id: 'available', version: 1 }, { file_id: 'detail-photo', version: 1 }],
};
const task = {
  id: 'task', name: `${product.name}制作`, version: 1, status: 'draft', products: [product],
  positions: [
    { id: 'position', product_id: product.id, purpose: 'main', status: 'unfilled' },
    { id: 'video-position', product_id: product.id, purpose: 'video', status: 'unfilled' },
  ],
};
const parameters = { model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 };

await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const width of [1280, 390, 320]) {
    const hasTouch = width < 700;
    const height = batchPublicOnly ? 568 : 800;
    const page = await browser.newPage({ viewport: { width, height }, hasTouch });
    const errors = [];
    const sources = [];
    let showTaskResults = false;
    const drafts = ['first', 'second'].map((id, index) => ({
      id, task_id: task.id, product_id: product.id, entry: 'batch', purpose: 'main',
      batch_position_id: 'position', version: 1, references: [], prompt: index ? '展示商品细节' : '',
      parameters: index ? { ...parameters, ratio: '16:9', count: 2 } : parameters,
      batch_overrides: index ? ['prompt', 'count', 'ratio', 'resolution'] : [],
    }));
    if (batchPublicOnly) {
      drafts[0].references = Array.from({ length: 12 }, (_, index) => ({ file_id: `reference-${index}` }));
      drafts.push(...Array.from({ length: 16 }, (_, index) => ({
        ...drafts[1], id: `extra-${index}`, prompt: `补充画面 ${index + 1}`,
      })));
    }
    const publicConfigs = {
      image: { ...parameters, prompt: '', version: 0 },
      video: { count: 1, prompt: '', version: 0 },
    };
    let videoDraft = {
      ...drafts[1], id: 'video', purpose: 'video', batch_position_id: 'video-position', prompt: '展示商品全貌',
      video_parameters: { model: 'seedance-2.0', ratio: '16:9', resolution: '720p', duration: 5, count: 1 },
    };
    const result = {
      task_id: task.id, asset_id: 'asset', version_id: 'v1', label: '70432f62-cd69-43bf-933e-701384cd610d.png',
      product_id: product.id, creation_id: 'first', execution_id: 'job', purpose: 'main',
      media: 'image', status: 'pending_review', version: 1, file_version: 1, previewable: true,
    };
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
        if (path === '/cases' && new URL(route.request().url()).searchParams.get('media') === 'image') {
          return json({ items: [{
            id: 'case', name: '自然光案例', media: 'image', category: 'apparel',
            source: '公司素材', usage_scope: '允许商用', usage_purposes: ['main'], file_version: 1,
          }], next_cursor: null });
        }
        return json({ items: path === '/tasks' ? [task] : [], next_cursor: null });
      }
      if (path === '/tasks/task') return json(task);
      if (batchPublicOnly && /^\/tasks\/task\/batches\/(image|video)$/.test(path)) {
        const media = path.split('/').at(-1);
        const current = publicConfigs[media];
        if (route.request().method() === 'PUT') {
          const { expected_version, ...edits } = route.request().postDataJSON();
          expect(expected_version).toEqual(current.version);
          publicConfigs[media] = { ...current, ...edits, version: current.version + 1 };
        }
        return json(publicConfigs[media]);
      }
      if (path === '/tasks/task/batches/image') return json({ ...parameters, prompt: '', version: 0 });
      if (path === '/tasks/task/batches/image/executions' && route.request().method() === 'POST') {
        return route.fulfill({ status: 422, json: { detail: {
          code: 'prompt_required', field: 'prompt', item_id: 'first',
        } } });
      }
      if (feedbackOnly && path === '/tasks/task/batches/image/executions') return json([{
        item_id: 'first', execution: { id: 'job', media: 'image', submitted_by: 'operator',
          outputs: [{ id: 'v1', status: 'pending_review' }] },
      }]);
      if (feedbackOnly && path === '/tasks/task/results') return json([result]);
      if (feedbackOnly && path === '/assets/v1') return json(result);
      if (batchEditingOnly && path === '/tasks/task/creations') {
        return json(new URL(route.request().url()).searchParams.get('entry') === 'batch' ? drafts : []);
      }
      if (path === '/tasks/task/batches/image/items/second/restore') {
        expect(route.request().postDataJSON()).toEqual({ expected_version: 1, field: 'parameters' });
        drafts[1] = { ...drafts[1], parameters, version: 2, batch_overrides: ['prompt'] };
        return json(drafts[1]);
      }
      if (path === '/creations/second/readiness') return json({ issues: [] });
      if (path === '/tasks/task/creations') return json([...drafts, videoDraft]);
      if (path === '/templates') return json({ items: [{
        id: 'template', published_version: 1,
        content: { name: '商品棚拍', purpose: 'main', prompt: '柔和侧光', parameters },
      }], next_cursor: null });
      if (path === '/prompt-cards') return json([
        { id: 'card', title: '自然质感', prompt: '保留商品的自然质感。', media: 'image' },
      ]);
      if (path === '/creation-capabilities') {
        const size = { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 };
        return json({
          max_outputs: 6, sizes: [size],
          models: [
            { provider: 'ark', model: parameters.model, label: 'Seedream 5.5', sizes: [size], qualities: [] },
            { provider: 'gpt-image', model: 'gpt-image-2', label: 'gpt-image-2', sizes: [size], qualities: ['low'], default_quality: 'low' },
          ],
        });
      }
      if (path === '/creations/first' && route.request().method() === 'PATCH') {
        const { prompt, parameters: nextParameters } = route.request().postDataJSON();
        drafts[0] = { ...drafts[0], prompt, parameters: nextParameters, version: drafts[0].version + 1 };
        return json(drafts[0]);
      }
      if (path === '/creations/first/template') {
        const input = route.request().postDataJSON();
        expect(input).toMatchObject({ template_id: 'template', template_version: 1 });
        drafts[0] = {
          ...drafts[0], version: drafts[0].version + 1, template_id: 'template', template_version: 1,
          prompt: input.prompt_action === 'replace' ? '柔和侧光' : drafts[0].prompt,
          parameters,
        };
        return json(drafts[0]);
      }
      if (path === '/tasks/task/results' && showTaskResults) {
        const approved = {
          ...result, label: '70432f62-cd69-43bf-933e-701384cd610d.png', creation_id: 'old-draft',
          file_id: 'approved-file', status: 'approved', version: 2, file_version: 3, referenceable: true,
        };
        const pending = {
          ...approved, version_id: 'pending', file_id: 'pending-file', status: 'pending_review',
          label: '拿铁色场景图.jpg', display_name: '拿铁色场景图', purpose: 'detail', referenceable: false,
        };
        return json([
          approved, pending,
          ...Array.from({ length: 6 }, (_, index) => ({
            ...pending, version_id: `work-${index}`, file_id: `file-${index}`, display_name: `备选构图 ${index + 1}`,
            status: 'candidate',
          })),
          { ...approved, version_id: 'other-sku', product_id: 'bag', sku: 'BAG-02', display_name: '帆布袋陈列' },
        ]);
      }
      if (path === '/creations/first/readiness') return json({
        issues: drafts[0].prompt.trim() ? [] : [{ field: 'prompt', code: 'prompt_required' }],
      });
      if (path.endsWith('/preview')) {
        return route.fulfill({
          path: path.includes('/results/pending/') ? secondCup
            : showTaskResults && path.includes('/results/') ? firstCup
            : feedbackOnly && path.includes('/photos/detail-photo/') ? portrait : photo,
          contentType: 'image/jpeg',
        });
      }
      if (path === '/files/uploads') return json({ id: 'upload', upload_path: '/api/v1/test-upload' });
      if (path === '/test-upload') return route.fulfill({ status: 204 });
      if (path === '/files/upload/complete') return json({ id: 'upload' });
      if (path === '/creations/video/references') {
        const input = route.request().postDataJSON();
        expect(input).toMatchObject({ source_id: 'upload', expected_version: videoDraft.version });
        videoDraft = { ...videoDraft, version: videoDraft.version + 1, references: [{
          ...input, id: 'upload', origin: 'independent', file_id: 'upload', file_version: 1,
          media: 'image', label: uploadName,
        }] };
        return json(videoDraft);
      }
      if (path === '/creations/video/references/upload') {
        const { usage, expected_version } = route.request().postDataJSON();
        expect(expected_version).toBe(videoDraft.version);
        videoDraft = { ...videoDraft, version: videoDraft.version + 1,
          references: videoDraft.references.map((ref) => ({ ...ref, usage })),
        };
        return json(videoDraft);
      }
      if (path === '/creations/first/references/upload') {
        const method = route.request().method();
        const { expected_version, usage } = method === 'PATCH' ? route.request().postDataJSON()
          : { expected_version: Number(new URL(route.request().url()).searchParams.get('expected_version')) };
        expect(expected_version).toBe(drafts[0].version);
        drafts[0] = {
          ...drafts[0], version: drafts[0].version + 1,
          references: method === 'DELETE' ? drafts[0].references.filter(({ id }) => id !== 'upload')
            : drafts[0].references.map((ref) => ref.id === 'upload' ? { ...ref, usage } : ref),
          prompt: method === 'DELETE' ? drafts[0].prompt.replaceAll('[[ref:upload]]', '') : drafts[0].prompt,
        };
        return json(drafts[0]);
      }
      if (path === '/creations/first/references') {
        const input = route.request().postDataJSON();
        if (input.source_id === 'v1') expect(input).toMatchObject({
          kind: 'result', source_id: 'v1', file_version: 3, source_version: 2, expected_version: drafts[0].version,
        });
        sources.push(input.source_id);
        const label = input.source_id === 'upload' ? uploadName
          : input.source_id === 'case' ? '自然光案例' : '商品实拍';
        drafts[0] = {
          ...drafts[0], version: drafts[0].version + 1,
          references: [...drafts[0].references, {
            id: input.source_id, ...input, origin: 'independent', file_id: input.source_id,
            file_version: 1, media: 'image', label,
          }],
        };
        return json(drafts[0]);
      }
      return json([]);
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await expect(page.locator('.workspace')).toBeVisible({ timeout: 30000 });
    const nav = async (name) => {
      const open = page.getByRole('button', { name: '打开工作区导航' });
      if (await open.isVisible()) await open.click();
      await page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name, exact: true }).click();
    };
    const verifyTaskWorks = async () => {
      const material = page.getByRole('button', { name: '参考素材', exact: true });
      const menu = page.getByRole('menu', { name: '添加素材' });
      const openResults = async () => {
        await material.click();
        await expect(material).toHaveAttribute('aria-expanded', 'true');
        await menu.getByRole('menuitem', { name: '任务作品' }).click();
        return page.getByRole('dialog', { name: '任务作品' });
      };
      const emptyResults = await openResults();
      await expect(emptyResults.getByText('暂无任务作品', { exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(material).toBeFocused();
      showTaskResults = true;
      if (width === 320) await page.setViewportSize({ width, height: 568 });
      const results = await openResults();
      const works = results.getByRole('list', { name: '任务作品' });
      const selected = works.getByRole('button', { name: /咖啡杯 · 主图/ });
      const preview = results.getByRole('region', { name: '作品预览' });
      const add = results.getByRole('button', { name: '引用到此项' });
      await expect(works.getByRole('listitem')).toHaveCount(8);
      await expect(selected).toHaveAttribute('aria-pressed', 'true');
      await expect(preview.getByRole('img')).toHaveAttribute('src', /file_version=3&source_version=2/);
      await expect.poll(() => preview.getByRole('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
      await expect(preview.getByRole('heading')).toBeInViewport({ ratio: 1 });
      await expect(add).toBeInViewport({ ratio: 1 });
      const [listBox, previewBox, actionBox] = await Promise.all([
        works.boundingBox(), preview.boundingBox(), add.boundingBox(),
      ]);
      if (width >= 700) expect(listBox.x + listBox.width).toBeLessThan(previewBox.x);
      else {
        expect(listBox.y + listBox.height).toBeLessThan(previewBox.y);
        expect(actionBox.height).toBeGreaterThanOrEqual(44);
      }
      expect(await results.evaluate((dialog) => dialog.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: resolve(output, `task-works-${width}.png`), animations: 'disabled' });
      await works.getByRole('button', { name: /拿铁色场景图/ }).click();
      await expect(results.getByText('作品批准后可引用')).toBeVisible();
      await expect(add).toBeDisabled();
      await works.getByRole('button', { name: /备选构图 6/ }).scrollIntoViewIfNeeded();
      await expect(add).toBeInViewport({ ratio: 1 });
      const search = results.getByRole('searchbox', { name: '搜索作品' });
      await search.fill('BAG-02');
      await expect(results.getByText('没有匹配的作品')).toBeVisible();
      await results.getByRole('button', { name: '全部作品', exact: true }).click();
      await expect(works.getByRole('listitem')).toHaveCount(1);
      await expect(results.getByText('仅可引用当前商品的作品')).toBeVisible();
      await expect(add).toBeDisabled();
      await results.getByRole('button', { name: '当前商品', exact: true }).click();
      await search.fill('70432f62');
      await expect(selected).toHaveAttribute('aria-pressed', 'true');
      await add.click();
      await expect(results).toHaveCount(0);
      await expect(material).toBeFocused();
      if (width === 320) await page.setViewportSize({ width, height });
    };
    if (taskWorksOnly) {
      await nav('批量制作');
      await page.getByRole('list', { name: '生成项清单' })
        .getByRole('button', { name: '编辑', exact: true }).first().click();
      await verifyTaskWorks();
      await expect(page.getByRole('list', { name: '本次生成素材' }).getByRole('listitem')).toHaveCount(1);
      expect(sources).toEqual(['v1']);
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px task works passed`);
      continue;
    }
    if (batchPublicOnly) {
      await nav('批量制作');
      const settings = page.getByRole('button', { name: '公共设置', exact: true });
      for (const media of ['image', 'video']) {
        const image = media === 'image';
        if (!image) await page.getByRole('tab', { name: '批量视频' }).click();
        const add = page.getByRole('button', { name: image ? '新增图片项' : '新增视频项' });
        await expect(settings).toBeEnabled();
        await expect(settings).toHaveAttribute('aria-expanded', 'false');
        const [settingsBox, addBox] = await Promise.all([settings.boundingBox(), add.boundingBox()]);
        if (width >= 390) expect(settingsBox.y).toBeCloseTo(addBox.y);
        expect(settingsBox.width + addBox.width).toBeLessThan(width);
        await settings.click();
        await expect(settings).toHaveAttribute('aria-expanded', 'true');
        const panel = page.getByRole(hasTouch ? 'dialog' : 'complementary', { name: '公共设置' });
        const checkPanelBottom = async () => {
          if (hasTouch) return;
          const [panelBox, listBox] = await Promise.all([
            panel.boundingBox(), page.getByRole('list', { name: '生成项清单' }).boundingBox(),
          ]);
          expect(Math.abs(panelBox.y + panelBox.height - listBox.y - listBox.height)).toBeLessThanOrEqual(1);
        };
        const prompt = panel.getByRole('textbox', { name: '提示词', exact: true });
        const apply = panel.getByRole('button', { name: '应用设置' });
        const scope = panel.getByText('仅更新未提交项中沿用默认的字段。', { exact: true });
        for (const control of [prompt, apply, scope]) {
          await expect(control).toBeInViewport({ ratio: 1 });
        }
        await expect(prompt).toHaveAttribute('rows', '3');
        await expect(panel.getByText('提示词来源', { exact: true })).toHaveCount(0);
        await checkPanelBottom();
        await expect(apply).toBeDisabled();
        const longPrompt = '这是一个用于验证滚动的长提示词。\n'.repeat(100);
        await prompt.fill(longPrompt);
        expect(await prompt.evaluate((field) => field.scrollHeight > field.clientHeight)).toBe(true);
        const count = image ? 2 : 3;
        if (image) {
          const size = panel.getByRole('combobox', { name: '比例 / 清晰度' });
          const group = panel.getByRole('group', { name: '每项张数' });
          await expect(size).toBeInViewport({ ratio: 1 });
          await expect(size).toBeEnabled();
          const [sizeBox, countBox] = await Promise.all([size.boundingBox(), group.boundingBox()]);
          expect(countBox.x).toBeGreaterThanOrEqual(sizeBox.x + sizeBox.width);
          expect(countBox.y).toBeLessThan(sizeBox.y + sizeBox.height);
          const buttons = group.getByRole('button');
          await expect(buttons).toHaveText(['1 张', '2 张', '4 张', '6 张']);
          for (const button of await buttons.all()) {
            const buttonBox = await button.boundingBox();
            expect(Math.abs(buttonBox.y - sizeBox.y)).toBeLessThanOrEqual(1);
            expect(Math.abs(buttonBox.height - sizeBox.height)).toBeLessThanOrEqual(1);
          }
          await expect(group.getByRole('button', { name: '4 张' })).toBeDisabled();
          await expect(group.getByText('参考图与生成图合计最多 15 张。')).toBeInViewport({ ratio: 1 });
          await group.getByRole('button', { name: `${count} 张` }).click();
        } else {
          const quantity = panel.getByRole('spinbutton', { name: '每项条数' });
          await expect(quantity).toBeInViewport({ ratio: 1 });
          await quantity.fill(String(count));
        }
        for (const area of ['.batch-panel-body', '.batch-public-fields']) {
          expect(await panel.locator(area).evaluate((node) => node.scrollHeight - node.clientHeight))
            .toBeLessThanOrEqual(1);
        }
        await expect(apply).toBeInViewport({ ratio: 1 });
        await page.screenshot({ path: resolve(output, `batch-public-${media}-${width}x${height}.png`) });
        await apply.click();
        await expect(panel).toHaveCount(0);
        await expect(settings).toHaveAttribute('aria-expanded', 'false');
        await expect(settings).toContainText(`${count} ${image ? '张' : '条'}/项`);
        await expect(settings).toBeFocused();
        expect(publicConfigs[media]).toMatchObject({ count, prompt: longPrompt, version: 1 });
      }
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}x${height} batch public settings passed`);
      continue;
    }
    if (feedbackOnly) {
      await nav('批量制作');
      const list = page.getByRole('list', { name: '生成项清单' });
      const resultRow = list.locator('#batch-first');
      const editRow = list.locator('#batch-second');
      const resultAction = resultRow.getByRole('button', { name: '结果', exact: true });
      await expect(resultAction).toBeEnabled({ timeout: 30000 });
      if (width >= 1100) {
        await page.getByRole('button', { name: '关闭', exact: true }).click();
      }
      await editRow.locator('.batch-item-title').click();
      await expect(page.getByRole('textbox', { name: '提示词' })).toHaveText('展示商品细节');
      await page.getByRole('button', { name: '关闭', exact: true }).click();
      await resultRow.getByRole('button', { name: '第 01 项更多操作' }).click();
      await expect(page.getByRole('menuitem', { name: '复制生成项' })).toBeVisible({ timeout: 30000 });
      await expect(resultAction).toHaveAttribute('aria-pressed', 'false');
      await page.keyboard.press('Escape');
      await resultRow.locator('.batch-item-state').click();
      const open = page.getByRole('button', { name: '预览第 1 份图片' });
      await open.click();
      const detail = page.getByRole('dialog', { name: '素材详情' });
      await expect(detail.getByRole('heading', { name: product.name, level: 2 })).toBeVisible();
      await expect(detail.getByRole('button', { name: '关闭', exact: true })).toBeFocused();
      await expect(detail.locator('.asset-detail-body')).toHaveCSS('scrollbar-width', 'none');
      const generated = detail.getByRole('group', { name: '生成成果' });
      const original = detail.getByRole('group', { name: '商品实拍' });
      await expect(generated).toBeVisible();
      await expect.poll(() => generated.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      const generatedPreview = generated.getByRole('button', { name: '预览生成成果' });
      const originalPreview = original.getByRole('button', { name: '预览商品实拍' });
      const lightbox = page.getByRole('dialog', { name: /^(生成成果|商品实拍)预览$/ });
      if (hasTouch) {
        await expect(generatedPreview).toHaveCSS('opacity', '1');
      } else {
        await page.mouse.move(0, 0);
        await expect(generatedPreview).toHaveCSS('opacity', '0');
        await generated.locator('img').hover();
        await expect(generatedPreview).toHaveCSS('opacity', '1');
        await expect(originalPreview).toHaveCSS('opacity', '0');
        await page.mouse.move(0, 0);
        await expect(generatedPreview).toHaveCSS('opacity', '0');
        await detail.getByRole('button', { name: '关闭', exact: true }).focus();
        await page.keyboard.press('Tab');
        await expect(generatedPreview).toBeFocused();
        await expect(generatedPreview).toHaveCSS('opacity', '1');
      }
      const generatedSrc = await generated.getByRole('img').getAttribute('src');
      if (hasTouch) await generatedPreview.tap();
      else await page.keyboard.press('Enter');
      await expect(lightbox).toHaveAccessibleName('生成成果预览');
      const enlarged = lightbox.getByRole('img');
      await expect(enlarged).toHaveAttribute('src', generatedSrc);
      await expect.poll(() => enlarged.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      const bounds = await enlarged.boundingBox();
      expect(bounds.x + bounds.width / 2).toBeCloseTo(width / 2, 0);
      expect(bounds.y + bounds.height / 2).toBeCloseTo(400, 0);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.y).toBeGreaterThanOrEqual(0);
      await page.screenshot({ path: resolve(output, `asset-lightbox-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(lightbox).toBeHidden();
      await expect(detail).toBeVisible();
      await expect(generatedPreview).toBeFocused();
      if (hasTouch) {
        await expect(original).toBeHidden();
        await detail.getByRole('button', { name: '实拍', exact: true }).click();
        await expect(generated).toBeHidden();
      } else {
        const [left, right] = await Promise.all(
          [generated, original].map((pane) => pane.locator('.asset-detail-preview').boundingBox()),
        );
        expect(right.x - left.x - left.width).toBe(24);
        expect(left.width).toBeCloseTo(right.width, 0);
        expect(left.height).toBeCloseTo(right.height, 0);
        expect(left.y).toBeCloseTo(right.y, 0);
        const sourceTitle = await original.getByRole('heading').boundingBox();
        expect(sourceTitle.x).toBeCloseTo(right.x, 0);
      }
      await expect(original).toBeVisible();
      const compare = original.getByRole('img', { name: `${product.name} · 商品实拍` });
      await original.getByRole('button', { name: '查看实拍 2' }).click();
      await expect(compare).toHaveAttribute('src', /detail-photo/);
      await expect.poll(() => compare.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
      expect(await compare.evaluate((img) => img.naturalWidth / img.naturalHeight)).toBeLessThan(1);
      await expect(compare).toHaveCSS('object-fit', 'contain');
      if (!hasTouch) await compare.hover();
      await expect(originalPreview).toHaveCSS('opacity', '1');
      if (hasTouch) await originalPreview.tap();
      else await originalPreview.click();
      await expect(lightbox).toHaveAccessibleName('商品实拍预览');
      await expect(enlarged).toHaveAttribute('src', await compare.getAttribute('src'));
      await lightbox.getByRole('button', { name: '关闭', exact: true }).click();
      await expect(lightbox).toBeHidden();
      await expect(originalPreview).toBeFocused();
      if (hasTouch) {
        await originalPreview.tap();
      } else {
        await compare.hover();
        await originalPreview.click();
      }
      await expect(lightbox).toBeVisible();
      await page.mouse.click(4, 4);
      await expect(lightbox).toBeHidden();
      await expect(original.getByRole('button', { name: '查看实拍 2' })).toHaveAttribute('aria-pressed', 'true');
      await expect(detail.getByRole('button', { name: '批准此版本' })).toBeInViewport();
      expect(await detail.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(width);
      await page.screenshot({ path: resolve(output, `asset-comparison-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(open).toBeFocused();

      if (hasTouch) {
        await page.locator('dialog.batch-drawer').getByRole('button', { name: '关闭', exact: true }).click();
      }
      await nav('快捷生成');
      const filePreview = page.getByRole('button', { name: `查看 ${result.label}` });
      await filePreview.click();
      const file = detail.getByText('文件信息', { exact: true });
      const copy = detail.getByRole('button', { name: '复制文件名' });
      await expect(file).toBeVisible();
      await expect(copy).toBeHidden();
      if (!hasTouch) {
        await original.getByRole('button', { name: '查看实拍 2' }).click();
        await expect.poll(() => original.getByRole('img').evaluate((img) => img.naturalHeight)).toBe(1540);
        await page.mouse.move(0, 0);
      }
      await page.screenshot({ path: resolve(output, `asset-detail-${width}.png`) });
      await file.focus();
      await page.keyboard.press('Enter');
      await expect(detail.getByText(`原文件名：${result.label}`)).toBeVisible();
      await expect(copy).toBeVisible();
      if (!hasTouch) {
        await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        await copy.click();
        await expect(detail.getByRole('status')).toHaveText('已复制文件名');
        expect(await page.evaluate(() => globalThis.navigator.clipboard.readText())).toBe(result.label);
      }
      await page.keyboard.press('Escape');
      await expect(filePreview).toBeFocused();
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px batch row and asset comparison passed`);
      continue;
    }
    if (batchEditingOnly) {
      await nav('批量制作');
      const list = page.getByRole('list', { name: '生成项清单' });
      const editor = page.locator('.batch-editor');
      await list.getByRole('button', { name: '编辑', exact: true }).last().click();
      await expect(editor.getByRole('textbox', { name: '提示词' })).toHaveText('展示商品细节');
      await expect(editor.getByText('输入已核对')).toHaveCount(0);
      await expect(editor.getByLabel('更多操作', { exact: true })).toHaveCount(0);
      await expect(editor.getByRole('button', { name: '参考素材' })).toBeVisible();
      await expect(editor.getByRole('button', { name: '使用公共设置' })).toBeVisible();
      await page.screenshot({ path: resolve(output, `batch-editing-${width}.png`) });
      const trigger = editor.getByRole('button', { name: /^画面规格.*2 张$/ });
      await trigger.click();
      const settings = editor.getByRole('group', { name: '画面规格', exact: true });
      await expect(settings).toBeInViewport({ ratio: 1 });
      await expect(settings.getByRole('group', { name: '画面比例' })).toBeVisible();
      await expect(editor.getByRole('button', { name: /^生成张数/ })).toHaveCount(0);
      const count = settings.getByRole('group', { name: '生成张数' }).getByRole('button', { name: '4 张' });
      await count.click();
      await expect(count).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('button', { name: '生成 5 张图片' })).toBeVisible();
      await page.screenshot({ path: resolve(output, `batch-image-settings-${width}.png`) });
      await page.keyboard.press('Escape');
      await expect(settings).toHaveCount(0);
      await expect(editor.getByRole('button', { name: /^画面规格.*4 张$/ })).toBeFocused();
      await editor.getByRole('button', { name: /^画面规格.*4 张$/ }).click();
      await settings.getByRole('button', { name: '2 张' }).click();
      await page.keyboard.press('Escape');
      await editor.getByRole('button', { name: '使用公共设置' }).click();
      await expect(editor.getByRole('button', { name: '使用公共设置' })).toHaveCount(0);
      await expect(editor.getByRole('textbox', { name: '提示词' })).toHaveText('展示商品细节');
      if (width < 1100) await page.getByRole('dialog').getByRole('button', { name: '关闭' }).click();
      await list.getByRole('button', { name: '第 02 项更多操作' }).click();
      await expect(page.getByRole('menuitem', { name: '复制生成项' })).toBeVisible();
      await page.getByRole('menuitem', { name: '导入已有配置' }).click();
      await expect(page.getByText('暂无同用途的来源草稿')).toBeVisible();
      expect(errors).toEqual([]);
      await page.close();
      console.log(`${width}px batch editing passed`);
      continue;
    }
    const searchPages = [
      ['cases', '案例灵感', '搜索案例'], ['review', '审核中心', '搜索资产'],
      ['library', '资产与交付', '搜索资产'],
    ];
    for (const [key, view, searchName] of batchComposerOnly ? [] : searchPages) {
      await nav(view);
      if (key === 'library') await page.getByRole('button', { name: '公司素材', exact: true }).click();
      const input = page.getByRole('searchbox', { name: searchName });
      const field = input.locator('..');
      await input.click();
      await expect(field).toHaveCSS('border-color', 'rgb(255, 255, 255)');
      await expect(field).toHaveCSS('height', '40px');
      await expect(input).toHaveCSS('outline-style', 'none');
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(input).toBeFocused();
      await expect(field).toHaveCSS('border-color', 'rgb(255, 255, 255)');
      await page.screenshot({ path: resolve(output, `${key}-${width}.png`) });
    }
    await nav('批量制作');
    const list = page.getByRole('list', { name: '生成项清单' });
    const specs = list.locator('.batch-item-specs');
    await expect(specs).toHaveText(['1:1 · 1K · 1 张', '16:9 · 1K · 2 张']);
    await page.getByRole('button', { name: /^公共设置/ }).click();
    await expect(page.getByRole('textbox', { name: '提示词', exact: true })).toHaveAttribute('rows', '3');
    await expect(page.getByText('提示词来源', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    const [firstSpec, secondSpec] = await Promise.all([specs.first().boundingBox(), specs.last().boundingBox()]);
    expect(firstSpec.x).toBeCloseTo(secondSpec.x);
    if (width < 700) {
      const context = await list.locator('.batch-item-context').first().boundingBox();
      expect(firstSpec.y).toBeGreaterThanOrEqual(context.y + context.height);
    }
    await list.getByRole('button', { name: '编辑', exact: true }).first().click();
    const prompt = page.getByRole('textbox', { name: '提示词', exact: true });
    await expect(page.getByText('沿用公共默认', { exact: true })).toHaveCount(0);
    await expect(page.getByText('提示词', { exact: true })).toHaveCount(0);
    await expect(page.getByText('请填写提示词。', { exact: true })).toHaveCount(0);
    const material = page.getByRole('button', { name: '参考素材', exact: true });
    const [fieldBounds, materialBounds] = await Promise.all([prompt.boundingBox(), material.boundingBox()]);
    expect(materialBounds.y).toBeGreaterThanOrEqual(fieldBounds.y + fieldBounds.height);
    await expect(page.getByRole('list', { name: '本次生成素材' })).toHaveCount(0);
    if (width < 1100) await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('button', { name: /^生成 \d+ 张图片$/ }).click();
    const required = page.getByRole('alert').filter({ hasText: '请填写提示词。' });
    await expect(required).toBeVisible();
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveAccessibleDescription('请填写提示词。');
    const [errorBounds, currentMaterialBounds] = await Promise.all([required.boundingBox(), material.boundingBox()]);
    expect(errorBounds.y + errorBounds.height).toBeLessThanOrEqual(currentMaterialBounds.y);
    await prompt.fill('   ');
    await expect(required).toBeVisible();
    await prompt.fill('补充提示词');
    await expect(required).toBeHidden();
    await prompt.fill('');
    await page.screenshot({ path: resolve(output, `batch-empty-${width}.png`), animations: 'disabled' });
    const model = page.getByRole('button', { name: /生成模型/ });
    await model.click();
    const models = page.getByRole('group', { name: '生成模型' });
    await expect(models.getByRole('button', { name: 'Seedream 5.5', pressed: true })).toBeVisible();
    const modelOption = models.getByRole('button', { name: 'GPT Image 2', pressed: false });
    await expect(modelOption).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: resolve(output, `batch-model-${width}.png`) });
    await page.keyboard.press('ArrowDown');
    await expect(modelOption).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(model).toHaveAccessibleName(/GPT Image 2/);
    await expect(model).toBeFocused();
    await page.getByRole('button', { name: '保存草稿' }).click();
    await expect.poll(() => drafts[0].parameters).toMatchObject({
      provider: 'gpt-image', model: 'gpt-image-2', quality: 'low',
    });
    const template = page.getByRole('button', { name: '创作设置' });
    await template.click();
    const templates = page.getByRole('group', { name: '创作设置' });
    const templateOption = templates.getByRole('radio', { name: '商品棚拍 · V1' });
    await expect(templateOption).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(template).toBeFocused();
    await template.click();
    await templateOption.check();
    await templates.getByRole('button', { name: '确认应用' }).click();
    await expect(templates).toHaveCount(0);
    await expect(prompt).toHaveText('柔和侧光');
    await expect(page.getByRole('button', { name: '快捷词', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '更多灵感', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '白底棚拍', exact: true }).click();
    const appendedPrompt = '柔和侧光\n纯白背景，柔和侧光，保留实拍商品外观。';
    await expect(prompt).toHaveText(appendedPrompt);
    const inspiration = page.getByRole('dialog', { name: '案例灵感' });
    await material.click();
    const materialMenu = page.getByRole('menu', { name: '添加素材' });
    await expect(materialMenu.getByRole('menuitem')).toHaveText(['选择商品实拍', '从案例灵感选取', '本地上传', '任务作品']);
    await materialMenu.getByRole('menuitem', { name: '从案例灵感选取' }).click();
    await expect(inspiration.getByRole('searchbox', { name: '搜索案例名称或来源' })).toBeVisible();
    await inspiration.getByRole('button', { name: '添加为参考' }).click();
    await expect(inspiration).toHaveCount(0);
    await expect(prompt).toHaveText(appendedPrompt);
    await material.click();
    await materialMenu.getByRole('menuitem', { name: '选择商品实拍' }).click();
    const photos = page.getByRole('dialog', { name: '选择商品实拍' });
    await photos.getByRole('button', { name: '实拍 1' }).click();
    await photos.getByRole('button', { name: '添加 1 张' }).click();
    await expect(photos).toHaveCount(0);
    await material.click();
    const chooser = page.waitForEvent('filechooser');
    await materialMenu.getByRole('menuitem', { name: '本地上传' }).click();
    await (await chooser).setFiles({ name: uploadName, mimeType: 'image/jpeg', buffer: Buffer.from('fixture') });
    const attachments = page.getByRole('list', { name: '本次生成素材' });
    await expect(attachments.getByRole('listitem')).toHaveCount(3);
    await expect(page.getByRole('button', { name: '管理参考' })).toHaveCount(0);
    const uploaded = attachments.getByRole('listitem', { name: uploadName, exact: true });
    await expect(uploaded.getByRole('button', { name: /^移除图片/ })).toBeVisible();
    await expect.poll(() => uploaded.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await prompt.fill('参考@微信');
    await page.getByRole('option', { name: uploadName }).click();
    await expect(prompt.locator('[data-prompt-reference="upload"]')).toBeVisible();
    await expect(materialMenu).toBeHidden();
    const [tile, field] = await Promise.all([uploaded.boundingBox(), prompt.boundingBox()]);
    expect(tile.y + tile.height).toBeLessThanOrEqual(field.y);
    await expect(page.locator('input[type=file]')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (hasTouch) expect((await material.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: resolve(output, `batch-${width}.png`), animations: 'disabled' });
    if (width === 1280) {
      await page.locator('.batch-panel').screenshot({ path: resolve(output, 'batch-reference-panel.png') });
    }
    expect(sources).toEqual(['case', 'available', 'upload']);
    await uploaded.getByRole('button', { name: /^图片 \d+ 用途$/ }).click();
    await page.getByRole('menuitem', { name: '构图参考' }).click();
    await expect.poll(() => drafts[0].references.find(({ id }) => id === 'upload')?.usage).toBe('composition');
    await expect(uploaded.getByRole('button', { name: /^图片 \d+ 用途$/ }))
      .toHaveAttribute('title', '构图参考');
    await uploaded.getByRole('button', { name: /^移除图片/ }).click();
    await expect(attachments.getByRole('listitem')).toHaveCount(2);
    await expect(prompt.locator('[data-prompt-reference="upload"]')).toHaveCount(0);
    await verifyTaskWorks();
    await expect(attachments.getByRole('listitem')).toHaveCount(3);
    expect(sources).toEqual(['case', 'available', 'upload', 'v1']);
    await page.getByRole('button', { name: '关闭', exact: true }).click();
    await page.getByRole('tab', { name: '批量视频' }).click();
    await list.getByRole('button', { name: '编辑', exact: true }).click();
    await expect(material).toBeVisible();
    await expect(page.getByRole('button', { name: /^视频时长/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^生成条数/ })).toBeVisible();
    await expect(page.locator('input[type=file]')).toHaveAttribute('accept', /video\/mp4/);
    await expect(attachments).toHaveCount(0);
    await material.click();
    await expect(materialMenu.getByRole('menuitem')).toHaveText(['选择商品实拍', '从案例灵感选取', '本地上传', '任务作品']);
    const videoChooser = page.waitForEvent('filechooser');
    await materialMenu.getByRole('menuitem', { name: '本地上传' }).click();
    await (await videoChooser).setFiles({ name: uploadName, mimeType: 'image/jpeg', buffer: Buffer.from('fixture') });
    await expect(attachments.getByRole('listitem')).toHaveCount(1);
    await attachments.getByRole('button', { name: '图片 1 用途' }).click();
    await expect(page.getByRole('menuitem', { name: '尾帧' })).toBeVisible();
    await page.getByRole('menuitem', { name: '首帧' }).click();
    await expect.poll(() => videoDraft.references[0]?.usage).toBe('first_frame');
    await expect(attachments.getByRole('button', { name: '图片 1 用途' })).toHaveAttribute('title', '首帧');
    expect(errors).toEqual([]);
    await page.close();
    console.log(`${width}px search and batch styles passed`);
  }
} finally {
  await browser.close();
}
