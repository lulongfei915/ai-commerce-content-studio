import type { ReactFlowInstance } from '@xyflow/react';
import {
  useEffect, useLayoutEffect, useMemo, useRef, useState,
  type KeyboardEvent as ReactKeyboardEvent, type RefObject,
} from 'react';
import { actionError, type Draft } from '../creation/api';
import type { Canvas, CanvasNode } from './api';
import type { FlowNode } from './graph';
import { attachCanvasReference, referenceCandidates } from './referenceCandidates';

export function useCanvasReferenceMode({
  flow, stage, canvas, boardNodes, editing, drafts, busy, token, onBusy, onSaved,
}: {
  flow: ReactFlowInstance<FlowNode>;
  stage: RefObject<HTMLElement>;
  canvas: Canvas;
  boardNodes: FlowNode[];
  editing?: CanvasNode;
  drafts: Draft[];
  busy: boolean;
  token: string;
  onBusy: (value: boolean) => void;
  onSaved: (draft: Draft) => void;
}) {
  const [target, setTarget] = useState<string>();
  const [error, setError] = useState('');
  const writing = useRef(false);
  const draft = target && editing?.id === target ? drafts.find((item) => item.id === editing.source_id) : undefined;
  const active = Boolean(draft);
  const candidates = useMemo(
    () => {
      const placed = new Set(boardNodes.map((node) => node.id));
      return new Set(draft ? referenceCandidates(canvas, draft)
        .filter((node) => placed.has(node.id)).map((node) => node.id) : []);
    },
    [boardNodes, canvas, draft],
  );
  const files = useMemo(() => new Set(draft?.references.map((ref) => ref.file_id)), [draft]);

  useLayoutEffect(() => {
    if (!active) return;
    const original = flow.getViewport();
    const frame = requestAnimationFrame(() => {
      void flow.fitView({ padding: { top: '150px', right: '24px', bottom: '70px', left: '24px' }, maxZoom: 1.15 });
    });
    return () => {
      cancelAnimationFrame(frame);
      void flow.setViewport(original);
    };
  }, [flow, active]);

  function reset() {
    setTarget(undefined);
    setError('');
    requestAnimationFrame(() => {
      stage.current?.querySelector<HTMLElement>('[data-canvas-reference-trigger]')?.focus({ preventScroll: true });
    });
  }

  useEffect(() => {
    if (!active) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy && !writing.current) reset();
    }
    document.addEventListener('keydown', onEscape, true);
    return () => document.removeEventListener('keydown', onEscape, true);
  });

  function start() {
    if (!editing) return;
    setTarget(editing.id);
    setError('');
  }

  async function pick(node: CanvasNode) {
    if (!draft || busy || writing.current || !candidates.has(node.id)) return;
    writing.current = true;
    setError('');
    onBusy(true);
    try {
      const updated = await attachCanvasReference(draft, token, node);
      onSaved(updated);
      reset();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      writing.current = false;
      onBusy(false);
    }
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (!active || (event.key !== 'Enter' && event.key !== ' ') || !(event.target instanceof Element)) return;
    const id = event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id;
    const node = canvas.nodes.find((item) => item.id === id);
    if (!node || !candidates.has(node.id)) return;
    event.preventDefault();
    event.stopPropagation();
    void pick(node);
  }

  return {
    draft, active, candidates, files, error, start, pick, onKeyDown,
    leave: () => { if (!busy && !writing.current) reset(); },
  };
}
