import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { CheckOutlined, PictureOutlined, PlusOutlined, SearchOutlined } from '@ant-design/icons';
import { apiFetch } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { purposeLabel } from '../tasks/api';
import { draftWrite, actionError, type Draft } from './api';
import { resultPreview, type TaskResult } from './results';
import './company-asset-picker.css';

export function CompanyAssetPicker({
  draft,
  token,
  onSaved,
  children,
  disabled,
  onBusy,
}: {
  draft: Draft;
  token: string;
  onSaved: (draft: Draft) => void;
  children?: ReactNode;
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={disabled} title="公司素材" aria-label="公司素材"
        onClick={() => setOpen(true)}>
        {children ?? '公司素材'}
      </button>
      {open && <CompanyAssetDialog draft={draft} token={token} onSaved={onSaved}
        onBusy={onBusy} onClose={() => setOpen(false)} />}
    </>
  );
}

export function CompanyAssetDialog({
  draft, sku, token, onSaved, onBusy, onClose,
}: {
  draft: Draft;
  sku?: string;
  token: string;
  onSaved: (draft: Draft) => void;
  onBusy?: (busy: boolean) => void;
  onClose: () => void;
}) {
  return <CompanyAssetSelection productId={draft.product_id} excludedCreation={draft.id}
    attached={draft.references.map((ref) => ref.file_id)} sku={sku} onBusy={onBusy} onClose={onClose}
    onSelect={async (item) => {
      onSaved(await draftWrite(draft, token, '/references', {
        kind: 'result',
        source_id: item.version_id,
        source_version: item.version,
        file_version: item.file_version,
        company_library: true,
      }));
    }} />;
}

export function CompanyAssetSelection({ productId, sku, excludedCreation, attached, onSelect, onBusy, onClose }: {
  productId: string;
  sku?: string;
  excludedCreation?: string;
  attached?: string[];
  onSelect: (item: TaskResult) => void | Promise<void>;
  onBusy?: (busy: boolean) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<TaskResult[]>();
  const [query, setQuery] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [writeError, setWriteError] = useState('');
  const [retry, setRetry] = useState(0);
  const [adding, setAdding] = useState<string>();
  useEffect(() => {
    const ctl = new AbortController();
    void apiFetch<TaskResult[]>(
      `/assets?status=approved&product_id=${encodeURIComponent(productId)}`,
      { signal: ctl.signal },
    )
      .then((data) => {
        if (!ctl.signal.aborted) setItems(data);
      })
      .catch(() => {
        if (!ctl.signal.aborted) setLoadError(true);
      });
    return () => ctl.abort();
  }, [productId, retry]);
  const available = items?.filter((item) => item.media === 'image' && item.status === 'approved' &&
    item.referenceable && item.file_version && item.product_id === productId && item.creation_id !== excludedCreation);
  const displaySku = sku ?? available?.find((item) => item.sku)?.sku;
  const name = (item: TaskResult) =>
    /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}(?:\.[^.]+)?$/i.test(item.label)
      ? purposeLabel[item.purpose as keyof typeof purposeLabel] ?? '参考图片' : item.label;
  const filtered = available?.filter((item) =>
    `${name(item)} ${item.task_name ?? ''} ${item.sku}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const added = new Set(attached);

  async function add(item: TaskResult) {
    setAdding(item.version_id);
    setWriteError('');
    onBusy?.(true);
    try {
      await onSelect(item);
      onClose();
    } catch (cause) {
      setWriteError(actionError(cause));
    } finally {
      setAdding(undefined);
      onBusy?.(false);
    }
  }

  return (
    <Modal title="引用公司素材" className="company-asset-dialog" busy={Boolean(adding)} onClose={onClose} viewport>
      <div className="company-asset-toolbar">
        {displaySku && <span className="company-asset-scope">当前 SKU <strong>{displaySku}</strong></span>}
        <label className="company-asset-search">
          <SearchOutlined aria-hidden="true" />
          <input type="search" aria-label="搜索素材或来源任务" placeholder="搜索素材或来源任务"
            data-initial-focus value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>
      {writeError && <p className="company-asset-feedback" role="alert">{writeError}</p>}
      <div className="company-asset-results" aria-busy={!items && !loadError}>
        {loadError ? (
          <div className="company-asset-empty" role="alert">
            <p>公司素材加载失败</p>
            <button type="button" onClick={() => { setLoadError(false); setRetry((value) => value + 1); }}>重试</button>
          </div>
        ) : !available ? <p className="company-asset-empty" role="status">正在加载公司素材…</p>
          : !available.length ? <p className="company-asset-empty" role="status">当前 SKU 暂无可引用的已批准图片</p>
          : !filtered?.length ? <p className="company-asset-empty" role="status">没有匹配的素材</p>
          : (
            <ul className="company-asset-grid" aria-label="可引用图片">
              {filtered.map((item) => (
                <li key={item.version_id} className="company-asset-item">
                  <div className="company-asset-preview">
                    <PictureOutlined aria-hidden="true" />
                    {item.previewable && item.file_version && (
                      <img src={resultPreview(item.task_id, item.version_id, item.file_version, item.version)}
                        alt={name(item)} loading="lazy"
                        onError={(event) => { event.currentTarget.hidden = true; }} />
                    )}
                  </div>
                  <div className="company-asset-copy">
                    <div><strong title={name(item)}>{name(item)}</strong><small>V{item.version}</small></div>
                    <span title={item.task_name ?? undefined}>{item.task_name || '未命名任务'}</span>
                  </div>
                  <button type="button" disabled={Boolean(adding) || (item.file_id != null && added.has(item.file_id))}
                    onClick={() => void add(item)}>
                    {item.file_id != null && added.has(item.file_id)
                      ? <><CheckOutlined aria-hidden="true" /> 已添加</>
                      : adding === item.version_id ? '添加中…' : <><PlusOutlined aria-hidden="true" /> 添加参考</>}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </Modal>
  );
}
