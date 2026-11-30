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

function ImageResults({ data }: { data: FlowNode['data'] }) {
  const results = data.imageResults ?? [];
  const execution = data.imageJob?.id;
  const [selection, setSelection] = useState<{ id: string; execution?: string }>();
  const selected = selection?.execution === execution
    ? results.findIndex(({ node }) => node.id === selection?.id) : -1;
  const latest = execution ? results.findIndex(({ node }) => node.execution_id === execution) : -1;
  const index = selected >= 0 ? selected : Math.max(0, latest);
  const result = results[index];
  if (!result) return null;

  function change(offset: number) {
    const next = results[(index + offset + results.length) % results.length];
    setSelection({ id: next.node.id, execution });
  }

  function stop(event: MouseEvent) {
    event.stopPropagation();
  }

  return (
    <>
      <img className="canvas-inline-result" loading="lazy" draggable={false} src={result.preview} alt="生成图片" />
      <div className="canvas-inline-controls nodrag nopan" onClick={stop} onDoubleClick={stop}>
        {results.length > 1 && (
          <>
            <button type="button" aria-label="上一张" title="上一张" onClick={() => change(-1)}>
              <LeftOutlined aria-hidden="true" />
            </button>
            <span aria-live="polite">{index + 1}/{results.length}</span>
            <button type="button" aria-label="下一张" title="下一张" onClick={() => change(1)}>
              <RightOutlined aria-hidden="true" />
            </button>
          </>
        )}
        {data.openImageResult && (
          <button type="button" aria-label="预览生成图片" title="预览生成图片" onClick={() => data.openImageResult?.(result.node)}>
            <EyeOutlined aria-hidden="true" />
          </button>
        )}
      </div>
    </>
  );
}

export const MediaNode = memo(function MediaNode({ data, isConnectable }: NodeProps<FlowNode>) {
  const { kind, media, label, sku, status, file_version, source_version, preview } = data;
  const imageDraft = kind === 'creation' && media === 'image';
  const imageActive = imageDraft && (activeImageStatuses.has(status) ||
    data.imageJob?.outputs.some((output) => activeImageStatuses.has(output.status)));
  const imageAsset = kind !== 'creation' && media === 'image' && Boolean(preview);
  const inlineResult = imageDraft && Boolean(data.imageResults?.length);
  const state = statusLabel[status] ?? status;
  const context = [sku, data.purpose].filter(Boolean).join(' · ');
  const version = kind === 'result' ? source_version : file_version;
  const title = [label, context, imageAsset ? state : ''].filter(Boolean).join(' · ');
  const imageClass = imageDraft ? ' canvas-image-node' : imageAsset ? ' canvas-image-asset' : '';
  return (
    <div className={`canvas-node canvas-node-${kind}${imageClass}`}>
      {kind === 'creation' && (
        <Handle id="input" type="target" position={Position.Left} isConnectable={isConnectable} />
      )}
      {kind === 'result' && (
        <Handle id="origin" type="target" position={Position.Top} isConnectable={false} />
      )}
      <div className="canvas-node-heading">
        {media === 'video' ? <VideoCameraOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
        <b title={imageDraft || imageAsset ? title : label}>{label}</b>
        {imageDraft && !imageActive && <span className="canvas-image-node-status">{inlineResult ? '有作品' : state}</span>}
        {imageAsset && version && <span className="canvas-image-node-status">V{version}</span>}
      </div>
      <div className="canvas-node-media">
        {data.linkedReference && <span className="canvas-node-linked">已引用</span>}
        {inlineResult ? <ImageResults data={data} /> : preview && media === 'image' ? (
          <img loading="lazy" draggable={false} src={preview} alt="" />
        ) : (
          <span className="canvas-media-symbol" aria-hidden="true">
            {media === 'video' ? <VideoCameraOutlined /> : imageDraft ? <PictureFilled /> : <PictureOutlined />}
          </span>
        )}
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
