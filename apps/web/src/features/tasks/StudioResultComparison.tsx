import { useState, type ReactNode } from 'react';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import { Modal } from '../../shared/ui/Modal';
import { statusLabel } from '../canvas/status';
import { AssetImageLightbox, AssetImagePreviewButton } from './AssetImagePreview';
import { comparisonSlots } from './StudioResultActions';

type ComparisonItem = {
  id: string;
  name: string;
  shortName?: string;
  media: string;
  status: string;
  src?: string;
  version?: number | null;
};

export function StudioResultComparison({ items, renderActions, onClose }: {
  items: ComparisonItem[];
  renderActions: (id: string) => ReactNode;
  onClose: () => void;
}) {
  const [enlargedId, setEnlargedId] = useState<string>();
  const enlarged = items.find(({ id }) => id === enlargedId);
  const enlargedName = enlarged?.shortName ?? enlarged?.name;
  return (
    <Modal title="并排对比" className="studio-comparison-dialog studio-dialog-plain-close"
      onClose={onClose} dismissOnBackdrop viewport>
      <div className="studio-comparison">
        {items.map((item, index) => {
          const name = item.shortName ?? item.name;
          const slot = comparisonSlots[index];
          return (
            <div key={item.id} className="studio-comparison-pane">
              <figure>
                <div className="studio-comparison-media">
                  {item.media === 'video'
                    ? <video src={item.src} preload="metadata" controls aria-label={name} />
                    : <>
                      <CardPreviewImage src={item.src} alt={name} />
                      {item.src && <AssetImagePreviewButton label={`预览 ${slot}：${name}`}
                        onClick={() => setEnlargedId(item.id)} />}
                    </>}
                </div>
                <figcaption>
                  <span className="studio-compare-slot" data-filled="true">{slot}</span>
                  <strong title={name}>{name}</strong>
                  <span className="studio-comparison-meta">
                    <span className="review-dialog-status" data-status={item.status}>
                      {item.status === 'example' ? '原型示例' : (statusLabel[item.status] ?? item.status)}
                    </span>
                    {item.version != null && <span className="studio-comparison-version">V{item.version}</span>}
                  </span>
                </figcaption>
              </figure>
              {renderActions(item.id)}
            </div>
          );
        })}
      </div>
      {enlarged?.src && enlargedName && (
        <AssetImageLightbox image={{ src: enlarged.src, alt: enlargedName, label: enlargedName }}
          onClose={() => setEnlargedId(undefined)} />
      )}
    </Modal>
  );
}
