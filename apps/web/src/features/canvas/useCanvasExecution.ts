import { useMemo } from 'react';
import type { Draft } from '../creation/api';
import { activeImageStatuses, useImageExecution } from '../creation/useImageExecution';
import type { CanvasNode } from './api';
import type { FlowNode } from './graph';

export function useCanvasExecution({
  canvasNodes, visibleNodes, taskId, token, draft, actionable, openImageResult,
}: {
  canvasNodes: CanvasNode[];
  visibleNodes: FlowNode[];
  taskId: string;
  token: string;
  draft?: Draft;
  actionable: boolean;
  openImageResult: (node: CanvasNode) => void;
}) {
  const canvasJobs = useMemo(() => {
    const jobs = new Map<string, string>();
    for (const node of canvasNodes) {
      if (node.kind === 'result' && node.media === 'image' && node.source_creation_id &&
          node.execution_id && activeImageStatuses.has(node.status)) {
        jobs.set(node.source_creation_id, node.execution_id);
      }
    }
    return jobs;
  }, [canvasNodes]);
  const execution = useImageExecution(draft, token, taskId, undefined, canvasJobs);
  const executionNodes = visibleNodes.map((node) => {
    if (node.data.kind !== 'creation' || node.data.media !== 'image') return node;
    const owner = node.data.source_id;
    const job = execution.jobs[owner];
    const activeId = canvasJobs.get(owner);
    return {
      ...node,
      data: {
        ...node.data,
        imageJob: !activeId || activeId === job?.id ? job : undefined,
        updateImageJob: actionable ? execution.update : undefined,
        openImageResult,
      },
    };
  });
  return { execution, executionNodes };
}
