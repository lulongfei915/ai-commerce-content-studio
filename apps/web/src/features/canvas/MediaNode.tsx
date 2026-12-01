import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { memo, useState, type MouseEvent } from 'react';
import {
  EyeOutlined, LeftOutlined, PictureFilled, PictureOutlined, RightOutlined, VideoCameraOutlined,
} from '@ant-design/icons';

import type { FlowNode } from './graph';
import { CanvasImageActivity } from './CanvasImageActivity';
import { statusLabel } from './status';
import { activeImageStatuses } from '../creation/useImageExecution';

type ImageSize = { width: number; height: number };

function useImageResults(data: FlowNode['data']) {
  const results = data.imageResults ?? [];
  const execution = data.imageJob?.id;
  const [selection, setSelection] = useState<{ id: string; execution?: string }>();
  const selected = selection?.execution === execution
    ? results.findIndex(({ node }) => node.id === selection?.id) : -1;
  const latest = execution ? results.findIndex(({ node }) => node.execution_id === execution) : -1;
  const index = selected >= 0 ? selected : Math.max(0, latest);
  function change(offset: number) {
    const next = results[(index + offset + results.length) % results.length];
    setSelection({ id: next.node.id, execution });
  }

  return { result: results[index], index, count: results.length, change };
}

function originalSize(node: Pick<FlowNode['data'], 'width' | 'height'>, preview?: ImageSize) {
  const { width, height } = node;
  if (!width || !height || width < 0 || height < 0) return;
  // Thumbnails already account for EXIF rotation, while stored dimensions may not.
  if (preview && (width > height && preview.width < preview.height ||
    width < height && preview.width > preview.height)) {
    return { width: height, height: width };
  }
  return { width, height };
}

function ImageResultControls({ data, results }: {
  data: FlowNode['data'];
  results: ReturnType<typeof useImageResults>;
}) {
  const { result, index, count, change } = results;
  if (!result) return null;

  function stop(event: MouseEvent) {
    event.stopPropagation();
  }

  return (
    <>
      {data.openImageResult && (
        <button
          type="button"
          className="canvas-inline-preview nodrag nopan"
          aria-label="预览生成图片"
          title="预览生成图片"
          onClick={(event) => {
            stop(event);
            data.openImageResult?.(result.node);
          }}
          onDoubleClick={stop}
        >
          <EyeOutlined aria-hidden="true" />
        </button>
      )}
      {count > 1 && (
        <div className="canvas-inline-controls nodrag nopan" onClick={stop} onDoubleClick={stop}>
          <button type="button" aria-label="上一张" title="上一张" onClick={() => change(-1)}>
            <LeftOutlined aria-hidden="true" />
          </button>
          <span aria-live="polite">{index + 1}/{count}</span>
          <button type="button" aria-label="下一张" title="下一张" onClick={() => change(1)}>
            <RightOutlined aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}

export const MediaNode = memo(function MediaNode({ data, isConnectable }: NodeProps<FlowNode>) {
  const { kind, media, label, sku, status, file_version, source_version, preview } = data;
  const results = useImageResults(data);
  const [loaded, setLoaded] = useState<{ url: string; size: ImageSize }>();
  const imageDraft = kind === 'creation' && media === 'image';
  const imageActive = imageDraft && (activeImageStatuses.has(status) ||
    data.imageJob?.outputs.some((output) => activeImageStatuses.has(output.status)));
  const imageAsset = kind !== 'creation' && media === 'image' && Boolean(preview);
  const inlineResult = imageDraft ? results.result : undefined;
  const imageUrl = inlineResult?.preview ?? (imageAsset ? preview : undefined);
  const previewSize = loaded && loaded.url === imageUrl ? loaded.size : undefined;
  const dimensions = imageUrl ? originalSize(inlineResult?.node ?? data, previewSize) : undefined;
  const imageSize = dimensions ?? previewSize;
  const ratio = imageSize ? imageSize.width / imageSize.height : undefined;
  // Keep images within the existing layout's spacing while scaling both axes uniformly.
  const frameWidth = ratio ? Math.min(198, 140 * ratio, 148 * Math.sqrt(ratio)) : undefined;
  const state = statusLabel[status] ?? status;
  const context = [sku, data.purpose].filter(Boolean).join(' · ');
  const version = kind === 'result' ? source_version : file_version;
  const title = [inlineResult?.node.label ?? label, context, imageAsset ? state : ''].filter(Boolean).join(' · ');
  const imageClass = imageDraft ? ' canvas-image-node' : imageAsset ? ' canvas-image-asset' : '';
  const displayLabel = imageUrl ? data.imageLabel ?? label : label;
  return (
    <div className={`canvas-node canvas-node-${kind}${imageClass}${imageUrl ? ' canvas-image-present' : ''}`}
      style={frameWidth ? { width: frameWidth } : undefined}>
      {kind === 'creation' && (
        <Handle id="input" type="target" position={Position.Left} isConnectable={isConnectable} />
      )}
      {kind === 'result' && (
        <Handle id="origin" type="target" position={Position.Top} isConnectable={false} />
      )}
      <div className="canvas-node-heading">
        {media === 'video' ? <VideoCameraOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
        <b title={imageDraft || imageAsset ? title : label}>{displayLabel}</b>
        {dimensions && <span className="canvas-image-node-status">{dimensions.width} × {dimensions.height}</span>}
        {imageDraft && !imageUrl && !imageActive && <span className="canvas-image-node-status">{state}</span>}
      </div>
      <div className="canvas-node-media" style={ratio ? { aspectRatio: ratio } : undefined}>
        {data.linkedReference && <span className="canvas-node-linked">已引用</span>}
        {imageUrl ? (
          <img key={imageUrl} loading="lazy" draggable={false} src={imageUrl}
            alt={inlineResult ? '生成图片' : ''}
            onLoad={({ currentTarget: img }) => {
              if (img.naturalWidth && img.naturalHeight) {
                setLoaded({ url: imageUrl, size: { width: img.naturalWidth, height: img.naturalHeight } });
              }
            }} />
        ) : (
          <span className="canvas-media-symbol" aria-hidden="true">
            {media === 'video' ? <VideoCameraOutlined /> : imageDraft ? <PictureFilled /> : <PictureOutlined />}
          </span>
        )}
        {inlineResult && <ImageResultControls data={data} results={results} />}
        {imageDraft && <CanvasImageActivity data={data} />}
      </div>
      {!imageDraft && !imageAsset && <div className="canvas-node-meta">
        <span>
          {sku ?? (kind === 'case' ? '案例' : '素材')}
          {data.purpose && ` · ${data.purpose}`}
          {version ? ` · V${version}` : ''}
        </span>
        <span>{state}</span>
      </div>}
      {kind === 'creation' ? (
        <Handle id="output" type="source" position={imageDraft ? Position.Right : Position.Bottom}
          isConnectable={false} />
      ) : (
        <Handle
          id="reference"
          type="source"
          position={Position.Right}
          isConnectable={isConnectable && data.referenceable}
        />
      )}
    </div>
  );
});
