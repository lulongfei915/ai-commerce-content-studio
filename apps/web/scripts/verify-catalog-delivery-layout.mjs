/* global console, document, getComputedStyle, process, URL */
import { chromium, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin = process.env.STUDIO_PREVIEW_URL ?? 'http://127.0.0.1:5173';
const quickLayoutOnly = process.argv.includes('--quick-layout-only');
const quickOnly = quickLayoutOnly || process.argv.includes('--quick-only');
const scrollOnly = process.argv.includes('--scroll-only');
const resourcesOnly = process.argv.includes('--resources-only');
const output = resolve(import.meta.dirname, '../../../output/playwright/catalog-delivery-layout');
const fixture = (name) => resolve(import.meta.dirname, '../../../prototype/assets', name);
const session = {
  role: 'designer', csrf_token: 'fixture', email: 'operator@example.test', user_id: 'fixture',
  permissions: ['view', 'create', 'download'],
  tenant: { id: 'fixture', name: '造物 Studio', slug: 'studio' },
};
const product = {
  id: 'shoe', name: '帆布鞋', sku: 'SHOE-001', category: 'apparel',
  facts: { specification: { value: '红色 · 低帮' } },
  photos: [{ file_id: 'landscape', version: 1 }], fact_version: 1, version: 1, readiness: {},
};
const portrait = {
  ...product, id: 'jacket', sku: 'JACKET-002-LONG-SKU-FOR-LAYOUT-CHECK',
  name: '秋冬新款户外防风系列长名称商品资料核对用样品',
  photos: [{ file_id: 'portrait', version: 1 }],
};
const noPhoto = { ...product, id: 'no-photo', name: '无实拍商品', photos: [] };
const brokenPhoto = {
  ...product, id: 'broken-photo', name: '实拍加载失败商品',
  photos: [{ file_id: 'broken', version: 1 }],
};
const task = {
  id: 'delivery', name: '秋冬新款电商全渠道素材交付与商品主图详情页长标题展示验证',
  status: 'draft', version: 1, products: [product],
  positions: [{ id: 'main', product_id: product.id, purpose: 'main', status: 'unfilled' }],
};
if (scrollOnly) {
  task.positions.push(...Array.from({ length: 23 }, (_, i) => ({
    ...task.positions[0], id: `detail-${i}`, purpose: 'detail', sequence: i,
  })));
}
const asset = {
  version_id: 'v1', asset_id: 'asset', task_id: task.id, task_name: task.name,
  product_id: product.id, product_name: product.name, purpose: 'main',
  sku: product.sku, label: '商品实拍.png',
  version: 1, status: 'pending_review', media: 'image', previewable: true,
  file_version: 1, file_id: 'photo', width: 1100, height: 733,
  creation_id: 'creation', execution_id: 'execution', matching_positions: ['main'],
};
const shapes = { square: [480, 480], landscape: [960, 540], portrait: [360, 480], tall: [200, 1200] };
const approved = [...Object.keys(shapes), 'broken', 'missing'].map((shape) => ({
  ...asset, version_id: shape, asset_id: `asset-${shape}`, file_id: shape,
  label: shape === 'square' ? '41e37277-6d09-4d5b-9784-fafeda4eb62d.png'
    : `${shape}-${shape === 'tall' ? 'a'.repeat(150) : 'asset'}.png`,
  status: 'approved', referenceable: true,
  previewable: shape !== 'missing', file_version: shape === 'missing' ? null : 1,
  submitter_name: 'operator',
}));
const generating = {
  ...asset, version_id: 'generating', status: 'generating', submitter_name: 'operator',
  progress: { index: 0, can_cancel: false, can_retry: false },
};
const submission = {
  id: 'round-1', task_id: task.id, task_name: task.name, round: 1, status: 'pending_review',
  selections: { main: asset.version_id }, item_statuses: { v1: 'pending_review' },
};
const scrollRows = (item) => Array.from({ length: 24 }, (_, i) => item(i));

async function enter(page, name) {
  await page.locator('.workspace').waitFor();
  const toggle = page.getByRole('button', { name: '打开工作区导航' });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole('navigation', { name: '工作区' })
    .getByRole('button', { name, exact: true }).click();
}

async function checkSquare(frame, viewportWidth) {
  const box = await frame.boundingBox();
  expect(box.height).toBeCloseTo(box.width, 0);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
  return box;
}

async function checkResultColumns(grid, cards, columns) {
  const boxes = await Promise.all((await cards.all()).map((card) => card.boundingBox()));
  const firstRow = boxes.filter((box) => box.y === boxes[0].y);
  expect(firstRow).toHaveLength(columns);
  for (const box of boxes) expect(box.width).toBeCloseTo(boxes[0].width, 0);
  const contentRight = await grid.evaluate((element) => (
    element.getBoundingClientRect().left + element.clientLeft + element.clientWidth
    - parseFloat(getComputedStyle(element).paddingRight)
  ));
  const last = firstRow.at(-1);
  expect(last.x + last.width).toBeCloseTo(contentRight, 0);
}

async function checkImage(frame, width, dimensions) {
  const image = frame.getByRole('img');
  const source = await image.getAttribute('src');
  await expect.poll(() => image.evaluate((img) => img.naturalWidth), {
    message: `Image loads: ${source}`,
    timeout: 15_000,
  }).toBeGreaterThan(0);
  await expect(image).toHaveCSS('object-fit', 'cover');
  await expect(image).toHaveCSS('object-position', '50% 50%');
  if (dimensions) {
    expect(await image.evaluate((img) => [img.naturalWidth, img.naturalHeight])).toEqual(dimensions);
  }
  const box = await checkSquare(frame, width);
  const imageBox = await image.boundingBox();
  const [innerWidth, innerHeight] = await frame.evaluate((element) => [
    element.clientWidth, element.clientHeight,
  ]);
  expect(Math.round(imageBox.width)).toBe(innerWidth);
  expect(Math.round(imageBox.height)).toBe(innerHeight);
  return box;
}

async function checkCatalog(page, width, height) {
  await enter(page, '商品资料');
  const cards = page.getByRole('region', { name: '商品资料' }).getByRole('article');
  await expect(cards).toHaveCount(4);
  const covers = await cards.locator('.product-cover').all();
  const first = await checkImage(covers[0], width);
  await expect(covers[0].getByRole('img')).toHaveAttribute('src', /detailed=true/);
  await checkSquare(cards.first(), width);
  await checkImage(covers[1], width);
  await expect(covers[2]).toContainText('暂无实拍');
  await expect(covers[3]).toContainText('图片加载失败');
  for (const cover of covers.slice(2)) {
    expect((await checkSquare(cover, width)).height).toBe(first.height);
  }
  const grid = page.locator('.products-grid');
  const columnCount = () => grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(' ').length);
  if (width >= 1280) {
    const expand = page.getByRole('button', { name: '展开侧栏' });
    await expect.poll(columnCount).toBe(width === 1600 ? 6 : 5);
    await expand.click();
    await expect.poll(columnCount).toBe(width === 1600 ? 5 : 4);
    if (width === 1280) await checkResultColumns(grid, cards, 4);
    await page.getByRole('button', { name: '收起侧栏' }).click();
    await expect.poll(columnCount).toBe(width === 1600 ? 6 : 5);
    const actions = await Promise.all((await cards.getByRole('button', { name: '用此商品制作' }).all())
      .map((button) => button.boundingBox()));
    expect(actions[0].y).toBe(actions[1].y);
    await page.setViewportSize({ width, height: 520 });
    expect((await covers[0].boundingBox()).height).toBe(first.height);
    await page.setViewportSize({ width, height });
  } else {
    await checkResultColumns(grid, cards, 2);
  }
  await expect(cards.nth(1).getByRole('heading')).toHaveAttribute('title', portrait.name);
  await expect(covers[0]).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: resolve(output, `catalog-${width}.png`) });
  const actions = cards.first().locator('.media-tile-actions');
  if (width >= 1280) {
    await page.mouse.move(0, 0);
    await expect(actions).toHaveCSS('opacity', '0');
    await cards.first().hover();
  }
  await expect(actions).toHaveCSS('opacity', '1');
  const detailsTrigger = cards.first().getByRole('button', { name: `查看资料：${product.name}` });
  await detailsTrigger.click();
  await expect(page.getByRole('dialog')).toContainText(product.name);
  await expect(page.getByRole('dialog').getByRole('img', { name: `${product.name}实拍 1` }))
    .toHaveCSS('object-fit', 'contain');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(detailsTrigger).toBeFocused();
  const preview = cards.first().getByRole('button', { name: '查看商品资料' });
  if (width < 1280) await preview.tap();
  else await preview.click();
  await expect(page.getByRole('dialog', { name: '商品资料' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preview).toBeFocused();
}

async function checkInspirationGallery(page, width) {
  await enter(page, '案例灵感');
  const gallery = page.getByRole('region', { name: '案例列表' });
  const cards = gallery.getByRole('article');
  const media = gallery.getByRole('group', { name: '案例媒体' });
  await expect(cards).toHaveCount(2);
  await expect(gallery.getByRole('combobox')).toHaveCount(0);
  await page.screenshot({ path: resolve(output, `case-gallery-${width}.png`), animations: 'disabled' });
  await gallery.getByRole('searchbox', { name: '搜索案例' }).fill('侧光');
  await expect(cards.getByRole('heading')).toHaveText('侧光构图');
  await media.getByRole('button', { name: '视频' }).click();
  await expect(gallery.getByText('暂无符合条件的案例。')).toBeVisible();
  await media.getByRole('button', { name: '图片' }).click();
  await expect(cards.getByRole('heading')).toHaveText('侧光构图');
}

async function checkLibrary(page, width, height) {
  const segments = page.getByRole('group', { name: '资产与交付视图' });
  await segments.getByRole('button', { name: '公司素材' }).click();
  const cards = page.locator('.library-gallery article');
  await expect(cards).toHaveCount(approved.length);
  const search = page.getByRole('searchbox', { name: '搜索资产' });
  const type = page.getByRole('combobox', { name: '素材类型' });
  await expect(page.locator('.library-controls').getByRole('combobox')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /更多筛选/ })).toHaveCount(0);
  const searchBox = await search.boundingBox();
  const typeBox = await type.boundingBox();
  expect(typeBox.x + typeBox.width).toBeLessThanOrEqual(width);
  if (width >= 1280) {
    const fieldBox = await page.locator('.library-controls .resource-search').boundingBox();
    expect(fieldBox.width).toBeLessThanOrEqual(290);
    expect(typeBox.x - (fieldBox.x + fieldBox.width)).toBeLessThanOrEqual(12);
    expect(typeBox.x).toBeGreaterThanOrEqual(searchBox.x + searchBox.width);
    expect(Math.abs(typeBox.y - searchBox.y)).toBeLessThan(6);
  } else {
    expect(typeBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
  }
  await search.fill(product.name);
  await expect(cards).toHaveCount(approved.length);
  await type.selectOption('video');
  await expect(cards).toHaveCount(0);
  await expect(page.getByText('没有符合条件的公司素材')).toBeVisible();
  await type.selectOption('image');
  await expect(cards).toHaveCount(approved.length);
  await type.selectOption('');
  await search.clear();
  const frames = cards.locator('.resource-art');
  for (const [index, dimensions] of Object.values(shapes).entries()) {
    await frames.nth(index).scrollIntoViewIfNeeded();
    await checkImage(frames.nth(index), width, dimensions);
  }
  await frames.nth(4).scrollIntoViewIfNeeded();
  await expect(frames.nth(4)).toContainText('图片加载失败');
  await expect(frames.nth(5)).toContainText('暂无预览');
  const first = await checkSquare(frames.first(), width);
  await checkSquare(cards.first(), width);
  for (const frame of await frames.all()) {
    expect((await checkSquare(frame, width)).height).toBe(first.height);
  }
  const longTitle = cards.nth(3).getByRole('heading');
  await expect(longTitle).toHaveCSS('text-overflow', 'ellipsis');
  await expect(longTitle).toHaveAttribute('title', approved[3].label);
  await expect(cards.first().getByRole('heading')).toHaveText('主图');
  await expect(cards.first()).not.toContainText(approved[0].label);
  const firstCard = await cards.first().boundingBox();
  if (width >= 1280) {
    expect(firstCard.width).toBeLessThanOrEqual(280);
    expect((await cards.nth(1).boundingBox()).y).toBe(firstCard.y);
    await page.setViewportSize({ width, height: 520 });
    expect((await frames.first().boundingBox()).height).toBe(first.height);
    await page.setViewportSize({ width, height });
  }
  await page.evaluate(() => document.scrollingElement.scrollTo(0, 0));
  await page.screenshot({ path: resolve(output, `library-${width}.png`), animations: 'disabled' });
  await search.fill('landscape-asset');
  await expect(cards).toHaveCount(1);
  expect((await frames.first().boundingBox()).width).toBe(first.width);
  await frames.first().click();
  const source = page.getByRole('dialog', { name: '公司素材详情' });
  await expect(source.getByRole('img', { name: approved[1].label }))
    .toHaveCSS('object-fit', 'contain');
  await page.keyboard.press('Escape');
  const preview = cards.first().getByRole('button', { name: '查看素材详情', exact: true });
  if (width >= 1280) await cards.first().hover();
  if (width < 1280) await preview.tap();
  else await preview.click();
  await expect(source.getByText('来源任务', { exact: true })).toBeVisible();
  await expect(source.getByText(`${approved[1].label} · V1`)).toBeVisible();
  await expect(source.getByText('输入依据', { exact: true })).toBeHidden();
  await source.getByText('来源与版本', { exact: true }).click();
  await expect(source.getByText('商品事实 V1 · 1 份商品实拍')).toBeVisible();
  await expect(source.getByText('历史成员')).toBeVisible();
  await source.getByText('来源与版本', { exact: true }).click();
  await expect(source.getByRole('button', { name: '引用至制作' })).toBeInViewport();
  await page.screenshot({ path: resolve(output, `library-source-${width}.png`), animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(preview).toBeFocused();
  const reference = cards.first().getByRole('button', { name: '引用至制作' });
  if (width < 1280) await reference.tap();
  else await reference.click();
  const target = page.getByRole('dialog', { name: '引用到当前制作' });
  await expect(target.getByRole('button', { name: '新建草稿并引用' })).toBeEnabled();
  await page.screenshot({ path: resolve(output, `library-reference-${width}.png`), animations: 'disabled' });
  await page.keyboard.press('Escape');
}

async function checkQuick(page, width, releasePreview, finishGeneration) {
  await enter(page, '全部任务');
  await page.getByRole('button', { name: `继续制作：${task.name}` }).click();
  const gallery = page.getByRole('region', { name: '创作结果' });
  const cards = gallery.getByRole('article');
  const frames = gallery.locator('.studio-art');
  const featured = page.getByRole('button', { name: '精选案例', exact: true });
  await featured.click();
  const inspiration = page.getByRole('dialog', { name: '精选案例', exact: true });
  const close = inspiration.getByRole('button', { name: '关闭', exact: true });
  await expect(close).toHaveCSS('width', '32px');
  await expect(close).toHaveCSS('border-color', 'rgba(0, 0, 0, 0)');
  await expect(close).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(inspiration.getByText('当前用途暂无可浏览的案例')).toBeVisible();
  const [field, dialog] = await Promise.all([
    inspiration.getByRole('searchbox', { name: '搜索案例名称或来源' }).boundingBox(),
    inspiration.boundingBox(),
  ]);
  expect(field.x).toBeGreaterThan(dialog.x);
  expect(field.x + field.width).toBeLessThan(dialog.x + dialog.width);
  expect(Math.round(dialog.x + dialog.width)).toBe(width);
  await page.screenshot({ path: resolve(output, `inspiration-${width}.png`), animations: 'disabled' });
  await close.click();
  await expect(inspiration).toBeHidden();
  await expect(featured).toBeFocused();
  await expect(frames).toHaveCount(approved.length + 1, { timeout: 15_000 });
  const grid = gallery.locator('.studio-result-grid');
  if (width > 700) {
    const availableWidth = await page.locator('.work-main').evaluate((main) => {
      const style = getComputedStyle(main);
      return main.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    });
    const studio = page.locator('.task-studio-quick');
    expect((await studio.boundingBox()).width).toBeCloseTo(availableWidth, 0);
    const collapsedColumns = width >= 1600 ? 6 : width >= 1280 ? 5 : 3;
    const expandedColumns = width >= 1600 ? 6 : width >= 1280 ? 4 : 3;
    await checkResultColumns(grid, cards, collapsedColumns);
    await checkSquare(cards.first(), width);
    const collapsedGrid = await grid.boundingBox();
    await page.getByRole('button', { name: '展开侧栏' }).click();
    await checkResultColumns(grid, cards, expandedColumns);
    await checkSquare(cards.first(), width);
    if (width >= 1280) {
      const expandedGrid = await grid.boundingBox();
      expect(expandedGrid.y).toBe(collapsedGrid.y);
      expect(expandedGrid.height).toBe(collapsedGrid.height);
    }
    await page.getByRole('button', { name: '收起侧栏' }).click();
    await checkResultColumns(grid, cards, collapsedColumns);
  } else {
    await checkResultColumns(grid, cards, width >= 640 ? 4 : 2);
  }
  if (quickLayoutOnly) return;
  await expect(frames.first()).toHaveAttribute('data-loading', 'true');
  const pending = await checkSquare(cards.first(), width);
  await expect(cards.first().getByRole('status')).toHaveText('生成中');
  await expect(cards.first().getByText('operator', { exact: true })).toBeVisible();
  for (const card of await cards.all()) {
    expect((await checkSquare(card, width)).height).toBeCloseTo(pending.height, 0);
  }
  const square = frames.nth(1);
  await square.scrollIntoViewIfNeeded();
  const beforeLoad = await checkSquare(square, width);
  expect(beforeLoad.height).toBeCloseTo(pending.height - 2, 0);
  expect(await square.getByRole('img').evaluate((img) => img.complete)).toBe(false);
  releasePreview();
  expect((await checkImage(square, width, shapes.square)).height).toBe(beforeLoad.height);
  for (const [index, dimensions] of Object.values(shapes).entries()) {
    await frames.nth(index + 1).scrollIntoViewIfNeeded();
    await checkImage(frames.nth(index + 1), width, dimensions);
  }
  await frames.nth(5).scrollIntoViewIfNeeded();
  await expect(frames.nth(5)).toContainText('图片加载失败');
  await expect(frames.nth(6)).toContainText('暂无预览');
  for (const frame of (await frames.all()).slice(1)) {
    expect((await checkSquare(frame, width)).height).toBeCloseTo(beforeLoad.height, 0);
  }
  await gallery.getByRole('heading', { name: '创作结果' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, `quick-${width}.png`), animations: 'disabled' });
  finishGeneration();
  await expect(gallery.locator('.studio-art-placeholder[data-loading="true"]')).toHaveCount(0);
  await expect(cards).toHaveCount(approved.length + 1);
  for (const card of await cards.all()) {
    expect((await checkSquare(card, width)).height).toBeCloseTo(pending.height, 0);
  }
  await gallery.getByRole('button', { name: `查看 ${approved[1].label}`, exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('img', { name: approved[1].label }))
    .toHaveCSS('object-fit', 'contain');
  await page.keyboard.press('Escape');
  await gallery.getByRole('button', { name: '对比', exact: true }).click();
  const firstChoice = gallery.getByRole('button', { name: `选择 ${approved[1].label}`, exact: true });
  const indicator = firstChoice.locator('span').first();
  await expect(firstChoice).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await expect(indicator).toHaveCSS('background-color', 'rgba(255, 255, 255, 0.85)');
  await expect(firstChoice).toHaveAttribute('aria-pressed', 'false');
  for (const item of approved.slice(1, 3)) {
    await gallery.getByRole('button', { name: `选择 ${item.label}`, exact: true }).click();
  }
  await expect(firstChoice).toHaveAttribute('aria-pressed', 'true');
  await expect(indicator).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(indicator.locator('svg')).toBeVisible();
  await firstChoice.scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(output, `quick-comparison-${width}.png`), animations: 'disabled' });
  await gallery.getByRole('button', { name: '并排对比', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('img', { name: approved[1].label }))
    .toHaveCSS('object-fit', 'contain');
  await page.keyboard.press('Escape');
}

async function checkDelivery(page, width) {
  await enter(page, '资产与交付');
  await page.getByRole('button', { name: '选择任务', exact: true }).click();
  await page.getByRole('button', { name: `查看交付：${task.name}` }).click();
  await expect(page.getByRole('region', { name: '切换交付任务' })).toBeHidden();
  const segments = page.getByRole('group', { name: '资产与交付视图' });
  const pending = page.getByText('第 1 轮 · 待审核', { exact: true });
  const status = page.getByRole('status').filter({ has: pending });
  const requirements = page.getByRole('button', { name: '查看交付要求' });
  const exportPack = page.getByRole('button', { name: '导出交付包', exact: true });
  const breadcrumb = page.getByRole('group', { name: '交付任务' });
  await expect(status).toHaveText(/第 1 轮 · 待审核.*1\/1 个位置已选/);
  await expect(exportPack).toBeDisabled();
  const [tabsBox, statusBox, requirementsBox] = await Promise.all([
    segments.boundingBox(), status.boundingBox(), requirements.boundingBox(),
  ]);
  if (width >= 1280) {
    const center = ({ y, height }) => y + height / 2;
    expect(center(statusBox)).toBeCloseTo(center(tabsBox), 0);
    expect(center(requirementsBox)).toBeCloseTo(center(tabsBox), 0);
    expect(statusBox.x).toBeGreaterThanOrEqual(tabsBox.x + tabsBox.width);
    expect(requirementsBox.x).toBeGreaterThanOrEqual(statusBox.x + statusBox.width);
  } else {
    expect(statusBox.y).toBeGreaterThanOrEqual(tabsBox.y);
    expect(requirementsBox.y).toBeGreaterThanOrEqual(statusBox.y + statusBox.height);
  }
  await expect(pending).toHaveCSS('background-color', 'rgb(58, 48, 32)');
  const taskTrigger = breadcrumb.getByRole('button', { name: task.name });
  const taskBox = await taskTrigger.boundingBox();
  expect(taskBox.x).toBeGreaterThanOrEqual(0);
  expect(taskBox.x + taskBox.width).toBeLessThanOrEqual(width);
  await page.evaluate(() => document.scrollingElement.scrollTo(0, 0));
  for (const control of [taskTrigger, requirements, exportPack, status]) {
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await page.screenshot({ path: resolve(output, `delivery-${width}.png`), animations: 'disabled' });
  await requirements.click();
  await expect(page.getByRole('dialog', { name: '当前交付要求' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(requirements).toBeFocused();
  await segments.getByRole('button', { name: '公司素材' }).click();
  await expect(status).toHaveCount(0);
  const deliveryTab = segments.getByRole('button', { name: '本次交付' });
  await deliveryTab.click();
  await expect(status).toBeVisible();
  await expect(deliveryTab).toBeFocused();
}

async function checkWorkspaceScroll(page, desktop, content, lastCard, control) {
  await expect(lastCard).toBeAttached();
  await expect(control).toBeInViewport({ ratio: 1 });
  const position = (locator) => locator.evaluate((element) => element.getBoundingClientRect().top);
  const initialControlTop = await position(control);
  const documentScroll = () => page.evaluate(() => document.scrollingElement.scrollTop);
  const localScroll = () => content.evaluate((element) => {
    let parent = element;
    while (parent && parent !== document.scrollingElement) {
      if (parent.scrollTop > 0) return parent.scrollTop;
      parent = parent.parentElement;
    }
    return 0;
  });
  const box = await content.boundingBox();
  const viewport = page.viewportSize();
  const x = box.x + box.width / 2;
  const y = (Math.max(box.y, 0) + Math.min(box.y + box.height, viewport.height)) / 2;
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 560);
  if (desktop) {
    const layout = await content.evaluate((element) => {
      const boxes = [];
      for (let parent = element; parent && parent !== document.body; parent = parent.parentElement) {
        const style = getComputedStyle(parent);
        boxes.push([parent.className, style.display, style.overflowY, parent.clientHeight, parent.scrollHeight,
          parent.childElementCount, style.gridTemplateRows]);
      }
      return boxes;
    });
    await expect.poll(localScroll, { message: `Expected local wheel scrolling. Layout: ${JSON.stringify(layout)}` })
      .toBeGreaterThan(0);
    expect(await documentScroll()).toBe(0);
    expect(await position(control)).toBe(initialControlTop);
    expect(await page.evaluate(() => document.scrollingElement.scrollHeight)).toBe(viewport.height);
  } else {
    await expect.poll(documentScroll).toBeGreaterThan(0);
    expect(await localScroll()).toBe(0);
    expect(await position(control)).toBeLessThan(initialControlTop);
  }
  await lastCard.scrollIntoViewIfNeeded();
  await expect(lastCard).toBeInViewport();
  if (desktop) {
    await expect(control).toBeInViewport({ ratio: 1 });
    expect(await documentScroll()).toBe(0);
  }
  await page.evaluate(() => document.scrollingElement.scrollTo(0, 0));
}

async function checkScrolling(page, desktop, width, height) {
  if (!quickOnly) {
    await enter(page, '商品资料');
    const products = page.locator('.products-grid');
    await checkWorkspaceScroll(page, desktop, products, products.getByRole('article').last(),
      page.getByRole('searchbox', { name: '搜索商品或 SKU' }));

    await enter(page, '案例灵感');
    const cases = page.getByRole('region', { name: '案例列表' }).locator('.resource-gallery');
    await checkWorkspaceScroll(page, desktop, cases, cases.getByRole('article').last(),
      page.getByRole('searchbox', { name: '搜索案例' }));

    await enter(page, '资产与交付');
    await page.getByRole('button', { name: '选择任务', exact: true }).click();
    await page.getByRole('button', { name: `查看交付：${task.name}` }).click();
    const checklist = page.locator('.delivery-position-grid');
    await checkWorkspaceScroll(page, desktop, checklist, checklist.getByRole('article').last(),
      page.getByRole('button', { name: '导出交付包', exact: true }));
    await page.getByRole('button', { name: '公司素材', exact: true }).click();
    const library = page.locator('.library-gallery');
    await checkWorkspaceScroll(page, desktop, library, library.getByRole('article').last(),
      page.getByRole('searchbox', { name: '搜索资产' }));
  }

  await enter(page, '全部任务');
  const table = page.getByRole('table', { name: '任务进度' });
  const pagination = page.getByRole('button', { name: '下一页', exact: true });
  const fixedControls = [
    page.getByRole('heading', { name: '全部任务', exact: true }),
    page.getByRole('button', { name: '新建制作', exact: true }),
    page.getByRole('group', { name: '任务范围' }),
    pagination,
  ];
  if (width > 900) fixedControls.push(table.getByRole('columnheader', { name: '任务 / 商品' }));
  await expect(pagination).toBeVisible();
  const controlPositions = () => Promise.all(fixedControls.map((control) => control.boundingBox()));
  const positions = await controlPositions();
  await checkWorkspaceScroll(page, true, table, table.locator('tbody tr').last(),
    page.getByRole('searchbox', { name: '搜索任务、商品或 SKU' }));
  expect(await controlPositions()).toEqual(positions);
  await pagination.click();
  await expect(table.getByRole('rowheader')).toHaveText(/第二页任务/);
  await page.getByRole('button', { name: '回到首页' }).click();

  await page.getByRole('button', { name: `继续制作：${task.name}` }).click();
  const results = page.locator('.studio-result-grid');
  const quickDesktop = width >= 701 && height >= 500;
  const taskBar = page.locator('.task-studio-bar');
  await expect(taskBar).toBeVisible();
  const originalTaskTop = await taskBar.evaluate((element) => element.getBoundingClientRect().top);
  await checkWorkspaceScroll(page, quickDesktop, results, results.getByRole('article').last(),
    page.getByRole('button', { name: '生成图片', exact: true }));
  const filters = page.getByRole('combobox', { name: '审核状态' });
  if (quickDesktop) {
    await expect(filters).toBeInViewport({ ratio: 1 });
    await expect(taskBar).toBeInViewport({ ratio: 1 });
    expect(await taskBar.evaluate((element) => element.getBoundingClientRect().top)).toBe(originalTaskTop);
    expect(await results.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  }
  await page.screenshot({ path: resolve(output, `scroll-quick-${width}x${height}.png`), animations: 'disabled' });
}

await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  executablePath: process.env.STUDIO_BROWSER_EXECUTABLE,
  timeout: 30_000,
});
try {
  const viewports = scrollOnly
    ? [[1440, 900], [1280, 600], [390, 800]]
    : [[1600, 760], [1280, quickLayoutOnly ? 600 : 760], [390, 640], [320, 640]];
  if (quickOnly && !scrollOnly) viewports.splice(2, 0, [900, 760]);
  if (quickLayoutOnly && !scrollOnly) viewports.splice(3, 0, [640, 640]);
  for (const [width, height] of viewports) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 1280 });
    const errors = [];
    let releasePreview;
    let generationFinished = false;
    const quickPreview = new Promise((resolve) => { releasePreview = resolve; });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.slice('/api/v1'.length);
      const json = (data) => route.fulfill({ json: data });
      if (path === '/me') return json(session);
      if (path === '/products') return json({
        items: scrollOnly ? scrollRows((i) => ({ ...product, id: `product-${i}`, sku: `SKU-${i}` }))
          : [product, portrait, noPhoto, brokenPhoto],
        next_cursor: null,
      });
      if (path === '/products/categories') return json([{ id: 'apparel', label: '鞋服', fields: [] }]);
      if (path === '/cases/featured') return json({ items: [], next_cursor: null });
      if (path === '/cases') {
        const row = (id, name, media = 'image') => ({
          id, name, category: 'apparel', source: '棚拍', media,
          usage_scope: null, usage_purposes: [], version: 1, file_version: 1,
        });
        const query = url.searchParams.get('q') ?? '';
        const media = url.searchParams.get('media');
        const items = scrollOnly ? scrollRows((i) => row(`case-${i}`, `棚拍案例 ${i}`))
          : [row('side-light', '侧光构图'), row('demo', '上身展示', 'video')];
        return json({ items: items.filter((item) => item.name.includes(query) && (!media || item.media === media)), next_cursor: null });
      }
      if (path.includes('/photos/broken')) return route.abort();
      if (path.includes('/photos/')) return route.fulfill({
        path: fixture(path.includes('landscape') ? 'sneaker-red.jpg' : 'jacket.jpg'),
      });
      if (path === '/tasks') {
        if (url.searchParams.has('cursor')) {
          return json({ items: [{ ...task, id: 'next-task', name: '第二页任务' }], next_cursor: null });
        }
        const items = scrollOnly ? [task, ...scrollRows((i) => ({
          ...task, id: `scroll-task-${i}`, name: `滚动测试任务 ${i + 1}`,
        }))] : [task];
        return json({ items, next_cursor: scrollOnly ? 'next-tasks' : null });
      }
      if (path === `/tasks/${task.id}`) return json(task);
      if (path === `/tasks/${task.id}/review-submission`) return json(submission);
      if (path === '/delivery-positions/main/adoption') return json(null);
      const archivedAssets = scrollOnly ? scrollRows((i) => ({
        ...approved[0], version_id: `scroll-${i}`, asset_id: `asset-${i}`, label: `素材 ${i}`,
      })) : approved;
      if (path === '/assets') return json(url.searchParams.get('task_id') ? [asset] : archivedAssets);
      if (path.endsWith('/source')) return json({
        task: task.name, product: `${product.name} · ${product.sku}`, referenceable: true,
        creator: 'retired-49cc11f6-9ab0-4e48-be67-39823d601fde', status: 'approved',
        template: '主图模板 · V2', evidence: '商品事实 V1 · 1 份商品实拍 · 0 份输入引用',
      });
      if (path.endsWith('/reference-targets')) return json([]);
      const selectedAsset = approved.find((item) => path === `/assets/${item.version_id}`);
      if (selectedAsset) return json({ ...selectedAsset, version: 2 });
      if (path === `/tasks/${task.id}/results`) {
        const result = generationFinished
          ? { ...asset, version_id: generating.version_id, status: 'candidate' }
          : generating;
        return json([...archivedAssets.map((item) => ({ ...item, version: 2 })), result]);
      }
      if (path.endsWith('/broken/preview')) return route.abort();
      const shape = path.match(/\/([^/]+)\/preview$/)?.[1];
      if (Object.hasOwn(shapes, shape)) {
        if (shape === 'square' && url.searchParams.get('source_version') === '2') await quickPreview;
        const [w, h] = shapes[shape];
        return route.fulfill({
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#497268"/></svg>`,
        });
      }
      if (path.endsWith('/preview')) return route.fulfill({ path: fixture('sneaker-red.jpg') });
      return json([]);
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    if (scrollOnly) {
      await checkScrolling(page, width >= 1280 && height > 600, width, height);
      expect(errors).toEqual([]);
      await page.close();
      console.log(`Workspace scrolling passed at ${width}x${height}`);
      continue;
    }
    if (!quickOnly) {
      await checkCatalog(page, width, height);
      console.log(`Catalog layout passed at ${width} px`);
      await checkDelivery(page, width);
      console.log(`Delivery layout passed at ${width} px`);
      await checkLibrary(page, width, height);
      console.log(`Company media layout passed at ${width} px`);
      await checkInspirationGallery(page, width);
      console.log(`Case gallery toolbar passed at ${width} px`);
    }
    if (!resourcesOnly) {
      try {
        await checkQuick(page, width, releasePreview, () => { generationFinished = true; });
      } catch (error) {
        await page.screenshot({ path: resolve(output, `quick-failure-${width}.png`) });
        throw error;
      }
      console.log(`Quick results layout passed at ${width} px`);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
    await page.close();
  }
  console.log('Screenshots:', output);
} finally {
  await browser.close();
}
