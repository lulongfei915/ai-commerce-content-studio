import { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { BatchEditor } from '../src/features/creation/BatchEditor';
import { CanvasPromptField } from '../src/features/creation/CanvasPromptField';
import { defaults, type Draft, type DraftEdits } from '../src/features/creation/api';
import type { Product } from '../src/features/products/api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  ['quick', false, '输入 @ 引用已添加的图片'],
  ['quick', true, '输入 @ 引用已添加的图片'],
  ['canvas', false, '描述想生成的图片，可输入 @ 引用素材'],
  ['canvas', true, '描述场景、动作和镜头，可输入 @ 引用素材'],
  ['batch', false, '输入 @ 引用此项已添加的参考素材'],
] as const)('%s (video=%s) shows the reference hint only in the empty prompt', (variant, video, hint) => {
  const field = (prompt: string) => <CanvasPromptField variant={variant} prompt={prompt} video={video}
    busy={false} references={[]} onChange={() => {}} />;
  const { rerender } = render(field(''));
  const textbox = screen.getByRole('textbox', { name: '提示词' });

  expect(textbox).toHaveAttribute('data-placeholder', expect.stringContaining(hint));
  expect(textbox).toHaveAttribute('aria-placeholder', textbox.getAttribute('data-placeholder'));
  expect(screen.queryByText(hint)).not.toBeInTheDocument();

  rerender(field('柔和光线'));
  expect(textbox).toHaveAttribute('data-placeholder', '');
  expect(screen.queryByText(hint)).not.toBeInTheDocument();

  rerender(field(''));
  expect(textbox).toHaveAttribute('data-placeholder', expect.stringContaining(hint));
});

test('Enter selects an uploaded reference in the batch prompt without generating', async () => {
  vi.stubGlobal('fetch', async () => Response.json([]));
  const createRange = document.createRange.bind(document);
  vi.spyOn(document, 'createRange').mockImplementation(() => Object.assign(createRange(), {
    getClientRects: () => [],
    getBoundingClientRect: () => new DOMRect(),
  }));
  const draft: Draft = {
    id: 'draft', task_id: 'task', version: 1, prompt: '拍摄', product_id: 'product',
    purpose: 'main', entry: 'batch', slot: 'primary', parameters: defaults,
    template_id: null, template_version: null, video_parameters: null,
    references: [{
      id: 'cup-ref', media: 'image', kind: 'upload', label: '马克杯.png',
      source_id: 'cup', file_id: 'cup', source_version: 1, file_version: 1,
      usage: 'expression', origin: 'independent',
    }],
  };
  const onEdit = vi.fn();
  const generate = vi.fn();
  const product: Product = {
    id: 'product', sku: 'CUP', name: '马克杯', category: 'home', version: 1,
    fact_version: 1, facts: {}, photos: [], readiness: {},
  };
  function Fixture() {
    const [edits, setEdits] = useState<DraftEdits>();
    const generateButton = useRef<HTMLButtonElement>(null);
    return <><BatchEditor draft={draft} product={product} generateButton={generateButton}
      task={{ id: 'task', name: '商品制作', version: 1, status: 'draft', products: [product], positions: [] }}
      canPlayVideo={false} categories={[]} token="csrf" purpose="主图" busy={false} edits={edits}
      onEdit={(next) => { setEdits(next); onEdit(next); }} onSaved={() => {}} onBusy={() => {}}
      onScope={() => {}} />
      <button type="button" ref={generateButton} onClick={generate}>生成</button>
    </>;
  }
  render(<Fixture />);
  const prompt = screen.getByRole('textbox', { name: '提示词' });
  prompt.focus();
  const text = prompt.querySelector('div')!.firstChild as Text;
  text.appendData('@马克');
  window.getSelection()!.collapse(text, text.length);
  await screen.findByRole('option', { name: '马克杯.png' });
  fireEvent.keyDown(prompt, { key: 'Enter', keyCode: 13 });

  expect(onEdit).toHaveBeenLastCalledWith(expect.objectContaining({ prompt: '拍摄[[ref:cup-ref]]' }));
  expect(prompt.querySelector('[data-prompt-reference="cup-ref"]')).toBeInTheDocument();
  expect(generate).not.toHaveBeenCalled();
});
