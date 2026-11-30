import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { TemplatePicker } from '../src/features/templates/TemplatePicker';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('an empty template picker offers close and preserves the option to remove an applied template', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })));
  const onClose = vi.fn();
  const onClear = vi.fn();
  render(<TemplatePicker category="apparel" purpose="main" hasPrompt busy={false} error=""
    onClose={onClose} onClear={onClear} onApply={vi.fn()} />);
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByText('没有匹配当前品类和用途的已发布模板。')).toBeVisible();
  expect(within(dialog).queryByRole('button', { name: '确认应用' })).not.toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: '取消应用模板' })).toBeEnabled();
  fireEvent.click(within(dialog).getByRole('button', { name: '返回创作' }));
  expect(onClose).toHaveBeenCalledOnce();
});
