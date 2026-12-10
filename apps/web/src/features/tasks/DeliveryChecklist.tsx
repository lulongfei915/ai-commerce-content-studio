import { useState } from 'react';
import { ArrowRightOutlined, DownloadOutlined } from '@ant-design/icons';
import type { TaskResult } from '../creation/results';
import { purposes, taskProductName, type Task } from './api';
import { DeliveryMedia } from './DeliveryMedia';
import { DeliveryVersionPicker } from './DeliveryVersionPicker';
import { assetSpec, positionLabel } from './delivery-labels';
import './delivery-checklist.css';

type Position = Task['positions'][number];
export type Adoption = { version_id: string; download: string };

export function DeliveryChecklist({
  task,
  items,
  adoptions,
  canAdopt,
  canDownload,
  token,
  refreshing,
  onOpen,
  onCreate,
  onRefresh,
  onAdopted,
}: {
  task?: Task;
  items: TaskResult[];
  adoptions: Record<string, Adoption | null>;
  canAdopt: boolean;
  canDownload: boolean;
  token: string;
  refreshing: boolean;
  onOpen: (item: TaskResult, positionId: string) => void;
  onCreate?: (position: string) => void;
  onRefresh: () => void;
  onAdopted: (positionId: string, adoption: Adoption, message: string) => void;
}) {
  const [missing, setMissing] = useState(false);
  const [pickerId, setPickerId] = useState<string>();
  const positions = task?.positions ?? [];
  const adopted = (position: Position) =>
    items.find(
      (item) =>
        item.version_id === adoptions[position.id]?.version_id &&
        item.status === 'approved' &&
        item.previewable,
    );
  const filled = positions.filter(adopted).length;
  const gaps = positions.length - filled;
  const pickerPosition = positions.find((position) => position.id === pickerId);
  function matchingItems(position: Position) {
    return items.filter((item) =>
      item.product_id === position.product_id && item.purpose === position.purpose &&
      (!item.matching_positions || item.matching_positions.includes(position.id)));
  }
  function candidates(position: Position, matching = matchingItems(position)) {
    return matching.filter((item) =>
      item.status === 'approved' && item.previewable &&
      (item.task_id === task?.id || item.version_id === adoptions[position.id]?.version_id) &&
      !positions.some((other) => other.id !== position.id && adoptions[other.id]?.version_id === item.version_id));
  }

  return (
    <>
      <div className="delivery-summary">
        <p role="status">
          {task?.products.length ?? 0} 个 SKU <span>·</span> 已配齐{' '}
          <strong>
            {filled}/{positions.length}
          </strong>{' '}
          <span>·</span> 待补齐 {gaps}
        </p>
        <label>
          <input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} />
          只看待补齐{missing ? `（${gaps}）` : ''}
        </label>
      </div>
      {!positions.length && (
        <p className="resource-empty">{task ? '当前任务没有交付位置' : '请选择任务查看交付清单'}</p>
      )}
      {missing && !!positions.length && !gaps && (
        <div className="delivery-empty">
          <p>当前任务已全部配齐</p>
          <button onClick={() => setMissing(false)}>查看全部位置</button>
        </div>
      )}
      {task?.products.map((product) => {
        const own = positions
          .filter((p) => p.product_id === product.id)
          .sort((a, b) => purposes.indexOf(a.purpose) - purposes.indexOf(b.purpose));
        const visible = own.filter((p) => !missing || !adopted(p));
        if (!visible.length) return null;
        return (
          <section className="delivery-product" key={product.id} aria-label={product.sku}>
            <header>
              <div>
                <h3>{taskProductName(task, product)}</h3>
                <span>{product.sku}</span>
              </div>
              <span>
                {own.filter(adopted).length}/{own.length} 已配齐
              </span>
            </header>
            <div className="delivery-position-grid">
              {visible.map((p) => {
                const selected = adopted(p);
                const matching = matchingItems(p);
                const available = candidates(p, matching);
                const pending = matching.find((i) => i.status === 'pending_review');
                const rejected = matching.find((i) => i.status === 'rejected');
                const revoked = items.find(
                  (i) => i.version_id === adoptions[p.id]?.version_id && i.status === 'revoked',
                );
                const issue = pending ?? rejected ?? revoked;
                const badge = selected
                  ? '可交付'
                  : available.length
                    ? '待选版本'
                    : pending
                      ? '待审核'
                      : rejected
                        ? '已驳回'
                        : revoked
                          ? '已撤回'
                          : p.status === 'reserved'
                            ? '已有制作预留'
                            : '未制作';
                const note = available.length
                  ? `${available.length} 个匹配的已批准版本`
                  : pending
                    ? '已有匹配素材，正在等待审核'
                    : rejected
                      ? '查看驳回原因后，调整并返工'
                      : revoked
                        ? '原采用版本已撤回，请补齐素材'
                        : '暂无符合此用途的素材';
                return (
                  <article className="delivery-position" key={p.id} data-position-id={p.id}>
                    <div className="delivery-position-title">
                      <h4 tabIndex={-1}>{positionLabel(p)}</h4>
                      <span
                        className="delivery-badge"
                        data-state={
                          selected
                            ? 'ready'
                            : pending || available.length
                              ? 'waiting'
                              : issue
                                ? 'issue'
                                : 'empty'
                        }
                      >
                        {badge}
                      </span>
                    </div>
                    <small className="delivery-spec">
                      {[p.ratio, p.resolution, p.duration && `${p.duration} 秒`].filter(Boolean).join(' · ') ||
                        '未设规格要求'}
                    </small>
                    {selected ? (
                      <>
                        <button className="delivery-picked" aria-label="查看版本" title="查看版本"
                          onClick={() => onOpen(selected, p.id)}>
                          <span className="delivery-picked-preview">
                            <DeliveryMedia key={selected.version_id} item={selected} />
                          </span>
                          <span className="delivery-picked-copy">
                            <strong>当前交付 · V{selected.version}</strong>
                            <small>{assetSpec(selected) || (selected.media === 'image' ? '图片' : '视频')}</small>
                          </span>
                        </button>
                        <div className="delivery-position-actions">
                          {canAdopt && available.some((item) => item.version_id !== selected.version_id) && (
                            <button onClick={() => setPickerId(p.id)}>更换版本</button>
                          )}
                          {canDownload && adoptions[p.id]?.download && (
                            <a href={adoptions[p.id]?.download} download aria-label="下载交付版本">
                              <DownloadOutlined aria-hidden="true" /> 下载
                            </a>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        <p>{note}</p>
                        <div className="delivery-position-actions">
                          {available.length ? (
                            <button disabled={!canAdopt} onClick={() => setPickerId(p.id)}>
                              选择交付版本 <ArrowRightOutlined aria-hidden="true" />
                            </button>
                          ) : issue ? (
                            <button onClick={() => onOpen(issue, p.id)}>
                              {pending ? '前往审核' : '查看问题'}{' '}
                              <ArrowRightOutlined aria-hidden="true" />
                            </button>
                          ) : (
                            onCreate && p.status !== 'reserved' && (
                              <button onClick={() => onCreate(p.id)}>
                                制作此位置 <ArrowRightOutlined aria-hidden="true" />
                              </button>
                            )
                          )}
                        </div>
                      </>
                    )}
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
            task?.products.find((product) => product.id === pickerPosition.product_id))}
          candidates={candidates(pickerPosition)} selectedId={adopted(pickerPosition)?.version_id}
          token={token} refreshing={refreshing} canAdopt={canAdopt}
          onClose={() => setPickerId(undefined)} onRefresh={onRefresh}
          onSaved={(adoption, message) => {
            const id = pickerPosition.id;
            setPickerId(undefined);
            onAdopted(id, adoption, message);
            window.requestAnimationFrame(() => {
              if (document.activeElement !== document.body) return;
              const card = document.querySelector(`[data-position-id="${CSS.escape(id)}"]`);
              (card?.querySelector<HTMLElement>('.delivery-picked') ??
                document.querySelector<HTMLElement>('.delivery-summary input'))?.focus();
            });
          }} />
      )}
    </>
  );
}
