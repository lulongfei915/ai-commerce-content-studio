import { ApiError, apiFetch } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { actionError, type Draft, type VideoParameters } from './api';

type Schema = components['schemas'];
export type PromptDocument = Schema['PromptDocument'];
export type PromptImportInput = Omit<Schema['PromptImportInput'], 'video_parameters'> & {
  video_parameters?: Partial<VideoParameters>;
};
export type PromptImageBinding = Schema['PromptImageBinding'];
export type PromptImageSize = Schema['PromptImageSize'];
export const promptDocumentAccept = '.md,.docx';
export const maxBatchItems = 100;
export const maxPromptLength = 6000;

export function previewPromptDocument(path: string, token: string, file: File, signal: AbortSignal) {
  if (!/\.(?:md|docx)$/i.test(file.name)) return Promise.reject(new ApiError(415, 'import_file_type'));
  if (file.size > 5 * 1024 * 1024) return Promise.reject(new ApiError(413, 'import_file_too_large'));
  const body = new FormData();
  body.append('file', file);
  return apiFetch<PromptDocument>(`${path}/preview`, {
    method: 'POST', headers: { 'X-CSRF-Token': token }, body, signal,
  });
}

export function importError(cause: unknown) {
  if (cause instanceof ApiError && cause.available !== undefined) {
    return `当前最多可再添加 ${cause.available} 个待提交项，请调整勾选后重试。`;
  }
  return actionError(cause);
}

export const missingImages = (prompt: string) =>
  [...new Set(Array.from(prompt.matchAll(/[@＠]图[ \t]*([0-9]{1,6})(?![0-9])/g), (match) => Number(match[1])))];

export function neededImages(rows: number[][]) {
  const counts = new Map<number, number>();
  rows.forEach((numbers) => numbers.forEach((number) => counts.set(number, (counts.get(number) ?? 0) + 1)));
  return [...counts.entries()];
}

// Display-only excerpts. Importing and editing always use the complete prompt.
export function promptExcerpt(prompt: string) {
  const sentences = prompt.trim().split(/[。！？；\n]+/).map((text) => text.trim()).filter(Boolean)
    .filter((text) => !/^(?:参考\s*[@＠]图\s*\d+(?:[、，,\s和及]*[@＠]图\s*\d+)*|生成时上传.*|商品图参考：[@＠]图\d+)$/.test(text));
  const lead = (sentences[0] ?? prompt.trim().split(/[。！？；\n]+/)[0]).replace(/^只?生成(?:一|1)张\s*/, '')
    .replace(/^(?:画幅|宽高比|图片比例)[ \t]*[:：为]?[ \t]*[1-9]\d?[:：][1-9]\d?(?!\d)\s*(?:的\s*)?/, '')
    .replace(/^[1-9]\d?[:：][1-9]\d?\s*/, '').replace(/^(?:方形|横向|竖向|纵向|横版|竖版)\s*/, '')
    .replace(/^纯白底/, '白底');
  const [first, ...rest] = lead.split(/[，,]/);
  const title = /正视图.*侧视图.*俯视图/.test(lead) ? '三视图'
    : first === '成品图' && prompt.includes('卖点') ? '卖点排版图' : first || '空提示词';
  return { title, summary: rest.join('，') || sentences.slice(1).join('。') };
}

const shape = '方形|横向|竖向|纵向|横版|竖版';
const opening = '(^|[。！？；\\n][ \\t]*)((?:只?生成(?:一|1)张[ \\t]*)?)';
const namedRatio = '(?:画幅|宽高比|图片比例)[ \\t]*[:：为]?[ \\t]*';
const ratioToken = '[1-9][0-9]?[:：][1-9][0-9]?(?![0-9])';
const ratioWithShape = new RegExp(
  `${opening}((?:${namedRatio})?)${ratioToken}([ \\t]*)(${shape})`, 'g',
);
const standaloneShape = new RegExp(
  `${opening}(${shape})(?=[ \\t]*(?:纯白底|白底|商品|成品|画幅|画面|图片|静物|特写|手持|容量|[，。；]|$))`, 'g',
);
const labelledRatio = new RegExp(`${opening}(${namedRatio})${ratioToken}`, 'g');
const bareRatio = new RegExp(
  `${opening}${ratioToken}(?=[ \\t]*(?:纯白底|白底|画幅|商品|成品|图片|构图))`, 'g',
);

export function syncImageRatio(prompt: string, ratio: PromptImageSize['ratio']) {
  const [width, height] = ratio.split(':').map(Number);
  const orientation = width === height ? '方形' : width < height ? '竖向' : '横向';
  return prompt
    .replace(ratioWithShape, (_match, boundary, prefix, label, space) =>
      `${boundary}${prefix}${label}${ratio}${space || ' '}${orientation}`)
    .replace(standaloneShape, (_match, boundary, prefix) => `${boundary}${prefix}${orientation}`)
    .replace(labelledRatio, (_match, boundary, prefix, label) => `${boundary}${prefix}${label}${ratio}`)
    .replace(bareRatio, (_match, boundary, prefix) => `${boundary}${prefix}${ratio}`);
}

export type PromptRepair = {
  key: string;
  source: NonNullable<Draft['batch_import']>;
  productId: string;
  items: Draft[];
  needs: [number, number][];
  affected: number;
};

export function promptRepairs(pending: Draft[], invalidReference?: string): PromptRepair[] {
  const groups = new Map<string, PromptRepair>();
  const broken = pending.find((item) => item.id === invalidReference);
  const brokenNumbers = new Set(broken?.batch_import?.bound_images);
  for (const item of pending) {
    const source = item.batch_import;
    if (!source) continue;
    const sharedSource = source.id === broken?.batch_import?.id && item.product_id === broken.product_id;
    const invalidImages = sharedSource ? (source.bound_images ?? []).filter((number) => brokenNumbers.has(number)) : [];
    const images = [...new Set([...(source.missing_images ?? []), ...invalidImages])];
    if (!images.length) continue;
    const key = `${source.id}/${item.product_id}`;
    const group = groups.get(key) ?? { key, source, productId: item.product_id, items: [], needs: [], affected: 0 };
    group.items.push(item);
    group.affected += 1;
    const counts = new Map(group.needs);
    images.forEach((number) => counts.set(number, (counts.get(number) ?? 0) + 1));
    group.needs = [...counts.entries()];
    groups.set(key, group);
  }
  return [...groups.values()];
}

export async function submissionKey(items: { id: string; expected_version: number }[]) {
  const bytes = new TextEncoder().encode(JSON.stringify([...items].sort(
    (left, right) => left.id.localeCompare(right.id),
  )));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
