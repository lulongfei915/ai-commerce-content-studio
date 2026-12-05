import { useRef, useState, type ReactNode } from 'react';
import { EllipsisOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import { apiWrite } from '../../shared/api/client';
import { canPreviewVideo, type Session } from '../auth/session';
import { actionError } from '../creation/api';
import { resultPreview, type TaskResult } from '../creation/results';

export function NodeListActions({
  result, session, download, busy, onBusy, onChange, locate, menuOpen, onMenuOpenChange,
}: {
  result: TaskResult;
  session: Session;
  download?: string;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onChange: (result: TaskResult | null) => void;
  locate: ReactNode;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
}) {
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const availableDownload = result.status === 'approved' ? download : undefined;
  const mayCopy = result.previewable && Boolean(result.file_version) &&
    (result.media === 'image' || canPreviewVideo(session));
  const path = `/tasks/${encodeURIComponent(result.task_id)}/results/${encodeURIComponent(result.version_id)}/node-list`;
  const downloadReason = !session.permissions.includes('download') ? '当前账号无下载权限'
    : ['pending_review', 'candidate', 'needs_review'].includes(result.status) ? '待审核'
    : result.status !== 'approved' ? '该版本未获批准'
    : '等待交付采用及下载条件就绪';
  function closeMenu() {
    onMenuOpenChange(false);
    menuTrigger.current?.focus({ preventScroll: true });
  }

  async function run(operation: () => Promise<void>) {
    setError('');
    setFeedback('');
    onBusy(true);
    try {
      await operation();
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
        <Dropdown
          open={menuOpen}
          onOpenChange={(open) => { if (!open || !busy) onMenuOpenChange(open); }}
          trigger={['click']}
          placement="bottomRight"
          overlayClassName="studio-canvas-menu canvas-preview-menu canvas-node-list-menu"
          getPopupContainer={(trigger) => trigger.closest<HTMLElement>('.canvas-panel-docked') ?? document.body}
          autoFocus
          menu={{
            items: [
              { key: 'rename', label: '重命名', disabled: !result.node_list_editable,
                title: result.node_list_editable ? undefined : '无重命名权限' },
              { key: 'copy', label: '复制', disabled: !mayCopy,
                title: mayCopy ? '复制预览链接' : '预览不可用' },
              { key: 'download', label: '下载', disabled: !availableDownload,
                title: availableDownload ? '下载采用版本' : downloadReason },
              { key: 'delete', label: '删除', danger: true, disabled: !result.node_list_editable,
                title: result.node_list_editable ? '从节点列表移除' : '无删除权限' },
            ],
            onClick: ({ key }) => {
              closeMenu();
              if (key === 'rename') {
                setName(result.display_name ?? '');
                setEditing(true);
                setError('');
              }
              if (key === 'copy' && result.file_version) {
                const preview = resultPreview(result.task_id, result.version_id, result.file_version, result.version) +
                  (result.media === 'image' ? '&detailed=true' : '');
                void run(async () => {
                  await navigator.clipboard.writeText(new URL(preview, window.location.origin).href);
                  setFeedback('已复制预览链接');
                });
              }
              if (key === 'download' && availableDownload) {
                const link = document.createElement('a');
                link.href = availableDownload;
                link.download = '';
                link.click();
              }
              if (key === 'delete' && window.confirm('从节点列表移除此作品？已有画布引用和交付记录会保留。')) {
                void run(async () => {
                  await apiWrite<void>(path, session.csrf_token, undefined, 'DELETE');
                  onChange(null);
                });
              }
            },
          }}
        >
          <button ref={menuTrigger} type="button" className="canvas-preview-more"
            aria-label="更多操作" title="更多操作" aria-haspopup="menu" aria-expanded={menuOpen}
            aria-disabled={busy || undefined}>
            <EllipsisOutlined aria-hidden="true" />
          </button>
        </Dropdown>
      </div>
      {editing && (
        <form className="node-list-rename" onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || busy) return;
          void run(async () => {
            onChange(await apiWrite<TaskResult>(path, session.csrf_token, { name: name.trim() }, 'PATCH'));
            setEditing(false);
          });
        }}>
          <input autoFocus aria-label="作品名称" value={name} maxLength={120}
            placeholder="作品名称" onChange={(event) => setName(event.target.value)} />
          <button type="submit" disabled={busy || !name.trim()}>保存</button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
        </form>
      )}
      {feedback && <small className="canvas-node-list-feedback" role="status">{feedback}</small>}
      {error && <p className="work-error canvas-node-list-feedback" role="alert">{error}</p>}
    </>
  );
}
