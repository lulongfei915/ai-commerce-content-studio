import { useMemo } from 'react';
import type { FlowNode, projectEdges } from './graph';

type ReferenceProjection = {
  targetId?: string;
  productId: string;
  sourceId?: string;
  candidates: Set<string>;
  files: Set<string>;
};

export function useVisibleCanvas(
  nodes: FlowNode[], edges: ReturnType<typeof projectEdges>, sku: string, relations: boolean,
  focused: string, selectedEdge: string, reference?: ReferenceProjection,
) {
  const related = useMemo(() => new Set([
    focused,
    ...edges.flatMap((edge) =>
      edge.source === focused ? [edge.target] : edge.target === focused ? [edge.source] : [],
    ),
  ]), [edges, focused]);
  const visibleNodes = useMemo(() => nodes.map((node) => {
    if (reference) {
      const selectable = reference.candidates.has(node.id);
      const linked = node.data.kind !== 'creation' && reference.files.has(node.data.file_id ?? '');
      const active = node.id === reference.targetId;
      return {
        ...node,
        hidden: Boolean(node.data.product_id && node.data.product_id !== reference.productId),
        focusable: selectable,
        ariaRole: selectable ? 'button' as const : node.ariaRole,
        className: selectable
          ? `canvas-reference-source${node.id === reference.sourceId ? ' canvas-reference-selected' : ''}`
          : linked ? 'canvas-reference-linked' : active ? 'canvas-focused' : 'canvas-dim',
        data: linked ? { ...node.data, linkedReference: true } : node.data,
      };
    }
    const hidden = Boolean(
      (sku && node.data.product_id && node.data.product_id !== sku) ||
      (relations && focused && !related.has(node.id)),
    );
    const className = node.id === focused ? 'canvas-focused'
      : focused && !related.has(node.id) ? 'canvas-dim' : '';
    return { ...node, hidden, className };
  }), [nodes, sku, relations, focused, related, reference]);
  const visibleIds = useMemo(
    () => new Set(visibleNodes.filter((node) => !node.hidden).map((node) => node.id)),
    [visibleNodes],
  );
  const visibleEdges = useMemo(() => edges
    .filter((edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target))
    .map((edge) => {
      const highlighted = edge.id === selectedEdge ||
        Boolean(focused && [edge.source, edge.target].includes(focused));
      return {
        ...edge,
        className: `${edge.className ?? ''}${highlighted ? ' canvas-edge-active' : focused ? ' canvas-dim' : ''}`,
      };
    }), [edges, focused, selectedEdge, visibleIds]);
  return { visibleNodes, visibleIds, visibleEdges };
}
