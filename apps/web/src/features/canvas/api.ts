import { apiFetch, apiPrefix, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';

type Schema = components['schemas'];
export type Canvas = Schema['CanvasView'];
export type CanvasNode = Schema['CanvasNode'];
export type Positions = NonNullable<Schema['LayoutView']['positions']>;
export type Viewport = Omit<Schema['ViewportView'], 'version'>;
export type AudioNode = Schema['AudioNodeView'];
export type AudioRun = Schema['AudioRunView'];
export type AudioEdit = Schema['AudioNodeEdit'];
export type AudioParameters = Required<Schema['AudioParameters']>;

const path = (task: string) => `/tasks/${encodeURIComponent(task)}/canvas`;
export const audioPath = (task: string, node?: string) =>
  `${path(task)}/audio${node ? `/${encodeURIComponent(node)}` : ''}`;

export function audioContent(task: string, node: string, run: string, download = false) {
  return `${apiPrefix}${audioPath(task, node)}/runs/${encodeURIComponent(run)}/content${download ? '?download=true' : ''}`;
}

export function getCanvas(task: string, signal?: AbortSignal) {
  return apiFetch<Canvas>(path(task), { signal });
}

export function discardCanvasCreation(task: string, creation: string, version: number, token: string) {
  return apiWrite<void>(
    `${path(task)}/creations/${encodeURIComponent(creation)}?expected_version=${version}`,
    token,
    undefined,
    'DELETE',
  );
}

export function putLayout(
  task: string,
  token: string,
  expected_version: number,
  positions: Positions,
) {
  return apiWrite<Schema['LayoutView']>(
    `${path(task)}/layout`,
    token,
    { expected_version, positions },
    'PUT',
  );
}

export function putViewport(task: string, token: string, expected_version: number, view: Viewport) {
  return apiWrite<Schema['ViewportView']>(
    `${path(task)}/viewport`,
    token,
    { expected_version, ...view },
    'PUT',
  );
}

export function nodePreview(task: string, id: string, fileVersion: number, sourceVersion?: number) {
  const params = new URLSearchParams({ file_version: String(fileVersion) });
  if (sourceVersion) params.set('source_version', String(sourceVersion));
  return `${apiPrefix}${path(task)}/preview/${encodeURIComponent(id)}?${params}`;
}
