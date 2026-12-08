import { apiFetch, apiPrefix, apiWrite } from '../../../shared/api/client';
import type { components } from '../../../shared/api/generated';
import { uploadMedia } from '../../../shared/api/upload';
import { photoPreviewUrl } from '../../products/preview';
import type { Product } from '../../products/api';
import type { Draft, Reference } from '../api';

type Schema = components['schemas'];
export type ToolRequest = Schema['ToolRequest'];
export type ToolSource = Schema['ToolSource'];
export type ToolKind = ToolRequest['kind'];
export type ToolRegion = Schema['ToolRegion'];
export type ToolView = Schema['ToolView'];
export type Replacement = keyof Schema['ToolReplacements'];
export type Media = 'image' | 'video' | 'audio';
export type Material = { input: ToolSource; fileId: string; name: string; src: string; media: Media };
export type ReadyMaterial = Material & { width: number; height: number; duration?: number };

export const toolLabels: Record<ToolKind, string> = {
  'image-reverse': '提示词反推', 'video-reverse': '提示词反推',
  'image-edit': '精准编辑', 'video-remake': '视频复刻', 'video-edit': '智能编辑',
};
export const replacementLabels: Record<Replacement, string> = {
  object: '物品', person: '人物', scene: '场景', audio: '音频',
};
export const basePath = '/quick-tools';
export const toolPreview = (id: string) => `${apiPrefix}${basePath}/${id}/preview`;
const allowedFormats: Record<Media, string[]> = {
  image: ['image/jpeg', 'image/png', 'image/webp'], video: ['video/mp4'],
  audio: ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/mp3'],
};
export function acceptedMedia(allowed: Media[]) {
  return allowed.flatMap((media) => allowedFormats[media]).join(',');
}

export function toolReference(draft: Draft, ref: Reference): Material {
  return {
    input: { kind: 'reference', id: ref.id, version: ref.file_version },
    fileId: ref.file_id, name: ref.label, media: ref.media ?? 'image',
    src: `${apiPrefix}${basePath}/current/${encodeURIComponent(draft.id)}/${encodeURIComponent(ref.id)}/preview?version=${ref.file_version}`,
  };
}

export function currentMaterials(product: Product, draft?: Draft): Material[] {
  const attached = draft?.references.map((ref) => toolReference(draft, ref)) ?? [];
  const photos = product.photos.flatMap((photo, i): Material[] => {
    if (attached.some((ref) => ref.fileId === photo.file_id)) return [];
    return [{
      input: { kind: 'photo', id: photo.file_id, version: photo.version },
      fileId: photo.file_id, name: `商品实拍 ${i + 1}`,
      src: photoPreviewUrl(product.id, photo.file_id, true), media: 'image',
    }];
  });
  return [...attached, ...photos];
}

export async function loadMaterial(material: Material, signal: AbortSignal): Promise<ReadyMaterial> {
  const file = await apiFetch<Schema['MediaFile']>(`/files/${encodeURIComponent(material.fileId)}`, { signal });
  if (file.version !== material.input.version) throw new Error('素材版本已更新，请重新选择。');
  const response = await fetch(material.src, { signal, headers: { Range: 'bytes=0-0' } });
  void response.body?.cancel().catch(() => undefined);
  if (!response.ok) throw new Error('素材读取失败，请重试。');
  return { ...material, name: file.filename, width: file.width, height: file.height,
    duration: file.duration_seconds ?? undefined };
}

export async function uploadToolMaterial(
  input: File, token: string, allowed: Media[], reverse: boolean,
): Promise<Material> {
  const ext = input.name.toLowerCase().split('.').at(-1) ?? '';
  const contentType = ({
    mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4', jpg: 'image/jpeg',
    jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  } as Record<string, string>)[ext];
  const mime = input.type === 'audio/x-wav' || input.type === 'audio/mp3' || !input.type
    ? contentType : input.type;
  const media = allowed.find((key) => allowedFormats[key].includes(mime));
  if (!media) throw new Error('请选择受支持的素材格式。');
  const maxMb = media === 'image' ? 10 : media === 'audio' ? 15 : reverse ? 45 : 100;
  if (!input.size || input.size > maxMb * 1024 * 1024) throw new Error(`文件应小于 ${maxMb} MB 且不能为空。`);
  const file = input.type === mime ? input : new File([input], input.name, { type: mime });
  const id = await uploadMedia(file, token);
  return {
    input: { kind: 'upload', id, version: 1 }, fileId: id, name: file.name, media,
    src: `${apiPrefix}${basePath}/uploads/${encodeURIComponent(id)}/preview`,
  };
}

export function startTool(body: ToolRequest, token: string) {
  return apiWrite<ToolView>(basePath, token, body);
}

export function pollTool(id: string, token: string) {
  return apiWrite<ToolView>(`${basePath}/${id}/poll`, token);
}
