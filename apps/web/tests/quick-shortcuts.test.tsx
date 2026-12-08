import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { QuickCreation } from '../src/features/creation/QuickCreation';
import { defaults } from '../src/features/creation/api';
import { useImageExecution } from '../src/features/creation/useImageExecution';
import type { Product } from '../src/features/products/api';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const product: Product = {
  id: 'shoe', sku: 'SHOE', name: '帆布鞋', category: 'apparel', version: 1,
  fact_version: 1, facts: {}, photos: [], readiness: {},
};

function Fixture({ video = false, prompt = '', onEdit = vi.fn() }: {
  video?: boolean; prompt?: string; onEdit?: ReturnType<typeof vi.fn>;
}) {
  const execution = useImageExecution(undefined, 'csrf');
  return <QuickCreation
    task={{ id: 'task', name: '测试', version: 1, status: 'draft', products: [product], positions: [] }}
    product={product} purpose={video ? 'video' : 'detail'} token="csrf" editorId="new" categories={[]}
    edits={{ prompt, parameters: { ...defaults, count: 3 } }}
    busy={false} loading={false} execution={execution} onSubmitting={vi.fn()}
    onCreate={vi.fn()} onSaved={vi.fn()} onEdit={onEdit} onBusy={vi.fn()}
  />;
}

test('starter preview only changes text after explicit append or replace', () => {
  const onEdit = vi.fn();
  render(<Fixture prompt="原正文" onEdit={onEdit} />);
  const starter = screen.getByRole('button', { name: '细节特写' });
  fireEvent.focus(starter);
  expect(screen.getByText('示例效果')).toBeVisible();
  expect(onEdit).not.toHaveBeenCalled();
  fireEvent.click(starter);
  const confirmation = within(screen.getByRole('dialog'));
  expect(confirmation.getByText('原正文')).toBeVisible();
  fireEvent.click(confirmation.getByRole('button', { name: '取消' }));
  expect(onEdit).not.toHaveBeenCalled();
  fireEvent.click(starter);
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '追加' }));
  expect(onEdit).toHaveBeenCalledWith('new', {
    prompt: expect.stringMatching(/^原正文\n\n/), parameters: { ...defaults, count: 3 },
  });
});

test('video tool menu opens reverse prompting without preselecting or processing a source', async () => {
  const fetch = vi.fn(async (path: string) => Response.json(path.endsWith('/creation-capabilities') ? {} : null));
  vi.stubGlobal('fetch', fetch);
  render(<Fixture video />);
  fireEvent.click(screen.getByRole('button', { name: '快捷工具' }));
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '视频复刻' })).toBeVisible());
  expect(screen.getByRole('menuitem', { name: '智能编辑' })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: '精准编辑' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('menuitem', { name: '提示词反推' }));
  const tool = within(screen.getByRole('dialog', { name: '提示词反推' }));
  expect(tool.getByRole('button', { name: '开始反推' })).toBeDisabled();
  expect(tool.queryByRole('video')).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([path]) => path.includes('/quick-tools'))).toBe(false);
});
