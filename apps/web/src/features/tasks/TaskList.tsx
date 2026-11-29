import { SearchBar } from '../../shared/ui/SearchBar';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listTasks, purposeLabel } from './api';

export function TaskList({
  onOpen,
  action = '继续创作',
}: {
  onOpen: (id: string) => void;
  action?: string;
}) {
  const page = useSearchPage(listTasks);
  return (
    <section className="work-form" aria-label="全部任务">
      <SearchBar label="搜索任务、商品或 SKU" onSearch={page.search} />
      {page.loading && <p role="status">正在加载任务…</p>}
      {page.error && (
        <p role="alert" className="work-error">
          任务未加载。{' '}
          <button type="button" onClick={page.reload}>
            重试
          </button>
        </p>
      )}
      {!page.loading && !page.error && !page.items.length && (
        <p className="work-muted">{page.query ? '未找到匹配的任务。' : '暂无任务。'}</p>
      )}
      {page.items.map((task) => {
        const query = page.query.toLocaleLowerCase();
        const products = task.products ?? [];
        const matched = query
          ? products.filter(({ name, sku }) =>
            name.toLocaleLowerCase().includes(query) || sku.toLocaleLowerCase().includes(query))
          : [];
        const visible = [...matched, ...products.filter((product) => !matched.includes(product))].slice(0, 2);
        const productName = ({ name, sku }: { name: string; sku: string }) => `${name} · ${sku}`;
        const progress = task.progress;
        return (
          <article key={task.id} className="work-card work-row task-list-row">
            <div>
              <h3>{task.name}</h3>
              <div className="task-list-meta work-muted">
                <span>{task.status === 'draft' ? '草稿' : task.status}</span>
                {visible.length > 0 && (
                  <span title={products.map(productName).join(' / ')}>
                    {visible.map(productName).join(' / ')}
                    {products.length > visible.length ? ` 等 ${products.length} 件` : ''}
                  </span>
                )}
                {!!task.contents?.length && <span>{task.contents.map((purpose) => purposeLabel[purpose]).join('、')}</span>}
              </div>
              {progress && (
                <div className="task-list-meta work-muted" aria-label="素材和交付进度">
                  <span>制作中 {progress.in_progress}</span>
                  <span>待审核 {progress.pending_review}</span>
                  <span>已批准 {progress.approved}</span>
                  <span>交付配齐 {progress.adopted}/{progress.positions}</span>
                </div>
              )}
            </div>
            <button type="button" onClick={() => onOpen(task.id)} aria-label={`${action}：${task.name}`}>
              {action}
            </button>
          </article>
        );
      })}
      <div className="work-actions">
        {page.hasPrevious && (
          <button type="button" disabled={page.loading} onClick={page.first}>
            回到首页
          </button>
        )}
        {page.next && (
          <button type="button" disabled={page.loading} onClick={page.more}>
            下一页
          </button>
        )}
      </div>
    </section>
  );
}
