import { ClockCircleOutlined, InboxOutlined, UploadOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { apiFetch, apiPrefix } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { draftWrite, type Draft, type Reference } from './api';
import { ReferenceThumbnail } from './ReferenceThumbnail';
import { getQuickHistory, resultPreview } from './results';
import './creation-asset-library.css';

type Section = 'history' | 'uploads';
type Media = 'image' | 'video';
type Filter = 'all' | Media;
type Asset = {
  id: string;
  fileId: string;
  name: string;
  media: Media;
  version: number;
  fileVersion: number;
  thumbnail: string;
  preview: string;
  kind: 'result' | 'upload';
};

async function loadAssets(
  section: Section, taskId: string, productId: string, canvasId: string | undefined,
  video: boolean, signal: AbortSignal,
): Promise<Asset[]> {
  if (section === 'history') {
    const results = await getQuickHistory(taskId, productId, signal, canvasId);
    return results.flatMap((item) => {
      if (!item.previewable || !item.file_id || !item.file_version) return [];
      const thumbnail = resultPreview(taskId, item.version_id, item.file_version, item.version);
      return [{
        id: item.version_id,
        fileId: item.file_id,
        name: item.display_name || item.label,
        media: item.media,
        version: item.version,
        fileVersion: item.file_version,
        thumbnail,
        preview: `${thumbnail}&detailed=true`,
        kind: 'result',
      }];
    });
  }
  const path = '/files/uploads';
  const uploads = await apiFetch<components['schemas']['MediaFile'][]>(
    video ? `${path}?include_video=true` : path, { signal },
  );
  return uploads.map((item) => {
    const thumbnail = `${apiPrefix}${path}/${encodeURIComponent(item.id)}/preview`;
    return {
      id: item.id,
      fileId: item.id,
      name: item.filename,
      media: item.content_type === 'video/mp4' ? 'video' : 'image',
      version: item.version,
      fileVersion: item.version,
      thumbnail,
      preview: `${thumbnail}?detailed=true`,
      kind: 'upload',
    };
  });
}

export function CreationAssetLibrary({
  taskId, productId, sku, canvasId, video, references, busy, error, onClose, onAdd,
}: {
  taskId: string;
  productId: string;
  sku: string;
  canvasId?: string;
  video: boolean;
  references: Reference[];
  busy: boolean;
  error?: string;
  onClose: () => void;
  onAdd: (operation: (draft: Draft, token: string) => Promise<Draft>) => void;
}) {
  const [section, setSection] = useState<Section>('history');
  return (
    <Modal title="资产库" className="creation-asset-library" viewport busy={busy} onClose={onClose}>
      <div className="creation-asset-body">
        <nav aria-label="资产来源" className="creation-asset-sources">
          <button type="button" aria-pressed={section === 'history'} disabled={busy}
            data-initial-focus onClick={() => setSection('history')}>
            <ClockCircleOutlined aria-hidden="true" /> 历史生成
          </button>
          <button type="button" aria-pressed={section === 'uploads'} disabled={busy}
            onClick={() => setSection('uploads')}>
            <UploadOutlined aria-hidden="true" /> 我上传的
          </button>
        </nav>
        <AssetBrowser key={`${taskId}:${productId}:${canvasId ?? ''}:${section}:${video}`}
          {...{ section, taskId, productId, sku, canvasId, video, references, busy, error, onAdd }} />
      </div>
    </Modal>
  );
}

function AssetBrowser({ section, taskId, productId, sku, canvasId, video, references, busy, error, onAdd }: {
  section: Section;
  taskId: string;
  productId: string;
  sku: string;
  canvasId?: string;
  video: boolean;
  references: Reference[];
  busy: boolean;
  error?: string;
  onAdd: (operation: (draft: Draft, token: string) => Promise<Draft>) => void;
}) {
  const [assets, setAssets] = useState<Asset[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<string>();
  const [unavailable, setUnavailable] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    void loadAssets(section, taskId, productId, canvasId, video, controller.signal)
      .then((items) => { if (!controller.signal.aborted) setAssets(items); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [section, taskId, productId, canvasId, video, retry]);
  const visible = assets?.filter((asset) => filter === 'all' || asset.media === filter);
  const active = visible?.find((asset) => asset.id === selected);
  const added = new Set(references.map((ref) => ref.file_id));
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: '全部' }, { key: 'image', label: '图片' },
    ...(section === 'uploads' && video ? [{ key: 'video' as const, label: '视频' }] : []),
  ];
  return (
    <section className="creation-asset-browser" aria-label={section === 'history' ? '历史生成' : '我上传的'}>
      <div className="creation-asset-toolbar">
        <strong>{section === 'history' ? `本任务 · ${sku}` : '我的上传'}</strong>
        <div className="creation-asset-filters" role="group" aria-label="素材类型">
          {filters.map(({ key, label }) => (
            <button key={key} type="button" disabled={busy} aria-pressed={filter === key}
              onClick={() => setFilter(key)}>
              {label}{assets && <small>{assets.filter((item) => key === 'all' || item.media === key).length}</small>}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="work-error creation-asset-error">{error}</p>}
      {failed ? <div role="alert" className="creation-asset-empty">
        素材加载失败
        <button type="button" onClick={() => { setFailed(false); setRetry((value) => value + 1); }}>重试</button>
      </div> : !visible ? <p role="status" className="creation-asset-empty">正在读取素材…</p>
        : !visible.length ? <div role="status" className="creation-asset-empty">
          <InboxOutlined aria-hidden="true" />
          {section === 'history' ? '暂无历史记录' : '暂无可引用的上传素材'}
        </div> : (
          <div className="creation-asset-content" data-preview={active ? true : undefined}>
            <ul className="creation-asset-grid" aria-label={section === 'history' ? '历史生成' : '我上传的'}>
              {visible.map((asset) => (
                <li key={asset.id}>
                  <button type="button" disabled={busy} aria-pressed={asset.id === selected}
                    onClick={() => setSelected(asset.id)} title={asset.name}>
                    <ReferenceThumbnail src={asset.thumbnail} video={asset.media === 'video'} />
                    <span>{asset.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            {active && <aside className="creation-asset-preview" aria-label="素材预览">
              <div className="creation-asset-media">
                {unavailable === active.id ? <p>预览不可用</p> : active.media === 'video'
                  ? <video key={active.id} src={active.preview} controls playsInline preload="metadata"
                    aria-label={active.name} onError={() => setUnavailable(active.id)} />
                  : <img src={active.preview} alt={active.name} onError={() => setUnavailable(active.id)} />}
              </div>
              <strong>{active.name}</strong>
              <button type="button" className="creation-asset-add" disabled={busy || added.has(active.fileId)}
                onClick={() => onAdd((draft, token) => draftWrite(draft, token, '/references', {
                  kind: active.kind, source_id: active.id,
                  source_version: active.version, file_version: active.fileVersion,
                }))}>
                {added.has(active.fileId) ? '已添加' : '添加为参考'}
              </button>
            </aside>}
          </div>
        )}
    </section>
  );
}
