import { useRef, useState, type ReactNode } from 'react';
import { EllipsisOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import { actionError } from '../creation/api';
import type { NodeAction } from './api';

export function NodeListActions({
  label, editable, actionsReady, busy, onBusy, canCopy, download, outputId,
  onAction, locate, menuOpen, onMenuOpenChange,
}: {
  label: string;
  editable: boolean;
  actionsReady: boolean;
  busy: boolean;
  onBusy: (value: boolean) => void;
  canCopy: boolean;
  download?: string;
  outputId?: string;
  onAction: (action: NodeAction) => Promise<void>;
  locate: ReactNode;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const canEdit = editable && actionsReady && !busy;

  function closeMenu() {
    onMenuOpenChange(false);
    trigger.current?.focus({ preventScroll: true });
  }

  async function run(action: NodeAction) {
    if (!canEdit) return;
    setError('');
    onBusy(true);
    try {
      await onAction(action);
      if (action.kind === 'rename') setEditing(false);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
    }
  }

  return (
    <>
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
              if (key === 'rename') {
                setName(label);
                setEditing(true);
                setError('');
              }
              if (key === 'copy') void run({ kind: 'copy', outputId });
              if (key === 'download' && download) {
                const link = document.createElement('a');
                link.href = download;
                document.body.append(link);
                link.click();
                link.remove();
              }
              if (key === 'delete' && window.confirm('从画布移除此节点及其连线？原始素材和生成记录会保留。')) {
                void run({ kind: 'delete' });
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
      {editing && (
        <form className="node-list-rename" onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) void run({ kind: 'rename', name: name.trim() });
        }}>
          <input autoFocus aria-label="节点名称" value={name} maxLength={120}
            onChange={(event) => setName(event.target.value)} />
          <button type="submit" disabled={!canEdit || !name.trim()}>保存</button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
        </form>
      )}
      {error && <p className="work-error canvas-node-list-feedback" role="alert">{error}</p>}
    </>
  );
}
