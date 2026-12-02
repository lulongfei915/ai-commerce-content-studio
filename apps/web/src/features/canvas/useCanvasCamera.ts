import { useNodesInitialized, type ReactFlowInstance } from '@xyflow/react';
import { useEffect, useRef } from 'react';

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
  const needsFit = !hasSavedViewport && visibleCount > 0;
  useEffect(() => {
    if (ready.current || !flow.viewportInitialized || (needsFit && !initialized)) return;
    let current = true;
    async function reveal() {
      if (needsFit) {
        await flow.fitView({ padding: 0.2, maxZoom: 1 });
      }
      if (current) {
        ready.current = true;
        onReady();
      }
    }
    void reveal();
    return () => { current = false; };
  }, [flow, initialized, needsFit, onReady]);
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
