import { useState } from 'react';
import { Modal } from '../../shared/ui/Modal';
import { nodePreview, type CanvasNode } from './api';

export function CanvasImagePreview({ node, taskId, onClose }: {
  node: CanvasNode; taskId: string; onClose: () => void;
}) {
  const [fallback, setFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!node.file_version) return null;
  const result = node.kind === 'result';
  const thumbnail = nodePreview(taskId, node.id, node.file_version, node.source_version ?? undefined);
  const detailed = result && !fallback;
  const src = detailed ? `${thumbnail}&detailed=true` : thumbnail;

  return (
    <Modal title={result ? '图片结果预览' : '素材预览'} className="canvas-image-lightbox"
      onClose={onClose} dismissOnBackdrop viewport header={<span aria-hidden="true" />}>
      {!loaded && !failed && <p role="status">正在加载图片</p>}
      {failed && <p role="status">预览加载失败</p>}
      {!failed && <img key={src} src={src} hidden={!loaded}
        alt={result ? '生成图片' : '图片素材'}
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (detailed) {
            setLoaded(false);
            setFallback(true);
          } else {
            setFailed(true);
          }
        }} />}
    </Modal>
  );
}
