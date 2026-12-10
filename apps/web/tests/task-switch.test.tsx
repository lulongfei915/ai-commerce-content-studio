import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import type { Session } from '../src/features/auth/session';
import { defaults, type Draft } from '../src/features/creation/api';
import type { TaskResult } from '../src/features/creation/results';
import type { Task } from '../src/features/tasks/api';
import { Workspace } from '../src/features/tasks/Workspace';

const session: Session = {
  tenant: { id: 'company', slug: 'company', name: '造物' },
  user_id: 'person',
  email: 'person@example.test',
  role: 'designer',
  permissions: ['view', 'create'],
  csrf_token: 'test',
};

function fixture(id: string, name: string, productName: string) {
  const product: Task['products'][number] = {
    id: `product-${id}`, sku: id, name: productName, category: 'apparel',
    version: 1, fact_version: 1, facts: {}, photos: [], readiness: {},
  };
  const task: Task = {
    id, name, version: 1, status: 'draft', products: [product],
    positions: [{ id: `position-${id}`, product_id: product.id, purpose: 'main', status: 'unfilled' }],
  };
  const draft: Draft = {
    id: `draft-${id}`, task_id: id, product_id: product.id, version: 1,
    purpose: 'main', entry: 'quick', slot: 'primary', prompt: `${productName}的已保存提示词`,
    parameters: defaults, references: [], template_id: null, template_version: null, video_parameters: null,
  };
  const result: TaskResult = {
    sku: product.sku, task_id: id, product_id: product.id, creation_id: draft.id,
    asset_id: `asset-${id}`, version_id: `result-${id}`, version: 1, execution_id: `execution-${id}`,
    label: `${productName}的作品`, purpose: 'main', media: 'image', status: 'pending_review',
    file_id: null, file_version: null, previewable: false, referenceable: false,
  };
  return { task, draft, result };
}

async function editPrompt(prompt: HTMLElement, value: string) {
  await act(async () => {
    prompt.firstElementChild!.textContent = value;
  });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('company library offers return to creation only when opened from an active workbench', async () => {
  const { task, result } = fixture('red', '春季上新', '红色帆布鞋');
  localStorage.setItem('zaowu-studio-task:company:person', task.id);
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith('/api/v1/tasks?')) return Response.json({ items: [task] });
    if (url === `/api/v1/tasks/${task.id}`) return Response.json(task);
    if (url.endsWith('/results?scope=mine')) return Response.json([result]);
    if (url.endsWith('/adoption')) return Response.json(null);
    return Response.json([]);
  });
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);
  const nav = within(screen.getByRole('navigation', { name: '工作区' }));
  const openLibrary = async () => {
    fireEvent.click(nav.getByRole('button', { name: '资产与交付' }));
    fireEvent.click(await screen.findByRole('button', { name: '公司素材' }));
    await screen.findByText('找到 0 份已批准素材');
  };
  await openLibrary();
  await waitFor(() => expect(screen.queryByRole('button', { name: '返回创作' })).not.toBeInTheDocument());
  fireEvent.click(nav.getByRole('button', { name: '快捷生成' }));
  expect(await screen.findByText(result.label)).toBeVisible();
  await openLibrary();
  const back = screen.getByRole('button', { name: '返回创作' });
  expect(back).toHaveTextContent('返回创作');
  fireEvent.click(back);
  expect(await screen.findByText(result.label)).toBeVisible();
  fireEvent.click(nav.getByRole('button', { name: '全部任务' }));
  await openLibrary();
  expect(screen.queryByRole('button', { name: '返回创作' })).not.toBeInTheDocument();
});

test.each(['task list', 'last task'] as const)(
  'quick results start with task details from the %s and are requested once',
  async (entry) => {
    const { task, result } = fixture('red', '春季上新', '红色帆布鞋');
    const base = `/api/v1/tasks/${task.id}`;
    let finishTask!: (response: Response) => void;
    const detail = new Promise<Response>((resolve) => { finishTask = resolve; });
    const fetchMock = vi.fn<typeof fetch>(async (url) => {
      const path = String(url);
      if (path.startsWith('/api/v1/tasks?')) return Response.json({ items: [task] });
      if (path === base) return detail;
      if (path === `${base}/results?scope=mine`) return Response.json([result]);
      return Response.json([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    if (entry === 'last task') localStorage.setItem('zaowu-studio-task:company:person', task.id);
    render(<StrictMode><Workspace session={session} busy={false} error={null} onLogout={vi.fn()} /></StrictMode>);

    fireEvent.click(entry === 'task list'
      ? await screen.findByRole('button', { name: `继续制作：${task.name}` })
      : screen.getByRole('button', { name: '快捷生成' }));
    const requests = (path: string) => fetchMock.mock.calls.filter(([url]) => url === path);
    await waitFor(() => expect(requests(`${base}/results?scope=mine`)).toHaveLength(1));
    expect(screen.getByRole('status')).toHaveTextContent('正在加载任务');

    finishTask(Response.json(task));
    expect(await screen.findByText(result.label)).toBeVisible();
    expect(requests(`${base}/results?scope=mine`)).toHaveLength(1);
    expect(requests(`${base}/creations?entry=quick&primary=false`)).toHaveLength(1);
  },
);

test('a failed quick results read can be retried without reopening the task', async () => {
  const { task, result } = fixture('red', '春季上新', '红色帆布鞋');
  let attempts = 0;
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url) => {
    const path = String(url);
    if (path.startsWith('/api/v1/tasks?')) return Response.json({ items: [task] });
    if (path === `/api/v1/tasks/${task.id}`) return Response.json(task);
    if (path.endsWith('/results?scope=mine')) {
      return ++attempts === 1 ? Response.json({}, { status: 503 }) : Response.json([result]);
    }
    return Response.json([]);
  }));
  render(<StrictMode><Workspace session={session} busy={false} error={null} onLogout={vi.fn()} /></StrictMode>);
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${task.name}` }));
  expect(await screen.findByRole('alert')).toHaveTextContent('创作结果加载失败');
  fireEvent.click(screen.getByRole('button', { name: '重试' }));
  expect(await screen.findByText(result.label)).toBeVisible();
  expect(attempts).toBe(2);
});

test('a failed draft read can be retried from the composer without reloading results', async () => {
  const { task, draft, result } = fixture('red', '春季上新', '红色帆布鞋');
  let draftReads = 0;
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const path = String(url);
    if (path.startsWith('/api/v1/tasks?')) return Response.json({ items: [task] });
    if (path === `/api/v1/tasks/${task.id}`) return Response.json(task);
    if (path.endsWith('/creations?entry=quick&primary=false')) {
      if (++draftReads === 1) throw new TypeError('Failed to fetch');
      return Response.json([draft]);
    }
    if (path.endsWith('/results?scope=mine')) return Response.json([result]);
    if (path.endsWith('/adoption')) return Response.json(null);
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${task.name}` }));

  const composer = within(await screen.findByRole('region', { name: '快捷创作' }));
  expect(await composer.findByRole('alert')).toHaveTextContent('草稿加载失败');
  expect(screen.queryByText('Failed to fetch')).not.toBeInTheDocument();
  expect(await screen.findByText(result.label)).toBeVisible();
  fireEvent.click(composer.getByRole('button', { name: '重试读取草稿' }));

  await waitFor(() => expect(composer.getByRole('textbox', { name: '提示词' })).toHaveTextContent(draft.prompt));
  expect(composer.queryByRole('alert')).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/results?scope=mine'))).toHaveLength(1);
});

test('a failed task switch cancels only the target prefetch', async () => {
  const red = fixture('red', '春季上新', '红色帆布鞋');
  const blue = fixture('blue', '秋季上新', '蓝色帆布鞋');
  let finishResults!: (response: Response) => void;
  const results = new Promise<Response>((resolve) => { finishResults = resolve; });
  const signals = new Map<string, AbortSignal>();
  localStorage.setItem('zaowu-studio-recent-tasks:company:person', JSON.stringify([
    { id: blue.task.id, name: blue.task.name },
  ]));
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url);
    if (path.startsWith('/api/v1/tasks?')) return Response.json({ items: [red.task, blue.task] });
    if (path === '/api/v1/tasks/red') return Response.json(red.task);
    if (path === '/api/v1/tasks/blue') return Response.json({}, { status: 503 });
    if (path.endsWith('/results?scope=mine')) {
      if (init?.signal) signals.set(path, init.signal);
      return path.includes('/red/') ? results : new Promise<Response>(() => {});
    }
    return Response.json([]);
  }));
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${red.task.name}` }));
  fireEvent.click(await screen.findByRole('button', { name: `切换任务，当前：${red.task.name}` }));
  fireEvent.click(await within(await screen.findByRole('menu')).findByText(blue.task.name));

  expect(await screen.findByRole('button', { name: '重新加载任务' })).toBeVisible();
  expect(signals.get('/api/v1/tasks/blue/results?scope=mine')?.aborted).toBe(true);
  expect(signals.get('/api/v1/tasks/red/results?scope=mine')?.aborted).toBe(false);
  expect(screen.queryByText(blue.result.label)).not.toBeInTheDocument();
  finishResults(Response.json([red.result]));
  expect(await screen.findByText(red.result.label)).toBeVisible();
});

test('switching tasks from the workbench keeps the entry and loads only the target task context', async () => {
  const red = fixture('red', '春季上新', '红色帆布鞋');
  const blue = fixture('blue', '秋季上新 · 主图、详情素材 · 2026-11-29', '蓝色帆布鞋');
  const fetchMock = vi.fn<typeof fetch>(async (url) => {
    const path = String(url).split('?')[0];
    if (path === '/api/v1/tasks') {
      const query = new URL(String(url), window.location.origin).searchParams.get('q');
      const items = [red, blue].filter(({ task }) => !query || task.id === query).map(({ task }) => ({
        ...task,
        contents: ['main'],
        progress: { in_progress: 0, pending_review: 1, approved: 0, adopted: 0, positions: 1 },
      }));
      return Response.json({ items, next_cursor: null });
    }
    for (const { task, draft, result } of [red, blue]) {
      const base = `/api/v1/tasks/${task.id}`;
      if (path === base) return Response.json(task);
      if (path === `${base}/creations`) return Response.json([draft]);
      if (path === `${base}/results`) return Response.json([result]);
    }
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);

  const menuTrigger = (current: string) =>
    screen.findByRole('button', { name: `切换任务，当前：${current}` });
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${red.task.name}` }));
  const trigger = await menuTrigger(red.task.name);
  expect(screen.queryByRole('button', { name: '新建制作' })).not.toBeInTheDocument();
  fireEvent.click(trigger);
  const menu = await screen.findByRole('menu');
  expect(within(menu).queryByText('新建制作')).not.toBeInTheDocument();
  expect(within(menu).queryByText('任务设置')).not.toBeInTheDocument();
  fireEvent.click(trigger);
  const nav = screen.getByRole('navigation', { name: '工作区' });
  const allTasks = within(nav).getByRole('button', { name: '全部任务' });
  fireEvent.click(allTasks);
  expect(allTasks).toHaveAttribute('aria-current', 'page');
  await screen.findByRole('row', { name: /春季上新/ });
  const search = screen.getByRole('searchbox', { name: '搜索任务、商品或 SKU' });
  fireEvent.change(search, { target: { value: 'blue' } });
  await waitFor(() => expect(screen.queryByRole('row', { name: /春季上新/ })).not.toBeInTheDocument());
  const table = await screen.findByRole('table', { name: '任务进度' });
  expect(within(table).getByRole('columnheader', { name: '待审核' })).toBeVisible();
  const blueRow = within(table).getByRole('row', { name: /秋季上新/ });
  expect(within(blueRow).getByText(`${blue.task.name} · blue`)).toBeVisible();
  expect(within(blueRow).getByText('主图')).toBeVisible();
  expect(within(blueRow).getByRole('cell', { name: '1' })).toBeVisible();
  fireEvent.click(within(blueRow).getByRole('button', { name: `继续制作：${blue.task.name}` }));
  expect(await screen.findByText(blue.result.label)).toBeVisible();
  const blueTrigger = await menuTrigger(blue.task.name);
  expect(blueTrigger.textContent).toBe('秋季上新');
  expect(blueTrigger).toHaveAttribute('title', blue.task.name);
  fireEvent.click(blueTrigger);
  const blueMenu = await screen.findByRole('menu');
  await waitFor(() => expect(within(blueMenu).getByText('秋季上新', { exact: true })).toBeVisible());
  fireEvent.click(blueTrigger);
  const prompt = await waitFor(() => {
    const field = screen.getByRole('textbox', { name: '提示词' });
    expect(field).toHaveTextContent(blue.draft.prompt);
    return field;
  });
  await editPrompt(prompt, '尚未保存的蓝鞋提示词');

  const chooseRed = async () => {
    fireEvent.click(await menuTrigger(blue.task.name));
    fireEvent.click(await within(await screen.findByRole('menu')).findByText(red.task.name));
  };
  await chooseRed();
  expect(confirm).toHaveBeenCalledOnce();
  expect(prompt).toHaveTextContent('尚未保存的蓝鞋提示词');
  expect(screen.getByText(blue.result.label)).toBeVisible();

  confirm.mockReturnValue(true);
  await chooseRed();
  expect(await screen.findByText(red.result.label)).toBeVisible();
  expect(screen.queryByText(blue.result.label)).not.toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: '创作商品与用途' })).toHaveDisplayValue(
    '主图',
  );
  await waitFor(() => expect(screen.getByRole('textbox', { name: '提示词' })).toHaveTextContent(red.draft.prompt));
  expect(screen.getByRole('button', { name: '快捷生成' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('button', { name: '查看红色帆布鞋实拍与资料' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '更多任务操作' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '查看商品资料' }));
  const product = screen.getByRole('dialog', { name: '商品资料' });
  expect(within(product).getByRole('heading', { name: '红色帆布鞋' })).toBeVisible();
  expect(within(product).queryByText('蓝色帆布鞋')).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
});

test('task actions open the specific form and save a rename without leaving the current draft', async () => {
  const { task, draft, result } = fixture('red', '春季上新', '红色帆布鞋');
  const renamed = { ...task, name: '春季主图', version: 2 };
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    const path = String(url).split('?')[0];
    if (path === '/api/v1/tasks') return Response.json({ items: [task] });
    if (path === `/api/v1/tasks/${task.id}`) {
      return Response.json(init?.method === 'PATCH' ? renamed : task);
    }
    if (path === `/api/v1/tasks/${task.id}/creations`) return Response.json([draft]);
    if (path === `/api/v1/tasks/${task.id}/results`) return Response.json([result]);
    return Response.json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  const confirm = vi.spyOn(window, 'confirm');
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${task.name}` }));

  const prompt = await waitFor(() => {
    const field = screen.getByRole('textbox', { name: '提示词' });
    expect(field).toHaveTextContent(draft.prompt);
    return field;
  });
  await editPrompt(prompt, '未保存的提示词');

  const more = screen.getByRole('button', { name: '更多任务操作' });
  expect(screen.getByText('任务', { exact: true })).toBeVisible();
  expect(screen.getByText('用途', { exact: true })).toBeVisible();
  expect(screen.queryByRole('button', { name: '任务设置' })).not.toBeInTheDocument();
  fireEvent.click(more);
  fireEvent.click(await screen.findByRole('menuitem', { name: '修改任务名称' }));
  const rename = screen.getByRole('dialog', { name: '修改任务名称' });
  fireEvent.change(within(rename).getByRole('textbox', { name: '任务名称' }), {
    target: { value: renamed.name },
  });
  fireEvent.click(within(rename).getByRole('button', { name: '保存名称' }));
  expect(await screen.findByRole('heading', { name: renamed.name })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: '修改任务名称' })).not.toBeInTheDocument();
  const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
  expect(patch?.[0]).toBe(`/api/v1/tasks/${task.id}`);
  expect(JSON.parse(String(patch?.[1]?.body))).toEqual({ name: renamed.name, expected_version: task.version });

  fireEvent.click(more);
  fireEvent.click(await screen.findByRole('menuitem', { name: '添加商品到本次制作' }));
  const add = screen.getByRole('dialog', { name: '添加商品到本次制作' });
  expect(screen.getAllByRole('dialog')).toEqual([add]);
  fireEvent.click(within(add).getByRole('button', { name: '取消' }));
  expect(prompt).toHaveTextContent('未保存的提示词');
  expect(confirm).not.toHaveBeenCalled();
  expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
});

test('read-only members can view the task without mutation actions', async () => {
  const { task, result } = fixture('red', '春季上新', '红色帆布鞋');
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url) => {
    const path = String(url).split('?')[0];
    if (path === '/api/v1/tasks') return Response.json({ items: [task] });
    if (path === `/api/v1/tasks/${task.id}`) return Response.json(task);
    if (path === `/api/v1/tasks/${task.id}/results`) return Response.json([result]);
    return Response.json([]);
  }));
  render(<Workspace session={{ ...session, permissions: ['view'] }} busy={false} error={null} onLogout={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: `查看任务：${task.name}` }));
  expect(await screen.findByText(result.label)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '更多任务操作' }));
  const menu = await screen.findByRole('menu');
  await waitFor(() => expect(within(menu).getByRole('menuitem', { name: '查看商品资料' })).toBeVisible());
  expect(within(menu).queryByRole('menuitem', { name: '修改任务名称' })).not.toBeInTheDocument();
});

test('canvas leaves creation method selection to the workbench', async () => {
  const red = fixture('red', '春季上新', '红色帆布鞋');
  const blue = fixture('blue', '秋季上新', '蓝色帆布鞋');
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (url) => {
    const path = String(url).split('?')[0];
    if (path === '/api/v1/tasks') return Response.json({ items: [red.task, blue.task] });
    for (const { task, draft } of [red, blue]) {
      if (path === `/api/v1/tasks/${task.id}`) return Response.json(task);
      if (path === `/api/v1/tasks/${task.id}/creations`) return Response.json([draft]);
      if (path === `/api/v1/tasks/${task.id}/canvas`) return Response.json({
        nodes: [], edges: [], creations: [], layout: { version: 0, positions: [] }, viewport: null,
      });
    }
    return Response.json([]);
  }));
  render(<Workspace session={session} busy={false} error={null} onLogout={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${red.task.name}` }));
  await screen.findByRole('heading', { name: red.task.name, level: 2 });
  const nav = screen.getByRole('navigation', { name: '工作区' });
  fireEvent.click(within(nav).getByRole('button', { name: '画布' }));
  fireEvent.click(screen.getByRole('button', { name: '返回全部任务' }));
  expect(screen.getByRole('heading', { name: '全部任务' })).toBeVisible();
  fireEvent.click(await screen.findByRole('button', { name: `继续制作：${blue.task.name}` }));
  expect(await screen.findByRole('heading', { name: blue.task.name, level: 2 })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '更多任务操作' }));
  const actions = await screen.findByRole('menu');
  await waitFor(() => {
    expect(within(actions).getByRole('menuitem', { name: '重命名' })).toBeVisible();
    expect(within(actions).getByRole('menuitem', { name: '添加商品到任务' })).toBeVisible();
  });
  expect(within(actions).queryByRole('menuitem', { name: '新建制作' })).not.toBeInTheDocument();
  fireEvent.click(within(actions).getByRole('menuitem', { name: '添加商品到任务' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: '添加商品到本次制作' }))
    .getByRole('button', { name: '取消' }));
  expect(screen.queryByRole('button', { name: /切换制作方式/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '返回全部任务' }));
  fireEvent.click(within(nav).getByRole('button', { name: '快捷生成' }));
  expect(await screen.findByRole('heading', { name: blue.task.name })).toBeVisible();
  await waitFor(() => expect(screen.getByRole('textbox', { name: '提示词' })).toHaveTextContent(blue.draft.prompt));
});
