import { useRef, type ReactNode } from 'react';
import { EllipsisOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import type { NodeAction } from './api';

export function NodeListActions({
  editable, canEdit, busy, canCopy, download, outputId, sourceName,
  onAction, onRename, locate, menuOpen, onMenuOpenChange,
}: {
  editable: boolean;
  canEdit: boolean;
  busy: boolean;
  canCopy: boolean;
  download?: string;
  outputId?: string;
  sourceName?: string;
  onAction: (action: NodeAction) => Promise<void>;
  onRename: () => void;
  locate: ReactNode;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);

  function closeMenu() {
    onMenuOpenChange(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <div className="node-list-actions" role="group" aria-label="作品操作"
      onKeyDownCapture={(event) => {
        if (!menuOpen || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
      }}>
      {locate}
      {editable && <Dropdown
        open={menuOpen}
        onOpenChange={(open) => { if (!open || !busy) onMenuOpenChange(open); }}
        trigger={['click']}
        placement="bottomRight"
        overlayClassName="studio-canvas-menu canvas-preview-menu canvas-node-list-menu"
        getPopupContainer={(element) => element.closest<HTMLElement>('.canvas-panel-docked') ?? document.body}
        autoFocus
        menu={{
          items: [
            { key: 'rename', label: '重命名', disabled: !canEdit },
            { key: 'copy', label: '复制', disabled: !canEdit || !canCopy },
            { key: 'download', label: '下载', disabled: busy || !download },
            { key: 'delete', label: '删除', danger: true, disabled: !canEdit },
          ],
          onClick: ({ key }) => {
            closeMenu();
            if (key === 'rename') onRename();
            if (key === 'copy') void onAction({ kind: 'copy', outputId, sourceName });
            if (key === 'download' && download) {
              const link = document.createElement('a');
              link.href = download;
              document.body.append(link);
              link.click();
              link.remove();
            }
            if (key === 'delete' && window.confirm('从画布移除此节点及其连线？原始素材和生成记录会保留。')) {
              void onAction({ kind: 'delete' });
            }
          },
        }}
      >
        <button ref={trigger} type="button" className="canvas-preview-more"
          aria-label="更多操作" title="更多操作" aria-haspopup="menu" aria-expanded={menuOpen}
          aria-disabled={busy || undefined}>
          <EllipsisOutlined aria-hidden="true" />
        </button>
      </Dropdown>}
    </div>
  );
}
