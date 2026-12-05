/* global Buffer, console, document, localStorage, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const batchEditingOnly = process.argv.includes('--batch-editing-only');
const batchComposerOnly = process.argv.includes('--batch-composer-only');
const feedbackOnly = process.argv.includes('--feedback-only');
const output = resolve(import.meta.dirname, '../../../output/playwright/workspace-styles');
const photo = resolve(import.meta.dirname, '../../../prototype/assets/sneaker-white.jpg');
const uploadName = '微信图片_20261129175037_251_60_reference.jpg';
const product = {
  id: 'product', sku: 'CUP-01', name: '咖啡杯', category: 'apparel', version: 1,
  facts: {}, photos: [{ file_id: 'available', version: 1 }, { file_id: 'detail-photo', version: 1 }],
};
const task = {
  id: 'task', name: '咖啡杯制作', version: 1, status: 'draft', products: [product],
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
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch });
    const errors = [];
    const sources = [];
    let showTaskResults = false;
    const drafts = ['first', 'second'].map((id, index) => ({
      id, task_id: task.id, product_id: product.id, entry: 'batch', purpose: 'main',
      batch_position_id: 'position', version: 1, references: [], prompt: index ? '展示商品细节' : '',
      parameters: index ? { ...parameters, ratio: '16:9', count: 2 } : parameters,
      batch_overrides: index ? ['prompt', 'count', 'ratio', 'resolution'] : [],
    }));
    let videoDraft = {
      ...drafts[1], id: 'video', purpose: 'video', batch_position_id: 'video-position', prompt: '展示商品全貌',
      video_parameters: { model: 'seedance-2.0', ratio: '16:9', resolution: '720p', duration: 5, count: 1 },
    };
    const result = {
      task_id: task.id, asset_id: 'asset', version_id: 'v1', label: '咖啡杯主图',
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
      if (path === '/tasks/task/results' && showTaskResults) return json([{
        asset_id: 'result', version_id: 'v1', label: '咖啡杯主图', product_id: product.id,
        media: 'image', status: 'approved', version: 1, file_version: 1, previewable: true, referenceable: true,
      }]);
      if (path === '/creations/first/readiness') return json({
        issues: drafts[0].prompt.trim() ? [] : [{ field: 'prompt', code: 'prompt_required' }],
      });
      if (path.endsWith('/preview')) return route.fulfill({ path: photo, contentType: 'image/jpeg' });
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
        const [left, right] = await Promise.all([generated.boundingBox(), original.boundingBox()]);
        expect(left.x + left.width).toBeLessThan(right.x);
      }
      await expect(original).toBeVisible();
      const compare = original.getByRole('img', { name: '咖啡杯 · 商品实拍' });
      await original.getByRole('button', { name: '查看实拍 2' }).click();
      await expect(compare).toHaveAttribute('src', /detail-photo/);
      await expect.poll(() => compare.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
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
    await page.getByRole('button', { name: '调整公共设置' }).click();
    await page.getByText('查看各项提示词来源', { exact: true }).click();
    await expect(page.getByText('沿用公共默认', { exact: true })).toBeVisible();
    await expect(page.getByText('已单独调整', { exact: true })).toBeVisible();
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
    const template = page.getByRole('button', { name: '应用模板' });
    await template.click();
    const templates = page.getByRole('group', { name: '应用公司模板' });
    const templateOption = templates.getByRole('radio', { name: '商品棚拍 · V1' });
    await expect(templateOption).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(template).toBeFocused();
    await template.click();
    await templateOption.check();
    await templates.getByRole('button', { name: '确认应用' }).click();
    await expect(page.getByRole('button', { name: '切换模板 · V1' })).toBeVisible();
    await expect(prompt).toHaveText('柔和侧光');
    await expect(page.getByRole('button', { name: '快捷词', exact: true })).toHaveCount(0);
    const more = page.getByRole('button', { name: '更多灵感', exact: true });
    await more.click();
    const cards = page.getByRole('group', { name: '更多灵感' });
    await cards.getByRole('button', { name: '自然质感' }).click();
    await expect(more).toBeFocused();
    await expect(prompt).toHaveText('柔和侧光\n保留商品的自然质感。');
    const inspiration = page.getByRole('dialog', { name: '案例灵感' });
    await more.click();
    await cards.getByRole('button', { name: '浏览案例灵感' }).click();
    await expect(inspiration.getByRole('searchbox', { name: '搜索案例名称或来源' })).toBeVisible();
    await inspiration.getByRole('button', { name: '添加为参考' }).click();
    await expect(inspiration).toHaveCount(0);
    await expect(prompt).toHaveText('柔和侧光\n保留商品的自然质感。');
    await material.click();
    const materialMenu = page.getByRole('menu', { name: '添加素材' });
    await expect(materialMenu.getByRole('menuitem')).toHaveText(['选择商品实拍', '从案例灵感选取', '本地上传', '任务作品']);
    await materialMenu.getByRole('menuitem', { name: '从案例灵感选取' }).click();
    await expect(inspiration).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(inspiration).toHaveCount(0);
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
    const openResults = async () => {
      await material.click();
      await materialMenu.getByRole('menuitem', { name: '任务作品' }).click();
      return page.getByRole('dialog', { name: '任务作品' });
    };
    const emptyResults = await openResults();
    await expect(emptyResults.getByText('暂无任务作品', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    showTaskResults = true;
    const results = await openResults();
    const taskResult = results.getByRole('button', { name: /咖啡杯主图/ });
    await expect.poll(() => taskResult.locator('img').evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await taskResult.click();
    await results.getByRole('button', { name: '引用到此项' }).click();
    await expect(results).toHaveCount(0);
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
