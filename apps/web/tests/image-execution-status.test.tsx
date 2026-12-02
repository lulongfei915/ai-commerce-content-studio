import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { CanvasComposer } from '../src/features/creation/CanvasComposer';
import { defaults, defaultVideo } from '../src/features/creation/api';
import { executionStatus } from '../src/features/creation/useImageExecution';
import { StudioImagePlaceholder } from '../src/features/tasks/StudioImagePlaceholder';

test('shows that a timed-out image needs confirmation and offers no blind retry', () => {
  const output = {
    id: 'timed-out',
    status: 'unknown',
    error: 'provider_timeout',
    provider_id: null,
    fee_state: 'unverified',
    reserved_cents: 10,
    actual_cents: null,
  };
  render(
    <StudioImagePlaceholder
      disabled={false}
      slot={{
        id: output.id,
        index: 0,
        media: 'image',
        work: { owner: 'draft', job: { id: 'job', media: 'image', submitted_by: 'operator', outputs: [output] }, output },
      }}
    />,
  );
  expect(screen.getByRole('status')).toHaveTextContent('图片服务响应超时，结果待核实');
  expect(screen.queryByRole('button', { name: '重试该步骤' })).not.toBeInTheDocument();
});

test('the video composer shows queue progress and cancellation in the submit footer', async () => {
  const update = vi.fn(async () => {});
  const submit = vi.fn(async () => {});
  const noop = () => {};
  const values = { prompt: '咖啡杯', parameters: defaults, references: [], template_id: null, template_version: null };
  render(<CanvasComposer draft={{
    ...values, id: 'draft', task_id: 'task', product_id: 'cup', purpose: 'video',
    entry: 'canvas', slot: 'primary', version: 1, video_parameters: null,
  }} token="csrf" sku="001" execution={{
    inProgress: true, loadingHistory: false, jobs: {}, submit, update, job: {
      id: 'job', media: 'video', submitted_by: 'operator',
      outputs: [{
        id: 'output', status: 'queued', fee_state: 'reserved', reserved_cents: 0,
        error: null, provider_id: null, actual_cents: null,
      }],
    },
  }} values={{ ...values, video: defaultVideo }} busy={false} dangling={false} promptField={null} references={null}
    feedback={null} onSaved={noop} onInsertPreset={() => true} onRememberCaret={noop}
    onChangeParameters={noop} onTemplate={noop} onClearTemplate={noop} onCase={noop}
    onUpload={noop} onPhotos={noop} onResetParameters={noop} onGenerate={async () => {}} />);
  const footer = within(screen.getByRole('group', { name: '生成设置' }));
  expect(footer.getByRole('button', { name: '排队中' })).toBeDisabled();
  expect(screen.queryByText('视频 1 · 排队中')).not.toBeInTheDocument();
  fireEvent.click(footer.getByRole('button', { name: '取消排队' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith('/executions/job/cancel'));
});

test('video result validation reports the specific reason', () => {
  expect(executionStatus('video', {
    status: 'result_unavailable', error: 'video_spec_mismatch',
  })).toBe('视频规格与提交参数不符');
});
