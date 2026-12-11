import { ApiError, apiFetchBlob, apiPrefix, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import type { Product } from '../products/api';
import { missingImages } from '../creation/batch-prompt-import';
import { actionError } from '../creation/api';

type Schema = components['schemas'];
export type Generate = Omit<Schema['Generate'], 'count'> & { count?: number };
export type ExpertMedia = Generate['media'];
export type Result = Schema['GenerationResult'];
export type PromptItem = Schema['PromptItem'];
export type ImportInput = Schema['ImportPrompts'];
export type ImportPreview = Schema['ImportPreview'];
export type Draft = Schema['CreationView'];

const base = '/prompt-expert';

export function generatePrompts(input: Generate, token: string) {
  return apiWrite<Result>(base + '/generate', token, input);
}

export function previewImport(id: string, input: ImportInput, token: string) {
  return apiWrite<ImportPreview>(`${base}/${encodeURIComponent(id)}/imports/preview`, token, input);
}

export function confirmImport(id: string, input: ImportInput, token: string) {
  return apiWrite<Draft[]>(`${base}/${encodeURIComponent(id)}/imports`, token, input);
}

export async function downloadPrompts(items: PromptItem[], format: 'md' | 'docx', token: string) {
  const blob = await apiFetchBlob(`${base}/export/${format}`, {
    method: 'POST', headers: { 'X-CSRF-Token': token }, body: JSON.stringify({ items }),
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `提示词专家.${format}`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function expertError(cause: unknown, fallback: string) {
  switch (cause instanceof ApiError ? cause.code : undefined) {
    case 'expert_generation_failed': return '模型暂未返回可用结果，请重试。';
    case 'expert_reference_too_large': return '参考素材超过大小上限，请压缩后重新上传。';
    case 'expert_reference_unreadable': return '无法读取参考素材，请重新上传。';
    case 'assistance_model_not_configured': return '提示词模型尚未配置，请联系管理员。';
    case 'reference_not_ready': return '参考素材已失效，请重新上传。';
    case 'version_conflict': return '目标草稿已更新，请刷新预览后确认。';
    case 'expert_count_mismatch': return '条目数量已变化，请重新生成。';
    case 'delivery_spec_mismatch': return '目标规格与当前提示词或模型不兼容，请更换制作位置。';
    case 'position_unavailable': return '当前制作位置已不可用，请重新选择任务。';
    case 'task_archived': return '任务已归档，请选择其他任务。';
    default: return cause instanceof ApiError && cause.code ? actionError(cause) : fallback;
  }
}

export function imageNumbers(prompts: PromptItem[]) {
  return [...new Set(prompts.flatMap((row) => missingImages(row.prompt)))];
}

export function productPhoto(product: Product, id: string) {
  return `${apiPrefix}/products/${encodeURIComponent(product.id)}/photos/${encodeURIComponent(id)}/preview`;
}

export function moveItem<T>(items: T[], from: number, to: number) {
  const copy = [...items];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}
