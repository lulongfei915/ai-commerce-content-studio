import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { CompanyAssetDialog } from '../src/features/creation/CompanyAssetPicker';
import { defaults, type Draft } from '../src/features/creation/api';
import type { TaskResult } from '../src/features/creation/results';

const draft: Draft = {
  id: 'draft', task_id: 'current', product_id: 'cup', purpose: 'main', entry: 'canvas',
  version: 2, prompt: '', slot: 'primary', parameters: defaults, references: [],
  template_id: null, template_version: null, video_parameters: null,
};
const item: TaskResult = {
  sku: 'CUP-001', product_id: 'cup', task_id: 'private-task-id', task_name: 'Coffee Launch',
  creation_id: 'old-draft', execution_id: 'job', asset_id: 'asset', version_id: 'result',
  version: 3, file_id: 'photo', file_version: 4, purpose: 'main', media: 'image',
  status: 'approved', previewable: true, referenceable: true,
  label: '2b09cd70-a7ca-450c-a9a6-8527460fad9f.png',
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('shows business metadata, searches by task name, and adds the fixed version', async () => {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  const updated = { ...draft, version: 3 };
  let request: unknown;
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path.includes('/assets?')) return Response.json([
      item,
      { ...item, version_id: 'revoked', status: 'revoked', task_name: 'Unavailable' },
      { ...item, version_id: 'self', creation_id: draft.id, task_name: 'Current draft' },
      { ...item, version_id: 'video', media: 'video', task_name: 'Video source' },
      { ...item, version_id: 'other', product_id: 'other', task_name: 'Other SKU' },
    ]);
    request = JSON.parse(String(init?.body));
    return Response.json(updated);
  });
  render(<CompanyAssetDialog draft={draft} token="token" onSaved={onSaved} onClose={onClose} />);
  const dialog = screen.getByRole('dialog', { name: '引用公司素材' });
  const search = within(dialog).getByRole('searchbox');
  expect(search).toHaveFocus();
  expect(await within(dialog).findByText('Coffee Launch')).toBeVisible();
  expect(within(dialog).getByText('CUP-001')).toBeVisible();
  expect(within(dialog).queryByText(/private-task-id|2b09cd70|Unavailable|Current draft|Video source|Other SKU/)).toBeNull();
  fireEvent.change(search, { target: { value: 'missing' } });
  expect(within(dialog).getByText('没有匹配的素材')).toBeVisible();
  fireEvent.change(search, { target: { value: ' coffee ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '添加参考' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
  expect(onClose).toHaveBeenCalledOnce();
  expect(request).toMatchObject({ kind: 'result', source_id: 'result', source_version: 3, file_version: 4 });
});

test('retries a failed query and marks a referenced version as already added', async () => {
  let reads = 0;
  vi.stubGlobal('fetch', async () => ++reads === 1
    ? Response.json({ detail: 'server_error' }, { status: 500 }) : Response.json([item]));
  render(<CompanyAssetDialog draft={{ ...draft, references: [{
    id: 'ref', kind: 'result', source_id: item.version_id, source_version: 3, file_version: 4,
    usage: 'expression', origin: 'independent', file_id: 'photo', label: '商品主图', media: 'image',
  }] }} token="token" onSaved={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: '重试' }));
  expect(await screen.findByRole('button', { name: '已添加' })).toBeDisabled();
});
