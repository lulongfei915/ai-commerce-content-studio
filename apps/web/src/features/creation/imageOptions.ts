import type { Capabilities, Reference } from './api';

export const imageCountPresets: readonly number[] = [1, 2, 4, 6];
export const maxImageTotal = 15;
export const imageQualityLabels: Record<string, string> = {
  auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高',
};

export function selectableImageSizes(sizes: Capabilities['sizes']) {
  return sizes.filter(({ resolution }) => resolution === '1K' || resolution === '2K');
}

export function imageReferenceCount(references: Reference[]) {
  return new Set(references.map(({ file_id }) => file_id)).size;
}
