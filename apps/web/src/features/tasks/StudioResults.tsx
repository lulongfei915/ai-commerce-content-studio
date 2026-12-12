import { useEffect, useRef, useState } from 'react';
import {
  CheckCircleFilled,
  CheckOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EllipsisOutlined,
  EyeOutlined,
  InboxOutlined,
  PlayCircleOutlined,
  SafetyOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { ApiError } from '../../shared/api/client';
import { Dropdown, Tooltip, type MenuProps } from 'antd';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import '../../shared/ui/media-tile.css';
import { Modal } from '../../shared/ui/Modal';
import { actionError } from '../creation/api';
import {
  changeResultVisibility, resultDownload, resultPreview, type ResultScope, type TaskResult,
} from '../creation/results';
import { statusLabel } from '../canvas/status';
import type { ImageExecution } from '../creation/useImageExecution';
import { AssetDetailDrawer } from './AssetDetailDrawer';
import { useBatchDownload } from './StudioBatchDownload';
import { comparisonSlots, StudioResultActions } from './StudioResultActions';
import { StudioResultComparison } from './StudioResultComparison';
import { VersionActions } from './VersionActions';
import { StudioImagePlaceholder, type ImageSlot } from './StudioImagePlaceholder';
import type { Session } from '../auth/session';
import { purposeLabel, type Task } from './api';
import white from './sneaker-white.jpg';
import studio from './sneaker-studio.jpg';

type Artwork = {
  id: string;
  name: string;
  shortName?: string;
  media: string;
  status: string;
  src?: string;
  download?: string;
  fileVersion?: number | null;
  version?: number | null;
  assetId?: string;
  style?: string;
  caption?: string;
  submitter?: string | null;
  duration?: number | null;
};
const protectionLabels = {
  under_review: '已送审，暂不可删除',
  adopted: '解除采用后可删除',
};
type RemovalNotice = {
  dismissAt: number;
  items: { id: string; label: string; restoreUntil: number }[];
};
const REMOVAL_NOTICE_MS = 8_000;
const RESULT_RESTORE_MS = 30_000;

function activeNotice(notice: RemovalNotice | undefined, time: number) {
  if (!notice || notice.dismissAt <= time) return undefined;
  const items = notice.items.filter((item) => item.restoreUntil > time);
  return items.length ? { ...notice, items } : undefined;
}

const examples: Artwork[] = [
  {
    id: 'minimal',
    name: '轻行系列 · 氛围主图',
    style: 'minimal',
    src: white,
    caption: '轻一点，自在一点',
  },
  {
    id: 'editorial',
    name: '城市轻行 · 创意主图',
    style: 'editorial',
    src: studio,
    caption: 'MOVE\nYOUR\nEVERYDAY.',
  },
  {
    id: 'detail',
    name: '细节之美 · 鞋面特写',
    style: 'detail',
    src: white,
    caption: '好看，也经得起细看。',
  },
  {
    id: 'square',
    name: '轻行系列 · 商品全貌',
    style: 'square',
    src: studio,
    caption: 'A CLOSER LOOK / 02',
  },
].map((item) => ({ ...item, media: 'image', status: 'example' }));

function Preview({ item }: { item: Artwork }) {
  return (
    <span className={`studio-art ${item.style ?? ''}`}>
      {item.media === 'video' ? (
        <VideoCameraOutlined />
      ) : (
        <CardPreviewImage src={item.src} alt={item.name} loading="lazy" />
      )}
      {item.caption && <strong>{item.caption}</strong>}
      {item.style === 'minimal' && <small>THE EVERYDAY COLLECTION</small>}
      {item.style === 'editorial' && <small>LESS NOISE. MORE YOU.</small>}
    </span>
  );
}

function ResultMenu({ download, onRemove, disabled }: {
  download?: string;
  onRemove?: () => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const downloadLink = useRef<HTMLAnchorElement>(null);
  const items: MenuProps['items'] = [];
  if (download) items.push({
    key: 'download',
    label: <a ref={downloadLink} href={download} download tabIndex={-1}>下载原图</a>,
    icon: <DownloadOutlined aria-hidden="true" />,
  });
  if (download && onRemove) items.push({ type: 'divider' });
  if (onRemove) items.push({
    key: 'delete', label: '删除结果', danger: true, disabled,
    icon: <DeleteOutlined aria-hidden="true" />,
  });

  function closeMenu() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  return (
    <span onKeyDown={(event) => {
      if (open && event.key === 'Escape') {
        event.stopPropagation();
        closeMenu();
      }
    }}>
      <Dropdown
        autoFocus
        destroyOnHidden
        open={open}
        onOpenChange={setOpen}
        placement="bottomRight"
        trigger={['click']}
        menu={{ items, onClick: ({ key, domEvent }) => {
          if (domEvent.type === 'keydown') domEvent.preventDefault();
          closeMenu();
          if (key === 'delete') onRemove?.();
          if (key === 'download' && !(domEvent.target as Element).closest('a')) downloadLink.current?.click();
        } }}
      >
        <button ref={trigger} type="button" aria-label="更多操作" title="更多操作"
          aria-haspopup="menu" aria-expanded={open}>
          <EllipsisOutlined aria-hidden="true" />
        </button>
      </Dropdown>
    </span>
  );
}

export function StudioResults({
  results,
  taskId,
  status = '',
  onStatus,
  canPlayVideo = false,
  task,
  session,
  refresh,
  imageExecution,
  submittingCount = 0,
  submittingMedia = 'image',
  imageControlsDisabled = false,
  scope,
  onScope,
  loadingScope = false,
  loadError = false,
  onRetryLoad,
  updateProgress,
}: {
  results: TaskResult[];
  taskId?: string;
  status?: string;
  onStatus?: (value: string) => void;
  canPlayVideo?: boolean;
  task?: Task;
  session?: Session;
  refresh?: () => void;
  imageExecution?: ImageExecution;
  submittingCount?: number;
  submittingMedia?: 'image' | 'video';
  imageControlsDisabled?: boolean;
  scope?: ResultScope;
  onScope?: (scope: ResultScope) => void;
  loadingScope?: boolean;
  loadError?: boolean;
  onRetryLoad?: () => void;
  updateProgress?: (path: string) => Promise<void>;
}) {
  const [media, setMedia] = useState('all');
  const [comparing, setComparing] = useState(false);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<Artwork[]>([]);
  const [deleted, setDeleted] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState<RemovalNotice>();
  const [changing, setChanging] = useState(false);
  const [removalError, setRemovalError] = useState('');
  const compareButton = useRef<HTMLButtonElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef<'compare' | 'download'>();
  useEffect(() => {
    if (!notice) return;
    const nextExpiry = Math.min(notice.dismissAt, ...notice.items.map((item) => item.restoreUntil));
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setNotice((current) => activeNotice(current, now));
    }, Math.max(0, nextExpiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (submittingCount)
      setMedia((current) => (current === 'all' ? current : submittingMedia));
  }, [submittingCount, submittingMedia]);
  async function removeResult(id: string, label: string) {
    if (!taskId || !session || changing) return;
    setChanging(true);
    setRemovalError('');
    try {
      await changeResultVisibility(taskId, id, session.csrf_token, false);
      const now = Date.now();
      setDeleted((current) => new Set(current).add(id));
      setNotice((current) => ({
        dismissAt: now + REMOVAL_NOTICE_MS,
        items: [...(activeNotice(current, now)?.items ?? []), { id, label, restoreUntil: now + RESULT_RESTORE_MS }],
      }));
      setSelected((current) => current.filter((item) => item !== id));
    } catch (cause) {
      setRemovalError(actionError(cause));
    } finally {
      setChanging(false);
      refresh?.();
    }
  }

  async function restoreResults() {
    if (!taskId || !session || changing) return;
    const group = activeNotice(notice, Date.now());
    if (!group) return;
    setChanging(true);
    setRemovalError('');
    const outcomes = await Promise.allSettled(group.items.map(({ id }) =>
      changeResultVisibility(taskId, id, session.csrf_token, true)));
    const restored = new Set<string>();
    const finished = new Set<string>();
    const errors = new Set<string>();
    outcomes.forEach((outcome, index) => {
      const { id } = group.items[index];
      if (outcome.status === 'fulfilled') {
        restored.add(id);
        finished.add(id);
      } else {
        const { reason } = outcome;
        if (reason instanceof ApiError && reason.code === 'result_restore_expired') finished.add(id);
        errors.add(actionError(reason));
      }
    });
    if (restored.size) setDeleted((current) => new Set([...current].filter((id) => !restored.has(id))));
    const now = Date.now();
    setNotice((current) => current && activeNotice({
      ...current, items: current.items.filter(({ id }) => !finished.has(id)),
    }, now));
    if (errors.size) setRemovalError([...errors].join(' '));
    setChanging(false);
    refresh?.();
  }

  const removedCount = notice?.items.length ?? 0;
  const removalMessage = notice && (removedCount === 1
    ? `已删除「${notice.items[0].label}」` : `已删除 ${removedCount} 项`);
  const visibleResults = results.filter((result) => !deleted.has(result.version_id));
  const removalById = new Map(visibleResults.map((result) => [result.version_id, result.removal]));
  const gallery: Artwork[] = taskId
    ? visibleResults.filter((result) => !result.progress).map((result) => {
      const { purpose } = result;
      const type = result.media === 'video' ? '视频' : '图片';
      const content = purpose === 'main' || purpose === 'detail' || purpose === 'video'
        ? purposeLabel[purpose] : type;
      return {
        id: result.version_id,
        assetId: result.asset_id,
        name: result.label,
        shortName: result.display_name?.trim() || (/\.(?:png|jpe?g|webp|avif|gif|mp4|mov|webm)$/i.test(result.label)
          ? [
              task?.products.find(({ id }) => id === result.product_id)?.name || result.product_name || result.sku,
              content,
            ].filter(Boolean).join(' · ')
          : undefined),
        media: result.media,
        status: result.status,
        submitter: result.submitter_name,
        duration: result.duration,
        version: result.version,
        fileVersion: result.file_version,
        src:
          result.previewable && result.file_version
            ? resultPreview(taskId, result.version_id, result.file_version, result.version, result.media === 'image')
            : undefined,
        download:
          result.downloadable && result.media === 'image' && result.file_version
            ? resultDownload(taskId, result.version_id, result.file_version, result.version)
            : undefined,
      };
    })
    : examples;
  const visible = gallery.filter(
    (item) => (media === 'all' || media === item.media) && (!status || status === item.status),
  );
  const persistedSlots: ImageSlot[] = visibleResults.flatMap((result) => result.progress ? [{
    id: result.version_id,
    index: result.progress.index,
    media: result.media,
    submitter: result.submitter_name,
    progress: {
      executionId: result.execution_id,
      status: result.status,
      error: result.progress.error ?? null,
      result_size: result.progress.result_size,
      canCancel: result.progress.can_cancel,
      canRetry: result.progress.can_retry,
    },
  }] : []);
  const persistedById = new Map(persistedSlots.map((slot) => [slot.id, slot]));
  const localRuns = imageExecution?.runs ?? Object.fromEntries(
    Object.entries(imageExecution?.jobs ?? {}).map(([owner, job]) => [owner, [job]]),
  );
  const localSlots = Object.entries(localRuns).flatMap(([owner, runs]) =>
    runs.flatMap((job) => job.outputs.flatMap((output, index) => output.deleted || deleted.has(output.id) ? [] : [{
      id: output.id, index, media: job.media ?? 'image', work: { owner, job, output },
      submitter: scope ? session?.email : undefined,
    }])),
  );
  const localIds = new Set(localSlots.map((slot) => slot.id));
  const slots: ImageSlot[] = [
    ...Array.from({ length: submittingCount }, (_, index) => ({
      id: `submitting:${index}`,
      index,
      media: submittingMedia,
    })),
    ...localSlots.map((slot) => persistedById.get(slot.id) ?? slot),
    ...persistedSlots.filter((slot) => !localIds.has(slot.id)),
  ];
  const galleryIds = new Set(gallery.map((item) => item.id));
  const remaining = new Map(visible.map((item) => [item.id, item]));
  const cards: { id: string; item?: Artwork; slot?: ImageSlot }[] = [];
  for (const slot of slots) {
    if (media !== 'all' && media !== slot.media) continue;
    const item = remaining.get(slot.id);
    if (item) {
      cards.push({ id: slot.id, item });
      remaining.delete(slot.id);
    } else if (!galleryIds.has(slot.id) && (
      !status || status === (slot.progress?.status ?? slot.work?.output.status)
    )) {
      cards.push({ id: slot.id, slot });
    }
  }
  for (const item of remaining.values()) cards.push({ id: item.id, item });
  const comparable = new Map(visible.filter((item) =>
    item.src && (item.media === 'image' || (item.media === 'video' && canPlayVideo)),
  ).map((item) => [item.id, item]));
  const picked = selected.flatMap((id) => comparable.get(id) ?? []);
  const selectionFilter = `${scope}:${status}:${media}`;
  const showBatchDownload = Boolean(taskId && session?.permissions.includes('download'));
  const batch = useBatchDownload(showBatchDownload && !loadingScope ? cards.flatMap(({ item }) =>
    item?.download && item.fileVersion && item.version ? [{
      version_id: item.id, file_version: item.fileVersion, source_version: item.version,
      name: item.shortName ?? item.name, url: item.download,
    }] : [],
  ) : [], taskId, session?.csrf_token, selectionFilter);
  const selecting = comparing || batch.active;
  useEffect(() => {
    setComparing(false);
    setComparisonOpen(false);
    setSelected([]);
  }, [taskId, selectionFilter]);

  useEffect(() => {
    if (picked.length < 2) setComparisonOpen(false);
  }, [picked.length]);

  useEffect(() => {
    if (selecting || !restoreFocus.current) return;
    const trigger = restoreFocus.current === 'compare' ? compareButton : downloadButton;
    restoreFocus.current = undefined;
    trigger.current?.focus({ preventScroll: true });
  }, [selecting]);

  function cancelSelection() {
    resetSelection();
    restoreFocus.current = comparing ? 'compare' : 'download';
  }

  function resetSelection() {
    restoreFocus.current = undefined;
    setComparing(false);
    setComparisonOpen(false);
    setSelected([]);
    batch.clearSelection();
  }

  function changeScope(next: ResultScope) {
    resetSelection();
    setPreview([]);
    onStatus?.('');
    onScope?.(next);
  }

  const filteredEmpty = (gallery.length > 0 || slots.length > 0) && (media !== 'all' || Boolean(status));
  const versionCount = new Map<string, number>();
  for (const { assetId } of gallery) {
    if (assetId) versionCount.set(assetId, (versionCount.get(assetId) ?? 0) + 1);
  }
  const focusedItem = preview.length === 1 ? preview[0] : undefined;
  const singleImage = preview.length === 1 && preview[0].media === 'image' ? preview[0] : undefined;
  const detail = singleImage?.assetId
    ? results.find((item) => item.version_id === singleImage.id)
    : undefined;
  const removal = focusedItem && removalById.get(focusedItem.id);
  const protection = removal === 'under_review' || removal === 'adopted' ? protectionLabels[removal] : undefined;
  return (
    <section id="studio-results" className="studio-results work-scroll-panel" aria-label="创作结果"
      data-selecting={selecting || undefined}
      onKeyDown={(event) => {
        if (selecting && !comparisonOpen && !preview.length && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          cancelSelection();
        }
      }}>
      <header>
        <h2>
          创作结果 <SafetyOutlined aria-hidden="true" />
        </h2>
        <div className="studio-tabs" aria-label="结果媒体类型">
          {Object.entries({ all: '全部', image: '图片', video: '视频' }).map(([key, label]) => (
            <button key={key} aria-pressed={media === key} onClick={() => {
              if (media !== key) resetSelection();
              setMedia(key);
            }}>
              {label} {media === key && <small>{cards.length}</small>}
            </button>
          ))}
        </div>
        <div className="studio-result-filters">
          {onScope && (
            <select
              aria-label="结果范围"
              className="studio-scope-filter"
              value={scope}
              onChange={(event) => changeScope(event.target.value === 'team' ? 'team' : 'mine')}
            >
              <option value="mine">我的提交</option>
              <option value="team">本任务全部结果</option>
            </select>
          )}
          {onStatus && (
            <select
              aria-label="审核状态"
              className="studio-status-filter"
              value={status}
              onChange={(event) => {
                resetSelection();
                onStatus(event.target.value);
              }}
            >
              <option value="">全部状态</option>
              {Array.from(new Set([
                taskId ? 'pending_review' : 'needs_review',
                'candidate',
                'approved',
                'rejected',
                ...visibleResults.map((item) => item.status),
                ...localSlots.map((slot) => slot.work.output.status),
                ...(status ? [status] : []),
              ])).map((id) => (
                <option key={id} value={id}>{statusLabel[id] ?? id}</option>
              ))}
            </select>
          )}
          <StudioResultActions
            canCompare={!loadingScope && comparable.size >= 2}
            comparing={comparing}
            compared={picked.length}
            showDownload={showBatchDownload}
            batch={batch}
            onCompare={() => comparing ? setComparisonOpen(true) : setComparing(true)}
            onCancel={cancelSelection}
            onDownload={() => {
              if (!batch.active) {
                batch.start();
                return;
              }
              restoreFocus.current = 'download';
              void batch.download();
            }}
            compareButton={compareButton}
            downloadButton={downloadButton}
          />
        </div>
      </header>
      {loadError && cards.length > 0 && (
        <p role="alert">
          创作结果加载失败 {onRetryLoad && <button type="button" onClick={onRetryLoad}>重试</button>}
        </p>
      )}
      {cards.length > 0 && <div className="studio-result-grid work-scroll-content">
        {cards.map(({ id, item, slot }) => {
          const download = session && taskId && !loadingScope ? item?.download : undefined;
          const compareIndex = picked.findIndex((choice) => choice.id === id);
          const selectable = comparing ? !loadingScope && comparable.has(id) : batch.active && Boolean(download);
          const isSelected = comparing ? compareIndex >= 0 : batch.active && batch.isSelected(id);
          const selectionDisabled = comparing ? !isSelected && picked.length >= 2 : batch.busy || batch.isUnavailable(id);
          const removable = Boolean(session && taskId && removalById.get(id) === 'allowed');
          const openPreview = item && ((event: React.MouseEvent<HTMLButtonElement>) => {
            event.currentTarget.focus({ preventScroll: true });
            setPreview([item]);
          });
          return (
          <article
            key={id}
            className="studio-result-card media-tile"
            data-asset-id={item?.assetId}
            data-version-id={item?.assetId ? item.id : undefined}
            data-selected={isSelected || undefined}
          >
            {slot && (
              <StudioImagePlaceholder
                slot={slot}
                update={slot.progress ? updateProgress : imageExecution?.update}
                disabled={imageControlsDisabled}
              />
            )}
            {item && (
              <>
                {selecting ? (
                  selectable ? (
                    <button type="button" className="studio-preview studio-select-result"
                      aria-label={`选择 ${item.shortName ?? item.name}`} aria-pressed={isSelected} disabled={selectionDisabled}
                      onClick={() => comparing
                        ? setSelected(isSelected ? picked.filter((choice) => choice.id !== id).map((choice) => choice.id)
                          : [...picked.map((choice) => choice.id), id])
                        : batch.toggle(id)}>
                      <Preview item={item} />
                      <span className="studio-selection-mark" aria-hidden="true">
                        {isSelected && (comparing ? comparisonSlots[compareIndex] : <CheckOutlined />)}
                      </span>
                    </button>
                  ) : <div className="studio-preview"><Preview item={item} /></div>
                ) : <button
                  type="button"
                  className="studio-preview"
                  aria-label={`查看 ${item.name}`}
                  aria-haspopup="dialog"
                  onClick={openPreview}
                >
                  <Preview item={item} />
                </button>}
                {item.media === 'video' && (
                  <span className="studio-result-video">
                    <PlayCircleOutlined aria-hidden="true" />
                    {item.duration != null && `${Math.floor(item.duration / 60)}:${String(Math.floor(item.duration % 60)).padStart(2, '0')}`}
                  </span>
                )}
                <div className="studio-result-caption">
                  <b title={item.name}>{item.shortName ?? item.name}</b>
                  {item.version && item.assetId && (versionCount.get(item.assetId) ?? 0) > 1 && (
                    <span className="studio-result-version">V{item.version}</span>
                  )}
                  <span className="studio-result-status" data-status={item.status}>
                    {item.status === 'example' ? '原型示例' : (statusLabel[item.status] ?? item.status)}
                  </span>
                </div>
              </>
            )}
            {!selecting && (openPreview || download || removable) && (
              <div className="studio-result-actions media-tile-actions">
                {openPreview && (
                  <Tooltip title="预览" trigger={['hover', 'focus']}>
                    <button type="button" aria-label="预览" aria-haspopup="dialog" onClick={openPreview}>
                      <EyeOutlined aria-hidden="true" />
                    </button>
                  </Tooltip>
                )}
                {(download || removable) && (
                  <ResultMenu download={download} disabled={changing || loadingScope}
                    onRemove={removable ? () => {
                      const mediaLabel = slot?.media === 'video' ? '视频' : '图片';
                      const label = item?.shortName ?? item?.name ?? `${mediaLabel} ${(slot?.index ?? 0) + 1}`;
                      void removeResult(id, label);
                    } : undefined}
                  />
                )}
              </div>
            )}
          </article>
          );
        })}
      </div>}
      {cards.length === 0 && (loadingScope ? (
        <div className="studio-result-grid work-scroll-content" role="status" aria-label="正在读取创作结果">
          {[0, 1, 2, 3].map((index) => <div key={index} className="studio-result-skeleton" aria-hidden="true" />)}
        </div>
      ) : (
        <div className="studio-empty work-scroll-content">
          <InboxOutlined className="studio-empty-icon" aria-hidden="true" />
          {loadError ? (
            <>
              <h3 role="alert">创作结果加载失败</h3>
              {onRetryLoad && <button type="button" onClick={onRetryLoad}>重试</button>}
            </>
          ) : (
            <>
              <h3>{filteredEmpty ? '没有匹配的结果' : '暂无创作结果'}</h3>
              {filteredEmpty ? (
                <button type="button" onClick={() => {
                  resetSelection();
                  setMedia('all');
                  onStatus?.('');
                }}>清除筛选</button>
              ) : scope === 'mine' && onScope ? (
                <button type="button" onClick={() => changeScope('team')}>查看本任务全部结果</button>
              ) : null}
            </>
          )}
        </div>
      ))}
      {(notice || removalError || batch.feedback) && (
        <div className="studio-result-notices">
          {batch.feedback && (
            <div className={`studio-result-notice${batch.feedback.error ? ' studio-result-notice-error' : ''}`}>
              {!batch.feedback.error && <CheckCircleFilled className="studio-result-notice-icon" aria-hidden="true" />}
              <span role={batch.feedback.error ? 'alert' : 'status'}>{batch.feedback.message}</span>
              <button type="button" onClick={batch.dismissFeedback} aria-label="关闭下载提示">关闭</button>
            </div>
          )}
          {removalError && (
            <div className="studio-result-notice studio-result-notice-error">
              <span role="alert">{removalError}</span>
              <button type="button" onClick={() => setRemovalError('')}>关闭</button>
            </div>
          )}
          {notice && (
            <div className="studio-result-notice studio-result-notice-success">
              <CheckCircleFilled className="studio-result-notice-icon" aria-hidden="true" />
              <span className="studio-result-notice-message" role="status" title={removalMessage}>
                {removalMessage}
              </span>
              <button type="button" disabled={changing} onClick={() => void restoreResults()}>
                {removedCount === 1 ? '撤销' : '撤销全部'}
              </button>
            </div>
          )}
        </div>
      )}
      {detail && task && session && refresh ? (
        <AssetDetailDrawer
          key={detail.version_id}
          item={detail}
          task={task}
          session={session}
          refresh={refresh}
          onClose={() => setPreview([])}
          showVersionTools
          resultInfo={{ download: singleImage?.download, submitter: singleImage?.submitter, protection }}
        />
      ) : focusedItem ? (
        <Modal title={focusedItem.name} onClose={() => setPreview([])} className="studio-media-dialog" dismissOnBackdrop>
          <div className="studio-media-preview">
            {focusedItem.media === 'video' && focusedItem.src && canPlayVideo ? (
              <video src={focusedItem.src} preload="none" controls aria-label={focusedItem.name} />
            ) : focusedItem.media === 'image' ? (
              <CardPreviewImage src={focusedItem.src} alt={focusedItem.name} />
            ) : <Preview item={focusedItem} />}
          </div>
          <div className="studio-media-meta">
            {focusedItem.submitter && <span>{focusedItem.submitter}</span>}
            {focusedItem.version && <span>V{focusedItem.version}</span>}
            {protection && <span>{protection}</span>}
            {focusedItem.download && (
              <a className="studio-media-download" href={focusedItem.download} download>
                <DownloadOutlined aria-hidden="true" /> 下载原图
              </a>
            )}
          </div>
        </Modal>
      ) : comparisonOpen && !loadingScope && picked.length === 2 && (
        <StudioResultComparison items={picked} onClose={() => setComparisonOpen(false)}
          renderActions={(id) => {
            const item = comparable.get(id);
            return task && session && refresh && item?.assetId && item.media === 'image'
              ? <VersionActions id={id} task={task} session={session} refresh={refresh}
                  showMediaContext={false} comparisonLayout /> : null;
          }}
        />
      )}
    </section>
  );
}
