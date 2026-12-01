import { ExpandOutlined, NodeIndexOutlined } from '@ant-design/icons';
import { useState } from 'react';

import type { Session } from '../auth/session';
import { VersionActions } from '../tasks/VersionActions';
import type { Task } from '../tasks/api';
import { nodePreview, type CanvasNode } from './api';
import { statusLabel } from './status';

export function CanvasNodePreview({
  node,
  task,
  session,
  refresh,
  onLocate,
}: {
  node: CanvasNode;
  task: Task;
  session: Session;
  refresh: () => void;
  onLocate: (id: string) => void;
}) {
  const [failedPreview, setFailedPreview] = useState<string>();
  const [loadedImage, setLoadedImage] = useState<string>();
  const result = node.kind === 'result';
  const video = node.media === 'video';
  const videoAllowed = !video || session.permissions.includes('download');
  const preview = node.previewable && node.file_version && videoAllowed
    ? nodePreview(task.id, node.id, node.file_version, node.source_version ?? undefined)
    : undefined;
  const detailed = preview && result && !video ? `${preview}&detailed=true` : undefined;
  const source = node.source_creation_id;
  const locate = source ? () => onLocate(`creation:${source}`) : undefined;
  const status = (
    <p className="canvas-preview-status">
      <span className="canvas-preview-state">{statusLabel[node.status] ?? node.status}</span>
      {result && node.source_version ? <span>结果 V{node.source_version}</span> : null}
      {node.file_version ? <span>文件 V{node.file_version}</span> : null}
    </p>
  );

  return (
    <div className="canvas-preview">
      <div className="canvas-preview-media">
        {detailed && (
          <a className="canvas-preview-original canvas-preview-command" href={detailed} target="_blank" rel="noreferrer">
            <ExpandOutlined aria-hidden="true" /> 查看大图
          </a>
        )}
        {preview && failedPreview !== preview ? (
          video ? (
            <video
              src={preview}
              preload="none"
              controls
              playsInline
              aria-label={result ? '生成视频' : '视频素材'}
              onError={() => setFailedPreview(preview)}
            />
          ) : (
            <>
              {loadedImage !== preview && <p role="status">正在加载图片</p>}
              <img
                src={preview}
                alt={result ? '生成图片' : '图片素材'}
                hidden={loadedImage !== preview}
                onLoad={() => setLoadedImage(preview)}
                onError={() => setFailedPreview(preview)}
              />
            </>
          )
        ) : (
          <p role="status">
            {preview ? '预览加载失败' : videoAllowed ? '暂无可预览的素材' : '没有视频播放权限'}
          </p>
        )}
      </div>
      {result && !video ? (
        <VersionActions id={node.source_id} task={task} session={session} refresh={refresh}
          showMediaContext={false} previewActions={{ status, onLocate: locate }} />
      ) : (
        <div className="canvas-preview-meta">
          {status}
          {locate && (
            <button type="button" onClick={locate}>
              <NodeIndexOutlined aria-hidden="true" /> 定位来源节点
            </button>
          )}
        </div>
      )}
      <details className="canvas-preview-section">
        <summary>素材信息</summary>
        <dl>
          <div><dt>文件名</dt><dd>{node.label}</dd></div>
          {node.execution_id && <div><dt>执行编号</dt><dd>{node.execution_id}</dd></div>}
        </dl>
      </details>
    </div>
  );
}
