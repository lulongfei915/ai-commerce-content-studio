import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { actionError } from '../creation/api';
import { getCanvas, type Canvas } from './api';
import { CanvasLoadBoundary } from './CanvasLoadBoundary';
import { canvasReads, type CanvasPrefetch } from './canvasReads';
import { loadCanvasPage } from './canvasPageLoader';
import type { CanvasProps } from './CanvasPage';
import './canvas.css';

const CanvasPage = lazy(loadCanvasPage);

export function CanvasWorkspace({ onMerge, initial, ...props }: CanvasProps & {
  onMerge: (drafts: Canvas['creations']) => void;
  initial?: CanvasPrefetch;
}) {
  const taskId = props.task.id;
  const [canvas, setCanvas] = useState<Canvas>();
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const entry = useRef(initial);
  const refreshCanvas = useRef<ReturnType<typeof canvasReads>>();
  const markReady = useCallback(() => setReady(true), []);
  const load = useCallback(() => refreshCanvas.current?.(true) ??
    Promise.reject(new DOMException('Canvas closed', 'AbortError')), []);

  useEffect(() => {
    const controller = new AbortController();
    let prefetched = entry.current;
    const refresh = canvasReads(
      () => {
        const first = prefetched;
        prefetched = undefined;
        return first?.taskId === taskId ? first.result : getCanvas(taskId, controller.signal);
      }, controller.signal,
      (updated) => {
        entry.current = undefined;
        setCanvas(updated);
        onMerge(updated.creations);
        setError('');
      },
      (cause) => {
        entry.current = undefined;
        setError(actionError(cause));
      },
    );
    refreshCanvas.current = refresh;
    const resultsChanged = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail === taskId || detail?.taskId === taskId) void refresh(true).catch(() => {});
    };
    const reconnect = () => { void refresh().catch(() => {}); };
    reconnect();
    window.addEventListener('studio-results', resultsChanged);
    window.addEventListener('online', reconnect);
    return () => {
      controller.abort();
      refreshCanvas.current = undefined;
      window.removeEventListener('studio-results', resultsChanged);
      window.removeEventListener('online', reconnect);
    };
  }, [taskId, onMerge]);

  const running = canvas?.nodes.some((node) =>
    ['queued', 'running', 'generating', 'saving'].includes(node.status),
  );
  useEffect(() => {
    if (!running) return;
    const refresh = () => {
      void refreshCanvas.current?.().catch(() => {});
    };
    const timer = window.setInterval(refresh, 5000);
    return () => window.clearInterval(timer);
  }, [running, taskId]);

  const toolCount = props.session.permissions.includes('create') ? 4 : 2;
  return (
    <section className="canvas-frame" aria-label="制作画布" data-ready={ready}>
      {!ready && <div className="canvas-entry-chrome" aria-hidden="true">
        {props.task.products.length > 1 && <div className="canvas-top canvas-entry-filter" />}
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
              void load().catch(() => {});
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
