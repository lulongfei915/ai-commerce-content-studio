import { apiFetch, apiRequest } from './client';
import type { components } from './generated';

type Schema = components['schemas'];

export async function uploadMedia(file: File, token: string): Promise<string> {
  const headers = { 'X-CSRF-Token': token };
  const upload = await apiFetch<Schema['UploadReservation']>('/files/uploads', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      filename: file.name,
      content_type: file.type,
      size_bytes: file.size,
    }),
  });
  await apiRequest<void>(upload.upload_path, {
    method: 'PUT',
    body: file,
    headers: { ...headers, 'Content-Type': file.type },
  });
  const ready = await apiFetch<Schema['MediaFile']>(
    `/files/${encodeURIComponent(upload.id)}/complete`,
    {
      method: 'POST',
      headers,
    },
  );
  return ready.id;
}
