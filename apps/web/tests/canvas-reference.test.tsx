import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';

import type { Canvas, CanvasNode } from '../src/features/canvas/api';
import { CanvasWorkspace } from '../src/features/canvas/CanvasWorkspace';
import { defaults, type Draft, type Reference } from '../src/features/creation/api';
import type { Product } from '../src/features/products/api';

const product: Product = {
  id: 'product', sku: 'CUP', name: '马克杯', category: 'home', version: 1,
  fact_version: 1, facts: {}, photos: [], readiness: {},
};
const source: CanvasNode = {
  id: 'upload:photo', source_id: 'photo', kind: 'upload', label: 'cup.png', media: 'image',
  status: 'ready', file_id: 'photo', file_version: 2, previewable: true, referenceable: true,
};
const target: CanvasNode = {
  id: 'creation:draft', source_id: 'draft', kind: 'creation', label: '图片生成', media: 'image',
  status: 'draft', product_id: product.id, previewable: false, referenceable: false,
};
const original: Draft = {
  id: 'draft', task_id: 'task', version: 1, prompt: '', references: [],
  product_id: product.id, purpose: 'main', entry: 'canvas', slot: 'primary',
  parameters: defaults, template_id: null, template_version: null, video_parameters: null,
};
const reference: Reference = {
  id: 'reference', kind: 'upload', source_id: 'photo', usage: 'expression', origin: 'independent',
  file_id: 'photo', file_version: 2, source_version: 2, label: 'cup.png', media: 'image',
};
const noop = () => {};

beforeAll(async () => { await import('../src/features/canvas/CanvasPage'); });

function Fixture({ initial }: { initial: Draft }) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <CanvasWorkspace
      task={{ id: 'task', name: '参考测试', status: 'active', version: 1, products: [product], positions: [] }}
      categories={[]}
      session={{
        user_id: 'person', email: 'studio@example.test', tenant: { id: 'company', slug: 'studio', name: 'Studio' },
        role: 'designer', permissions: ['view', 'create'], csrf_token: 'csrf-test',
      }}
      active="" drafts={[draft]} edits={{}} busy={busy} onBusy={setBusy}
      onSaved={setDraft} onSelect={noop} onMerge={noop} onEdit={noop} onDiscard={noop}
      onSpatialDirty={noop} onCreate={async () => undefined}
    />
  );
}

function renderCanvas(initial = original, reject = false, extraNodes: CanvasNode[] = [], positioned = false) {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('DOMMatrixReadOnly', class {
    m22 = 1;
  });
  let saved = initial;
  let removed = false;
  const discard = vi.fn(() => {
    removed = true;
    return new Response(null, { status: 204 });
  });
  const write = vi.fn<(init?: RequestInit) => Response>(() => {
    if (reject) return Response.json({ detail: 'reference_duplicate' }, { status: 409 });
    saved = { ...saved, version: saved.version + 1, references: [reference] };
    return Response.json(saved, { status: 201 });
  });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/creations/draft/references')) return write(init);
    if (url.includes('/canvas/creations/draft?') && init?.method === 'DELETE') return discard();
    if (url.endsWith('/tasks/task/canvas')) {
      const canvas: Canvas = {
        nodes: removed ? [source] : [source, target, ...extraNodes], creations: removed ? [] : [saved],
        edges: (removed ? [] : saved.references).map((ref) => ({
          id: ref.id, source: source.id, target: target.id, usage: ref.usage,
        })),
        layout: { version: 1, positions: positioned ? extraNodes.map(({ id }) => ({ id, x: 600, y: 200 })) : [] },
        viewport: { version: 1, x: 300, y: 200, zoom: 1 },
      };
      return Response.json(canvas);
    }
    if (url.endsWith('/assets/result-version')) return Response.json({
      media: 'image', status: 'approved', task_id: 'task', version: 3, file_version: 2, product_id: product.id,
    });
    return Response.json([]);
  });
  render(<Fixture initial={initial} />);
  return { write, discard };
}

async function connectFromNodeToolbar() {
  fireEvent.click(await screen.findByLabelText(source.label));
  fireEvent.click(await screen.findByRole('button', { name: '引用节点' }));
  fireEvent.click(screen.getByLabelText(`${target.label} · ${product.sku}`));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('connecting a canvas reference opens the generation editor with the saved thumbnail', async () => {
  const { write } = renderCanvas();
  await connectFromNodeToolbar();

  const strip = await screen.findByRole('list', { name: '参考素材' });
  const tile = within(strip).getByRole('button', { name: '插入参考 1 标签' });
  expect(tile.querySelector('img')).toHaveAttribute('src', expect.stringContaining('file_version=2'));
  expect(screen.queryByRole('dialog', { name: '连接参考' })).not.toBeInTheDocument();
  expect(screen.queryByText('引用用途')).not.toBeInTheDocument();
  expect(write).toHaveBeenCalledOnce();
  expect(JSON.parse(String(write.mock.calls[0][0]?.body))).toMatchObject({
    expected_version: 1, kind: 'upload', source_id: 'photo', file_version: 2,
  });
});

test('connecting an already linked file leaves the saved references alone', async () => {
  const { write } = renderCanvas({ ...original, references: [reference] });
  await connectFromNodeToolbar();

  expect(await screen.findByRole('alert')).toHaveTextContent('该文件已被引用。');
  expect(write).not.toHaveBeenCalled();
});

test('a rejected connection reports the error without showing a reference thumbnail', async () => {
  const { write } = renderCanvas(original, true);
  await connectFromNodeToolbar();

  expect(await screen.findByRole('alert')).toHaveTextContent('该文件已被引用。');
  expect(screen.queryByRole('list', { name: '参考素材' })).not.toBeInTheDocument();
  expect(write).toHaveBeenCalledOnce();
});

test('Delete removes the selected generation draft but preserves normal prompt editing', async () => {
  const { discard } = renderCanvas();
  const node = await screen.findByLabelText(`${target.label} · ${product.sku}`);
  fireEvent.click(node);
  const prompt = await screen.findByRole('textbox', { name: '提示词' });
  expect(node).toHaveFocus();

  prompt.focus();
  expect(fireEvent.keyDown(prompt, { key: 'Delete' })).toBe(true);
  expect(discard).not.toHaveBeenCalled();

  node.focus();
  fireEvent.keyDown(node, { key: 'Delete' });
  await screen.findByText('1 个节点');
  expect(discard).toHaveBeenCalledOnce();
  expect(screen.queryByLabelText(`${target.label} · ${product.sku}`)).not.toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: '提示词' })).not.toBeInTheDocument();
});

const result: CanvasNode = {
    id: 'result:result-version', source_id: 'result-version', kind: 'result', media: 'image',
    label: 'a73402fd-4e80-4e31-96c8-06c7ea79c9dc.png', product_id: product.id,
    file_version: 2, source_version: 3, source_creation_id: original.id, execution_id: 'run-identifier',
    status: 'approved', previewable: true, referenceable: true,
};

test('a result preview shows the selected file and keeps source metadata collapsed', async () => {
  renderCanvas(original, false, [result], true);
  const resultNode = await screen.findByLabelText(`${result.label} · ${product.sku}`);
  fireEvent.click(resultNode);

  const tools = screen.getByLabelText('节点操作');
  expect(tools).not.toHaveTextContent(result.label);
  fireEvent.click(within(tools).getByRole('button', { name: '预览节点' }));

  const preview = await screen.findByRole('dialog', { name: '图片结果预览' });
  expect(screen.queryByLabelText('节点操作')).not.toBeInTheDocument();
  expect(within(preview).getByRole('img', { name: '生成图片' })).toHaveAttribute('src',
    expect.stringContaining('file_version=2&source_version=3&detailed=true'));
  expect(within(preview).getByText('已批准')).toBeInTheDocument();
  expect(within(preview).getByText('素材信息').closest('details')).not.toHaveAttribute('open');
  expect(within(preview).getByText('审核与版本操作').closest('details')).not.toHaveAttribute('open');
  expect(within(preview).getByRole('button', { name: '定位来源节点' })).toBeInTheDocument();

  fireEvent.keyDown(within(preview).getByRole('button', { name: '关闭画布浮层' }), { key: 'Escape' });
  await waitFor(() => expect(resultNode).toHaveFocus());
});

test('generated images stay on their source node, with each result available for preview', async () => {
  const second = { ...result, id: 'result:second', source_id: 'second', label: 'second.png' };
  renderCanvas({ ...original, prompt: '保留商品纹理。' }, false, [result, second]);
  await screen.findByText('2 个节点');
  expect(screen.queryByLabelText(`${result.label} · ${product.sku}`)).not.toBeInTheDocument();
  const draftNode = screen.getByLabelText(`${target.label} · ${product.sku}`);
  expect(within(draftNode).getByAltText('生成图片')).toHaveAttribute('src', expect.stringContaining('result-version'));
  fireEvent.click(within(draftNode).getByLabelText('下一张'));
  expect(within(draftNode).getByAltText('生成图片')).toHaveAttribute('src', expect.stringContaining('second'));
  fireEvent.click(within(draftNode).getByLabelText('上一张'));
  fireEvent.click(within(draftNode).getByLabelText('预览生成图片'));
  await screen.findByRole('dialog', { name: '图片结果预览' });
});
