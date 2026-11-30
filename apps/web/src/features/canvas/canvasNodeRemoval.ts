import type { KeyboardEvent } from 'react';
import type { Canvas, CanvasNode, Positions } from './api';
import { discardCanvasCreation } from './api';
import type { CanvasProps, SaveQueue } from './CanvasPage';
import type { useCanvasDraftPanel } from './useCanvasDraftPanel';

type Options = Pick<CanvasProps, 'drafts' | 'session' | 'busy' | 'onDiscard'> & {
  canvas: Canvas;
  node?: CanvasNode;
  layout: SaveQueue<Positions>;
  setPanel: ReturnType<typeof useCanvasDraftPanel>[1];
  refresh: () => Promise<void>;
  clearSelection: () => void;
  locked: boolean;
  taskId: string;
};

export function canvasNodeRemoval({
  drafts, session, busy, onDiscard, canvas, node, layout, setPanel, refresh,
  clearSelection, locked, taskId,
}: Options) {
  const draft = node?.kind === 'creation'
    ? drafts.find((item) => item.id === node.source_id)
    : undefined;
  const canRemoveAsset = Boolean(
    node && (node.kind === 'case' || node.kind === 'upload' ||
      (node.kind === 'result' && (!node.source_creation_id || node.media === 'image'))) &&
    layout.value.some((point) => point.id === node.id) &&
    !canvas.edges.some((edge) => edge.source === node.id),
  );

  function remove() {
    if (!node || locked || busy || !session.permissions.includes('create')) return;
    const remainingPositions = layout.value.filter((point) => point.id !== node.id);
    if (draft) {
      void setPanel(undefined, () => {
        onDiscard(draft.id);
        if (remainingPositions.length !== layout.value.length) layout.save(remainingPositions);
        clearSelection();
      }, {
        discardEdits: true,
        run: async () => {
          await discardCanvasCreation(taskId, draft.id, draft.version, session.csrf_token);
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
    if ((!draft && !canRemoveAsset) || locked || busy ||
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

  return { canRemoveAsset, remove, onKeyDown };
}
