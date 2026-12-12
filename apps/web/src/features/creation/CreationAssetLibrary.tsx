import { ClockCircleOutlined, InboxOutlined, UploadOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';
import { apiFetch, apiPrefix } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { purposeLabel, type Purpose } from '../tasks/api';
import type { Reference } from './api';
import { ReferenceThumbnail } from './ReferenceThumbnail';
import { getQuickHistory, resultPreview } from './results';
import './creation-asset-library.css';

type Section = 'history' | 'uploads';
type Media = 'image' | 'video';
type Filter = 'all' | Media;
type Asset = {
  fileId: string;
  name: string;
  filename?: string;
  details?: string;
  media: Media;
  thumbnail: string;
  preview: string;
  source: Pick<Reference, 'source_id' | 'source_version' | 'file_version'> & { kind: 'result' | 'upload' };
};
type AssetLibraryProps = {
  taskId: string;
  productId: string;
  sku: string;
  canvasId?: string;
  video: boolean;
  references?: Reference[];
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onAdd: (asset: Asset) => void;
};

async function loadAssets(
  section: Section, taskId: string, productId: string, canvasId: string | undefined,
  video: boolean, signal: AbortSignal,
): Promise<Asset[]> {
  if (section === 'history') {
    const results = await getQuickHistory(taskId, productId, signal, canvasId);
    return results.flatMap((item, index) => {
      if (!item.previewable || !item.file_id || !item.file_version) return [];
      const thumbnail = resultPreview(taskId, item.version_id, item.file_version, item.version);
      return [{
        fileId: item.file_id,
        name: item.display_name || (/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\.\w+$/i.test(item.label)
          ? (purposeLabel[item.purpose as Purpose] || '生成图片') + ' · 作品 ' + (index + 1) : item.label),
        filename: item.label,
        details: item.width && item.height ? item.width + ' × ' + item.height : undefined,
        media: item.media,
        thumbnail,
        preview: `${thumbnail}&detailed=true`,
        source: { kind: 'result', source_id: item.version_id, source_version: item.version, file_version: item.file_version },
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
      fileId: item.id,
      name: item.filename,
      details: item.width && item.height ? item.width + ' × ' + item.height : undefined,
      media: item.content_type === 'video/mp4' ? 'video' : 'image',
      thumbnail,
      preview: `${thumbnail}?detailed=true`,
      source: { kind: 'upload', source_id: item.id, source_version: item.version, file_version: item.version },
    };
  });
}

export function CreationAssetLibrary({
  taskId, productId, sku, canvasId, video, references, busy, error, onClose, onAdd,
}: AssetLibraryProps) {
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

function AssetBrowser({ section, taskId, productId, sku, canvasId, video, references = [], busy, error, onAdd }:
  Omit<AssetLibraryProps, 'onClose'> & { section: Section }) {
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
  const active = visible?.find((asset) => asset.source.source_id === selected) ?? visible?.[0];
  const added = new Set(references.map((ref) => ref.file_id));
  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: '全部' }, { key: 'image', label: '图片' },
    ...(section === 'uploads' && video ? [{ key: 'video' as const, label: '视频' }] : []),
  ];
  return (
    <section className="creation-asset-browser" aria-label={section === 'history' ? '历史生成' : '我上传的'}>
      <div className="creation-asset-toolbar">
        <strong>{section === 'history' ? `本任务 · ${sku}` : '我的上传'}</strong>
        {section === 'uploads' && video ? <div className="creation-asset-filters" role="group" aria-label="素材类型">
          {filters.map(({ key, label }) => (
            <button key={key} type="button" disabled={busy} aria-pressed={filter === key}
              onClick={() => setFilter(key)}>
              {label}{assets && <small>{assets.filter((item) => key === 'all' || item.media === key).length}</small>}
            </button>
          ))}
        </div> : assets && <small className="creation-asset-count">{assets.length} 张图片</small>}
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
                <li key={asset.source.source_id}>
                  <button type="button" disabled={busy} aria-pressed={asset === active}
                    onClick={() => setSelected(asset.source.source_id)} title={asset.name}>
                    <ReferenceThumbnail src={asset.thumbnail} video={asset.media === 'video'} />
                    <span>{asset.name}</span>
                  </button>
                </li>
              ))}
            </ul>
            {active && <aside className="creation-asset-preview" aria-label="素材预览">
              <div className="creation-asset-media">
                {unavailable === active.source.source_id ? <p>预览不可用</p> : active.media === 'video'
                  ? <video key={active.source.source_id} src={active.preview} controls playsInline preload="metadata"
                    aria-label={active.name} onError={() => setUnavailable(active.source.source_id)} />
                  : <img src={active.preview} alt={active.name} onError={() => setUnavailable(active.source.source_id)} />}
              </div>
              <div className="creation-asset-meta" title={active.filename || active.name}>
                <strong>{active.name}</strong>
                {active.details && <small>{active.details}</small>}
              </div>
              <button type="button" className="creation-asset-add" disabled={busy || added.has(active.fileId)}
                onClick={() => onAdd(active)}>
                {added.has(active.fileId) ? '已添加' : '添加为参考'}
              </button>
            </aside>}
          </div>
        )}
    </section>
  );
}
