import { useState } from 'react';
import { Dropdown } from 'antd';
import { DownOutlined } from '@ant-design/icons';

import type { Session } from '../auth/session';
import { purposeLabel, type Task } from './api';
import { readRecentTasks } from './entryPreference';

export function quickTaskName(name: string) {
  const generated = /^(.+) · ([^·]+) · \d{4}-\d{2}-\d{2}$/.exec(name);
  const labels = Object.values(purposeLabel);
  return generated && generated[2].split('、').every((purpose) => labels.includes(purpose))
    ? generated[1]
    : name;
}

export function TaskSwitcher({ task, session, conciseName = false, onSelect }: {
  task: Task;
  session: Session;
  conciseName?: boolean;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const recent = [task, ...readRecentTasks(session).filter(({ id }) => id !== task.id)].slice(0, 6);
  const displayName = conciseName ? quickTaskName : (name: string) => name;
  const names = recent.map(({ name }) => displayName(name));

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
            children: recent.map(({ id, name }, index) => ({
              key: `task:${id}`,
              label: (
                <span className="studio-task-menu-name" title={name}>
                  {names.filter((label) => label === names[index]).length > 1 ? name : names[index]}
                </span>
              ),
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
        <span>{names[0]}</span>
        <DownOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}
