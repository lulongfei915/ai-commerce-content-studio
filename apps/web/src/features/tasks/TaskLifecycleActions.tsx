import { EllipsisOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import { useRef, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { changeTaskLifecycle, type TaskLifecycleAction, type TaskListItem } from './api';

const copy = {
  delete: {
    label: '删除草稿', confirm: '确认删除', done: '草稿已删除',
    detail: '删除后无法在工作台恢复。商品资料和实拍会保留。',
  },
  archive: {
    label: '归档任务', confirm: '确认归档', done: '任务已归档',
    detail: '任务将移到「已归档」，生成成果、审核和交付记录会保留。',
  },
  restore: {
    label: '恢复任务', confirm: '确认恢复', done: '任务已恢复',
    detail: '任务将回到「未归档」，可以继续制作。',
  },
};

export function TaskLifecycleActions({ task, token, onChanged, onRefresh }: {
  task: TaskListItem;
  token: string;
  onChanged: (action: TaskLifecycleAction, message: string) => void;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const action = task.lifecycle_action;
  if (!action) return null;
  const text = action === 'blocked' ? null : copy[action];

  async function confirm() {
    if (!action || action === 'blocked' || busy) return;
    setBusy(true);
    setError('');
    try {
      await changeTaskLifecycle(task, action, token);
      setConfirming(false);
      onChanged(action, copy[action].done);
    } catch (cause) {
      const changed = cause instanceof ApiError && [403, 404, 409].includes(cause.status);
      setStale(changed);
      setError(changed ? '任务状态或权限已变化，请刷新列表。' : '操作未完成，请重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Dropdown
        autoFocus
        open={open}
        onOpenChange={setOpen}
        placement="bottomRight"
        trigger={['click']}
        menu={{
          items: text
            ? [{ key: action, label: text.label, danger: action === 'delete' }]
            : [{ key: action, label: '有未完成事项', disabled: true }],
          onClick: () => {
            setOpen(false);
            setError('');
            setStale(false);
            trigger.current?.focus();
            setConfirming(true);
          },
        }}
      >
        <button ref={trigger} type="button" className="task-progress-more"
          title="更多任务操作" aria-label={`更多任务操作：${task.name}`}
          aria-haspopup="menu" aria-expanded={open}>
          <EllipsisOutlined aria-hidden="true" />
        </button>
      </Dropdown>
      {confirming && text && (
        <Modal title={text.label} onClose={() => setConfirming(false)} busy={busy}>
          <div className="work-form">
            <strong className="task-lifecycle-name">{task.name}</strong>
            <p>{text.detail}</p>
            {error && <p className="work-error" role="alert">{error}</p>}
            <footer className="work-actions">
              <button disabled={busy} type="button" data-initial-focus onClick={() => setConfirming(false)}>
                取消
              </button>
              {stale ? (
                <button type="button" className="work-primary" onClick={onRefresh}>刷新列表</button>
              ) : (
                <button disabled={busy} type="button"
                  className={action === 'delete' ? 'task-lifecycle-danger' : 'work-primary'}
                  onClick={() => void confirm()}>{text.confirm}</button>
              )}
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
