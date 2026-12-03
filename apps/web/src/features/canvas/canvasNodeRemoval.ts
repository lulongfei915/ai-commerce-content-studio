import type { KeyboardEvent } from 'react';
import { audioPath, type AudioNode, type Canvas, type CanvasNode, type Positions } from './api';
import { apiWrite } from '../../shared/api/client';
import type { XYPosition } from '@xyflow/react';
import { discardCanvasCreation } from './api';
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

export function canvasNodeRemoval({
  drafts, session, busy, onDiscard, canvas, node, point, layout, setPanel, refresh,
  clearSelection, locked, taskId, audioNodes, onDiscardAudio,
}: Options) {
  const draft = node?.kind === 'creation'
    ? drafts.find((item) => item.id === node.source_id)
    : undefined;
  const submitted = Boolean(node?.kind === 'creation' && (node.submitted ||
    canvas.nodes.some((item) => item.source_creation_id === node.source_id)));
  const audio = node?.media === 'audio' ? audioNodes?.find((item) => item.id === node.source_id) : undefined;
  const hideResult = Boolean(node && canHideResult(node, canvas));
  const canRemoveAsset = hideResult || Boolean(
    node && (node.kind === 'case' || node.kind === 'upload' ||
      (node.kind === 'result' && (!node.source_creation_id || node.media === 'image'))) &&
    layout.value.some((point) => point.id === node.id) &&
    !canvas.edges.some((edge) => edge.source === node.id),
  );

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
      if (!window.confirm(`从画布移除此生成节点？作品和生成记录会保留，可在「恢复已移除节点」中找回。${affected}`)) return;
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
      }, {
        discardEdits: true,
        run: async () => {
          if (draft) await discardCanvasCreation(taskId, draft.id, draft.version, session.csrf_token);
          if (audio) await apiWrite<void>(
            `${audioPath(taskId, audio.id)}?expected_version=${audio.version}`, session.csrf_token, undefined, 'DELETE',
          );
          await refresh();
        },
      });
    } else if (canRemoveAsset && window.confirm('从画布移除此素材？')) {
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
      !(event.target instanceof Element) ||
      event.target.closest('input, textarea, select, [contenteditable], [role="textbox"]') ||
      event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id !== node?.id) return;
    event.preventDefault();
    event.stopPropagation();
    remove();
  }

  return { canRemoveAsset, canRemoveCreation: Boolean(submitted || draft || audio), submitted, remove, onKeyDown };
}
