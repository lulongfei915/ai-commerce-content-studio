import { apiFetch, apiPrefix, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';

type Schema = components['schemas'];
export type CreativeCase = Schema['CaseView'];
export type UsagePurpose = NonNullable<Schema['CaseLicense']['usage_purposes']>[number];
export type CaseInput = Schema['CaseCreate'];
export const caseLicensePending = '仅供浏览 · 授权待确认';

export function listCases(
  q: string,
  cursor: string | null,
  signal: AbortSignal,
  category: string,
  media: string,
  purpose?: string,
) {
  const params = new URLSearchParams({ q });
  if (cursor) params.set('cursor', cursor);
  if (category) params.set('category', category);
  if (media) params.set('media', media);
  if (purpose) params.set('purpose', purpose);
  return apiFetch<Schema['CasePage']>(`/cases?${params}`, { signal });
}
export function saveCase(token: string, data: CaseInput) {
  return apiWrite<CreativeCase>('/cases', token, data);
}
export function licenseCase(
  token: string,
  item: CreativeCase,
  usage_scope: string | null,
  usage_purposes: UsagePurpose[],
  source?: string,
) {
  return apiWrite<CreativeCase>(
    `/cases/${item.id}`,
    token,
    { usage_scope, usage_purposes, expected_version: item.version, source },
    'PATCH',
  );
}
export function casePreview(id: string, detailed = false) {
  return `${apiPrefix}/cases/${id}/preview${detailed ? '?detailed=true' : ''}`;
}
