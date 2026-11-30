import { CheckOutlined, ReloadOutlined } from '@ant-design/icons';
import type { XYPosition } from '@xyflow/react';
import { useState } from 'react';

import type { Product } from '../products/api';
import { photoPreviewUrl } from '../products/preview';
import { purposeLabel } from '../tasks/api';
import { CanvasPanel } from './CanvasPanel';

export type ImagePurpose = 'main' | 'detail';

export function CanvasAddPicker({
  products, product, purposes, photos, added, stage, point, origin, busy, onClose,
  onChooseProduct, onChoosePurpose, onAddPhotos, onProductDetails,
}: {
  products: Product[];
  product?: Product;
  purposes: ImagePurpose[];
  photos: boolean;
  added: Set<string>;
  stage: HTMLElement;
  point?: XYPosition;
  origin?: HTMLElement;
  busy: boolean;
  onClose: () => void;
  onChooseProduct: (productId: string) => void;
  onChoosePurpose: (purpose: ImagePurpose) => void;
  onAddPhotos: (ids: string[]) => void;
  onProductDetails?: () => void;
}) {
  const choosePhotos = product && photos;
  const title = !product ? '选择商品 SKU' : photos ? '添加商品素材' : '选择图片用途';
  return (
    <CanvasPanel title={title} stage={stage} point={point} trigger={origin} busy={busy}
      onClose={onClose} editor={false} nonmodal compact={!choosePhotos}>
      {choosePhotos ? (
        <ProductPhotos key={product.id} product={product} added={added} busy={busy}
          onAdd={onAddPhotos} onProductDetails={onProductDetails} />
      ) : (
        <div className="canvas-choice-list">
          {!product ? products.map((item) => (
            <button key={item.id} type="button" data-canvas-choice disabled={busy}
              onClick={() => onChooseProduct(item.id)}>
              {item.sku} · {item.name}
            </button>
          )) : purposes.map((purpose) => (
            <button key={purpose} type="button" data-canvas-choice disabled={busy}
              onClick={() => onChoosePurpose(purpose)}>
              {purposeLabel[purpose]}
            </button>
          ))}
          {!product && !products.length && <p className="work-muted">任务暂无商品</p>}
        </div>
      )}
    </CanvasPanel>
  );
}

function ProductPhotos({ product, added, busy, onAdd, onProductDetails }: {
  product: Product;
  added: Set<string>;
  busy: boolean;
  onAdd: (ids: string[]) => void;
  onProductDetails?: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const pending = selected.filter((id) => !added.has(id));
  return (
    <div className="canvas-photo-browser">
      <div className="canvas-photo-summary">
        <strong>{product.sku} · {product.name}</strong>
        <span>{product.photos.length} 张实拍</span>
      </div>
      {product.photos.length ? (
        <>
          <div className="canvas-photo-picker">
            {product.photos.map((photo, index) => {
              const id = `upload:${photo.file_id}`;
              const exists = added.has(id);
              const label = `实拍 ${index + 1} · V${photo.version}`;
              return (
                <div key={id} className="canvas-photo-tile">
                  <PhotoThumbnail src={photoPreviewUrl(product.id, photo.file_id)} />
                  <button type="button" disabled={exists || busy} aria-pressed={pending.includes(id)}
                    onClick={() => {
                      if (product.photos.length === 1) onAdd([id]);
                      else setSelected((current) => current.includes(id)
                        ? current.filter((value) => value !== id) : [...current, id]);
                    }}>
                    <span>{label}</span>
                    {exists ? <span className="canvas-photo-mark">已添加</span> :
                      pending.includes(id) && <CheckOutlined className="canvas-photo-mark" aria-hidden="true" />}
                  </button>
                </div>
              );
            })}
          </div>
          {product.photos.length > 1 && (
            <footer className="work-actions">
              <button type="button" className="work-primary" disabled={!pending.length || busy}
                onClick={() => onAdd(pending)}>
                添加 {pending.length} 项
              </button>
            </footer>
          )}
        </>
      ) : (
        <div className="canvas-photo-empty">
          <p className="work-muted">该 SKU 暂无商品实拍</p>
          {onProductDetails && <button type="button" onClick={onProductDetails}>查看商品资料</button>}
        </div>
      )}
    </div>
  );
}

function PhotoThumbnail({ src }: { src: string }) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="canvas-photo-thumbnail">
      {status === 'failed' ? (
        <button type="button" aria-label="重试加载实拍" title="重试加载实拍" onClick={() => {
          setAttempt((value) => value + 1);
          setStatus('loading');
        }}>
          <ReloadOutlined aria-hidden="true" />
        </button>
      ) : (
        <img key={attempt} src={src} alt="" loading="lazy" data-loaded={status === 'loaded'}
          onLoad={() => setStatus('loaded')} onError={() => setStatus('failed')} />
      )}
    </div>
  );
}
