import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { CanvasComposer } from '../src/features/creation/CanvasComposer';
import { defaults, defaultVideo, type DraftEdits } from '../src/features/creation/api';
import { QuickParameters } from '../src/features/creation/QuickParameters';
import { VideoFields } from '../src/features/creation/VideoFields';
import { executionStatus } from '../src/features/creation/useImageExecution';
import type { ImageExecution } from '../src/features/creation/useImageExecution';
import { StudioImagePlaceholder } from '../src/features/tasks/StudioImagePlaceholder';
import { TemplateFields } from '../src/features/templates/TemplateFields';
import type { TemplateContent } from '../src/features/templates/api';

test('video settings only show resolutions supported by the configured model', async () => {
  vi.stubGlobal('fetch', async () => Response.json({
    models: [], video_models: ['seedance-2.0'],
    video_resolutions: { 'seedance-2.0': ['480p', '720p'] },
  }));
  try {
    const onChange = vi.fn();
    render(<>
      <QuickParameters value={{ prompt: '', parameters: defaults, video: defaultVideo }}
        onChange={onChange} disabled={false} canvas={{ onReset: vi.fn() }} />
      <VideoFields value={defaultVideo} onChange={onChange} />
    </>);
    fireEvent.click(screen.getByRole('button', { name: /画面规格/ }));
    const buttons = await screen.findByRole('group', { name: '清晰度' });
    expect(within(buttons).getAllByRole('button').map((item) => item.textContent))
      .toEqual(['480p', '720p']);
    const select = screen.getByRole('combobox', { name: '清晰度' });
    expect(within(select).getAllByRole('option').map((item) => item.textContent))
      .toEqual(['480p', '720p']);
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});

const videoCapabilities = {
  models: [], video_models: ['seedance-2.0', 'seedance-2.0-fast', 'seedance-2.0-mini'],
  video_resolutions: {
    'seedance-2.0': ['480p', '720p', '1080p', '4k'],
    'seedance-2.0-fast': ['480p', '720p'],
    'seedance-2.0-mini': ['480p', '720p'],
  },
};

test.each(['Fast', 'Mini'])('switches to Seedance 2.0 %s and drops unsupported 4K', async (tier) => {
  vi.stubGlobal('fetch', async () => Response.json(videoCapabilities));
  function Settings() {
    const [value, onChange] = useState<DraftEdits>({
      prompt: '', parameters: defaults, video: { ...defaultVideo, resolution: '4k' },
    });
    return <QuickParameters value={value} onChange={onChange} disabled={false} />;
  }
  try {
    render(<Settings />);
    fireEvent.click(screen.getByRole('button', { name: '生成模型，Seedance 2.0' }));
    fireEvent.click(await screen.findByRole('button', { name: `Seedance 2.0 ${tier}` }));
    expect(screen.getByRole('button', { name: `生成模型，Seedance 2.0 ${tier}` })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /画面规格/ }));
    const resolutions = within(screen.getByRole('group', { name: '清晰度' }));
    expect(resolutions.getByRole('button', { name: '720p', pressed: true })).toBeVisible();
    expect(resolutions.getAllByRole('button').map((item) => item.textContent))
      .toEqual(['480p', '720p']);
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});

test('video templates can select Mini and only show its supported resolutions', async () => {
  vi.stubGlobal('fetch', async () => Response.json(videoCapabilities));
  function Settings() {
    const [editor, setEditor] = useState<TemplateContent>({
      name: '视频模板', category: 'home', purpose: 'video', prompt: '',
      video_parameters: { ...defaultVideo, resolution: '1080p' },
    });
    return <TemplateFields editor={editor} setEditor={setEditor}
      categories={[]} busy={false} onCases={vi.fn()} />;
  }
  try {
    render(<Settings />);
    await screen.findByRole('option', { name: 'Seedance 2.0 Mini' });
    fireEvent.change(screen.getByRole('combobox', { name: '模型' }), {
      target: { value: 'seedance-2.0-mini' },
    });
    const resolution = screen.getByRole('combobox', { name: '清晰度' });
    expect(resolution).toHaveValue('720p');
    expect(within(resolution).getAllByRole('option').map((item) => item.textContent))
      .toEqual(['480p', '720p']);
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});

test('shows that a timed-out image needs confirmation and offers no blind retry', () => {
  const output = {
    id: 'timed-out',
    status: 'unknown',
    error: 'provider_timeout',
    provider_id: null,
    fee_state: 'unverified',
    reserved_cents: 10,
    actual_cents: null,
    deleted: false,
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

test('the video composer keeps queue controls and leaves failure reasons off the writing surface', async () => {
  const update = vi.fn(async () => {});
  const submit = vi.fn(async () => {});
  const noop = () => {};
  const values = { prompt: '咖啡杯', parameters: defaults, references: [], template_id: null, template_version: null };
  const output: NonNullable<ImageExecution['job']>['outputs'][number] = {
    id: 'output', status: 'queued', fee_state: 'reserved', reserved_cents: 0,
    error: null, provider_id: null, actual_cents: null, updated_at: '2026-12-03T05:36:20Z',
    deleted: false,
  };
  const composer = (current: typeof output) => <CanvasComposer draft={{
    ...values, id: 'draft', task_id: 'task', product_id: 'cup', purpose: 'video',
    entry: 'canvas', slot: 'primary', version: 1, video_parameters: null,
  }} token="csrf" sku="001" execution={{
    inProgress: current.status === 'queued', loadingHistory: false, jobs: {}, submit, update, job: {
      id: 'job', media: 'video', submitted_by: 'operator',
      outputs: [current],
    },
  }} values={{ ...values, video: defaultVideo }} busy={false} dangling={false} promptField={null} references={null}
    feedback={null} onSaved={noop} onInsertPreset={() => true} onRememberCaret={noop}
    onChangeParameters={noop} onTemplate={noop} onClearTemplate={noop} onCase={noop}
    onUpload={noop} onPhotos={noop} onLibrary={noop} onResetParameters={noop} onGenerate={async () => {}} />;
  const { rerender } = render(composer(output));
  const footer = within(screen.getByRole('group', { name: '生成设置' }));
  expect(footer.getByRole('button', { name: '排队中' })).toBeDisabled();
  expect(screen.queryByText('视频 1 · 排队中')).not.toBeInTheDocument();
  expect(screen.queryAllByText(/最近更新|执行详情|复制执行编号/)).toHaveLength(0);
  fireEvent.click(footer.getByRole('button', { name: '取消排队' }));
  await waitFor(() => expect(update).toHaveBeenCalledWith('/executions/job/cancel'));
  rerender(composer({ ...output, status: 'generation_failed', error: 'video_output_copyright_restricted' }));
  expect(screen.queryByText(/版权限制/)).not.toBeInTheDocument();
  expect(footer.getByRole('button', { name: '生成视频' })).toBeEnabled();
});

test('video result validation reports the specific reason', () => {
  expect(executionStatus('video', {
    status: 'result_unavailable', error: 'video_spec_mismatch',
  })).toBe('视频规格与提交参数不符');
});
