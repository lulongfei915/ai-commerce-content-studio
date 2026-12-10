import {
  EditOutlined, EyeOutlined, PictureOutlined, RetweetOutlined, ScanOutlined, ScissorOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Product } from '../products/api';
import { starterSample } from '../templates/starters';
import beautySpecification from '../templates/samples/beauty-specification.jpg';
import cupBenefit from '../templates/samples/cup-benefit.jpg';
import cupDetail from '../templates/samples/cup-detail.jpg';
import cupSpecification from '../templates/samples/cup-specification.jpg';
import headphoneBenefit from '../templates/samples/headphone-benefit.jpg';
import headphoneDetail from '../templates/samples/headphone-detail.jpg';
import headphoneSpecification from '../templates/samples/headphone-specification.jpg';
import specification from '../templates/samples/specification.jpg';
import type { Draft } from './api';
import type { ToolKind } from './quickTools/api';
import { toolLabels } from './quickTools/api';
import './quick-shortcuts.css';

type Starter = { label: string; text: string; image?: string };

const detailSubjects: Record<Product['category'], string> = {
  apparel: '面料纹理、缝线或版型细节',
  beauty: '包装表面、瓶身标签或开口结构',
  home: '材质纹理、接合处或使用部件',
  digital: '外壳纹理、接口或按键布局',
};

const detailSamples = {
  home: { benefit: cupBenefit, evidence: cupDetail, specification: cupSpecification },
  digital: { benefit: headphoneBenefit, evidence: headphoneDetail, specification: headphoneSpecification },
};

const toolIcons = {
  'image-reverse': ScanOutlined,
  'video-reverse': ScanOutlined,
  'image-edit': EditOutlined,
  'video-remake': RetweetOutlined,
  'video-edit': ScissorOutlined,
};

function starters(product: Product, purpose: Draft['purpose']): Starter[] {
  const subject = detailSubjects[product.category];
  const sample = (id: string) => starterSample(`preset-${product.category}-photo-${id}`)?.image;
  if (purpose === 'main') return [
    { label: '简洁棚拍', text: '干净的浅色背景和柔和自然光，突出商品轮廓与真实颜色。', image: sample('white') },
    { label: '生活场景', text: '选择符合实际用途的使用场景，自然光，商品主体清晰。', image: sample('scene') },
    { label: '整体构图', text: '完整展示商品，四边留白，保留自然接触阴影，画面简洁。' },
  ];
  if (purpose === 'detail') {
    const detail = product.category === 'home' || product.category === 'digital'
      ? detailSamples[product.category]
      : {
        benefit: sample('white'),
        evidence: sample('feature'),
        specification: product.category === 'apparel' ? specification : beautySpecification,
      };
    return [
      {
        label: '单卖点展示', text: '以商品全貌为视觉中心，突出一项已确认的卖点（{{确认卖点}}），为后期排版留白。',
        image: detail.benefit,
      },
      {
        label: '卖点证据图', text: `围绕已确认的卖点（{{确认卖点}}），近景展示实拍可辨认的${subject}，保留真实颜色和质感。`,
        image: detail.evidence,
      },
      {
        label: '规格说明图', text: '把商品与已确认的规格信息分区排版。在预留的标注区只使用当前商品的规格（{{确认规格}}）。',
        image: detail.specification,
      },
    ];
  }
  return [
    { label: '产品卖点演示', text: '平稳环绕展示商品全貌，再用近景演示一项已确认的卖点（{{确认卖点}}）。' },
    { label: '商品细节展示', text: `镜头缓慢推进，展现实拍可见的${subject}。` },
    { label: '使用场景演示', text: '在符合商品实际用途的场景中展示使用过程，从环境全景切到商品近景。' },
  ];
}

function StarterButton({ item, prompt, current, disabled, onChoose }: {
  item: Starter; prompt: string; current: string; disabled: boolean; onChoose: () => void;
}) {
  const [preview, setPreview] = useState(false);
  const timer = useRef<number>();
  const anchor = useRef<HTMLDivElement>(null);
  const example = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);
  const id = useId();
  const active = item.image && preview && !disabled;
  function hide() {
    window.clearTimeout(timer.current);
    setPreview(false);
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!active) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setPreview(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [active]);
  useLayoutEffect(() => {
    if (!active) return;
    function place() {
      if (!anchor.current || !example.current) return;
      const left = anchor.current.getBoundingClientRect().left;
      const rightLimit = document.documentElement.clientWidth - example.current.offsetWidth - 8;
      setOffset(Math.max(8, Math.min(left, rightLimit)) - left);
    }
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [active]);
  return (
    <div ref={anchor} className="quick-starter" onPointerEnter={(event) => {
      if (event.pointerType !== 'touch' && item.image && !disabled) {
        timer.current = window.setTimeout(() => setPreview(true), 350);
      }
    }} onPointerLeave={(event) => {
      if (event.pointerType !== 'touch') hide();
    }} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) hide();
    }} onKeyDown={(event) => {
      if (event.key === 'Escape' && active) {
        event.stopPropagation();
        hide();
      }
    }}>
      <button type="button" className="quick-starter-action" data-thumbnail={Boolean(item.image)}
        disabled={disabled} aria-pressed={current === prompt}
        aria-describedby={active ? id : undefined} onFocus={() => item.image && setPreview(true)}
        onClick={() => { hide(); onChoose(); }}>
        {item.image && <img className="quick-starter-thumb" src={item.image} alt="" />}
        {item.label}
      </button>
      {item.image && <button className="quick-starter-peek" type="button" disabled={disabled}
        aria-label={`预览${item.label}`} aria-expanded={Boolean(active)}
        onClick={() => { window.clearTimeout(timer.current); setPreview(!preview); }}>
        <EyeOutlined aria-hidden="true" />
      </button>}
      {active && <div ref={example} className="quick-starter-example" role="tooltip" id={id}
        style={{ translate: `${offset}px 0` }}>
        <div className="quick-starter-example-heading"><strong>{item.label}</strong><span>示例效果</span></div>
        <img src={item.image} alt={`${item.label}示例`} />
      </div>}
    </div>
  );
}

export function QuickShortcuts({ product, purpose, current, disabled, featuredButton, toolsButton,
  onStarter, onFeatured, onTool,
}: {
  product: Product; purpose: Draft['purpose']; current: string; disabled: boolean;
  featuredButton: RefObject<HTMLButtonElement>; toolsButton: RefObject<HTMLButtonElement>;
  onStarter: (prompt: string) => void; onFeatured: () => void; onTool: (kind: ToolKind) => void;
}) {
  const [menu, setMenu] = useState(false);
  const toolMenu = useRef<HTMLDivElement>(null);
  const menuItems = useRef<(HTMLButtonElement | null)[]>([]);
  const firstItem = useRef(0);
  const menuId = useId();
  useLayoutEffect(() => {
    if (menu && !disabled) menuItems.current[firstItem.current]?.focus();
  }, [menu, disabled]);
  useEffect(() => {
    if (!menu) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !toolMenu.current?.contains(event.target)) setMenu(false);
    }
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [menu]);
  const video = purpose === 'video';
  const tools: ToolKind[] = video
    ? ['video-reverse', 'video-remake', 'video-edit']
    : ['image-reverse', 'image-edit'];
  return <div className="quick-shortcut-row">
    <div className="studio-shortcuts">
      <div className="quick-starter-group" aria-label="快捷提示词">
        {starters(product, purpose).slice(0, 3).map((item) => {
          const prompt = `以${product.name}为主体。${item.text}`;
          return <StarterButton key={`${product.id}:${item.label}`} {...{ item, prompt, current, disabled }}
            onChoose={() => onStarter(prompt)} />;
        })}
      </div>
      <div className="quick-assistance-group" aria-label="快捷辅助入口">
        <button ref={featuredButton} type="button" aria-disabled={disabled || undefined}
          aria-haspopup="dialog" onClick={() => !disabled && onFeatured()}>
          <PictureOutlined aria-hidden="true" /> 精选案例
        </button>
        <div ref={toolMenu} className="quick-tool-anchor" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false);
        }}>
          <button ref={toolsButton} type="button" disabled={disabled} aria-haspopup="menu"
            aria-controls={menuId} aria-expanded={menu && !disabled} onClick={() => {
              firstItem.current = 0;
              setMenu(!menu);
            }} onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                firstItem.current = event.key === 'ArrowDown' ? 0 : tools.length - 1;
                if (menu) menuItems.current[firstItem.current]?.focus();
                else setMenu(true);
              }
            }}>
            <ToolOutlined aria-hidden="true" /> 快捷工具
          </button>
          {menu && !disabled && <div role="menu" aria-label="适用工具" id={menuId} className="quick-tool-menu"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation();
                event.preventDefault();
                setMenu(false);
                toolsButton.current?.focus();
                return;
              }
              const from = menuItems.current.findIndex((item) => item === event.target);
              const count = tools.length;
              const next = ({
                ArrowUp: (from + count - 1) % count, ArrowDown: (from + 1) % count, Home: 0, End: count - 1,
              } as Record<string, number>)[event.key];
              if (next === undefined) return;
              event.preventDefault();
              menuItems.current[next]?.focus();
            }}>
            {tools.map((kind, index) => {
              const Icon = toolIcons[kind];
              return <button key={kind} type="button" role="menuitem" tabIndex={-1}
                ref={(node) => { menuItems.current[index] = node; }}
                onClick={() => { setMenu(false); onTool(kind); }}>
                <Icon aria-hidden="true" /> {toolLabels[kind]}
              </button>;
            })}
          </div>}
        </div>
      </div>
    </div>
  </div>;
}
