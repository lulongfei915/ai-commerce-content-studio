import {
  Background,
  NodeToolbar,
  Position,
  ReactFlow,
  ReactFlowProvider,
  SelectionMode,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import type { Connection, XYPosition } from '@xyflow/react';
import { EyeOutlined, LinkOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import '@xyflow/react/dist/style.css';

import { actionError, removeReference } from '../creation/api';
import type { Draft } from '../creation/api';
import type { CanvasProps, SaveQueue } from './CanvasPage';
import { CanvasHeader } from './CanvasHeader';
import { CanvasPanelContent } from './CanvasPanelContent';
import { CanvasReferenceMode } from './CanvasReferenceMode';
import { AddChoices, CanvasTools, ToolButton } from './CanvasTools';
import type { Canvas, CanvasNode, Positions, Viewport } from './api';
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
import { useCanvasCamera } from './useCanvasCamera';
import { useComposerCamera } from './useComposerCamera';
import { useCanvasDraftPanel } from './useCanvasDraftPanel';
import { useCanvasExecution } from './useCanvasExecution';
import { useCanvasReferenceMode } from './useCanvasReferenceMode';
import { useVisibleCanvas } from './useVisibleCanvas';

const nodeTypes = { studio: MediaNode };

type BoardProps = CanvasProps & {
  canvas: Canvas;
  layout: SaveQueue<Positions>;
  viewport: SaveQueue<Viewport>;
  reload: () => Promise<Canvas>;
};

export function CanvasBoard(props: BoardProps) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}

function Board(props: BoardProps) {
  const {
    canvas,
    task,
    session,
    layout,
    viewport,
    active,
    busy,
    reload,
    onSelect,
    onSaved,
    onBusy,
  } = props;
  const flow = useReactFlow<FlowNode>();
  const stage = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const [sku, setSku] = useState(
    () =>
      props.drafts.find((draft) => draft.id === active)?.product_id ?? task.products[0]?.id ?? '',
  );
  const [focused, setFocused] = useState(active ? `creation:${active}` : '');
  const [selectedEdge, setSelectedEdge] = useState('');
  const [relations, setRelations] = useState(false);
  const [moving, setMoving] = useState(false);
  const [menu, setMenu] = useState<{ position?: XYPosition; screen?: XYPosition }>();
  const [linking, setLinking] = useState('');
  const [error, setError] = useState('');
  const [panel, setPanel] = useCanvasDraftPanel(props, setError);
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
    flow, stage, canvas, editing, drafts: props.drafts, busy, token, onBusy, onSaved: refreshAfter,
  });
  const { active: pickingReference, candidates, source, files } = reference;
  const referenceProduct = reference.draft?.product_id;
  const referenceProjection = useMemo(() => referenceProduct ? {
    targetId: editing?.id, productId: referenceProduct, sourceId: source?.id, candidates, files,
  } : undefined, [editing?.id, referenceProduct, source?.id, candidates, files]);
  const { visibleNodes, visibleIds, visibleEdges } = useVisibleCanvas(
    nodes, edges, sku, relations, focused, selectedEdge, referenceProjection,
  );
  const { execution, executionNodes } = useCanvasExecution({
    canvasNodes: canvas.nodes, visibleNodes, taskId: task.id, token,
    draft: props.drafts.find((item) => item.id === editing?.source_id),
    actionable: editable && !pickingReference && !busy,
  });
  useEffect(() => setNodes(modelNodes), [modelNodes, setNodes]);
  useLayoutEffect(() => {
    if (background.current)
      background.current.inert = Boolean(panel && !pickingReference && (panel.kind !== 'edit' || busy));
  }, [panel, busy, pickingReference]);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenu(undefined);
    }
    document.addEventListener('keydown', dismiss);
    return () => document.removeEventListener('keydown', dismiss);
  }, [menu]);

  const focusedNode = byId.get(focused);
  useComposerCamera(flow, stage, editing?.id);

  const connect = useCallback(
    (sourceId: string, targetId: string) => {
      const source = byId.get(sourceId);
      const target = props.drafts.find((draft) => `creation:${draft.id}` === targetId);
      if (!editable || busy || !source || !target) return;
      const message = referenceIssue(source, target, edges);
      setError(message);
      if (!message) void setPanel({ kind: 'connect', source: sourceId, target: targetId });
    },
    [byId, busy, editable, edges, props.drafts, setPanel],
  );

  const saveCamera = viewport.save;

  const camera = useCanvasCamera(flow, focused, saveCamera);

  function open(node: CanvasNode, after?: () => void) {
    if (node.kind === 'creation' && !editable) return;
    void setPanel({ kind: node.kind === 'creation' ? 'edit' : 'preview', id: node.id }, () => {
      if (node.kind === 'creation') onSelect(node.source_id);
      after?.();
    });
  }

  function selectNode(event: MouseEvent, node: FlowNode) {
    if (pickingReference) {
      reference.pick(node.data);
      return;
    }
    setMenu(undefined);
    if (moving || busy) return;
    const target = event.currentTarget;
    const select = () => {
      setSelectedEdge('');
      setFocused(node.id);
      if (target instanceof HTMLElement) target.focus({ preventScroll: true });
    };
    if (linking && node.data.kind === 'creation') connect(linking, node.id);
    else if (node.data.kind === 'creation') open(node.data, select);
    else clearPanel(select);
  }

  function addPosition(id: string, requested?: XYPosition) {
    if (positions.has(id)) return;
    const bounds = stage.current?.getBoundingClientRect();
    const center = bounds
      ? flow.screenToFlowPosition({
          x: bounds.left + bounds.width / 2,
          y: bounds.top + bounds.height / 2,
        })
      : { x: 100, y: 70 };
    const initialPosition = id.startsWith('creation:')
      ? {
          x: center.x + (nodes.length && bounds && bounds.width > 700 ? 120 : -100),
          y: center.y - 135,
        }
      : { x: center.x - 100, y: center.y - 70 };
    const next = freePosition(requested ?? initialPosition, nodes);
    layout.save(movePositions(layout.value, [{ id, ...next }]));
    setFocused(id);
  }

  async function refreshAfter(draft?: Draft) {
    if (draft) onSaved(draft);
    try {
      await reload();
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

  const selectedReference = canvas.edges.find((edge) => edge.id === selectedEdge);
  const edgeDraft = props.drafts.find(
    (draft) => `creation:${draft.id}` === selectedReference?.target,
  );
  const canRemoveEdge = edgeDraft?.references.some(
    (ref) => ref.id === selectedEdge && ref.origin === 'independent',
  );
  const canRemoveNode =
    focusedNode &&
    (['case', 'upload'].includes(focusedNode.kind) ||
      (focusedNode.kind === 'result' && !focusedNode.source_creation_id)) &&
    positions.has(focused) &&
    !canvas.edges.some((edge) => edge.source === focused);
  return (
    <section className="canvas-shell" aria-label="制作画布">
      <CanvasHeader
        products={task.products}
        sku={sku}
        count={visibleIds.size}
        layout={layout}
        viewport={viewport}
        reload={reload}
        onError={setError}
        onSku={(next) => {
          if (pickingReference) return;
          clearPanel(() => {
            setSku(next);
            setFocused('');
            setRelations(false);
            requestAnimationFrame(() => void camera('fit'));
          });
        }}
        skuLocked={pickingReference}
      />
      <div
        className="canvas-stage"
        data-editing-media={editing?.media}
        data-reference-mode={pickingReference || undefined}
        ref={stage}
        onKeyDownCapture={reference.onKeyDown}
        onDoubleClick={(event) => {
          if (
            !editable ||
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
            nodes={executionNodes}
            edges={visibleEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onNodeClick={selectNode}
            onNodeDoubleClick={(_event, node) => {
              if (!pickingReference && !moving) open(node.data);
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
              setFocused('');
              setSelectedEdge(edge.id);
              setRelations(false);
            })}
            onPaneClick={pickingReference ? undefined : () => clearPanel(() => {
              setFocused('');
              setSelectedEdge('');
              setRelations(false);
              setMenu(undefined);
            })}
            nodesDraggable={editable && !moving && !busy && !pickingReference}
            nodesConnectable={editable && !moving && !busy && !pickingReference}
            elementsSelectable={!moving && !pickingReference}
            edgesFocusable={!pickingReference}
            panOnDrag={moving || pickingReference ? true : [1, 2]}
            selectionOnDrag={!moving && !pickingReference}
            selectionMode={SelectionMode.Partial}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            minZoom={0.1}
            maxZoom={2}
            defaultViewport={viewport.value}
            fitView={!canvas.viewport && viewport.value.x === 0 && viewport.value.y === 0}
            fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
            colorMode="dark"
            aria-label="节点画布"
          >
            <Background gap={23} size={1} color="#38383b" />
            {focusedNode && visibleIds.has(focused) && !menu && !editing && (
              <NodeToolbar
                nodeId={focused}
                isVisible
                position={Position.Top}
                offset={23}
                className="canvas-context"
                aria-label="节点操作"
              >
                <span>{focusedNode.label}</span>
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
                    onClick={() => {
                      setLinking(focused);
                      setError('');
                    }}
                  >
                    <LinkOutlined />
                  </ToolButton>
                )}
                {editable && linking && focusedNode.kind === 'creation' && (
                  <ToolButton label="输入引用" onClick={() => connect(linking, focused)}>
                    <LinkOutlined />
                  </ToolButton>
                )}
                {editable && canRemoveNode && (
                  <ToolButton
                    label="移除素材节点"
                    onClick={() => {
                      if (window.confirm('从画布移除此素材？')) {
                        layout.save(layout.value.filter((point) => point.id !== focused));
                        setFocused('');
                      }
                    }}
                  >
                    <DeleteOutlined />
                  </ToolButton>
                )}
              </NodeToolbar>
            )}
          </ReactFlow>
          {!visibleIds.size && !menu && editable && (
            <AddChoices start onChoose={(kind) => setPanel({ kind })} />
          )}
          {!visibleIds.size && !editable && <p className="canvas-empty">当前没有节点</p>}
          {menu && (
            <AddChoices
              point={menu.screen}
              onChoose={(kind) => {
                setPanel({ kind, position: menu.position });
                setMenu(undefined);
              }}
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
          {relations && <span className="canvas-filter-status">仅显示选中关系</span>}
          {error && (
            <p role="alert" className="canvas-error work-error">
              {error}
            </p>
          )}
          {!pickingReference && <CanvasTools
            editable={editable}
            moving={moving}
            selected={Boolean(focused)}
            relations={relations}
            opened={Boolean(menu)}
            onAdd={() => setMenu(menu ? undefined : {})}
            onResults={() => {
              setMenu(undefined);
              setPanel({ kind: 'results' });
            }}
            onMove={() => setMoving(true)}
            onSelect={() => setMoving(false)}
            onRelations={() => setRelations(!relations)}
            onCamera={(action) => void camera(action)}
            onArrange={() => {
              const arranged = defaultPositions(canvas.nodes);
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
        {reference.draft && (
          <CanvasReferenceMode
            draft={reference.draft}
            token={token}
            source={source}
            busy={busy}
            error={reference.error}
            hasCandidates={Boolean(candidates.size)}
            onReturn={reference.leave}
            onAdd={reference.add}
            onSaved={(draft) => void refreshAfter(draft)}
            onBusy={onBusy}
          />
        )}
        {panel && stage.current && (
          <CanvasPanelContent
            key={panel.kind}
            {...props}
            panel={panel}
            stage={stage.current}
            sku={sku}
            addPosition={addPosition}
            onClose={() => clearPanel()}
            pickingReference={pickingReference}
            execution={execution}
            onPickReference={() => {
              reference.start();
              setMenu(undefined);
              setLinking('');
              setSelectedEdge('');
              setError('');
            }}
            onRefresh={refreshAfter}
            onLocate={(id) => clearPanel(() => {
              setFocused(id);
              setSku('');
              requestAnimationFrame(() => void camera('focus', id));
            })}
            onActivate={(draft) => {
              setFocused(`creation:${draft.id}`);
              setSku(draft.product_id);
              setPanel({ kind: 'edit', id: `creation:${draft.id}` });
            }}
          />
        )}
      </div>
    </section>
  );
}
