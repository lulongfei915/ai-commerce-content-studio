import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { TaskResult } from '../src/features/creation/results';
import type { Draft } from '../src/features/creation/api';
import type { BatchExecution } from '../src/features/creation/useBatchProgress';
import { BatchOutputs } from '../src/features/creation/BatchOutputs';
import { BatchCreation } from '../src/features/creation/BatchCreation';
import type { Session } from '../src/features/auth/session';
import type { Task } from '../src/features/tasks/api';

const task: Task = {
  id: 'task', name: '咖啡杯', status: 'draft', version: 1, products: [], positions: [],
};
const session: Session = {
  role: 'admin', csrf_token: 'test', permissions: ['view', 'create'],
  email: 'admin@example.test', user_id: 'admin', tenant: { id: 't', name: '造物', slug: 't' },
};
const draft: Draft = {
  id: 'draft', task_id: task.id, version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
  entry: 'batch', slot: 'draft', parameters: { provider: 'ark', model: 'seedream-5.5', ratio: '1:1', resolution: '1K', count: 1 },
  references: [], template_id: null, template_version: null, video_parameters: null,
};
const asset = {
  task_id: task.id, purpose: 'main', asset_id: 'asset', version_id: 'output', version: 1,
  creation_id: draft.id, execution_id: 'job', created_by: session.user_id, product_id: 'cup',
  label: '咖啡杯.png', media: 'image', status: 'pending_review', file_id: 'file', file_version: 1,
  previewable: false, referenceable: false, removal: 'allowed',
} as TaskResult;

function renderOutputs(output: BatchExecution['execution']['outputs'][number], onDelete = vi.fn(), result = asset) {
  const row: BatchExecution = {
    item_id: draft.id,
    execution: { id: 'job', media: 'image', submitted_by: session.user_id, outputs: [output] },
  };
  render(<BatchOutputs row={row} draft={draft} task={task} session={session} busy={false}
    results={output.deleted ? [] : [result]} resultsError={false} refreshResults={() => {}}
    onAction={() => {}} onDelete={onDelete} />);
  return onDelete;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('loads the detailed rendition for a large batch result preview', () => {
  renderOutputs({
    id: 'output', status: 'pending_review', fee_state: 'unverified', error: null,
    provider_id: null, reserved_cents: 0, actual_cents: null, deleted: false,
  }, undefined, { ...asset, previewable: true });

  expect(screen.getByRole('img', { name: asset.label }).getAttribute('src')).toContain('detailed=true');
});

test('lets an operator delete a generated result from its batch output card', () => {
  const onDelete = renderOutputs({
    id: 'output', status: 'pending_review', fee_state: 'unverified', error: null,
    provider_id: null, reserved_cents: 0, actual_cents: null, deleted: false,
  });

  fireEvent.click(screen.getByRole('button', { name: '删除结果' }));
  expect(onDelete).toHaveBeenCalledWith(asset);
});

test('removes a result card when that output was deleted elsewhere', () => {
  renderOutputs({
    id: 'output', status: 'pending_review', fee_state: 'unverified', error: null,
    provider_id: null, reserved_cents: 0, actual_cents: null, deleted: true,
  });

  expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
});

test.each([1, 2])('downloads only the %i selected batch results directly as a ZIP', async (count) => {
  const secondDraft = { ...draft, id: 'second' };
  const result = { ...asset, downloadable: true };
  const second = { ...result, version_id: 'output2', creation_id: secondDraft.id, execution_id: 'job2' };
  const removed = { ...result, version_id: 'removed' };
  const restricted = { ...result, version_id: 'restricted', downloadable: false };
  const old = { ...result, version_id: 'old', execution_id: 'superseded-job' };
  const archive = vi.fn<(_body: unknown) => Response>(() =>
    new Response('zip data', { headers: { 'Content-Type': 'application/zip' } }),
  );
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:archive'; }
    static revokeObjectURL() {}
  });
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const output = (id: string, deleted = false) => ({ id, status: 'pending_review', deleted });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/creations?')) return Response.json([draft, secondDraft]);
    if (url.endsWith('/image/executions')) return Response.json([
      { item_id: draft.id, execution: { id: 'job', media: 'image', outputs: [
        output(result.version_id), output(removed.version_id, true), output(restricted.version_id),
      ] } },
      { item_id: secondDraft.id, execution: { id: 'job2', media: 'image', outputs: [output(second.version_id)] } },
    ]);
    if (url.endsWith('/results/batch-download')) return archive(JSON.parse(String(init?.body)));
    return Response.json({ count: 1, version: 1 });
  }));
  render(<BatchCreation task={{ ...task, positions: [
    { id: 'slot', product_id: draft.product_id, purpose: 'main', status: 'unfilled' },
  ] }} session={{ ...session, permissions: [...session.permissions, 'download'] }} categories={[]}
    results={[result, removed, restricted, old, second]} resultsError={false} refreshResults={() => {}}
    onDirty={() => {}} />);

  const firstRow = await screen.findByRole('checkbox', { name: '选择第 01 项结果' });
  const secondRow = screen.getByRole('checkbox', { name: '选择第 02 项结果' });
  const download = screen.getByRole('button', { name: /批量下载/ });
  expect(firstRow).not.toBeChecked();
  expect(secondRow).not.toBeChecked();
  expect(download).toBeDisabled();
  fireEvent.click(firstRow);
  if (count === 2) fireEvent.click(secondRow);
  fireEvent.click(download);
  expect(screen.queryByRole('dialog', { name: /批量下载/ })).not.toBeInTheDocument();
  expect(archive).toHaveBeenCalledWith({ items: [
    { version_id: 'output', file_version: 1, source_version: 1 },
    { version_id: 'output2', file_version: 1, source_version: 1 },
  ].slice(0, count) });
  expect(await screen.findByText(`已开始下载 ${count} 张原图`)).toBeVisible();
  expect(save.mock.instances[0]).toHaveAttribute('download', 'studio-originals.zip');
});

test('bulk deletion clears the selected generation row and its details', async () => {
  const second = { ...draft, id: 'second', prompt: '第二项' };
  const third = { ...draft, id: 'third', prompt: '已采用项' };
  const results = [asset,
    { ...asset, version_id: 'second-output', creation_id: second.id, execution_id: 'job2' },
    { ...asset, version_id: 'locked', creation_id: third.id, execution_id: 'job3', removal: 'adopted' as const },
  ];
  const deleted: string[] = [];
  const refresh = vi.fn();
  vi.stubGlobal('matchMedia', () => ({
    matches: true, addEventListener() {}, removeEventListener() {},
  }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      deleted.push(url.split('/').at(-1)!);
      return new Response(null, { status: 204 });
    }
    if (url.includes('/creations?')) return Response.json([draft, second, third]);
    if (url.endsWith('/image/executions')) return Response.json(results.map((result) => ({
      item_id: result.creation_id,
      execution: { id: result.execution_id, media: 'image', outputs: [
        { id: result.version_id, status: 'pending_review', deleted: deleted.includes(result.version_id) },
      ] },
    })));
    return Response.json({ count: 1, version: 1 });
  }));
  render(<BatchCreation task={{ ...task, positions: [
    { id: 'slot', product_id: draft.product_id, purpose: 'main', status: 'unfilled' },
  ] }} session={session} categories={[]} results={results}
    resultsError={false} refreshResults={refresh} onDirty={() => {}} />);

  fireEvent.click(await screen.findByRole('checkbox', { name: '选择第 01 项结果' }));
  expect(screen.getByRole('complementary', { name: '第 01 项结果' })).toBeVisible();
  expect(screen.getByRole('checkbox', { name: '选择第 03 项结果' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '批量删除' }));
  expect(screen.getByRole('dialog', { name: '批量删除结果' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
  expect(await screen.findByText('已删除 1 份结果')).toBeVisible();
  expect(deleted).toEqual(['output']);
  const list = within(screen.getByRole('list', { name: '生成项清单' }));
  expect(list.queryByText('白底')).not.toBeInTheDocument();
  expect(list.getByText('第二项')).toBeVisible();
  expect(list.getByText('已采用项')).toBeVisible();
  expect(list.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('已完成 2')).toBeVisible();
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  expect(refresh).toHaveBeenCalled();
});

test.each([
  { previousResult: false, count: 1, first: '第二项' },
  { previousResult: true, count: 2, first: '白底' },
])('loading a batch item with deleted results and previousResult=$previousResult', async ({
  previousResult, count, first,
}) => {
  const second = { ...draft, id: 'second', prompt: '第二项' };
  vi.stubGlobal('matchMedia', () => ({
    matches: true, addEventListener() {}, removeEventListener() {},
  }));
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.includes('/creations?')) return Response.json([draft, second]);
    if (url.endsWith('/image/executions')) return Response.json([
      { item_id: draft.id, execution: { id: 'older-job', media: 'image', outputs: [
        { id: 'older-output', status: 'pending_review', deleted: !previousResult },
      ] } },
      { item_id: draft.id, execution: { id: 'job', media: 'image', outputs: [
        { id: 'output', status: 'pending_review', deleted: true },
      ] } },
      { item_id: second.id, execution: { id: 'job2', media: 'image', outputs: [
        { id: 'second-output', status: 'pending_review', deleted: false },
      ] } },
    ]);
    return Response.json({ count: 1, version: 1 });
  }));
  render(<BatchCreation task={{ ...task, positions: [
    { id: 'slot', product_id: draft.product_id, purpose: 'main', status: 'unfilled' },
  ] }} session={session} categories={[]} results={[]} resultsError={false}
    refreshResults={() => {}} onDirty={() => {}} />);

  expect(await screen.findByText(`已完成 ${count}`)).toBeVisible();
  const list = within(screen.getByRole('list', { name: '生成项清单' }));
  expect(list.getAllByRole('listitem')).toHaveLength(count);
  expect(within(list.getAllByRole('listitem')[0]).getByText(first)).toBeVisible();
  expect(screen.getByRole('complementary', { name: '第 01 项结果' })).toBeVisible();
});

test('deleting a single output keeps the row until the last result and can be undone', async () => {
  const results = [asset, { ...asset, version_id: 'extra-output', label: '侧面.png' }];
  const deleted = new Set<string>();
  vi.stubGlobal('matchMedia', () => ({
    matches: true, addEventListener() {}, removeEventListener() {},
  }));
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') {
      deleted.add(url.split('/').at(-1)!);
      return new Response(null, { status: 204 });
    }
    if (url.endsWith('/restore')) {
      deleted.delete(url.split('/').at(-2)!);
      return new Response(null, { status: 204 });
    }
    if (url.includes('/creations?')) return Response.json([draft]);
    if (url.endsWith('/image/executions')) return Response.json([
      { item_id: draft.id, execution: { id: 'job', media: 'image', outputs: results.map((result) => ({
        id: result.version_id, status: 'pending_review', deleted: deleted.has(result.version_id),
      })) } },
    ]);
    return Response.json({ count: 1, version: 1 });
  }));
  render(<BatchCreation task={{ ...task, positions: [
    { id: 'slot', product_id: draft.product_id, purpose: 'main', status: 'unfilled' },
  ] }} session={session} categories={[]} results={results} resultsError={false}
    refreshResults={() => {}} onDirty={() => {}} />);

  const panel = within(await screen.findByRole('complementary'));
  fireEvent.click(panel.getAllByRole('button', { name: '删除结果' })[0]);
  await waitFor(() => expect(panel.getAllByRole('button', { name: '删除结果' })).toHaveLength(1));
  expect(screen.getByText('已完成 1')).toBeVisible();
  fireEvent.click(panel.getByRole('button', { name: '删除结果' }));
  expect(await screen.findByText('暂无生成项')).toBeVisible();
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  expect(screen.queryByText(/已完成 \d/)).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('button', { name: '撤销删除' }).at(-1)!);
  expect(await screen.findByText('已完成 1')).toBeVisible();
  expect(deleted).toEqual(new Set(['output']));
});
