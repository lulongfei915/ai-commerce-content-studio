import { NodeIndexOutlined } from '@ant-design/icons';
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
  const result = node.kind === 'result';
  const video = node.media === 'video';
  const videoAllowed = !video || session.permissions.includes('download');
  const mediaUrl = node.previewable && node.file_version && videoAllowed
    ? nodePreview(task.id, node.id, node.file_version, node.source_version ?? undefined)
    : undefined;
  const detailed = mediaUrl && result && node.media === 'image' ? `${mediaUrl}&detailed=true` : undefined;
  const preview = detailed ?? mediaUrl;
  const source = node.source_creation_id;

  return (
    <div className="canvas-preview">
      <div className="canvas-preview-media">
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
            <img
              src={preview}
              alt={result ? '生成图片' : '图片素材'}
              onError={() => setFailedPreview(preview)}
            />
          )
        ) : (
          <p role="status">
            {preview ? '预览加载失败' : videoAllowed ? '暂无可预览的素材' : '没有视频播放权限'}
          </p>
        )}
      </div>
      <div className="canvas-preview-meta">
        <p className="canvas-preview-status">
          <span className="canvas-preview-state">{statusLabel[node.status] ?? node.status}</span>
          {result && node.source_version ? <span>结果 V{node.source_version}</span> : null}
          {node.file_version ? <span>文件 V{node.file_version}</span> : null}
        </p>
        {source && (
          <button type="button" onClick={() => onLocate(`creation:${source}`)}>
            <NodeIndexOutlined aria-hidden="true" /> 定位来源节点
          </button>
        )}
      </div>
      <details className="canvas-preview-section">
        <summary>素材信息</summary>
        <dl>
          <div><dt>文件名</dt><dd>{node.label}</dd></div>
          {node.execution_id && <div><dt>执行编号</dt><dd>{node.execution_id}</dd></div>}
        </dl>
        {detailed && <a href={detailed} target="_blank" rel="noreferrer">查看大图</a>}
      </details>
      {result && node.media === 'image' && (
        <details className="canvas-preview-section">
          <summary>审核与版本操作</summary>
          <VersionActions id={node.source_id} task={task} session={session} refresh={refresh} showMediaContext={false} />
        </details>
      )}
    </div>
  );
}
