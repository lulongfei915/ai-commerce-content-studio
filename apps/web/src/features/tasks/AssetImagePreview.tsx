import { FullscreenOutlined } from '@ant-design/icons';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import { Modal } from '../../shared/ui/Modal';
import './asset-image-preview.css';

type AssetPreviewImage = { src: string; alt: string; label: string };

export function AssetImagePreviewButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="asset-image-expand" aria-label={label} title={label}
      aria-haspopup="dialog" onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        onClick();
      }}>
      <FullscreenOutlined aria-hidden="true" />
    </button>
  );
}

export function AssetImageLightbox({ image, onClose }: { image: AssetPreviewImage; onClose: () => void }) {
  return (
    <Modal title={`${image.label}预览`} className="asset-image-lightbox"
      viewport header={null} dismissOnBackdrop onClose={onClose}>
      <CardPreviewImage src={image.src} alt={image.alt} />
    </Modal>
  );
}
