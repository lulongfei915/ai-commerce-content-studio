import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Session } from '../src/features/auth/session';
import { StudioResults } from '../src/features/tasks/StudioResults';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const session: Session = {
  csrf_token: 'csrf', permissions: ['view', 'create', 'download'], role: 'designer',
  user_id: 'operator', email: 'operator@example.test',
  tenant: { id: 'studio', name: 'Studio', slug: 'studio' },
};
const image = {
  version_id: 'draft-image', asset_id: 'asset', task_id: 'task', creation_id: 'draft',
  execution_id: 'execution', product_id: 'product', purpose: 'main', label: '棚拍成品',
  sku: 'SKU', version: 3, status: 'candidate', media: 'image',
  file_id: 'file', file_version: 2, previewable: true, referenceable: false,
  removal: 'allowed', downloadable: true,
} as const;

test('places download and deletion inside the result menu', () => {
  render(<StudioResults taskId="task" scope="mine" session={session} results={[image]} />);
  const card = within(screen.getByRole('article'));
  expect(card.queryByRole('link', { name: '下载原图' })).not.toBeInTheDocument();
  expect(card.queryByRole('button', { name: '删除结果' })).not.toBeInTheDocument();
  fireEvent.click(card.getByRole('button', { name: '更多操作' }));
  const menu = within(screen.getByRole('menu'));
  const download = menu.getByRole('link', { name: '下载原图' });
  const remove = menu.getByRole('menuitem', { name: '删除结果' });
  expect(download).toHaveAttribute('download');
  expect(download).toHaveAttribute('href',
    '/api/v1/tasks/task/results/draft-image/download?file_version=2&source_version=3');
  expect(download.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('keeps the download available when the version is protected from deletion', () => {
  const protectedImage = { ...image, removal: 'under_review' } as const;
  render(<StudioResults taskId="task" scope="mine" session={session} results={[protectedImage]} />);
  const more = screen.getByRole('button', { name: '更多操作' });
  fireEvent.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'true');
  expect(within(screen.getByRole('menu')).getByRole('link', { name: '下载原图' })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: '删除结果' })).not.toBeInTheDocument();
});

test('opens the same full image and original download from both preview controls', () => {
  render(<StudioResults taskId="task" scope="mine" session={session}
    results={[{ ...image, submitter_name: '运营同学' }]} />);
  const card = within(screen.getByRole('article'));
  const cardImage = card.getByRole('img', { name: image.label });
  expect(cardImage).toHaveAttribute(
    'src', '/api/v1/tasks/task/results/draft-image/preview?file_version=2&source_version=3&detailed=true',
  );
  expect(card.getByText('待选版')).toBeVisible();
  expect(card.queryByText('运营同学')).not.toBeInTheDocument();
  expect(card.queryByText('V3')).not.toBeInTheDocument();
  for (const name of ['查看 棚拍成品', '预览']) {
    const trigger = card.getByRole('button', { name });
    fireEvent.click(trigger);
    const dialog = within(screen.getByRole('dialog', { name: '棚拍成品' }));
    expect(dialog.getByRole('img', { name: image.label })).toHaveAttribute(
      'src', cardImage.getAttribute('src'),
    );
    expect(dialog.getByRole('link', { name: '下载原图' })).toHaveAttribute('href',
      '/api/v1/tasks/task/results/draft-image/download?file_version=2&source_version=3');
    expect(dialog.getByText('运营同学')).toBeVisible();
    expect(dialog.getByText('V3')).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: '关闭' }));
    expect(trigger).toHaveFocus();
  }
});

test('hides download for a colleague image and a saving output', () => {
  const colleague = { ...image, downloadable: false, removal: null };
  const saving = {
    ...image, version_id: 'saving', status: 'saving', file_id: null, file_version: null,
    downloadable: false, previewable: false, removal: null,
    progress: { index: 0, can_cancel: false, can_retry: false },
  };
  render(<StudioResults taskId="task" scope="team" session={session} results={[colleague, saving]} />);
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: '更多操作' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: '下载原图' })).not.toBeInTheDocument();
});

test('only downloads explicitly selected originals', async () => {
  const fetch = vi.fn(async () => new Response('archive', {
    headers: { 'Content-Type': 'application/zip' },
  }));
  vi.stubGlobal('fetch', fetch);
  const BrowserURL = URL;
  vi.stubGlobal('URL', class extends BrowserURL {
    static createObjectURL() { return 'blob:archive'; }
    static revokeObjectURL() {}
  });
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  render(<StudioResults taskId="task" scope="team" session={session} results={[
    image,
    { ...image, version_id: 'second', label: '产品细节' },
    { ...image, version_id: 'third', label: '另一个可下载结果' },
    { ...image, version_id: 'colleague', label: '同事图片', downloadable: false },
    { ...image, version_id: 'approved', label: '通过的图片', status: 'approved' },
  ]} status="candidate" />);

  const download = screen.getByRole('button', { name: '下载已选' });
  fireEvent.click(download);
  expect(download).toBeDisabled();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '选择 棚拍成品' }));
  fireEvent.click(screen.getByRole('button', { name: '选择 产品细节' }));
  expect(screen.getByRole('button', { name: '下载已选（2）' })).toBe(download);
  fireEvent.click(download);
  expect(fetch).toHaveBeenCalledWith('/api/v1/tasks/task/results/batch-download', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ items: [
      { version_id: 'draft-image', file_version: 2, source_version: 3 },
      { version_id: 'second', file_version: 2, source_version: 3 },
    ] }),
  }));
  const notice = await screen.findByRole('status');
  expect(notice).toHaveTextContent('已开始下载 2 张原图');
  expect(notice.closest('header')).toBeNull();
  expect(save.mock.instances[0]).toHaveAttribute('download', 'studio-originals.zip');
  expect(screen.queryByRole('button', { name: /^选择 / })).not.toBeInTheDocument();
  expect(download).toHaveFocus();
});

test('selection keeps valid picks when one expires and clears them when filters change', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({
    detail: { code: 'result_download_unavailable', item_id: 'second' },
  }), { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  render(<StudioResults taskId="task" scope="team" session={session} results={[
    image,
    { ...image, version_id: 'second', label: '产品细节' },
    { ...image, version_id: 'colleague', label: '同事图片', downloadable: false },
    { ...image, version_id: 'approved', label: '通过的图片', status: 'approved' },
  ]} status="candidate" onStatus={() => {}} />);

  fireEvent.click(screen.getByRole('button', { name: '下载已选' }));
  expect(screen.getAllByRole('button', { name: /^选择 / })).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: '全选' }));
  fireEvent.click(screen.getByRole('button', { name: '下载已选（2）' }));
  expect(fetch).toHaveBeenCalledWith('/api/v1/tasks/task/results/batch-download', expect.objectContaining({
    method: 'POST',
    body: JSON.stringify({ items: [
      { version_id: 'draft-image', file_version: 2, source_version: 3 },
      { version_id: 'second', file_version: 2, source_version: 3 },
    ] }),
  }));
  expect(await screen.findByRole('alert')).toHaveTextContent('产品细节');
  expect(screen.getByRole('button', { name: '选择 棚拍成品' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '选择 产品细节' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '下载已选（1）' })).toBeEnabled();
  fireEvent.change(screen.getByRole('combobox', { name: '审核状态' }), { target: { value: '' } });
  expect(screen.queryByRole('button', { name: /^选择 / })).not.toBeInTheDocument();
});
