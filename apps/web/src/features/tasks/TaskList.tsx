import { useEffect, useRef, useState } from 'react';
import { CloseOutlined, SearchOutlined } from '@ant-design/icons';
import { SearchBar } from '../../shared/ui/SearchBar';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listArchivedTasks, listTasks, purposeLabel, type TaskLifecycleAction, type TaskListItem } from './api';
import { TaskEmpty } from './TaskEmpty';
import { TaskLifecycleActions } from './TaskLifecycleActions';
import { TaskListIdentity } from './TaskListIdentity';
import './task-progress.css';

const columns = ['制作内容', '制作中', '待审核', '已批准', '交付配齐'];
const searchLabel = '搜索任务、商品或 SKU';
const unavailableCopy: Record<NonNullable<TaskListItem['lifecycle_reason']>, string> = {
  not_task_owner: '仅任务负责人或主管可归档或删除',
  task_delivery_incomplete: '交付未完成。需要提前结束任务时，请联系主管归档',
  task_not_draft: '仅草稿可以删除',
  restore_requires_supervisor: '仅主管可恢复任务',
};

export function TaskSearch({ onSearch, inPicker = false }: {
  onSearch: (query: string) => void;
  inPicker?: boolean;
}) {
  const timer = useRef<number>();
  const composing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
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
        ref={input}
        type="search"
        name="query"
        aria-label={searchLabel}
        placeholder={searchLabel}
        maxLength={100}
        value={value}
        data-initial-focus={inPicker ? '' : undefined}
        onChange={(event) => {
          setValue(event.target.value);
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
      {inPicker && value && (
        <button type="button" aria-label="清除搜索" title="清除搜索" onClick={() => {
          window.clearTimeout(timer.current);
          setValue('');
          onSearch('');
          input.current?.focus();
        }}>
          <CloseOutlined aria-hidden="true" />
        </button>
      )}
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
  lifecycle,
}: {
  onOpen: (id: string) => void;
  action?: string;
  showProgressTable?: boolean;
  lifecycle?: {
    token: string;
    archived: boolean;
    onScopeChange: (archived: boolean) => void;
    onViewArchived: (id: string) => void;
    onChanged: (id: string, action: TaskLifecycleAction) => void;
  };
}) {
  const archived = lifecycle?.archived ?? false;
  const [notice, setNotice] = useState('');
  const page = useSearchPage(archived ? listArchivedTasks : listTasks);
  const feedback = page.loading ? (
    <p role="status">正在加载任务…</p>
  ) : page.error ? (
    <p role="alert" className="work-error">
      任务未加载。{' '}
      <button type="button" onClick={page.reload}>重试</button>
    </p>
  ) : null;
  const empty = !page.loading && !page.error && !page.items.length
    ? <TaskEmpty search={Boolean(page.query)} archived={archived} />
    : null;
  const tableState = feedback ?? empty;
  const rows = page.items.map((task) => {
    const query = page.query.toLocaleLowerCase();
    const products = task.products ?? [];
    const matched = query
      ? products.filter(({ name, sku }) =>
        name.toLocaleLowerCase().includes(query) || sku.toLocaleLowerCase().includes(query))
      : [];
    const ordered = matched.length
      ? [...matched, ...products.filter((product) => !matched.includes(product))]
      : products;
    const productLabel = ({ name, sku }: { name: string; sku: string }) => `${name} · ${sku}`;
    const status = task.status === 'archived' ? '已归档' : task.status === 'draft' ? '草稿' : task.status;
    const contents = task.contents?.map((purpose) => purposeLabel[purpose]).join('、');
    const progress = task.progress;
    const actionLabel = archived ? '查看交付' : action;
    const open = (
      <button type="button" aria-label={`${actionLabel}：${task.name}`}
        onClick={() => archived ? lifecycle?.onViewArchived(task.id) : onOpen(task.id)}>
        {actionLabel}
      </button>
    );

    if (showProgressTable) {
      const lifecycleAction = task.lifecycle_action;
      const canChange = lifecycleAction && lifecycleAction !== 'blocked';
      const reason = task.lifecycle_reason && unavailableCopy[task.lifecycle_reason];
      const actionNote = lifecycle && !canChange
        ? (lifecycleAction === 'blocked' ? '有未完成事项' : reason || '暂无可用操作')
        : undefined;
      const values = [contents || '—', progress?.in_progress, progress?.pending_review,
        progress?.approved, progress && `${progress.adopted}/${progress.positions}`];
      return (
        <tr key={task.id} role="row">
          <th scope="row" role="rowheader">
            <TaskListIdentity name={task.name} status={status} products={ordered.map(productLabel)} />
          </th>
          {columns.map((label, index) => (
            <td key={label} role="cell">
              <span className="task-progress-label" aria-hidden="true">{label}</span>
              <span>{values[index] ?? '—'}</span>
            </td>
          ))}
          <td className="task-progress-action" role="cell">
            <div className="task-progress-buttons">
              {open}
              {lifecycle && canChange && (
                <TaskLifecycleActions task={task} action={lifecycleAction}
                  token={lifecycle.token} onRefresh={page.reload}
                  onChanged={(nextAction, message) => {
                    lifecycle.onChanged(task.id, nextAction);
                    setNotice(message);
                    page.reload();
                  }} />
              )}
              {actionNote && <p className="task-progress-action-note">{actionNote}</p>}
            </div>
          </td>
        </tr>
      );
    }

    const visible = ordered.slice(0, 2);
    const productSummary = visible.length > 0 && (
      <span title={products.map(productLabel).join(' / ')}>
        {visible.map(productLabel).join(' / ')}
        {products.length > visible.length ? ` 等 ${products.length} 件` : ''}
      </span>
    );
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
      {showProgressTable ? (
        <div className="task-progress-tools">
          <TaskSearch onSearch={page.search} />
          {lifecycle && (
            <div className="resource-segments" role="group" aria-label="任务范围">
              {[false, true].map((next) => (
                <button key={String(next)} type="button" aria-pressed={archived === next}
                  onClick={() => {
                    if (archived === next) return;
                    lifecycle.onScopeChange(next);
                    setNotice('');
                    page.reload();
                  }}>{next ? '已归档' : '未归档'}</button>
              ))}
            </div>
          )}
        </div>
      ) : <SearchBar label={searchLabel} onSearch={page.search} />}
      {notice && <p role="status" className="task-progress-notice">{notice}</p>}
      {!showProgressTable && feedback}
      {showProgressTable ? (
        <table className="task-progress-table" role="table" aria-label="任务进度">
          <thead className="task-progress-head" role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">任务 / 商品</th>
              {columns.map((label) => <th key={label} scope="col" role="columnheader">{label}</th>)}
              <th scope="col" role="columnheader" aria-label="操作" />
            </tr>
          </thead>
          <tbody role="rowgroup">
            {tableState ? (
              <tr role="row">
                <td className="task-progress-empty" colSpan={columns.length + 2} role="cell">
                  {tableState}
                </td>
              </tr>
            ) : rows}
          </tbody>
        </table>
      ) : empty ?? rows}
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
