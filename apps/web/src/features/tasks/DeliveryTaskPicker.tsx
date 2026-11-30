import { CheckOutlined, RightOutlined } from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listTasks } from './api';
import { TaskSearch } from './TaskList';
import './delivery-dialogs.css';

export function DeliveryTaskPicker({ currentId, onClose, onSelect }: {
  currentId?: string;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const page = useSearchPage(listTasks);

  return (
    <Modal title="切换交付任务" className="delivery-dialog delivery-task-dialog" onClose={onClose}>
      <div className="delivery-task-search"><TaskSearch onSearch={page.search} inPicker /></div>
      <div className="delivery-dialog-scroll delivery-task-results" aria-busy={page.loading}>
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
                .map(({ name, sku }) => `${name} · ${sku}`).join(' / ');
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
        <footer className="delivery-dialog-footer">
          <div className="delivery-footer-actions">
            {page.hasPrevious && <button type="button" disabled={page.loading} onClick={page.first}>回到首页</button>}
            {page.next && <button type="button" disabled={page.loading} onClick={page.more}>下一页</button>}
          </div>
        </footer>
      )}
    </Modal>
  );
}
