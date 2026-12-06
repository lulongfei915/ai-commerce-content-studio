import { apiPrefix } from '../../shared/api/client';

export function photoPreviewUrl(productId: string, fileId: string, detailed = false): string {
  const path = `${apiPrefix}/products/${encodeURIComponent(productId)}/photos/${encodeURIComponent(fileId)}/preview`;
  return detailed ? `${path}?detailed=true` : path;
}
