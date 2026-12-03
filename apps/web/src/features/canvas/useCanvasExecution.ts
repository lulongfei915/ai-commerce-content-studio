import { useMemo } from 'react';
import type { Session } from '../auth/session';
import type { Draft } from '../creation/api';
import { activeImageStatuses, canControlExecution, useImageExecution } from '../creation/useImageExecution';
import type { CanvasNode } from './api';
import type { FlowNode } from './graph';

export function useCanvasExecution({
  canvasNodes, visibleNodes, taskId, session, draft, actionable, imageActions,
}: {
  canvasNodes: CanvasNode[];
  visibleNodes: FlowNode[];
  taskId: string;
  session: Session;
  draft?: Draft;
  actionable: boolean;
  imageActions?: FlowNode['data']['imageActions'];
}) {
  const canvasJobs = useMemo(() => {
    const jobs = new Map<string, string>();
    for (const node of canvasNodes) {
      if (node.kind === 'result' && node.source_creation_id && node.execution_id &&
        (node.media === 'video' || (node.media === 'image' && activeImageStatuses.has(node.status))) &&
        !jobs.has(node.source_creation_id)) {
        jobs.set(node.source_creation_id, node.execution_id);
      }
    }
    return jobs;
  }, [canvasNodes]);
  const execution = useImageExecution(draft, session.csrf_token, taskId, undefined, canvasJobs);
  const executionNodes = visibleNodes.map((node) => {
    if (node.data.kind !== 'creation') return node.data.media === 'image'
      ? { ...node, data: { ...node.data, imageActions } } : node;
    const owner = node.data.source_id;
    const job = execution.jobs[owner];
    const activeId = canvasJobs.get(owner);
    return {
      ...node,
      data: {
        ...node.data,
        imageJob: !activeId || activeId === job?.id ? job : undefined,
        updateImageJob:
          actionable && job && canControlExecution(session, job) ? execution.update : undefined,
        imageActions: node.data.media === 'image' ? imageActions : undefined,
        syncIssue: execution.syncIssues[owner],
      },
    };
  });
  return { execution, executionNodes };
}
