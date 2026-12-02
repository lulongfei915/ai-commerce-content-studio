import { useEffect, useState, type ReactNode } from 'react';
import { AimOutlined, LinkOutlined, PictureOutlined, VideoCameraOutlined } from '@ant-design/icons';

import { statusLabel } from '../canvas/status';
import { purposeLabel, type Purpose, type Task } from '../tasks/api';
import { ReferenceThumbnail } from './ReferenceThumbnail';
import { getTaskResults, resultPreview, type TaskResult } from './results';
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
  nodeList,
}: {
  task: Task;
  sku: string;
  canPlayVideo: boolean;
  shownVersions: ReadonlySet<string>;
  onReference?: (result: TaskResult) => void;
  referenceLabel?: string;
  busy?: boolean;
  initialVersion?: string;
  showThumbnails?: boolean;
  nodeList?: {
    actions: (result: TaskResult, update: (next: TaskResult | null) => void) => ReactNode;
    onLocate: (result: TaskResult) => void;
  };
}) {
  const [items, setItems] = useState<TaskResult[]>();
  const [selected, setSelected] = useState(initialVersion);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string>();
  const asNodeList = Boolean(nodeList);
  const label = (item: TaskResult) => item.display_name || [
    task.products.find(({ id }) => id === item.product_id)?.sku,
    purposeLabel[item.purpose as Purpose] ?? item.purpose,
    `V${item.version}`,
  ].filter(Boolean).join(' · ');
  const result = items?.find((item) => item.version_id === selected);
  const src =
    result?.previewable && result.file_version
      ? resultPreview(task.id, result.version_id, result.file_version, result.version) +
        (asNodeList && result.media === 'image' ? '&detailed=true' : '')
      : undefined;

  useEffect(() => {
    const controller = new AbortController();
    void getTaskResults(task.id, controller.signal, undefined, asNodeList)
      .then((data) => {
        if (!controller.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [asNodeList, task.id, retry]);

  if (error) {
    return (
      <p role="alert">
        任务作品未加载。{' '}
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
  if (!items) return <p role="status">正在读取任务作品…</p>;
  if (!items.length) return <p className="work-muted">暂无任务作品</p>;
  return (
    <div className="task-result-picker" data-thumbnails={showThumbnails || undefined}
      data-node-list={asNodeList || undefined}>
      <ul aria-label={asNodeList ? '节点列表' : '任务作品'}>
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
              {asNodeList ? <span title={label(item)}>{label(item)}</span> : (
                <span>
                  {task.products.find((product) => product.id === item.product_id)?.sku}
                  {' · '}
                  {item.label} · V{item.version}
                </span>
              )}
              <small>{statusLabel[item.status] ?? item.status}</small>
            </button>
          </li>
        ))}
      </ul>
      {result && (
        <div className="task-result-preview" aria-label="作品预览" aria-busy={busy || undefined}>
          {src && failedSrc !== src && result.media === 'image' && (
            <img src={src} alt={asNodeList ? label(result) : result.label}
              onError={() => setFailedSrc(src)} />
          )}
          {src && failedSrc !== src && result.media === 'video' && canPlayVideo && (
            <video src={src} preload="none" controls playsInline
              aria-label={asNodeList ? label(result) : result.label}
              onError={() => setFailedSrc(src)} />
          )}
          {(!src || failedSrc === src || (result.media === 'video' && !canPlayVideo)) && <p>预览不可用</p>}
          {nodeList?.actions(result, (next) => {
            setItems((current) => current?.flatMap((item) =>
              item.version_id === result.version_id ? next ? [next] : [] : [item]));
            if (!next) setSelected(undefined);
          })}
          {(onReference || (nodeList && shownVersions.has(result.version_id))) && (
            <footer className="work-actions">
              {nodeList && shownVersions.has(result.version_id) ? (
                <button type="button" disabled={busy} onClick={() => nodeList.onLocate(result)}>
                  <AimOutlined aria-hidden="true" /> 定位到画布
                </button>
              ) : (
              <button
                type="button"
                className="work-primary"
                disabled={
                  busy ||
                  !result.referenceable ||
                  Boolean(sku && sku !== result.product_id) ||
                  shownVersions.has(result.version_id)
                }
                onClick={() => onReference?.(result)}
              >
                <LinkOutlined /> {shownVersions.has(result.version_id) ? '已添加' : referenceLabel}
              </button>
              )}
            </footer>
          )}
        </div>
      )}
    </div>
  );
}
