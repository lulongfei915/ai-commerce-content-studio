/* global document, process, console, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const output = resolve(import.meta.dirname, '../../../output/playwright/delivery-ui');
const fixture = (name) => resolve(import.meta.dirname, '../../../prototype/assets', name);
const session = {
  role: 'admin', csrf_token: 'delivery-ui', email: 'delivery@example.test', user_id: 'fixture',
  permissions: ['view', 'create', 'download', 'adopt', 'review'],
  tenant: { id: 'fixture', name: '测试工作室', slug: 'delivery-ui' },
};
const product = {
  id: 'shoe', name: '低帮帆布鞋', sku: 'SHOE-001', category: 'apparel', facts: {},
  photos: [], fact_version: 1, version: 1, readiness: {},
};
const longProduct = {
  ...product, id: 'jacket', sku: 'JACKET-002',
  name: '秋冬新款户外防风系列长名称商品资料核对用样品',
};
const task = {
  id: 'delivery', name: '帆布鞋上新交付', status: 'draft', version: 1, products: [product, longProduct],
  positions: [{ id: 'main', product_id: product.id, purpose: 'main', status: 'adopted' }],
};
const nextTask = { ...task, id: 'other', name: '秋季新款电商全渠道素材交付与主图详情页长标题展示验证', positions: [] };
const asset = {
  version_id: 'a', asset_id: 'asset-a', task_id: task.id, task_name: task.name, product_id: product.id,
  purpose: 'main', label: 'a76ed4d7-10b0-4e77-901e-0983ba09551e.png', sku: product.sku,
  version: 1, status: 'approved', media: 'image', previewable: true, referenceable: true,
  file_version: 1, creation_id: 'creation-a', execution_id: 'exec-a', file_id: 'file-a', width: 1024, height: 1024,
};
const assets = [asset, {
  ...asset, version_id: 'b', asset_id: 'asset-b', label: '41e37277-6d09-4d5b-9784-fafeda4eb62d.png',
}];

async function checkRequirements(page, width, writes, shoot) {
  const trigger = page.getByRole('button', { name: '配置交付要求' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: '配置交付要求' });
  const body = dialog.locator('.requirements-body');
  const rows = dialog.locator('fieldset');
  const first = rows.first();
  const review = dialog.getByRole('button', { name: '核对并保存' });
  const addVideo = dialog.getByRole('button', { name: '视频', exact: true });
  const addDetail = dialog.getByRole('button', { name: '详情模块', exact: true });

  await first.getByLabel(/^商品/).selectOption(longProduct.id);
  const [productBox, purposeBox, moduleBox, quantityBox, ratioBox, resolutionBox] = await Promise.all(
    ['商品', '用途', '模块名称', '数量', '画面比例', '清晰度'].map((label) =>
      first.getByLabel(new RegExp(`^${label}`)).boundingBox(),
    ),
  );
  expect(quantityBox.width).toBeGreaterThanOrEqual(64);
  expect(quantityBox.width).toBeLessThanOrEqual(72);
  expect(moduleBox.width).toBeGreaterThan(quantityBox.width);
  expect(productBox.x + productBox.width).toBeLessThan(purposeBox.x);
  expect(ratioBox.y).toBeGreaterThan(moduleBox.y);
  expect(resolutionBox.y).toBe(ratioBox.y);
  expect(ratioBox.x).toBe(productBox.x);
  expect(resolutionBox.x).toBe(purposeBox.x);
  if (width === 1280) {
    expect(productBox.y).toBe(moduleBox.y);
    expect(quantityBox.x).toBe(moduleBox.x);
    expect(quantityBox.y).toBe(ratioBox.y);
    expect((await addVideo.boundingBox()).y).toBe((await review.boundingBox()).y);
  } else {
    expect(productBox.y).toBeLessThan(moduleBox.y);
    expect(quantityBox.y).toBeGreaterThan(ratioBox.y);
    expect((await addVideo.boundingBox()).y).toBeLessThan((await review.boundingBox()).y);
  }
  expect((await dialog.boundingBox()).width).toBeLessThanOrEqual(600);
  await expect.poll(() => body.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  for (let index = 0; index < 5; index++) await addDetail.click();
  await addVideo.click();
  await expect(rows).toHaveCount(7);
  const video = rows.last();
  await expect(video.getByLabel('模块名称')).toBeFocused();
  await expect(video.getByLabel('画面比例')).toHaveValue('9:16');
  await video.getByLabel('画面比例').selectOption('16:9');
  await video.getByLabel('清晰度').selectOption('720p');
  await video.getByLabel('视频总时长').selectOption('20');
  await video.getByLabel('数量').fill('3');
  const [videoQuantity, duration] = await Promise.all(
    ['数量', '视频总时长'].map((label) => video.getByLabel(label).boundingBox()),
  );
  expect(duration.y).toBe(videoQuantity.y);
  expect(duration.x).toBeGreaterThan(videoQuantity.x + videoQuantity.width);
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  for (const button of [addDetail, addVideo, review]) {
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await shoot('requirements-video', dialog);
  await body.evaluate((el) => { el.scrollTop = 0; });
  await shoot('requirements', dialog);

  await review.click();
  const confirmation = page.getByRole('dialog', { name: '确认交付要求' });
  await expect(confirmation).toContainText('共 7 项要求、9 个交付位置');
  await expect(confirmation.getByRole('button', { name: '视频', exact: true })).toHaveCount(0);
  await confirmation.getByRole('button', { name: '返回修改' }).click();
  await expect(video.getByLabel('视频总时长')).toHaveValue('20');
  await review.click();
  await confirmation.getByRole('button', { name: '确认保存' }).click();
  await expect(confirmation).toHaveCount(0);
  expect(writes.map(({ method }) => method)).toEqual(['POST', 'POST', 'PUT']);
  expect(writes[2].body).toEqual(writes[1].body);
  expect(writes[2].body.rows[0].product_id).toBe(longProduct.id);
  expect(writes[2].body.rows.at(-1)).toMatchObject({
    purpose: 'video', count: 3, ratio: '16:9', resolution: '720p', duration: 20,
  });
}

const browser = await chromium.launch({ channel: 'chrome' });
await mkdir(output, { recursive: true });
try {
  for (const width of [1280, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: width === 1280 ? 760 : 560 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    let adopted = 'a';
    const writes = [];
    const requirementWrites = [];
    const downloadUrl = (id) => `/api/v1/delivery-positions/main/download/receipt-${id}`;
    await page.route('**/api/v1/**', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.slice('/api/v1'.length);
      const json = (data) => route.fulfill({ json: data });
      if (path === '/me') return json(session);
      if (path === '/tasks') {
        const query = url.searchParams.get('q') ?? '';
        return json({ items: [task, nextTask].filter((entry) => entry.name.includes(query)).map((entry) => ({
          ...entry, contents: ['main'],
          progress: { adopted: entry.id === task.id && adopted ? 1 : 0, positions: entry.positions.length },
        })) });
      }
      if (path === '/tasks/delivery') return json(task);
      if (path === '/tasks/other') return json(nextTask);
      if (path === '/tasks/delivery/requirements/preview' || path === '/tasks/delivery/requirements') {
        requirementWrites.push({ method: request.method(), body: request.postDataJSON() });
        return json(path.endsWith('/preview') ? { removed: 0 } : { ...task, version: 2 });
      }
      if (path === '/assets') return json(url.searchParams.get('task_id') === 'other' ? [] : assets);
      if (/^\/assets\/[ab]$/.test(path)) return json(assets.find((entry) => entry.version_id === path.at(-1)));
      if (path.endsWith('/quality')) return json({ decision: { reason: '已核对商品外观' } });
      if (path.endsWith('/preview')) {
        return route.fulfill({ path: fixture(path.includes('/a/') ? 'sneaker-white.jpg' : 'sneaker-red.jpg') });
      }
      if (path === '/delivery-positions/main/adoption') {
        if (request.method() === 'PUT') {
          adopted = request.postDataJSON().version_id;
          writes.push(adopted);
        }
        return json({ version_id: adopted, download: downloadUrl(adopted) });
      }
      return json([]);
    });
    await page.goto(origin, { waitUntil: 'networkidle' });
    const navigation = page.getByRole('button', { name: '打开工作区导航' });
    if (await navigation.isVisible()) await navigation.click();
    await page.getByRole('navigation', { name: '工作区' }).getByRole('button', { name: '资产与交付' }).click();
    await page.getByRole('button', { name: '选择任务', exact: true }).click();
    await page.getByRole('button', { name: `查看交付：${task.name}` }).click();
    const card = page.locator('.delivery-position');
    const preview = card.getByRole('button', { name: '查看版本' });
    const shoot = async (name, surface) => {
      await expect.poll(() => surface.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return box.left >= 0 && box.right <= document.documentElement.clientWidth &&
          el.scrollWidth <= el.clientWidth + 1;
      })).toBe(true);
      await page.screenshot({ path: resolve(output, `${name}-${width}.png`) });
    };
    await checkRequirements(page, width, requirementWrites, shoot);
    await expect.poll(() => preview.locator('img').evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(card).not.toContainText(asset.label);
    await shoot('card', card);

    await preview.click();
    const detail = page.getByRole('dialog', { name: '低帮帆布鞋 · 商品主图' });
    await expect(detail.getByRole('button', { name: '关闭', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(detail.getByRole('link', { name: '下载交付版本' })).toBeInViewport({ ratio: 1 });
    const detailImage = detail.getByRole('img', { name: '素材预览' });
    await expect(detailImage).toHaveAttribute('src', /detailed=true/);
    await expect.poll(() => detailImage.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    await expect(detailImage).toBeInViewport({ ratio: 1 });
    await expect(detail.getByText('1024 × 1024 px')).toBeVisible();
    await expect(detail.getByText(/^(文件信息|商品实拍|来源任务)$/)).toHaveCount(0);
    await shoot('detail', detail);
    await page.keyboard.press('Escape');
    await expect(preview).toBeFocused();

    const change = card.getByRole('button', { name: '更换版本' });
    await change.click();
    const picker = page.getByRole('dialog', { name: '选择交付版本' });
    const radio = picker.getByRole('radio');
    const save = picker.getByRole('button', { name: '确认更换' });
    await expect(radio.first()).toBeFocused();
    await expect(save).toBeDisabled();
    await expect(save).toBeInViewport({ ratio: 1 });
    await expect.poll(async () => (await picker.locator('img').evaluateAll(
      (images) => images.filter((img) => img.naturalWidth > 0).length,
    ))).toBe(2);
    for (const image of await picker.locator('img').all()) {
      await expect(image).toBeInViewport({ ratio: 1 });
    }
    await shoot('versions', picker);
    await page.keyboard.press('ArrowRight');
    await expect(radio.last()).toBeChecked();
    await picker.getByRole('button', { name: '取消' }).click();
    await expect(change).toBeFocused();
    expect(writes).toEqual([]);
    await change.click();
    await radio.last().check();
    await save.click();
    await expect(page.getByText('交付版本已更换', { exact: true })).toBeVisible();
    await expect(preview.locator('img')).toHaveAttribute('src', /\/results\/b\/preview/);
    expect(writes).toEqual(['b']);
    const download = card.getByRole('link', { name: '下载交付版本' });
    await expect(download).toHaveAttribute('href', downloadUrl('b'));
    const [singleFile] = await Promise.all([page.waitForEvent('download'), download.click()]);
    expect(new URL(singleFile.url()).pathname).toBe(downloadUrl('b'));
    await page.getByRole('button', { name: '导出完整交付包' }).click();
    const [packageFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: '核对交付包' })
      .getByRole('link', { name: '下载交付包' }).click()]);
    expect(new URL(packageFile.url()).pathname).toBe('/api/v1/tasks/delivery/delivery-package');

    const context = page.getByRole('group', { name: '交付任务' });
    const taskTrigger = context.getByRole('button', { name: task.name });
    await taskTrigger.click();
    const tasks = page.getByRole('region', { name: '切换交付任务' });
    const search = tasks.getByRole('searchbox');
    await expect(search).toBeFocused();
    await expect(search).toHaveCSS('outline-offset', '-1px');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const [triggerBox, pickerBox] = await Promise.all([taskTrigger.boundingBox(), tasks.boundingBox()]);
    expect(pickerBox.y).toBeGreaterThan(triggerBox.y);
    await expect(tasks.getByText('当前任务')).toBeVisible();
    await expect(tasks.getByText('已配齐 1/1')).toBeVisible();
    await expect(page.locator('.ant-popover').filter({ has: tasks })).toHaveCSS('opacity', '1');
    await shoot('tasks', tasks);
    await page.getByRole('heading', { name: '资产与交付' }).click();
    await expect(tasks).toBeHidden();
    await taskTrigger.focus();
    await page.keyboard.press('Enter');
    await expect(search).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(taskTrigger).toBeFocused();
    await expect(tasks).toBeHidden();
    await taskTrigger.click();
    await search.fill('没有匹配的任务');
    await expect(tasks.getByText('没有匹配的交付任务')).toBeVisible();
    await tasks.getByRole('button', { name: '清除搜索' }).click();
    await tasks.getByRole('button', { name: `查看交付：${nextTask.name}` }).click();
    await expect(context.getByRole('button', { name: nextTask.name })).toBeVisible();
    expect(errors).toEqual([]);
    await page.close();
  }
  console.log('Delivery interactions and screenshots passed at 1280, 390 and 320 px:', output);
} finally {
  await browser.close();
}
