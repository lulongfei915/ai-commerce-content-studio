import { NodeIndexOutlined } from '@ant-design/icons';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { XYPosition } from '@xyflow/react';

import { uploadMedia } from '../../shared/api/upload';
import { actionError } from '../creation/api';
import type { Draft } from '../creation/api';
import { CreationEditor } from '../creation/CreationEditor';
import type { ImageExecution } from '../creation/useImageExecution';
import type { PanelState } from './useCanvasDraftPanel';
import { CanvasPanel } from './CanvasPanel';
import { CanvasLoadBoundary } from './CanvasLoadBoundary';
import { CanvasAudioEditor, audioValues, type AudioValues } from './CanvasAudio';
import { CanvasNodePreview } from './CanvasNodePreview';
import { CanvasNodeList } from './CanvasNodeList';
import { attachCanvasReference, referenceCandidates } from './referenceCandidates';
import type { CanvasProps } from './CanvasPage';
import { nodePreview } from './api';
import type { Canvas, CanvasNode, NodeAction } from './api';
import type { FlowNode } from './graph';

const CanvasCasePicker = lazy(() =>
  import('../cases/CanvasCasePicker').then(({ CanvasCasePicker }) => ({ default: CanvasCasePicker })),
);

export function CanvasPanelContent({
  panel,
  nodeListId,
  stage,
  canvas,
  boardNodes,
  listedNodes,
  nodeActionsReady,
  onNodeAction,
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
  onOpenCases,
}: CanvasProps & {
  panel: PanelState;
  nodeListId: string;
  stage: HTMLElement;
  canvas: Canvas;
  boardNodes: FlowNode[];
  listedNodes: FlowNode[];
  nodeActionsReady: boolean;
  onNodeAction: (node: FlowNode, action: NodeAction) => Promise<void>;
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
  const title = {
    photos: '选择商品实拍',
    cases: '案例灵感',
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
      casePicker={panel.kind === 'cases'}
      dockId={panel.kind === 'results' ? nodeListId : undefined}
      passive={panel.kind === 'results' && panel.hover}
      nonmodal={panel.kind === 'results'}
      suspended={pickingReference}
    >
      {error && (
        <p role="alert" className="work-error">
          {error}
        </p>
      )}
      {panel.kind === 'cases' && (
        <CanvasLoadBoundary fallback={<p role="alert">案例选择器加载失败，请刷新页面后重试。</p>}>
          <Suspense fallback={<p role="status">正在加载案例…</p>}>
            <CanvasCasePicker
              categories={categories}
              canPlayVideo={session.permissions.includes('download')}
              addedCases={new Set(boardNodes.flatMap(({ id }) => id.startsWith('case:') ? [id.slice(5)] : []))}
              onOpenCases={session.permissions.includes('manage') && onOpenCases ? () => {
                onClose();
                onOpenCases();
              } : undefined}
              onPick={(item) => {
                addPosition(`case:${item.id}`, panel.position);
                onClose();
              }}
            />
          </Suspense>
        </CanvasLoadBoundary>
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
        <CanvasNodeList
          taskId={task.id}
          nodes={listedNodes}
          audioNodes={canvas.audio_nodes ?? []}
          busy={busy}
          session={session}
          editable={task.status !== 'archived' && session.permissions.includes('create')}
          actionsReady={nodeActionsReady}
          onBusy={onBusy}
          onLocate={onLocate}
          onAction={onNodeAction}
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
