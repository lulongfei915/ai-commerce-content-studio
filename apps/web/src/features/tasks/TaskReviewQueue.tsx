import { useEffect, useState } from 'react';
import { CheckOutlined, RightOutlined } from '@ant-design/icons';
import { apiFetch, apiWrite } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import type { Session } from '../auth/session';
import { statusLabel } from '../canvas/status';
import { actionError } from '../creation/api';
import { canReviewResult, type TaskResult } from '../creation/results';
import { getTask, taskProductName, type Task } from './api';
import { DeliveryMedia } from './DeliveryMedia';
import { positionLabel, reviewStatus } from './delivery-labels';
import { ReviewDialog } from './ReviewDialog';
import type { ReviewSubmission } from './TaskReviewDelivery';
import './task-review.css';

export function TaskReviewQueue({ current, session, onReturn }: {
  current?: Task;
  session: Session;
  onReturn: () => void;
}) {
  const [queue, setQueue] = useState<ReviewSubmission[]>([]);
  const [filter, setFilter] = useState('pending_review');
  const [selectedId, setSelectedId] = useState(current?.id);
  const [detail, setDetail] = useState<{ task: Task; items: TaskResult[] }>();
  const [asset, setAsset] = useState<TaskResult>();
  const [confirm, setConfirm] = useState<ReviewSubmission>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [revision, setRevision] = useState(0);
  const selected = queue.find((row) => row.task_id === selectedId);
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    setError('');
    void apiFetch<ReviewSubmission[]>('/review-submissions', { signal: ctl.signal })
      .then((rows) => { if (!ctl.signal.aborted) setQueue(rows); })
      .catch((cause: unknown) => { if (!ctl.signal.aborted) setError(actionError(cause)); })
      .finally(() => { if (!ctl.signal.aborted) setLoading(false); });
    return () => ctl.abort();
  }, [revision]);
  useEffect(() => {
    if (!selected) return;
    const ctl = new AbortController();
    setDetailLoading(true);
    setDetailError('');
    const signal = ctl.signal;
    void Promise.all([
      getTask(selected.task_id, signal),
      apiFetch<TaskResult[]>(`/assets?status=&task_id=${encodeURIComponent(selected.task_id)}`, { signal }),
    ]).then(async ([task, items]) => {
      const known = new Set(items.map((item) => item.version_id));
      const external = await Promise.all(Object.values(selected.selections)
        .filter((id) => !known.has(id))
        .map((id) => apiFetch<TaskResult>(`/assets/${encodeURIComponent(id)}`, { signal })));
      if (!signal.aborted) setDetail({ task, items: [...items, ...external] });
    }).catch((cause: unknown) => { if (!signal.aborted) setDetailError(actionError(cause)); })
      .finally(() => { if (!signal.aborted) setDetailLoading(false); });
    return () => ctl.abort();
  }, [selected]);

  const byId = new Map(detail?.items.map((item) => [item.version_id, item]));
  const pending = Object.entries(selected?.item_statuses ?? {})
    .filter(([, value]) => value === 'pending_review');
  const canApprove = selected?.status === 'pending_review' && pending.length > 0 && pending.every(([id]) => {
    const item = byId.get(id);
    return item && canReviewResult(item, session);
  });
  async function approve() {
    if (!confirm || busy) return;
    setBusy(true);
    setDecisionError('');
    try {
      await apiWrite(`/tasks/${confirm.task_id}/review-submission/approve`, session.csrf_token, {
        submission_id: confirm.id,
      });
      setConfirm(undefined);
      refresh();
    } catch (cause) {
      setDecisionError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="resource-section">
      <header className="resource-heading">
        <div><h2>审核中心</h2></div>
        {current && <button onClick={onReturn}>返回创作</button>}
      </header>
      <div className="resource-toolbar">
        <div className="resource-segments" role="group" aria-label="任务审核状态">
          {Object.entries(reviewStatus).map(([key, label]) => (
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label} <small>{queue.filter((row) => row.status === key).length}</small>
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert">{error} <button onClick={refresh}>重试</button></p>}
      {loading && <p role="status">正在加载…</p>}
      {!loading && !error && (
        <div className="resource-review task-review-queue">
          {queue.filter((row) => row.status === filter).map((row) => (
            <button type="button" className="task-review-queue-row" key={row.id}
              aria-pressed={selectedId === row.task_id} onClick={() => {
                if (row.task_id !== selectedId) setDetail(undefined);
                setSelectedId(row.task_id);
              }}>
              <strong>{row.task_name}</strong>
              <small>第 {row.round} 轮 · {Object.keys(row.selections).length} 份素材</small>
              <RightOutlined aria-hidden="true" />
            </button>
          ))}
          {!queue.some((row) => row.status === filter) && <p className="resource-empty">没有符合条件的任务</p>}
        </div>
      )}
      {selected && (
        <section className="task-review-detail" aria-label={selected.task_name}>
          <div className="delivery-summary task-review-summary">
            <div role="status"><strong>{selected.task_name}</strong><span>{reviewStatus[selected.status]}</span></div>
            {selected.status === 'pending_review' && (
              <button className="work-primary" disabled={!canApprove || loading || detailLoading}
                onClick={() => { setDecisionError(''); setConfirm(selected); }}>
                <CheckOutlined aria-hidden="true" /> 通过本轮待审项
              </button>
            )}
          </div>
          {detailError && <p role="alert">{detailError} <button onClick={refresh}>重试</button></p>}
          {detailLoading && <p role="status">正在加载送审素材…</p>}
          {detail?.task.id === selected.task_id && !detailError && detail.task.products.map((product) => (
            <div className="delivery-product" key={product.id}>
              <header><div><h3>{taskProductName(detail.task, product)}</h3><span>{product.sku}</span></div></header>
              <div className="delivery-position-grid">
                {detail.task.positions.filter((pos) => pos.product_id === product.id && selected.selections[pos.id]).map((pos) => {
                  const item = byId.get(selected.selections[pos.id]);
                  const state = selected.item_statuses[selected.selections[pos.id]];
                  return (
                    <article className="delivery-position" key={pos.id}>
                      <div className="delivery-position-title">
                        <h4>{positionLabel(pos)}{pos.sequence ? ` ${pos.sequence + 1}` : ''}</h4>
                        <span className="delivery-badge" data-state={state === 'approved' ? 'ready' : state === 'pending_review' ? 'waiting' : 'issue'}>
                          {statusLabel[state] ?? '版本不可用'}
                        </span>
                      </div>
                      {item && <button className="delivery-picked" onClick={() => setAsset(item)}
                        aria-label={`${canReviewResult(item, session) ? '审核' : '查看'} ${item.label}`}>
                        <span className="delivery-picked-preview"><DeliveryMedia item={item} /></span>
                        <span className="delivery-picked-copy"><strong>{item.label} · V{item.version}</strong></span>
                      </button>}
                    </article>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      )}
      {asset && detail && (
        <ReviewDialog key={asset.version_id} item={asset} session={session} task={detail.task}
          error="" onClose={() => setAsset(undefined)} onApproved={() => setAsset(undefined)} refresh={refresh} />
      )}
      {confirm && (
        <Modal title="确认通过本轮待审素材" busy={busy} onClose={() => setConfirm(undefined)}>
          <p>{confirm.task_name} · {Object.values(confirm.item_statuses).filter((state) => state === 'pending_review').length} 份待审素材</p>
          {decisionError && <p role="alert" className="work-error">{decisionError}</p>}
          <footer className="work-actions">
            <button disabled={busy} onClick={() => setConfirm(undefined)}>取消</button>
            <button className="work-primary" disabled={busy} onClick={() => void approve()}>
              {busy ? '正在保存…' : '确认通过'}
            </button>
          </footer>
        </Modal>
      )}
    </section>
  );
}
