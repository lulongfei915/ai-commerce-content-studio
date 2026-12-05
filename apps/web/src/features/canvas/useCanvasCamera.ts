import { useNodesInitialized, type ReactFlowInstance } from '@xyflow/react';
import { useCallback, useEffect, useRef } from 'react';

import type { Viewport } from './api';
import type { FlowNode } from './graph';
import type { CameraAction } from './CanvasTools';

export function useInitialCanvasViewport(
  flow: ReactFlowInstance<FlowNode>,
  visibleCount: number,
  hasSavedViewport: boolean,
  onReady: () => void,
) {
  const initialized = useNodesInitialized();
  const ready = useRef(false);
  const reveal = useCallback(() => {
    if (ready.current) return;
    ready.current = true;
    onReady();
  }, [onReady]);
  const needsFit = !hasSavedViewport && visibleCount > 0;
  useEffect(() => {
    if (ready.current || !flow.viewportInitialized || (needsFit && !initialized)) return;
    let current = true;
    const finish = () => { if (current) reveal(); };
    if (needsFit) void flow.fitView({ padding: 0.2, maxZoom: 1 }).then(finish, finish);
    else finish();
    return () => { current = false; };
  }, [flow, initialized, needsFit, reveal]);
  useEffect(() => {
    const fallback = window.setTimeout(reveal, 1000);
    return () => window.clearTimeout(fallback);
  }, [reveal]);
  return reveal;
}

export function useCanvasCamera(
  flow: ReactFlowInstance<FlowNode>,
  focused: string,
  save: (view: Viewport) => void,
) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return async (action: CameraAction, id = focused) => {
    const options = { duration: 160 };
    if (typeof action === 'number') await flow.zoomTo(action, options);
    else if (action === 'in') await flow.zoomIn(options);
    else if (action === 'out') await flow.zoomOut(options);
    else if (action === 'fit') await flow.fitView({ ...options, padding: 0.16 });
    else await flow.fitView({ ...options, nodes: [{ id }], padding: 0.45, maxZoom: 1.1 });
    if (mounted.current) save(flow.getViewport());
  };
}
