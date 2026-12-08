import { useState, type ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ImageProduction } from '../src/features/creation/ImageProduction';
import { QuickCreation } from '../src/features/creation/QuickCreation';
import { defaults, type Capabilities, type Draft, type DraftEdits } from '../src/features/creation/api';
import type { TaskResult } from '../src/features/creation/results';
import { useImageExecution } from '../src/features/creation/useImageExecution';
import type { Product } from '../src/features/products/api';
import { StudioResults } from '../src/features/tasks/StudioResults';
import { TaskStudio } from '../src/features/tasks/TaskStudio';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

function QuickEditorFixture(
  props: Omit<ComponentProps<typeof QuickCreation>, 'task' | 'execution' | 'onSubmitting'>,
) {
  const execution = useImageExecution(props.selected, props.token);
  return (
    <>
      <QuickCreation {...props} execution={execution} onSubmitting={vi.fn()}
        task={{ id: 'task-one', name: '测试', version: 1, status: 'draft', products: [props.product], positions: [] }} />
      <StudioResults results={[]} taskId="task-one" imageExecution={execution} />
    </>
  );
}

test('quick results default to my persisted submissions and can show the task team', async () => {
  const mine = {
    asset_id: 'my-asset', version_id: 'mine', task_id: 'task', execution_id: 'my-run', product_id: 'sku',
    media: 'image', status: 'pending_review', label: 'my-image.png', version: 1, file_version: 1,
    previewable: true, submitter_name: 'operator-a',
  };
  const queued = {
    ...mine, version_id: 'my-queued', status: 'queued', file_version: null, previewable: false,
    progress: { index: 0, can_cancel: true, can_retry: false },
  };
  const colleague = {
    ...queued, version_id: 'team-queued', execution_id: 'team-run', submitter_name: 'operator-b',
    progress: { ...queued.progress, can_cancel: false },
  };
  const fetch = vi.fn(async (path: string) => {
    const url = new URL(path, 'http://localhost');
    if (!url.pathname.endsWith('/results')) return Response.json([]);
    if (url.searchParams.get('scope') === 'mine') return Response.json([queued, mine]);
    return Response.json([queued, mine, colleague]);
  });
  vi.stubGlobal('fetch', fetch);
  const props: ComponentProps<typeof TaskStudio> = {
    session: {
      csrf_token: 'test', permissions: ['view', 'create'], role: 'designer',
      user_id: 'user', email: 'operator-a',
      tenant: { id: 'company', name: '测试公司', slug: 'studio' },
    },
    task: { id: 'task', name: '测试', version: 1, status: 'draft', products: [], positions: [] },
    entry: 'quick', categories: [], onDirty: vi.fn(), onBack: vi.fn(),
    onAddProducts: vi.fn(), onTaskChange: vi.fn(), onProductSaved: vi.fn(),
  };
  const page = render(<TaskStudio {...props} />);
  const gallery = await screen.findByRole('region', { name: '创作结果' });
  const view = within(gallery);
  expect(view.getByRole('combobox', { name: '结果范围' })).toHaveValue('mine');
  expect(view.getAllByRole('article')).toHaveLength(2);
  expect(view.getByRole('status')).toHaveTextContent('排队中');
  expect(within(view.getByRole('button', { name: '查看 my-image.png' }).closest('article')!).getByText('待审核')).toBeVisible();
  expect(view.queryByText('operator-b')).not.toBeInTheDocument();
  expect(view.getByRole('button', { name: '取消排队' })).toBeVisible();

  fireEvent.change(view.getByRole('combobox', { name: '结果范围' }), { target: { value: 'team' } });
  const teammate = (await screen.findByText('operator-b')).closest('article')!;
  expect(within(teammate).getByRole('status')).toHaveTextContent('排队中');
  expect(within(teammate).queryByRole('button', { name: '取消排队' })).not.toBeInTheDocument();
  expect(view.getAllByText('operator-a')).toHaveLength(1);
  fireEvent.click(view.getByRole('button', { name: '查看 my-image.png' }));
  const preview = within(screen.getByRole('dialog'));
  expect(preview.getByText(/operator-a/)).toBeVisible();
  fireEvent.click(preview.getByRole('button', { name: '关闭' }));

  page.unmount();
  render(<TaskStudio {...props} />);
  expect(await screen.findByRole('button', { name: '查看 my-image.png' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: '结果范围' })).toHaveValue('mine');
  expect(screen.queryByText('operator-b')).not.toBeInTheDocument();
});

test('quick generation reserves result slots before submission and replaces them in place', async () => {
  const product: Product = {
    id: 'sku',
    sku: 'TEST',
    name: '帆布鞋',
    category: 'apparel',
    version: 1,
    fact_version: 1,
    facts: {},
    photos: [],
    readiness: {},
  };
  const draft: Draft = {
    id: 'draft',
    task_id: 'task',
    version: 1,
    prompt: '参考[[ref:reference]]，使用自然光',
    references: [{
      id: 'reference', kind: 'case', origin: 'independent', usage: 'expression',
      source_id: 'case', source_version: 1, file_id: 'reference-file', file_version: 1,
      label: '爆款参考图', media: 'image',
    }],
    product_id: product.id,
    purpose: 'main',
    entry: 'quick',
    slot: 'primary',
    parameters: { ...defaults, count: 2 },
    template_id: null,
    template_version: null,
    video_parameters: null,
  };
  const previous: TaskResult = {
    sku: product.sku,
    task_id: 'task',
    product_id: product.id,
    creation_id: draft.id,
    execution_id: 'old',
    version_id: 'older',
    asset_id: 'asset-old',
    version: 1,
    purpose: 'main',
    label: 'older.png',
    media: 'image',
    status: 'approved',
    file_id: 'old-file',
    file_version: 1,
    previewable: true,
    referenceable: true,
  };
  const result = {
    ...previous,
    version_id: 'out-1',
    execution_id: 'job',
    asset_id: 'asset-new',
    label: 'new.png',
    status: 'pending_review',
  };
  const history = deferredResponse();
  const submission = deferredResponse();
  const refreshed = deferredResponse();
  let resultReads = 0;
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path.endsWith('/results?scope=mine') && ++resultReads > 1) return refreshed.promise;
    if (path.endsWith('/results?scope=mine')) return Response.json([previous]);
    if (path.includes('/creations?')) return Response.json([draft]);
    if (path.endsWith('/creations/draft/executions'))
      return init?.method === 'POST' ? submission.promise : history.promise;
    if (path.endsWith('/executions/job'))
      return Response.json({
        id: 'job',
        outputs: [
          { id: 'out-1', status: 'pending_review' },
          { id: 'out-2', status: 'generation_failed' },
        ],
      });
    return new Response(null, { status: 404 });
  });
  render(
    <TaskStudio
      session={{
        csrf_token: 'test',
        permissions: ['view', 'create'],
        role: 'admin',
        user_id: 'user',
        email: 'creator@example.test',
        tenant: { id: 'company', name: '测试公司', slug: 'company' },
      }}
      task={{
        id: 'task',
        name: '测试',
        version: 1,
        status: 'draft',
        products: [product],
        positions: [{ id: 'pos', product_id: product.id, purpose: 'main', status: 'unfilled' }],
      }}
      entry="quick"
      categories={[]}
      onDirty={vi.fn()}
      onBack={vi.fn()}
      onAddProducts={vi.fn()}
      onTaskChange={vi.fn()}
      onProductSaved={vi.fn()}
    />,
  );
  const gallery = await screen.findByRole('region', { name: '创作结果' });
  const editor = within(screen.getByRole('region', { name: '快捷创作' }));
  const cards = () => within(gallery).getAllByRole('article');
  const generate = await editor.findByRole('button', { name: '生成图片' });
  const prompt = editor.getByRole('textbox', { name: '提示词' });
  const remove = editor.getByRole('button', { name: '移除图片 1' });
  const attach = editor.getByRole('button', { name: '参考素材' });
  const preset = editor.getByRole('button', { name: '简洁棚拍' });
  expect(prompt).toHaveAttribute('contenteditable', 'false');
  history.resolve(Response.json([]));
  await waitFor(() => expect(prompt).toHaveAttribute('contenteditable', 'true'));
  expect(generate).toBeEnabled();
  fireEvent.keyDown(prompt, { key: 'Enter', keyCode: 13 });
  expect(prompt).toHaveAttribute('contenteditable', 'false');
  expect(cards()).toHaveLength(3);
  expect(cards()[0]).toHaveTextContent('提交中');
  expect(cards()[1]).toHaveTextContent('提交中');
  expect(within(cards()[2]).getByTitle('older.png')).toHaveTextContent('帆布鞋 · 主图');
  submission.resolve(
    Response.json({
      id: 'job',
      outputs: [
        { id: 'out-1', status: 'generating' },
        { id: 'out-2', status: 'queued' },
      ],
    }),
  );
  await waitFor(() => expect(within(cards()[0]).getByRole('status')).toHaveTextContent('生成中'));
  expect(prompt).toHaveAttribute('contenteditable', 'false');
  expect(prompt).toHaveAttribute('aria-readonly', 'true');
  expect(prompt).toHaveTextContent('使用自然光');
  for (const control of [remove, attach, preset]) expect(control).toBeDisabled();
  expect(within(cards()[1]).getByRole('button', { name: '取消排队' })).toBeEnabled();
  const firstCard = cards()[0];
  await within(gallery).findByText('载入图片中', {}, { timeout: 3500 });
  expect(prompt).toHaveAttribute('contenteditable', 'true');
  for (const control of [remove, attach, preset]) expect(control).toBeEnabled();
  expect(cards()[0]).toBe(firstCard);
  expect(within(cards()[1]).getByRole('button', { name: '重试该步骤' })).toBeEnabled();
  refreshed.resolve(Response.json([previous, result]));
  expect(await within(cards()[0]).findByRole('img', { name: 'new.png' })).toBeVisible();
  expect(cards()).toHaveLength(3);
  expect(cards()[0]).toBe(firstCard);
  expect(within(cards()[2]).getByTitle('older.png')).toHaveTextContent('帆布鞋 · 主图');
  fireEvent.click(within(cards()[0]).getByRole('button', { name: '查看 new.png' }));
  const detail = screen.getByRole('dialog', { name: '素材详情' });
  expect(within(detail).getByRole('heading', { name: '帆布鞋', level: 2 })).toBeVisible();
  expect(within(detail).queryByRole('heading', { name: '素材详情' })).not.toBeInTheDocument();
  expect(within(detail).getByText('TEST · 主图 · V1')).toBeVisible();
  expect(within(detail).getByRole('group', { name: '生成成果' })).toBeVisible();
  expect(within(detail).getByRole('group', { name: '商品实拍' })).toBeVisible();
  const filename = within(detail).getByText('原文件名：new.png');
  const copy = within(detail).getByRole('button', { name: '复制文件名' });
  expect(filename).not.toBeVisible();
  expect(copy).not.toBeVisible();

  const writeText = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('Clipboard unavailable'));
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  const fileSummary = within(detail).getByText('文件信息', { selector: 'summary' });
  fireEvent.click(fileSummary);
  expect(filename).toBeVisible();
  expect(copy).toBeVisible();
  fireEvent.click(copy);
  expect(writeText).toHaveBeenCalledWith('new.png');
  expect(await within(detail).findByText('已复制文件名')).toBeVisible();
  fireEvent.click(copy);
  expect(await within(detail).findByText('无法自动复制，请选中文件名复制。')).toBeVisible();
}, 6000);

test('selecting a prompt card previews it without starting a model call', async () => {
  const fetch = vi.fn(
    async (path: string) =>
      new Response(
        JSON.stringify(
          path.endsWith('/prompt-cards')
            ? [{ id: 'one', title: '棚拍', version: 1, prompt: '白底实拍' }]
            : [],
        ),
      ),
  );
  vi.stubGlobal('fetch', fetch);
  const onPrompt = vi.fn();
  const draft = { id: 'draft-one', task_id: 'task-one', version: 1, prompt: '' } as Draft;
  render(
    <ImageProduction
      draft={draft}
      token="test"
      disabled={false}
      onSaved={vi.fn()}
      onPrompt={onPrompt}
    />,
  );
  await screen.findByRole('option', { name: '棚拍 · V1' });
  fireEvent.change(screen.getByRole('combobox', { name: '快捷词卡片' }), {
    target: { value: 'one' },
  });
  expect(screen.getByText('白底实拍')).toBeVisible();
  expect(onPrompt).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '替换正文' }));
  expect(onPrompt).toHaveBeenCalledWith('白底实拍');
  fireEvent.click(screen.getByRole('button', { name: '优化提示词' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('请先填写并保存提示词');
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('quick creation shows the applied company template in creation settings and Escape returns focus', async () => {
  const product: Product = {
    id: 'sku-1', sku: 'SHOE', name: '帆布鞋', category: 'apparel',
    version: 1, fact_version: 1, facts: {}, photos: [], readiness: {},
  };
  vi.stubGlobal('fetch', async (path: string) => Response.json(path.includes('/templates?')
    ? { items: [{ id: 'template', published_version: 1, content: {
      name: '商品摄影', purpose: 'main', prompt: '柔和侧光', parameters: defaults,
    } }] }
    : path.endsWith('/templates/template/versions/1') ? { name: '商品摄影' } : []));
  const selected: Draft = {
    id: 'quick', task_id: 'task-one', product_id: product.id, version: 1,
    purpose: 'main', slot: 'primary', prompt: '已有正文', parameters: defaults, references: [],
    template_id: 'template', template_version: 1, video_parameters: null,
  };
  render(<QuickEditorFixture product={product} purpose="main" editorId="quick" categories={[]}
    token="test" selected={selected} busy={false} loading={false} onCreate={vi.fn()} onEdit={vi.fn()}
    onBusy={vi.fn()} onSaved={vi.fn()} />);
  const trigger = screen.getByRole('button', { name: '创作设置' });
  fireEvent.click(trigger);
  const picker = screen.getByRole('group', { name: '创作设置' });
  expect(picker.closest('.studio-toolbar')).not.toBeNull();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  const template = await within(picker).findByRole('radio', { name: '商品摄影 · V1' });
  expect(await within(picker).findByText('当前模板：商品摄影 · V1')).toBeVisible();
  expect(within(picker).getByRole('button', { name: '取消应用模板' })).toBeEnabled();
  fireEvent.click(template);
  expect(within(picker).getByRole('button', { name: '确认应用' })).toBeEnabled();
  fireEvent.keyDown(template, { key: 'Escape' });
  expect(picker).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
});

test.each(['ready', 'unverified'] as const)(
  'quick prompt optimization handles %s without opening a dialog or generating',
  async (status) => {
  const product: Product = {
    id: 'sku-1', sku: 'SHOE', name: '帆布鞋', category: 'apparel',
    version: 1, fact_version: 1, facts: {}, photos: [], readiness: {},
  };
  const draft: Draft = {
    id: 'draft-one', task_id: 'task-one', product_id: product.id, version: 1,
    purpose: 'detail', entry: 'quick', slot: 'primary', prompt: '参考[[ref:photo]]生成一张白底商品图。',
    parameters: defaults, references: [{
      id: 'photo', kind: 'upload', origin: 'independent', usage: 'expression',
      source_id: 'file', source_version: 1, file_id: 'file', file_version: 1,
      label: '商品图', media: 'image',
    }], template_id: null, template_version: null,
    video_parameters: null,
  };
  const suggestion = '以[[ref:photo]]为商品参考，纯白背景下正面平视拍摄，柔光突出鞋面轮廓。';
  const advice = deferredResponse();
  const posts: string[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (init?.method !== 'POST') return Response.json([]);
    posts.push(path);
    if (path.endsWith('/creations/draft-one/assistances')) {
      expect(JSON.parse(String(init.body))).toEqual({ kind: 'optimize', expected_version: 1 });
      return advice.promise;
    }
    if (path.endsWith('/assistances/advice/apply'))
      return Response.json({ ...draft, version: 2, prompt: suggestion });
    return new Response(null, { status: 404 });
  });
  function Editor() {
    const [selected, onSaved] = useState(draft);
    const [busy, onBusy] = useState(false);
    return <QuickEditorFixture product={product} purpose="detail" editorId={draft.id}
      categories={[]} token="test" selected={selected} busy={busy} loading={false}
      onCreate={vi.fn()} onEdit={vi.fn()} onBusy={onBusy} onSaved={onSaved} />;
  }
  render(<Editor />);
  const prompt = screen.getByRole('textbox', { name: '提示词' });
  fireEvent.click(screen.getByRole('button', { name: '优化提示词' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '优化中…' })).toBeDisabled();
  advice.resolve(Response.json({
    id: 'advice', creation_id: draft.id, source_version: draft.version,
    original: draft.prompt, suggestion: status === 'ready' ? suggestion : null, status,
  }));
  await waitFor(() => expect(screen.getByRole('button', { name: '优化提示词' })).toBeEnabled());
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  if (status === 'ready') {
    expect(prompt).toHaveTextContent(/^以图片 1为商品参考，纯白背景下正面平视拍摄，柔光突出鞋面轮廓。$/);
  } else {
    expect(prompt).toHaveTextContent(/^参考图片 1生成一张白底商品图。$/);
    expect(screen.getByRole('alert')).toHaveTextContent('原提示词已保留');
  }
  expect(within(prompt).getAllByText('图片 1')).toHaveLength(1);
  expect(posts).toEqual([
    expect.stringMatching(/\/creations\/draft-one\/assistances$/),
    ...(status === 'ready' ? [expect.stringMatching(/\/assistances\/advice\/apply$/)] : []),
  ]);
});

test('quick generation saves edits before submitting and retries with the same request key', async () => {
  const product: Product = {
    id: 'sku-1',
    sku: 'TEST-SHOE',
    name: '测试鞋',
    category: 'apparel',
    version: 1,
    fact_version: 1,
    facts: {},
    photos: [],
    readiness: {},
  };
  const draft: Draft = {
    id: 'draft-one',
    task_id: 'task-one',
    version: 1,
    prompt: '',
    references: [],
    product_id: product.id,
    purpose: 'main',
    entry: 'quick',
    slot: 'primary',
    parameters: defaults,
    template_id: null,
    template_version: null,
    video_parameters: null,
  };
  const writes: { method?: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
    if (init.method === 'PATCH' || init.method === 'POST') {
      writes.push({ method: init.method, body: JSON.parse(String(init.body)) });
      if (init.method === 'PATCH')
        return Response.json({ ...draft, prompt: '柔和侧光', version: 2 });
      if (writes.length === 2) throw new TypeError('提交响应丢失');
      return Response.json({ id: 'job-one', outputs: [{ id: 'output-one', status: 'queued' }] });
    }
    return Response.json([]);
  });
  const props = {
    product,
    purpose: 'main' as const,
    editorId: draft.id,
    categories: [],
    token: 'test',
    busy: false,
    loading: false,
    onCreate: async () => draft,
    onEdit: vi.fn(),
    onBusy: vi.fn(),
    onSaved: vi.fn(),
    onProductSaved: vi.fn(),
  };
  const edits = { prompt: '柔和侧光', parameters: defaults };
  const page = render(<QuickEditorFixture {...props} edits={edits} />);
  fireEvent.click(screen.getByRole('button', { name: '生成图片' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('提交响应丢失');
  expect(writes[0]).toEqual({ method: 'PATCH', body: { ...edits, expected_version: 1 } });
  expect(writes[1]).toEqual({
    method: 'POST',
    body: { expected_version: 2, idempotency_key: expect.any(String) },
  });
  const updated = props.onSaved.mock.calls[0][0] as Draft;
  page.rerender(<QuickEditorFixture {...props} selected={updated} />);
  expect(screen.getByRole('alert').closest('.studio-composer')).not.toBeNull();
  expect(screen.getByRole('button', { name: '优化提示词' }).closest('.studio-toolbar')).not.toBeNull();
  expect(screen.getByRole('button', { name: '创作设置' }).closest('.studio-toolbar')).not.toBeNull();
  expect(screen.queryByLabelText('解析参考图')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '生成图片' }));
  expect(await screen.findByRole('button', { name: '取消排队' })).toBeVisible();
  expect(writes.slice(2)).toEqual([writes[1]]);
  expect(screen.getByRole('button', { name: '制作中' })).toBeDisabled();
});

test('quick material sources add SKU photos in one selection and upload only to the draft', async () => {
  const product = {
    id: 'sku-1',
    sku: 'SHOE',
    name: '帆布鞋',
    category: 'apparel',
    version: 1,
    fact_version: 1,
    facts: {},
    readiness: {},
    photos: [
      { file_id: 'front', version: 2 },
      { file_id: 'side', version: 1 },
    ],
  } satisfies Product;
  const draft: Draft = {
    id: 'draft-one',
    task_id: 'task-one',
    version: 1,
    prompt: '',
    references: [],
    product_id: product.id,
    purpose: 'main',
    entry: 'quick',
    slot: 'primary',
    parameters: defaults,
    template_id: null,
    template_version: null,
    video_parameters: null,
  };
  const selected: Draft = {
    ...draft,
    version: 2,
    references: [
      {
        id: 'ref-front',
        kind: 'upload',
        usage: 'product',
        origin: 'independent',
        source_id: 'front',
        file_id: 'front',
        file_version: 2,
        source_version: 2,
        label: 'front.png',
        media: 'image',
      },
    ],
  };
  const both: Draft = {
    ...selected, version: 3, references: [
      selected.references[0],
      { ...selected.references[0], id: 'ref-side', file_id: 'side', source_id: 'side', label: 'side.png' },
    ],
  };
  const removed = { ...both, version: 4, references: both.references.slice(1) };
  let sideAttempts = 0;
  const fetch = vi.fn(async (url: string, req?: RequestInit) => {
    if (req?.method === 'POST' && url.endsWith('/references')) {
      const { source_id } = JSON.parse(String(req.body));
      if (source_id === 'front') return Response.json(selected);
      if (++sideAttempts === 1) return Response.json({ detail: 'reference_not_ready' }, { status: 422 });
      return Response.json(both);
    }
    if (req?.method === 'DELETE') return Response.json(removed);
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetch);
  const props = {
    product,
    purpose: 'main' as const,
    editorId: draft.id,
    categories: [],
    token: 'test',
    busy: false,
    loading: false,
    onCreate: async () => draft,
    onEdit: vi.fn(),
    onBusy: vi.fn(),
    onSaved: vi.fn(),
  };
  const page = render(<QuickEditorFixture {...props} selected={draft} />);
  expect(screen.queryByRole('list', { name: '本次生成素材' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '参考素材' }));
  const menu = await screen.findByRole('menu');
  expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent))
    .toEqual(['选择商品实拍', '本地上传', '资产库']);
  fireEvent.click(within(menu).getByRole('menuitem', { name: '选择商品实拍' }));
  const dialog = screen.getByRole('dialog', { name: '选择商品实拍' });
  fireEvent.click(within(dialog).getByRole('button', { name: '实拍 1' }));
  fireEvent.click(within(dialog).getByRole('button', { name: '实拍 2' }));
  expect(within(dialog).getByRole('button', { name: '实拍 1', pressed: true })).toBeVisible();
  expect(fetch.mock.calls.filter(([, req]) => req?.method === 'POST')).toHaveLength(0);
  fireEvent.click(within(dialog).getByRole('button', { name: '添加 2 张' }));
  await within(dialog).findByRole('alert');
  page.rerender(<QuickEditorFixture {...props} selected={selected} />);
  expect(within(dialog).getByRole('button', { name: '实拍 1 · 已添加' })).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: '添加 1 张' }));
  await vi.waitFor(() => expect(props.onSaved).toHaveBeenLastCalledWith(both));
  expect(fetch.mock.calls.filter(([, req]) => req?.method === 'POST').map(([, req]) =>
    JSON.parse(String(req?.body)))).toEqual([
    { expected_version: 1, kind: 'upload', usage: 'product', source_id: 'front', file_version: 2 },
    { expected_version: 2, kind: 'upload', usage: 'product', source_id: 'side', file_version: 1 },
    { expected_version: 2, kind: 'upload', usage: 'product', source_id: 'side', file_version: 1 },
  ]);
  page.rerender(<QuickEditorFixture {...props} selected={both} />);
  const materials = screen.getByRole('list', { name: '本次生成素材' });
  expect(materials).toHaveTextContent(/^$/);
  expect(within(materials).getAllByRole('img')).toHaveLength(2);
  fireEvent.click(within(materials).getByRole('button', { name: '移除图片 1' }));
  await vi.waitFor(() => expect(props.onSaved).toHaveBeenLastCalledWith(removed));

  const uploaded: Draft = {
    ...removed, version: 5, references: [...removed.references, {
      ...selected.references[0], id: 'ref-local', usage: 'expression',
      file_id: 'new-photo', source_id: 'new-photo', label: 'new.png',
    }],
  };
  fetch.mockImplementation(async (url, req) => {
    if (url.endsWith('/files/uploads')) {
      return Response.json({ id: 'new-photo', upload_path: '/upload-new-photo' });
    }
    if (req?.method === 'PUT') return new Response(null, { status: 204 });
    if (url.endsWith('/complete')) return Response.json({ id: 'new-photo' });
    if (url.endsWith('/references')) return Response.json(uploaded);
    return Response.json([]);
  });
  page.rerender(<QuickEditorFixture {...props} selected={removed} />);
  fireEvent.click(screen.getByRole('button', { name: '参考素材' }));
  const localUpload = screen.getByLabelText('本地上传文件');
  const openPicker = vi.spyOn(localUpload, 'click');
  fireEvent.click(await screen.findByRole('menuitem', { name: '本地上传' }));
  expect(openPicker).toHaveBeenCalledOnce();
  fireEvent.change(localUpload, {
    target: { files: [new File(['xyz'], 'new.png', { type: 'image/png' })] },
  });
  await vi.waitFor(() => expect(props.onSaved).toHaveBeenLastCalledWith(uploaded));
  expect(fetch.mock.calls.some(([url]) => url.endsWith('/facts'))).toBe(false);
  const attach = fetch.mock.calls.filter(([url]) => url.endsWith('/references')).at(-1);
  expect(JSON.parse(String(attach?.[1]?.body))).toEqual({
    expected_version: 4, source_id: 'new-photo', kind: 'upload',
  });
  const caseItem = {
    id: 'case-one', name: '侧光构图案例', source: '工作室', category: 'apparel',
    media: 'image', file_id: 'case-file', file_version: 1, version: 1,
    usage_scope: '内部使用', usage_purposes: ['main'],
  };
  const manualEdits = { prompt: '保留手写提示词', parameters: uploaded.parameters };
  const withCase: Draft = {
    ...uploaded, version: 6, references: [...uploaded.references, {
      id: 'ref-case', kind: 'case', usage: 'expression', origin: 'independent',
      source_id: caseItem.id, source_version: 1, file_id: caseItem.file_id,
      file_version: 1, label: caseItem.name, media: 'image',
    }],
  };
  fetch.mockImplementation(async (url) => {
    if (url.includes('/cases/featured?')) return Response.json({
      items: [
        { ...caseItem, can_add_reference: true, can_import_prompt: false },
        { ...caseItem, id: 'restricted', name: '跨品类案例', can_add_reference: false, can_import_prompt: false },
      ],
      next_cursor: null,
    });
    if (url.endsWith('/references')) return Response.json(withCase);
    return Response.json([]);
  });
  page.rerender(<QuickEditorFixture {...props} selected={uploaded} edits={manualEdits} />);
  expect(within(screen.getByLabelText('快捷提示词')).getAllByRole('button', { pressed: false })).toHaveLength(3);
  const featured = screen.getByRole('button', { name: '精选案例' });
  featured.focus();
  fireEvent.click(featured);
  const inspiration = screen.getByRole('dialog', { name: '精选案例' });
  const [licensed, restricted] = await within(inspiration).findAllByRole('article');
  expect(licensed).toHaveTextContent(caseItem.name);
  expect(licensed).toHaveTextContent('可作参考');
  expect(restricted).toHaveTextContent('仅供浏览');
  fireEvent.click(within(restricted).getByRole('button'));
  expect(within(inspiration).queryByRole('button', { name: '添加为参考' })).not.toBeInTheDocument();
  fireEvent.click(within(inspiration).getByRole('button', { name: '返回案例' }));
  fireEvent.click(within(licensed).getByRole('button'));
  expect(within(inspiration).getByText(caseItem.usage_scope, { exact: false })).toBeVisible();
  fireEvent.click(within(inspiration).getByRole('button', { name: '添加为参考' }));
  await waitFor(() => expect(props.onSaved).toHaveBeenLastCalledWith(withCase));
  expect(fetch.mock.calls.filter(([url]) => url.includes('/cases/featured?')).at(-1)?.[0])
    .toContain('category=apparel&purpose=main');
  const caseWrite = fetch.mock.calls.filter(([url]) => url.endsWith('/references')).at(-1);
  expect(caseWrite?.[0]).toMatch(/\/creations\/draft-one\/references$/);
  expect(JSON.parse(String(caseWrite?.[1]?.body))).toEqual({
    expected_version: 5, kind: 'case', source_id: caseItem.id, source_version: 1, file_version: 1,
  });
  page.rerender(<QuickEditorFixture {...props} selected={withCase} edits={manualEdits} />);
  expect(within(inspiration).getByRole('button', { name: '已添加为参考' })).toBeDisabled();
  fireEvent.click(within(inspiration).getByRole('button', { name: '关闭' }));
  expect(inspiration).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '提示词' })).toHaveTextContent(manualEdits.prompt);
  expect(within(screen.getByRole('list', { name: '本次生成素材' })).getAllByRole('img'))
    .toHaveLength(3);
});

test('quick image parameters use anchored selectors and are saved before generation', async () => {
  const product: Product = {
    id: 'sku', sku: 'TEST', name: '帆布鞋', category: 'apparel', version: 1,
    fact_version: 1, facts: {}, photos: [], readiness: {},
  };
  const draft: Draft = {
    id: 'draft-one', task_id: 'task-one', slot: 'primary', entry: 'quick', version: 1,
    product_id: product.id, purpose: 'main', prompt: '商品棚拍', parameters: defaults,
    references: [], template_id: null, template_version: null, video_parameters: null,
  };
  const square = { ratio: '1:1', resolution: '1K', width: 1024, height: 1024 };
  const legacyPortrait = { ratio: '3:4', resolution: '1.5K', width: 1152, height: 1536 };
  const portrait = { ratio: '3:4', resolution: '2K', width: 1536, height: 2048 };
  const capabilities: Capabilities = {
    model: defaults.model, max_outputs: 3, sizes: [square], video_models: ['seedance-2.0'],
    models: [
      { provider: 'ark', model: defaults.model, label: 'Seedream 5.5',
        sizes: [square], qualities: [], default_quality: null },
      { provider: 'gpt-image', model: 'gpt-image-2', label: 'gpt-image-2',
        sizes: [square, legacyPortrait, portrait], qualities: ['low', 'high'], default_quality: 'low' },
    ],
  };
  const writes: Array<{ method: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/creation-capabilities')) return Response.json(capabilities);
    if (init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body));
      writes.push({ method: 'PATCH', body });
      return Response.json({ ...draft, parameters: body.parameters, version: 2 });
    }
    if (init?.method === 'POST') {
      writes.push({ method: 'POST', body: JSON.parse(String(init.body)) });
      return Response.json({ id: 'job-one', outputs: [{ id: 'output-one', status: 'queued' }] });
    }
    return Response.json([]);
  });
  const onCreate = vi.fn(async () => draft);
  function Editor() {
    const [edits, setEdits] = useState<DraftEdits>();
    return <QuickEditorFixture product={product} purpose="main" editorId={draft.id}
      categories={[]} token="test" busy={false} loading={false} selected={draft} edits={edits}
      onCreate={onCreate} onEdit={(_id, next) => setEdits(next)}
      onSaved={vi.fn()} onBusy={vi.fn()} />;
  }
  render(<Editor />);
  expect(screen.getByRole('button', { name: '创作设置' })).toBeVisible();
  const modelTrigger = screen.getByRole('button', { name: /生成模型/ });
  fireEvent.click(modelTrigger);
  const models = screen.getByRole('group', { name: '生成模型' });
  const seedream = await within(models).findByRole('button', { name: 'Seedream 5.5', pressed: true });
  const gptImage = within(models).getByRole('button', { name: 'GPT Image 2', pressed: false });
  fireEvent.keyDown(seedream, { key: 'ArrowDown' });
  expect(gptImage).toHaveFocus();
  fireEvent.click(gptImage);
  expect(models).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /生成模型.*GPT Image 2/ })).toHaveFocus();

  fireEvent.click(screen.getByRole('button', { name: '画面规格，1:1 · 1K · 1 张' }));
  const specs = screen.getByRole('group', { name: '画面规格' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(within(specs).getByRole('button', { name: '3:4' }));
  expect(within(specs).getByText('1536 × 2048')).toBeVisible();
  expect(within(specs).queryByRole('button', { name: '1K' })).not.toBeInTheDocument();
  expect(within(specs).queryByRole('button', { name: '1.5K' })).not.toBeInTheDocument();
  expect(within(specs).getByRole('button', { name: '2K', pressed: true })).toBeVisible();
  fireEvent.click(within(specs).getByRole('button', { name: '高' }));
  expect(screen.queryByRole('button', { name: /^生成张数/ })).not.toBeInTheDocument();
  const counts = within(specs).getByRole('group', { name: '生成张数' });
  expect(within(counts).getAllByRole('button').map((button) => button.textContent)).toEqual(['1 张', '2 张']);
  const two = within(counts).getByRole('button', { name: '2 张' });
  fireEvent.click(two);
  expect(two).toHaveAttribute('aria-pressed', 'true');
  fireEvent.keyDown(two, { key: 'Escape' });
  expect(specs).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '画面规格，3:4 · 2K · 2 张' })).toHaveFocus();
  expect(onCreate).not.toHaveBeenCalled();
  expect(writes).toHaveLength(0);

  fireEvent.click(screen.getByRole('button', { name: '生成图片' }));
  await vi.waitFor(() => expect(writes).toHaveLength(2));
  expect(writes[0]).toEqual({
    method: 'PATCH',
    body: {
      expected_version: 1, prompt: draft.prompt,
      parameters: {
        provider: 'gpt-image', model: 'gpt-image-2', ratio: '3:4', resolution: '2K',
        quality: 'high', count: 2,
      },
    },
  });
  expect(writes[1]).toMatchObject({ method: 'POST', body: { expected_version: 2 } });
});
