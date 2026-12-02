import { useEffect, useState } from 'react';
import { apiFetch } from '../../shared/api/client';
import { isSharedStudio, type Session } from '../auth/session';
import type { Adoption } from '../tasks/DeliveryChecklist';
import type { Task } from '../tasks/api';
import type { CanvasNode } from './api';

type Submission = { status: string; selections: Record<string, string> };

export function useCanvasDownloads(task: Task, session: Session, nodes: CanvasNode[]) {
  const [loaded, setLoaded] = useState<{ key: string; links: Map<string, string> }>();
  const shared = isSharedStudio(session);
  const adopted = task.positions.filter(({ status }) => status === 'adopted');
  const positionIds = adopted.map(({ id }) => id).join('\n');
  const eligible = session.permissions.includes('download') && adopted.length > 0 &&
    (!shared || adopted.length === task.positions.length) &&
    nodes.some((node) => node.kind === 'result' && node.media === 'image' && node.status === 'approved');
  const key = JSON.stringify([task.id, task.version, shared, positionIds]);
  const taskId = task.id;

  useEffect(() => {
    if (!eligible) return;
    const controller = new AbortController();
    const signal = controller.signal;
    setLoaded(undefined);
    const ids = positionIds.split('\n');
    void Promise.all([
      Promise.all(ids.map((id) =>
        apiFetch<Adoption | null>(`/delivery-positions/${encodeURIComponent(id)}/adoption`, { signal }),
      )),
      shared
        ? apiFetch<Submission | null>(`/tasks/${encodeURIComponent(taskId)}/review-submission`, { signal })
        : Promise.resolve(null),
    ]).then(([receipts, submission]) => {
      if (signal.aborted || (shared && receipts.some((item) => !item))) return;
      if (submission && (submission.status !== 'approved' ||
        Object.keys(submission.selections).length !== ids.length ||
        ids.some((id, index) => submission.selections[id] !== receipts[index]?.version_id))) return;
      setLoaded({ key, links: new Map(receipts.flatMap((item) =>
        item?.download ? [[item.version_id, item.download] as const] : [],
      )) });
    }).catch(() => {});
    return () => controller.abort();
  }, [eligible, key, nodes, positionIds, shared, taskId]);

  return eligible && loaded?.key === key ? loaded.links : undefined;
}
