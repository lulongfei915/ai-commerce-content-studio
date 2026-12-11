import {
  Background,
  NodeToolbar,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useNodesState,
  useReactFlow,
  useStoreApi,
} from '@xyflow/react';
import type { Connection, XYPosition } from '@xyflow/react';
import { EyeOutlined, LinkOutlined, EditOutlined, DeleteOutlined, ApartmentOutlined, SettingOutlined, UnorderedListOutlined } from '@ant-design/icons';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import '@xyflow/react/dist/style.css';
import { ApiError, apiWrite } from '../../shared/api/client';

import { actionError, removeReference } from '../creation/api';
import type { Draft } from '../creation/api';
import { canPreviewVideo } from '../auth/session';
import type { CanvasProps, SaveQueue } from './CanvasPage';
import { CanvasAddPicker, type ImagePurpose } from './CanvasAddPicker';
import { CanvasHeader } from './CanvasHeader';
import { CanvasMediaPreview } from './CanvasMediaPreview';
import { CanvasVideoNotice } from './CanvasVideoNotice';
import { CanvasPanelContent } from './CanvasPanelContent';
import { CanvasReferenceMode } from './CanvasReferenceMode';
import { AddChoices, CanvasTools, ToolButton, type AddKind } from './CanvasTools';
import type { Canvas, CanvasNode, Positions, Viewport } from './api';
import { audioPath, createTextNode, writeCanvasNode, type AudioNode, type NodeAction } from './api';
import { CanvasAudioResults, type AudioValues } from './CanvasAudio';
import { CanvasTextEditor } from './CanvasTextEditor';
import { canHideResult, canvasBatchRemoval, canvasNodeRemoval, isCanvasTypingTarget } from './canvasNodeRemoval';
import {
  defaultPositions,
  freePosition,
  movePositions,
  projectEdges,
  projectNodes,
  referenceIssue,
} from './graph';
import type { FlowNode } from './graph';
import { MediaNode } from './MediaNode';
import { attachCanvasReference } from './referenceCandidates';
import { useCanvasCamera, useInitialCanvasViewport } from './useCanvasCamera';
import { useComposerCamera } from './useComposerCamera';
import { useCanvasDraftPanel, type PanelState } from './useCanvasDraftPanel';
import { useCanvasExecution } from './useCanvasExecution';
import { useCanvasDownloads } from './useCanvasDownloads';
import { useCanvasReferenceMode } from './useCanvasReferenceMode';
import { useVisibleCanvas } from './useVisibleCanvas';
import { useStudioTheme } from '../../styles/theme';

const nodeTypes = { studio: MediaNode };
const allImagePurposes: ImagePurpose[] = ['main', 'detail'];
type AddIntent = Extract<PanelState, { kind: AddKind }>;

type BoardProps = CanvasProps & {
  canvas: Canvas;
  layout: SaveQueue<Positions>;
  viewport: SaveQueue<Viewport>;
  reload: () => Promise<Canvas>;
  onReferenceSaved: (draft: Draft) => void;
  onReady: () => void;
};

export function CanvasBoard(props: BoardProps) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}

function Board(props: BoardProps) {
  const { mode } = useStudioTheme();
  const {
    canvas, task, session, layout, viewport, active, busy, reload, onSelect, onSaved, onBusy,
  } = props;
  const flow = useReactFlow<FlowNode>();
  const flowStore = useStoreApi();
  const stage = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = background.current;
    if (!element) return;
    const updateZoom = (zoom: number) => element.style.setProperty('--canvas-zoom', String(zoom));
    updateZoom(flowStore.getState().transform[2]);
    return flowStore.subscribe(({ transform }, previous) => {
      if (transform[2] !== previous.transform[2]) updateZoom(transform[2]);
    });
  }, [flowStore]);
  const nodeListId = useId();
  const overNodeList = useRef(false);
  const [sku, setSku] = useState(
    () =>
      props.drafts.find((draft) => draft.id === active)?.product_id ?? task.products[0]?.id ?? '',
  );
  const [focused, setFocused] = useState(active ? `creation:${active}` : '');
  const [boxSelected, setBoxSelected] = useState(false);
  const [selectedEdge, setSelectedEdge] = useState('');
  const [relations, setRelations] = useState(false);
  const [moving, setMoving] = useState(false);
  const [menu, setMenu] = useState<{ position?: XYPosition; screen?: XYPosition }>();
  const [linking, setLinking] = useState('');
  const [mediaPreview, setMediaPreview] = useState<CanvasNode>();
  const [error, setError] = useState('');
  const [audioEdits, setAudioEdits] = useState<Record<string, { values: AudioValues; version: number }>>({});
  const [selectedOutputs, setSelectedOutputs] = useState<Record<string, NonNullable<FlowNode['data']['selectedOutput']>>>({});
  const audioNodes = canvas.audio_nodes ?? [];
  function editAudio(id: string, version: number, values?: AudioValues) {
    setAudioEdits((current) => {
      if (values) return { ...current, [id]: { values, version: current[id]?.version ?? version } };
      const next = { ...current };
      delete next[id];
      return next;
    });
  }
  const [panel, setPanel] = useCanvasDraftPanel(props, setError, async (id) => {
    const nodeId = id.slice('creation:'.length);
    const change = audioEdits[nodeId];
    if (!change) return;
    await apiWrite(audioPath(task.id, nodeId), session.csrf_token, {
      ...change.values, expected_version: change.version,
    }, 'PUT');
    editAudio(nodeId, change.version);
    await refreshAfter();
  });
  const addPicker = panel?.kind === 'photos' || panel?.kind === 'image' ||
    panel?.kind === 'video' || panel?.kind === 'audio' ? panel : undefined;
  const listOpen = panel?.kind === 'results';
  const pickerProduct = task.products.find(({ id }) => id === addPicker?.productId);
  const editable = session.permissions.includes('create');
  const token = session.csrf_token;
  const edges = useMemo(() => projectEdges(canvas), [canvas]);
  const byId = useMemo(() => new Map(canvas.nodes.map((node) => [node.id, node])), [canvas.nodes]);
  const positions = useMemo(
    () => new Map(layout.value.map((point) => [point.id, point])),
    [layout.value],
  );
  const modelNodes = useMemo(
    () => projectNodes(canvas, positions, task),
    [canvas, positions, task],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(modelNodes);
  const editing = panel?.kind === 'edit' ? byId.get(panel.id) : undefined;
  const reference = useCanvasReferenceMode({
    flow, stage, canvas, boardNodes: modelNodes, editing, drafts: props.drafts, busy, token, onBusy,
    onSaved: syncReference,
  });
  const { active: pickingReference, candidates, files } = reference;
  const referenceProduct = reference.draft?.product_id;
  const referenceProjection = useMemo(() => referenceProduct ? {
    targetId: editing?.id, productId: referenceProduct, candidates, files,
  } : undefined, [editing?.id, referenceProduct, candidates, files]);
  const { visibleNodes, visibleIds, visibleEdges } = useVisibleCanvas(
    nodes, edges, sku, relations, focused, selectedEdge, referenceProjection,
  );
  const revealViewport = useInitialCanvasViewport(
    flow, visibleIds.size, Boolean(canvas.viewport), props.onReady,
  );
  const [downloadRevision, setDownloadRevision] = useState(0);
  const downloads = useCanvasDownloads(task, session, downloadRevision);
  const { execution, executionNodes } = useCanvasExecution({
    canvasNodes: canvas.nodes, visibleNodes, taskId: task.id, session,
    draft: props.drafts.find((item) => item.id === editing?.source_id),
    actionable: editable && !pickingReference && !busy,
    imageActions: !pickingReference && !busy ? {
      preview: setMediaPreview,
      details: (node) => open(node),
      reference: editable && !moving ? startLink : undefined,
      downloads,
    } : undefined,
  });
  useLayoutEffect(() => {
    setNodes((current) => {
      // Apply graph changes before paint and retain measurements for surviving nodes.
      const previous = new Map(current.map((node) => [node.id, node]));
      return modelNodes.map((node) => {
        const prior = previous.get(node.id);
        return prior ? { ...node, measured: prior.measured, selected: prior.selected } : node;
      });
    });
  }, [modelNodes, setNodes]);
  useLayoutEffect(() => {
    if (background.current)
      background.current.inert = Boolean(panel && !pickingReference && !addPicker &&
        panel.kind !== 'results' && (panel.kind !== 'edit' || busy));
  }, [panel, busy, pickingReference, addPicker]);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(undefined);
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [menu]);

  const focusedNode = byId.get(focused);
  const removed = layout.value.filter((point) => point.hidden && byId.has(point.id));
  useComposerCamera(flow, stage, editing?.id);

  function connect(sourceId: string, targetId: string) {
    const source = byId.get(sourceId);
    const target = props.drafts.find((draft) => `creation:${draft.id}` === targetId);
    if (!editable || busy || !source || !target) return;
    const message = referenceIssue(source, target, edges);
    setError(message);
    if (message) return;
    void setPanel({ kind: 'edit', id: targetId }, () => {
      setFocused(targetId);
      setSelectedEdge('');
      setLinking('');
      setMenu(undefined);
      onSelect(target.id);
    }, {
      run: async () => {
        const updated = await attachCanvasReference(target, token, source);
        syncReference(updated);
      },
    });
  }

  const saveCamera = viewport.save;

  const camera = useCanvasCamera(flow, focused, saveCamera);

  function open(node: CanvasNode, after?: () => void) {
    if (node.media === 'text') {
      clearPanel(after);
      return;
    }
    if (node.kind === 'creation' && !editable) return;
    void setPanel({ kind: node.kind === 'creation' ? 'edit' : 'preview', id: node.id }, () => {
      if (node.kind === 'creation' && node.media !== 'audio') onSelect(node.source_id);
      after?.();
    });
  }

  function startLink(node: CanvasNode) {
    void setPanel(undefined, () => {
      setFocused(node.id);
      setSelectedEdge('');
      setLinking(node.id);
      setError('');
    });
  }

  function selectNode(event: MouseEvent, node: FlowNode) {
    if (pickingReference) {
      void reference.pick(node.data);
      return;
    }
    setMenu(undefined);
    if (moving || busy) return;
    setBoxSelected(false);
    const target = event.currentTarget;
    const select = () => {
      setSelectedEdge('');
      setFocused(node.id);
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    };
    if (linking && node.data.kind === 'creation' && node.data.media !== 'text') connect(linking, node.id);
    else if (node.data.kind === 'creation') open(node.data, select);
    else clearPanel(select);
  }

  function addPositions(ids: string[], requested?: XYPosition) {
    const pending = ids.filter((id) => !positions.has(id) && !modelNodes.some((node) => node.id === id));
    if (!pending.length) return;
    const bounds = stage.current?.getBoundingClientRect();
    const center = bounds
      ? flow.screenToFlowPosition({
          x: bounds.left + bounds.width / 2,
          y: bounds.top + bounds.height / 2,
        })
      : { x: 100, y: 70 };
    const initialPosition = pending[0].startsWith('creation:')
      ? {
          x: center.x + (nodes.length && bounds && bounds.width > 700 ? 120 : -100),
          y: center.y - 135,
        }
      : { x: center.x - 100, y: center.y - 70 };
    const occupied = nodes.map(({ position }) => ({ position }));
    const additions = pending.map((id) => {
      const position = freePosition(requested ?? initialPosition, occupied);
      occupied.push({ position });
      return { id, ...position };
    });
    layout.save(movePositions(layout.value, additions));
    setFocused(pending[0]);
    setRelations(false);
  }

  function addPosition(id: string, requested?: XYPosition) {
    addPositions([id], requested);
  }

  async function changeNode(node: FlowNode, action: NodeAction) {
    const point = action.kind === 'copy' ? freePosition(
      { x: node.position.x + 34, y: node.position.y + (node.measured?.height ?? 160) + 24 },
      nodes,
    ) : node.position;
    const copied = await writeCanvasNode(task.id, node.id, token, layout.version, point, action)
      .catch(async (cause: unknown) => {
        if (!(cause instanceof ApiError) || cause.code !== 'version_conflict') throw cause;
        const current = await reload();
        layout.reset(current.layout.positions ?? [], current.layout.version ?? 0);
        throw new Error('画布已同步其他成员的修改，请重试。');
      });
    const updated = await reload();
    layout.reset(updated.layout.positions ?? [], updated.layout.version ?? 0);
    if (copied) {
      setFocused(copied.id);
      setSelectedEdge('');
      setRelations(false);
      const zoom = flow.getZoom();
      void flow.setCenter(point.x + 80, point.y + 70, { duration: 160, zoom }).then(() => saveCamera(flow.getViewport()));
    } else if (action.kind === 'delete' && focused === node.id) {
      setFocused('');
      setSelectedEdge('');
      setRelations(false);
    }
  }

  function imagePurposes(productId: string): ImagePurpose[] {
    const scoped = allImagePurposes.filter((purpose) =>
      task.positions.some((item) => item.product_id === productId && item.purpose === purpose));
    return scoped.length ? scoped : allImagePurposes;
  }

  function createNode(productId: string, purpose: Draft['purpose'], position?: XYPosition) {
    if (busy || !editable) return;
    const primary = !props.drafts.some((item) =>
      item.product_id === productId && item.purpose === purpose && item.slot === 'primary');
    let created: Draft | undefined;
    void setPanel(() => created ? { kind: 'edit', id: `creation:${created.id}` } : panel, undefined, {
      run: async () => {
        created = await props.onCreate(productId, purpose, primary);
        if (!created) return;
        const id = `creation:${created.id}`;
        addPosition(id, position);
        setFocused(id);
        setRelations(false);
        await refreshAfter();
      },
    });
  }

  function chooseAdd(kind: AddKind, origin: HTMLElement) {
    if (busy || (!editable && kind !== 'results')) return;
    const bounds = stage.current?.getBoundingClientRect();
    const button = origin.getBoundingClientRect();
    const point = menu?.screen ?? (bounds && {
      x: button.left - bounds.left + button.width / 2,
      y: button.bottom - bounds.top,
    });
    const position = menu?.position;
    setMenu(undefined);
    if (kind === 'text') {
      void setPanel(undefined, undefined, {
        run: async () => {
          const created = await createTextNode(task.id, token);
          addPosition(`creation:${created.id}`, position);
          await reload();
        },
      });
      return;
    }
    const productId = sku || (task.products.length === 1 ? task.products[0].id : '');
    openAdd({ kind, point, position, origin }, productId);
  }

  function openAdd(
    intent: AddIntent,
    productId: string,
  ) {
    if (productId && intent.kind === 'audio') {
      let created: AudioNode | undefined;
      void setPanel(() => created ? { kind: 'edit', id: `creation:${created.id}` } : panel, undefined, {
        run: async () => {
          created = await apiWrite<AudioNode>(audioPath(task.id), token, { product_id: productId });
          const id = `creation:${created.id}`;
          addPosition(id, intent.position);
          setFocused(id);
          setRelations(false);
          await reload();
        },
      });
      return;
    }
    if (productId && intent.kind === 'video') {
      createNode(productId, 'video', intent.position);
      return;
    }
    if (productId && intent.kind === 'image' && !intent.choosePurpose) {
      const purposes = imagePurposes(productId);
      if (purposes.length === 1) {
        createNode(productId, purposes[0], intent.position);
        return;
      }
    }
    void setPanel({ ...intent, productId: productId || undefined });
  }

  function filterSku(next: string) {
    if (pickingReference || busy) return;
    clearPanel(() => {
      setSku(next);
      setNodeSelection();
      setFocused('');
      setRelations(false);
      setSelectedEdge('');
      setMenu(undefined);
      requestAnimationFrame(() => void camera('fit'));
    });
  }

  function syncReference(draft: Draft) {
    props.onReferenceSaved(draft);
    void refreshAfter();
  }

  async function refreshAfter(draft?: Draft) {
    if (draft) onSaved(draft);
    try {
      await reload();
      setDownloadRevision((value) => value + 1);
    } catch (cause) {
      setError(actionError(cause));
    }
  }

  function clearPanel(after?: () => void) {
    void setPanel(undefined, () => {
      setLinking('');
      after?.();
    });
  }

  function setNodeSelection(ids = new Set<string>()) {
    setNodes((current) => current.map((node) =>
      Boolean(node.selected) === ids.has(node.id) ? node : { ...node, selected: ids.has(node.id) },
    ));
    setBoxSelected(ids.size > 0);
  }

  const selectedReference = canvas.edges.find((edge) => edge.id === selectedEdge);
  const edgeDraft = props.drafts.find(
    (draft) => `creation:${draft.id}` === selectedReference?.target,
  );
  const canRemoveEdge = edgeDraft?.references.some(
    (ref) => ref.id === selectedEdge && ref.origin === 'independent',
  );
  const removalOptions = {
    ...props, taskId: task.id,
    audioNodes,
    onDiscardAudio: (node: AudioNode) => {
      props.onDiscard(node.id);
      editAudio(node.id, node.version);
    },
    locked: pickingReference || moving || Boolean(panel && panel.kind !== 'edit'),
    setPanel, refresh: refreshAfter, clearSelection: () => {
      setNodeSelection();
      setFocused('');
      setSelectedEdge('');
      setLinking('');
      setRelations(false);
    },
  };
  const removal = canvasNodeRemoval({
    ...removalOptions,
    node: visibleIds.has(focused) ? focusedNode : undefined,
    point: nodes.find((node) => node.id === focused)?.position,
  });
  const selection = boxSelected && !moving && !pickingReference
    ? visibleNodes.filter((node) => !node.hidden && node.selected) : [];
  const batch = canvasBatchRemoval({
    ...removalOptions, locked: removalOptions.locked || Boolean(menu || mediaPreview || linking),
  }, selection.map(({ data, position }) => ({ node: data, point: position })), {
    reload,
    editingId: editing?.id,
    finish: (failed, message) => {
      setNodeSelection(failed);
      setFocused('');
      setSelectedEdge('');
      setRelations(false);
      setError(message);
      setDownloadRevision((value) => value + 1);
      stage.current?.focus({ preventScroll: true });
    },
  });
  const imageAsset = focusedNode?.media === 'image' && focusedNode.kind !== 'creation' &&
    Boolean(focusedNode.previewable && focusedNode.file_version);
  const allowImageRemoval = editable && !removalOptions.locked &&
    !selection.length && !menu && !editing && !mediaPreview;
  const videoPreviewAllowed = canPreviewVideo(session);
  const canRenameNodes = editable && task.status !== 'archived';
  const renameDisabled = busy || moving || pickingReference || Boolean(linking || menu || mediaPreview) ||
    layout.state !== 'saved';
  const interactiveNodes = executionNodes.map((node): FlowNode => {
    if (canRenameNodes && !node.hidden) {
      node = { ...node, data: { ...node.data, rename: {
        disabled: renameDisabled,
        save: async (name) => {
          onBusy(true);
          try {
            await changeNode(node, { kind: 'rename', name });
          } finally {
            onBusy(false);
          }
        },
      } } };
    }
    if (node.data.kind === 'creation') {
      const id = node.id;
      node = { ...node, data: { ...node.data, selectedOutput: selectedOutputs[id],
        onSelectOutput: (output, anchor) => setSelectedOutputs((current) => ({
          ...current, [id]: { id: output, anchor },
        })),
      } };
    }
    const audio = node.data.media === 'audio' ? audioNodes.find((item) => item.id === node.data.source_id) : undefined;
    if (audio?.runs.length) {
      node = { ...node, data: { ...node.data, audioResults: <CanvasAudioResults
        label={node.data.display_name ?? node.data.label}
        node={audio} task={task.id} token={token} editable={editable && !busy && !pickingReference}
        user={session.user_id} manage={session.permissions.includes('manage')}
        play={videoPreviewAllowed} download={session.permissions.includes('download')}
        onRefresh={async () => { await reload(); }} /> } };
    }
    if (node.data.text) {
      node = { ...node, data: { ...node.data, textEditor: <CanvasTextEditor
        node={node.data.source_id} content={node.data.text} task={task.id} token={token}
        editable={editable && task.status !== 'archived'}
        suspended={busy || moving || pickingReference || Boolean(linking)}
        reload={reload} /> } };
    }
    if (node.data.media === 'video') {
      node = { ...node, data: { ...node.data, canPlayVideo: videoPreviewAllowed } };
    }
    if (node.data.media === 'video' && !busy && !moving && !pickingReference) {
      const generation = node.data.kind === 'creation';
      const removeVideo = (result: CanvasNode) => canvasNodeRemoval({
        ...removalOptions, node: result,
        point: positions.get(result.id) ?? (generation
          ? { x: node.position.x, y: node.position.y + 175 } : node.position),
      });
      node = { ...node, data: { ...node.data, videoActions: {
        preview: videoPreviewAllowed ? setMediaPreview : undefined,
        details: (result) => open(result),
        place: editable && generation ? (result) => addPosition(result.id) : undefined,
        reference: editable && !generation ? startLink : undefined,
        hide: editable ? (result) => removeVideo(result).remove() : undefined,
        canHide: (result) => !removalOptions.locked &&
          (generation ? canHideResult(result, canvas) : removeVideo(result).canRemoveAsset),
      } } };
    }
    if (busy || moving || pickingReference) return node;
    const { imageActions } = node.data;
    if (allowImageRemoval && imageActions && node.data.kind !== 'creation' && node.data.preview) {
      const assetRemoval = canvasNodeRemoval({ ...removalOptions, node: node.data, point: node.position });
      if (assetRemoval.canRemoveAsset) {
        node = { ...node, data: { ...node.data, imageActions: {
          ...imageActions, remove: { label: assetRemoval.assetLabel, run: assetRemoval.remove },
        } } };
      }
    }
    const nodeRemoval = node.data.kind === 'creation' && editable
      ? canvasNodeRemoval({ ...removalOptions, node: node.data, point: node.position })
      : undefined;
    const imageCreation = editable && node.data.kind === 'creation' && node.data.media === 'image';
    const showAll = relations && node.id === focused;
    const items = [
      ...(edges.some((edge) => edge.source === node.id || edge.target === node.id) ? [{
        key: 'relations', label: showAll ? '显示全部节点' : '仅显示选中关系',
        icon: <ApartmentOutlined aria-hidden="true" />,
      }] : []),
      ...(imageCreation ? [{
        key: 'purpose', label: '节点设置 · 新建其他用途',
        icon: <SettingOutlined aria-hidden="true" />,
      }] : []),
      ...(nodeRemoval?.canRemoveCreation ? [{
        key: 'remove', label: nodeRemoval.submitted ? '从画布移除' : '删除草稿',
        danger: true, icon: <DeleteOutlined aria-hidden="true" />,
      }] : []),
    ];
    if (!items.length) return node;
    return { ...node, data: { ...node.data, nodeMenu: {
      items,
      onClick: ({ key }) => {
        if (key === 'relations') clearPanel(() => {
          setFocused(node.id);
          setRelations(!showAll);
        });
        if (key === 'remove') nodeRemoval?.remove();
        if (key === 'purpose') {
          const origin = stage.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(node.id)}"]`);
          openAdd({ kind: 'image', choosePurpose: true, origin: origin ?? undefined }, node.data.product_id ?? '');
        }
      },
    } } };
  });
  const panelContent = panel && !addPicker && stage.current && (
    <CanvasPanelContent
      key={panel.kind}
      {...props}
      panel={panel}
      nodeListId={nodeListId}
      removedNodes={removed.flatMap((point) => {
        const node = byId.get(point.id);
        return node ? [node] : [];
      })}
      onRestore={(id) => clearPanel(() => {
        layout.save(layout.value.map((point) =>
          point.id === id ? { id, x: point.x, y: point.y } : point));
        setFocused(id);
        setRelations(false);
        setSku(byId.get(id)?.product_id ?? '');
        requestAnimationFrame(() => void camera('focus', id));
      })}
      stage={stage.current}
      boardNodes={modelNodes}
      listedNodes={interactiveNodes.filter(({ hidden }) => !hidden)}
      nodeActionsReady={layout.state === 'saved'}
      onNodeAction={changeNode}
      downloads={downloads}
      addPosition={addPosition}
      onClose={() => clearPanel()}
      pickingReference={pickingReference}
      execution={execution}
      audioEdit={editing && audioEdits[editing.source_id]}
      onAudioEdit={editAudio}
      onAudioRefresh={async () => { await reload(); }}
      onPickReference={() => {
        reference.start();
        setMenu(undefined);
        setLinking('');
        setSelectedEdge('');
        setError('');
      }}
      onRefresh={refreshAfter}
      onLocate={(id) => clearPanel(() => {
        const sourceId = byId.get(id)?.source_creation_id;
        const target = sourceId && !modelNodes.some((node) => node.id === id)
          ? `creation:${sourceId}` : id;
        setFocused(target);
        requestAnimationFrame(() => void camera('focus', target));
      })}
    />
  );
  return (
    <div className="canvas-shell">
      <CanvasVideoNotice key={task.id} jobs={execution.jobs} />
      <CanvasHeader
        products={task.products}
        sku={sku}
        layout={layout}
        viewport={viewport}
        reload={reload}
        onError={setError}
        onSku={filterSku}
        skuLocked={pickingReference || busy}
      />
      {!pickingReference && (
        <div className="canvas-node-list-flyout"
          onPointerEnter={(event) => { overNodeList.current = event.pointerType !== 'touch'; }}
          onPointerLeave={(event) => {
            overNodeList.current = false;
            if (listOpen && panel.hover && !busy && !event.currentTarget.contains(document.activeElement)) clearPanel();
          }}
          onBlur={(event) => {
            if (listOpen && panel.hover && !busy && !overNodeList.current &&
              !event.currentTarget.contains(event.relatedTarget)) clearPanel();
          }}
        >
          <button
            type="button"
            className="canvas-node-list-toggle"
            aria-expanded={listOpen}
            aria-controls={listOpen ? nodeListId : undefined}
            disabled={busy}
            onPointerEnter={(event) => {
              if (event.pointerType !== 'touch' && !panel && !menu && !linking && !busy && !mediaPreview) {
                void setPanel({ kind: 'results', origin: event.currentTarget, hover: true });
              }
            }}
            onClick={(event) => {
              setMenu(undefined);
              if (listOpen && !panel.hover) clearPanel();
              else void setPanel({ kind: 'results', origin: event.currentTarget });
            }}
          >
            <UnorderedListOutlined aria-hidden="true" /> 节点列表
          </button>
          {listOpen && panelContent}
        </div>
      )}
      <div
        className="canvas-stage"
        data-editing-media={editing?.media}
        data-reference-mode={pickingReference || undefined}
        data-grab-mode={moving || undefined}
        ref={stage}
        tabIndex={-1}
        onKeyDownCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('.canvas-node-rename, .canvas-node-title')) return;
          if (selection.length && !isCanvasTypingTarget(event.target) &&
            !event.nativeEvent.isComposing && !event.metaKey && !event.ctrlKey && !event.altKey) {
            if (event.key === 'Escape' && !menu && !mediaPreview && !busy) {
              event.preventDefault();
              event.stopPropagation();
              setNodeSelection();
              stage.current?.focus({ preventScroll: true });
              return;
            }
            if (event.key === 'Delete' || event.key === 'Backspace') {
              event.preventDefault();
              event.stopPropagation();
              if (!event.repeat) batch.remove();
              return;
            }
          }
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            const node = (event.target as HTMLElement).closest('.react-flow__node')
              ?.querySelector<HTMLElement>('[data-canvas-node-menu]');
            if (node && !pickingReference && !busy) {
              const { left, top } = node.getBoundingClientRect();
              event.preventDefault();
              node.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, clientX: left, clientY: top }));
            }
          }
          reference.onKeyDown(event);
          removal.onKeyDown(event);
        }}
        onDoubleClick={(event) => {
          if (
            !editable || busy ||
            moving ||
            panel ||
            !(event.target instanceof HTMLElement) ||
            !event.target.classList.contains('react-flow__pane')
          )
            return;
          const bounds = event.currentTarget.getBoundingClientRect();
          const point = { x: event.clientX, y: event.clientY };
          setMenu({
            position: flow.screenToFlowPosition(point),
            screen: { x: point.x - bounds.left, y: point.y - bounds.top },
          });
        }}
      >
        <div ref={background} className="canvas-background">
          <ReactFlow<FlowNode>
            nodes={interactiveNodes}
            edges={visibleEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onNodeClick={selectNode}
            onNodeDoubleClick={(_event, node) => {
              if (pickingReference || moving) return;
              if (node.data.preview && node.data.videoActions?.preview) {
                node.data.videoActions.preview(node.data);
              } else {
                open(node.data);
              }
            }}
            onNodeDragStop={(_event, _node, dragged) => {
              layout.save(
                movePositions(
                  layout.value,
                  dragged.map((node) => ({ id: node.id, ...node.position })),
                ),
              );
            }}
            onConnect={(connection: Connection) => connect(connection.source, connection.target)}
            onMoveEnd={(event, next) => {
              if (event && !pickingReference) saveCamera(next);
            }}
            onEdgeClick={pickingReference ? undefined : (_event, edge) => clearPanel(() => {
              setNodeSelection();
              setFocused('');
              setSelectedEdge(edge.id);
              setRelations(false);
            })}
            onPaneClick={pickingReference ? undefined : () => clearPanel(() => {
              setNodeSelection();
              setFocused('');
              setSelectedEdge('');
              setRelations(false);
              setMenu(undefined);
            })}
            nodesDraggable={editable && !moving && !busy && !pickingReference}
            nodesConnectable={editable && !moving && !busy && !pickingReference}
            elementsSelectable={!moving && !pickingReference && !busy}
            edgesFocusable={!moving && !pickingReference}
            nodesFocusable={!moving}
            panOnDrag={moving || pickingReference ? true : [1, 2]}
            selectionOnDrag={!moving && !pickingReference && !busy}
            onSelectionStart={() => setBoxSelected(false)}
            onSelectionEnd={() => {
              setFocused('');
              setSelectedEdge('');
              setRelations(false);
              setBoxSelected(true);
            }}
            selectionMode={SelectionMode.Partial}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            minZoom={0.1}
            maxZoom={2}
            defaultViewport={viewport.value}
            colorMode={mode}
            aria-label="节点画布"
          >
            <Background gap={23} size={1} color="var(--canvas-dot)" />
            {editable && selection.length > 0 && !menu && !mediaPreview && (
              <NodeToolbar
                nodeId={selection.map(({ id }) => id)}
                isVisible
                offset={20}
                className="canvas-context canvas-batch-context"
                role="group"
                aria-label="选中节点操作"
                onClick={(event) => event.stopPropagation()}
              >
                <span>{`已选 ${selection.length} 个节点`}</span>
                <ToolButton
                  label="批量删除选中节点"
                  disabled={batch.disabled}
                  onClick={() => {
                    stage.current?.focus({ preventScroll: true });
                    batch.remove();
                  }}
                >
                  <DeleteOutlined />
                </ToolButton>
              </NodeToolbar>
            )}
            {!selection.length && focusedNode && visibleIds.has(focused) && !menu && !editing && panel?.kind !== 'preview' &&
              focusedNode.media !== 'video' && !imageAsset && (
              <NodeToolbar
                nodeId={focused}
                isVisible
                offset={23}
                className="canvas-context"
                aria-label="节点操作"
              >
                {(focusedNode.kind !== 'creation' || editable) && (
                  <ToolButton
                    label={focusedNode.kind === 'creation' ? '编辑节点' : '预览节点'}
                    onClick={() => open(focusedNode)}
                  >
                    {focusedNode.kind === 'creation' ? <EditOutlined /> : <EyeOutlined />}
                  </ToolButton>
                )}
                {editable && focusedNode.kind !== 'creation' && (
                  <ToolButton
                    label="引用节点"
                    disabled={!focusedNode.referenceable || busy}
                    onClick={() => startLink(focusedNode)}
                  >
                    <LinkOutlined />
                  </ToolButton>
                )}
                {editable && removal.canRemoveAsset && (
                  <ToolButton label={removal.assetLabel} onClick={removal.remove}>
                    <DeleteOutlined />
                  </ToolButton>
                )}
                {focusedNode.kind === 'result' && canvas.edges.some((edge) => edge.source === focusedNode.id) &&
                  <small>已有下游引用</small>}
              </NodeToolbar>
            )}
          </ReactFlow>
          {!visibleIds.size && !menu && editable && (
            <AddChoices start onChoose={chooseAdd} disabled={busy} hasRemoved={Boolean(removed.length)}
              empty={sku && task.products.length > 1 && canvas.nodes.length > 0
                ? <span>当前 SKU 暂无节点 <button type="button" onClick={() => filterSku('')}>查看全部 SKU</button></span>
                : undefined}
            />
          )}
          {!visibleIds.size && !editable && <p className="canvas-empty">当前没有节点</p>}
          {menu && (
            <AddChoices
              point={menu.screen}
              onChoose={chooseAdd}
              disabled={busy}
              hasRemoved={Boolean(removed.length)}
              editable={editable}
            />
          )}
          {editable && edgeDraft && canRemoveEdge && (
            <div className="canvas-edge-context">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm('移除这条输入引用？')) return;
                  onBusy(true);
                  void removeReference(edgeDraft, token, selectedEdge)
                    .then((draft) => {
                      setSelectedEdge('');
                      return refreshAfter(draft);
                    })
                    .catch((cause: unknown) => setError(actionError(cause)))
                    .finally(() => onBusy(false));
                }}
              >
                移除连线
              </button>
            </div>
          )}
          {linking && (
            <div className="canvas-link-status" role="status">
              选择目标生成节点{' '}
              <button type="button" onClick={() => setLinking('')}>
                取消
              </button>
            </div>
          )}
          {relations && <button type="button" className="canvas-filter-status"
            onClick={() => setRelations(false)}>显示全部节点</button>}
          {error && (
            <p role="alert" className="canvas-error work-error">
              {error}
            </p>
          )}
          {!pickingReference && <CanvasTools
            editable={editable}
            moving={moving}
            selected={Boolean(focused)}
            opened={Boolean(menu)}
            onAdd={() => setMenu(menu ? undefined : {})}
            onMove={() => clearPanel(() => {
              setNodeSelection();
              setMoving(true);
              setFocused('');
              setRelations(false);
            })}
            onSelect={() => setMoving(false)}
            onCamera={(action) => {
              revealViewport();
              void camera(action);
            }}
            onArrange={() => {
              if (busy) return;
              const arranged = defaultPositions(modelNodes.map((node) => node.data));
              layout.save(
                movePositions(
                  layout.value,
                  Object.entries(arranged).map(([id, point]) => ({ id, ...point })),
                ),
              );
              requestAnimationFrame(() => void camera('fit'));
            }}
          />}
        </div>
        {mediaPreview && (
          <CanvasMediaPreview key={mediaPreview.id} node={mediaPreview} taskId={task.id}
            onClose={() => setMediaPreview(undefined)} />
        )}
        {reference.draft && (
          <CanvasReferenceMode
            busy={busy}
            error={reference.error}
            hasCandidates={Boolean(candidates.size)}
            onReturn={reference.leave}
          />
        )}
        {addPicker && stage.current && (
          <CanvasAddPicker
            products={task.products}
            product={pickerProduct}
            purposes={addPicker.choosePurpose ? allImagePurposes : pickerProduct ? imagePurposes(pickerProduct.id) : []}
            photos={addPicker.kind === 'photos'}
            added={new Set([...byId.keys(), ...positions.keys()])}
            stage={stage.current}
            point={addPicker.point}
            origin={addPicker.origin}
            busy={busy}
            onClose={() => clearPanel()}
            onChooseProduct={(productId) => openAdd(addPicker, productId)}
            onChoosePurpose={(purpose) => {
              if (pickerProduct) createNode(pickerProduct.id, purpose, addPicker.position);
            }}
            onAddPhotos={(ids) => clearPanel(() => addPositions(ids, addPicker.position))}
            onProductDetails={pickerProduct && props.onProductDetails
              ? () => clearPanel(() => props.onProductDetails?.(pickerProduct.id))
              : undefined}
          />
        )}
        {!listOpen && panelContent}
      </div>
    </div>
  );
}
