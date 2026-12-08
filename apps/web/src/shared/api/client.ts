export const apiPrefix = import.meta.env.VITE_API_PREFIX ?? '/api/v1';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
    readonly field?: string,
    readonly itemId?: string,
    readonly available?: number,
  ) {
    super(`API request failed with status ${status}`);
  }
}

let sessionVersion = 0;
const sessionExpiredListeners = new Set<() => void>();

export function startApiSession() {
  sessionVersion += 1;
}

export function onApiSessionExpired(listener: () => void) {
  sessionExpiredListeners.add(listener);
  return () => { sessionExpiredListeners.delete(listener); };
}

async function apiResponse(url: string, init?: RequestInit): Promise<Response> {
  const requestSession = sessionVersion;
  const headers = new Headers(init?.headers);
  if (typeof init?.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : undefined;
    const code =
      typeof detail === 'string'
        ? detail
        : detail &&
            typeof detail === 'object' &&
            'code' in detail &&
            typeof detail.code === 'string'
          ? detail.code
          : undefined;
    const field =
      detail && typeof detail === 'object' && 'field' in detail && typeof detail.field === 'string'
        ? detail.field
        : undefined;
    const itemId =
      detail && typeof detail === 'object' && 'item_id' in detail && typeof detail.item_id === 'string'
        ? detail.item_id
        : undefined;
    if (response.status === 401 && code === 'authentication_required'
      && requestSession === sessionVersion && !init?.signal?.aborted) {
      for (const listener of sessionExpiredListeners) listener();
    }
    const available = detail && typeof detail === 'object' && 'available' in detail &&
      typeof detail.available === 'number' ? detail.available : undefined;
    throw new ApiError(response.status, code, field, itemId, available);
  }
  return response;
}

export async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await apiResponse(url, init);
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

export function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  return apiRequest<T>(`${apiPrefix}${path}`, init);
}

export async function apiFetchBlob(path: string, init?: RequestInit): Promise<Blob> {
  const response = await apiResponse(`${apiPrefix}${path}`, init);
  return response.blob();
}

export function apiDelete(path: string, csrfToken: string): Promise<void> {
  return apiFetch<void>(path, {
    method: 'DELETE',
    headers: { 'X-CSRF-Token': csrfToken },
  });
}

export function apiWrite<T>(path: string, token: string, body?: unknown, method = 'POST') {
  return apiFetch<T>(path, {
    method,
    headers: { 'X-CSRF-Token': token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
