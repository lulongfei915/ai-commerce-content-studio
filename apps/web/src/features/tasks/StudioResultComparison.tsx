import type { ReactNode } from 'react';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import { Modal } from '../../shared/ui/Modal';
import { statusLabel } from '../canvas/status';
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
  return (
    <Modal title="并排对比" className="studio-comparison-dialog studio-dialog-plain-close"
      onClose={onClose} dismissOnBackdrop viewport>
      <div className="studio-comparison">
        {items.map((item, index) => (
          <figure key={item.id}>
            <figcaption>
              <span className="studio-compare-slot" data-filled="true">{comparisonSlots[index]}</span>
              <strong title={item.name}>{item.shortName ?? item.name}</strong>
              <span className="studio-comparison-meta">
                {item.status === 'example' ? '原型示例' : (statusLabel[item.status] ?? item.status)}
                {item.version != null && ` · V${item.version}`}
              </span>
            </figcaption>
            <div className="studio-comparison-media">
              {item.media === 'video'
                ? <video src={item.src} preload="metadata" controls aria-label={item.name} />
                : <CardPreviewImage src={item.src} alt={item.name} />}
            </div>
            {renderActions(item.id)}
          </figure>
        ))}
      </div>
    </Modal>
  );
}
