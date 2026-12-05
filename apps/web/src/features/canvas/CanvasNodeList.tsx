import { LinkOutlined, PictureOutlined, SendOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import { canPreviewVideo, type Session } from '../auth/session';
import { ReferenceThumbnail } from '../creation/ReferenceThumbnail';
import { getTaskResults, resultPreview, type TaskResult } from '../creation/results';
import { purposeLabel, type Purpose, type Task } from '../tasks/api';
import { NodeListActions } from './NodeListActions';
import { statusLabel } from './status';
import './canvas-node-list.css';

export function CanvasNodeList({
  task, sku, session, shownVersions, downloads, busy, onBusy, onLocate, onReference,
}: {
  task: Task;
  sku: string;
  session: Session;
  shownVersions: ReadonlySet<string>;
  downloads?: ReadonlyMap<string, string>;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onLocate: (result: TaskResult) => void;
  onReference?: (result: TaskResult) => void;
}) {
  const [items, setItems] = useState<TaskResult[]>();
  const [active, setActive] = useState<string>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeRow = useRef<HTMLLIElement>(null);
  const result = items?.find(({ version_id }) => version_id === active);

  useEffect(() => {
    const controller = new AbortController();
    void getTaskResults(task.id, controller.signal, undefined, true)
      .then((data) => { if (!controller.signal.aborted) setItems(data); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [retry, task.id]);

  function label(item: TaskResult) {
    return item.display_name || [
      task.products.find(({ id }) => id === item.product_id)?.sku,
      purposeLabel[item.purpose as Purpose] ?? item.purpose,
      `V${item.version}`,
    ].filter(Boolean).join(' · ');
  }

  function updateResult(id: string, next: TaskResult | null) {
    setItems((current) => current?.flatMap((item) => item.version_id === id ? (next ? [next] : []) : [item]));
    if (!next) setActive((current) => current === id ? undefined : current);
  }

  if (error) return <p role="alert" className="canvas-node-list-message">
    节点列表未加载。{' '}
    <button type="button" onClick={() => { setError(false); setRetry((value) => value + 1); }}>重试</button>
  </p>;
  if (!items) return <p role="status" className="canvas-node-list-message">正在读取节点列表…</p>;
  if (!items.length) return <p className="work-muted canvas-node-list-message">暂无任务作品</p>;

  const src = result?.previewable && result.file_version
    ? resultPreview(task.id, result.version_id, result.file_version, result.version) +
      (result.media === 'image' ? '&detailed=true' : '')
    : undefined;
  const canPreview = src && failedSrc !== src && (result?.media === 'image' || canPreviewVideo(session));
  const onCanvas = result && shownVersions.has(result.version_id);
  return (
    <div className="canvas-node-list-body">
      <ul className="canvas-node-list-rows" aria-label="节点列表">
        {items.map((item) => (
          <li key={item.version_id} data-asset-id={item.asset_id} data-version-id={item.version_id}
            ref={active === item.version_id ? activeRow : undefined}
            data-active={active === item.version_id || undefined}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch' && !busy && !menuOpen &&
                !activeRow.current?.querySelector('form')) setActive(item.version_id);
            }}>
            <button type="button" className="canvas-node-list-row"
              aria-pressed={active === item.version_id}
              aria-disabled={busy || undefined}
              onClick={(event) => {
                if (busy || menuOpen) return;
                setActive(item.version_id);
                if (event.detail === 0) {
                  requestAnimationFrame(() => activeRow.current?.querySelector<HTMLButtonElement>('.node-list-actions button:not(:disabled)')?.focus());
                }
              }}
            >
              <ReferenceThumbnail video={item.media === 'video'}
                src={item.media === 'image' && item.previewable && item.file_version
                  ? resultPreview(task.id, item.version_id, item.file_version, item.version)
                  : undefined} />
              <span className="canvas-node-list-name" title={label(item)}>{label(item)}</span>
              {active !== item.version_id && <small>{statusLabel[item.status] ?? item.status}</small>}
            </button>
            {active === item.version_id && (
              <NodeListActions result={item} session={session} download={downloads?.get(item.version_id)}
                busy={busy} onBusy={onBusy} onChange={(next) => updateResult(item.version_id, next)}
                menuOpen={menuOpen} onMenuOpenChange={setMenuOpen}
                locate={(
                  <button type="button" aria-label="定位到画布" title={onCanvas ? '定位到画布' : '该作品尚未添加到画布'}
                    disabled={busy || !onCanvas} onClick={() => onLocate(item)}>
                    <SendOutlined aria-hidden="true" />
                  </button>
                )} />
            )}
          </li>
        ))}
      </ul>
      {result && !menuOpen && (
        <div key={result.version_id} className="canvas-node-list-preview"
          role="group" aria-label="作品预览" aria-busy={busy || undefined}>
          <div className="canvas-node-list-media">
            {!canPreview ? <p>预览不可用</p> : result.media === 'image' ? (
              <img src={src} alt={label(result)} onError={() => setFailedSrc(src)} />
            ) : (
              <video src={src} controls muted playsInline preload="metadata"
                aria-label={label(result)} onError={() => setFailedSrc(src)} />
            )}
          </div>
          <div className="canvas-node-list-summary">
            <strong className="canvas-node-list-name" title={label(result)}>{label(result)}</strong>
            <small>{result.media === 'image' ? <PictureOutlined aria-hidden="true" /> : <VideoCameraOutlined aria-hidden="true" />}
              {' '}{result.media === 'image' ? '图片' : '视频'} · {statusLabel[result.status] ?? result.status}</small>
          </div>
          {!onCanvas && onReference && (
            <footer className="canvas-node-list-reference">
              <button type="button"
                disabled={busy || !result.referenceable || Boolean(sku && sku !== result.product_id)}
                onClick={() => onReference(result)}>
                <LinkOutlined aria-hidden="true" /> 引用到画布
              </button>
            </footer>
          )}
        </div>
      )}
    </div>
  );
}
