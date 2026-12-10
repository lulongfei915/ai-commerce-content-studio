import { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRightOutlined, DownloadOutlined, SafetyOutlined } from '@ant-design/icons';
import { apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import type { Session } from '../auth/session';
import { statusLabel } from '../canvas/status';
import { actionError } from '../creation/api';
import type { TaskResult } from '../creation/results';
import { taskProductName, type Task } from './api';
import type { Adoption } from './DeliveryChecklist';
import { DeliveryMedia } from './DeliveryMedia';
import { DeliveryVersionPicker } from './DeliveryVersionPicker';
import { assetSpec, positionLabel, reviewStatus } from './delivery-labels';
import './delivery-checklist.css';
import './task-review.css';

export type ReviewSubmission = components['schemas']['ReviewSubmission'];

export function TaskReviewDelivery({
  task, items, adoption, submission, session, toolbar, loading, downloadReady, onOpen, onCreate, onRefresh,
}: {
  task: Task;
  items: TaskResult[];
  adoption: Record<string, Adoption | null>;
  submission: ReviewSubmission | null;
  session: Session;
  toolbar: HTMLElement | null;
  loading: boolean;
  downloadReady: boolean;
  onOpen: (item: TaskResult, positionId: string) => void;
  onCreate?: (positionId: string) => void;
  onRefresh: () => void;
}) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [pickerId, setPickerId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = submission?.status === 'pending_review';
  const reviewState = submission?.status === 'approved' ? 'ready' : pending ? 'waiting' : 'issue';
  const editable = !pending && task.status !== 'archived' && session.permissions.includes('create');
  const byId = new Map(items.map((item) => [item.version_id, item]));
  const selected: Record<string, string> = {};
  const occupied = new Set<string>();
  const pickerPosition = task.positions.find((position) => position.id === pickerId);
  const available = (pos: Task['positions'][number]) => items.filter((item) =>
    item.previewable && (item.status === 'candidate' || item.status === 'approved') &&
    (item.task_id === task.id || item.version_id === adoption[pos.id]?.version_id) &&
    item.product_id === pos.product_id && item.purpose === pos.purpose &&
    (item.matching_positions?.includes(pos.id) ?? item.version_id === adoption[pos.id]?.version_id) &&
    !task.positions.some((other) => other.id !== pos.id && adoption[other.id]?.version_id === item.version_id),
  );
  for (const pos of task.positions) {
    const original = submission?.selections[pos.id] ?? adoption[pos.id]?.version_id;
    const choice = choices[pos.id] ?? original;
    if (choice && !occupied.has(choice) &&
        (pending || available(pos).some((item) => item.version_id === choice))) {
      selected[pos.id] = choice;
      occupied.add(choice);
    }
  }
  for (const pos of task.positions) {
    if (selected[pos.id] || pending || !editable) continue;
    const candidates = available(pos).filter((item) => !occupied.has(item.version_id));
    if (candidates.length === 1) {
      selected[pos.id] = candidates[0].version_id;
      occupied.add(selected[pos.id]);
    }
  }
  const count = Object.keys(selected).length;
  const changed = task.positions.some((pos) =>
    selected[pos.id] !== (submission?.selections[pos.id] ?? adoption[pos.id]?.version_id),
  ) || (submission && Object.keys(submission.selections).length !== task.positions.length);
  const canSubmit = editable && count > 0 && count === task.positions.length &&
    (changed || submission?.status === 'changes_requested');

  async function submit() {
    if (!canSubmit || busy || loading) return;
    setBusy(true);
    setError('');
    try {
      await apiWrite<ReviewSubmission>(`/tasks/${task.id}/review-submission`, session.csrf_token, {
        expected_task_version: task.version,
        expected_submission_id: submission?.id ?? null,
        selections: selected,
      });
      onRefresh();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {toolbar && createPortal(<>
        <div className="task-review-summary" role="status">
          {submission
            ? <strong className="delivery-badge" data-state={reviewState}>第 {submission.round} 轮 · {reviewStatus[submission.status]}</strong>
            : <strong>交付选版</strong>}
          <span>{count}/{task.positions.length} 个位置已选</span>
        </div>
        {editable && (
          <button className="work-primary" disabled={!canSubmit || busy || loading} onClick={() => void submit()}>
            <SafetyOutlined aria-hidden="true" />{' '}
            {busy ? '正在提交…' : submission?.status === 'changes_requested' ? '提交复审' : '提交审核'}
          </button>
        )}
      </>, toolbar)}
      {error && <p role="alert" className="work-error">{error}</p>}
      {!task.positions.length && <p className="resource-empty">当前任务没有交付位置</p>}
      {task.products.map((product) => {
        const positions = task.positions.filter((pos) => pos.product_id === product.id);
        if (!positions.length) return null;
        return (
          <section className="delivery-product" key={product.id} aria-label={product.sku}>
            <header><div><h3>{taskProductName(task, product)}</h3><span>{product.sku}</span></div></header>
            <div className="delivery-position-grid">
              {positions.map((pos) => {
                const item = byId.get(selected[pos.id]);
                const original = byId.get(submission?.selections[pos.id] ?? '');
                const issue = original && ['rejected', 'revoked'].includes(original.status) ? original : undefined;
                const current = item && item.version_id === adoption[pos.id]?.version_id;
                const candidates = available(pos).filter((row) =>
                  !occupied.has(row.version_id) || row.version_id === item?.version_id,
                );
                return (
                  <article className="delivery-position" key={pos.id} data-position-id={pos.id}>
                    <div className="delivery-position-title">
                      <h4>{positionLabel(pos)}{pos.sequence ? ` ${pos.sequence + 1}` : ''}</h4>
                      <span className="delivery-badge" data-state={item?.status === 'approved' ? 'ready' : issue ? 'issue' : 'waiting'}>
                        {current && downloadReady ? '可交付' :
                          item?.status === 'candidate' ? '已选待送审' :
                            item ? statusLabel[item.status] ?? item.status : issue ? '待返工' : '待选版本'}
                      </span>
                    </div>
                    <small className="delivery-spec">
                      {[pos.ratio, pos.resolution, pos.duration && `${pos.duration} 秒`].filter(Boolean).join(' · ') || '未设规格要求'}
                    </small>
                    {item && (
                      <button type="button" className="delivery-picked" onClick={() => onOpen(item, pos.id)}
                        aria-label={`查看版本 · ${positionLabel(pos)} · V${item.version}`} aria-haspopup="dialog">
                        <span className="delivery-picked-preview"><DeliveryMedia item={item} /></span>
                        <span className="delivery-picked-copy">
                          <strong>{current && downloadReady ? '当前交付' : '送审版本'} · V{item.version}</strong>
                          {assetSpec(item) && <small>{assetSpec(item)}</small>}
                        </span>
                      </button>
                    )}
                    <div className="delivery-position-actions">
                      {issue && <button onClick={() => onOpen(issue, pos.id)}>查看退回原因</button>}
                      {editable && candidates.some((row) => row.version_id !== item?.version_id) && (
                        <button onClick={() => setPickerId(pos.id)}>
                          {item ? '更换送审版本' : '选择送审版本'} <ArrowRightOutlined aria-hidden="true" />
                        </button>
                      )}
                      {editable && !item && !candidates.length && onCreate &&
                        <button onClick={() => onCreate(pos.id)}>制作此位置 <ArrowRightOutlined aria-hidden="true" /></button>}
                      {current && downloadReady && session.permissions.includes('download') && (
                        <a href={adoption[pos.id]?.download} download><DownloadOutlined aria-hidden="true" /> 下载</a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
      {pickerPosition && (
        <DeliveryVersionPicker key={pickerPosition.id} position={pickerPosition}
          productName={taskProductName(task,
            task.products.find((product) => product.id === pickerPosition.product_id))}
          candidates={available(pickerPosition).filter((item) =>
            !occupied.has(item.version_id) || selected[pickerPosition.id] === item.version_id)}
          selectedId={selected[pickerPosition.id]} refreshing={loading} canAdopt={editable}
          token={session.csrf_token} onClose={() => setPickerId(undefined)} onRefresh={onRefresh}
          onSelect={(id) => {
            setChoices((previous) => ({ ...previous, [pickerPosition.id]: id }));
            setPickerId(undefined);
            setError('');
          }} />
      )}
    </>
  );
}
