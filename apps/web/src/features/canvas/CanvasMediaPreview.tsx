import { useState } from 'react';
import { Modal } from '../../shared/ui/Modal';
import { nodePreview, uploadedImagePreview, type CanvasNode } from './api';

export function CanvasMediaPreview({ node, taskId, onClose }: {
  node: CanvasNode; taskId: string; onClose: () => void;
}) {
  const [fallback, setFallback] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [videoRatio, setVideoRatio] = useState(16 / 9);
  if (!node.file_version) return null;
  const result = node.kind === 'result';
  const thumbnail = nodePreview(taskId, node.id, node.file_version, node.source_version ?? undefined);
  if (node.media === 'video') {
    return (
      <Modal title="视频预览" className="canvas-media-lightbox"
        onClose={onClose} dismissOnBackdrop viewport header={<span aria-hidden="true" />}>
        {failed ? <p role="status">预览加载失败</p> : (
          <video src={thumbnail} controls playsInline preload="metadata"
            aria-label={result ? '生成视频' : '视频素材'}
            style={{ width: `min(100%, 1080px, calc((100dvh - 84px) * ${videoRatio}))` }}
            onLoadedMetadata={({ currentTarget: { videoWidth, videoHeight } }) => {
              if (videoWidth && videoHeight) setVideoRatio(videoWidth / videoHeight);
            }}
            onError={() => setFailed(true)} />
        )}
      </Modal>
    );
  }
  const detailed = result && !fallback;
  const src = detailed ? `${thumbnail}&detailed=true` : uploadedImagePreview(node, thumbnail);

  return (
    <Modal title={result ? '图片结果预览' : '素材预览'} className="canvas-media-lightbox"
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
