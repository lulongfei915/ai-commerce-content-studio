import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PromptExpert } from '../src/features/promptExpert/PromptExpert';
import type { Task } from '../src/features/tasks/api';

const task: Task = {
  id: 'task', name: '蒸笼任务', status: 'draft', version: 1,
  products: [
    { id: 'steamer', name: '蒸笼', sku: 'STEAM', category: 'home', version: 1, fact_version: 1,
      photos: [], readiness: {}, facts: {} },
    { id: 'tray', name: '蒸盘', sku: 'TRAY', category: 'home', version: 1, fact_version: 1,
      photos: [], readiness: {}, facts: {} },
  ],
  positions: [{ id: 'main', product_id: 'steamer', purpose: 'main', status: 'unfilled' }],
};

const respond = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test('requires a task and SKU, preserves both media forms, and preserves edits when regeneration fails', async () => {
  const calls: object[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/tasks?q=')) return respond({ items: [task] });
    if (url.endsWith('/tasks/task')) return respond(task);
    if (url.endsWith('/generate')) {
      calls.push(JSON.parse(String(init?.body)));
      return calls.length === 2 ? respond({ detail: 'expert_generation_failed' }, 502) :
        respond({ id: 'run', fact_version: 1, items: [{ title: '卖点图', prompt: '展示蒸笼' }],
          bindings: [], guidance: [] }, 201);
    }
    throw new Error(url);
  }));
  render(<PromptExpert token="token" onImported={vi.fn()} />);
  fireEvent.change(screen.getByLabelText(/创作要求/), { target: { value: '呈现的卖点' } });
  expect(screen.getByRole('button', { name: '生成提示词' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '选择任务' }));
  fireEvent.click(await screen.findByRole('button', { name: /蒸笼任务/ }));
  expect(screen.getByRole('button', { name: '生成提示词' })).toBeDisabled();
  fireEvent.change(await screen.findByLabelText('当前 SKU'), { target: { value: 'steamer' } });
  fireEvent.click(screen.getByRole('button', { name: '生成提示词' }));
  const editor = await screen.findByRole('textbox', { name: /提示词正文/ });
  fireEvent.change(editor, { target: { value: '保留已编辑的正文' } });
  fireEvent.click(screen.getByRole('button', { name: '视频提示词' }));
  fireEvent.click(screen.getByRole('button', { name: '上传参考视频改写' }));
  fireEvent.change(screen.getByLabelText(/希望保留/), { target: { value: '运镜节奏' } });
  expect(screen.getByRole('button', { name: '生成参考改写提示词' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '图片提示词' }));
  expect(screen.getByLabelText(/创作要求/)).toHaveValue('呈现的卖点');
  fireEvent.click(screen.getByRole('button', { name: '生成提示词' }));
  fireEvent.click(screen.getByRole('button', { name: '确认重新生成' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('模型暂未返回可用结果');
  expect(screen.getByRole('textbox', { name: /提示词正文/ })).toHaveValue('保留已编辑的正文');
  expect(calls[0]).toMatchObject({ task_id: 'task', product_id: 'steamer', kind: 'selling' });
  fireEvent.click(screen.getByRole('button', { name: '视频提示词' }));
  expect(screen.getByLabelText(/希望保留/)).toHaveValue('运镜节奏');
});

test('retries the same quick import confirmation with the same idempotency key and version', async () => {
  const attempts: object[] = [];
  const imported = vi.fn();
  const draft = { id: 'saved', prompt: '已有草稿', references: [], version: 7 };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith('/generate')) {
      return respond({ id: 'run', fact_version: 1, items: [{ title: '卖点图', prompt: '展示蒸笼' }],
        bindings: [], guidance: [] }, 201);
    }
    if (url.endsWith('/imports/preview')) {
      return respond({ draft, specification: { ratio: '1:1', resolution: '1K', model: 'seedream-5.5' },
        ready_images: [], missing_images: [] });
    }
    if (url.endsWith('/imports')) {
      attempts.push(JSON.parse(String(init?.body)));
      if (attempts.length === 1) throw new TypeError('Network interrupted');
      return respond([draft], 201);
    }
    throw new Error(url);
  }));
  render(<PromptExpert token="token" initialTask={task} initialProduct="steamer" onImported={imported} />);
  fireEvent.click(screen.getByRole('button', { name: '生成提示词' }));
  fireEvent.click(await screen.findByRole('button', { name: /导入快捷生成/ }));
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByText('已有草稿')).toBeInTheDocument();
  expect(within(dialog).getByRole('radio', { name: '追加到末尾' })).toBeChecked();
  fireEvent.click(within(dialog).getByRole('button', { name: '确认导入' }));
  await within(dialog).findByRole('alert');
  fireEvent.click(within(dialog).getByRole('button', { name: '重试确认' }));
  await waitFor(() => expect(imported).toHaveBeenCalledWith(task, draft, 'quick', 'main'));
  expect(attempts[0]).toMatchObject({ action: 'append', expected_version: 7, position_id: 'main' });
  expect(attempts[0]).toEqual(attempts[1]);
});

test('video reference mode removes platform and quantity after switching from a multi-video brief', () => {
  render(<PromptExpert token="token" initialTask={task} initialProduct="steamer" onImported={vi.fn()} />);
  expect(screen.queryByText('查看图片提示词示例')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '视频提示词' }));
  fireEvent.change(screen.getByLabelText('生成范围'), { target: { value: 'multiple' } });
  expect(screen.getByLabelText('生成条数')).toHaveValue('3');
  fireEvent.click(screen.getByRole('button', { name: '上传参考视频改写' }));
  expect(screen.getByRole('button', { name: '上传参考视频' })).toBeVisible();
  expect(screen.queryByLabelText('平台分类')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('生成范围')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('生成条数')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '按要求写提示词' }));
  expect(screen.getByLabelText('生成条数')).toHaveValue('3');
});
