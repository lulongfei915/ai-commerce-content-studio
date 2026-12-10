import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { TaskResult } from '../src/features/creation/results';
import type { Draft } from '../src/features/creation/api';
import type { BatchExecution } from '../src/features/creation/useBatchProgress';
import { BatchOutputs } from '../src/features/creation/BatchOutputs';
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

function renderOutputs(output: BatchExecution['execution']['outputs'][number], onDelete = vi.fn()) {
  const row: BatchExecution = {
    item_id: draft.id,
    execution: { id: 'job', media: 'image', submitted_by: session.user_id, outputs: [output] },
  };
  render(<BatchOutputs row={row} draft={draft} task={task} session={session} busy={false}
    results={output.deleted ? [] : [asset]} resultsError={false} refreshResults={() => {}}
    onAction={() => {}} onDelete={onDelete} onRestore={vi.fn(async () => {})} />);
  return onDelete;
}

afterEach(cleanup);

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
