import { useState } from 'react';
import { Dropdown } from 'antd';
import { DownOutlined } from '@ant-design/icons';

import type { Session } from '../auth/session';
import type { Task } from './api';
import { readRecentTasks } from './entryPreference';

export function TaskSwitcher({ task, session, onSelect }: {
  task: Task;
  session: Session;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const recent = [task, ...readRecentTasks(session).filter(({ id }) => id !== task.id)].slice(0, 6);

  return (
    <Dropdown
      trigger={['click']}
      placement="bottomLeft"
      overlayClassName="studio-task-menu"
      autoFocus
      open={open}
      onOpenChange={setOpen}
      menu={{
        selectedKeys: [`task:${task.id}`],
        items: [
          {
            type: 'group',
            label: '最近任务',
            children: recent.map(({ id, name }) => ({
              key: `task:${id}`,
              label: <span className="studio-task-menu-name" title={name}>{name}</span>,
            })),
          },
        ],
        onClick: ({ key }) => {
          setOpen(false);
          if (key !== `task:${task.id}`) onSelect(key.slice('task:'.length));
        },
      }}
    >
      <button
        type="button"
        className="studio-task-trigger"
        title={task.name}
        aria-label={`切换任务，当前：${task.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span>{task.name}</span>
        <DownOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}
