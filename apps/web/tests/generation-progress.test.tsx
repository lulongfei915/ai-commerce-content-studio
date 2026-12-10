import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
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

test('batch list reports selected draft items without selecting submitted items', () => {
  const draft: Draft = {
    id: 'draft', task_id: 'task', version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
    entry: 'batch', slot: 'draft', parameters: defaults, references: [], template_id: null,
    template_version: null, video_parameters: null,
  };
  const submitted = { ...draft, id: 'submitted' };
  const submittedRow = { ...execution('queued'), item_id: submitted.id };
  const onToggleItem = vi.fn();
  render(<BatchList task={{ id: 'task', name: '咖啡杯', status: 'draft', version: 1, products: [], positions: [] }}
    items={[draft, submitted]} rows={[submittedRow]} results={[]} busy={false} canCreate
    onOpen={() => {}} onRecord={() => {}} onCopy={() => {}} onImport={() => {}} onRemove={() => {}}
    selectedItems={[]} onToggleItem={onToggleItem} />);

  const draftCheckbox = screen.getByRole('checkbox', { name: '选择第 01 项' });
  fireEvent.click(draftCheckbox);
  expect(onToggleItem).toHaveBeenCalledWith(draft, true);
  expect(screen.queryByRole('checkbox', { name: '选择第 02 项' })).not.toBeInTheDocument();
});

test('offers prompt editing and another run for an already submitted batch item', () => {
  const draft: Draft = {
    id: 'draft', task_id: 'task', version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
    entry: 'batch', slot: 'draft', parameters: defaults, references: [], template_id: null,
    template_version: null, video_parameters: null,
  };
  const onEditPrompt = vi.fn();
  render(<BatchList task={{ id: 'task', name: '咖啡杯', status: 'draft', version: 1, products: [], positions: [] }}
    items={[draft]} rows={[execution('pending_review')]} results={[]} busy={false} canCreate
    onOpen={() => {}} onRecord={() => {}} onCopy={() => {}} onImport={() => {}} onRemove={() => {}}
    onEditPrompt={onEditPrompt} />);

  fireEvent.click(screen.getByRole('button', { name: '第 01 项更多操作' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '编辑', exact: true }));

  expect(onEditPrompt).toHaveBeenCalledWith(draft, expect.any(HTMLButtonElement));
});

test('offers deletion of completed results from a submitted item menu', () => {
  const draft: Draft = {
    id: 'draft', task_id: 'task', version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
    entry: 'batch', slot: 'draft', parameters: defaults, references: [], template_id: null,
    template_version: null, video_parameters: null,
  };
  const row = execution('pending_selection');
  const onDeleteResults = vi.fn();
  vi.stubGlobal('confirm', vi.fn(() => true));
  const result = {
    version_id: 'output', creation_id: draft.id, execution_id: row.execution.id,
    removal: 'allowed',
  } as unknown as import('../src/features/creation/results').TaskResult;
  render(<BatchList task={{ id: 'task', name: '咖啡杯', status: 'draft', version: 1, products: [], positions: [] }}
    items={[draft]} rows={[row]} results={[result]} busy={false} canCreate
    onOpen={() => {}} onRecord={() => {}} onCopy={() => {}} onImport={() => {}} onRemove={() => {}}
    onDeleteResults={onDeleteResults} />);

  fireEvent.click(screen.getByRole('button', { name: '第 01 项更多操作' }));
  fireEvent.click(screen.getByRole('menuitem', { name: '删除已完成结果' }));
  expect(onDeleteResults).toHaveBeenCalledWith(draft, row);
});

test('marks the batch item when every result has been deleted', () => {
  const draft: Draft = {
    id: 'draft', task_id: 'task', version: 1, prompt: '白底', product_id: 'cup', purpose: 'main',
    entry: 'batch', slot: 'draft', parameters: defaults, references: [], template_id: null,
    template_version: null, video_parameters: null,
  };
  const row = execution('pending_review');
  row.execution.outputs[0].deleted = true;
  render(<BatchList task={{ id: 'task', name: '咖啡杯', status: 'draft', version: 1, products: [], positions: [] }}
    items={[draft]} rows={[row]} results={[]} busy={false} canCreate={false}
    onOpen={() => {}} onRecord={() => {}} onCopy={() => {}} onImport={() => {}} onRemove={() => {}} />);

  expect(screen.getByText('作品已删除')).toBeVisible();
  expect(screen.queryByText('1/1 份完成')).not.toBeInTheDocument();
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
