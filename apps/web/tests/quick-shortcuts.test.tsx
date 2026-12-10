import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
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

function Fixture({ video = false, prompt = '', item = product, onEdit = vi.fn() }: {
  video?: boolean; prompt?: string; item?: Product; onEdit?: ReturnType<typeof vi.fn>;
}) {
  const execution = useImageExecution(undefined, 'csrf');
  const [text, setText] = useState(prompt);
  return <QuickCreation
    task={{ id: 'task', name: '测试', version: 1, status: 'draft', products: [item], positions: [] }}
    product={item} purpose={video ? 'video' : 'detail'} token="csrf" editorId="new" categories={[]}
    edits={{ prompt: text, parameters: { ...defaults, count: 3 } }}
    busy={false} loading={false} execution={execution} onSubmitting={vi.fn()}
    onCreate={vi.fn()} onSaved={vi.fn()} onEdit={(id, next) => {
      onEdit(id, next);
      if (next) setText(next.prompt);
    }} onBusy={vi.fn()}
  />;
}

test('choosing a starter replaces the prompt in place without changing generation settings', () => {
  const onEdit = vi.fn();
  render(<Fixture prompt="原正文" onEdit={onEdit} />);
  const starter = screen.getByRole('button', { name: '单卖点展示' });
  fireEvent.focus(starter);
  expect(screen.getByRole('tooltip')).toHaveTextContent('单卖点展示');
  expect(screen.getByText('示例效果')).toBeVisible();
  expect(onEdit).not.toHaveBeenCalled();
  fireEvent.click(starter);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '提示词' })).toHaveTextContent(/^以帆布鞋为主体/);
  expect(onEdit).toHaveBeenCalledWith('new', {
    prompt: expect.stringMatching(/^以帆布鞋为主体/), parameters: { ...defaults, count: 3 },
  });
});

test('the specification starter keeps generation available without a separate save button', () => {
  render(<Fixture />);
  fireEvent.click(screen.getByRole('button', { name: '规格说明图' }));

  expect(screen.getByRole('textbox', { name: '提示词' })).toHaveTextContent('{{确认规格}}');
  expect(screen.getByRole('button', { name: '生成图片' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: '保存草稿' })).not.toBeInTheDocument();
});

test.each([
  ['home', '咖啡杯'],
  ['digital', '头戴式耳机'],
] as const)('detail starters for %s have three distinct samples without changing the prompt on preview', (category, name) => {
  const onEdit = vi.fn();
  render(<Fixture prompt="原正文" item={{ ...product, name, category }} onEdit={onEdit} />);
  const samples = ['单卖点展示', '卖点证据图', '规格说明图'].map((label) => {
    const button = screen.getByRole('button', { name: label });
    const thumbnail = button.querySelector('img');
    expect(thumbnail).toBeInTheDocument();
    fireEvent.focus(button);
    const example = within(screen.getByRole('tooltip')).getByRole('img', { name: `${label}示例` });
    expect(example.getAttribute('src')).toBe(thumbnail?.getAttribute('src'));
    fireEvent.keyDown(button, { key: 'Escape' });
    return example.getAttribute('src');
  });
  expect(new Set(samples).size).toBe(3);
  expect(onEdit).not.toHaveBeenCalled();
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
  const tool = within(screen.getByRole('dialog', { name: '视频提示词反推' }));
  expect(tool.getByRole('button', { name: '上传视频' })).toBeVisible();
  expect(tool.getByRole('button', { name: '从当前素材选择' })).toBeVisible();
  expect(tool.getByRole('button', { name: '开始反推' })).toBeDisabled();
  expect(tool.queryByRole('video')).not.toBeInTheDocument();
  expect(fetch.mock.calls.some(([path]) => path.includes('/quick-tools'))).toBe(false);
});
