import { CloseOutlined } from '@ant-design/icons';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { XYPosition } from '@xyflow/react';

import { ModalContainer } from '../../shared/ui/ModalContainer';

export function CanvasPanel({
  title,
  children,
  onClose,
  stage,
  anchor,
  returnFocusId,
  busy,
  editor,
  suspended = false,
  nonmodal = false,
  compact = false,
  preview = false,
  casePicker = false,
  dockId,
  passive = false,
  point,
  trigger,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  stage: HTMLElement;
  anchor?: HTMLElement | null;
  returnFocusId?: string;
  busy: boolean;
  editor: boolean;
  suspended?: boolean;
  nonmodal?: boolean;
  compact?: boolean;
  preview?: boolean;
  casePicker?: boolean;
  dockId?: string;
  passive?: boolean;
  point?: XYPosition;
  trigger?: HTMLElement;
}) {
  const label = useId();
  const panel = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState({ left: 12, top: 12, width: 480 });
  useLayoutEffect(() => {
    if (preview || dockId || casePicker) return;
    function place() {
      const bounds = stage.getBoundingClientRect();
      const node = anchor?.getBoundingClientRect();
      const preferredWidth = Math.max(0, Math.min(editor ? 728 : compact ? 260 : 448, bounds.width - 24));
      if (nonmodal && point) {
        const height = panel.current?.offsetHeight ?? 120;
        const below = point.y + 8;
        const top = below + height <= bounds.height - 62 ? below : point.y - height - 52;
        setPosition({
          left: Math.max(12, Math.min(bounds.width - preferredWidth - 12, point.x - preferredWidth / 2)),
          top: Math.max(92, Math.min(bounds.height - 120, top)),
          width: preferredWidth,
        });
        return;
      }
      const nodeLeft = (node?.left ?? bounds.left) - bounds.left;
      const nodeTop = (node?.top ?? bounds.top) - bounds.top;
      const below = (node?.bottom ?? bounds.top) - bounds.top + 12;
      const right = nodeLeft + (node?.width ?? 0) + 12;
      const bottom = editor ? 58 : 12;
      const minHeight = editor ? 240 : 220;
      const fitsBelow = below + minHeight <= bounds.height - bottom;
      const leftSpace = nodeLeft - 24;
      const rightSpace = bounds.width - right - 12;
      const sideWidth = Math.min(preferredWidth, Math.max(leftSpace, rightSpace));
      const fitsAbove = nodeTop > minHeight + 76;
      const useSide = node && !fitsBelow && !fitsAbove && sideWidth >= (editor ? 375 : 280);
      const width = useSide ? sideWidth : preferredWidth;
      const maxLeft = bounds.width - width - 12;
      const center = node ? nodeLeft + (node.width - width) / 2 : (bounds.width - width) / 2;
      const x = useSide ? (rightSpace >= leftSpace ? right : nodeLeft - width - 12) : center;
      const y =
        node && fitsBelow ? below : fitsAbove ? nodeTop - minHeight - 58 : useSide ? nodeTop : 68;
      setPosition({
        left: Math.max(12, Math.min(maxLeft, x)),
        top: Math.max(8, Math.min(bounds.height - minHeight - bottom, y)),
        width,
      });
    }
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    if (anchor) observer.observe(anchor);
    if (nonmodal && panel.current) observer.observe(panel.current);
    const changes = new MutationObserver(place);
    if (anchor) {
      changes.observe(anchor, { attributes: true, attributeFilter: ['style'] });
      const viewport = anchor.closest('.react-flow__viewport');
      if (viewport) changes.observe(viewport, { attributes: true, attributeFilter: ['style'] });
    }
    return () => {
      observer.disconnect();
      changes.disconnect();
    };
  }, [anchor, casePicker, compact, dockId, editor, nonmodal, point, preview, stage]);
  useLayoutEffect(() => {
    if (passive) return;
    const origin = trigger ?? document.activeElement as HTMLElement | null;
    const element = panel.current;
    function findNode() {
      return returnFocusId
        ? stage.querySelector<HTMLElement>(
            `.react-flow__node[data-id="${CSS.escape(returnFocusId)}"]`,
          )
        : undefined;
    }
    const firstChoice = compact ? element?.querySelector<HTMLElement>('[data-canvas-choice]') : undefined;
    ((editor ? findNode() : firstChoice) ?? close.current)?.focus({ preventScroll: true });
    return () => {
      const shouldRestore = !nonmodal || element?.contains(document.activeElement) || document.activeElement === document.body;
      if (!shouldRestore) return;
      function restoreFocus(remaining: number) {
        if (!stage.isConnected || stage.querySelector('.canvas-panel') ||
          (dockId && document.getElementById(dockId))) return;
        const fallback = stage.querySelector<HTMLElement>('.canvas-tools button[aria-label="添加节点"]');
        const target = findNode() ?? (origin?.isConnected ? origin : fallback);
        if (target?.isConnected && !target.closest('[inert]')) {
          target.focus({ preventScroll: true });
          if (document.activeElement === target) return;
        }
        if (remaining > 0) requestAnimationFrame(() => restoreFocus(remaining - 1));
      }
      requestAnimationFrame(() => requestAnimationFrame(() => restoreFocus(8)));
    };
  }, [compact, dockId, editor, nonmodal, passive, returnFocusId, stage, trigger, title]);
  useEffect(() => {
    if (!nonmodal || dockId) return;
    function dismiss(event: PointerEvent) {
      if (!busy && event.target instanceof Node && !panel.current?.contains(event.target) &&
        !trigger?.contains(event.target)) onClose();
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [busy, dockId, nonmodal, onClose, trigger]);
  useEffect(() => {
    if (suspended) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing || stage.querySelector('dialog[open]')) return;
      if (dockId && !passive && (!(event.target instanceof Node) ||
        (!panel.current?.contains(event.target) && !trigger?.contains(event.target)))) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[data-parameter-open], [data-reference-mention-open], [data-material-open], .composer-material-menu, .canvas-preview-menu, .canvas-preview-more[aria-expanded="true"], .node-list-rename, .canvas-node-rename')
      ) return;
      event.stopPropagation();
      event.preventDefault();
      if (!busy) onClose();
    }
    document.addEventListener('keydown', onEscape, true);
    return () => document.removeEventListener('keydown', onEscape, true);
  }, [busy, dockId, onClose, passive, stage, suspended, trigger]);
  const style = {
    '--panel-left': `${position.left}px`,
    '--panel-top': `${position.top}px`,
    '--panel-width': `${position.width}px`,
  } as CSSProperties;
  const content = (
      <section
        id={dockId}
        ref={panel}
        role="dialog"
        aria-modal={!editor && !nonmodal}
        aria-labelledby={label}
        style={style}
        className={`canvas-panel${editor ? ' canvas-panel-editor canvas-composer-panel' : ''}${compact ? ' canvas-panel-compact' : ''}${preview ? ' canvas-panel-preview' : ''}${casePicker ? ' canvas-panel-case-picker' : ''}${dockId ? ' canvas-panel-docked' : ''} nodrag nopan nowheel`}
        onKeyDown={(event) => {
          if (event.target instanceof HTMLElement && !panel.current?.contains(event.target)) return;
          if (compact && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            const choices = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-canvas-choice]:not(:disabled)') ?? []);
            const index = choices.findIndex((choice) => choice === document.activeElement);
            const last = choices.length - 1;
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? last
              : event.key === 'ArrowDown' ? (index + 1) % choices.length : index <= 0 ? last : index - 1;
            event.preventDefault();
            choices[next]?.focus();
          }
          if (editor || nonmodal || event.key !== 'Tab' || !panel.current) return;
          const items = Array.from(
            panel.current.querySelectorAll<HTMLElement>(
              'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), details > summary:first-child, video[controls], [tabindex="0"]',
            ),
          ).filter((item) =>
            !item.closest('details:not([open]) > :not(summary), .canvas-preview-menu') && item.getClientRects().length > 0,
          );
          const first = items[0];
          const last = items.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <header className="canvas-panel-header">
          <h3 id={label}>{title}</h3>
          <button
            ref={close}
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={dockId ? '关闭节点列表' : '关闭画布浮层'}
            title="关闭"
          >
            <CloseOutlined />
          </button>
        </header>
        <div className="canvas-panel-content">
          <ModalContainer.Provider value={stage}>{children}</ModalContainer.Provider>
        </div>
      </section>
  );
  return dockId ? content : (
    <div
      className={`canvas-scrim${editor ? ' canvas-editor-layer' : ''}${nonmodal ? ' canvas-picker-layer' : ''}${casePicker ? ' canvas-case-picker-layer' : ''}`}
      hidden={suspended}
      onPointerDown={(event) => {
        if (event.currentTarget === event.target && !busy) onClose();
      }}
    >
      {content}
    </div>
  );
}
