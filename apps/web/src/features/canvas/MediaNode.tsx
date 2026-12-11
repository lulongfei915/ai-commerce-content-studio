import { Handle, Position } from '@xyflow/react';
import type { NodeProps } from '@xyflow/react';
import { memo, useState, type MouseEvent } from 'react';
import {
  DeleteOutlined, DownloadOutlined, ExpandOutlined, FileTextOutlined, LeftOutlined, LinkOutlined,
  PictureFilled, PictureOutlined, PlusOutlined, RightOutlined, SoundOutlined, VideoCameraOutlined,
} from '@ant-design/icons';
import { Dropdown, Tooltip } from 'antd';

import { uploadedImagePreview } from './api';
import { inlineMediaSelection, type FlowNode } from './graph';
import { CanvasImageActivity } from './CanvasImageActivity';
import { CanvasVideoResults } from './CanvasVideoResults';
import { CanvasNodeTitle } from './CanvasNodeTitle';
import { statusLabel } from './status';
import { activeImageStatuses, executionStatus } from '../creation/useImageExecution';

type MediaSize = { width: number; height: number };

function originalSize(node: Pick<FlowNode['data'], 'width' | 'height'>, preview?: MediaSize) {
  const { width, height } = node;
  if (!width || !height || width < 0 || height < 0) return;
  // Displayed images account for EXIF rotation, while stored dimensions may not.
  if (preview && (width > height && preview.width < preview.height ||
    width < height && preview.width > preview.height)) {
    return { width: height, height: width };
  }
  return { width, height };
}

function MediaActions({ label, preview, download, remove, removeLabel }: {
  label: string;
  preview?: () => void;
  download?: string;
  remove?: () => void;
  removeLabel?: string;
}) {
  if (!preview && !download && !remove) return null;
  return (
    <div className="canvas-media-actions nodrag nopan" role="group" aria-label={label}
      onClick={stop} onDoubleClick={stop}>
      {download && (
        <Tooltip title="下载采用版本" trigger={['hover', 'focus']} mouseEnterDelay={0.2}>
          <a href={download} download aria-label="下载采用版本">
            <DownloadOutlined aria-hidden="true" />
          </a>
        </Tooltip>
      )}
      {preview && <Tooltip title="预览" trigger={['hover', 'focus']} mouseEnterDelay={0.2}>
        <button type="button" aria-label="预览" onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          preview();
        }}>
          <ExpandOutlined aria-hidden="true" />
        </button>
      </Tooltip>}
      {remove && <Tooltip title={removeLabel} trigger={['hover', 'focus']} mouseEnterDelay={0.2}>
        <button type="button" aria-label={removeLabel} onClick={remove}>
          <DeleteOutlined aria-hidden="true" />
        </button>
      </Tooltip>}
    </div>
  );
}

function stop(event: MouseEvent) {
  event.stopPropagation();
}

function ImageResultControls({ index, count, change }: ReturnType<typeof inlineMediaSelection>) {
  if (count < 2) return null;
  return (
    <div className="canvas-inline-controls nodrag nopan" onClick={stop} onDoubleClick={stop}>
      <button type="button" aria-label="上一张" title="上一张" onClick={() => change(-1)}>
        <LeftOutlined aria-hidden="true" />
      </button>
      <span aria-live="polite">{index + 1}/{count}</span>
      <button type="button" aria-label="下一张" title="下一张" onClick={() => change(1)}>
        <RightOutlined aria-hidden="true" />
      </button>
    </div>
  );
}

export const MediaNode = memo(function MediaNode({ data, isConnectable }: NodeProps<FlowNode>) {
  const { kind, media, label, sku, status, file_version, source_version, preview } = data;
  const results = inlineMediaSelection(data);
  const [loaded, setLoaded] = useState<{ url: string; size: MediaSize }>();
  const [imageActionsDismissed, setImageActionsDismissed] = useState(false);
  const generation = kind === 'creation';
  const imageDraft = generation && media === 'image';
  const videoDraft = generation && media === 'video';
  const textDraft = generation && media === 'text';
  const showVideoResults = videoDraft && Boolean(
    data.videoResults?.length || data.imageJob || data.syncIssue || activeImageStatuses.has(status),
  );
  const imageActive = imageDraft && (activeImageStatuses.has(status) ||
    data.imageJob?.outputs.some((output) => activeImageStatuses.has(output.status)));
  const imageAsset = kind !== 'creation' && media === 'image' && Boolean(preview);
  const inlineResult = imageDraft ? results.result : undefined;
  const imageUrl = inlineResult?.preview ?? (imageAsset && preview ? uploadedImagePreview(data, preview) : undefined);
  const image = inlineResult?.node ?? (imageAsset ? data : undefined);
  const actions = data.imageActions;
  const imageDownload = image?.kind === 'result' && image.status === 'approved'
    ? actions?.downloads?.get(image.source_id) : undefined;
  const video = media === 'video' ? (videoDraft ? results.result?.node : data) : undefined;
  const videoActions = data.videoActions;
  const videoUrl = data.canPlayVideo ? (videoDraft ? results.result?.preview : video && preview) : undefined;
  const showVideo = video && videoUrl && videoActions?.preview;
  const hideVideo = video && videoActions?.canHide?.(video) && videoActions.hide;
  const videoDetails = video && videoActions?.details;
  const placeVideo = videoDraft && video?.referenceable && videoActions?.place;
  const referenceVideo = !videoDraft && video?.referenceable && videoActions?.reference;
  const removeVideoLabel = video?.kind === 'result' && video.source_creation_id
    ? '从画布隐藏' : '移除素材节点';
  const previewSize = loaded?.url === (imageUrl ?? videoUrl) ? loaded?.size : undefined;
  const dimensions = imageUrl ? originalSize(inlineResult?.node ?? data, previewSize) : undefined;
  const mediaSize = video && videoUrl ? previewSize ?? originalSize(video) : dimensions ?? previewSize;
  const ratio = mediaSize ? mediaSize.width / mediaSize.height : undefined;
  // Keep media within the existing layout's spacing while scaling both axes uniformly.
  const frameWidth = ratio ? Math.min(198, 140 * ratio, 148 * Math.sqrt(ratio)) : undefined;
  const state = statusLabel[status] ?? status;
  const context = [sku, data.purpose].filter(Boolean).join(' · ');
  const version = kind === 'result' ? source_version : file_version;
  const title = [inlineResult?.node.label ?? label, context, imageAsset ? state : ''].filter(Boolean).join(' · ');
  const frameClass = generation ? ' canvas-generation-node' : imageAsset ? ' canvas-image-asset' : '';
  const displayLabel = data.display_name ?? (imageUrl ? data.imageLabel ?? label : label);
  const metadata = [sku ?? (kind === 'case' ? '案例' : '素材'), data.purpose, version ? `V${version}` : '']
    .filter(Boolean).join(' · ');
  const outputs = videoDraft ? data.imageJob?.outputs : undefined;
  const videoOutput = video
    ? outputs?.find(({ id }) => id === video.source_id)
    : outputs?.find((output) => activeImageStatuses.has(output.status)) ?? outputs?.[0];
  const generationState = videoOutput
    ? executionStatus('video', videoOutput)
    : (videoDraft && video ? statusLabel[video.status] ?? video.status : state);
  const nodeMenu = Boolean(data.nodeMenu || (image && actions) || videoDetails);
  const content = (
    <div className={`canvas-node canvas-node-${kind}${frameClass}${textDraft ? ' canvas-text-node' : ''}${imageUrl ? ' canvas-image-present' : ''}${videoUrl ? ' canvas-video-present' : ''}`}
      data-canvas-node-menu={nodeMenu || undefined}
      data-image-actions-dismissed={imageAsset && imageActionsDismissed || undefined}
      onClick={imageAsset ? () => setImageActionsDismissed(true) : undefined}
      onMouseLeave={imageAsset ? () => setImageActionsDismissed(false) : undefined}
      style={frameWidth ? { width: frameWidth } : undefined}>
      {generation && (media === 'image' || media === 'video') && (
        <Handle id="input" type="target" position={Position.Left} isConnectable={isConnectable} />
      )}
      {kind === 'result' && (
        <Handle id="origin" type="target" position={Position.Top} isConnectable={false} />
      )}
      <div className="canvas-node-heading">
        {textDraft ? <FileTextOutlined aria-hidden="true" /> : media === 'audio' ? <SoundOutlined aria-hidden="true" /> : media === 'video'
          ? <VideoCameraOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
        <CanvasNodeTitle label={displayLabel} title={generation || imageAsset ? title : label} rename={data.rename} />
        {dimensions && <span className="canvas-image-node-status">{dimensions.width} × {dimensions.height}</span>}
        {generation && !textDraft && !imageUrl && !imageActive && (!data.audioResults || status === 'saved') &&
          <span className="canvas-image-node-status" role={videoDraft ? "status" : undefined}>{generationState}</span>}
      </div>
      {textDraft ? data.textEditor : <div className="canvas-node-media" style={ratio ? { aspectRatio: ratio } : undefined}
        data-audio-player={data.audioResults ? true : undefined}>
        {data.linkedReference && <span className="canvas-node-linked">已引用</span>}
        {data.audioResults ?? (imageUrl ? (
          <img key={imageUrl} loading="lazy" draggable={false} src={imageUrl}
            alt={inlineResult ? '生成图片' : ''}
            onLoad={({ currentTarget: img }) => {
              if (img.naturalWidth && img.naturalHeight) {
                setLoaded({ url: imageUrl, size: { width: img.naturalWidth, height: img.naturalHeight } });
              }
            }} />
        ) : video && videoUrl ? (
          <video key={videoUrl} src={videoUrl} muted playsInline loop preload="metadata" aria-hidden="true"
            onLoadedMetadata={({ currentTarget: { videoWidth, videoHeight } }) => {
              if (videoWidth && videoHeight) {
                setLoaded({ url: videoUrl, size: { width: videoWidth, height: videoHeight } });
              }
            }}
            onPointerEnter={({ pointerType, currentTarget }) => {
              if (pointerType === 'mouse') void currentTarget.play().catch(() => {});
            }}
            onPointerLeave={({ currentTarget }) => currentTarget.pause()} />
        ) : (
          <span className="canvas-media-symbol" aria-hidden="true">
            {media === 'audio' ? <SoundOutlined /> : media === 'video' ? <VideoCameraOutlined />
              : imageDraft ? <PictureFilled /> : <PictureOutlined />}
          </span>
        ))}
        {inlineResult && <ImageResultControls {...results} />}
        {imageDraft && <CanvasImageActivity data={data} />}
      </div>}
      {showVideoResults && <CanvasVideoResults data={data} output={videoOutput} results={results} />}
      {!generation && !imageAsset && <div className="canvas-node-meta">
        <span>{metadata}</span>
        <span>{state}</span>
      </div>}
      {media === 'audio' || textDraft ? null : kind === 'creation' ? (
        <Handle id="output" type="source" position={Position.Right}
          isConnectable={false} />
      ) : (
        <Handle
          id="reference"
          type="source"
          position={Position.Right}
          isConnectable={isConnectable && data.referenceable}
        />
      )}
      {image && actions && <MediaActions label="图片操作" download={imageDownload}
        preview={() => actions.preview(image)} remove={actions.remove?.run} removeLabel={actions.remove?.label} />}
      {video && <MediaActions label="视频操作"
        preview={showVideo ? () => showVideo(video) : undefined}
        remove={hideVideo ? () => hideVideo(video) : undefined}
        removeLabel={removeVideoLabel} />}
    </div>
  );
  // Keep the player mounted when a canvas tool temporarily disables the menu.
  if (!nodeMenu && !videoUrl && !data.rename) return content;
  return (
    <Dropdown disabled={!nodeMenu} trigger={['contextMenu']} autoFocus overlayClassName="studio-canvas-menu"
      menu={{
        items: [
          ...(image && actions ? [{ key: 'details', label: '素材详情', icon: <FileTextOutlined aria-hidden="true" /> }] : []),
          ...(kind !== 'creation' && actions?.reference && data.referenceable
            ? [{ key: 'reference', label: '引用到生成节点', icon: <LinkOutlined aria-hidden="true" /> }]
            : []),
          ...(videoDetails ? [{ key: 'video-details', label: '视频详情', icon: <FileTextOutlined aria-hidden="true" /> }] : []),
          ...(placeVideo ? [{ key: 'video-place', label: '放到画布', icon: <PlusOutlined aria-hidden="true" /> }] : []),
          ...(referenceVideo ? [{ key: 'video-reference', label: '引用到生成节点', icon: <LinkOutlined aria-hidden="true" /> }] : []),
          ...(data.nodeMenu?.items ?? []),
        ],
        onClick: (event) => {
          event.domEvent.stopPropagation();
          if (event.key === 'reference') actions?.reference?.(data);
          else if (event.key === 'details' && image) actions?.details(image);
          else if (event.key === 'video-details' && video) videoDetails?.(video);
          else if (event.key === 'video-place' && video && placeVideo) placeVideo(video);
          else if (event.key === 'video-reference' && video && referenceVideo) referenceVideo(video);
          else data.nodeMenu?.onClick?.(event);
        },
      }}>
      {content}
    </Dropdown>
  );
});
