import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { audioValues, CanvasAudioEditor } from '../src/features/canvas/CanvasAudio';
import type { AudioNode, AudioRun } from '../src/features/canvas/api';
import { CreationEditor } from '../src/features/creation/CreationEditor';
import { defaults, defaultVideo, type Draft } from '../src/features/creation/api';
import type { Product } from '../src/features/products/api';
import { apiPrefix } from '../src/shared/api/client';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const product: Product = {
  id: 'cup', name: '咖啡杯', sku: '001', category: 'home', version: 1,
  fact_version: 1, facts: {}, photos: [], readiness: {},
};
const draft: Draft = {
  id: 'draft', task_id: 'task', product_id: product.id, purpose: 'main',
  entry: 'canvas', slot: 'primary', version: 1, prompt: '咖啡杯',
  parameters: defaults, video_parameters: null, references: [],
  template_id: null, template_version: null,
};
const enter = { key: 'Enter', keyCode: 13 };
const noop = () => {};

test('canvas keeps reference sources together and company templates in creation settings', async () => {
  vi.stubGlobal('fetch', async (url: string) => Response.json(url.includes('/templates?') ? { items: [] } : []));
  render(<CreationEditor draft={draft} product={product} categories={[]} token="csrf"
    onSaved={noop} onBusy={noop} onEdit={noop} inCanvas
    imageExecution={{ job: undefined, inProgress: false, loadingHistory: false, jobs: {},
      submit: async () => {}, update: async () => {} }} />);
  expect(screen.queryByRole('button', { name: '更多素材' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '添加参考' }));
  expect(await screen.findByRole('menuitem', { name: '资产库' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: '公司素材' }));
  const assets = await screen.findByRole('dialog', { name: '引用公司素材' });
  expect(await within(assets).findByText('当前 SKU 暂无可引用的已批准图片')).toBeVisible();
  fireEvent.click(within(assets).getByRole('button', { name: '关闭' }));
  fireEvent.click(screen.getByRole('button', { name: '创作设置' }));
  const settings = screen.getByRole('dialog', { name: '创作设置' });
  expect(await within(settings).findByText('没有匹配当前品类和用途的已发布模板。')).toBeVisible();
});

test.each(['main', 'video'] as const)('Enter generates %s in the canvas editor', (purpose) => {
  const current = { ...draft, purpose, video_parameters: purpose === 'video' ? defaultVideo : null };
  const submit = vi.fn(async () => {});
  const onEdit = vi.fn();
  vi.stubGlobal('fetch', async () => Response.json([]));
  const editor = (loadingHistory: boolean) => <CreationEditor draft={current} product={product}
    categories={[]} token="csrf" onSaved={noop} onBusy={noop} onEdit={onEdit} inCanvas
    imageExecution={{ inProgress: false, loadingHistory, job: undefined, jobs: {}, submit, update: async () => {} }} />;
  const page = render(editor(true));
  const prompt = screen.getByRole('textbox', { name: '提示词' });
  fireEvent.keyDown(prompt, enter);
  expect(submit).not.toHaveBeenCalled();

  page.rerender(editor(false));
  fireEvent.keyDown(prompt, { ...enter, repeat: true });
  fireEvent.keyDown(prompt, { ...enter, isComposing: true });
  fireEvent.keyDown(prompt, { ...enter, keyCode: 229 });
  fireEvent.keyDown(prompt, { ...enter, ctrlKey: true });
  expect(submit).not.toHaveBeenCalled();
  expect(onEdit).not.toHaveBeenCalled();

  fireEvent.keyDown(prompt, enter);
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(current);
});

test('audio uses Shift+Enter for a newline and Enter to submit the form', async () => {
  const node: AudioNode = {
    id: 'audio', product_id: product.id, version: 1, prompt: '咖啡杯',
    runs: [],
    parameters: {
      model: 'doubao-seed-audio-1-5-261128', output_format: 'wav', sample_rate: 44100,
      speech_rate: 0, pitch_rate: 0, loudness_rate: 0, watermark: false,
    },
  };
  const run: AudioRun = {
    id: 'run', status: 'queued', error: null, updated_at: '2026-12-05T12:00:00Z',
    playable: false, submitted_by: 'operator',
  };
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => Response.json(run),
  );
  vi.stubGlobal('fetch', fetch);
  const onRefresh = vi.fn(async () => {});
  function AudioFixture() {
    const [values, change] = useState(() => audioValues(node));
    return <CanvasAudioEditor node={node} task="task" token="csrf" busy={false} values={values}
      onChange={(next) => change(next ?? audioValues(node))} onBusy={noop} onRefresh={onRefresh} />;
  }
  render(<AudioFixture />);
  const prompt = screen.getByRole('textbox', { name: '提示词' });
  fireEvent.keyDown(prompt, { ...enter, shiftKey: true });
  expect(prompt.textContent).toBe('\n咖啡杯');
  expect(fetch).not.toHaveBeenCalled();

  fireEvent.keyDown(prompt, enter);
  await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  expect(fetch).toHaveBeenCalledTimes(1);
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe(`${apiPrefix}/tasks/task/canvas/audio/audio/runs`);
  expect(init.method).toBe('POST');
  expect(JSON.parse(String(init.body))).toMatchObject({ prompt: '\n咖啡杯', expected_version: node.version });
});
