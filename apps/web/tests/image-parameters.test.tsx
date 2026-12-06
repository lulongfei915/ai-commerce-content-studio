import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { ParametersFields } from '../src/features/creation/ParametersFields';
import { CanvasSpecs } from '../src/features/creation/CanvasSpecs';
import { QuickParameters } from '../src/features/creation/QuickParameters';
import { defaults } from '../src/features/creation/api';

it('keeps the sole image resolution visible and selected when changing aspect ratio', async () => {
  const sizes = [
    { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 },
    { ratio: '1:1', resolution: '2K', width: 2048, height: 2048 },
    { ratio: '16:9', resolution: '2K', width: 2560, height: 1440 },
  ];
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ model: defaults.model, sizes, max_outputs: 6 }),
  );
  function Form() {
    const [value, setValue] = useState({ parameters: defaults, prompt: '' });
    return <QuickParameters value={value} onChange={setValue} disabled={false} />;
  }
  try {
    render(<Form />);
    fireEvent.click(screen.getByRole('button', { name: '画面规格，1:1 · 1K · 1 张' }));
    const resolutions = await screen.findByRole('group', { name: '清晰度' });
    expect(within(resolutions).getByRole('button', { name: '1K', pressed: true })).toBeVisible();
    expect(within(resolutions).getByRole('button', { name: '2K', pressed: false })).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '16:9' }));

    const wideResolutions = screen.getByRole('group', { name: '清晰度' });
    expect(within(wideResolutions).getAllByRole('button')).toEqual([
      within(wideResolutions).getByRole('button', { name: '2K', pressed: true }),
    ]);
    expect(screen.getByText('2560 × 1440')).toBeVisible();
  } finally {
    cleanup();
    fetch.mockRestore();
  }
});

it('selects a GPT Image model, portrait size, and quality independently from Ark', async () => {
  const square = { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 };
  const portrait = { ratio: '3:4', resolution: '1.5K', width: 1152, height: 1536 };
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      model: 'seedream-5.5',
      max_outputs: 6,
      sizes: [square],
      models: [
        { provider: 'ark', model: 'seedream-5.5', label: 'Seedream 5.5', qualities: [], sizes: [square] },
        { provider: 'gpt-image', model: 'gpt-image-2', label: 'gpt-image-2',
          qualities: ['low', 'medium'], default_quality: 'low', sizes: [square, portrait] },
        { provider: 'gpt-image', model: 'gpt-image-2.6', label: 'gpt-image-2.6',
          qualities: ['low', 'high'], default_quality: 'low', sizes: [square, portrait] },
      ],
    }),
  );
  function Form() {
    const [value, setValue] = useState(defaults);
    return (
      <>
        <ParametersFields value={value} onChange={setValue} />
        <CanvasSpecs parameters={value}>{null}</CanvasSpecs>
        <output>{JSON.stringify(value)}</output>
      </>
    );
  }
  try {
    render(<Form />);
    fireEvent.change(await screen.findByLabelText('供应商'), { target: { value: 'gpt-image' } });
    fireEvent.change(screen.getByLabelText('模型'), { target: { value: 'gpt-image-2.6' } });
    fireEvent.change(screen.getByLabelText('比例 / 清晰度'), { target: { value: '3:4/1.5K' } });
    fireEvent.change(screen.getByLabelText('质量'), { target: { value: 'high' } });
    expect(screen.getByText(/图片参数/).parentElement).toHaveTextContent('gpt-image-2.6');
    expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toMatchObject({
      provider: 'gpt-image', model: 'gpt-image-2.6', ratio: '3:4', resolution: '1.5K',
      quality: 'high', count: 1,
    });
    fireEvent.change(screen.getByLabelText('供应商'), { target: { value: 'ark' } });
    expect(screen.queryByLabelText('质量')).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByRole('status').textContent ?? '')).toMatchObject({
      provider: 'ark', model: 'seedream-5.5', ratio: '1:1', resolution: '1K', quality: null,
    });
  } finally {
    fetch.mockRestore();
  }
});
