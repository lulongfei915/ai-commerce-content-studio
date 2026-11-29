import {
  AppstoreAddOutlined,
  AppstoreOutlined,
  ApartmentOutlined,
  CodeSandboxOutlined,
  SafetyCertificateOutlined,
  SlidersOutlined,
  ShoppingOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { CreationEntry } from './entryPreference';

export const creationModes = {
  quick: { label: '快捷生成', detail: '直接生成图片或视频', Icon: ThunderboltOutlined },
  canvas: { label: '画布', detail: '用节点组织参考和结果', Icon: ApartmentOutlined },
  batch: { label: '批量制作', detail: '一次提交多个生成项', Icon: AppstoreOutlined },
} satisfies Record<CreationEntry, { label: string; detail: string; Icon: typeof AppstoreOutlined }>;

export const creationEntries = Object.keys(creationModes) as CreationEntry[];

export const navigation = [
  { view: 'products', label: '商品资料', Icon: ShoppingOutlined },
  { view: 'cases', label: '案例灵感', Icon: AppstoreAddOutlined },
  { view: 'reviews', label: '审核中心', Icon: SafetyCertificateOutlined },
  { view: 'assets', label: '资产与交付', Icon: CodeSandboxOutlined },
  { view: 'templates', label: '公司管理', Icon: SlidersOutlined },
] as const;

export function isCreationEntry(view: string): view is 'quick' | 'canvas' | 'batch' {
  return view === 'quick' || view === 'canvas' || view === 'batch';
}
