import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Session } from '../src/features/auth/session';
import { StudioResults } from '../src/features/tasks/StudioResults';

afterEach(cleanup);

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

test('places the original image download before deletion for a completed candidate', () => {
  render(<StudioResults taskId="task" scope="mine" session={session} results={[image]} />);
  const card = within(screen.getByRole('article'));
  const download = card.getByRole('link', { name: '下载原图' });
  const remove = card.getByRole('button', { name: '删除结果' });
  expect(download).toHaveAttribute('download');
  expect(download).toHaveAttribute('href',
    '/api/v1/tasks/task/results/draft-image/download?file_version=2&source_version=3');
  expect(download.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('keeps the download available when the version is protected from deletion', () => {
  const protectedImage = { ...image, removal: 'under_review' } as const;
  render(<StudioResults taskId="task" scope="mine" session={session} results={[protectedImage]} />);
  expect(screen.getByRole('link', { name: '下载原图' })).toBeVisible();
  expect(screen.queryByRole('button', { name: '删除结果' })).not.toBeInTheDocument();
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
  expect(screen.queryByRole('link', { name: '下载原图' })).not.toBeInTheDocument();
});
