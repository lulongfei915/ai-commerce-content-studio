import { useEffect, useRef, useState } from 'react';
import { Dropdown } from 'antd';
import { CheckOutlined, DownOutlined } from '@ant-design/icons';

import type { Session } from '../auth/session';
import { listRecentTasks, purposeLabel, type Task } from './api';
import { forgetTask, readRecentTasks } from './entryPreference';

export function quickTaskName(name: string) {
  const generated = /^(.+) · \d{4}-\d{2}-\d{2}$/.exec(name);
  if (!generated) return name;
  const legacy = /^(.+) · ([^·]+)$/.exec(generated[1]);
  const labels = Object.values(purposeLabel);
  return legacy && legacy[2].split('、').every((purpose) => labels.includes(purpose))
    ? legacy[1]
    : generated[1];
}

export function TaskSwitcher({ task, session, conciseName = false, canvas = false, onSelect }: {
  task: Task;
  session: Session;
  conciseName?: boolean;
  canvas?: boolean;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [verified, setVerified] = useState<ReturnType<typeof readRecentTasks>>([]);
  useEffect(() => {
    if (!open) return;
    const stored = readRecentTasks(session).filter(({ id }) => id !== task.id).slice(0, 5);
    if (!stored.length) return;
    const request = new AbortController();
    void listRecentTasks(stored.map(({ id }) => id), request.signal)
      .then(({ items }) => {
        if (request.signal.aborted) return;
        const byId = new Map(items.map((item) => [item.id, item]));
        setVerified(stored.flatMap(({ id }) => {
          const item = byId.get(id);
          if (item && item.status !== 'archived') return [{ id, name: item.name }];
          forgetTask(session, id);
          return [];
        }));
      })
      .catch(() => {}); // Keep the current task available when the recent list cannot load.
    return () => request.abort();
  }, [open, session, task.id]);
  const recent = [task, ...verified];
  const displayName = conciseName ? quickTaskName : (name: string) => name;
  const names = recent.map(({ name }) => displayName(name));

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomLeft"
      overlayClassName={`studio-task-menu${conciseName ? ' studio-task-menu-quick' : ''}${canvas ? ' studio-canvas-menu' : ''}`}
      autoFocus
      open={open}
      onOpenChange={(next) => {
        if (next) setVerified([]);
        setOpen(next);
      }}
      menu={{
        onKeyDown: (event) => {
          if (canvas && event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            requestAnimationFrame(() => trigger.current?.focus());
          }
        },
        selectedKeys: [`task:${task.id}`],
        items: [
          {
            type: 'group',
            label: '最近任务',
            children: recent.map(({ id, name }, index) => ({
              key: `task:${id}`,
              label: (
                <span className="studio-canvas-menu-row" aria-current={canvas && id === task.id ? 'true' : undefined}>
                  <span className="studio-task-menu-name" title={name}>
                    {names.filter((label) => label === names[index]).length > 1 ? name : names[index]}
                  </span>
                  {canvas && id === task.id && <CheckOutlined aria-hidden="true" />}
                </span>
              ),
            })),
          },
        ],
        onClick: ({ key }) => {
          setOpen(false);
          if (canvas) trigger.current?.focus();
          if (key !== `task:${task.id}`) onSelect(key.slice('task:'.length));
        },
      }}
    >
      <button
        type="button"
        ref={trigger}
        className="studio-task-trigger"
        title={task.name}
        aria-label={`切换任务，当前：${task.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span>{names[0]}</span>
        <DownOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}
