import { useRef, useState } from 'react';
import {
  CameraOutlined, CheckOutlined, CloseOutlined, FolderOpenOutlined, PictureOutlined, PlusOutlined,
  SettingOutlined, ToolOutlined, UploadOutlined, VideoCameraOutlined,
} from '@ant-design/icons';
import { Dropdown, Popover } from 'antd';
import { Modal } from '../../shared/ui/Modal';
import type { Product } from '../products/api';
import { photoPreviewUrl } from '../products/preview';
import { referencePreview, usageLabel, type Draft, type Reference } from './api';
import { toolLabels, type ToolKind } from './quickTools/api';
import './quick-materials.css';

const materialPopup = (node: HTMLElement) => node.closest('dialog') ?? document.body;

export function QuickMaterialMenu({ disabled, onPhotos, onCases, onUpload, onResults, onLibrary, onCompanyAssets,
  canvas, label, ariaLabel }: {
  disabled: boolean;
  onPhotos: () => void;
  onCases?: () => void;
  onUpload: () => void;
  onResults?: (trigger: HTMLButtonElement | null) => void;
  onLibrary?: () => void;
  onCompanyAssets?: () => void;
  canvas?: 'image' | 'video';
  label?: string;
  ariaLabel?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const expanded = open && !disabled;
  const menuLabel = label ?? (canvas ? '添加参考' : '参考素材');
  return (
    <Dropdown
      trigger={['click']}
      placement={canvas ? 'bottomLeft' : 'topLeft'}
      autoFocus
      disabled={disabled}
      open={expanded}
      onOpenChange={setOpen}
      overlayClassName={canvas ? 'composer-material-menu composer-upload-menu' : 'studio-material-menu'}
      getPopupContainer={materialPopup}
      menu={{
        'aria-label': '添加素材',
        items: [
          { key: 'photos', icon: <CameraOutlined aria-hidden="true" />, label: '选择商品实拍' },
          ...(onCases ? [{ key: 'cases', icon: <PictureOutlined aria-hidden="true" />, label: '从案例灵感选取' }] : []),
          { key: 'upload', icon: <UploadOutlined aria-hidden="true" />, label: '本地上传' },
          ...(onResults ? [{
            key: 'results', icon: <FolderOpenOutlined aria-hidden="true" />,
            label: '任务作品',
          }] : []),
          ...(onLibrary ? [{
            key: 'library', icon: <FolderOpenOutlined aria-hidden="true" />, label: '资产库',
          }] : []),
          ...(onCompanyAssets ? [{
            key: 'company-assets', icon: <FolderOpenOutlined aria-hidden="true" />, label: '公司素材',
          }] : []),
        ],
        onClick: ({ key }) => {
          setOpen(false);
          trigger.current?.focus();
          if (key === 'photos') onPhotos();
          if (key === 'cases') onCases?.();
          if (key === 'upload') onUpload();
          if (key === 'results') onResults?.(trigger.current);
          if (key === 'library') onLibrary?.();
          if (key === 'company-assets') onCompanyAssets?.();
        },
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={canvas ? undefined : 'studio-reference'}
        aria-label={ariaLabel ?? menuLabel}
        title="添加参考"
        aria-haspopup="menu"
        aria-expanded={expanded}
        data-material-open={canvas && expanded ? true : undefined}
        disabled={disabled}
      >
        <PlusOutlined aria-hidden="true" />
        {label ?? (canvas && '添加参考')}
      </button>
    </Dropdown>
  );
}

export function QuickPhotoPicker({
  product, references, busy, error, onClose, onAdd, onUpload, single = false,
}: {
  product: Product;
  references: Reference[];
  busy: boolean;
  error?: string;
  onClose: () => void;
  onAdd: (photos: Product['photos']) => void;
  onUpload: () => void;
  single?: boolean;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const attached = new Set(references.map((ref) => ref.file_id));
  const pending = product.photos.filter((photo) =>
    selected.includes(photo.file_id) && !attached.has(photo.file_id));
  return (
    <Modal title="选择商品实拍" className="studio-photo-dialog" busy={busy} onClose={onClose}>
      <div className="work-form">
        <p className="studio-photo-context"><strong>{product.name}</strong> · {product.sku}</p>
        {error && <p role="alert" className="work-error">{error}</p>}
        {product.photos.length ? (
          <>
            <div className="studio-material-choices" role="group" aria-label="当前商品实拍">
              {product.photos.map((photo, index) => {
                const added = attached.has(photo.file_id);
                const checked = added || selected.includes(photo.file_id);
                return (
                  <button
                    key={photo.file_id}
                    type="button"
                    disabled={busy || added}
                    aria-pressed={checked}
                    aria-label={`实拍 ${index + 1}${added ? ' · 已添加' : ''}`}
                    onClick={() => setSelected((items) => items.includes(photo.file_id)
                      ? items.filter((item) => item !== photo.file_id)
                      : single ? [photo.file_id] : [...items, photo.file_id])}
                  >
                    <img src={photoPreviewUrl(product.id, photo.file_id)} alt="" />
                    {checked && <span className="studio-photo-check"><CheckOutlined aria-hidden="true" /></span>}
                  </button>
                );
              })}
            </div>
            <footer className="work-actions">
              <button type="button" disabled={busy} onClick={onClose}>取消</button>
              <button type="button" className="work-primary" disabled={busy || !pending.length}
                onClick={() => onAdd(pending)}>
                {busy ? '正在添加…' : pending.length ? `添加 ${pending.length} 张` : '添加实拍'}
              </button>
            </footer>
          </>
        ) : (
          <>
            <p className="work-muted">当前商品暂无实拍。</p>
            <footer className="work-actions">
              <button type="button" disabled={busy} onClick={onClose}>取消</button>
              <button type="button" className="work-primary" disabled={busy} onClick={onUpload}>
                <UploadOutlined aria-hidden="true" /> 本地上传
              </button>
            </footer>
          </>
        )}
      </div>
    </Modal>
  );
}

export function SelectedQuickMaterials({
  draft,
  references,
  label,
  disabled,
  remove,
  updateUsage,
  compact,
  onTool,
}: {
  draft: Draft;
  references: Reference[];
  label: (ref: Reference) => string;
  disabled: boolean;
  remove: (ref: Reference) => void;
  updateUsage?: (ref: Reference, usage: string) => void;
  compact?: boolean;
  onTool?: (ref: Reference, kind: ToolKind, trigger: HTMLElement) => void;
}) {
  const toolTriggers = useRef(new Map<string, HTMLButtonElement>());
  if (!references.length) return null;
  return (
    <ul className={`studio-materials${compact ? ' studio-materials-compact' : ''}`} aria-label="本次生成素材">
      {references.map((ref) => {
        const tools: ToolKind[] = ref.media === 'video'
          ? ['video-reverse', 'video-remake', 'video-edit'] : ['image-reverse', 'image-edit'];
        const thumbnail = (
          <li key={ref.id} title={!compact || ref.media === 'video' ? ref.label : undefined}>
            {ref.media === 'video' ? (
              <span className="studio-material-icon" role="img" aria-label={label(ref)}>
                <VideoCameraOutlined aria-hidden="true" />
              </span>
            ) : <img src={referencePreview(draft, ref)} alt={label(ref)} />}
            {ref.origin === 'independent' && (
              <button
                type="button"
                className="studio-material-remove"
                disabled={disabled}
                aria-label={`移除${label(ref)}`}
                title={`移除${label(ref)}`}
                onClick={() => remove(ref)}
              >
                <CloseOutlined aria-hidden="true" />
              </button>
            )}
            {onTool && (
              <Dropdown trigger={['click']} placement="bottomLeft" autoFocus
                getPopupContainer={materialPopup} menu={{
                  items: tools.map((key) => ({ key, label: toolLabels[key] })),
                  onClick: ({ key, domEvent }) => {
                    domEvent.stopPropagation();
                    const trigger = toolTriggers.current.get(ref.id);
                    if (trigger) onTool(ref, key as ToolKind, trigger);
                  },
                }}>
                <button type="button" className="studio-material-tool" disabled={disabled}
                  ref={(node) => {
                    if (node) toolTriggers.current.set(ref.id, node);
                    else toolTriggers.current.delete(ref.id);
                  }} aria-haspopup="menu" aria-label={`${label(ref)} 快捷工具`}>
                  <ToolOutlined aria-hidden="true" />
                </button>
              </Dropdown>
            )}
            {updateUsage && ref.origin === 'independent' && (
              <Dropdown trigger={['click']} placement="bottomLeft" autoFocus
                overlayClassName="studio-material-menu" getPopupContainer={materialPopup}
                menu={{
                  'aria-label': `${label(ref)} 用途`,
                  selectable: true,
                  selectedKeys: [ref.usage ?? 'expression'],
                  items: Object.entries(usageLabel)
                    .filter(([usage]) => usage === ref.usage || (usage !== 'product' &&
                      (draft.purpose === 'video' || !['first_frame', 'last_frame'].includes(usage))))
                    .map(([key, label]) => ({ key, label })),
                  onClick: ({ key }) => {
                    if (key !== (ref.usage ?? 'expression')) updateUsage(ref, key);
                  },
                }}>
                <button type="button" className="studio-material-usage" disabled={disabled}
                  aria-haspopup="menu" aria-label={`${label(ref)} 用途`}
                  title={usageLabel[ref.usage ?? 'expression']}>
                  <SettingOutlined aria-hidden="true" />
                </button>
              </Dropdown>
            )}
          </li>
        );
        return compact && ref.media === 'image' ? (
          <Popover key={ref.id} placement="bottomLeft" trigger="hover" mouseEnterDelay={0} mouseLeaveDelay={0}
            overlayClassName="studio-material-preview" getPopupContainer={materialPopup}
            content={<img src={referencePreview(draft, ref)} alt="" />}>
            {thumbnail}
          </Popover>
        ) : thumbnail;
      })}
    </ul>
  );
}
