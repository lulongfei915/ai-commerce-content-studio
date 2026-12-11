import type { Edge, Node, XYPosition } from '@xyflow/react';
import type { MenuProps } from 'antd';
import type { ReactNode } from 'react';

import type { Draft } from '../creation/api';
import type { ImageExecution } from '../creation/useImageExecution';
import { activeImageStatuses } from '../creation/useImageExecution';
import type { Canvas, CanvasNode, Positions } from './api';
import { nodePreview } from './api';
import type { CanvasNodeRename } from './CanvasNodeTitle';
import { purposeLabel, type Task } from '../tasks/api';

export type FlowNode = Node<CanvasNode & {
  sku?: string;
  rename?: CanvasNodeRename;
  purpose?: string;
  preview?: string;
  imageLabel?: string;
  linkedReference?: boolean;
  imageResults?: { node: CanvasNode; preview: string }[];
  videoResults?: { node: CanvasNode; preview?: string }[];
  selectedOutput?: { id: string; anchor?: string };
  onSelectOutput?: (id: string, anchor?: string) => void;
  canPlayVideo?: boolean;
  videoActions?: {
    preview?: (node: CanvasNode) => void;
    details: (node: CanvasNode) => void;
    place?: (node: CanvasNode) => void;
    reference?: (node: CanvasNode) => void;
    hide?: (node: CanvasNode) => void;
    canHide?: (node: CanvasNode) => boolean;
  };
  syncIssue?: boolean;
  audioResults?: ReactNode;
  textEditor?: ReactNode;
  imageActions?: {
    preview: (node: CanvasNode) => void;
    details: (node: CanvasNode) => void;
    remove?: { label: string; run: () => void };
    reference?: (node: CanvasNode) => void;
    downloads?: ReadonlyMap<string, string>;
  };
  imageJob?: ImageExecution['job'];
  updateImageJob?: ImageExecution['update'];
  nodeMenu?: MenuProps;
}, 'studio'>;

export function projectNodes(
  canvas: Canvas,
  positions: ReadonlyMap<string, XYPosition & { hidden?: true | null }>,
  task: Task,
): FlowNode[] {
  const explicitlyShown = new Set([...positions.keys(), ...canvas.edges.map((edge) => edge.source)]);
  const imageOwners = new Set(canvas.nodes
    .filter((node) => node.kind === 'creation' && node.media === 'image')
    .map((node) => node.source_id));
  const imageResults = new Map<string, NonNullable<FlowNode['data']['imageResults']>>();
  const videoResults = new Map<string, NonNullable<FlowNode['data']['videoResults']>>();
  const videoOwners = new Set(canvas.nodes.filter((node) => node.kind === 'creation' && node.media === 'video')
    .map((node) => node.source_id));
  const inlineIds = new Set<string>();
  const hiddenOwners = new Set([...positions].filter(([id, point]) => id.startsWith('creation:') && point.hidden)
    .map(([id]) => id.slice('creation:'.length)));
  for (const node of canvas.nodes) {
    if (node.kind === 'result' && node.media === 'video' && node.source_creation_id &&
      videoOwners.has(node.source_creation_id)) {
      if (!explicitlyShown.has(node.id)) inlineIds.add(node.id);
      if (!positions.get(node.id)?.hidden) {
        const results = videoResults.get(node.source_creation_id) ?? [];
        results.push({ node, preview: node.previewable && node.file_version
          ? nodePreview(task.id, node.id, node.file_version, node.source_version ?? undefined) : undefined });
        videoResults.set(node.source_creation_id, results);
      }
    }
    if (node.kind !== 'result' || node.media !== 'image' ||
      !node.source_creation_id || !imageOwners.has(node.source_creation_id)) continue;
    if (!explicitlyShown.has(node.id)) inlineIds.add(node.id);
    if (positions.get(node.id)?.hidden || !node.previewable || !node.file_version) continue;
    const results = imageResults.get(node.source_creation_id) ?? [];
    results.push({
      node,
      preview: nodePreview(task.id, node.id, node.file_version, node.source_version ?? undefined),
    });
    imageResults.set(node.source_creation_id, results);
  }
  const visible = canvas.nodes.filter((node) => !(
    positions.get(node.id)?.hidden ||
    (node.kind === 'result' && node.source_creation_id && hiddenOwners.has(node.source_creation_id) &&
      !explicitlyShown.has(node.id)) ||
    inlineIds.has(node.id) ||
    (node.kind === 'result' && node.media === 'image' && node.source_creation_id &&
      !node.file_id && (activeImageStatuses.has(node.status) || node.status === 'cancelled'))
  ));
  const defaults = defaultPositions(visible, positions);
  const purposes = new Map(canvas.creations.map((draft) => [draft.id, purposeLabel[draft.purpose]]));
  const products = new Map(task.products.map((product) => [product.id, product.sku]));
  const imageIds = new Set(visible.filter((node) => node.media === 'image' &&
    (node.kind === 'creation' || (node.previewable && node.file_version))).map((node) => node.id));
  const imageLabels = new Map(
    [...new Set([...positions.keys(), ...imageIds])].filter((id) => imageIds.has(id))
      .map((id, index) => [id, `图片${index + 1}`]),
  );
  const audioLabels = new Map(canvas.nodes.filter((node) => node.media === 'audio')
    .map(({ id }, index) => [id, `音频节点 ${index + 1}`]));
  return visible.map((node) => {
    const sku = products.get(node.product_id ?? '');
    return {
      id: node.id,
      type: 'studio',
      position: positions.get(node.id) ?? defaults[node.id],
      ariaLabel: sku ? `${node.label} · ${sku}` : node.label,
      data: {
        ...node,
        label: audioLabels.get(node.id) ?? node.label,
        sku,
        imageLabel: imageLabels.get(node.id),
        imageResults: node.kind === 'creation' ? imageResults.get(node.source_id) : undefined,
        videoResults: node.kind === 'creation' ? videoResults.get(node.source_id) : undefined,
        purpose: node.kind === 'creation' ? purposes.get(node.source_id) : undefined,
        preview:
          node.previewable && node.file_version && node.media !== 'audio'
            ? nodePreview(task.id, node.id, node.file_version, node.source_version ?? undefined)
            : undefined,
      },
    };
  });
}

export function defaultPositions(
  nodes: CanvasNode[],
  placed?: ReadonlyMap<string, XYPosition>,
): Record<string, XYPosition> {
  const positions: Record<string, XYPosition> = {};
  let inputs = 0;
  let drafts = 0;
  const results = new Map<string, number>();
  for (const node of nodes) {
    if (node.kind === 'creation') {
      positions[node.id] = { x: 270 + (drafts % 3) * 275, y: Math.floor(drafts / 3) * 360 };
      drafts++;
    } else if (node.kind !== 'result') {
      positions[node.id] = { x: -Math.floor(inputs / 4) * 235, y: (inputs % 4) * 170 };
      inputs++;
    }
  }
  for (const node of nodes) {
    if (node.kind !== 'result') continue;
    const owner = node.source_creation_id ?? '';
    const parentId = `creation:${owner}`;
    const parent = placed?.get(parentId) ?? positions[parentId] ?? { x: 270, y: 0 };
    const index = results.get(owner) ?? 0;
    results.set(owner, index + 1);
    positions[node.id] = { x: parent.x + index * 235, y: parent.y + 175 };
  }
  return positions;
}

export function inlineMediaSelection(data: FlowNode['data']) {
  const results = (data.media === 'video' ? data.videoResults : data.imageResults) ?? [];
  const execution = data.imageJob?.id;
  const anchor = data.media === 'video' ? results[0]?.node.id : execution;
  const selected = data.selectedOutput?.anchor === anchor
    ? results.findIndex(({ node }) => node.id === data.selectedOutput?.id) : -1;
  const latest = data.media === 'image' && execution
    ? results.findIndex(({ node }) => node.execution_id === execution) : -1;
  const index = selected >= 0 ? selected : Math.max(0, latest);
  return {
    result: results[index], index, count: results.length,
    change: (offset: number) => {
      const next = results[(index + offset + results.length) % results.length];
      if (next) data.onSelectOutput?.(next.node.id, anchor);
    },
  };
}

export function movePositions(current: Positions, updates: Positions): Positions {
  const next = new Map(current.map((point) => [point.id, point]));
  for (const point of updates) next.set(point.id, point);
  return [...next.values()];
}

export function freePosition(start: XYPosition, nodes: Pick<FlowNode, 'position'>[]): XYPosition {
  const next = { ...start };
  while (
    nodes.some(
      ({ position }) => Math.abs(position.x - next.x) < 205 && Math.abs(position.y - next.y) < 145,
    )
  ) {
    next.y += 155;
  }
  return next;
}

export function projectEdges(canvas: Canvas): Edge[] {
  return [
    ...canvas.edges.map((edge) => ({
      ...edge,
      ariaLabel: '参考素材连线',
      className: 'canvas-reference-edge',
      sourceHandle: 'reference',
      targetHandle: 'input',
    })),
    ...canvas.nodes
      .filter((node) => node.kind === 'result' && node.source_creation_id)
      .map((node) => ({
        id: `output:${node.id}`,
        source: `creation:${node.source_creation_id}`,
        target: node.id,
        sourceHandle: 'output',
        targetHandle: 'origin',
        className: 'canvas-result-edge',
        selectable: false,
      })),
  ];
}

export function reachable(from: string, to: string, edges: Edge[]) {
  const pending = [from];
  const visited = new Set<string>();
  while (pending.length) {
    const node = pending.pop()!;
    if (node === to) return true;
    if (visited.has(node)) continue;
    visited.add(node);
    for (const edge of edges) {
      if (edge.source === node) pending.push(edge.target);
    }
  }
  return false;
}

export function referenceIssue(source: CanvasNode, target: Draft, edges: Edge[]) {
  if (source.product_id && source.product_id !== target.product_id) return '该素材属于其他 SKU。';
  if (reachable(`creation:${target.id}`, source.id, edges)) return '该连接会形成循环依赖。';
  if (
    !source.referenceable ||
    (source.allowed_purposes && !source.allowed_purposes.includes(target.purpose))
  )
    return '该素材不可引用至当前用途。';
  if (source.media === 'video' && target.purpose !== 'video') return '图片生成不支持视频参考。';
  if (target.references.some((ref) => ref.file_id === source.file_id)) return '该文件已被引用。';
  return '';
}
