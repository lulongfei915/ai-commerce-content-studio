import { CheckOutlined, CloseOutlined, FileTextOutlined, InboxOutlined, PictureOutlined, SendOutlined, SoundOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { useRef, useState } from 'react';
import { canPreviewVideo, type Session } from '../auth/session';
import { actionError } from '../creation/api';
import { ReferenceThumbnail } from '../creation/ReferenceThumbnail';
import { audioContent, canvasNodeDownload, nodePreview, uploadedImagePreview, type AudioNode, type NodeAction } from './api';
import { inlineMediaSelection, type FlowNode } from './graph';
import { NodeListActions } from './NodeListActions';
import { statusLabel } from './status';
import './canvas-node-list.css';

const mediaDetails = {
  image: { label: '图片', Icon: PictureOutlined },
  video: { label: '视频', Icon: VideoCameraOutlined },
  audio: { label: '音频', Icon: SoundOutlined },
  text: { label: '文本', Icon: FileTextOutlined },
};

function itemLabel({ data }: FlowNode) {
  return data.display_name ?? (data.preview || data.imageResults?.length ? data.imageLabel : undefined) ?? data.label;
}

export function CanvasNodeList({
  taskId, nodes, audioNodes, session, editable, actionsReady, busy, onBusy, onLocate, onAction,
}: {
  taskId: string;
  nodes: FlowNode[];
  audioNodes: AudioNode[];
  session: Session;
  editable: boolean;
  actionsReady: boolean;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onLocate: (id: string) => void;
  onAction: (node: FlowNode, action: NodeAction) => Promise<void>;
}) {
  const [active, setActive] = useState<string>();
  const [preview, setPreview] = useState<string>();
  const [failedSrc, setFailedSrc] = useState<string>();
  const [menuId, setMenuId] = useState<string>();
  const [rename, setRename] = useState<{ id: string; name: string }>();
  const [error, setError] = useState<{ id: string; message: string }>();
  const activeRow = useRef<HTMLLIElement>(null);
  const editingId = rename?.id === active && nodes.some(({ id }) => id === active) ? active : undefined;
  const canEdit = editable && actionsReady && !busy;
  const result = nodes.find(({ id }) => id === preview);
  const resultMedia = result && inlineMediaSelection(result.data).result?.node;
  const file = result && (resultMedia ?? result.data);
  const previewUrl = file?.previewable && file.file_version &&
    (file.media === 'image' || canPreviewVideo(session))
    ? nodePreview(taskId, file.id, file.file_version, file.source_version ?? undefined)
    : undefined;
  const src = file && previewUrl
    ? file.media === 'image' && file.kind !== 'upload'
      ? `${previewUrl}&detailed=true`
      : uploadedImagePreview(file, previewUrl)
    : undefined;

  function endRename() {
    setRename(undefined);
    setError(undefined);
    requestAnimationFrame(() => activeRow.current
      ?.querySelector<HTMLButtonElement>('.canvas-preview-more')?.focus({ preventScroll: true }));
  }

  async function runAction(node: FlowNode, action: NodeAction) {
    if (!canEdit) return;
    setError(undefined);
    onBusy(true);
    try {
      await onAction(node, action);
      if (action.kind === 'rename') endRename();
    } catch (cause) {
      setError({ id: node.id, message: actionError(cause) });
    } finally {
      onBusy(false);
    }
  }

  if (!nodes.length) {
    return (
      <div className="canvas-node-list-empty">
        <InboxOutlined className="canvas-node-list-empty-icon" aria-hidden="true" />
        <p>暂无节点</p>
      </div>
    );
  }

  return (
    <div className="canvas-node-list-body">
      <span className="canvas-node-list-count">{nodes.length} 个节点</span>
      <ul className="canvas-node-list-rows" aria-label="节点列表">
        {nodes.map((node) => {
          const { id, data } = node;
          const label = itemLabel(node);
          const media = inlineMediaSelection(data).result;
          const output = data.kind === 'creation' ? media?.node : undefined;
          const run = data.media === 'audio'
            ? audioNodes.find((item) => item.id === data.source_id)?.runs.find((item) => item.playable)
            : undefined;
          const ready = Boolean(run || (output ?? data).previewable);
          const editing = editingId === id ? rename : undefined;
          const Icon = mediaDetails[data.media].Icon;
          const thumbnail = data.media === 'audio' || data.media === 'text'
            ? <span className="reference-thumbnail"><Icon aria-hidden="true" /></span>
            : <ReferenceThumbnail video={data.media === 'video'} src={media?.preview ?? data.preview} />;
          return (
            <li key={id} data-node-id={id} data-active={active === id || undefined}
              ref={active === id ? activeRow : undefined}
              onPointerEnter={(event) => {
                if (event.pointerType === 'touch' || busy || menuId || editingId) return;
                setActive(id);
                setPreview(id);
              }}
              onPointerLeave={() => setPreview((current) => current === id ? undefined : current)}>
              {editing ? <form className="canvas-node-list-row node-list-rename"
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (!busy) endRename();
                }}
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = editing.name.trim();
                  if (name) void runAction(node, { kind: 'rename', name });
                }}>
                {thumbnail}
                <input autoFocus aria-label="节点名称" value={editing.name} maxLength={120} readOnly={busy}
                  onFocus={(event) => event.currentTarget.select()}
                  onChange={(event) => setRename({ id, name: event.target.value })} />
                <div className="node-list-actions">
                  <button type="submit" aria-label="保存" title="保存" disabled={!canEdit || !editing.name.trim()}>
                    <CheckOutlined aria-hidden="true" />
                  </button>
                  <button type="button" aria-label="取消" title="取消" disabled={busy} onClick={endRename}>
                    <CloseOutlined aria-hidden="true" />
                  </button>
                </div>
              </form> : <button type="button" className="canvas-node-list-row" aria-pressed={active === id}
                aria-disabled={busy || undefined}
                onClick={(event) => {
                  if (busy || menuId || editingId) return;
                  setActive(id);
                  setPreview(id);
                  if (event.detail === 0) {
                    requestAnimationFrame(() => activeRow.current
                      ?.querySelector<HTMLButtonElement>('.node-list-actions button:not(:disabled)')?.focus());
                  }
                }}>
                {thumbnail}
                <span className="canvas-node-list-name" title={label}>{label}</span>
                {active !== id && <small>{statusLabel[data.status] ?? data.status}</small>}
              </button>}
              {active === id && !editing && <NodeListActions
                editable={editable} canEdit={canEdit} busy={busy}
                outputId={output?.source_id} canCopy={ready && data.media === 'image'}
                sourceName={!data.display_name && data.imageLabel === label ? label : undefined}
                download={editable && ready ? canvasNodeDownload(taskId, id, output?.source_id, run?.id) : undefined}
                onAction={(action) => runAction(node, action)}
                onRename={() => {
                  setPreview(undefined);
                  setError(undefined);
                  setRename({ id, name: label });
                }}
                menuOpen={menuId === id} onMenuOpenChange={(open) => {
                  setMenuId(open ? id : undefined);
                  if (open) setPreview(undefined);
                }}
                locate={<button type="button" aria-label="定位到画布" title="定位到画布"
                  disabled={busy} onClick={() => onLocate(id)}><SendOutlined aria-hidden="true" /></button>}
              />}
              {active === id && error?.id === id &&
                <p className="work-error canvas-node-list-feedback" role="alert">{error.message}</p>}
            </li>
          );
        })}
      </ul>
      {result && !menuId && (() => {
        const { Icon, label } = mediaDetails[result.data.media];
        const run = result.data.media === 'audio' && canPreviewVideo(session)
          ? audioNodes.find(({ id }) => id === result.data.source_id)?.runs.find(({ playable }) => playable)
          : undefined;
        const name = itemLabel(result);
        return <div key={result.id} className="canvas-node-list-preview" role="group" aria-label="作品预览">
          {src && src !== failedSrc && <div className="canvas-node-list-media">
            {file?.media === 'image' ? <img src={src} alt={name} onError={() => setFailedSrc(src)} />
              : <video src={src} muted playsInline preload="metadata" aria-label={name}
                  onError={() => setFailedSrc(src)} />}
          </div>}
          {run && <audio src={audioContent(taskId, result.data.source_id, run.id)}
            controls preload="none" aria-label={name} />}
          <div className="canvas-node-list-summary">
            <strong className="canvas-node-list-name" title={name}>{name}</strong>
            <small><Icon aria-hidden="true" /> {label} · {statusLabel[result.data.status] ?? result.data.status}</small>
          </div>
        </div>;
      })()}
    </div>
  );
}
