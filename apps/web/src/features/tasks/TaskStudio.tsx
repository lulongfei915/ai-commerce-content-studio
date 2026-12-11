import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftOutlined,
  SafetyOutlined,
  RightOutlined,
} from '@ant-design/icons';

import type { Session } from '../auth/session';
import { apiWrite } from '../../shared/api/client';
import { CanvasWorkspace } from '../canvas/CanvasWorkspace';
import type { CanvasPrefetch } from '../canvas/canvasReads';
import { actionError, createDraft, listDrafts } from '../creation/api';
import type { Draft, DraftEdits, VideoParameters } from '../creation/api';
import { QuickCreation } from '../creation/QuickCreation';
import {
  getResultUpdates, getTaskResults, type ResultScope, type ResultUpdates, type TaskResult,
} from '../creation/results';
import { activeImageStatuses, useImageExecution } from '../creation/useImageExecution';
import { BatchCreation } from '../creation/BatchCreation';
import type { Category, Product } from '../products/api';
import { ProductDetails } from '../products/ProductDetails';
import { ProductEditor } from '../products/ProductEditor';
import type { Task } from './api';
import { purposeLabel } from './api';
import { StudioResults } from './StudioResults';
import { quickTaskName, TaskSwitcher } from './TaskSwitcher';
import { TaskActions } from './TaskActions';
import type { CreationEntry } from './entryPreference';
import type { QuickPrefetch } from './quickReads';
import '../canvas/canvas-workspace.css';

export function TaskStudio({
  session,
  entry,
  task,
  categories,
  initialPosition,
  initialDraft,
  initialCanvas,
  initialQuick,
  onDirty,
  onBack,
  onSelectTask,
  onReview,
  onDelivery,
  onOpenCases,
  onOpenExpert,
  onAddProducts,
  onTaskChange,
  onProductSaved,
}: {
  session: Session;
  entry: CreationEntry;
  task: Task;
  categories: Category[];
  initialPosition?: string;
  initialDraft?: string;
  initialCanvas?: CanvasPrefetch;
  initialQuick?: QuickPrefetch;
  onDirty: (dirty: boolean) => void;
  onBack: () => void;
  onSelectTask?: (id: string) => void;
  onReview?: () => void;
  onDelivery?: () => void;
  onOpenCases?: () => void;
  onOpenExpert?: (product?: string) => void;
  onAddProducts: () => void;
  onTaskChange: (task: Task) => void;
  onProductSaved: (product: Product) => void;
}) {
  const quick = entry === 'quick';
  const canvas = entry === 'canvas';
  const [quickPrefetch] = useState(initialQuick);
  const multiProduct = task.products.length > 1;
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [active, setActive] = useState(initialDraft ?? (initialPosition ? `new:${initialPosition}` : ''));
  const [targetPosition, setTargetPosition] = useState(initialPosition);
  const [edits, setEdits] = useState<Record<string, DraftEdits>>({});
  const [editing, setEditing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [spatialDirty, setSpatialDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [draftLoadError, setDraftLoadError] = useState(false);
  const [error, setError] = useState('');
  const canCreate = session.permissions.includes('create');
  const token = session.csrf_token;
  const [productPanel, setProductPanel] = useState<'details' | 'edit'>();
  const [canvasProductId, setCanvasProductId] = useState('');
  const [results, setResults] = useState<TaskResult[]>();
  const [resultScope, setResultScope] = useState<ResultScope>('mine');
  const [changingScope, setChangingScope] = useState(false);
  const [resultsError, setResultsError] = useState(false);
  const [resultsRetry, setResultsRetry] = useState(0);
  const refreshResults = useCallback(() => setResultsRetry((n) => n + 1), []);
  const [status, setStatus] = useState('');
  const [submitting, setSubmitting] = useState<{ count: number; media: 'image' | 'video' }>();
  const position = task.positions.find((item) => `new:${item.id}` === active || item.id === targetPosition) ?? task.positions[0];
  const target = task.positions.find((item) => item.id === targetPosition);
  const selected =
    drafts.find((item) => item.id === active) ??
    drafts.find(
      (item) =>
        item.product_id === position?.product_id &&
        item.purpose === position?.purpose &&
        item.slot === 'primary',
    );
  const product = task.products.find(
    (item) => item.id === (selected?.product_id ?? position?.product_id),
  );
  const panelProduct = canvas ? task.products.find(({ id }) => id === canvasProductId) : product;
  const purpose = selected?.purpose ?? position?.purpose;
  const editorId = selected?.id ?? `new:${position?.id}`;
  const imageExecution = useImageExecution(
    canCreate && quick ? selected : undefined,
    token,
    task.id,
    targetPosition,
  );
  const scope = quick ? resultScope : entry === 'batch' ? 'mine' : undefined;
  useEffect(() => {
    if (canvas) return;
    const request = new AbortController();
    let timer: number | undefined;
    setResultsError(false);
    async function readResults(prefetched?: Promise<TaskResult[]>) {
      try {
        if (request.signal.aborted) return;
        const items = await (prefetched ?? getTaskResults(task.id, request.signal, scope));
        if (request.signal.aborted) return;
        setResults(items);
        if (scope && items.some((item) => item.progress && activeImageStatuses.has(item.status))) {
          timer = window.setTimeout(() => { load = load.then(() => readResults()); }, 3000);
        }
      } catch {
        if (!request.signal.aborted) setResultsError(true);
      } finally {
        if (!request.signal.aborted) setChangingScope(false);
      }
    }
    const prefetched = scope === 'mine' && resultsRetry === 0 ? quickPrefetch?.results : undefined;
    let load = Promise.resolve().then(() => readResults(prefetched));
    const refresh = (event: Event) => {
      const detail = (event as CustomEvent<string | ResultUpdates>).detail;
      if (detail === task.id) refreshResults();
      if (!detail || typeof detail === 'string' || detail.taskId !== task.id) return;
      load = load.then(async () => {
        if (request.signal.aborted) return;
        const updates = await getResultUpdates(task.id, detail.versionIds, request.signal, scope);
        if (request.signal.aborted) return;
        setResults((items) => {
          if (!items) return items;
          const ids = new Set(updates.map(({ version_id }) => version_id));
          return [...items.filter(({ version_id }) => !ids.has(version_id)), ...updates];
        });
      }).catch(() => {
        if (!request.signal.aborted) refreshResults();
      });
    };
    window.addEventListener('studio-results', refresh);
    return () => {
      request.abort();
      window.clearTimeout(timer);
      window.removeEventListener('studio-results', refresh);
    };
  }, [canvas, task.id, scope, resultsRetry, refreshResults, quickPrefetch]);

  function changeResultScope(next: ResultScope) {
    if (next === resultScope) return;
    setChangingScope(true);
    setResults([]);
    setResultScope(next);
    refreshResults();
  }

  async function updateResultProgress(path: string) {
    await apiWrite(path, token);
    refreshResults();
  }

  useEffect(() => {
    if (!canCreate || !quick) return;
    const request = new AbortController();
    void Promise.resolve().then(() => {
      request.signal.throwIfAborted();
      return (retry === 0 ? quickPrefetch?.drafts : undefined) ?? listDrafts(task.id, request.signal);
    })
      .then((items) => {
        if (!request.signal.aborted) setDrafts((current) => mergeDrafts(current, items));
      })
      .catch(() => {
        if (!request.signal.aborted) setDraftLoadError(true);
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, [task.id, retry, canCreate, quick, quickPrefetch]);

  const busy = editing || creating;
  const dirty = busy || spatialDirty || Object.keys(edits).length > 0;
  useEffect(() => {
    if (entry === 'batch') return;
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, entry, onDirty]);

  const merge = useCallback((items: Draft[]) => {
    setDrafts((current) => mergeDrafts(current, items));
  }, []);
  const save = useCallback((draft: Draft) => merge([draft]), [merge]);
  const edit = useCallback((id: string, next: DraftEdits | undefined) => {
    setEdits((current) => {
      const updated = { ...current };
      if (next) updated[id] = next;
      else delete updated[id];
      return updated;
    });
  }, []);

  async function create(product: string, purpose: Draft['purpose'], primary: boolean) {
    setCreating(true);
    setError('');
    try {
      const draft = await createDraft(task.id, product, purpose, token, primary, entry);
      save(draft);
      setActive(draft.id);
      return draft;
    } catch (cause) {
      if (quick) throw cause;
      setError(actionError(cause));
    } finally {
      setCreating(false);
    }
  }

  const taskActions = (canCreate || (quick && product)) && (
    <TaskActions
      task={task}
      token={token}
      canvas={canvas}
      onAdd={canCreate ? onAddProducts : undefined}
      onChange={onTaskChange}
      onProductDetails={quick && product ? () => setProductPanel('details') : undefined}
      onOpenExpert={onOpenExpert ? () => onOpenExpert(quick ? product?.id : undefined) : undefined}
    />
  );

  function optionLabel(productId: string, purpose: Draft['purpose']) {
    const name = multiProduct && task.products.find((item) => item.id === productId)?.name;
    return name ? `${name} · ${purposeLabel[purpose]}` : purposeLabel[purpose];
  }

  return (
    <section className={`task-studio task-studio-${entry}${quick ? ' work-scroll-page' : ''}`}>
      <header className="task-studio-bar">
        <div className="studio-context">
          <div className="task-studio-title">
            {quick && <span className="studio-context-label" aria-hidden="true">任务</span>}
            {canvas && (
              <button type="button" className="canvas-task-back" onClick={onBack} aria-label="返回全部任务">
                <ArrowLeftOutlined aria-hidden="true" /> 全部任务
              </button>
            )}
            <h2 aria-label={task.name}>
              {onSelectTask ? (
                <TaskSwitcher
                  task={task}
                  session={session}
                  conciseName={quick}
                  canvas={canvas}
                  onSelect={onSelectTask}
                />
              ) : quick ? quickTaskName(task.name) : task.name}
            </h2>
            {taskActions}
          </div>
          {quick && product && (
            <div className="studio-product">
              <span className="studio-context-label" aria-hidden="true">{multiProduct ? '商品与用途' : '用途'}</span>
              <select
                aria-label="创作商品与用途"
                disabled={busy}
                value={editorId}
                onChange={(event) => {
                  setTargetPosition(undefined);
                  setActive(event.target.value);
                }}
              >
                {task.positions
                  .filter(
                    (p) =>
                      !drafts.some(
                        (d) =>
                          d.slot === 'primary' &&
                          d.product_id === p.product_id &&
                          d.purpose === p.purpose,
                      ),
                  )
                  .map((p) => (
                    <option key={p.id} value={`new:${p.id}`}>
                      {optionLabel(p.product_id, p.purpose)}
                    </option>
                  ))}
                {drafts.map((d, i) => (
                  <option key={d.id} value={d.id}>
                    {optionLabel(d.product_id, d.purpose)}
                    {d.slot !== 'primary' && ` · ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {!canvas && (onDelivery || (results && onReview)) && (
          <div className="studio-top-actions">
            <button
              type="button"
              className="studio-review"
              onClick={onDelivery ?? onReview}
            >
              <SafetyOutlined aria-hidden="true" />{' '}
              {onDelivery ? '交付与送审' : `待审核 ${results?.filter((n) => n.status === 'pending_review').length} 份`}{' '}
              <RightOutlined aria-hidden="true" />
            </button>
          </div>
        )}
      </header>
      {error && <p role="alert" className="work-error">{error}</p>}
      {quick && (
        <>
          {canCreate && product && purpose && (
            <QuickCreation
              task={task}
              product={product}
              purpose={purpose}
              editorId={editorId}
              categories={categories}
              token={token}
              canPlayCaseVideo={session.permissions.includes('download')}
              selected={selected}
              targetSpec={target?.purpose !== 'video' && target?.ratio && target.resolution
                ? { ratio: target.ratio, resolution: target.resolution } : undefined}
              targetVideoSpec={target?.purpose === 'video' && target.ratio && target.resolution && target.duration
                ? { ratio: target.ratio as VideoParameters['ratio'],
                  resolution: target.resolution as VideoParameters['resolution'], duration: target.duration }
                : undefined}
              edits={edits[editorId]}
              busy={busy}
              loading={loading || imageExecution.loadingHistory || draftLoadError}
              onRetryDrafts={draftLoadError ? () => {
                setDraftLoadError(false);
                setLoading(true);
                setRetry((value) => value + 1);
              } : undefined}
              onCreate={create}
              onSaved={save}
              onEdit={edit}
              onBusy={setEditing}
              execution={imageExecution}
              onSubmitting={(count, media) => {
                setSubmitting(count ? { count, media } : undefined);
                if (count) setStatus('');
              }}
            />
          )}
          <StudioResults
            results={results ?? []}
            session={session}
            task={task}
            refresh={refreshResults}
            taskId={task.id}
            scope={resultScope}
            onScope={changeResultScope}
            loadingScope={changingScope || (!results && !resultsError)}
            loadError={resultsError}
            onRetryLoad={() => {
              if (!results?.length) setChangingScope(true);
              refreshResults();
            }}
            updateProgress={updateResultProgress}
            status={status}
            onStatus={setStatus}
            canPlayVideo={session.permissions.includes('download')}
            imageExecution={imageExecution}
            submittingCount={submitting?.count}
            submittingMedia={submitting?.media}
            imageControlsDisabled={busy}
          />
        </>
      )}
      {panelProduct && productPanel === 'details' && (
        <ProductDetails
          product={panelProduct}
          category={categories.find(({ id }) => id === panelProduct.category)}
          onClose={() => setProductPanel(undefined)}
          onEdit={canCreate && !busy && !panelProduct.deleted ? () => setProductPanel('edit') : undefined}
        />
      )}
      {panelProduct && productPanel === 'edit' && canCreate && (
        <ProductEditor
          categories={categories}
          product={panelProduct}
          token={token}
          onClose={() => setProductPanel('details')}
          onSave={(saved) => {
            onProductSaved(saved);
            setProductPanel('details');
          }}
        />
      )}
      {entry === 'batch' && (
        <BatchCreation task={task} session={session} categories={categories} onDirty={onDirty}
          initialDraft={initialDraft} results={results} resultsError={resultsError} refreshResults={refreshResults} />
      )}
      {canvas && (
        <CanvasWorkspace
          task={task}
          initial={initialCanvas}
          categories={categories}
          session={session}
          active={active}
          edits={edits}
          drafts={drafts}
          busy={busy}
          onSelect={setActive}
          onCreate={create}
          onEdit={edit}
          onDiscard={(id) => {
            setDrafts((current) => current.filter((draft) => draft.id !== id));
            setActive((current) => current === id ? '' : current);
            edit(id, undefined);
          }}
          onSaved={save}
          onMerge={merge}
          onBusy={setEditing}
          onSpatialDirty={setSpatialDirty}
          onOpenCases={onOpenCases}
          onProductDetails={(productId) => {
            setCanvasProductId(productId);
            setProductPanel('details');
          }}
        />
      )}
    </section>
  );
}

function mergeDrafts(current: Draft[], items: Draft[]) {
  const index = new Map(current.map((draft) => [draft.id, draft]));
  let changed = false;
  for (const draft of items) {
    const existing = index.get(draft.id);
    if (!existing || existing.version < draft.version) {
      index.set(draft.id, draft);
      changed = true;
    }
  }
  return changed ? [...index.values()] : current;
}
