import { DownOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';

import type { CreationEntry } from './entryPreference';
import { creationEntries, creationModes } from './navigation';

export function CanvasTaskMode({
  canCreate,
  onEntryChange,
}: {
  canCreate: boolean;
  onEntryChange: (entry: CreationEntry) => void;
}) {
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      menu={{
        selectable: true,
        selectedKeys: ['canvas'],
        items: creationEntries
          .filter((entry) => canCreate || entry !== 'batch')
          .map((entry) => ({ key: entry, label: creationModes[entry].label })),
        onClick: ({ key }) => onEntryChange(key as CreationEntry),
      }}
    >
      <button type="button" className="canvas-task-mode"
        aria-label="切换制作方式，当前：画布" aria-haspopup="menu">
        画布 <DownOutlined aria-hidden="true" />
      </button>
    </Dropdown>
  );
}
