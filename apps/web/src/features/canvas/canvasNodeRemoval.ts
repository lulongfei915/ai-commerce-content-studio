import type { KeyboardEvent } from 'react';
import { audioPath, type AudioNode, type Canvas, type CanvasNode, type Positions } from './api';
import { ApiError, apiWrite } from '../../shared/api/client';
import type { XYPosition } from '@xyflow/react';
import { discardCanvasCreation, putLayout } from './api';
import { actionError } from '../creation/api';
import type { CanvasProps, SaveQueue } from './CanvasPage';
import type { useCanvasDraftPanel } from './useCanvasDraftPanel';
import { movePositions } from './graph';

export function canHideResult(node: CanvasNode, canvas: Canvas) {
  return node.kind === 'result' && Boolean(node.source_creation_id) &&
    ['generation_failed', 'result_unavailable', 'save_failed', 'unknown', 'failed'].includes(node.status) &&
    !canvas.edges.some((edge) => edge.source === node.id);
}

type Options = Pick<CanvasProps, 'drafts' | 'session' | 'busy' | 'onDiscard'> & {
  canvas: Canvas;
  node?: CanvasNode;
  point?: XYPosition;
  layout: SaveQueue<Positions>;
  setPanel: ReturnType<typeof useCanvasDraftPanel>[1];
  refresh: () => Promise<void>;
  clearSelection: () => void;
  locked: boolean;
  taskId: string;
  audioNodes?: AudioNode[];
  onDiscardAudio?: (node: AudioNode) => void;
};

function nodeRemovalRules(
  { drafts, canvas, node, layout, audioNodes }: Pick<Options, 'drafts' | 'canvas' | 'node' | 'layout' | 'audioNodes'>,
) {
  const draft = node?.kind === 'creation'
    ? drafts.find((item) => item.id === node.source_id)
    : undefined;
  const audio = node?.kind === 'creation' && node.media === 'audio'
    ? audioNodes?.find((item) => item.id === node.source_id) : undefined;
  const submitted = Boolean(node?.kind === 'creation' && (node.media === 'text' || node.submitted ||
    audio?.runs.length ||
    canvas.nodes.some((item) => item.source_creation_id === node.source_id)));
  const hideResult = Boolean(node && canHideResult(node, canvas));
  const canRemoveAsset = hideResult || Boolean(
    node && (node.kind === 'case' || node.kind === 'upload' ||
      (node.kind === 'result' && (!node.source_creation_id || node.media === 'image'))) &&
    layout.value.some((point) => point.id === node.id) &&
    !canvas.edges.some((edge) => edge.source === node.id),
  );
  return { draft, submitted, audio, hideResult, canRemoveAsset };
}

function discardDraft(taskId: string, token: string, draft?: { id: string; version: number }, audio?: AudioNode) {
  if (audio) return apiWrite<void>(
    `${audioPath(taskId, audio.id)}?expected_version=${audio.version}`, token, undefined, 'DELETE',
  );
  if (draft) return discardCanvasCreation(taskId, draft.id, draft.version, token);
}

export function isCanvasTypingTarget(target: EventTarget | null) {
  return !(target instanceof Element) ||
    Boolean(target.closest('input, textarea, select, [contenteditable], [role="textbox"]'));
}

export function canvasNodeRemoval(options: Options) {
  const {
    drafts, session, busy, onDiscard, canvas, node, point, layout, setPanel, refresh,
    clearSelection, locked, taskId, onDiscardAudio,
  } = options;
  const { draft, submitted, audio, hideResult, canRemoveAsset } = nodeRemovalRules(options);
  function remove() {
    if (!node || locked || busy || !session.permissions.includes('create')) return;
    const remainingPositions = layout.value.filter((point) => point.id !== node.id);
    if (hideResult && point) {
      if (!window.confirm('从画布隐藏此结果？生成记录会保留，可稍后恢复。')) return;
      void setPanel(undefined, () => {
        layout.save(movePositions(layout.value, [{ id: node.id, ...point, hidden: true }]));
        clearSelection();
      });
    } else if (submitted && point) {
      const outputs = new Set(canvas.nodes.filter((item) => item.source_creation_id === node.source_id)
        .map((item) => item.id));
      const downstream = [...new Set(canvas.edges.filter((edge) => outputs.has(edge.source))
        .map((edge) => edge.target))];
      const labels = downstream.map((id) => {
        const target = drafts.find((item) => `creation:${item.id}` === id);
        const label = canvas.nodes.find((item) => item.id === id)?.label ?? id;
        return target?.prompt ? `${label} · ${target.prompt.slice(0, 32)}` : label;
      });
      const affected = labels.length ? `\n下游引用仍会保留：\n${labels.map((label) => `• ${label}`).join('\n')}` : '';
      const confirmation = node.media === 'text'
        ? '从画布移除此文本节点？可在「恢复已移除节点」中找回。'
        : `从画布移除此生成节点？作品和生成记录会保留，可在「恢复已移除节点」中找回。${affected}`;
      if (!window.confirm(confirmation)) return;
      void setPanel(undefined, () => {
        layout.save(movePositions(layout.value, [{ id: node.id, x: point.x, y: point.y, hidden: true }]));
        clearSelection();
      });
    } else if (draft || audio) {
      void setPanel(undefined, () => {
        if (draft) onDiscard(draft.id);
        if (audio) onDiscardAudio?.(audio);
        if (remainingPositions.length !== layout.value.length) layout.save(remainingPositions);
        clearSelection();
        void refresh();
      }, {
        discardEdits: true,
        run: async () => {
          await discardDraft(taskId, session.csrf_token, draft, audio);
        },
      });
    } else if (canRemoveAsset) {
      void setPanel(undefined, () => {
        layout.save(remainingPositions);
        clearSelection();
      });
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if ((!draft && !audio && !submitted && !canRemoveAsset) || locked || busy ||
      !session.permissions.includes('create') || event.nativeEvent.isComposing || event.repeat ||
      event.metaKey || event.ctrlKey || event.altKey ||
      (event.key !== 'Delete' && event.key !== 'Backspace') ||
      !(event.target instanceof Element) || isCanvasTypingTarget(event.target) ||
      event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id !== node?.id) return;
    event.preventDefault();
    event.stopPropagation();
    remove();
  }

  return {
    canRemoveAsset, assetLabel: hideResult ? '从画布隐藏' : '移除素材节点',
    canRemoveCreation: Boolean(submitted || draft || audio), submitted, remove, onKeyDown,
  };
}

type Selection = { node: CanvasNode; point: XYPosition }[];

export function canvasBatchRemoval(
  options: Omit<Options, 'refresh' | 'clearSelection'>,
  selected: Selection,
  callbacks: {
    reload: () => Promise<Canvas>;
    editingId?: string;
    finish: (failed: Set<string>, message: string) => void;
  },
) {
  const { canvas, taskId, session, layout, locked, busy, setPanel, onDiscard, onDiscardAudio } = options;
  const referenced = new Set(canvas.edges.map(({ source }) => source));
  const drafts: Array<{ id: string; draft?: CanvasProps['drafts'][number]; audio?: AudioNode }> = [];
  const hidden: Positions = [];
  const assets: string[] = [];
  for (const { node, point } of selected) {
    if (referenced.has(node.id)) continue;
    const rules = nodeRemovalRules({ ...options, node });
    if (rules.submitted || rules.hideResult) hidden.push({ id: node.id, ...point, hidden: true });
    else if (rules.draft || rules.audio) drafts.push({ id: node.id, draft: rules.draft, audio: rules.audio });
    else if (rules.canRemoveAsset) assets.push(node.id);
  }
  const layoutIds = [...assets, ...hidden.map(({ id }) => id)];
  const blocked = selected.length - drafts.length - layoutIds.length;
  const disabled = locked || busy || !session.permissions.includes('create') ||
    layout.state !== 'saved' || drafts.length + layoutIds.length === 0;

  function remove() {
    if (disabled) return;
    const message = [
      drafts.length ? `删除 ${drafts.length} 个草稿` : '',
      layoutIds.length ? `从画布移除 ${layoutIds.length} 个节点，保留原素材和生成记录` : '',
      blocked ? `保留 ${blocked} 个节点（有下游引用或不可删除）` : '',
    ].filter(Boolean).join('\n');
    if (!window.confirm(`确认处理选中的节点？\n\n${message}`)) return;

    const failed = new Set<string>();
    const details = new Set<string>();
    void setPanel(undefined, () => {
      const summary = failed.size ? `${failed.size} 个节点处理失败。` : '';
      callbacks.finish(failed, [summary, ...details].filter(Boolean).join(' '));
    }, {
      discardEdits: drafts.some(({ id }) => id === callbacks.editingId),
      run: async () => {
        const removed = new Set(assets);
        for (const { id, draft, audio } of drafts) {
          try {
            await discardDraft(taskId, session.csrf_token, draft, audio);
            removed.add(id);
            if (draft) onDiscard(draft.id);
            if (audio) onDiscardAudio?.(audio);
          } catch (cause) {
            failed.add(id);
            details.add(actionError(cause));
          }
        }
        let layoutConflict = false;
        if (hidden.length || layout.value.some(({ id }) => removed.has(id))) {
          const next = movePositions(layout.value.filter(({ id }) => !removed.has(id)), hidden);
          try {
            const saved = await putLayout(taskId, session.csrf_token, layout.version, next);
            layout.reset(saved.positions ?? next, saved.version ?? layout.version);
          } catch (cause) {
            layoutIds.forEach((id) => failed.add(id));
            layoutConflict = cause instanceof ApiError && cause.status === 409;
            details.add(`画布布局保存失败。${actionError(cause)}`);
          }
        }
        try {
          const updated = await callbacks.reload();
          if (layoutConflict) layout.reset(updated.layout.positions ?? [], updated.layout.version ?? 0);
        } catch (cause) {
          details.add(`画布刷新失败。${actionError(cause)}`);
        }
      },
    });
  }

  return { disabled, blocked, remove };
}
