import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { QuickParameters } from '../src/features/creation/QuickParameters';
import { BatchPublicSettings } from '../src/features/creation/BatchPublicFields';
import { defaults } from '../src/features/creation/api';

const value = { prompt: '商品棚拍', parameters: defaults };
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

test('batch public settings offer the same presets and retain the saved legacy values', async () => {
  const config = { version: 1, prompt: '', ratio: '1:1', resolution: '1.5K', count: 3 };
  const onChange = vi.fn();
  render(<BatchPublicSettings config={config} image busy={false} dirty={false} pending={[]}
    onChange={onChange} onSubmit={vi.fn()} />);
  const size = screen.getByRole('combobox', { name: '公共比例 / 清晰度' });
  expect(await within(size).findByRole('option', { name: '1:1 · 2K' })).toBeEnabled();
  expect(size).toHaveValue('1:1/1.5K');
  expect(within(size).getByRole('option', { name: /1.5K/ })).toBeDisabled();
  const group = screen.getByRole('group', { name: '每项生成张数' });
  expect(within(group).getAllByRole('button').map((button) => button.textContent))
    .toEqual(['1 张', '2 张', '4 张', '6 张']);
  expect(within(group).getByText(/当前 3 张/)).toBeVisible();
  fireEvent.click(within(group).getByRole('button', { name: '4 张' }));
  expect(onChange).toHaveBeenCalledWith({ ...config, count: 4 });
});
