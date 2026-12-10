import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { ApiError, apiFetch, apiWrite } from '../../shared/api/client';
import type { Session } from '../auth/session';
import type { Category } from '../products/api';
import { purposeLabel, type Task } from '../tasks/api';
import { actionError, createDraft, listDrafts, saveDraftInputs } from './api';
import type { Draft, DraftEdits } from './api';
import { BatchEditor } from './BatchEditor';
import { BatchReadiness, BatchSubmit } from './BatchProgress';
import { BatchOutputs } from './BatchOutputs';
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
import { BatchPromptReworkEditor } from './BatchPromptReworkEditor';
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
  const [selectedItems, setSelectedItems] = useState<string[]>([]);
  const [edits, setEdits] = useState<DraftEdits>();
  const [promptDrafts, setPromptDrafts] = useState<Record<string, string>>({});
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
  const [publicEdits, setPublicEdits] = useState<BatchConfig>();
  const [invalid, setInvalid] = useState<string>();
  const [submitError, setSubmitError] = useState<{ message: string; code?: string }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const returnFocus = useRef<HTMLElement | null>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const autoOpened = useRef(false);
  const draft = items?.find((item) => item.id === selection);
  const product = task.products.find((item) => item.id === draft?.product_id);
  const token = session.csrf_token;
  const canCreate = session.permissions.includes('create');
  const batchPath = `/tasks/${task.id}/batches/${media}`;
  const progress = useBatchProgress(batchPath, task.id, token);
  const reloadProgress = progress.reload;
  const current = items?.filter((item) => (item.purpose === 'video') === (media === 'video')) ?? [];
  const pending = progress.rows
    ? current.filter((item) => !progress.rows?.some((row) => row.item_id === item.id))
    : [];
  const outputRow = progress.rows?.find((row) => row.item_id === selection);
  const total = pending.reduce((sum, item) => {
    const inputs =
      item.id === selection && edits
        ? (edits.video ?? edits.parameters)
        : (item.video_parameters ?? item.parameters);
    return sum + (inputs?.count ?? 1);
  }, 0);
  const positions = task.positions.filter(
    (item) => (item.purpose === 'video') === (media === 'video'),
  );
  const position = positions.find(
    (item) =>
      item.status !== 'adopted' && !current.some((row) => row.batch_position_id === item.id),
  );
  const fallback =
    positions.find(
      (item) => item.product_id === draft?.product_id && item.purpose === draft.purpose,
    ) ?? positions[0];

  useEffect(() => {
    if (results !== undefined) reloadProgress();
  }, [results, reloadProgress]);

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
  }, [batchPath]);
  const firstId = current[0]?.id;
  const firstSubmitted = progress.rows?.some((row) => row.item_id === firstId);
  const loaded = Boolean(items && progress.rows);
  useLayoutEffect(() => {
    if (panel || busy || !loaded || !restoreFocus.current) return;
    restoreFocus.current = false;
    const trigger = returnFocus.current ?? document.getElementById(`batch-open-${selection}`);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    else document.querySelector<HTMLButtonElement>('.batch-add')?.focus();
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
    disabled: busy || !loaded,
    invalidReference: /^(?:video_)?reference_/.test(submitError?.code ?? '') ? invalid : undefined,
    beforeWrite: preserveEdits,
    onSaved: (drafts) => drafts.forEach(save),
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

  async function submit() {
    if (busy || promptImport.blocked || !pending.length || !progress.rows) return;
    setBusy(true);
    setError('');
    setSubmitError(undefined);
    setInvalid(undefined);
    try {
      const saved = await preserveEdits();
      const entries = pending.map(({ id, version }) => ({
        id,
        expected_version: id === saved?.id ? saved.version : version,
      }));
      const rows = await apiWrite<BatchExecution[]>(`${batchPath}/executions`, token, {
        // Stable across refreshes and retries, even if a response is lost.
        idempotency_key: await submissionKey(entries),
        items: entries,
      });
      progress.update(rows);
      setSelectedItems([]);
      if (window.matchMedia('(min-width: 1100px)').matches) {
        openItem(pending.find((item) => item.id === selection) ?? pending[0], 'outputs');
      } else dismiss();
    } catch (cause) {
      setSubmitError({
        message: actionError(cause),
        code: cause instanceof ApiError ? cause.code : undefined,
      });
      if (cause instanceof ApiError && cause.itemId) {
        setInvalid(cause.itemId);
        const invalidItem = pending.find((item) => item.id === cause.itemId);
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

  async function regeneratePrompt(prompt: string) {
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
        },
        'PATCH',
      );
      save(updated);
      const entries = [{ id: updated.id, expected_version: updated.version }];
      const rows = await apiWrite<BatchExecution[]>(`${batchPath}/executions`, token, {
        idempotency_key: await submissionKey(entries),
        items: entries,
      });
      progress.update(rows);
      setPromptDrafts((current) => {
        const next = { ...current };
        delete next[updated.id];
        return next;
      });
      setPanel('outputs');
    } finally {
      setBusy(false);
    }
  }

  async function changeOutputVisibility(asset: TaskResult, restore: boolean) {
    setBusy(true);
    try {
      await changeResultVisibility(task.id, asset.version_id, token, restore);
      refreshResults();
      progress.reload();
    } finally {
      setBusy(false);
    }
  }

  async function deleteItemResults(item: Draft, row: BatchExecution) {
    const deletable = results?.filter((asset) =>
      asset.creation_id === item.id && asset.execution_id === row.execution.id && asset.removal === 'allowed',
    ) ?? [];
    if (!deletable.length) {
      refreshResults();
      return;
    }
    setBusy(true);
    setError('');
    try {
      const outcomes = await Promise.allSettled(deletable.map((asset) =>
        changeResultVisibility(task.id, asset.version_id, token, false),
      ));
      refreshResults();
      progress.reload();
      const failure = outcomes.find((outcome) => outcome.status === 'rejected');
      if (failure?.status === 'rejected') throw failure.reason;
    } catch (cause) {
      setError(actionError(cause));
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
          count: publicEdits.count,
          prompt: publicEdits.prompt,
          expected_version: publicEdits.version,
          ratio: publicEdits.ratio,
          resolution: publicEdits.resolution,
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
      setSelectedItems((previous) => previous.filter((id) => id !== item.id));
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
    const selected = current.filter(
      (item) =>
        selectedItems.includes(item.id) && !progress.rows?.some((row) => row.item_id === item.id),
    );
    if (busy || !selected.length || !window.confirm(`删除选中的 ${selected.length} 个未提交项？`))
      return;
    setBusy(true);
    setError('');
    const removed: string[] = [];
    try {
      for (const item of selected) {
        await apiWrite(
          `${batchPath}/items/${item.id}?expected_version=${item.version}`,
          token,
          undefined,
          'DELETE',
        );
        removed.push(item.id);
      }
      setItems((previous) => previous?.filter((item) => !removed.includes(item.id)));
      setSelectedItems((previous) => previous.filter((id) => !removed.includes(id)));
    } catch (cause) {
      setSelectedItems((previous) => previous.filter((id) => !removed.includes(id)));
      setError(`${removed.length ? `已删除 ${removed.length} 项。` : ''}${actionError(cause)}`);
      if (cause instanceof ApiError && cause.code === 'batch_item_submitted') progress.reload();
    } finally {
      setBusy(false);
    }
  }

  const itemTitle = draft ? batchItemTitle(draft, current.indexOf(draft)) : '';
  const invalidIndex = current.findIndex((item) => item.id === invalid);
  const selectableItems = pending;
  const statusSummary = [
    { label: '待提交', count: pending.length },
    {
      label: '生成中',
      count: (progress.rows ?? []).filter((row) =>
        row.execution.outputs.some((output) => activeImageStatuses.has(output.status)),
      ).length,
      tone: 'running' as const,
    },
    {
      label: '已完成',
      count: (progress.rows ?? []).filter(
        (row) =>
          row.execution.outputs.length > 0 &&
          row.execution.outputs.every((output) => archivedImageStatuses.has(output.status)),
      ).length,
      tone: 'ok' as const,
    },
    {
      label: '有失败',
      count: (progress.rows ?? []).filter((row) =>
        row.execution.outputs.some(
          (output) =>
            canRetryExecution(row.execution.media, output) ||
            ['result_unavailable', 'unknown'].includes(output.status),
        ),
      ).length,
      tone: 'error' as const,
    },
  ].filter((item) => item.count > 0);
  const allSelected =
    selectableItems.length > 0 && selectableItems.every((item) => selectedItems.includes(item.id));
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
          : panel === 'outputs'
            ? '生成结果'
            : undefined;
  const panelTitle = panel === 'public' ? '公共设置' : itemTitle;
  const canGoBack = panel === 'scope' || panel === 'reuse';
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
            setSelectedItems([]);
            setPanel(undefined);
            setPublicEdits(undefined);
            setInvalid(undefined);
            setSubmitError(undefined);
            setMedia(next);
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
            selectedCount={selectedItems.length}
            selectableCount={selectableItems.length}
            allSelected={allSelected}
            statusSummary={statusSummary}
            onToggleAll={(checked) =>
              setSelectedItems(checked ? selectableItems.map((item) => item.id) : [])
            }
            onClearSelection={() => setSelectedItems([])}
            onRemoveSelected={() => void removeSelected()}
            onSettings={(trigger) => void publicConfig(trigger)}
            onAdd={(trigger) => void add(trigger)}
          />
          {!panel && alert}
          {promptImport.notice}
          {progress.failed && (
            <p role="alert" className="work-error batch-error">
              批量进度未加载 <button onClick={progress.reload}>重试</button>
            </p>
          )}
          {items ? (
            <BatchList
              task={task}
              items={current}
              rows={progress.rows}
              results={results}
              selection={panel && panel !== 'public' ? selection : undefined}
              invalid={invalid}
              busy={busy}
              canCreate={canCreate}
              selectedItems={selectedItems}
              onToggleItem={(item, checked) =>
                setSelectedItems((current) =>
                  checked
                    ? current.includes(item.id)
                      ? current
                      : [...current, item.id]
                    : current.filter((id) => id !== item.id),
                )
              }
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
            onDeleteResults={(item, row) => void deleteItemResults(item, row)}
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
                prompt={promptDrafts[draft.id] ?? draft.prompt}
                busy={busy}
                onChange={(prompt) =>
                  setPromptDrafts((current) => {
                    if (prompt === draft.prompt) {
                      const next = { ...current };
                      delete next[draft.id];
                      return next;
                    }
                    return { ...current, [draft.id]: prompt };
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
                busy={busy}
                dirty={Boolean(publicEdits)}
                onChange={setPublicEdits}
                onSubmit={() => void savePublic()}
                pending={pending}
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
                results={results}
                resultsError={resultsError}
                refreshResults={refreshResults}
                onDelete={(asset) => changeOutputVisibility(asset, false)}
                onRestore={(asset) => changeOutputVisibility(asset, true)}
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
          </BatchPanel>
        )}
      </div>
      {canCreate && panel !== 'prompt' && (
        <BatchSubmit
          pending={pending}
          total={total}
          image={media === 'image'}
          generateButton={generateButton}
          blockedReason={
            !pending.length ? '当前分类没有待提交项，可查看已提交的生成结果。' : undefined
          }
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
