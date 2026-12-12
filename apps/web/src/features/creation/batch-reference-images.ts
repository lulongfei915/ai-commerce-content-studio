import { apiPrefix } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import type { Reference } from './api';

export type BatchImageFile = components['schemas']['MediaFile'];

export const batchImageLimit = 10;
export const publicBatchImageLimit = 20;

export function uploadedImagePreview(id: string) {
  return `${apiPrefix}/files/uploads/${encodeURIComponent(id)}/preview`;
}

export function publicImagePreview(path: string, ref: components['schemas']['PublicReference']) {
  return `${apiPrefix}${path}/reference-images/${encodeURIComponent(ref.id)}/preview?v=${encodeURIComponent(ref.file_id)}`;
}

export function uploadedImage(file: BatchImageFile, id: string): Reference {
  return {
    id, kind: 'upload', origin: 'independent', media: 'image', usage: 'expression',
    source_id: file.id, file_id: file.id, source_version: file.version, file_version: file.version,
    label: file.filename,
  };
}
