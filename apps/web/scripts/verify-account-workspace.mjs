/* global console, process, URL */
import { chromium, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const origin = process.env.STUDIO_ACCOUNT_TEST_URL ?? 'http://127.0.0.1:5199';
const password = process.env.STUDIO_ACCOUNT_TEST_PASSWORD;
if (!password || new URL(origin).hostname !== '127.0.0.1') {
  throw new Error('Use a local test workspace with two test accounts.');
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const nav = page.getByRole('navigation', { name: '工作区' });
  const editor = page.getByRole('region', { name: '快捷创作' });
  const prompt = editor.getByRole('textbox', { name: '提示词' });
  const removeImage = editor.getByRole('button', { name: '移除图片 1' });
  const accountA = 'workspace-test-a';
  const accountB = 'workspace-test-b';
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let session;

  async function landing() {
    await expect(nav.getByRole('button', { name: '全部任务' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: '全部任务' })).toBeVisible();
    await expect(editor).toHaveCount(0);
  }

  async function login(account) {
    await page.getByLabel('账号', { exact: true }).fill(account);
    await page.getByLabel('密码', { exact: true }).fill(password);
    await page.getByRole('button', { name: '登录', exact: true }).click();
    await landing();
    session = await api('/me');
    expect(session.email).toBe(account);
  }

  async function logout() {
    await page.getByRole('button', { name: /账号菜单/ }).click();
    await page.getByRole('menuitem', { name: /退出登录/ }).click();
    await expect(page.getByRole('dialog', { name: '造物 Studio' })).toBeVisible();
  }

  async function api(path, data, status = data ? 201 : 200) {
    const response = data
      ? await page.request.post(`${origin}/api/v1${path}`, {
        data,
        headers: { 'X-CSRF-Token': session.csrf_token, Origin: origin },
      })
      : await page.request.get(`${origin}/api/v1${path}`);
    expect(response.status(), await response.text()).toBe(status);
    if (status < 400) return response.json();
  }

  await page.goto(origin);
  await login(accountA);
  const suffix = Date.now();
  const product = await api('/products', {
    sku: `WORKSPACE-${suffix}`, name: '咖啡杯测试商品', category: 'apparel',
  });
  const task = await api('/tasks', {
    product_ids: [product.id], contents: ['main'], name: `双账号验收 ${suffix}`,
  });
  const path = `/tasks/${task.id}/creations`;
  const input = { product_id: product.id, purpose: 'main' };
  const firstPrompt = 'A 账号的棚拍提示词';
  const secondPrompt = 'B 账号的生活场景提示词';
  const mine = await api(path, { ...input, prompt: firstPrompt });
  const select = () => page.getByRole('button', { name: `用快捷生成继续：${task.name}` }).click();

  await page.reload();
  await landing();
  await select();
  await expect(prompt).toHaveText(firstPrompt);
  await expect(editor.getByRole('button', { name: '参考素材' })).toBeEnabled();
  await editor.getByLabel('本地上传文件').setInputFiles(
    fileURLToPath(new URL('../src/features/tasks/sneaker-white.jpg', import.meta.url)),
  );
  await expect(removeImage).toBeVisible();
  await expect.poll(() => editor.locator('.studio-material-row img').evaluate(
    image => image.naturalWidth,
  )).toBeGreaterThan(0);

  await logout();
  await login(accountB);
  await nav.getByRole('button', { name: '快捷生成' }).click();
  await expect(page.getByRole('heading', { name: '请选择制作任务' })).toBeVisible();
  await expect(editor).toHaveCount(0);
  await page.getByRole('button', { name: '查看全部任务' }).click();
  await select();
  await expect(prompt).toHaveText('');
  await expect(removeImage).toHaveCount(0);
  await expect(editor.getByRole('button', { name: '生成图片' })).toBeDisabled();
  await api(`/creations/${mine.id}`, undefined, 404);
  const theirs = await api(path, { ...input, prompt: secondPrompt });
  expect(theirs.id).not.toBe(mine.id);
  await page.reload();
  await landing();
  await select();
  await expect(prompt).toHaveText(secondPrompt);

  await logout();
  await login(accountA);
  await select();
  await expect(prompt).toHaveText(firstPrompt);
  await expect(removeImage).toBeVisible();
  expect(errors).toEqual([]);
  console.log('Two accounts verified in one browser: landing, explicit task selection, and personal drafts.');
} finally {
  await browser.close();
}
