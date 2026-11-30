import { useState } from 'react';
import { PictureOutlined, VideoCameraOutlined } from '@ant-design/icons';

import './reference-thumbnail.css';

export function ReferenceThumbnail({ src, video, onUnavailable }: {
  src?: string;
  video?: boolean;
  onUnavailable?: () => void;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const unavailable = Boolean(src && src === failedSrc);
  return (
    <span className="reference-thumbnail" title={unavailable ? '预览不可用' : undefined}>
      {video ? <VideoCameraOutlined aria-hidden="true" />
        : src && !unavailable ? (
          <img src={src} alt="" loading="lazy" onError={() => {
            setFailedSrc(src);
            onUnavailable?.();
          }} />
        ) : <PictureOutlined aria-hidden="true" />}
    </span>
  );
}
