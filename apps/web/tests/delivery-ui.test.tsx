import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Session } from '../src/features/auth/session';
import type { TaskResult } from '../src/features/creation/results';
import { defaultVideo, defaults, type Draft } from '../src/features/creation/api';
import type { Task } from '../src/features/tasks/api';
import { CompanyResults } from '../src/features/tasks/CompanyResults';
import { TaskStudio } from '../src/features/tasks/TaskStudio';
import { useState } from 'react';

const task: Task = {
  id: 'task', name: '商品上新', status: 'draft', version: 1,
  products: [{
    id: 'shoe', name: '帆布鞋', sku: 'SHOE', category: 'apparel', facts: {},
    photos: [], fact_version: 1, version: 1, readiness: {},
  }],
  positions: [{ id: 'pos', product_id: 'shoe', purpose: 'main', status: 'adopted' }],
};
const session: Session = {
  role: 'admin', csrf_token: 'test', permissions: ['view', 'adopt', 'download'],
  email: 'admin@example.test', user_id: 'admin', tenant: { id: 't', name: '测试公司', slug: 't' },
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('making a video from delivery carries the target and saves its specifications before submission', async () => {
  const position = {
    id: 'film', product_id: 'shoe', purpose: 'video', status: 'unfilled',
    ratio: '9:16', resolution: '1080p', duration: 8,
  } as const;
  const current = { ...task, positions: [task.positions[0], position] };
  const creator: Session = { ...session, permissions: [...session.permissions, 'create'] };
  const draft: Draft = {
    id: 'video-draft', task_id: task.id, product_id: 'shoe', entry: 'quick', slot: 'primary',
    prompt: '平稳拍摄商品', purpose: 'video', version: 2, video_parameters: defaultVideo,
    parameters: defaults, references: [], template_id: null, template_version: null,
  };
  const writes: { method?: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url.endsWith('/adoption')) return Response.json(null);
    if (url.includes('/creations?')) return Response.json([draft]);
    if (init?.method === 'PATCH' || init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      writes.push({ method: init.method, body });
      return Response.json(init.method === 'PATCH' ? { ...draft, ...body, version: 3 } : {
        id: 'job', media: 'video', outputs: [{ id: 'output', status: 'queued' }],
      });
    }
    return Response.json([]);
  });
  function Fixture() {
    const [target, setTarget] = useState<string>();
    return target ? (
      <TaskStudio task={current} session={creator} entry="quick" categories={[]} initialPosition={target}
        onDirty={() => {}} onBack={() => {}} onAddProducts={() => {}} onTaskChange={() => {}}
        onProductSaved={() => {}} />
    ) : (
      <CompanyResults current={current} session={creator} review={false} onReturn={() => {}}
        onCreatePosition={setTarget} />
    );
  }
  render(<Fixture />);
  const videoCard = (await screen.findByRole('heading', { name: '带货视频' })).closest('article')!;
  fireEvent.click(within(videoCard).getByRole('button', { name: '制作此位置' }));
  const generate = await screen.findByRole('button', { name: '生成视频' });
  await waitFor(() => expect(generate).toBeEnabled());
  expect(screen.getByRole('button', { name: /画面规格.*9:16.*1080p/ })).toBeVisible();
  expect(screen.getByRole('button', { name: /视频时长.*8 秒/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: '成片分镜' })).toBeNull();
  fireEvent.click(generate);
  await waitFor(() => expect(writes).toEqual([
    { method: 'PATCH', body: expect.objectContaining({
      expected_version: 2,
      video_parameters: expect.objectContaining({ ratio: '9:16', resolution: '1080p', duration: 8 }),
    }) },
    { method: 'POST', body: expect.objectContaining({ expected_version: 3, position_id: 'film' }) },
  ]));
});

test('delivery compares V1 images and only changes the receipt after confirmation', async () => {
  const first: TaskResult = {
    version_id: 'v1a', asset_id: 'a', task_id: task.id, product_id: 'shoe', purpose: 'main',
    label: 'a76ed4d7-10b0-4e77-901e-0983ba09551e.png', sku: 'SHOE', version: 1,
    status: 'approved', media: 'image', previewable: true, file_version: 1, referenceable: true,
    creation_id: 'c', execution_id: 'e', file_id: 'f', width: 1024, height: 1024,
  };
  const second = { ...first, version_id: 'v1b', label: '41e37277-6d09-4d5b-9784-fafeda4eb62d.png' };
  const third = { ...first, version_id: 'v1c', label: '第三份主图.png' };
  let adopted = first.version_id;
  let conflicted = false;
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.includes('/assets?')) return Response.json(conflicted ? [first, third] : [first, second, third]);
    if (url.endsWith('/pos/adoption')) {
      if (init.method === 'PUT') {
        const { version_id, expected_version_id } = JSON.parse(String(init.body));
        expect(expected_version_id).toBe(adopted);
        if (version_id === second.version_id) {
          conflicted = true;
          return Response.json({ detail: 'version_already_adopted' }, { status: 409 });
        }
        adopted = version_id;
      }
      return Response.json({ version_id: adopted, download: `/private/${adopted}` });
    }
    return new Response(null, { status: 404 });
  });
  await act(async () => {
    render(<CompanyResults current={task} session={session} review={false} onReturn={() => {}} />);
  });
  const open = await screen.findByRole('button', { name: '更换版本' });
  const picker = () => within(screen.getByRole('dialog', { name: '选择交付版本' }));
  fireEvent.click(open);
  expect(picker().getAllByRole('radio')).toHaveLength(3);
  expect(picker().getAllByRole('radio')[0]).toBeChecked();
  expect(picker().getByText('当前交付', { exact: true })).toBeVisible();
  expect(picker().getByRole('button', { name: '确认更换' })).toBeDisabled();
  fireEvent.click(picker().getAllByRole('radio')[1]);
  fireEvent.click(picker().getByRole('button', { name: '取消' }));
  expect(adopted).toBe(first.version_id);
  fireEvent.click(open);
  fireEvent.click(picker().getAllByRole('radio')[1]);
  fireEvent.click(picker().getByRole('button', { name: '确认更换' }));
  expect(await picker().findByRole('alert')).toHaveTextContent('已被其他交付位置采用');
  await waitFor(() => expect(picker().getAllByRole('radio')).toHaveLength(2));
  const remaining = picker().getAllByRole('radio')[1];
  await waitFor(() => expect(remaining).toBeEnabled());
  expect(picker().getByRole('button', { name: '确认更换' })).toBeDisabled();
  fireEvent.click(remaining);
  fireEvent.click(picker().getByRole('button', { name: '确认更换' }));
  await screen.findByText('交付版本已更换');
  expect(screen.getByRole('link', { name: '下载交付版本' })).toHaveAttribute('href', '/private/v1c');
  const thumbnail = screen.getByRole('button', { name: '查看版本' }).querySelector('img');
  expect(thumbnail).toHaveAttribute('src', expect.stringContaining('v1c'));
});

test('delivery task switch marks the current task and switches to a search result', async () => {
  const select = vi.fn();
  const rows = [
    { ...task, contents: ['main'], progress: { adopted: 1, positions: 1 } },
    { ...task, id: 'other', name: '新品交付任务', contents: ['main'], progress: { adopted: 0, positions: 3 } },
  ];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('/tasks?')) {
      const query = new URL(url, 'http://localhost').searchParams.get('q');
      return Response.json({ items: query ? rows.filter((row) => row.name.includes(query)) : rows });
    }
    return Response.json(url.includes('/assets?') ? [] : null);
  });
  render(<CompanyResults current={task} session={session} review={false}
    onReturn={() => {}} onSelectTask={select} />);
  const trigger = screen.getByRole('button', { name: task.name });
  fireEvent.click(trigger);
  const panel = await screen.findByRole('region', { name: '切换交付任务' });
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(trigger).toHaveAttribute('aria-controls', panel.id);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.keyDown(within(panel).getByRole('searchbox'), { key: 'Escape' });
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  expect(trigger).toHaveFocus();
  fireEvent.click(trigger);
  const picker = within(await screen.findByRole('region', { name: '切换交付任务' }));
  const search = picker.getByRole('searchbox');
  expect(search).toHaveFocus();
  await waitFor(() => expect(picker.getByText('当前任务')).toBeVisible());
  expect(picker.queryByRole('button', { name: `查看交付：${task.name}` })).toBeNull();
  fireEvent.change(search, { target: { value: '新品' } });
  fireEvent.submit(search.closest('form')!);
  await waitFor(() => expect(picker.queryByText(task.name)).not.toBeInTheDocument());
  fireEvent.click(await picker.findByRole('button', { name: '查看交付：新品交付任务' }));
  expect(select).toHaveBeenCalledWith('other');
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
});
