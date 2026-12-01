import type { Draft } from './api';
import { referencePattern } from './canvasPromptReferences';

export function batchPrompt(draft: Draft) {
  return draft.prompt.replace(referencePattern, '参考素材').trim().replace(/\s+/g, ' ') || '未填写提示词';
}

export function batchItemTitle(draft: Draft, index: number) {
  return `${String(index + 1).padStart(2, '0')} · ${batchPrompt(draft)}`;
}
