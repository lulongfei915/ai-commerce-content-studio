import { useEffect, useState } from 'react';
import { CheckOutlined, LinkOutlined, PictureOutlined, SearchOutlined, VideoCameraOutlined } from '@ant-design/icons';

import { statusLabel } from '../canvas/status';
import { purposeLabel, type Purpose, type Task } from '../tasks/api';
import type { Reference } from './api';
import { ReferenceThumbnail } from './ReferenceThumbnail';
import { getTaskResults, resultPreview, type TaskResult } from './results';
import './task-result-picker.css';

const generatedFilename = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\.[^.]+)?$/i;

function previewUrl(taskId: string, item: TaskResult) {
  return item.previewable && item.file_version
    ? resultPreview(taskId, item.version_id, item.file_version, item.version) : undefined;
}

export function TaskResultPicker({
  task, productId, draftId, allowVideo, canPlayVideo, references, onReference, busy = false, error,
}: {
  task: Task;
  productId: string;
  draftId: string;
  allowVideo: boolean;
  canPlayVideo: boolean;
  references: Reference[];
  onReference: (result: TaskResult) => void;
  busy?: boolean;
  error?: string;
}) {
  const [items, setItems] = useState<TaskResult[] | null>();
  const [retry, setRetry] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>();
  const [failedSrc, setFailedSrc] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    void getTaskResults(task.id, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setItems(null);
      });
    return () => controller.abort();
  }, [task.id, retry]);

  const products = new Map(task.products.map((product) => [product.id, product]));
  const needle = query.trim().toLowerCase();
  const targetSku = products.get(productId)?.sku;
  const referencedVersions = new Set(references.filter((ref) => ref.kind === 'result').map((ref) => ref.source_id));
  const referencedFiles = new Set(references.map((ref) => ref.file_id));

  const rows = (items ?? []).filter((item) => showAll || item.product_id === productId).map((item) => {
    const product = products.get(item.product_id);
    const sku = product?.sku || item.sku;
    const productName = product?.name || item.product_name;
    const media = item.media === 'video' ? '视频' : '图片';
    const purpose = purposeLabel[item.purpose as Purpose] ?? media;
    const descriptiveTitle = [productName || sku, purpose].filter(Boolean).join(' · ');
    const title = [item.display_name?.trim(), item.label].find((name) => name && !generatedFilename.test(name))
      ?? descriptiveTitle;
    const added = referencedVersions.has(item.version_id) || Boolean(item.file_id && referencedFiles.has(item.file_id));
    let blocked = '';
    if (added) blocked = '此作品已在当前项的参考素材中';
    else if (item.product_id !== productId) blocked = '仅可引用当前商品的作品';
    else if (item.creation_id === draftId) blocked = '不能引用此项自身的作品';
    else if (item.media === 'video' && !allowVideo) blocked = '图片项仅支持引用图片';
    else if (!item.referenceable || !item.file_version) {
      blocked = ['candidate', 'pending_review'].includes(item.status) ? '作品批准后可引用' : '此作品当前不可引用';
    }
    return { item, title, sku, media, productName, purpose, added, blocked, src: previewUrl(task.id, item) };
  }).filter(({ item, title, sku, productName, purpose }) =>
    !needle || [title, item.label, sku, productName, purpose].some((text) => text?.toLowerCase().includes(needle)));

  const selected = rows.find(({ item }) => item.version_id === selectedId)
    ?? rows.find(({ blocked }) => !blocked)
    ?? rows[0];
  const canPreview = selected?.src && selected.src !== failedSrc
    && (selected.item.media === 'image' || canPlayVideo);
  const PreviewIcon = selected?.item.media === 'video' ? VideoCameraOutlined : PictureOutlined;

  return (
    <div className="task-result-picker" aria-busy={busy || undefined}>
      <div className="task-result-toolbar">
        <div className="task-result-scope" role="group" aria-label="作品范围">
          <button type="button" aria-pressed={!showAll} disabled={busy} onClick={() => setShowAll(false)}>
            当前商品
          </button>
          <button type="button" aria-pressed={showAll} disabled={busy} onClick={() => setShowAll(true)}>
            全部作品
          </button>
        </div>
        <label className="task-result-search">
          <SearchOutlined aria-hidden="true" />
          <input type="search" placeholder="搜索名称、SKU 或文件名" aria-label="搜索作品" disabled={busy}
            value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      <div className="task-result-body">
        <div className="task-result-catalog">
          <p className="task-result-count" role="status">
            {!showAll && targetSku && <span title={targetSku}>{targetSku} <span aria-hidden="true">·</span> </span>}
            {items ? `共 ${rows.length} 件` : '作品列表'}
          </p>
          {items === undefined ? <p className="task-result-empty" role="status">正在读取任务作品…</p>
            : items === null ? <div className="task-result-empty" role="alert">
              <p>任务作品加载失败</p>
              <button type="button" onClick={() => { setItems(undefined); setRetry((value) => value + 1); }}>重试</button>
            </div>
            : rows.length === 0 ? <p className="task-result-empty">
              {needle ? '没有匹配的作品' : items.length ? '当前商品暂无作品' : '暂无任务作品'}
            </p>
            : <ul aria-label="任务作品">
              {rows.map(({ item, title, sku, media, added, src }) => (
                <li key={item.version_id} data-asset-id={item.asset_id} data-version-id={item.version_id}>
                  <button type="button" disabled={busy} aria-pressed={selected?.item.version_id === item.version_id}
                    onClick={() => setSelectedId(item.version_id)}>
                    <ReferenceThumbnail video={item.media === 'video'} src={item.media === 'image' ? src : undefined} />
                    <span className="task-result-copy">
                      <strong title={title}>{title}</strong>
                      <span>{[sku, media, `V${item.version}`].filter(Boolean).join(' · ')}</span>
                    </span>
                    <small className="task-result-status" data-status={added ? 'added' : item.status}>
                      {added ? '已添加' : statusLabel[item.status] ?? item.status}
                    </small>
                  </button>
                </li>
              ))}
            </ul>}
        </div>
        <section className="task-result-preview" aria-label="作品预览">
          <div className="task-result-stage">
            {canPreview && selected ? (
              selected.item.media === 'video'
                ? <video key={selected.src} src={selected.src} preload="metadata" controls playsInline
                  aria-label={selected.title} onError={() => setFailedSrc(selected.src)} />
                : <img key={selected.src} src={selected.src} alt={selected.title}
                  onError={() => setFailedSrc(selected.src)} />
            ) : (
              <div className="task-result-placeholder">
                <PreviewIcon aria-hidden="true" />
                <span>{selected ? '预览不可用' : '暂无预览'}</span>
              </div>
            )}
          </div>
          {selected && <div className="task-result-details">
            <h3 title={selected.title}>{selected.title}</h3>
            <p title={selected.item.label}>
              {[
                `V${selected.item.version}`,
                selected.item.width && selected.item.height ? `${selected.item.width} × ${selected.item.height}` : '',
                selected.item.duration ? `${selected.item.duration} 秒` : '',
                selected.item.label !== selected.title ? selected.item.label : '',
              ].filter(Boolean).join(' · ')}
            </p>
          </div>}
        </section>
      </div>
      <footer className="task-result-footer">
        <div aria-live="polite">
          {error ? <p role="alert" className="work-error">{error}</p>
            : selected?.blocked ? <p>{selected.blocked}</p> : null}
        </div>
        <button type="button" className="work-primary" disabled={busy || !selected || Boolean(selected.blocked)}
          onClick={() => { if (selected && !selected.blocked) onReference(selected.item); }}>
          {selected?.added ? <CheckOutlined aria-hidden="true" /> : <LinkOutlined aria-hidden="true" />}
          {busy ? '正在引用…' : selected?.added ? '已添加' : '引用到此项'}
        </button>
      </footer>
    </div>
  );
}
