import { DeleteOutlined, EditOutlined, InboxOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { apiFetch, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { actionError } from './api';
import { promptLimit, referencePattern } from './canvasPromptReferences';
import './prompt-presets.css';

export type PromptPreset = components['schemas']['PresetView'];
type Tab = 'mine' | 'official' | 'recent';
type Medium = 'image' | 'video';
type Layer = { kind: 'create' } | { kind: 'edit' | 'delete' | 'preview'; item: PromptPreset };

const tabs: { id: Tab; label: string; empty: string }[] = [
  { id: 'mine', label: '我的提示词库', empty: '暂无我的提示词预设' },
  { id: 'official', label: '官方提示词库', empty: '暂无官方提示词预设' },
  { id: 'recent', label: '最近使用', empty: '暂无使用记录' },
];
const endpoint = '/prompt-presets';

function loadLibrary(tab: Tab, signal: AbortSignal): Promise<PromptPreset[]> {
  if (tab === 'official') {
    return apiFetch<components['schemas']['Card'][]>('/prompt-cards', { signal })
      .then((items) => items.map((item) => ({ ...item, media: item.media ?? 'image', source: 'official' })));
  }
  return apiFetch<PromptPreset[]>(tab === 'recent' ? `${endpoint}/recent` : endpoint, { signal });
}

export function PromptPresetLibrary({
  medium, token, onClose, onApply, historyRevision,
}: {
  medium: Medium;
  token: string;
  onClose: () => void;
  onApply: (item: PromptPreset) => boolean;
  historyRevision: number;
}) {
  const ids = useId();
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement>>>({});
  const [tab, setTab] = useState<Tab>('mine');
  const [filter, setFilter] = useState<Medium | 'all'>(medium);
  const [query, setQuery] = useState('');
  const [layer, setLayer] = useState<Layer>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ tab: Tab; items?: PromptPreset[]; error?: string }>();
  const [refresh, setRefresh] = useState(0);
  const historyKey = tab === 'recent' ? historyRevision : 0;
  useEffect(() => {
    const controller = new AbortController();
    void loadLibrary(tab, controller.signal).then((items) => {
      if (!controller.signal.aborted) setResult({ tab, items });
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setResult({ tab, error: actionError(cause) });
    });
    return () => controller.abort();
  }, [tab, refresh, historyKey]);
  const list = result?.tab === tab ? result : undefined;
  const needle = query.trim().toLocaleLowerCase();
  const visible = (list?.items ?? []).filter((item) =>
    (tab !== 'official' || filter === 'all' || item.media === filter)
    && [item.title, item.prompt].some((text) => text.toLocaleLowerCase().includes(needle)),
  );
  const closeLayer = () => { setLayer(undefined); setError(''); };
  const item = layer && 'item' in layer ? layer.item : undefined;

  function switchTab(next: Tab) {
    if (next === tab) return;
    setTab(next);
    setQuery('');
  }

  function reload() {
    setResult(undefined);
    setRefresh((value) => value + 1);
  }

  async function write(change: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setError('');
    try {
      await change();
      reload();
      after?.();
      closeLayer();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  const createButton = (
    <button type="button" className="preset-primary" onClick={() => setLayer({ kind: 'create' })}>
      <PlusOutlined aria-hidden="true" /> 创建提示词预设
    </button>
  );

  return (
    <>
      <Modal viewport title="预设提示词" className="preset-dialog preset-library" onClose={onClose}
        header={
          <div className="preset-tabs" role="tablist" aria-label="提示词库">
            {tabs.map(({ id, label }, index) => (
              <button key={id} type="button" role="tab" id={`${ids}-${id}`}
                ref={(element) => { if (element) tabRefs.current[id] = element; }}
                aria-controls={`${ids}-panel`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
                onClick={() => switchTab(id)}
                onKeyDown={(event) => {
                  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
                  if (!step) return;
                  event.preventDefault();
                  const next = tabs[(index + step + tabs.length) % tabs.length].id;
                  switchTab(next);
                  tabRefs.current[next]?.focus();
                }}
              >{label}</button>
            ))}
          </div>
        }
      >
        <div className="preset-toolbar">
          <label className="preset-search">
            <SearchOutlined aria-hidden="true" />
            <input type="search" aria-label="搜索提示词预设" placeholder="搜索提示词预设…"
              value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          {tab === 'official' && (
            <select aria-label="适用类型" value={filter}
              onChange={(event) => setFilter(event.target.value as typeof filter)}>
              <option value="all">全部类型</option>
              <option value="image">图片</option>
              <option value="video">视频</option>
            </select>
          )}
          {tab === 'mine' && createButton}
        </div>
        <div className="preset-results" id={`${ids}-panel`} role="tabpanel" aria-labelledby={`${ids}-${tab}`}>
          {!list ? <p className="preset-state" role="status">正在加载…</p>
            : list.error ? (
              <div className="preset-state">
                <p role="alert">{list.error}</p>
                <button type="button" onClick={reload}>重试</button>
              </div>
            ) : visible.length ? (
              <ul className="preset-grid">
                {visible.map((preset) => (
                  <li key={`${preset.source}:${preset.id}`} className="preset-card">
                    <button className="preset-card-open" type="button" aria-label={preset.title}
                      onClick={() => setLayer({ kind: 'preview', item: preset })}>
                      <span className="preset-card-copy" aria-hidden="true">{preset.prompt}</span>
                      <span className="preset-card-title" title={preset.title}>{preset.title}</span>
                    </button>
                    {tab === 'mine' && (
                      <div className="preset-card-actions">
                        <button type="button" title={`编辑${preset.title}`} aria-label={`编辑${preset.title}`}
                          onClick={() => setLayer({ kind: 'edit', item: preset })}>
                          <EditOutlined aria-hidden="true" />
                        </button>
                        <button type="button" title={`删除${preset.title}`} aria-label={`删除${preset.title}`}
                          onClick={() => setLayer({ kind: 'delete', item: preset })}>
                          <DeleteOutlined aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="preset-state preset-empty">
                <InboxOutlined aria-hidden="true" />
                <p role="status">{needle ? '没有匹配的提示词预设' : tabs.find(({ id }) => id === tab)?.empty}</p>
                {tab === 'mine' && !needle && createButton}
              </div>
            )}
        </div>
      </Modal>
      {(layer?.kind === 'create' || layer?.kind === 'edit') && (
        <PresetForm item={item} busy={busy} error={error} onClose={closeLayer}
          onSave={(title, prompt) => void write(() => item
            ? apiWrite(`${endpoint}/${encodeURIComponent(item.id)}`, token,
              { title, prompt, expected_version: item.version }, 'PATCH')
            : apiWrite(endpoint, token, { title, prompt }), () => setQuery(''))} />
      )}
      {layer?.kind === 'delete' && item && (
        <Modal viewport title="删除提示词预设" className="preset-dialog preset-detail" busy={busy}
          onClose={closeLayer}>
          <p className="preset-delete-copy">删除「{item.title}」？</p>
          {error && <p role="alert" className="preset-error">{error}</p>}
          <div className="preset-actions">
            <button type="button" data-initial-focus disabled={busy} onClick={closeLayer}>取消</button>
            <button type="button" className="preset-danger" disabled={busy} onClick={() => void write(() =>
              apiWrite(`${endpoint}/${encodeURIComponent(item.id)}?expected_version=${item.version}`,
                token, undefined, 'DELETE'))}>删除</button>
          </div>
        </Modal>
      )}
      {layer?.kind === 'preview' && item && (
        <Modal viewport title={item.title} className="preset-dialog preset-detail" onClose={closeLayer}>
          <p className="preset-detail-copy">{item.prompt}</p>
          {error && <p role="alert" className="preset-error">{error}</p>}
          <div className="preset-actions">
            <button type="button" onClick={closeLayer}>返回</button>
            <button type="button" className="preset-primary" onClick={() => {
              if (onApply(item)) onClose();
              else setError('提示词空间不足或内容不可用，无法插入。');
            }}>使用提示词</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function PresetForm({
  item, busy, error, onClose, onSave,
}: {
  item?: PromptPreset;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (title: string, prompt: string) => void;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [prompt, setPrompt] = useState(item?.prompt ?? '');
  const invalidTag = prompt.search(referencePattern) !== -1;
  const valid = Boolean(title.trim() && prompt.trim() && !invalidTag);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (valid && !busy) onSave(title.trim(), prompt.trim());
  }
  return (
    <Modal viewport title={item ? '编辑提示词预设' : '创建提示词预设'}
      className="preset-dialog preset-detail" busy={busy} onClose={onClose}>
      <form className="preset-form" onSubmit={submit}>
        <input aria-label="提示词预设名称" placeholder="提示词预设名称" maxLength={80} value={title}
          data-initial-focus onChange={(event) => setTitle(event.target.value)} disabled={busy} />
        <textarea aria-label="提示词内容" placeholder="输入提示词内容" maxLength={promptLimit}
          value={prompt} onChange={(event) => setPrompt(event.target.value)} disabled={busy} />
        {(invalidTag || error) && <p role="alert" className="preset-error">
          {invalidTag ? '预设仅支持文本，请移除草稿引用标签。' : error}
        </p>}
        <div className="preset-actions">
          <button type="button" disabled={busy} onClick={onClose}>取消</button>
          <button type="submit" className="preset-primary" disabled={busy || !valid}>保存</button>
        </div>
      </form>
    </Modal>
  );
}
