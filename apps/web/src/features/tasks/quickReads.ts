import { listDrafts } from '../creation/api';
import { getTaskResults } from '../creation/results';

export function prefetchQuick(taskId: string, canCreate: boolean) {
  const request = new AbortController();
  const results = getTaskResults(taskId, request.signal, 'mine');
  const drafts = canCreate ? listDrafts(taskId, request.signal) : undefined;
  // Task navigation can fail before the workbench has a chance to observe these reads.
  void results.catch(() => {});
  void drafts?.catch(() => {});
  return { taskId, results, drafts, cancel: () => request.abort() };
}

export type QuickPrefetch = ReturnType<typeof prefetchQuick>;
