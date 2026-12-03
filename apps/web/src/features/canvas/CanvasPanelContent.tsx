import { NodeIndexOutlined } from '@ant-design/icons';
import { useMemo, useState } from 'react';
import type { XYPosition } from '@xyflow/react';

import { uploadMedia } from '../../shared/api/upload';
import { canPreviewVideo } from '../auth/session';
import { CaseBrowser } from '../cases/CaseBrowser';
import { actionError } from '../creation/api';
import type { Draft } from '../creation/api';
import { CreationEditor } from '../creation/CreationEditor';
import type { ImageExecution } from '../creation/useImageExecution';
import { TaskResultPicker } from '../creation/TaskResultPicker';
import type { PanelState } from './useCanvasDraftPanel';
import { CanvasPanel } from './CanvasPanel';
import { CanvasAudioEditor, audioValues, type AudioValues } from './CanvasAudio';
import { CanvasNodePreview } from './CanvasNodePreview';
import { NodeListActions } from './NodeListActions';
import { attachCanvasReference, referenceCandidates } from './referenceCandidates';
import type { CanvasProps } from './CanvasPage';
import { nodePreview } from './api';
import type { Canvas, CanvasNode } from './api';
import type { FlowNode } from './graph';

export function CanvasPanelContent({
  panel,
  nodeListId,
  stage,
  sku,
  canvas,
  boardNodes,
  downloads,
  task,
  categories,
  session,
  drafts,
  edits,
  busy,
  onBusy,
  addPosition,
  onClose,
  onRefresh,
  onEdit,
  onLocate,
  pickingReference,
  execution,
  onPickReference,
  removedNodes,
  onRestore,
  audioEdit,
  onAudioEdit,
  onAudioRefresh,
}: CanvasProps & {
  panel: PanelState;
  nodeListId: string;
  stage: HTMLElement;
  sku: string;
  canvas: Canvas;
  boardNodes: FlowNode[];
  downloads?: ReadonlyMap<string, string>;
  addPosition: (id: string, position?: XYPosition) => void;
  onClose: () => void;
  onRefresh: (draft?: Draft) => Promise<void>;
  onLocate: (id: string) => void;
  pickingReference: boolean;
  execution: ImageExecution;
  onPickReference: () => void;
  removedNodes: CanvasNode[];
  onRestore: (id: string) => void;
  audioEdit?: { values: AudioValues; version: number };
  onAudioEdit: (id: string, version: number, values?: AudioValues) => void;
  onAudioRefresh: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  const token = session.csrf_token;
  const node = 'id' in panel ? canvas.nodes.find((item) => item.id === panel.id) : undefined;
  const previewJob = panel.kind === 'preview' && node?.media === 'video' && node.source_creation_id
    ? execution.jobs[node.source_creation_id] : undefined;
  const previewOutput = node?.execution_id && previewJob?.id === node.execution_id
    ? previewJob.outputs.find(({ id }) => id === node.source_id) : undefined;
  const draft =
    panel.kind === 'edit' ? drafts.find((item) => `creation:${item.id}` === panel.id) : undefined;
  const audio = node?.media === 'audio' && panel.kind === 'edit'
    ? canvas.audio_nodes?.find((item) => item.id === node.source_id) : undefined;
  const mentionSources = useMemo(
    () => panel.kind === 'edit' && draft ? referenceCandidates(canvas, draft) : [],
    [canvas, draft, panel.kind],
  );
  const product = task.products.find((item) => item.id === draft?.product_id);
  const boardIds = new Set(boardNodes.map(({ id }) => id));
  const title = {
    photos: '选择商品实拍',
    cases: '从案例灵感选取',
    upload: '本地上传',
    results: '节点列表',
    restore: '恢复已移除节点',
    image: '图片生成',
    video: '视频生成',
    audio: '音频生成',
    edit: node?.label ?? '创作设置',
    preview: node?.media === 'image' ? '素材详情'
      : node?.kind === 'result' ? '视频结果预览' : '素材预览',
  }[panel.kind];
  const anchorId = 'id' in panel
    ? node?.source_creation_id && !boardNodes.some((item) => item.id === node.id)
      ? `creation:${node.source_creation_id}` : panel.id
    : undefined;
  const anchor = anchorId && panel.kind !== 'preview'
    ? stage.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(anchorId)}"]`)
    : undefined;

  async function run(operation: () => Promise<void>) {
    onBusy(true);
    setError('');
    try {
      await operation();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
    }
  }

  return (
    <CanvasPanel
      title={title}
      onClose={onClose}
      stage={stage}
      anchor={anchor}
      returnFocusId={anchorId}
      busy={busy}
      trigger={'origin' in panel ? panel.origin : undefined}
      editor={panel.kind === 'edit'}
      preview={panel.kind === 'preview'}
      dockId={panel.kind === 'results' ? nodeListId : undefined}
      nonmodal={panel.kind === 'results'}
      suspended={pickingReference}
    >
      {error && (
        <p role="alert" className="work-error">
          {error}
        </p>
      )}
      {panel.kind === 'cases' && (
        <CaseBrowser
          categories={categories}
          allowVideo
          onPick={(item) => {
            addPosition(`case:${item.id}`, panel.position);
            onClose();
          }}
        />
      )}
      {panel.kind === 'upload' && (
        <label className="work-form">
          图片或 MP4
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4"
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void run(async () => {
                const id = await uploadMedia(file, token);
                addPosition(`upload:${id}`, panel.position);
                onClose();
              });
            }}
          />
        </label>
      )}
      {panel.kind === 'results' && (
        <TaskResultPicker
          task={task}
          sku={sku}
          busy={busy}
          canPlayVideo={canPreviewVideo(session)}
          showThumbnails
          nodeList={{
            actions: (result, update) => <NodeListActions key={result.version_id}
              result={result} session={session} download={downloads?.get(result.version_id)}
              busy={busy} onBusy={onBusy} onChange={update} />,
            onLocate: (result) => onLocate(`result:${result.version_id}`),
          }}
          shownVersions={
            new Set(
              canvas.nodes.filter((item) => item.kind === 'result' && (
                boardIds.has(item.id) ||
                (item.source_creation_id && boardIds.has(`creation:${item.source_creation_id}`))
              )).map(({ source_id }) => source_id),
            )
          }
          onReference={
            session.permissions.includes('create')
              ? (result) => {
                  addPosition(`result:${result.version_id}`, panel.position);
                  onClose();
                }
              : undefined
          }
        />
      )}
      {panel.kind === 'restore' && (
        <ul className="canvas-restore-list">
          {removedNodes.map((item) => {
            const source = drafts.find((draft) => draft.id === item.source_id);
            const product = task.products.find((product) => product.id === item.product_id);
            return (
              <li key={item.id}>
                <div>
                  <strong>{source?.prompt?.trim().slice(0, 48) || item.label}</strong>
                  {product && <small>{product.sku} · {product.name} · {item.label}</small>}
                </div>
                <button type="button" disabled={busy} aria-label={`恢复 ${source?.prompt?.trim().slice(0, 48) || item.label}`}
                  onClick={() => onRestore(item.id)}>恢复到画布</button>
              </li>
            );
          })}
        </ul>
      )}
      {panel.kind === 'preview' && (node ? (
        <CanvasNodePreview
          key={node.id}
          node={node}
          task={task}
          session={session}
          downloads={downloads}
          executionOutput={previewOutput}
          onLocate={onLocate}
          refresh={() => void onRefresh()}
        />
      ) : <p role="status">素材已不可用</p>)}
      {panel.kind === 'edit' && draft && product && (
        <CreationEditor
          key={draft.id}
          inCanvas
          imageExecution={execution}
          externalBusy={busy}
          canvasReference={
            <button type="button" disabled={busy} data-canvas-reference-trigger onClick={onPickReference}>
              <NodeIndexOutlined aria-hidden="true" /> 画布参考
            </button>
          }
          draft={draft}
          mentionMaterials={mentionSources.map((source) => ({
            id: source.id,
            label: source.label,
            media: source.media,
            preview: source.previewable && source.file_version
              ? nodePreview(task.id, source.id, source.file_version, source.source_version ?? undefined)
              : undefined,
            attach: async () => {
              const updated = await attachCanvasReference(draft, token, source);
              const ref = updated.references.find((item) => item.file_id === source.file_id);
              if (!ref) throw new Error('reference_not_found');
              return { updated, ref };
            },
          }))}
          product={product}
          categories={categories}
          token={token}
          edits={edits[draft.id]}
          onEdit={(next) => onEdit(draft.id, next)}
          onBusy={onBusy}
          onSaved={(updated) => void onRefresh(updated)}
          previewUrl={(ref) =>
            nodePreview(
              task.id,
              `${ref.kind}:${ref.source_id}`,
              ref.file_version,
              ref.source_version,
            )
          }
          onLocateReference={(ref) => onLocate(`${ref.kind}:${ref.source_id}`)}
        />
      )}
      {audio && <CanvasAudioEditor key={audio.id} node={audioEdit ? { ...audio, version: audioEdit.version } : audio}
        task={task.id} token={token} busy={busy} values={audioEdit?.values ?? audioValues(audio)}
        onChange={(value) => onAudioEdit(audio.id, audio.version, value)}
        onBusy={onBusy} onRefresh={onAudioRefresh} />}
    </CanvasPanel>
  );
}
