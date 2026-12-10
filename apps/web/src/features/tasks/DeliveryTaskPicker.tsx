import { useId, useLayoutEffect, useRef, useState } from 'react';
import { CheckOutlined, DownOutlined, RightOutlined } from '@ant-design/icons';
import { Popover } from 'antd';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listTasks, taskProductName } from './api';
import { TaskSearch } from './TaskList';
import './delivery-dialogs.css';

export function DeliveryTaskPicker({ current, onSelect }: {
  current?: { id: string; name: string };
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <Popover trigger="click" placement="bottomLeft" arrow={false} open={open}
      onOpenChange={setOpen} destroyOnHidden
      align={{ overflow: { shiftX: true, shiftY: true } }}
      getPopupContainer={(element) => element.closest<HTMLElement>('.workspace') ?? document.body}
      styles={{ body: { padding: 0 } }}
      content={<>{open && <DeliveryTaskOptions id={id} currentId={current?.id} onClose={close}
        onSelect={(taskId) => {
          close();
          onSelect(taskId);
        }} />}</>}>
      <button type="button" className="delivery-task-trigger" ref={trigger}
        aria-expanded={open} aria-controls={open ? id : undefined}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) close();
        }}>
        <span>{current?.name ?? '选择任务'}</span> <DownOutlined aria-hidden="true" />
      </button>
    </Popover>
  );
}

function DeliveryTaskOptions({ id, currentId, onClose, onSelect }: {
  id: string;
  currentId?: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const page = useSearchPage(listTasks);
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true });
  }, []);

  return (
    <section id={id} ref={panel} className="delivery-task-picker" aria-label="切换交付任务"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}>
      <div className="delivery-task-search"><TaskSearch onSearch={page.search} inPicker /></div>
      <div className="delivery-task-results" aria-busy={page.loading}>
        {page.loading ? <p role="status">正在加载任务…</p> : page.error ? (
          <div className="delivery-task-feedback">
            <p role="alert" className="work-error">任务未加载</p>
            <button type="button" onClick={page.reload}>重试</button>
          </div>
        ) : page.items.length ? (
          <ul className="delivery-task-list" aria-label="交付任务搜索结果">
            {page.items.map((task) => {
              const current = task.id === currentId;
              const query = page.query.toLowerCase();
              const products = task.products ?? [];
              const matches = query ? products.filter(({ name, sku }) =>
                name.toLowerCase().includes(query) || sku.toLowerCase().includes(query)) : [];
              const summary = (matches.length ? matches : products).slice(0, 2)
                .map((product) => `${taskProductName(task, product)} · ${product.sku}`).join(' / ');
              const { positions = 0, adopted = 0 } = task.progress ?? {};
              const progress = positions === 0 ? '暂无交付位置' : positions === adopted
                ? `已配齐 ${adopted}/${positions}` : `待补齐 ${positions - adopted}`;
              const row = <>
                <span className="delivery-task-copy">
                  <strong title={task.name}>{task.name}</strong>
                  {summary && <small title={summary}>{summary}</small>}
                </span>
                <span className="delivery-task-progress" data-ready={positions > 0 && positions === adopted}>
                  {progress}
                  {current && <small><CheckOutlined aria-hidden="true" /> 当前任务</small>}
                </span>
                {current ? <span /> : <RightOutlined aria-hidden="true" />}
              </>;
              return (
                <li key={task.id}>
                  {current ? <div className="delivery-task-row" aria-current="true">{row}</div> : (
                    <button className="delivery-task-row" type="button" aria-label={`查看交付：${task.name}`}
                      aria-description={[summary, progress].filter(Boolean).join('，')}
                      onClick={() => onSelect(task.id)}>{row}</button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <p role="status">{page.query ? '没有匹配的交付任务' : '暂无交付任务'}</p>}
      </div>
      {(page.hasPrevious || page.next) && (
        <footer className="delivery-task-pagination">
          <div className="delivery-footer-actions">
            {page.hasPrevious && <button type="button" disabled={page.loading} onClick={page.first}>回到首页</button>}
            {page.next && <button type="button" disabled={page.loading} onClick={page.more}>下一页</button>}
          </div>
        </footer>
      )}
    </section>
  );
}
