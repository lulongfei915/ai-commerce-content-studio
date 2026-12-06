import { apiFetch, apiFetchBlob, apiPrefix, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { isSharedStudio, type Session } from '../auth/session';

export type TaskResult = components['schemas']['TaskResult'];
export type ResultScope = 'mine' | 'team';
export type ResultUpdates = { taskId: string; versionIds: string[] };
export type ResultDownloadItem = components['schemas']['ResultDownloadItem'];

export function canReviewResult(asset: TaskResult, session: Session) {
  return asset.status === 'pending_review'
    && session.permissions.includes('review')
    && (!isSharedStudio(session) || asset.created_by !== session.user_id);
}

const path = (task: string) => `/tasks/${encodeURIComponent(task)}/results`;

async function readScopedResults(url: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  const timeout = window.setTimeout(() => {
    request.abort(new DOMException('Result read timed out', 'TimeoutError'));
  }, 15_000);
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await apiFetch<TaskResult[]>(url, { signal: request.signal });
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

export function changeResultVisibility(task: string, version: string, token: string, restore: boolean) {
  const result = `${path(task)}/${encodeURIComponent(version)}`;
  return restore ? apiWrite<void>(`${result}/restore`, token)
    : apiWrite<void>(result, token, undefined, 'DELETE');
}

export function getTaskResults(task: string, signal: AbortSignal, scope?: ResultScope, nodeList = false) {
  const query = nodeList ? '?node_list=true' : scope ? `?scope=${scope}` : '';
  const url = `${path(task)}${query}`;
  return scope && !nodeList ? readScopedResults(url, signal) : apiFetch<TaskResult[]>(url, { signal });
}

export function getQuickHistory(task: string, product: string, signal: AbortSignal, canvasId?: string) {
  const query = new URLSearchParams(canvasId ? { history_creation: canvasId } : { history_product: product });
  return apiFetch<TaskResult[]>(`${path(task)}?${query}`, { signal });
}

export async function getResultUpdates(
  task: string,
  versionIds: string[],
  signal: AbortSignal,
  scope?: ResultScope,
) {
  const chunks = [];
  for (let offset = 0; offset < versionIds.length; offset += 100) {
    const query = new URLSearchParams();
    if (scope) query.set('scope', scope);
    for (const id of versionIds.slice(offset, offset + 100)) query.append('version_id', id);
    const url = `${path(task)}?${query}`;
    chunks.push(scope ? readScopedResults(url, signal) : apiFetch<TaskResult[]>(url, { signal }));
  }
  return (await Promise.all(chunks)).flat();
}

export function resultPreview(
  task: string,
  versionId: string,
  fileVersion: number,
  resultVersion?: number,
  detailed = false,
) {
  const params = new URLSearchParams({ file_version: String(fileVersion) });
  if (resultVersion) params.set('source_version', String(resultVersion));
  if (detailed) params.set('detailed', 'true');
  return `${apiPrefix}${path(task)}/${encodeURIComponent(versionId)}/preview?${params}`;
}

export function resultDownload(task: string, versionId: string, fileVersion: number, resultVersion: number) {
  const params = new URLSearchParams({
    file_version: String(fileVersion), source_version: String(resultVersion),
  });
  return `${apiPrefix}${path(task)}/${encodeURIComponent(versionId)}/download?${params}`;
}

export function downloadResultArchive(
  task: string, token: string, items: ResultDownloadItem[], signal: AbortSignal,
) {
  return apiFetchBlob(`${path(task)}/batch-download`, {
    method: 'POST', headers: { 'X-CSRF-Token': token }, body: JSON.stringify({ items }), signal,
  });
}
