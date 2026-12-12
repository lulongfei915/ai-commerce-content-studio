import { useRef, useState } from 'react';

import { apiWrite } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import type { Draft } from './api';
import type { PromptImportContext } from './BatchPromptImportDialog';
import { importError, type PromptRepair } from './batch-prompt-import';
import { PromptImportBindings, type ImportBindings } from './PromptImportBindings';

export function BatchPromptRepairDialog({ group, task, path, trigger, token, beforeWrite, onSaved, onClose }:
  PromptImportContext & { group: PromptRepair; trigger: HTMLElement; onClose: () => void }) {
  const [bindings, setBindings] = useState<ImportBindings>({});
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(false);
  const product = task.products.find((item) => item.id === group.productId);
  const selected = Object.values(bindings).map((material) => material.input);

  async function save() {
    if (writing.current || uploading || !selected.length) return;
    writing.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = await beforeWrite();
      onSaved(await apiWrite<Draft[]>(`${path}/${encodeURIComponent(group.source.id)}/references`, token, {
        bindings: selected,
        items: group.items.map((item) => ({ id: item.id, expected_version: item.id === saved?.id ? saved.version : item.version })),
      }, 'PATCH'));
    } catch (cause) {
      setError(importError(cause));
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return <Modal title="补齐参考图" className="prompt-import-dialog studio-dialog-plain-close"
    busy={busy || uploading} viewport returnFocusTo={trigger} onClose={onClose}>
    <div className="prompt-import-file">
      <div><strong>{group.source.filename}</strong><small>{product?.name} · {product?.sku}</small></div>
    </div>
    <div className="prompt-import-scroll">
      <PromptImportBindings needs={group.needs} taskId={task.id} product={product} token={token} disabled={busy}
        bindings={bindings} onBusy={setUploading} onChange={(number, material) => {
          setBindings((previous) => {
            const next = { ...previous };
            if (material) next[number] = material;
            else delete next[number];
            return next;
          });
          setError('');
        }} />
    </div>
    <footer className="prompt-import-footer work-actions">
      {error && <p role="alert" className="work-error">{error}</p>}
      <button type="button" disabled={busy || uploading} onClick={onClose}>取消</button>
      <button type="button" className="work-primary" disabled={busy || uploading || !selected.length}
        onClick={() => void save()}>{busy ? '正在保存…' : error ? '重试保存参考图' : '保存参考图'}</button>
    </footer>
  </Modal>;
}
