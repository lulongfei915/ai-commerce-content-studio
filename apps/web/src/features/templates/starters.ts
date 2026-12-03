import { defaults } from '../creation/api';
import type { Template, TemplateContent } from './api';
import shoeStudio from './samples/floating-sneaker.jpg';
import shoeScene from './samples/everyday-jacket.jpg';
import shoeDetail from './samples/whole-to-detail.jpg';
import shoeFeature from './samples/warm-vintage.jpg';
import beautyScene from './samples/botanical-light.jpg';
import beautyStudio from './samples/soft-color-blocks.jpg';

const starterImages = [
  {
    id: 'white', name: '白底主图', purpose: 'main',
    photos: '商品正面及 45° 实拍，包含完整轮廓与清晰标签',
    prompt: '将实拍背景替换为纯白，保持商品原朝向和比例。完整保留商品轮廓，四边均匀留白；仅保留自然接触阴影，画面无道具、贴纸或新增文字。',
    check: '核对白底、商品完整入画、标签与颜色准确',
    samples: { apparel: shoeStudio, beauty: beautyStudio },
  },
  {
    id: 'scene', name: '场景主图', purpose: 'main',
    photos: '一张清晰全貌实拍，补充与预期陈列角度相符的侧面照',
    prompt: '将商品放在适合已确认使用场景的真实环境中。保持商品完整、清晰且醒目；背景道具简洁，不遮挡标识，不暗示资料中没有的用途。',
    check: '场景与已确认用途相符，比例真实，主体无遮挡',
    samples: { apparel: shoeScene, beauty: beautyScene },
  },
  {
    id: 'detail', name: '细节特写', purpose: 'detail',
    photos: '一张全貌实拍，另附同 SKU 的目标部位近照',
    prompt: '以实拍中可辨认的一个细节为视觉中心，用柔和侧光展现已有材质和结构。保留局部真实纹理与颜色；没有实拍依据的细节留白。',
    check: '对照实拍核对纹理、部件、做工及细节位置',
    samples: { apparel: shoeDetail, beauty: beautyStudio },
  },
  {
    id: 'feature', name: '卖点图', purpose: 'detail',
    photos: '商品全貌、卖点对应部位实拍、经确认的卖点事实',
    prompt: '突出一项能在实拍和商品事实中同时确认的卖点。用主体加局部聚焦建立层次，留出后期排版空间，画面内不渲染营销文字或功效数据。',
    check: '卖点有事实和实拍的依据，画面无虚构功效或认证',
    samples: { apparel: shoeFeature, beauty: beautyScene },
  },
] as const;

export function starterSample(id: string) {
  for (const starter of starterImages) {
    for (const category of ['apparel', 'beauty'] as const) {
      if (id === `preset-${category}-photo-${starter.id}`)
        return { image: starter.samples[category], photos: starter.photos };
    }
  }
}

export function newTemplate(category: TemplateContent['category']): TemplateContent {
  return {
    name: '',
    category,
    purpose: 'main',
    prompt: '以{{商品名称}}实拍为主体，保持{{商品事实}}，柔和光线、干净背景。',
    parameters: { ...defaults, resolution: '2K' },
    check_rules: ['商品一致性必检', '人物一致性（有人物时）', '场景一致性'],
  };
}

export function matchesTemplate(
  template: Template,
  filters: {
    query: string;
    category: string;
    media: string;
    state: string;
  },
) {
  const { query, category, media, state } = filters;
  let status = 'draft';
  if (!template.version) status = 'preset';
  else if (template.published_version) status = template.enabled ? 'published' : 'disabled';
  if (state && state !== status) return false;
  return [template.content, template.published_content].some(
    (content) =>
      content &&
      content.name.toLowerCase().includes(query.trim().toLowerCase()) &&
      (!category || content.category === category) &&
      (!media || media === (content.purpose === 'video' ? 'video' : 'image')),
  );
}

export function starterTemplates(): Template[] {
  const legacy = (['apparel', 'beauty'] as const).flatMap((category) =>
    (['main', 'detail', 'video'] as const).map((purpose): Template => {
      const group = category === 'apparel' ? '鞋服' : '美妆个护';
      const name =
        purpose === 'main'
          ? category === 'apparel'
            ? '轻行系列 · 简约棚拍'
            : '自然植感 · 包装展示'
          : `${group} · ${purpose === 'video' ? '商品视频' : '细节展示'}`;
      return {
        id: `preset-${category}-${purpose}`,
        version: 0,
        published_version: null,
        enabled: false,
        has_unpublished_changes: false,
        content: {
          name,
          category,
          purpose,
          parameters: { ...defaults, resolution: '2K', count: 2 },
          video_parameters:
            purpose === 'video'
              ? { model: 'seedance-2.0', ratio: '9:16', resolution: '720p', duration: 5, count: 1 }
              : null,
          prompt:
            purpose === 'video'
              ? '先展示商品全貌，再平稳过渡到已确认的细节。保持实拍中的商品颜色和结构。'
              : '以商品实拍为主体，使用简洁背景和柔和侧光，保留真实颜色、轮廓与细节。',
          check_rules: ['商品一致性必检', '人物一致性（有人物时）', '场景一致性'],
          case_ids: [],
        },
      };
    }),
  );
  const imaging: Template[] = (['apparel', 'beauty'] as const).flatMap((category) =>
    starterImages.map((starter) => ({
      id: `preset-${category}-photo-${starter.id}`,
      version: 0,
      published_version: null,
      enabled: false,
      has_unpublished_changes: false,
      content: {
        ...newTemplate(category),
        name: `${category === 'apparel' ? '鞋服' : '美妆个护'} · ${starter.name}`,
        purpose: starter.purpose,
        prompt: `以{{商品名称}}实拍为准，遵循{{商品事实}}。${starter.prompt}`,
        check_rules: ['对照实拍核对颜色、轮廓、数量及品牌标识', starter.check],
        case_ids: [],
      },
    })),
  );
  return [...imaging, ...legacy];
}
