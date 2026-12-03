import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { actionError } from '../creation/api';
import { getCanvas, type Canvas } from './api';
import { CanvasLoadBoundary } from './CanvasLoadBoundary';
import type { CanvasProps } from './CanvasPage';
import './canvas.css';

const CanvasPage = lazy(() =>
  import('./CanvasPage').then(({ CanvasPage }) => ({ default: CanvasPage })),
);

export function CanvasWorkspace({ onMerge, ...props }: CanvasProps & {
  onMerge: (drafts: Canvas['creations']) => void;
}) {
  const taskId = props.task.id;
  const [canvas, setCanvas] = useState<Canvas>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [ready, setReady] = useState(false);
  const requestId = useRef(0);
  const markReady = useCallback(() => setReady(true), []);
  const load = useCallback(async (signal?: AbortSignal) => {
    const request = ++requestId.current;
    const updated = await getCanvas(taskId, signal);
    if (!signal?.aborted && request === requestId.current) {
      setCanvas(updated);
      onMerge(updated.creations);
      setError('');
    }
    return updated;
  }, [taskId, onMerge]);

  useEffect(() => {
    const controller = new AbortController();
    const refresh = () => {
      const request = load(controller.signal);
      const id = requestId.current;
      void request.catch((cause: unknown) => {
        if (!controller.signal.aborted && id === requestId.current) setError(actionError(cause));
      });
    };
    const resultsChanged = (event: Event) => {
      if ((event as CustomEvent).detail === taskId) refresh();
    };
    refresh();
    window.addEventListener('studio-results', resultsChanged);
    return () => {
      controller.abort();
      window.removeEventListener('studio-results', resultsChanged);
    };
  }, [retry, load, taskId]);

  const running = canvas?.nodes.some((node) =>
    ['queued', 'running', 'generating', 'saving'].includes(node.status),
  );
  useEffect(() => {
    if (!running) return;
    const controller = new AbortController();
    const refresh = () => {
      void load(controller.signal).catch(() => {
        if (!controller.signal.aborted) setError('画布状态同步异常，连接恢复后将继续查询原任务。');
      });
    };
    const timer = window.setInterval(refresh, 5000);
    window.addEventListener('online', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      controller.abort();
    };
  }, [running, load]);

  const toolCount = props.session.permissions.includes('create') ? 4 : 2;
  return (
    <section className="canvas-frame" aria-label="制作画布" data-ready={ready}>
      {!ready && <div className="canvas-entry-chrome" aria-hidden="true">
        <div className="canvas-top canvas-entry-filter" />
        <div className="canvas-tools">
          <div className="canvas-tool-group" aria-label="画布工具">
            {Array.from({ length: toolCount }, (_, index) => (
              <span key={index} className="canvas-tool-button" />
            ))}
          </div>
          <div className="canvas-tool-group" aria-label="视口工具">
            <span className="canvas-zoom" />
            <span className="canvas-tool-button" />
          </div>
        </div>
      </div>}
      <CanvasLoadBoundary>
        {error ? (
          <p role="alert" className="canvas-entry-message work-error">
            {error}{' '}
            <button type="button" onClick={() => {
              setError('');
              setRetry((value) => value + 1);
            }}>
              重试读取画布
            </button>
          </p>
        ) : !ready && <p role="status" className="canvas-entry-message">正在加载画布…</p>}
        {/* Mount the lazy component while the request runs outside its Suspense boundary. */}
        <Suspense fallback={null}>
          <CanvasPage
            {...props}
            canvas={canvas}
            reload={load}
            onReferenceSaved={(draft) => {
              props.onSaved(draft);
              setCanvas((current) => {
                if (!current || !current.creations.some((item) => item.id === draft.id && item.version < draft.version)) {
                  return current;
                }
                const target = `creation:${draft.id}`;
                return {
                  ...current,
                  creations: current.creations.map((item) => item.id === draft.id ? draft : item),
                  edges: [
                    ...current.edges.filter((edge) => edge.target !== target),
                    ...draft.references.map((ref) => ({
                      id: ref.id, source: `${ref.kind}:${ref.source_id}`, target, usage: ref.usage,
                    })),
                  ],
                };
              });
            }}
            onReady={markReady}
            onDiscard={(id) => {
              const nodeId = `creation:${id}`;
              setCanvas((current) => current && ({
                ...current,
                nodes: current.nodes.filter((node) => node.id !== nodeId),
                edges: current.edges.filter((edge) => edge.target !== nodeId),
                creations: current.creations.filter((draft) => draft.id !== id),
              }));
              props.onDiscard(id);
            }}
          />
        </Suspense>
      </CanvasLoadBoundary>
    </section>
  );
}
