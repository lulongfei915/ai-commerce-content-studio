import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckOutlined, DownloadOutlined, EllipsisOutlined, NodeIndexOutlined } from '@ant-design/icons';
import { Dropdown } from 'antd';
import { apiDelete, apiFetch, apiWrite } from '../../shared/api/client';
import type { Session } from '../auth/session';
import { isSharedStudio } from '../auth/session';
import { actionError, type Draft } from '../creation/api';
import { canReviewResult, resultPreview, type TaskResult } from '../creation/results';
import { photoPreviewUrl } from '../products/preview';
import type { Task } from './api';
import type { components } from '../../shared/api/generated';

type TimeNote = components['schemas']['TimeNote'];

export function VersionActions({
  id,
  task,
  positionId,
  session,
  refresh,
  reviewFooter,
  onAssetChange,
  onApproved,
  focusRejectionReason = false,
  showVersionTools = false,
  showMediaContext = true,
  comparisonLayout = false,
  readOnly = false,
  disableAdoption = false,
  deliveryActions,
  previewActions,
}: {
  id: string;
  task: Task;
  positionId?: string;
  session: Session;
  refresh: () => void;
  reviewFooter?: HTMLElement | null;
  onAssetChange?: (asset: TaskResult) => void;
  onApproved?: () => void;
  focusRejectionReason?: boolean;
  showVersionTools?: boolean;
  showMediaContext?: boolean;
  comparisonLayout?: boolean;
  readOnly?: boolean;
  disableAdoption?: boolean;
  deliveryActions?: { receipt: string; setBusy: (busy: boolean) => void };
  previewActions?: { status: ReactNode; onLocate?: () => void; downloads?: ReadonlyMap<string, string> };
}) {
  const [asset, setAsset] = useState<TaskResult>();
  const [reason, setReason] = useState('');
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const [fetchedReceipt, setReceipt] = useState('');
  const [receiptCheck, setReceiptCheck] = useState<{ path: string; failed: boolean }>();
  const receipt = deliveryActions?.receipt ?? fetchedReceipt;
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [revokeOpen, setRevokeOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState('');
  const [region, setRegion] = useState<number[]>();
  const [timeRange, setTimeRange] = useState<[string, string]>(['', '']);
  const [revision, setRevision] = useState(0);
  const [lineage, setLineage] = useState<{
    parent_version_id?: string;
    storyboard?: components['schemas']['StoryboardView'];
    decision?: { reason?: string; revocation?: { reason?: string }; time_notes?: TimeNote[] };
  }>();
  const token = session.csrf_token;
  const reviewLayout = reviewFooter !== undefined;
  const deliveryLayout = deliveryActions !== undefined;
  const versionTools = !reviewLayout || showVersionTools;
  const path = `/assets/${id}`;
  const compatible = task.positions.filter(
    (p) => p.product_id === asset?.product_id && p.purpose === asset?.purpose &&
      (asset.media !== 'video' || (asset.matching_positions?.includes(p.id) ?? Boolean(lineage?.storyboard))),
  );
  const pos = !versionTools
    ? undefined
    : positionId
      ? compatible.find((p) => p.id === positionId)
      : compatible.length === 1
        ? compatible[0]
        : undefined;
  const adoption = `/delivery-positions/${pos?.id}/adoption`;
  useEffect(() => {
    if (!pos || deliveryLayout) return;
    const ctl = new AbortController();
    void apiFetch<{ version_id: string; download: string } | null>(adoption, { signal: ctl.signal })
      .then((item) => {
        if (ctl.signal.aborted) return;
        setReceipt(item?.version_id === id ? item.download : '');
        setReceiptCheck({ path: adoption, failed: false });
      })
      .catch(() => {
        if (!ctl.signal.aborted) setReceiptCheck({ path: adoption, failed: true });
      });
    return () => ctl.abort();
  }, [adoption, pos, id, revision, deliveryLayout]);
  useEffect(() => {
    const ctl = new AbortController();
    void apiFetch<TaskResult>(path, { signal: ctl.signal })
      .then((value) => {
        if (!ctl.signal.aborted) {
          setAsset(value);
          onAssetChange?.(value);
        }
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setError(actionError(e));
      });
    void apiFetch<NonNullable<typeof lineage>>(path + '/quality', { signal: ctl.signal })
      .then((value) => {
        if (!ctl.signal.aborted) setLineage(value);
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [path, revision, onAssetChange]);
  const canRevoke = !readOnly && asset?.status === 'approved' && session.permissions.includes('review');
  const mayAdopt = !readOnly && !disableAdoption && pos && asset?.status === 'approved' && session.permissions.includes('adopt');
  const sharedPreview = previewActions && isSharedStudio(session);
  const previewReceipt = previewActions?.downloads?.get(id) ?? (!sharedPreview ? receipt : '');
  const downloadUrl = previewActions ? previewReceipt : receipt;
  const downloadLink = !deliveryLayout && asset?.status === 'approved' && downloadUrl &&
    session.permissions.includes('download') && (
      <a href={downloadUrl} download className={previewActions ? 'canvas-preview-command' : undefined}>
        <DownloadOutlined aria-hidden="true" /> 下载采用版本
      </a>
    );
  let downloadReason = '';
  if (previewActions && asset && !downloadLink) {
    if (!session.permissions.includes('download')) downloadReason = '当前账号无下载权限';
    else if (['pending_review', 'candidate', 'needs_review'].includes(asset.status)) downloadReason = '待审核';
    else if (asset.status !== 'approved') downloadReason = '该版本未获批准';
    else if (pos && receiptCheck?.path !== adoption) downloadReason = '正在核验交付版本';
    else if (pos && receiptCheck?.failed) downloadReason = '暂时无法核验交付版本';
    else if (sharedPreview && (receipt || (!pos && compatible.some((p) => p.status === 'adopted'))))
      downloadReason = '等待交付齐套与审核通过';
    else downloadReason = '尚未选为交付版本';
  }
  const remove = () => void run(async () => { await apiDelete(adoption, token); setReceipt(''); });
  const adopt = () => void run(async () => {
    const current = await apiFetch<{ version_id: string } | null>(adoption);
    if (current?.version_id && current.version_id !== id && !window.confirm('确认更换当前交付版本？')) return;
    const value = await apiWrite<{ download: string }>(adoption, token, {
      version_id: id, expected_version_id: current?.version_id ?? null,
    }, 'PUT');
    setReceipt(value.download);
  });
  function closeMenu() {
    setMenuOpen(false);
    menuTrigger.current?.focus();
  }
  const menuItems = [
    ...(previewActions?.onLocate ? [{
      key: 'locate', label: '定位来源节点', icon: <NodeIndexOutlined aria-hidden="true" />,
    }] : []),
    ...(mayAdopt && receipt ? [{ key: 'remove', label: '撤回采用' }] : []),
    ...(canRevoke ? [{ key: 'revoke', label: '撤回批准', danger: true }] : []),
  ];
  const previewRow = previewActions && (
    <div className="canvas-preview-meta" onKeyDownCapture={(event) => {
      if (!menuOpen || event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
    }}>
      {previewActions.status}
      {(mayAdopt || downloadLink || downloadReason || menuItems.length > 0) && (
        <div className="canvas-preview-actions">
          {mayAdopt && (receipt ? (
            <span className="canvas-preview-adopted"><CheckOutlined aria-hidden="true" /> 已采用</span>
          ) : (
            <button type="button" className="work-primary" disabled={busy} onClick={adopt}>采用至交付</button>
          ))}
          {downloadLink}
          {downloadReason && (
            <span className="canvas-download-unavailable">
              <button type="button" disabled aria-label="下载采用版本">
                <DownloadOutlined aria-hidden="true" />
              </button>
              <small>{downloadReason}</small>
            </span>
          )}
          {menuItems.length > 0 && (
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              overlayClassName="studio-canvas-menu canvas-preview-menu"
              getPopupContainer={(trigger) => trigger.closest<HTMLElement>('.canvas-panel') ?? document.body}
              open={menuOpen}
              onOpenChange={setMenuOpen}
              autoFocus
              menu={{
                items: menuItems,
                onClick: ({ key }) => {
                  closeMenu();
                  if (key === 'locate') previewActions.onLocate?.();
                  if (key === 'remove') remove();
                  if (key === 'revoke') setRevokeOpen(true);
                },
              }}
            >
              <button ref={menuTrigger} type="button" className="canvas-preview-more" disabled={busy}
                aria-label="更多操作" title="更多操作" aria-haspopup="menu" aria-expanded={menuOpen}>
                <EllipsisOutlined aria-hidden="true" />
              </button>
            </Dropdown>
          )}
        </div>
      )}
    </div>
  );
  if (!asset) return <>
    {previewRow}
    {error ? <p role="alert">{error}</p> : !showMediaContext ? <p role="status">正在加载版本信息</p> : null}
  </>;
  const product = task.products.find((p) => p.id === asset.product_id);
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    deliveryActions?.setBusy(true);
    setError('');
    try {
      await fn();
      setRevision((n) => n + 1);
      refresh();
    } catch (e) {
      setError(actionError(e));
    } finally {
      setBusy(false);
      deliveryActions?.setBusy(false);
    }
  }
  const canReview = !readOnly && canReviewResult(asset, session);
  const isVideo = asset.media === 'video';
  const hasTime = isVideo && timeRange.some(Boolean);
  const start = Number(timeRange[0]);
  const end = Number(timeRange[1]);
  const validTime = !hasTime || (timeRange.every(Boolean) && start >= 0 && end > start &&
    end <= (asset.duration ?? 0) && reason.trim().length > 0 && reason.trim().length <= 500);
  const decisions = reviewLayout
    ? (['rejected', 'approved'] as const)
    : (['approved', 'rejected'] as const);
  const decisionButtons = canReview && (
    <div className={reviewLayout ? 'review-dialog-actions' : 'work-actions'}>
      {decisions.map((decision) => (
        <button
          type="button"
          key={decision}
          className={reviewLayout && decision === 'approved' ? 'work-primary' : undefined}
          disabled={busy || !validTime || ((!!region ||
            (decision === 'rejected' && !focusRejectionReason)) && !reason.trim())}
          onClick={() => {
            if (decision === 'rejected' && !reason.trim()) {
              reasonInput.current?.focus();
              return;
            }
            void run(async () => {
              await apiWrite(path + '/review', token, {
                version: asset.version,
                decision,
                reason,
                ...(hasTime ? { time_notes: [{ start, end, note: reason }] } : {}),
                regions: region
                  ? [
                      {
                        x: region[0] / 100,
                        y: region[1] / 100,
                        width: region[2] / 100,
                        height: region[3] / 100,
                        note: reason,
                      },
                    ]
                  : [],
              });
              if (decision === 'approved' && onApproved) {
                onApproved();
              } else if (reviewLayout) {
                const reviewed = { ...asset, status: decision };
                setAsset(reviewed);
                onAssetChange?.(reviewed);
              }
            });
          }}
        >
          {reviewLayout && decision === 'approved' && <CheckOutlined aria-hidden="true" />}
          {decision === 'approved'
            ? reviewLayout
              ? '批准此版本'
              : '批准该版本'
            : reviewLayout
              ? '驳回返工'
              : '驳回该版本'}
        </button>
      ))}
    </div>
  );
  const reviewNotes = (
    <>
      {lineage?.decision?.reason && <p>审核意见 · {lineage.decision.reason}</p>}
      {lineage?.decision?.time_notes?.map((note, index) =>
        <p key={index}>{note.start}–{note.end} 秒 · {note.note}</p>,
      )}
      {lineage?.storyboard && <details>
        <summary>生成时确认的分镜</summary>
        <ol>{lineage.storyboard.shots.map((shot, index) => (
          <li key={index}>{shot.duration} 秒 · {shot.visual}{shot.narration && ` · ${shot.narration}`}</li>
        ))}</ol>
      </details>}
      {lineage?.decision?.revocation?.reason && (
        <p>撤回原因 · {lineage.decision.revocation.reason}</p>
      )}
      {lineage?.parent_version_id && <p>返工来源 · {lineage.parent_version_id}</p>}
    </>
  );
  function revokeApproval() {
    if (!asset) return;
    void run(async () => {
      await apiWrite(path + '/revoke', token, { version: asset.version, reason });
      if (previewActions) {
        setRevokeOpen(false);
        setReason('');
        setAsset({ ...asset, status: 'revoked' });
        requestAnimationFrame(() => menuTrigger.current?.focus());
      }
    });
  }
  const revocation = canRevoke && !previewActions && (
    <details className="review-revocation">
      <summary>撤回批准</summary>
      <div className="review-revocation-fields">
        {deliveryLayout && <p>采用此版本的交付位置将不再计入配齐，旧下载链接将失效。</p>}
        <label>
          撤回原因
          <input value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <button type="button" disabled={!reason.trim()} onClick={revokeApproval}>
          撤回该版本批准
        </button>
      </div>
    </details>
  );
  const photos = product?.photos.map((p) => (
    <a key={p.file_id} href={photoPreviewUrl(product.id, p.file_id)} target="_blank" rel="noreferrer">
      <img width={90} src={photoPreviewUrl(product.id, p.file_id)} alt={`${product.sku} 实拍 V${p.version}`} />
    </a>
  ));
  const canRework = !readOnly && asset.status === 'rejected' && session.permissions.includes('create');
  const hasReviewNotes = Boolean(lineage?.decision?.reason || lineage?.decision?.revocation?.reason ||
    lineage?.decision?.time_notes?.length || lineage?.storyboard || lineage?.parent_version_id);
  const form = (
    <fieldset className={`work-form${reviewLayout || comparisonLayout ? ' review-dialog-form' : ''}${deliveryLayout ? ' delivery-version-tools' : ''}`} disabled={busy}>
      <legend className={reviewLayout || deliveryLayout || comparisonLayout ? 'review-dialog-legend' : undefined}>
        版本处理
      </legend>
      {deliveryLayout ? (hasReviewNotes ? (
          <details className="delivery-detail-section" open={asset.status === 'revoked' || asset.status === 'rejected'}>
            <summary>审核与版本记录</summary>
            {reviewNotes}
          </details>
        ) : null) : reviewNotes}
      {showMediaContext && !reviewLayout && !deliveryLayout && asset.file_version && (
        <a
          target="_blank"
          rel="noreferrer"
          href={
            resultPreview(asset.task_id, id, asset.file_version, asset.version) + '&detailed=true'
          }
        >
          放大查看结果
        </a>
      )}
      {showMediaContext && !reviewLayout && !deliveryLayout && photos}
      {canReview && (
        <>
          <label>
            {reviewLayout ? '审核意见（驳回必填）' : '审核意见'}
            <textarea ref={reasonInput} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {isVideo && (
            <details>
              <summary>标注视频时间段</summary>
              {['开始秒数', '结束秒数'].map((label, index) => (
                <label key={label}>{label}
                  <input type="number" min={0} max={asset.duration ?? 0} step={0.01}
                    value={timeRange[index]} onChange={(event) => setTimeRange(
                      index === 0 ? [event.target.value, timeRange[1]] : [timeRange[0], event.target.value],
                    )} />
                </label>
              ))}
            </details>
          )}
          {!isVideo && versionTools && (
            <details>
              <summary>标注图片区域</summary>
              {['横坐标', '纵坐标', '宽度', '高度'].map((text, i) => (
                <label key={text}>
                  {text} %
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={region?.[i] ?? [0, 0, 100, 100][i]}
                    onChange={(e) => {
                      const next = [...(region ?? [0, 0, 100, 100])];
                      next[i] = Number(e.target.value);
                      setRegion(next);
                    }}
                  />
                </label>
              ))}
            </details>
          )}
          {!reviewLayout && decisionButtons}
        </>
      )}
      {reviewFooter && createPortal(decisionButtons, reviewFooter)}
      {!deliveryLayout && revocation}
      {deliveryLayout && (revocation || (mayAdopt && receipt)) && (
        <details className="delivery-detail-section">
          <summary>更多操作</summary>
          <div className="delivery-other-actions">
            {mayAdopt && receipt && <details>
              <summary>移出交付</summary>
              <p>此位置将恢复为待补齐。素材及其批准状态会保留。</p>
              <button type="button" onClick={remove}>确认移出交付</button>
            </details>}
            {revocation}
          </div>
        </details>
      )}
      {canRework && (
        <button
          onClick={() =>
            void run(async () => {
              const draft = await apiFetch<Draft>(`/creations/${asset.creation_id}`);
              await apiWrite(path + '/rework', token, {
                expected_version: draft.version,
                idempotency_key: crypto.randomUUID(),
              });
            })
          }
        >
          {isVideo ? '返工整条视频' : '返工该图片'}
        </button>
      )}
      {!previewActions && mayAdopt && (!deliveryLayout || !receipt) && (
        <>
          <button onClick={adopt}>采用至交付</button>
          {!deliveryLayout && receipt && (
            <button onClick={remove}>
              撤回采用
            </button>
          )}
        </>
      )}
      {!previewActions && downloadLink}
      {!previewActions && error && <p role="alert">{error}</p>}
    </fieldset>
  );
  if (comparisonLayout) {
    return hasReviewNotes || canReview || canRevoke || canRework || mayAdopt || downloadLink || error ? (
      <details className="studio-comparison-actions">
        <summary>版本操作</summary>
        {form}
      </details>
    ) : null;
  }
  if (!previewActions) return form;
  return <>
    {previewRow}
    {revokeOpen && canRevoke && (
      <fieldset className="canvas-preview-revocation work-form" disabled={busy}>
        <label>
          撤回原因
          <input autoFocus value={reason} onChange={(event) => setReason(event.target.value)} />
        </label>
        <div className="work-actions">
          <button type="button" onClick={() => {
            setRevokeOpen(false);
            setReason('');
            menuTrigger.current?.focus();
          }}>取消</button>
          <button type="button" disabled={!reason.trim()} onClick={revokeApproval}>撤回该版本批准</button>
        </div>
      </fieldset>
    )}
    {(canReview || canRework || hasReviewNotes) && (
      <details className="canvas-preview-section">
        <summary>{canReview ? '审核结果' : canRework ? '审核与返工' : '审核记录'}</summary>
        {form}
      </details>
    )}
    {error && <p role="alert">{error}</p>}
  </>;
}
