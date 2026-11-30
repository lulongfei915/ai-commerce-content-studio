import { useRef, useState } from 'react';
import {
  CameraOutlined, CheckOutlined, CloseOutlined, PictureOutlined, PlusOutlined, UploadOutlined, VideoCameraOutlined,
} from '@ant-design/icons';
import { Dropdown } from 'antd';
import { Modal } from '../../shared/ui/Modal';
import type { Product } from '../products/api';
import { photoPreviewUrl } from '../products/preview';
import { referencePreview, type Draft, type Reference } from './api';

export function QuickMaterialMenu({ disabled, onPhotos, onCases, onUpload, label }: {
  disabled: boolean;
  onPhotos: () => void;
  onCases?: () => void;
  onUpload: () => void;
  label?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <Dropdown
      trigger={['click']}
      placement="bottomLeft"
      autoFocus
      disabled={disabled}
      open={open && !disabled}
      onOpenChange={setOpen}
      overlayClassName="studio-material-menu"
      getPopupContainer={(node) => node.closest('dialog') ?? document.body}
      menu={{
        'aria-label': '添加素材',
        items: [
          { key: 'photos', icon: <CameraOutlined aria-hidden="true" />, label: '选择商品实拍' },
          ...(onCases ? [{ key: 'cases', icon: <PictureOutlined aria-hidden="true" />, label: '从案例灵感选取' }] : []),
          { key: 'upload', icon: <UploadOutlined aria-hidden="true" />, label: '本地上传' },
        ],
        onClick: ({ key }) => {
          setOpen(false);
          trigger.current?.focus();
          if (key === 'photos') onPhotos();
          if (key === 'cases') onCases?.();
          if (key === 'upload') onUpload();
        },
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={label ? 'batch-plain' : 'studio-reference'}
        aria-label={label ?? '参考素材'}
        title="添加素材"
        aria-haspopup="menu"
        aria-expanded={open && !disabled}
        disabled={disabled}
      >
        <PlusOutlined aria-hidden="true" />
        {label}
      </button>
    </Dropdown>
  );
}

export function QuickPhotoPicker({
  product, references, busy, error, onClose, onAdd, onUpload,
}: {
  product: Product;
  references: Reference[];
  busy: boolean;
  error?: string;
  onClose: () => void;
  onAdd: (photos: Product['photos']) => void;
  onUpload: () => void;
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
                      : [...items, photo.file_id])}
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
}: {
  draft: Draft;
  references: Reference[];
  label: (ref: Reference) => string;
  disabled: boolean;
  remove: (ref: Reference) => void;
}) {
  if (!references.length) return null;
  return (
    <ul className="studio-materials" aria-label="本次生成素材">
      {references.map((ref) => (
        <li key={ref.id}>
          {ref.media === 'video' ? (
            <span className="studio-material-icon" role="img" aria-label={label(ref)}>
              <VideoCameraOutlined aria-hidden="true" />
            </span>
          ) : (
            <img src={referencePreview(draft, ref)} alt={label(ref)} />
          )}
          {ref.origin === 'independent' && (
            <button
              type="button"
              disabled={disabled}
              aria-label={`移除${label(ref)}`}
              title={`移除${label(ref)}`}
              onClick={() => remove(ref)}
            >
              <CloseOutlined aria-hidden="true" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
