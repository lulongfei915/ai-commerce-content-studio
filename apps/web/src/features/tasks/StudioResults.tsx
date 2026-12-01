import { useEffect, useState } from 'react';
import {
  CheckOutlined,
  PictureOutlined,
  SafetyOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { resultPreview, type ResultScope, type TaskResult } from '../creation/results';
import { statusLabel } from '../canvas/status';
import type { ImageExecution } from '../creation/useImageExecution';
import { AssetDetailDrawer } from './AssetDetailDrawer';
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
  type: string;
  media: string;
  status: string;
  src?: string;
  version?: number | null;
  assetId?: string;
  style?: string;
  caption?: string;
  submitter?: string | null;
};
const examples: Artwork[] = [
  {
    id: 'minimal',
    name: '轻行系列 · 氛围主图',
    type: '商品主图',
    style: 'minimal',
    src: white,
    caption: '轻一点，自在一点',
  },
  {
    id: 'editorial',
    name: '城市轻行 · 创意主图',
    type: '商品主图',
    style: 'editorial',
    src: studio,
    caption: 'MOVE\nYOUR\nEVERYDAY.',
  },
  {
    id: 'detail',
    name: '细节之美 · 鞋面特写',
    type: '详情素材',
    style: 'detail',
    src: white,
    caption: '好看，也经得起细看。',
  },
  {
    id: 'square',
    name: '轻行系列 · 商品全貌',
    type: '详情素材',
    style: 'square',
    src: studio,
    caption: 'A CLOSER LOOK / 02',
  },
].map((item) => ({ ...item, media: 'image', status: 'example' }));

function Preview({ item }: { item: Artwork }) {
  return (
    <span className={`studio-art ${item.style ?? ''}`}>
      {item.src && item.media === 'image' ? (
        <img alt={item.name} src={item.src} />
      ) : item.media === 'video' ? (
        <VideoCameraOutlined />
      ) : (
        <PictureOutlined />
      )}
      {item.caption && <strong>{item.caption}</strong>}
      {item.style === 'minimal' && <small>THE EVERYDAY COLLECTION</small>}
      {item.style === 'editorial' && <small>LESS NOISE. MORE YOU.</small>}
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
  updateProgress?: (path: string) => Promise<void>;
}) {
  const [media, setMedia] = useState('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<Artwork[]>([]);
  useEffect(() => {
    if (submittingCount)
      setMedia((current) => (current === 'all' ? current : submittingMedia));
  }, [submittingCount, submittingMedia]);
  const gallery: Artwork[] = taskId
    ? results.filter((result) => !result.progress).map((result) => {
      const { purpose } = result;
      const type = result.media === 'video' ? '视频' : '图片';
      const content = purpose === 'main' || purpose === 'detail' || purpose === 'video'
        ? purposeLabel[purpose] : type;
      return {
        id: result.version_id,
        assetId: result.asset_id,
        name: result.label,
        shortName: /\.(?:png|jpe?g|webp|avif|gif|mp4|mov|webm)$/i.test(result.label)
          ? [
              task?.products.find(({ id }) => id === result.product_id)?.name || result.sku,
              content,
            ].filter(Boolean).join(' · ')
          : undefined,
        type,
        media: result.media,
        status: result.status,
        submitter: result.submitter_name,
        version: result.version,
        src:
          result.previewable && result.file_version
            ? resultPreview(taskId, result.version_id, result.file_version, result.version)
            : undefined,
      };
    })
    : examples;
  const visible = gallery.filter(
    (item) => (media === 'all' || media === item.media) && (!status || status === item.status),
  );
  const persistedSlots: ImageSlot[] = results.flatMap((result) => result.progress ? [{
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
  const localSlots = Object.entries(imageExecution?.jobs ?? {}).flatMap(([owner, job]) =>
    job.outputs.map((output, index) => ({
      id: output.id, index, media: job.media ?? 'image', work: { owner, job, output },
      submitter: scope ? session?.email : undefined,
    })),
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
  const picked = gallery.filter((item) => selected.includes(item.id));
  const singleImage = preview.length === 1 && preview[0].media === 'image' ? preview[0] : undefined;
  const detail = singleImage?.assetId
    ? results.find((item) => item.version_id === singleImage.id)
    : undefined;
  return (
    <section id="studio-results" className="studio-results" aria-label="创作结果">
      <header>
        <h2>
          创作结果 <SafetyOutlined />
        </h2>
        <div className="studio-tabs" aria-label="结果媒体类型">
          {Object.entries({ all: '全部', image: '图片', video: '视频' }).map(([key, label]) => (
            <button key={key} aria-pressed={media === key} onClick={() => setMedia(key)}>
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
              onChange={(event) => {
                setSelected([]);
                setPreview([]);
                onStatus?.('');
                onScope(event.target.value === 'team' ? 'team' : 'mine');
              }}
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
              onChange={(event) => onStatus(event.target.value)}
            >
              <option value="">全部状态</option>
              {Array.from(new Set([
                taskId ? 'pending_review' : 'needs_review',
                'candidate',
                'approved',
                'rejected',
                ...results.map((item) => item.status),
                ...localSlots.map((slot) => slot.work.output.status),
                ...(status ? [status] : []),
              ])).map((id) => (
                <option key={id} value={id}>{statusLabel[id] ?? id}</option>
              ))}
            </select>
          )}
        </div>
      </header>
      <div className="studio-result-grid">
        {cards.map(({ id, item, slot }) => (
          <article
            key={id}
            className="studio-result-card"
            data-asset-id={item?.assetId}
            data-version-id={item?.assetId ? item.id : undefined}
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
                <button
                  type="button"
                  className="studio-preview"
                  aria-label={`查看 ${item.name}`}
                  aria-haspopup="dialog"
                  onClick={() => setPreview([item])}
                >
                  <Preview item={item} />
                </button>
                <span className="studio-type">
                  {item.media === 'video' ? <VideoCameraOutlined /> : <PictureOutlined />}{' '}
                  {item.type}
                </span>
                <button
                  className="studio-check"
                  aria-label={`选择 ${item.name}`}
                  aria-pressed={selected.includes(item.id)}
                  disabled={!selected.includes(item.id) && picked.length >= 2}
                  onClick={() =>
                    setSelected(
                      selected.includes(item.id)
                        ? selected.filter((id) => id !== item.id)
                        : [...selected, item.id],
                    )
                  }
                >
                  {selected.includes(item.id) && <CheckOutlined />}
                </button>
                <footer>
                  <b title={item.name}>{item.shortName ?? item.name}</b>
                  {item.submitter && <small className="studio-result-submitter" title={item.submitter}>{item.submitter}</small>}
                  <div>
                    <span>
                      {item.status === 'example'
                        ? '原型示例'
                        : (statusLabel[item.status] ?? item.status)}
                    </span>
                    {item.version && <small>V{item.version}</small>}
                  </div>
                </footer>
              </>
            )}
          </article>
        ))}
      </div>
      {!cards.length && <p className="studio-empty">{loadingScope ? '正在读取创作结果…' : '暂无符合条件的结果'}</p>}
      {!!picked.length && (
        <div className="work-actions">
          已选 {picked.length} 份{' '}
          <button disabled={picked.length !== 2} onClick={() => setPreview(picked)}>
            并排对比
          </button>
          <button onClick={() => setSelected([])}>取消选择</button>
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
          showOriginalName={Boolean(singleImage?.shortName)}
        />
      ) : !!preview.length && (
        <Modal
          title={preview.length === 1 ? preview[0].name : '并排对比'}
          onClose={() => setPreview([])}
        >
          <div className="studio-comparison">
            {preview.map((item) => (
              <figure key={item.id}>
                {item.media === 'video' && item.src && canPlayVideo ? (
                  <video src={item.src} preload="none" controls aria-label={item.name} />
                ) : (
                  <Preview item={item} />
                )}
                <figcaption>
                  {item.name} ·{' '}
                  {item.status === 'example'
                    ? '原型示例'
                    : `${statusLabel[item.status] ?? item.status} · V${item.version}`}
                </figcaption>
                {task && session && refresh && item.assetId && item.media === 'image' && (
                  <VersionActions
                    key={item.id}
                    id={item.id}
                    task={task}
                    session={session}
                    refresh={refresh}
                  />
                )}
              </figure>
            ))}
          </div>
        </Modal>
      )}
    </section>
  );
}
