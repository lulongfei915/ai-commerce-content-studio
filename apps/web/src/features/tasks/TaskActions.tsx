import { EditOutlined, EllipsisOutlined, PlusOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import { useRef, useState } from 'react';

import { Modal } from '../../shared/ui/Modal';
import { updateTask } from './api';
import type { Task } from './api';

type Props = {
  task: Task;
  token: string;
  onAdd?: () => void;
  onOpenExpert?: () => void;
  onProductDetails?: () => void;
  onChange: (task: Task) => void;
  canvas?: boolean;
};

export function TaskActions({ task, token, onAdd, onProductDetails, onOpenExpert, onChange, canvas = false }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [rename, setRename] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <Dropdown
        trigger={['click']}
        placement="bottomLeft"
        overlayClassName={canvas ? 'studio-canvas-menu' : undefined}
        autoFocus
        open={open}
        onOpenChange={setOpen}
        menu={{
          onKeyDown: (event) => {
            if (canvas && event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              requestAnimationFrame(() => trigger.current?.focus());
            }
          },
          items: [
            ...(onAdd ? [
              { key: 'rename', label: canvas ? '重命名' : '修改任务名称', icon: canvas ? <EditOutlined aria-hidden="true" /> : undefined },
              { key: 'add', label: canvas ? '添加商品到任务' : '添加商品到本次制作', icon: canvas ? <PlusOutlined aria-hidden="true" /> : undefined, disabled: task.products.length >= 50 },
            ] : []),
            ...(onOpenExpert ? [{ key: 'expert', label: '打开提示词专家' }] : []),
            ...(onProductDetails ? [{ key: 'product', label: '查看商品资料' }] : []),
          ],
          onClick: ({ key }) => {
            setOpen(false);
            trigger.current?.focus();
            if (key === 'rename') {
              setError('');
              setRename(true);
            } else if (key === 'add') {
              onAdd?.();
            } else if (key === 'expert') {
              onOpenExpert?.();
            } else if (key === 'product') {
              onProductDetails?.();
            }
          },
        }}
      >
        <button
          ref={trigger}
          type="button"
          className="studio-task-more"
          title="更多任务操作"
          aria-label="更多任务操作"
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <EllipsisOutlined aria-hidden="true" />
        </button>
      </Dropdown>
      {rename && (
        <Modal title="修改任务名称" onClose={() => setRename(false)} busy={saving}
          className="task-rename-dialog">
          <form
            className="work-form"
            onSubmit={(event) => {
              event.preventDefault();
              const name = String(new FormData(event.currentTarget).get('name') ?? '').trim();
              if (!name || saving) return;
              setSaving(true);
              setError('');
              void updateTask(task, name, token)
                .then((updated) => {
                  onChange(updated);
                  setRename(false);
                })
                .catch(() => setError('名称未保存。请刷新任务后重试。'))
                .finally(() => setSaving(false));
            }}
          >
            <label>
              任务名称
              <input
                name="name"
                data-initial-focus
                required
                defaultValue={task.name}
                maxLength={200}
                disabled={saving}
              />
            </label>
            {error && (
              <p role="alert" className="work-error">
                {error}
              </p>
            )}
            <footer className="work-actions">
              <button type="submit" className="work-primary" disabled={saving}>
                保存名称
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}
