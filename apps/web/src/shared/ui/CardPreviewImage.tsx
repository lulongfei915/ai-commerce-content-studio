import { useState } from 'react';
import { PictureOutlined } from '@ant-design/icons';
import './card-preview-image.css';

export function CardPreviewImage({
  src,
  alt,
  emptyLabel = '暂无预览',
  failedLabel = '图片加载失败',
  loading,
}: {
  src?: string;
  alt: string;
  emptyLabel?: string;
  failedLabel?: string;
  loading?: 'eager' | 'lazy';
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  if (src && src !== failedSrc) {
    return <img loading={loading} src={src} alt={alt} onError={() => setFailedSrc(src)} />;
  }
  return (
    <span className="card-preview-placeholder">
      <PictureOutlined aria-hidden="true" />
      {src ? failedLabel : emptyLabel}
    </span>
  );
}
