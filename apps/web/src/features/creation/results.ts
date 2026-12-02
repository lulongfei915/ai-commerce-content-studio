import { apiFetch, apiPrefix } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { isSharedStudio, type Session } from '../auth/session';

export type TaskResult = components['schemas']['TaskResult'];
export type ResultScope = 'mine' | 'team';
export type ResultUpdates = { taskId: string; versionIds: string[] };

export function canReviewResult(asset: TaskResult, session: Session) {
  return asset.status === 'pending_review'
    && session.permissions.includes('review')
    && (!isSharedStudio(session) || asset.created_by !== session.user_id);
}

const path = (task: string) => `/tasks/${encodeURIComponent(task)}/results`;

export function getTaskResults(task: string, signal: AbortSignal, scope?: ResultScope, nodeList = false) {
  const query = nodeList ? '?node_list=true' : scope ? `?scope=${scope}` : '';
  return apiFetch<TaskResult[]>(`${path(task)}${query}`, { signal });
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
    chunks.push(apiFetch<TaskResult[]>(`${path(task)}?${query}`, { signal }));
  }
  return (await Promise.all(chunks)).flat();
}

export function resultPreview(
  task: string,
  versionId: string,
  fileVersion: number,
  resultVersion?: number,
) {
  const params = new URLSearchParams({ file_version: String(fileVersion) });
  if (resultVersion) params.set('source_version', String(resultVersion));
  return `${apiPrefix}${path(task)}/${encodeURIComponent(versionId)}/preview?${params}`;
}
