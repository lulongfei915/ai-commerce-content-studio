import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';

import type { Canvas, CanvasNode, Positions } from '../src/features/canvas/api';
import { CanvasWorkspace } from '../src/features/canvas/CanvasWorkspace';
import { defaults, defaultVideo, type Draft, type Reference } from '../src/features/creation/api';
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

function Fixture({ initial, review, download, adopted }: {
  initial: Draft; review: boolean; download: boolean; adopted: boolean;
}) {
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <CanvasWorkspace
      task={{ id: 'task', name: '参考测试', status: 'active', version: 1, products: [product],
        positions: review || adopted ? [{ id: 'position', product_id: product.id, purpose: 'main',
          status: adopted ? 'adopted' : 'unfilled' }] : [],
      }}
      categories={[]}
      session={{
        user_id: 'person', email: 'studio@example.test', tenant: { id: 'company', slug: 'studio', name: 'Studio' },
        role: 'designer', permissions: ['view', 'create',
          ...(review ? ['review', 'adopt'] as const : []), ...(download ? ['download'] as const : [])],
        csrf_token: 'csrf-test',
      }}
      active="" drafts={[draft]} edits={{}} busy={busy} onBusy={setBusy}
      onSaved={setDraft} onSelect={noop} onMerge={noop} onEdit={noop} onDiscard={noop}
      onSpatialDirty={noop} onCreate={async () => undefined}
    />
  );
}

function renderCanvas(initial = original, reject = false, extraNodes: CanvasNode[] = [], positioned = false,
  review = false, { download = false, adopted = false } = {}) {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('DOMMatrixReadOnly', class {
    m22 = 1;
  });
  let saved = initial;
  const beforeCanvasRead = vi.fn<() => void | Promise<void>>();
  let removed = false;
  const saveLayout = vi.fn((positions: Positions) => Response.json({ positions, version: 2 }));
  let resultStatus = 'approved';
  let receipt: { version_id: string; download: string } | null =
    adopted ? { version_id: 'result-version', download: '/download' } : null;
  const adopt = vi.fn(() => {
    receipt = { version_id: 'result-version', download: '/download' };
    return Response.json(receipt);
  });
  const revoke = vi.fn<(init?: RequestInit) => Response>(() => {
    resultStatus = 'revoked';
    return Response.json({ status: resultStatus });
  });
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
    if (url.includes('/creations/draft/references/reference?') && init?.method === 'DELETE') {
      saved = { ...saved, version: saved.version + 1, references: [] };
      return Response.json(saved);
    }
    if (url.includes('/canvas/creations/draft?') && init?.method === 'DELETE') return discard();
    if (url.endsWith('/canvas/layout') && init?.method === 'PUT') {
      return saveLayout(JSON.parse(String(init.body)).positions);
    }
    if (url.endsWith('/tasks/task/canvas')) {
      await beforeCanvasRead();
      const draftNode = saved.purpose === 'video'
        ? { ...target, label: '视频生成', media: 'video' as const }
        : target;
      const canvas: Canvas = {
        nodes: removed ? [source] : [source, draftNode, ...extraNodes.map((node) =>
          node.id === 'result:result-version' ? { ...node, status: resultStatus } : node,
        )], creations: removed ? [] : [saved],
        edges: (removed ? [] : saved.references).map((ref) => ({
          id: ref.id, source: source.id, target: target.id, usage: ref.usage,
        })),
        layout: { version: 1, positions: positioned ? extraNodes.map(({ id }) => ({ id, x: 600, y: 200 })) : [] },
        viewport: { version: 1, x: 300, y: 200, zoom: 1 },
      };
      return Response.json(canvas);
    }
    if (url.endsWith('/delivery-positions/position/adoption')) {
      return init?.method === 'PUT' ? adopt() : Response.json(receipt);
    }
    if (url.endsWith('/tasks/task/review-submission')) return Response.json(null);
    if (url.endsWith('/assets/result-version/revoke')) return revoke(init);
    if (url.endsWith('/assets/result-version')) return Response.json({
      media: 'image', status: resultStatus, task_id: 'task', version: 3, file_version: 2,
      product_id: product.id, purpose: 'main',
    });
    return Response.json([]);
  });
  render(<Fixture initial={initial} review={review} download={download} adopted={adopted} />);
  return { write, discard, adopt, revoke, beforeCanvasRead, saveLayout };
}

async function connectFromNodeToolbar() {
  const node = await screen.findByLabelText(source.label);
  fireEvent.contextMenu(within(node).getByRole('presentation', { hidden: true }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '引用到生成节点' }));
  fireEvent.click(screen.getByLabelText(`${target.label} · ${product.sku}`));
}

test('an imported image uses the original on the canvas and in the enlarged preview', async () => {
  renderCanvas();
  const node = await screen.findByLabelText(source.label);
  const originalUrl = '/api/v1/tasks/task/canvas/preview/upload%3Aphoto?file_version=2&original=true';
  expect(node.querySelector('img')).toHaveAttribute('src', originalUrl);

  fireEvent.click(within(within(node).getByLabelText('图片操作')).getByLabelText('预览'));
  const preview = await screen.findByRole('dialog', { name: '素材预览' });
  expect(within(preview).getByAltText('图片素材')).toHaveAttribute('src', originalUrl);
});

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
  const prompt = screen.getByRole('textbox', { name: '提示词' });
  expect(within(prompt).queryByRole('list', { name: '参考素材' })).not.toBeInTheDocument();
  expect(prompt).not.toHaveTextContent(/\[\[ref:/);
  expect(screen.queryByRole('dialog', { name: '连接参考' })).not.toBeInTheDocument();
  expect(screen.queryByText('引用用途')).not.toBeInTheDocument();
  expect(write).toHaveBeenCalledOnce();
  expect(JSON.parse(String(write.mock.calls[0][0]?.body))).toMatchObject({
    expected_version: 1, kind: 'upload', source_id: 'photo', file_version: 2,
  });
});

test('a saved canvas reference appears in the video composer before the canvas refresh finishes', async () => {
  const { write, beforeCanvasRead } = renderCanvas({ ...original, purpose: 'video', video_parameters: defaultVideo });
  fireEvent.click(await screen.findByLabelText(`视频生成 · ${product.sku}`));
  const composer = await screen.findByRole('dialog', { name: '视频生成' });
  fireEvent.click(within(composer).getByRole('button', { name: '画布参考' }));
  expect(composer).not.toBeVisible();
  beforeCanvasRead.mockImplementation(() => new Promise<void>(() => {}));

  fireEvent.click(screen.getByLabelText(source.label));

  expect(screen.queryByText('引用用途')).not.toBeInTheDocument();
  const strip = await within(composer).findByRole('list', { name: '参考素材' });
  expect(within(strip).getByRole('button', { name: '插入参考 1 标签' })).toBeVisible();
  expect(screen.queryByRole('group', { name: '画布参考' })).not.toBeInTheDocument();
  expect(write).toHaveBeenCalledOnce();
  expect(JSON.parse(String(write.mock.calls[0][0]?.body))).toMatchObject({
    usage: 'expression', source_id: 'photo', file_version: 2,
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

test('removing a canvas reference updates the thumbnail strip without a generic success notice', async () => {
  renderCanvas({ ...original, references: [reference] });
  fireEvent.click(await screen.findByLabelText(`${target.label} · ${product.sku}`));
  const strip = await screen.findByRole('list', { name: '参考素材' });
  fireEvent.click(within(strip).getByRole('button', { name: '移除参考 1' }));

  await waitFor(() => expect(strip).not.toBeInTheDocument());
  expect(screen.queryByText('配置已更新')).not.toBeInTheDocument();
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
  await waitFor(() => expect(node).not.toBeInTheDocument());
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

async function openResultPreview() {
  const resultNode = await screen.findByLabelText(`${result.label} · ${product.sku}`);
  fireEvent.click(resultNode);
  fireEvent.doubleClick(resultNode);
  return { resultNode, preview: await screen.findByRole('dialog', { name: '素材详情' }) };
}

test('image preview opens the detailed image directly and returns focus on close', async () => {
  renderCanvas(original, false, [result], true);
  const node = await screen.findByLabelText(`${result.label} · ${product.sku}`);
  const button = within(within(node).getByLabelText('图片操作')).getByLabelText('预览');
  button.focus();
  fireEvent.click(button);
  const preview = await screen.findByRole('dialog', { name: '图片结果预览' });
  const image = within(preview).getByAltText('生成图片');
  expect(image).toHaveAttribute('src', expect.stringContaining('file_version=2&source_version=3&detailed=true'));
  expect(within(preview).getByText('正在加载图片')).toBeVisible();
  fireEvent.load(image);
  expect(image).toBeVisible();
  expect(within(preview).queryByRole('link', { name: '查看大图' })).not.toBeInTheDocument();
  fireEvent.click(within(preview).getByRole('button', { name: '关闭' }));
  expect(preview).not.toBeInTheDocument();
  expect(button).toHaveFocus();
});

test('an image can be removed directly from its action bar', async () => {
  const { saveLayout, discard } = renderCanvas(original, false, [result], true);
  const node = await screen.findByLabelText(`${result.label} · ${product.sku}`);
  const tools = within(within(node).getByLabelText('图片操作'));
  expect(tools.getByLabelText('预览')).toBeInTheDocument();
  const remove = tools.getByLabelText('移除素材节点');
  expect(screen.queryByLabelText('节点操作')).not.toBeInTheDocument();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  fireEvent.click(remove);
  expect(confirm).not.toHaveBeenCalled();
  await waitFor(() => expect(saveLayout).toHaveBeenCalledWith([]));
  expect(discard).not.toHaveBeenCalled();
});

const videoDraft = { ...original, purpose: 'video' as const, video_parameters: defaultVideo };
const videoResult: CanvasNode = {
  ...result, id: 'result:video', source_id: 'video', label: 'clip.mp4', media: 'video',
  execution_id: null,
};

test.each([false, true])('video preview opens a playable lightbox (placed: %s)', async (placed) => {
  renderCanvas(videoDraft, false, [videoResult], placed);
  const node = await screen.findByLabelText(`${placed ? videoResult.label : '视频生成'} · ${product.sku}`);
  const tools = within(node).getByLabelText('视频操作');
  const trigger = within(tools).getByLabelText('预览');
  expect(within(node).queryByLabelText('放到画布')).not.toBeInTheDocument();
  expect(node.querySelector('video[controls]')).not.toBeInTheDocument();
  fireEvent.click(trigger);
  const preview = await screen.findByRole('dialog', { name: '视频预览' });
  const player = within(preview).getByLabelText('生成视频');
  expect(player).toHaveAttribute('controls');
  expect(player).not.toHaveAttribute('autoplay');
  expect(player).toHaveAttribute('src', expect.stringContaining('file_version=2&source_version=3'));
  expect(within(preview).queryByText('素材信息')).not.toBeInTheDocument();
  fireEvent.click(within(preview).getByRole('button', { name: '关闭' }));
  expect(trigger).toHaveFocus();
});

test('hiding a failed video from its toolbar saves layout without deleting the draft', async () => {
  const { saveLayout, discard } = renderCanvas(videoDraft, false, [{
    ...videoResult, status: 'generation_failed', previewable: false, referenceable: false,
    file_version: null, execution_id: null,
  }]);
  const node = await screen.findByLabelText(`视频生成 · ${product.sku}`);
  const tools = within(node).getByLabelText('视频操作');
  const hide = within(tools).getByLabelText('从画布隐藏');
  expect(within(tools).queryByLabelText('预览')).not.toBeInTheDocument();
  expect(within(node).getByRole('status', { hidden: true })).toHaveTextContent('生成失败');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(hide);
  expect(confirm).toHaveBeenCalledOnce();
  await waitFor(() => expect(saveLayout).toHaveBeenCalledWith([
    expect.objectContaining({ id: videoResult.id, hidden: true }),
  ]));
  expect(discard).not.toHaveBeenCalled();
});

test('only a permitted adopted version has a download in the image actions', async () => {
  renderCanvas(original, false, [result], true, false, { download: true, adopted: true });
  const node = await screen.findByLabelText(`${result.label} · ${product.sku}`);
  const tools = within(node).getByLabelText('图片操作');
  expect(await within(tools).findByLabelText('下载采用版本')).toHaveAttribute('href', '/download');
  const upload = screen.getByLabelText(source.label);
  expect(within(upload).queryByRole('link', { name: '下载采用版本' })).not.toBeInTheDocument();
});

test('an adopted image has no download action for a viewer without download permission', async () => {
  renderCanvas(original, false, [result], true, false, { adopted: true });
  const node = await screen.findByLabelText(`${result.label} · ${product.sku}`);
  const tools = within(node).getByLabelText('图片操作');
  expect(within(tools).getByLabelText('预览')).toBeInTheDocument();
  expect(within(tools).queryByLabelText('下载采用版本')).not.toBeInTheDocument();
});

test('image details keep source metadata collapsed', async () => {
  renderCanvas(original, false, [result], true);
  const { resultNode, preview } = await openResultPreview();
  expect(screen.queryByLabelText('节点操作')).not.toBeInTheDocument();
  const image = within(preview).getByAltText('生成图片');
  expect(image).toHaveAttribute('src', within(resultNode).getByRole('presentation', { hidden: true }).getAttribute('src'));
  expect(within(preview).getByText('正在加载图片')).toBeVisible();
  fireEvent.load(image);
  expect(image).toBeVisible();
  expect(within(preview).queryByText('正在加载图片')).not.toBeInTheDocument();
  expect(within(preview).queryByRole('link', { name: '查看大图' })).not.toBeInTheDocument();
  expect(within(preview).getByText('已批准')).toBeInTheDocument();
  expect(await within(preview).findByText('当前账号无下载权限')).toBeVisible();
  expect(within(preview).getByText('素材信息').closest('details')).not.toHaveAttribute('open');
  expect(within(preview).queryByRole('button', { name: '采用至交付' })).not.toBeInTheDocument();

  fireEvent.keyDown(within(preview).getByRole('button', { name: '关闭画布浮层' }), { key: 'Escape' });
  await waitFor(() => expect(resultNode).toHaveFocus());
});

test('image details explain why an approved, unadopted result cannot be downloaded', async () => {
  renderCanvas(original, false, [result], true, true, { download: true });
  const { preview } = await openResultPreview();
  expect(await within(preview).findByText('尚未选为交付版本')).toBeVisible();
  expect(within(preview).getByRole('button', { name: '采用至交付' })).toBeVisible();
});

test('an approved result can be adopted without expanding any details', async () => {
  const { adopt } = renderCanvas(original, false, [result], true, true);
  const { preview } = await openResultPreview();
  const adoptButton = await within(preview).findByRole('button', { name: '采用至交付' });
  expect(adoptButton.closest('details')).toBeNull();
  fireEvent.click(adoptButton);
  expect(await within(preview).findByText('已采用')).toBeVisible();
  expect(adopt).toHaveBeenCalledOnce();
  expect(within(preview).queryByRole('button', { name: '采用至交付' })).not.toBeInTheDocument();
});

test('revoking approval from the preview menu requires a reason', async () => {
  const { revoke } = renderCanvas(original, false, [result], true, true);
  const { preview } = await openResultPreview();
  await within(preview).findByRole('button', { name: '采用至交付' });
  expect(within(preview).queryByRole('textbox', { name: '撤回原因' })).not.toBeInTheDocument();
  fireEvent.click(within(preview).getByRole('button', { name: '更多操作' }));
  await waitFor(() => expect(screen.getByRole('menuitem', { name: '定位来源节点' })).toBeVisible());
  fireEvent.click(screen.getByRole('menuitem', { name: '撤回批准' }));
  const reason = within(preview).getByRole('textbox', { name: '撤回原因' });
  const confirm = within(preview).getByRole('button', { name: '撤回该版本批准' });
  expect(confirm).toBeDisabled();
  fireEvent.change(reason, { target: { value: '需要更正商品文案' } });
  fireEvent.click(confirm);
  await waitFor(() => expect(within(preview).queryByRole('textbox', { name: '撤回原因' })).not.toBeInTheDocument());
  expect(JSON.parse(String(revoke.mock.calls[0][0]?.body))).toEqual({ version: 3, reason: '需要更正商品文案' });
});

test('generated images stay on their source node, with each result available for preview', async () => {
  const second = { ...result, id: 'result:second', source_id: 'second', label: 'second.png' };
  renderCanvas({ ...original, prompt: '保留商品纹理。' }, false, [result, second]);
  const draftNode = await screen.findByLabelText(`${target.label} · ${product.sku}`);
  const firstImage = await within(draftNode).findByAltText('生成图片');
  expect(screen.queryByLabelText(`${result.label} · ${product.sku}`)).not.toBeInTheDocument();
  expect(firstImage).toHaveAttribute('src', expect.stringContaining('result-version'));
  fireEvent.click(within(draftNode).getByLabelText('下一张'));
  expect(within(draftNode).getByAltText('生成图片')).toHaveAttribute('src', expect.stringContaining('second'));
  fireEvent.click(within(draftNode).getByLabelText('预览'));
  const preview = await screen.findByRole('dialog', { name: '图片结果预览' });
  expect(within(preview).getByAltText('生成图片')).toHaveAttribute('src', expect.stringContaining('result%3Asecond'));
});
