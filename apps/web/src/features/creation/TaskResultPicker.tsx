import { useEffect, useState } from 'react';
import { LinkOutlined, PictureOutlined, VideoCameraOutlined } from '@ant-design/icons';

import { statusLabel } from '../canvas/status';
import type { Task } from '../tasks/api';
import { ReferenceThumbnail } from './ReferenceThumbnail';
import { getQuickHistory, getTaskResults, resultPreview, type TaskResult } from './results';
import './task-result-picker.css';

export function TaskResultPicker({
  task,
  sku,
  canPlayVideo,
  shownVersions,
  onReference,
  referenceLabel = '引用到画布',
  busy = false,
  initialVersion,
  showThumbnails = false,
  historyFiles,
}: {
  task: Task;
  sku: string;
  canPlayVideo: boolean;
  shownVersions?: ReadonlySet<string>;
  onReference?: (result: TaskResult) => void;
  referenceLabel?: string;
  busy?: boolean;
  initialVersion?: string;
  showThumbnails?: boolean;
  historyFiles?: ReadonlySet<string>;
}) {
  const [items, setItems] = useState<TaskResult[]>();
  const [selected, setSelected] = useState(initialVersion);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string>();
  const history = Boolean(historyFiles);
  const listLabel = history ? '历史生成' : '任务作品';
  const result = items?.find((item) => item.version_id === selected);
  const onCanvas = Boolean(result && shownVersions?.has(result.version_id));
  const alreadyAdded = onCanvas || Boolean(result?.file_id && historyFiles?.has(result.file_id));
  const src =
    result?.previewable && result.file_version
      ? resultPreview(task.id, result.version_id, result.file_version, result.version)
      : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const request = history ? getQuickHistory(task.id, sku, controller.signal)
      : getTaskResults(task.id, controller.signal);
    void request
      .then((data) => {
        if (!controller.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [history, sku, task.id, retry]);

  if (error) {
    return (
      <p role="alert">
        {listLabel}未加载。{' '}
        <button
          type="button"
          onClick={() => {
            setError(false);
            setRetry((n) => n + 1);
          }}
        >
          重试
        </button>
      </p>
    );
  }
  if (!items) return <p role="status">正在读取{listLabel}…</p>;
  if (!items.length) return <p className="work-muted">{history ? '当前任务的此商品暂无可引用图片' : '暂无任务作品'}</p>;
  return (
    <div className="task-result-picker" data-thumbnails={showThumbnails || undefined}>
      <ul aria-label={listLabel}>
        {items.map((item) => (
          <li key={item.version_id} data-asset-id={item.asset_id} data-version-id={item.version_id}>
            <button
              type="button"
              aria-pressed={selected === item.version_id}
              onClick={() => setSelected(item.version_id)}
            >
              {showThumbnails ? (
                <ReferenceThumbnail
                  video={item.media === 'video'}
                  src={item.media === 'image' && item.previewable && item.file_version
                    ? resultPreview(task.id, item.version_id, item.file_version, item.version)
                    : undefined}
                />
              ) : item.media === 'video' ? <VideoCameraOutlined /> : <PictureOutlined />}
              <span>
                {task.products.find((product) => product.id === item.product_id)?.sku}
                {' · '}
                {item.label} · V{item.version}
              </span>
              <small>{statusLabel[item.status] ?? item.status}</small>
            </button>
          </li>
        ))}
      </ul>
      {result && (
        <div className="task-result-preview" aria-label="作品预览" aria-busy={busy || undefined}>
          {src && failedSrc !== src && result.media === 'image' && (
            <img src={src} alt={result.label}
              onError={() => setFailedSrc(src)} />
          )}
          {src && failedSrc !== src && result.media === 'video' && canPlayVideo && (
            <video src={src} preload="none" controls playsInline
              aria-label={result.label}
              onError={() => setFailedSrc(src)} />
          )}
          {(!src || failedSrc === src || (result.media === 'video' && !canPlayVideo)) && <p>预览不可用</p>}
          {onReference && (
            <footer className="work-actions">
              <button
                type="button"
                className="work-primary"
                disabled={
                  busy ||
                  (history ? !src : !result.referenceable) ||
                  Boolean(sku && sku !== result.product_id) ||
                  alreadyAdded
                }
                onClick={() => onReference?.(result)}
              >
                <LinkOutlined /> {alreadyAdded ? '已添加' : referenceLabel}
              </button>
            </footer>
          )}
        </div>
      )}
    </div>
  );
}
