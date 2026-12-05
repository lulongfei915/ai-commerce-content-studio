import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { TaskList } from '../src/features/tasks/TaskList';
import type { TaskListItem } from '../src/features/tasks/api';

const products = [
  { name: '咖啡杯', sku: '001' },
  { name: '预设验收样品', sku: 'PRESET-1795768523963' },
  { name: '礼盒', sku: 'GIFT-001' },
];
const task: TaskListItem = {
  id: 'task',
  name: '咖啡杯 · 主图、详情素材、带货视频 · 2026-11-29',
  status: 'draft',
  version: 1,
  created_at: '2026-11-29T08:30:45Z',
  products,
  contents: ['main', 'detail', 'video'],
  progress: { in_progress: 0, pending_review: 0, approved: 0, adopted: 0, positions: 3 },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('the task table keeps the summary short and discloses the complete name and products', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [task], next_cursor: null })));
  render(<TaskList showProgressTable onOpen={vi.fn()} />);

  const cell = await screen.findByRole('rowheader');
  expect(within(cell).getByRole('heading')).toHaveTextContent(task.name);
  expect(within(cell).getByText('草稿')).toBeVisible();
  expect(within(cell).getByText('咖啡杯 · 001')).toBeVisible();
  expect(within(cell).getByText('+2')).toBeVisible();
  expect(within(cell).queryByText(/PRESET-/)).not.toBeInTheDocument();

  const details = within(cell).getByRole('button', { name: /查看完整任务和商品信息/ });
  fireEvent.click(details);
  expect(details).toHaveAttribute('aria-expanded', 'true');
  const panel = await screen.findByRole('region', { name: '完整任务和商品信息' });
  await waitFor(() => expect(within(panel).getByText(task.name)).toBeVisible());
  expect(within(panel).getByText('预设验收样品 · PRESET-1795768523963')).toBeVisible();
  expect(within(panel).getByText('礼盒 · GIFT-001')).toBeVisible();
  fireEvent.keyDown(details, { key: 'Escape' });
  expect(details).toHaveAttribute('aria-expanded', 'false');
});

test('a search match takes the single visible product slot', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [task], next_cursor: null })));
  render(<TaskList showProgressTable onOpen={vi.fn()} />);
  expect(await screen.findByRole('rowheader')).toBeVisible();

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'preset-1795' } });
  fireEvent.submit(screen.getByRole('search'));

  const cell = await screen.findByRole('rowheader');
  expect(within(cell).getByText('预设验收样品 · PRESET-1795768523963')).toBeVisible();
  expect(within(cell).getByText('+2')).toBeVisible();
  expect(within(cell).queryByText('咖啡杯 · 001')).not.toBeInTheDocument();
});
