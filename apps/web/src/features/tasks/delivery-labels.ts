import type { TaskResult } from '../creation/results';
import { purposeLabel, type Task } from './api';

export function positionLabel(position: Task['positions'][number]) {
  return position.module || (position.purpose === 'main' ? '商品主图' : purposeLabel[position.purpose]);
}

export function assetSpec(asset: TaskResult) {
  const size = asset.width && asset.height ? `${asset.width} × ${asset.height} px` : '';
  const duration = asset.duration ? `${asset.duration} 秒` : '';
  return [size, duration].filter(Boolean).join(' · ');
}
