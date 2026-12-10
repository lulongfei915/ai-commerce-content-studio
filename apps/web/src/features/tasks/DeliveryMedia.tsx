import { useState } from 'react';
import { FileImageOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { resultPreview, type TaskResult } from '../creation/results';

export function DeliveryMedia({ item, play = false, detailed = false, alt = '' }: {
  item: TaskResult;
  play?: boolean;
  detailed?: boolean;
  alt?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = item.previewable && item.file_version
    ? resultPreview(item.task_id, item.version_id, item.file_version, item.version, detailed && item.media === 'image')
    : undefined;
  if (src && !failed && item.media === 'image') {
    return <img alt={alt} src={src} onError={() => setFailed(true)} />;
  }
  if (src && !failed && play && item.media === 'video') {
    return <video aria-label="交付视频" controls preload="metadata" src={src} onError={() => setFailed(true)} />;
  }
  return <span className="delivery-media-placeholder">
    {item.media === 'video' ? <PlayCircleOutlined aria-hidden="true" /> : <FileImageOutlined aria-hidden="true" />}
    {item.media === 'video' && !play && !failed ? '视频' : '暂无预览'}
  </span>;
}
