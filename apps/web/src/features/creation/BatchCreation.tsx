import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ApiError, apiFetch, apiWrite } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import type { Session } from '../auth/session';
import type { Category } from '../products/api';
import { purposeLabel, type Task } from '../tasks/api';
import { actionError, createDraft, listDrafts, saveDraftInputs } from './api';
import type { Draft, DraftEdits } from './api';
import { BatchEditor } from './BatchEditor';
import { BatchReadiness, BatchSubmit } from './BatchProgress';
import { BatchOutputs } from './BatchOutputs';
import { BatchResultDownload } from './BatchResultDownload';
import { BatchExecutionRecord } from './BatchExecutionRecord';
import { useBatchProgress, type BatchConfig, type BatchExecution } from './useBatchProgress';
import { BatchPanel } from './BatchPanel';
import { BatchPublicSettings } from './BatchPublicFields';
import { BatchItemScope } from './BatchItemScope';
import { BatchList, BatchListHeader } from './BatchList';
import { useBatchPromptTools } from './useBatchPromptTools';
import { BatchTabs, type BatchMedia } from './BatchTabs';
import { batchItemTitle } from './batch-labels';
import { submissionKey } from './batch-prompt-import';
import { ReuseConfiguration } from './ReuseBatchConfiguration';
import { changeResultVisibility, type TaskResult } from './results';
import { BatchPromptReworkEditor, type BatchReferenceChange, type BatchReworkEdits } from './BatchPromptReworkEditor';
import { activeImageStatuses, archivedImageStatuses, canRetryExecution } from './useImageExecution';
import './batch-creation.css';

export function BatchCreation({
  task,
  session,
  categories,
  onDirty,
  initialDraft,
  results,
  resultsError,
  refreshResults,
}: {
  task: Task;
  session: Session;
  categories: Category[];
  onDirty: (dirty: boolean) => void;
  initialDraft?: string;
  results?: TaskResult[];
  resultsError: boolean;
  refreshResults: () => void;
}) {
  const [items, setItems] = useState<Draft[]>();
  const [media, setMedia] = useState<BatchMedia>(
    task.positions.every((item) => item.purpose === 'video') ? 'video' : 'image',
  );
  const [selection, setSelection] = useState(initialDraft ?? '');
  const [selectedResults, setSelectedResults] = useState<Set<string>>(() => new Set());
  const [deletedResults, setDeletedResults] = useState<Set<string>>(() => new Set());
  const [undoableResults, setUndoableResults] = useState<{ asset: TaskResult; restoreUntil: number }[]>([]);
  const [confirmResults, setConfirmResults] = useState<TaskResult[]>();
  const [resultNotice, setResultNotice] = useState('');
  const [unselectedItems, setUnselectedItems] = useState<Set<string>>(() => new Set());
  const [edits, setEdits] = useState<DraftEdits>();
  const [promptDrafts, setPromptDrafts] = useState<Record<string, BatchReworkEdits>>({});
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<
    'edit' | 'prompt' | 'scope' | 'reuse' | 'outputs' | 'public'
  >();
  const [record, setRecord] = useState<{
    path: string;
    trigger: HTMLButtonElement;
    product?: Task['products'][number];
  }>();
  const [config, setConfig] = useState<BatchConfig>();
  const [configRevision, setConfigRevision] = useState(0);
  const [publicEdits, setPublicEdits] = useState<BatchConfig>();
  const [invalid, setInvalid] = useState<string>();
  const [submitError, setSubmitError] = useState<{ message: string; code?: string }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const returnFocus = useRef<HTMLElement | null>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const autoOpened = useRef(false);
  const token = session.csrf_token;
  const canCreate = session.permissions.includes('create');
  const batchPath = `/tasks/${task.id}/batches/${media}`;
  const progress = useBatchProgress(batchPath, task.id, token);
  const reloadProgress = progress.reload;
  const mediaItems = items?.filter((item) => (item.purpose === 'video') === (media === 'video')) ?? [];
  const mediaItemIds = new Set(mediaItems.map(({ id }) => id));
  const submittedIds = new Set(progress.rows?.map(({ item_id }) => item_id));
  const availableRows = (progress.rows ?? []).flatMap((row) => {
    if (!mediaItemIds.has(row.item_id)) return [];
    const outputs = row.execution.outputs.filter((output) => !output.deleted && !deletedResults.has(output.id));
    if (row.execution.outputs.length && !outputs.length) return [];
    return [{ ...row, execution: { ...row.execution, outputs } }];
  });
  // History is ordered oldest first. Show the newest execution with any remaining output.
  const executions = new Map(availableRows.map((row) => [row.item_id, row]));
  const rows = [...executions.values()];
  const current = mediaItems.filter(({ id }) => !submittedIds.has(id) || executions.has(id));
  const draft = current.find((item) => item.id === selection);
  const product = task.products.find((item) => item.id === draft?.product_id);
  const pending = progress.rows ? current.filter(({ id }) => !submittedIds.has(id)) : [];
  const selectedPending = pending.filter(({ id }) => !unselectedItems.has(id));
  const selectedIds = selectedPending.map(({ id }) => id);
  const visibleResults = results?.filter(({ version_id }) => !deletedResults.has(version_id));
  const completed = new Map(availableRows.flatMap(({ item_id, execution }) =>
    execution.outputs.filter((output) => archivedImageStatuses.has(output.status))
      .map(({ id }) => [id, { itemId: item_id, executionId: execution.id }] as const),
  ));
  const batchResults = visibleResults?.filter((asset) => {
    const owner = completed.get(asset.version_id);
    return owner?.itemId === asset.creation_id && owner.executionId === asset.execution_id;
  }) ?? [];
  const canDownload = session.permissions.includes('download');
  const resultItemIds = new Set(batchResults
    .filter((asset) => (canCreate && asset.removal === 'allowed') || (canDownload && asset.downloadable))
    .map(({ creation_id }) => creation_id));
  const pickedResults = batchResults.filter((asset) => selectedResults.has(asset.creation_id)
    && resultItemIds.has(asset.creation_id));
  const deletableResults = canCreate ? pickedResults.filter((asset) => asset.removal === 'allowed') : [];
  const pickedCount = [...resultItemIds].filter((id) => selectedResults.has(id)).length;
  const outputRow = executions.get(selection);
  const total = media === 'image' ? selectedPending.length : selectedPending.reduce((sum, item) => {
    const inputs = item.id === selection && edits ? edits.video : item.video_parameters;
    return sum + (inputs?.count ?? 1);
  }, 0);
  const positions = task.positions.filter(
    (item) => (item.purpose === 'video') === (media === 'video'),
  );
  const position = positions.find(
    (item) =>
      item.status !== 'adopted' && !mediaItems.some((row) => row.batch_position_id === item.id),
  );
  const fallback =
    positions.find(
      (item) => item.product_id === draft?.product_id && item.purpose === draft.purpose,
    ) ?? positions[0];

  useEffect(() => {
    if (results !== undefined) reloadProgress();
  }, [results, reloadProgress]);

  useEffect(() => {
    const confirmed = new Set(progress.rows?.flatMap(({ execution }) =>
      execution.outputs.filter((output) => output.deleted).map(({ id }) => id),
    ));
    if (!confirmed.size) return;
    setDeletedResults((previous) => {
      const pending = new Set([...previous].filter((id) => !confirmed.has(id)));
      return pending.size === previous.size ? previous : pending;
    });
  }, [progress.rows]);

  useEffect(() => {
    if (!undoableResults.length) return;
    const nextExpiry = Math.min(...undoableResults.map(({ restoreUntil }) => restoreUntil));
    const timer = window.setTimeout(() => {
      const now = Date.now();
      setUndoableResults((current) => current.filter(({ restoreUntil }) => restoreUntil > now));
    }, Math.max(0, nextExpiry - Date.now()));
    return () => window.clearTimeout(timer);
  }, [undoableResults]);

  useEffect(() => {
    const request = new AbortController();
    void listDrafts(task.id, request.signal, 'batch')
      .then((data) => {
        if (!request.signal.aborted) {
          setItems((previous) => {
            const known = new Map(previous?.map((item) => [item.id, item]));
            return data.map((item) => {
              const current = known.get(item.id);
              return current && current.version > item.version ? current : item;
            });
          });
          const target = data.find((item) => item.id === initialDraft);
          if (target && retry === 0) {
            setMedia(target.purpose === 'video' ? 'video' : 'image');
            setPanel('edit');
          }
        }
      })
      .catch((cause: unknown) => {
        if (!request.signal.aborted) setError(actionError(cause));
      });
    return () => request.abort();
  }, [initialDraft, task.id, retry]);

  useEffect(() => {
    setConfig(undefined);
    const request = new AbortController();
    void apiFetch<BatchConfig>(batchPath, { signal: request.signal })
      .then((data) => {
        if (!request.signal.aborted) setConfig(data);
      })
      .catch(() => {});
    return () => request.abort();
  }, [batchPath, configRevision]);
  const firstId = current[0]?.id;
  const firstSubmitted = firstId !== undefined && executions.has(firstId);
  const loaded = Boolean(items && progress.rows);
  const selectionHidden = submittedIds.has(selection) && !executions.has(selection);
  useEffect(() => {
    if (!selectionHidden || panel === 'public') return;
    restoreFocus.current = Boolean(panel);
    setSelection('');
    setPanel(undefined);
  }, [selectionHidden, panel]);
  useLayoutEffect(() => {
    if (panel || busy || !loaded || !restoreFocus.current) return;
    restoreFocus.current = false;
    const trigger = returnFocus.current ?? document.getElementById(`batch-open-${selection}`);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else document.querySelector<HTMLElement>('.batch-add:not(:disabled), .batch-items')?.focus();
  }, [busy, loaded, panel, selection]);
  useEffect(() => {
    if (!loaded || autoOpened.current) return;
    autoOpened.current = true;
    if (
      !panel &&
      window.matchMedia('(min-width: 1100px)').matches &&
      firstId &&
      (canCreate || firstSubmitted)
    ) {
      setSelection(firstId);
      setPanel(firstSubmitted ? 'outputs' : 'edit');
    }
  }, [loaded, firstId, firstSubmitted, panel, canCreate]);
  useEffect(() => {
    onDirty(Boolean(edits || publicEdits || Object.keys(promptDrafts).length) || busy);
    return () => onDirty(false);
  }, [busy, edits, publicEdits, promptDrafts, onDirty]);
  useLayoutEffect(() => {
    if (panel === 'edit' && invalid === selection && !busy) {
      document
        .querySelector<HTMLElement>('.batch-composer [role="textbox"]')
        ?.focus({ preventScroll: true });
    }
  }, [busy, invalid, panel, selection]);

  function save(updated: Draft) {
    if (
      invalid === updated.id &&
      (submitError?.code !== 'prompt_required' || updated.prompt.trim())
    ) {
      setSubmitError(undefined);
      setInvalid(undefined);
    }
    setItems((current) => {
      const previous = current ?? [];
      return previous.some((item) => item.id === updated.id)
        ? previous.map((item) => (item.id === updated.id ? updated : item))
        : [...previous, updated];
    });
  }
  async function preserveEdits() {
    if (!draft || !edits) return draft;
    const saved = await saveDraftInputs(draft, token, edits);
    save(saved);
    setEdits(undefined);
    return saved;
  }

  const promptImport = useBatchPromptTools({
    task,
    path: batchPath,
    media,
    config,
    token,
    pending,
    unselectedItems,
    disabled: busy || !loaded,
    invalidReference: /^(?:video_)?reference_/.test(submitError?.code ?? '') ? invalid : undefined,
    beforeWrite: preserveEdits,
    onSaved: (drafts, publicImagesUpdated) => {
      drafts.forEach(save);
      if (publicImagesUpdated) {
        setRetry((n) => n + 1);
        setConfigRevision((n) => n + 1);
      }
    },
  });

  function navigate(action: () => void) {
    if (busy) return;
    if (!edits) {
      action();
      return;
    }
    setBusy(true);
    setError('');
    void preserveEdits()
      .then(action)
      .catch((cause) => setError(actionError(cause)))
      .finally(() => setBusy(false));
  }

  function openItem(
    item: Draft,
    next: 'edit' | 'prompt' | 'outputs' | 'reuse',
    trigger?: HTMLElement,
  ) {
    returnFocus.current = trigger ?? document.getElementById(`batch-open-${item.id}`);
    setSelection(item.id);
    setPanel(next);
    focusPanel();
  }
  function revealItem(id: string) {
    requestAnimationFrame(() => {
      const row = document.getElementById(`batch-${id}`);
      const list = row?.parentElement;
      if (row && list && list.scrollHeight > list.clientHeight) {
        const offset = row.offsetTop - list.scrollTop;
        if (offset < 0) list.scrollTop = row.offsetTop;
        else if (offset + row.offsetHeight > list.clientHeight)
          list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
      }
    });
  }
  async function add(trigger: HTMLButtonElement) {
    const target = position ?? fallback;
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      await preserveEdits();
      const next = await createDraft(
        task.id,
        target.product_id,
        target.purpose,
        token,
        false,
        'batch',
        media === 'image' ? target.id : position?.id,
      );
      save(next);
      openItem(next, 'edit', trigger);
      revealItem(next.id);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  function close() {
    navigate(dismiss);
  }
  function dismiss() {
    restoreFocus.current = true;
    setPanel(undefined);
    setPublicEdits(undefined);
  }

  function toggleItems(ids: string[], checked: boolean) {
    setUnselectedItems((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  async function submit() {
    if (busy || promptImport.blocked || !selectedPending.length || !progress.rows) return;
    setBusy(true);
    setError('');
    setSubmitError(undefined);
    setInvalid(undefined);
    try {
      const saved = await preserveEdits();
      const entries = selectedPending.map(({ id, version }) => ({
        id,
        expected_version: id === saved?.id ? saved.version : version,
      }));
      const rows = await apiWrite<BatchExecution[]>(`${batchPath}/executions`, token, {
        // Stable across refreshes and retries, even if a response is lost.
        idempotency_key: await submissionKey(entries),
        items: entries,
      });
      progress.update(rows);
      if (window.matchMedia('(min-width: 1100px)').matches) {
        openItem(selectedPending.find((item) => item.id === selection) ?? selectedPending[0], 'outputs');
      } else dismiss();
    } catch (cause) {
      setSubmitError({
        message: actionError(cause),
        code: cause instanceof ApiError ? cause.code : undefined,
      });
      if (cause instanceof ApiError && cause.itemId) {
        setInvalid(cause.itemId);
        const invalidItem = selectedPending.find((item) => item.id === cause.itemId);
        if (invalidItem) {
          returnFocus.current = document.getElementById(`batch-open-${invalidItem.id}`);
          setSelection(invalidItem.id);
          setPanel('edit');
          revealItem(invalidItem.id);
        }
      }
      progress.reload();
    } finally {
      setBusy(false);
    }
  }

  async function regeneratePrompt(prompt: string, referenceChanges: BatchReferenceChange[]) {
    if (!draft || !progress.rows) return;
    setBusy(true);
    setError('');
    try {
      const updated = await apiWrite<Draft>(
        `${batchPath}/items/${draft.id}/prompt`,
        token,
        {
          expected_version: draft.version,
          prompt,
          ...(referenceChanges.length > 0 && { reference_changes: referenceChanges }),
        },
        'PATCH',
      );
      save(updated);
      setPromptDrafts((current) => {
        const next = { ...current };
        delete next[updated.id];
        return next;
      });
      const entries = [{ id: updated.id, expected_version: updated.version }];
      const rows = await apiWrite<BatchExecution[]>(`${batchPath}/executions`, token, {
        idempotency_key: await submissionKey(entries),
        items: entries,
      });
      progress.update(rows);
      setPanel('outputs');
    } finally {
      setBusy(false);
    }
  }

  async function changeOutputVisibility(asset: TaskResult, restore: boolean) {
    setBusy(true);
    setError('');
    try {
      await changeResultVisibility(task.id, asset.version_id, token, restore);
      setDeletedResults((previous) => {
        const next = new Set(previous);
        if (restore) next.delete(asset.version_id);
        else next.add(asset.version_id);
        return next;
      });
      const now = Date.now();
      setUndoableResults((previous) => {
        const remaining = previous.filter(({ asset: entry, restoreUntil }) =>
          entry.version_id !== asset.version_id && restoreUntil > now,
        );
        return restore ? remaining : [...remaining, { asset, restoreUntil: now + 30_000 }];
      });
      refreshResults();
      progress.reload();
    } finally {
      setBusy(false);
    }
  }

  async function restoreOutput(asset: TaskResult) {
    try {
      await changeOutputVisibility(asset, true);
    } catch (cause) {
      setError(actionError(cause));
    }
  }

  async function deleteResults(assets: TaskResult[]) {
    if (busy || !assets.length) return;
    setConfirmResults(undefined);
    setResultNotice('');
    const removed: TaskResult[] = [];
    let firstFailure: unknown;
    setBusy(true);
    setError('');
    try {
      for (const asset of assets) {
        try {
          await changeResultVisibility(task.id, asset.version_id, token, false);
          removed.push(asset);
        } catch (cause) {
          firstFailure ??= cause;
        }
      }
      if (removed.length) {
        const removedIds = new Set(removed.map(({ version_id }) => version_id));
        setDeletedResults((previous) => new Set([...previous, ...removedIds]));
        setResultNotice(`已删除 ${removed.length} 份结果`);
      }
      if (firstFailure) setError(`${assets.length - removed.length} 份结果删除失败。 ${actionError(firstFailure)}`);
      refreshResults();
      progress.reload();
    } finally {
      setBusy(false);
    }
  }

  async function publicConfig(trigger: HTMLButtonElement) {
    setBusy(true);
    setError('');
    try {
      await preserveEdits();
      const next = await apiFetch<BatchConfig>(batchPath);
      setConfig(next);
      returnFocus.current = trigger;
      setPanel('public');
      focusPanel();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function savePublic() {
    if (!publicEdits) return;
    setBusy(true);
    setError('');
    try {
      const updated = await apiWrite<BatchConfig>(
        batchPath,
        token,
        {
          count: media === 'image' ? 1 : publicEdits.count,
          prompt: publicEdits.prompt,
          expected_version: publicEdits.version,
          provider: publicEdits.provider,
          model: publicEdits.model,
          quality: publicEdits.quality,
          ratio: publicEdits.ratio,
          resolution: publicEdits.resolution,
          reference_images: publicEdits.reference_images?.map(({ number, kind, source_id, usage, file_version, source_version }) => ({
            number, kind: kind === 'result' ? 'result' : 'upload', source_id, usage: usage === 'product' ? 'product' : 'expression',
            file_version, source_version,
          })),
        },
        'PUT',
      );
      setConfig(updated);
      dismiss();
      setRetry((n) => n + 1);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  async function copy(item: Draft, trigger: HTMLButtonElement) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const saved = await preserveEdits();
      const next = await apiWrite<Draft>(`${batchPath}/items/${item.id}/copy`, token, {
        expected_version: item.id === saved?.id ? saved.version : item.version,
      });
      save(next);
      openItem(next, 'edit', trigger);
      revealItem(next.id);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }
  async function remove(item: Draft) {
    if (busy || !progress.rows || progress.rows.some((row) => row.item_id === item.id)) return;
    setBusy(true);
    setError('');
    try {
      await apiWrite(
        `${batchPath}/items/${item.id}?expected_version=${item.version}`,
        token,
        undefined,
        'DELETE',
      );
      const index = current.indexOf(item);
      const next = current[index + 1] ?? current[index - 1];
      setItems((previous) => previous?.filter((entry) => entry.id !== item.id));
      toggleItems([item.id], true);
      if (invalid === item.id) setSubmitError(undefined);
      setInvalid((previous) => (previous === item.id ? undefined : previous));
      if (selection === item.id) {
        setSelection('');
        setEdits(undefined);
        if (panel !== 'public') setPanel(undefined);
      }
      requestAnimationFrame(() => {
        const target = next && document.getElementById(`batch-open-${next.id}`);
        (
          target || document.querySelector<HTMLButtonElement>('.batch-list-heading button')
        )?.focus();
      });
    } catch (cause) {
      setError(actionError(cause));
      if (cause instanceof ApiError && cause.code === 'batch_item_submitted') progress.reload();
    } finally {
      setBusy(false);
    }
  }

  async function removeSelected() {
    if (busy || !selectedPending.length || !window.confirm(`删除选中的 ${selectedPending.length} 个未提交项？`))
      return;
    setBusy(true);
    setError('');
    const removed: string[] = [];
    try {
      for (const item of selectedPending) {
        await apiWrite(
          `${batchPath}/items/${item.id}?expected_version=${item.version}`,
          token,
          undefined,
          'DELETE',
        );
        removed.push(item.id);
      }
    } catch (cause) {
      setError(`${removed.length ? `已删除 ${removed.length} 项。` : ''}${actionError(cause)}`);
      if (cause instanceof ApiError && cause.code === 'batch_item_submitted') progress.reload();
    } finally {
      setItems((previous) => previous?.filter((item) => !removed.includes(item.id)));
      if (invalid && removed.includes(invalid)) {
        setInvalid(undefined);
        setSubmitError(undefined);
      }
      if (removed.includes(selection)) {
        setSelection('');
        setEdits(undefined);
        if (panel !== 'public') setPanel(undefined);
      }
      setBusy(false);
    }
  }

  const itemIndex = draft ? current.indexOf(draft) : -1;
  const itemTitle = draft ? batchItemTitle(draft, itemIndex) : '';
  const invalidIndex = current.findIndex((item) => item.id === invalid);
  const statusSummary = [
    { label: '待提交', count: pending.length },
    {
      label: '生成中',
      count: rows.filter((row) =>
        row.execution.outputs.some((output) => activeImageStatuses.has(output.status)),
      ).length,
      tone: 'running' as const,
    },
    {
      label: '已完成',
      count: rows.filter(
        (row) =>
          row.execution.outputs.length > 0 &&
          row.execution.outputs.every((output) => archivedImageStatuses.has(output.status)),
      ).length,
      tone: 'ok' as const,
    },
    {
      label: '有失败',
      count: rows.filter((row) =>
        row.execution.outputs.some(
          (output) =>
            canRetryExecution(row.execution.media, output) ||
            ['result_unavailable', 'unknown'].includes(output.status),
        ),
      ).length,
      tone: 'error' as const,
    },
  ].filter((item) => item.count > 0);
  const editorSubmitError =
    panel === 'edit' && invalid === selection && draft ? submitError : undefined;
  const submitMessage = submitError?.message.replace(/^[\w.]+ · /, '');
  const promptRequired = editorSubmitError?.code === 'prompt_required';
  const subview =
    panel === 'scope'
      ? '商品与用途'
      : panel === 'prompt'
        ? '编辑'
        : panel === 'reuse'
          ? '导入已有配置'
          : undefined;
  const panelTitle = panel === 'public' ? '公共设置' : panel === 'outputs' && draft
    ? `第 ${String(itemIndex + 1).padStart(2, '0')} 项结果` : itemTitle;
  const canGoBack = panel === 'scope' || panel === 'reuse';
  const undoable = undoableResults.filter(({ asset }) => asset.media === media);
  const undoInPanel = panel === 'outputs' && Boolean(outputRow);
  const undoNotice = undoable.length > 0 && (
    <div className="batch-output-tools" role="status">
      <small>已删除 {undoable.length} 项</small>
      {undoable.map(({ asset }) => (
        <button key={asset.version_id} type="button" className="batch-plain" title={asset.label}
          disabled={busy} onClick={() => void restoreOutput(asset)}>
          撤销删除
        </button>
      ))}
    </div>
  );
  const alert = error && (
    <p role="alert" className="work-error batch-error">
      {error}
      {!items && (
        <button
          type="button"
          onClick={() => {
            setError('');
            setRetry((value) => value + 1);
          }}
        >
          重试
        </button>
      )}
    </p>
  );
  return (
    <section className="batch-creation" aria-label="批量制作">
      <BatchTabs
        media={media}
        busy={busy}
        onChange={(next) => {
          if (next === media) return;
          navigate(() => {
            autoOpened.current = false;
            returnFocus.current = null;
            setSelection('');
            setPanel(undefined);
            setPublicEdits(undefined);
            setInvalid(undefined);
            setSubmitError(undefined);
            setMedia(next);
            setSelectedResults(new Set());
            setResultNotice('');
            setError('');
          });
        }}
      />
      <div
        className="batch-layout"
        role="tabpanel"
        id="batch-workspace"
        aria-labelledby={`batch-tab-${media}`}
      >
        <div className="batch-main">
          <BatchListHeader
            media={media}
            count={current.length}
            config={config}
            canCreate={canCreate}
            promptImport={promptImport.entry}
            busy={busy || !loaded}
            canAdd={Boolean(fallback)}
            settingsOpen={panel === 'public'}
            selectedCount={selectedPending.length}
            selectableCount={pending.length}
            statusSummary={statusSummary}
            onToggleAll={(checked) => toggleItems(pending.map(({ id }) => id), checked)}
            onRemoveSelected={() => void removeSelected()}
            onSettings={(trigger) => void publicConfig(trigger)}
            onAdd={(trigger) => void add(trigger)}
          />
          {resultItemIds.size > 0 && (
            <div className="batch-selection-toolbar batch-result-selection" role="toolbar" aria-label="结果批量操作">
              <label className="batch-select-all">
                <input type="checkbox" checked={pickedCount === resultItemIds.size}
                  ref={(node) => { if (node) node.indeterminate = pickedCount > 0 && pickedCount < resultItemIds.size; }}
                  disabled={busy}
                  onChange={(event) => setSelectedResults(event.target.checked ? new Set(resultItemIds) : new Set())} />
                全选结果
              </label>
              {pickedCount > 0 && <span className="batch-selection-count" aria-live="polite">已选 {pickedCount} 项</span>}
              {canDownload && <BatchResultDownload key={media} taskId={task.id} token={token} media={media}
                results={pickedResults} disabled={busy} />}
              {canCreate && <button type="button" className="batch-plain batch-danger-action"
                disabled={busy || !deletableResults.length} onClick={() => setConfirmResults(deletableResults)}>
                批量删除
              </button>}
            </div>
          )}
          {resultNotice && <p role="status" className="batch-result-notice">{resultNotice}</p>}
          {!undoInPanel && undoNotice}
          {confirmResults && <Modal title="批量删除结果" onClose={() => setConfirmResults(undefined)}>
            <p>将删除选中生成项中的 {confirmResults.length} 份可删除结果，生成记录会保留。</p>
            <footer className="work-actions">
              <button type="button" onClick={() => setConfirmResults(undefined)}>取消</button>
              <button type="button" className="batch-danger-action" onClick={() => void deleteResults(confirmResults)}>
                确认删除
              </button>
            </footer>
          </Modal>}
          {!panel && alert}
          {promptImport.notice}
          {progress.failed && (
            <p role="alert" className="work-error batch-error">
              批量进度未加载 <button onClick={progress.reload}>重试</button>
            </p>
          )}
          {items ? (
            <BatchList
              media={media}
              task={task}
              items={current}
              rows={progress.rows && rows}
              results={batchResults}
              selection={panel && panel !== 'public' ? selection : undefined}
              invalid={invalid}
              busy={busy}
              canCreate={canCreate}
              selectedItems={selectedIds}
              resultItemIds={resultItemIds}
              selectedResults={selectedResults}
              emptyHint={media === 'video' && !fallback ? '为任务添加视频交付位置，即可新建视频项。' : undefined}
              onToggleResult={(item, checked) => setSelectedResults((previous) => {
                const next = new Set(previous);
                if (checked) next.add(item.id);
                else next.delete(item.id);
                return next;
              })}
              onToggleItem={(item, checked) => toggleItems([item.id], checked)}
              onOpen={(item, trigger, row) =>
                navigate(() => openItem(item, row ? 'outputs' : 'edit', trigger))
              }
              onRecord={({ execution }, trigger, product) =>
                setRecord({
                  path: `${batchPath}/executions/${execution.id}/record`,
                  trigger,
                  product,
                })
              }
              onImport={(item, trigger) => navigate(() => openItem(item, 'reuse', trigger))}
              onEditPrompt={(item, trigger) => navigate(() => openItem(item, 'prompt', trigger))}
              onDeleteResults={(item) => void deleteResults(batchResults.filter(
                (asset) => asset.creation_id === item.id && asset.removal === 'allowed',
              ))}
              onCopy={(item, trigger) => void copy(item, trigger)}
              onRemove={(item) => void remove(item)}
            />
          ) : (
            !error && <p role="status">正在读取批量清单…</p>
          )}
        </div>
        {panel && panelTitle && (
          <BatchPanel
            title={panelTitle}
            subtitle={subview}
            busy={busy}
            deferDrawer={Boolean(record)}
            onClose={close}
            onBack={canGoBack ? () => setPanel('edit') : undefined}
          >
            {panel !== 'public' && alert}
            {(panel === 'edit' || panel === 'scope') &&
              draft &&
              product &&
              progress.rows &&
              !outputRow &&
              canCreate && (
                <div className="batch-editor" key={draft.id}>
                  {panel === 'scope' && (
                    <BatchItemScope
                      draft={draft}
                      task={task}
                      categories={categories}
                      path={batchPath}
                      token={token}
                      busy={busy || Boolean(edits)}
                      onBusy={setBusy}
                      onSaved={save}
                    />
                  )}
                  {panel !== 'scope' && (
                    <BatchEditor
                      generateButton={canCreate ? generateButton : undefined}
                      draft={draft}
                      product={product}
                      categories={categories}
                      token={token}
                      edits={edits}
                      onEdit={(next) => {
                        setEdits(next);
                        if (promptRequired && (next?.prompt ?? draft.prompt).trim()) {
                          setSubmitError(undefined);
                          setInvalid(undefined);
                        }
                      }}
                      onSaved={save}
                      onBusy={setBusy}
                      busy={busy}
                      purpose={
                        task.positions.find((item) => item.id === draft.batch_position_id)
                          ?.module || purposeLabel[draft.purpose]
                      }
                      onScope={() => navigate(() => setPanel('scope'))}
                      restoreParameters={(expected_version) =>
                        apiWrite<Draft>(`${batchPath}/items/${draft.id}/restore`, token, {
                          expected_version,
                          field: 'parameters',
                        })
                      }
                      promptError={
                        promptRequired && !(edits?.prompt ?? draft.prompt).trim()
                          ? submitMessage
                          : undefined
                      }
                      readiness={
                        editorSubmitError && !promptRequired && !edits ? (
                          <p role="alert" className="work-error batch-readiness">
                            {submitMessage}
                          </p>
                        ) : (
                          <BatchReadiness
                            key={draft.version}
                            draft={draft}
                            hidden={Boolean(edits)}
                          />
                        )
                      }
                      task={task}
                      canPlayVideo={session.permissions.includes('download')}
                    />
                  )}
                </div>
              )}
            {panel === 'prompt' && draft && outputRow && canCreate && (
              <BatchPromptReworkEditor
                key={draft.id}
                draft={draft}
                edits={promptDrafts[draft.id]}
                token={token}
                busy={busy}
                onBusy={setBusy}
                onChange={(edit) =>
                  setPromptDrafts((current) => {
                    if (!edit) {
                      const next = { ...current };
                      delete next[draft.id];
                      return next;
                    }
                    return { ...current, [draft.id]: edit };
                  })
                }
                onRegenerate={regeneratePrompt}
              />
            )}
            {panel === 'public' && config && (
              <BatchPublicSettings
                alert={alert}
                config={publicEdits ?? config}
                image={media === 'image'}
                saved={config}
                path={batchPath}
                token={token}
                busy={busy}
                onBusy={setBusy}
                dirty={Boolean(publicEdits)}
                onChange={setPublicEdits}
                onSubmit={() => void savePublic()}
              />
            )}
            {panel === 'reuse' && draft && (
              <ReuseConfiguration
                task={task}
                draft={draft}
                token={token}
                busy={busy}
                onBusy={setBusy}
                onSaved={(updated) => {
                  save(updated);
                  setPanel('edit');
                }}
              />
            )}
            {panel === 'outputs' && outputRow && draft && (
              <BatchOutputs
                key={outputRow.execution.id}
                row={outputRow}
                draft={draft}
                task={task}
                session={session}
                busy={busy}
                results={visibleResults}
                resultsError={resultsError}
                refreshResults={refreshResults}
                onDelete={(asset) => changeOutputVisibility(asset, false)}
                onAction={(path) => {
                  setBusy(true);
                  setError('');
                  void progress
                    .outputAction(outputRow.item_id, path)
                    .then(refreshResults)
                    .catch((cause) => setError(actionError(cause)))
                    .finally(() => setBusy(false));
                }}
              />
            )}
            {undoInPanel && undoNotice}
          </BatchPanel>
        )}
      </div>
      {canCreate && panel !== 'prompt' && pending.length > 0 && (
        <BatchSubmit
          selected={selectedPending}
          total={total}
          image={media === 'image'}
          generateButton={generateButton}
          blockedReason={!selectedPending.length ? '请勾选要生成的项。' : undefined}
          issue={
            <>
              {promptImport.issues}
              {submitError && !editorSubmitError && (
                <p role="alert" className="work-error batch-error">
                  {invalidIndex >= 0 && `${batchItemTitle(current[invalidIndex], invalidIndex)}：`}
                  {submitMessage}
                </p>
              )}
            </>
          }
          disabled={busy || promptImport.blocked || panel === 'public'}
          onSubmit={() => void submit()}
        />
      )}
      {canCreate && promptImport.overlay}
      {record && (
        <BatchExecutionRecord
          path={record.path}
          product={record.product}
          returnFocusTo={record.trigger}
          onClose={() => setRecord(undefined)}
        />
      )}
    </section>
  );
}
function focusPanel() {
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLButtonElement>('.batch-panel > header button[aria-label="关闭"]')
      ?.focus({ preventScroll: true }),
  );
}
