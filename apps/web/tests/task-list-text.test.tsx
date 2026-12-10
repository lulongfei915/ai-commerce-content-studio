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

test('the product count opens the full list of associated products', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [task], next_cursor: null })));
  render(<TaskList showProgressTable onOpen={vi.fn()} />);

  const cell = await screen.findByRole('rowheader');
  expect(within(cell).getByRole('heading')).toHaveTextContent(task.name);
  expect(within(cell).getByText('草稿')).toBeVisible();
  expect(within(cell).getByText('咖啡杯 · 001')).toBeVisible();
  expect(within(cell).queryByText(/PRESET-/)).not.toBeInTheDocument();

  const details = within(cell).getByRole('button', { name: '查看关联商品（另有 2 件）' });
  expect(details).toHaveTextContent('+2');
  expect(details).toHaveAttribute('aria-expanded', 'false');
  details.focus();
  fireEvent.click(details);
  expect(details).toHaveAttribute('aria-expanded', 'true');
  const panel = await screen.findByRole('region', { name: '关联商品' });
  await waitFor(() => expect(panel).toHaveFocus());
  expect(within(panel).getByText('咖啡杯 · 001')).toBeVisible();
  expect(within(panel).getByText('预设验收样品 · PRESET-1795768523963')).toBeVisible();
  expect(within(panel).getByText('礼盒 · GIFT-001')).toBeVisible();
  fireEvent.keyDown(panel, { key: 'Escape' });
  expect(details).toHaveAttribute('aria-expanded', 'false');
  expect(details).toHaveFocus();
});

test('a single product is shown inline without a details button', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    items: [{ ...task, products: products.slice(0, 1) }], next_cursor: null,
  })));
  render(<TaskList showProgressTable onOpen={vi.fn()} />);

  const cell = within(await screen.findByRole('rowheader'));
  expect(cell.getByText(`${task.name} · 001`)).toBeVisible();
  expect(cell.queryByRole('button')).not.toBeInTheDocument();
});

test.each([
  [{ in_progress: 1 }, '制作中', '继续制作'],
  [{ pending_review: 1 }, '待审核', '继续制作'],
  [{ approved: 1 }, '待交付', '继续制作'],
  [{ approved: 3, adopted: 3 }, '交付配齐', '查看任务'],
] as const)('shows the current production status from progress (%s)', async (progress, status, action) => {
  const onOpen = vi.fn();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    items: [{ ...task, progress: { ...task.progress, ...progress } }],
  })));
  render(<TaskList showProgressTable onOpen={onOpen} />);
  expect(within(await screen.findByRole('rowheader')).getByText(status)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: `${action}：${task.name}` }));
  expect(onOpen).toHaveBeenCalledWith(task.id);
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
