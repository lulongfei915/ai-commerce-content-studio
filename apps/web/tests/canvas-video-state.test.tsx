import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Canvas, CanvasNode } from '../src/features/canvas/api';
import { projectNodes } from '../src/features/canvas/graph';
import { defaults, type Draft } from '../src/features/creation/api';
import { executionStatus, useImageExecution } from '../src/features/creation/useImageExecution';
import type { Task } from '../src/features/tasks/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('shows the copyright restriction and how to resolve it for a failed Seedance video', () => {
  expect(executionStatus('video', {
    status: 'generation_failed', error: 'video_output_copyright_restricted',
    result_size: null, provider_status: 'failed',
  })).toBe('Seedance 因版权限制拦截了视频，请调整提示词或使用有授权的素材后重新生成');
});

test('reload and reconnect query the original video execution without posting a new task', async () => {
  const draft: Draft = {
    id: 'owner', task_id: 'task', product_id: 'product', purpose: 'video', entry: 'canvas',
    slot: 'primary', version: 1, prompt: '镜头平移', parameters: defaults, references: [],
    template_id: null, template_version: null, video_parameters: null,
  };
  const job = {
    id: 'original', media: 'video', submitted_by: 'creator',
    outputs: [{ id: 'output', status: 'generating', provider_id: 'provider-task' }],
  };
  let online = true;
  const network = vi.fn(async (path: string, init?: RequestInit) => {
    expect(init?.method ?? 'GET').toBe('GET');
    if (!online) throw new TypeError('network offline');
    return path.endsWith('/creations/owner/executions') ? Response.json([job]) :
      Response.json({ ...job, outputs: [{ ...job.outputs[0], status: 'saving' }] });
  });
  vi.stubGlobal('fetch', network);
  const { result } = renderHook(() => useImageExecution(draft, 'csrf'));
  await waitFor(() => expect(result.current.job?.id).toBe('original'));
  online = false;
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(result.current.syncIssues.owner).toBe(true));
  online = true;
  act(() => window.dispatchEvent(new Event('online')));
  await waitFor(() => expect(result.current.job?.outputs[0].status).toBe('saving'));
  expect(result.current.syncIssues.owner).toBe(false);
  expect(network.mock.calls.map(([path]) => path)).toEqual([
    '/api/v1/creations/owner/executions', '/api/v1/executions/original', '/api/v1/executions/original',
  ]);
});

test('video results stay on the owner while placed or downstream versions keep their IDs', () => {
  const owner: CanvasNode = { id: 'creation:owner', source_id: 'owner', kind: 'creation',
    media: 'video', label: '视频生成', status: 'draft', previewable: false, referenceable: false };
  const version = (id: string, status = 'approved'): CanvasNode => ({
    id: `result:${id}`, source_id: id, source_creation_id: 'owner', media: 'video',
    kind: 'result', label: id, status, previewable: status === 'approved',
    referenceable: status === 'approved', file_version: 1,
  });
  const canvas: Canvas = {
    nodes: [owner, version('failed', 'save_failed'), version('latest'), version('pinned'), version('linked')],
    edges: [{ id: 'reference', source: 'result:linked', target: 'creation:other', usage: 'product' }],
    creations: [], layout: { version: 1 }, viewport: null,
  };
  const task = { id: 'task', products: [] } as unknown as Task;
  const placed = new Map([['result:pinned', { x: 70, y: 70 }]]);
  const projected = projectNodes(canvas, placed, task);
  expect(projected.map(({ id }) => id)).toEqual(['creation:owner', 'result:pinned', 'result:linked']);
  expect(projected[0].data.videoResults?.map(({ node }) => node.id)).toEqual([
    'result:failed', 'result:latest', 'result:pinned', 'result:linked',
  ]);
  const hidden = new Map<string, { x: number; y: number; hidden?: true }>(placed);
  hidden.set('result:failed', { x: 0, y: 0, hidden: true });
  const restored = new Map([...placed, ['result:failed', { x: 0, y: 0 }]]);
  expect(projectNodes(canvas, hidden, task)[0].data.videoResults?.some(({ node }) => node.id === 'result:failed')).toBe(false);
  expect(projectNodes(canvas, restored, task).some(({ id }) => id === 'result:failed')).toBe(true);
});
