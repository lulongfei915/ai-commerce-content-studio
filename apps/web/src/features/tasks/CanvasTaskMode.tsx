import { CheckOutlined, DownOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import { useRef, useState } from 'react';

import type { CreationEntry } from './entryPreference';
import { creationEntries, creationModes } from './navigation';

export function CanvasTaskMode({
  canCreate,
  onEntryChange,
}: {
  canCreate: boolean;
  onEntryChange: (entry: CreationEntry) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <Dropdown
      trigger={['click']}
      placement="bottomLeft"
      overlayClassName="studio-canvas-menu"
      open={open}
      onOpenChange={setOpen}
      autoFocus
      menu={{
        selectable: true,
        selectedKeys: ['canvas'],
        items: creationEntries
          .filter((entry) => canCreate || entry !== 'batch')
          .map((entry) => ({
            key: entry,
            label: (
              <span className="studio-canvas-menu-row" aria-current={entry === 'canvas' ? 'true' : undefined}>
                {creationModes[entry].label}
                {entry === 'canvas' && <CheckOutlined aria-hidden="true" />}
              </span>
            ),
          })),
        onKeyDown: (event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          requestAnimationFrame(() => trigger.current?.focus());
        },
        onClick: ({ key }) => {
          close();
          if (key !== 'canvas') onEntryChange(key as CreationEntry);
        },
      }}
    >
      <button ref={trigger} type="button" className="canvas-task-mode"
        aria-label="切换制作方式，当前：画布" aria-haspopup="menu" aria-expanded={open}>
        画布 <DownOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}
