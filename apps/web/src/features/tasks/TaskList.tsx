import { useEffect, useRef } from 'react';
import { SearchOutlined } from '@ant-design/icons';
import { SearchBar } from '../../shared/ui/SearchBar';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listTasks, purposeLabel } from './api';
import './task-progress.css';

const columns = ['制作内容', '制作中', '待审核', '已批准', '交付配齐'];
const searchLabel = '搜索任务、商品或 SKU';

function TaskSearch({ onSearch }: { onSearch: (query: string) => void }) {
  const timer = useRef<number>();
  const composing = useRef(false);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  function schedule(query: string) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onSearch(query), 250);
  }

  return (
    <form className="task-progress-search" role="search" onSubmit={(event) => {
      event.preventDefault();
      if (composing.current) return;
      window.clearTimeout(timer.current);
      onSearch(String(new FormData(event.currentTarget).get('query') ?? ''));
    }}>
      <input
        type="search"
        name="query"
        aria-label={searchLabel}
        placeholder={searchLabel}
        maxLength={100}
        onChange={(event) => {
          if (!composing.current) schedule(event.target.value);
        }}
        onCompositionStart={() => {
          composing.current = true;
          window.clearTimeout(timer.current);
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          schedule(event.currentTarget.value);
        }}
      />
      <button type="submit" aria-label="搜索" title="搜索">
        <SearchOutlined aria-hidden="true" />
      </button>
    </form>
  );
}

export function TaskList({
  onOpen,
  action = '继续创作',
  showProgressTable = false,
}: {
  onOpen: (id: string) => void;
  action?: string;
  showProgressTable?: boolean;
}) {
  const page = useSearchPage(listTasks);
  const rows = page.items.map((task) => {
    const query = page.query.toLocaleLowerCase();
    const products = task.products ?? [];
    const matched = query
      ? products.filter(({ name, sku }) =>
        name.toLocaleLowerCase().includes(query) || sku.toLocaleLowerCase().includes(query))
      : [];
    const visible = [...matched, ...products.filter((product) => !matched.includes(product))].slice(0, 2);
    const productName = ({ name, sku }: { name: string; sku: string }) => `${name} · ${sku}`;
    const productSummary = visible.length > 0 && (
      <span title={products.map(productName).join(' / ')}>
        {visible.map(productName).join(' / ')}
        {products.length > visible.length ? ` 等 ${products.length} 件` : ''}
      </span>
    );
    const status = task.status === 'draft' ? '草稿' : task.status;
    const contents = task.contents?.map((purpose) => purposeLabel[purpose]).join('、');
    const progress = task.progress;
    const open = (
      <button type="button" onClick={() => onOpen(task.id)} aria-label={`${action}：${task.name}`}>
        {action}
      </button>
    );

    if (showProgressTable) {
      const values = [contents || '—', progress?.in_progress, progress?.pending_review,
        progress?.approved, progress && `${progress.adopted}/${progress.positions}`];
      return (
        <tr key={task.id} role="row">
          <th scope="row" role="rowheader">
            <h3>{task.name}</h3>
            <div className="task-list-meta work-muted">
              {productSummary}
              <span>{status}</span>
            </div>
          </th>
          {columns.map((label, index) => (
            <td key={label} role="cell">
              <span className="task-progress-label" aria-hidden="true">{label}</span>
              <span>{values[index] ?? '—'}</span>
            </td>
          ))}
          <td className="task-progress-action" role="cell">{open}</td>
        </tr>
      );
    }

    return (
      <article key={task.id} className="work-card work-row task-list-row">
        <div>
          <h3>{task.name}</h3>
          <div className="task-list-meta work-muted">
            <span>{status}</span>
            {productSummary}
            {contents && <span>{contents}</span>}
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
        {open}
      </article>
    );
  });

  return (
    <section className="work-form" aria-label="全部任务">
      {showProgressTable
        ? <TaskSearch onSearch={page.search} />
        : <SearchBar label={searchLabel} onSearch={page.search} />}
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
      {showProgressTable && rows.length > 0 ? (
        <table className="task-progress-table" role="table" aria-label="任务进度">
          <thead className="task-progress-head" role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">任务 / 商品</th>
              {columns.map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}
              <th scope="col" role="columnheader" aria-label="操作" />
            </tr>
          </thead>
          <tbody role="rowgroup">{rows}</tbody>
        </table>
      ) : rows}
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
