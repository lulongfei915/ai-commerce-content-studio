import { useEffect, useState, type MouseEvent } from 'react';
import {
  ArrowLeftOutlined,
  ControlOutlined,
  DownloadOutlined,
  EyeOutlined,
  LinkOutlined,
  PlayCircleOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Tooltip } from 'antd';
import { ApiError, apiFetch, apiPrefix } from '../../shared/api/client';
import { DeliveryRequirements } from './DeliveryRequirements';
import { Modal } from '../../shared/ui/Modal';
import { canPreviewVideo, isSharedStudio, type Session } from '../auth/session';
import { statusLabel } from '../canvas/status';
import { canReviewResult, resultPreview, type TaskResult } from '../creation/results';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import '../../shared/ui/media-tile.css';
import { actionError, type Draft } from '../creation/api';
import { LibraryReference, LibrarySource } from './LibraryDialogs';
import './library.css';
import { getTask, purposeLabel, type Task } from './api';
import { ReviewDialog } from './ReviewDialog';
import { DeliveryChecklist, type Adoption } from './DeliveryChecklist';
import { DeliveryAssetDialog } from './DeliveryAssetDialog';
import { DeliveryTaskPicker } from './DeliveryTaskPicker';
import { TaskReviewDelivery, type ReviewSubmission } from './TaskReviewDelivery';
import { TaskReviewQueue } from './TaskReviewQueue';

function Artwork({ item }: { item: TaskResult }) {
  return item.media === 'image' && item.file_version ? (
    <img
      alt={item.label}
      src={resultPreview(item.task_id, item.version_id, item.file_version, item.version)}
    />
  ) : (
    <span>{item.media === 'video' ? '视频' : '暂无预览'}</span>
  );
}

function libraryTitle(item: TaskResult) {
  if (item.display_name?.trim()) return item.display_name.trim();
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.[a-z\d]+$/i.test(item.label)) return item.label;
  if (item.purpose === 'main' || item.purpose === 'detail' || item.purpose === 'video') {
    return purposeLabel[item.purpose];
  }
  return item.media === 'video' ? '视频素材' : '图片素材';
}

export function CompanyResults(props: Parameters<typeof CompanyResultsContent>[0]) {
  if (props.review && isSharedStudio(props.session)) return <TaskReviewQueue {...props} />;
  return <CompanyResultsContent {...props} />;
}

function CompanyResultsContent({
  review,
  session,
  current,
  showLibraryReturn = false,
  onReturn,
  onTasks,
  onSelectTask,
  onCreatePosition,
  onTaskChange,
  onReferenced,
}: {
  review: boolean;
  session: Session;
  current?: Task;
  showLibraryReturn?: boolean;
  onReturn: () => void;
  onTasks?: () => void;
  onSelectTask?: (id: string) => void;
  onCreatePosition?: (id: string) => void;
  onTaskChange?: (task: Task) => void;
  onReferenced?: (draft: Draft) => void;
}) {
  const [library, setLibrary] = useState(false);
  const archived = current?.status === 'archived';
  const delivery = !review && !library;
  const [allTasks, setAllTasks] = useState(!current);
  const [status, setStatus] = useState(review ? 'pending_review' : 'approved');
  const [query, setQuery] = useState('');
  const [media, setMedia] = useState('');
  const [requirements, setRequirements] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [items, setItems] = useState<TaskResult[]>([]);
  const [adoptions, setAdoptions] = useState<Record<string, Adoption | null>>({});
  const [selected, setSelected] = useState<TaskResult>();
  function openLibrarySource(event: MouseEvent<HTMLButtonElement>, item: TaskResult) {
    event.currentTarget.focus({ preventScroll: true });
    setSelected(item);
  }
  const [positionId, setPositionId] = useState<string>();
  const [sourceTask, setSourceTask] = useState<Task>();
  const [detailError, setDetailError] = useState('');
  const [detailRevision, setDetailRevision] = useState(0);
  const [reference, setReference] = useState<TaskResult>();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [loadedDeliveryTask, setLoadedDeliveryTask] = useState<string | null>();
  const [submission, setSubmission] = useState<ReviewSubmission | null>(null);
  const [reviewToolbar, setReviewToolbar] = useState<HTMLDivElement | null>(null);
  const taskReview = isSharedStudio(session) && delivery;
  const hasDeliveryData = delivery && loadedDeliveryTask === (current?.id ?? null);
  useEffect(() => {
    const ctl = new AbortController();
    const params = new URLSearchParams({ status: library ? 'approved' : '' });
    if ((delivery || (review && !allTasks)) && current) params.set('task_id', current.id);
    setLoading(true);
    setError('');
    void Promise.all([
      delivery && !current
        ? Promise.resolve([])
        : apiFetch<TaskResult[]>(`${review ? '/reviews' : '/assets'}?${params}`, {
            signal: ctl.signal,
          }),
      Promise.all(
        (delivery ? (current?.positions ?? []) : []).map(async (p) => {
          const item = await apiFetch<Adoption | null>(`/delivery-positions/${p.id}/adoption`, {
            signal: ctl.signal,
          });
          return [p.id, item] as const;
        }),
      ),
      taskReview && current
        ? apiFetch<ReviewSubmission | null>(`/tasks/${current.id}/review-submission`, { signal: ctl.signal })
        : Promise.resolve(null),
    ])
      .then(async ([rows, positions, currentSubmission]) => {
        if (ctl.signal.aborted) return;
        const known = new Set(rows.map((item) => item.version_id));
        // A position may adopt an approved version originating from another task.
        const external = await Promise.all(
          positions.flatMap(([, adoption]) =>
            adoption && !known.has(adoption.version_id)
              ? [
                  apiFetch<TaskResult>(`/assets/${encodeURIComponent(adoption.version_id)}`, {
                    signal: ctl.signal,
                  }).catch((cause: unknown) => {
                    if (cause instanceof ApiError && cause.status === 404) return null;
                    throw cause;
                  }),
                ]
              : [],
          ),
        );
        if (!ctl.signal.aborted) {
          setItems([...rows, ...external.filter((item) => item !== null)]);
          setAdoptions(Object.fromEntries(positions));
          setSubmission(currentSubmission);
          setLoadedDeliveryTask(delivery ? current?.id ?? null : undefined);
        }
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setError(actionError(e));
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [delivery, library, review, current, allTasks, revision, taskReview]);
  useEffect(() => {
    if (!selected || library) return;
    const ctl = new AbortController();
    setDetailError('');
    setSourceTask(undefined);
    if (current?.id === selected.task_id) {
      setSourceTask(current);
      return;
    }
    void getTask(selected.task_id, ctl.signal)
      .then((t) => {
        if (!ctl.signal.aborted) setSourceTask(t);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setDetailError(actionError(e));
      });
    return () => ctl.abort();
  }, [selected, library, current, detailRevision]);
  const keyword = query.trim().toLowerCase();
  const rows = items.filter((item) => {
    if (library) {
      return item.status === 'approved' && (!media || item.media === media) &&
        [item.product_name, item.sku, libraryTitle(item), item.label, item.task_name]
          .some((value) => value?.toLowerCase().includes(keyword));
    }
    return (!status || item.status === status) &&
      `${item.label} ${item.sku} ${item.task_name ?? ''} ${item.task_id} ${item.product_id}`
        .toLowerCase().includes(keyword);
  });
  const filled = hasDeliveryData ? Object.values(adoptions).filter(
    (a) =>
      a &&
      items.some((i) => i.version_id === a.version_id && i.status === 'approved' && i.previewable),
  ).length : 0;
  const reviewPending = taskReview && submission?.status === 'pending_review';
  const downloadReady = !!current && filled > 0 && (!taskReview || (
    filled === current.positions.length && (!submission || (
      submission.status === 'approved' && Object.keys(submission.selections).length === filled &&
      current.positions.every((pos) => submission.selections[pos.id] === adoptions[pos.id]?.version_id)
    ))
  ));
  const canConfigure = !archived && !reviewPending && !!onTaskChange && session.permissions.includes('create');
  return (
    <section className={`resource-section${review ? '' : ' delivery-page work-scroll-page'}${taskReview && current ? ' delivery-review-page' : ''}`}>
      <header className={`resource-heading${library ? ' library-heading' : ''}`}>
        <div>
          <h2>{review ? '审核中心' : '资产与交付'}</h2>
          {review ? (
            <p>核对商品一致性，完成素材审核。</p>
          ) : library ? (
            <span className="library-scope">公司范围</span>
          ) : (
            <div className="delivery-context" role="group" aria-label="交付任务">
              {onTasks && (
                <button onClick={onTasks}>
                  <ArrowLeftOutlined aria-hidden="true" /> 全部任务
                </button>
              )}
              {onTasks && <span aria-hidden="true">/</span>}
              {onSelectTask ? (
                <DeliveryTaskPicker current={current} onSelect={(id) => {
                  setMessage('');
                  onSelectTask(id);
                }} />
              ) : (
                current && <span>{current.name}{archived ? ' · 已归档' : ''}</span>
              )}
            </div>
          )}
        </div>
        {library && current && showLibraryReturn && (
          <button type="button" onClick={onReturn}><ArrowLeftOutlined aria-hidden="true" /> 返回创作</button>
        )}
        {current && !library && !archived && (
          <button onClick={onReturn}>{review || library ? '返回创作' : '返回此任务创作'}</button>
        )}
      </header>
      {!review && (
        <div className="delivery-toolbar" role="group" aria-label="交付工具栏">
          {!archived && <div className="resource-segments" role="group" aria-label="资产与交付视图">
            {['本次交付', '公司素材'].map((label, i) => (
              <button
                key={label}
                aria-pressed={library === !!i}
                aria-disabled={!!reference}
                onClick={() => {
                  if (reference) return;
                  setLibrary(!!i);
                  setMessage('');
                }}
              >
                {label}
              </button>
            ))}
          </div>}
          {library && !isSharedStudio(session) && <small className="library-team">跨任务浏览 · {session.tenant.name}</small>}
          {taskReview && current && <div className="delivery-review-tools" ref={setReviewToolbar} />}
          {delivery && current && (
            <div className="delivery-toolbar-actions">
              <button onClick={() => setRequirements(true)}>
                <ControlOutlined aria-hidden="true" />{' '}
                {canConfigure ? '配置交付要求' : '查看交付要求'}
              </button>
              <span>
                <button
                  className="work-primary"
                  disabled={!downloadReady || loading || !session.permissions.includes('download')}
                  onClick={() => setExporting(true)}
                >
                  <DownloadOutlined aria-hidden="true" />{' '}
                  {downloadReady
                    ? filled === current.positions.length
                      ? '导出完整交付包'
                      : '导出部分交付包'
                    : '导出交付包'}
                </button>
              </span>
            </div>
          )}
        </div>
      )}
      {!delivery && (
        <div className={`resource-toolbar${library ? ' library-controls' : ''}`}>
          {review && (
            <div className="resource-segments" role="group" aria-label="审核状态">
              {['pending_review', 'rejected', 'approved', 'revoked', ''].map((s) => (
                <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>
                  {statusLabel[s] ?? '全部'}{' '}
                  <small>{s ? items.filter((i) => i.status === s).length : items.length}</small>
                </button>
              ))}
            </div>
          )}
          {review && current && (
            <select
              aria-label="任务范围"
              value={allTasks ? 'all' : 'current'}
              onChange={(e) => setAllTasks(e.target.value === 'all')}
            >
              <option value="current">{current.name}</option>
              <option value="all">全部任务</option>
            </select>
          )}
          <label className="resource-search">
            <SearchOutlined />
            <input
              type="search"
              aria-label="搜索资产"
              placeholder={library ? '搜索商品名、SKU、素材或来源任务' : '搜索素材、SKU 或来源任务'}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {library && (
            <>
              <select aria-label="素材类型" value={media} onChange={(event) => setMedia(event.target.value)}>
                <option value="">全部类型</option>
                <option value="image">图片</option>
                <option value="video">视频</option>
              </select>
              {!loading && !error && (
                <small className="library-count" role="status">找到 {rows.length} 份已批准素材</small>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert">
          {error} <button onClick={() => setRevision((n) => n + 1)}>重试</button>
        </p>
      )}
      {loading && !hasDeliveryData && <p role="status">正在加载…</p>}
      {message && <p role="status">{message}</p>}
      {(delivery ? hasDeliveryData : !error && !loading) &&
        (delivery ? (
          <div className="delivery-content work-scroll-content">
            {taskReview && current ? (
              <TaskReviewDelivery key={`${current.id}:${submission?.id ?? ''}`} task={current}
                items={items} adoption={adoptions} submission={submission} session={session} toolbar={reviewToolbar}
                loading={loading} downloadReady={downloadReady} onCreate={onCreatePosition}
                onOpen={(asset, id) => { setPositionId(id); setSelected(asset); }}
                onRefresh={() => setRevision((n) => n + 1)} />
            ) : <DeliveryChecklist
              key={current?.id}
              task={current}
              items={items}
              adoptions={adoptions}
              canAdopt={!archived && session.permissions.includes('adopt')}
              canDownload={session.permissions.includes('download')}
              token={session.csrf_token}
              refreshing={loading}
              onOpen={(asset, id) => {
                setPositionId(id);
                setSelected(asset);
              }}
              onCreate={!archived && session.permissions.includes('create') ? onCreatePosition : undefined}
              onRefresh={() => setRevision((n) => n + 1)}
              onAdopted={(id, adoption, notice) => {
                setAdoptions((previous) => ({ ...previous, [id]: adoption }));
                setMessage(notice);
              }}
            />}
          </div>
        ) : review ? (
          <div className="resource-review">
            <div className="resource-review-row resource-review-head">
              <span>素材 / 商品</span>
              <span>当前状态</span>
              <span>版本</span>
              <span>操作</span>
            </div>
            {rows.map((i) => (
              <article className="resource-review-row" key={i.version_id}>
                <div className="resource-review-item">
                  <button onClick={() => setSelected(i)} aria-label={`预览${i.label}`}>
                    <Artwork item={i} />
                  </button>
                  <div>
                    <h3>{i.label}</h3>
                    <small>{i.sku}</small>
                  </div>
                </div>
                <span>{statusLabel[i.status] ?? i.status}</span>
                <small>V{i.version}</small>
                <button onClick={() => setSelected(i)}>
                  {canReviewResult(i, session)
                    ? '开始审核'
                    : i.status === 'rejected'
                      ? '查看问题'
                      : '查看详情'}
                </button>
              </article>
            ))}
            {!rows.length && <p className="resource-empty">当前没有符合条件的素材</p>}
          </div>
        ) : (
          <>
            <div className="resource-gallery library-gallery work-scroll-content">
              {rows.map((i) => (
                <article className="resource-card media-tile" key={i.version_id}>
                  <button type="button" className="resource-art" aria-label={`查看 ${libraryTitle(i)} 的详情`}
                    aria-haspopup="dialog" onClick={(event) => openLibrarySource(event, i)}>
                    {i.media === 'video' ? <PlayCircleOutlined aria-label="视频" /> : (
                      <CardPreviewImage
                        src={i.previewable && i.file_version
                          ? resultPreview(i.task_id, i.version_id, i.file_version, i.version)
                          : undefined}
                        alt={libraryTitle(i)}
                      />
                    )}
                  </button>
                  <div className="media-tile-caption">
                    <div>
                      <h3 title={libraryTitle(i)}>{libraryTitle(i)}</h3>
                      {i.sku && <small className="media-tile-subtitle" title={i.sku}>{i.sku}</small>}
                    </div>
                    <span className="library-tile-status" data-status={i.status}>
                      {statusLabel[i.status] ?? i.status}
                    </span>
                  </div>
                  <div className="media-tile-actions">
                    <Tooltip title="查看素材详情" trigger={['hover', 'focus']}>
                      <button type="button" aria-label="查看素材详情" aria-haspopup="dialog"
                        onClick={(event) => openLibrarySource(event, i)}>
                        <EyeOutlined aria-hidden="true" />
                      </button>
                    </Tooltip>
                    {current && session.permissions.includes('create') && i.referenceable && (
                      <Tooltip title="引用至制作" trigger={['hover', 'focus']}>
                        <button type="button" aria-label="引用至制作" aria-disabled={!!reference}
                          onClick={(event) => {
                            if (reference) return;
                            event.currentTarget.focus({ preventScroll: true });
                            setMessage('');
                            setReference(i);
                          }}>
                          <LinkOutlined aria-hidden="true" />
                        </button>
                      </Tooltip>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {!rows.length && (items.some((item) => item.status === 'approved') ? (
              <p className="resource-empty">没有符合条件的公司素材</p>
            ) : (
              <div className="resource-empty library-empty">
                <p>暂无已批准的公司素材</p>
                <small>素材通过审核后会自动收录到公司素材。</small>
              </div>
            ))}
          </>
        ))}
      {selected && (review || (delivery && selected.status === 'pending_review')) && (
        <ReviewDialog
          key={selected.version_id}
          item={selected}
          task={sourceTask?.id === selected.task_id ? sourceTask : undefined}
          session={session}
          error={detailError}
          onClose={() => setSelected(undefined)}
          onApproved={() => {
            setSelected((open) => (open === selected ? undefined : open));
            setMessage('已批准');
          }}
          refresh={() => setRevision((n) => n + 1)}
        />
      )}
      {library && selected && <LibrarySource key={selected.version_id} item={selected} title={libraryTitle(selected)}
        canUse={!!current && !reference && session.permissions.includes('create')} canPlay={canPreviewVideo(session)}
        close={() => setSelected(undefined)} reference={() => {
          setMessage('');
          setReference(selected);
          setSelected(undefined);
        }} />}
      {selected && delivery && selected.status !== 'pending_review' && (
        <DeliveryAssetDialog key={selected.version_id} item={selected} task={current}
          sourceTask={sourceTask?.id === selected.task_id ? sourceTask : undefined} positionId={positionId}
          adoption={positionId && (!taskReview || downloadReady) ? adoptions[positionId] : undefined}
          session={session} taskReview={taskReview}
          detailError={detailError} onRetrySource={() => setDetailRevision((value) => value + 1)}
          onClose={() => setSelected(undefined)}
          onRefresh={() => setRevision((n) => n + 1)} />
      )}
      {exporting && current && (
        <Modal title="核对交付包" onClose={() => setExporting(false)}>
          <p>
            已配齐 {filled}/{current.positions.length}，待补齐 {current.positions.length - filled}
            。包内附版本及缺口清单。
          </p>
          <a
            href={`${apiPrefix}/tasks/${current.id}/delivery-package`}
            download
            onClick={() => setExporting(false)}
          >
            下载交付包
          </a>
        </Modal>
      )}
      {requirements && current && canConfigure && (
        <DeliveryRequirements
          task={current}
          token={session.csrf_token}
          onClose={() => setRequirements(false)}
          onSave={(t) => {
            onTaskChange?.(t);
            setRequirements(false);
            setMessage('交付要求已保存，采用与缺口已重新核对。');
          }}
        />
      )}
      {requirements && current && !canConfigure && (
        <Modal title="当前交付要求" onClose={() => setRequirements(false)}>
          <dl className="delivery-requirements">
            {current.products.map((product) => (
              <div key={product.id}>
                <dt>
                  {product.name} · {product.sku}
                </dt>
                <dd>
                  {current.positions
                    .filter((p) => p.product_id === product.id)
                    .map((p) => purposeLabel[p.purpose])
                    .join('、') || '暂无交付位置'}
                </dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {reference && current && (
        <LibraryReference
          key={`${current.id}:${reference.version_id}`}
          task={current}
          item={reference}
          token={session.csrf_token}
          close={() => setReference(undefined)}
          saved={(draft, updatedTask) => {
            if (updatedTask) onTaskChange?.(updatedTask);
            setReference(undefined);
            setMessage('已引用至草稿');
            onReferenced?.(draft);
          }}
        />
      )}
    </section>
  );
}
