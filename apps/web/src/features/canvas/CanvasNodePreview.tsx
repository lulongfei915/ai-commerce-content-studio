import { NodeIndexOutlined } from '@ant-design/icons';
import { useState } from 'react';

import { canPreviewVideo, type Session } from '../auth/session';
import { executionStatus, type ImageExecution } from '../creation/useImageExecution';
import { VersionActions } from '../tasks/VersionActions';
import type { Task } from '../tasks/api';
import { nodePreview, uploadedImagePreview, type CanvasNode } from './api';
import { statusLabel } from './status';

export function CanvasNodePreview({
  node,
  task,
  session,
  downloads,
  executionOutput,
  refresh,
  onLocate,
}: {
  node: CanvasNode;
  task: Task;
  session: Session;
  downloads?: ReadonlyMap<string, string>;
  executionOutput?: NonNullable<ImageExecution['job']>['outputs'][number];
  refresh: () => void;
  onLocate: (id: string) => void;
}) {
  const [failedPreview, setFailedPreview] = useState<string>();
  const [loadedImage, setLoadedImage] = useState<string>();
  const [copied, setCopied] = useState(false);
  const executionId = node.execution_id;
  const result = node.kind === 'result';
  const video = node.media === 'video';
  const videoAllowed = !video || canPreviewVideo(session);
  const preview = node.previewable && node.file_version && videoAllowed
    ? uploadedImagePreview(node, nodePreview(task.id, node.id, node.file_version, node.source_version ?? undefined))
    : undefined;
  const source = node.source_creation_id;
  const locate = source ? () => onLocate(`creation:${source}`) : undefined;
  const status = (
    <p className="canvas-preview-status">
      <span className="canvas-preview-state">{executionOutput
        ? executionStatus('video', executionOutput) : statusLabel[node.status] ?? node.status}</span>
      {result && node.source_version ? <span>结果 V{node.source_version}</span> : null}
      {node.file_version ? <span>文件 V{node.file_version}</span> : null}
    </p>
  );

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
      {result ? (
        <VersionActions id={node.source_id} task={task} session={session} refresh={refresh}
          showMediaContext={false} previewActions={{ status, onLocate: locate, downloads }} />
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
          {executionId && <div><dt>执行编号</dt><dd>{executionId}
            {video && <>{' '}<button type="button" onClick={() => {
              void navigator.clipboard.writeText(executionId).then(() => setCopied(true), () => setCopied(false));
            }}>{copied ? '已复制' : '复制执行编号'}</button></>}
          </dd></div>}
          {executionOutput?.updated_at && <div><dt>最近更新</dt><dd>
            <time dateTime={executionOutput.updated_at}>
              {new Date(executionOutput.updated_at).toLocaleString('zh-CN')}
            </time>
          </dd></div>}
        </dl>
      </details>
    </div>
  );
}
