import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { BatchList } from '../src/features/creation/BatchList';
import { defaults, type Draft } from '../src/features/creation/api';
import { useBatchProgress, type BatchExecution } from '../src/features/creation/useBatchProgress';

function execution(status: string): BatchExecution {
  return {
    item_id: 'draft',
    execution: {
      id: 'job', media: 'image', submitted_by: 'operator',
      outputs: [{
        id: 'output', status, fee_state: 'reserved', error: null,
        provider_id: null, reserved_cents: 0, actual_cents: null,
        deleted: false,
      }],
    },
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test.each([
  ['queued', '排队中'],
  ['generating', '生成中'],
  ['saving', '保存中'],
  ['pending_review', '已完成'],
])('renders the actual %s stage in the batch list', (status, label) => {
  const draft: Draft = {
    id: 'draft', task_id: 'task', version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
    entry: 'batch', slot: 'draft', parameters: defaults, references: [], template_id: null,
    template_version: null, video_parameters: null,
  };
  render(<BatchList task={{ id: 'task', name: '咖啡杯', status: 'draft', version: 1, products: [], positions: [] }}
    items={[draft]} rows={[execution(status)]} selection={draft.id} results={[]}
    busy={false} canCreate={false} onOpen={() => {}} onRecord={() => {}} onCopy={() => {}}
    onImport={() => {}} onRemove={() => {}} />);
  expect(screen.getByText(label)).toBeVisible();
});

test('batch status polls only ask for results when a new output is available', async () => {
  vi.useFakeTimers();
  let status = 'queued';
  const fetch = vi.fn(async () => Response.json([execution(status)]));
  vi.stubGlobal('fetch', fetch);
  const events = vi.spyOn(window, 'dispatchEvent');
  renderHook(() => useBatchProgress('/batch', 'task', 'token'));
  await act(async () => {});
  for (const next of ['generating', 'saving', 'pending_review']) {
    status = next;
    await act(async () => vi.advanceTimersByTimeAsync(2100));
  }
  expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(4);
  const resultEvents = events.mock.calls.map(([event]) => event)
    .filter((event) => event.type === 'studio-results');
  expect(resultEvents).toHaveLength(1);
  expect((resultEvents[0] as CustomEvent).detail).toEqual({ taskId: 'task', versionIds: ['output'] });
});
