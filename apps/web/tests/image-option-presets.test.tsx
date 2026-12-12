import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { QuickParameters } from '../src/features/creation/QuickParameters';
import { BatchPublicSettings } from '../src/features/creation/BatchPublicFields';
import { defaults } from '../src/features/creation/api';

const value = { prompt: '商品棚拍', parameters: defaults };
const batchPath = '/tasks/task/batches/image';
const sizes = [
  { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 },
  { ratio: '1:1', resolution: '1.5K', width: 1536, height: 1536 },
  { ratio: '1:1', resolution: '2K', width: 2048, height: 2048 },
];

beforeEach(() => {
  vi.stubGlobal('fetch', async () => Response.json({
    model: defaults.model, max_outputs: 6, sizes, models: [],
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('canvas disables six outputs at ten reference images and keeps the other presets', async () => {
  const onChange = vi.fn();
  const props = { value, onChange, disabled: false, canvas: { onReset: vi.fn() }, imageReferenceCount: 10 };
  const { rerender } = render(<QuickParameters {...props} />);
  fireEvent.click(screen.getByRole('button', { name: /^画面规格/ }));
  const group = await screen.findByRole('group', { name: '生成张数' });
  expect(within(group).getAllByRole('button').map((button) => button.textContent))
    .toEqual(['1 张', '2 张', '4 张', '6 张']);
  expect(within(group).getByRole('button', { name: '6 张' })).toBeDisabled();
  expect(within(group).getByText(/合计最多 15 张/)).toBeVisible();
  fireEvent.click(within(group).getByRole('button', { name: '4 张' }));
  expect(onChange).toHaveBeenCalledWith({ ...value, parameters: { ...defaults, count: 4 } });
  rerender(<QuickParameters {...props} imageReferenceCount={9} />);
  expect(within(group).getByRole('button', { name: '6 张' })).toBeEnabled();
});

test.each([false, true])('preserves a legacy image size with delivery lock set to %s', async (locked) => {
  const parameters = { ...defaults, resolution: '1.5K' };
  const onChange = vi.fn();
  render(<QuickParameters value={{ ...value, parameters }} onChange={onChange} disabled={false}
    targetSpec={locked ? parameters : undefined} />);
  fireEvent.click(screen.getByRole('button', { name: /画面规格.*1.5K/ }));
  const group = screen.getByRole('group', { name: '画面规格' });
  expect(await within(group).findByText('1536 × 1536')).toBeVisible();
  expect(within(group).queryByRole('button', { name: '1.5K' })).not.toBeInTheDocument();
  if (locked) expect(within(group).getByText(/交付规格.*1.5K/)).toBeVisible();
  else expect(within(group).getByRole('button', { name: '2K' })).toBeEnabled();
  expect(onChange).not.toHaveBeenCalled();
});

test('batch public settings offer the quick image specs without an output count selector', async () => {
  const config = { version: 1, prompt: '', ratio: '1:1', resolution: '1.5K', count: 3 };
  const onChange = vi.fn();
  render(<BatchPublicSettings config={config} saved={config} path={batchPath} image token="test"
    busy={false} dirty={false} onBusy={vi.fn()} onChange={onChange} onSubmit={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: '画面规格，1:1 · 1.5K' }));
  const specs = screen.getByRole('group', { name: '画面规格' });
  expect(await within(specs).findByRole('group', { name: '画面比例' })).toBeVisible();
  expect(within(specs).getByText('1536 × 1536')).toBeVisible();
  expect(within(specs).queryByRole('button', { name: '1.5K' })).not.toBeInTheDocument();
  expect(screen.queryByText(/每项张数|生成张数/)).not.toBeInTheDocument();
  fireEvent.click(within(specs).getByRole('button', { name: '2K' }));
  expect(onChange).toHaveBeenCalledWith({ ...config, count: 1, resolution: '2K' });
});

test('batch public settings select GPT Image before offering its sizes and quality', async () => {
  const model = 'gpt-image-2.6-sunburst';
  vi.stubGlobal('fetch', async () => Response.json({
    model: defaults.model, max_outputs: 6, sizes, models: [
      { provider: 'ark', model: defaults.model, label: 'Seedream 5.5', qualities: [], sizes },
      { provider: 'gpt-image', model, label: model, qualities: ['low', 'medium', 'high'],
        default_quality: 'low', sizes: [
          sizes[0], { ratio: '9:16', resolution: '1K', width: 720, height: 1280 },
        ] },
    ],
  }));
  const onChange = vi.fn();
  const config = { version: 0, count: 1, prompt: '' };
  const props = { image: true, saved: config, path: batchPath, token: 'test', busy: false, dirty: false,
    onBusy: vi.fn(), onSubmit: vi.fn() };
  const { rerender } = render(<BatchPublicSettings {...props} config={config} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: /^生成模型/ }));
  fireEvent.click(await screen.findByRole('button', { name: model }));
  const selected = {
    ...config, provider: 'gpt-image' as const, model, ratio: '1:1', resolution: '1K', quality: 'low',
  };
  expect(onChange).toHaveBeenLastCalledWith(selected);
  rerender(<BatchPublicSettings {...props} config={selected} onChange={onChange} />);
  fireEvent.click(screen.getByRole('button', { name: /^画面规格/ }));
  const quality = screen.getByRole('group', { name: '生成质量' });
  expect(within(quality).getAllByRole('button').map((item) => item.textContent)).toEqual(['低', '中', '高']);
  fireEvent.click(within(quality).getByRole('button', { name: '高' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...selected, quality: 'high' });
  fireEvent.click(within(screen.getByRole('group', { name: '画面比例' })).getByRole('button', { name: '9:16' }));
  expect(onChange).toHaveBeenLastCalledWith({ ...selected, ratio: '9:16' });
});
