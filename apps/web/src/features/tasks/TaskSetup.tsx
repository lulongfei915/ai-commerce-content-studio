import { useId, useRef, useState } from 'react';
import { ArrowRightOutlined } from '@ant-design/icons';

import { ProductEditor } from '../products/ProductEditor';
import { ProductPicker } from '../products/ProductPicker';
import type { Category, Product } from '../products/api';
import { ApiError } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { addTaskProducts, createTask, purposeLabel, purposes } from './api';
import type { Purpose, Task } from './api';
import type { CreationEntry } from './entryPreference';
import { creationEntries, creationModes } from './navigation';
import './task-setup.css';

type Props = {
  initial?: Product;
  initialEntry?: CreationEntry;
  task?: Task;
  categories: Category[];
  token: string;
  onClose: () => void;
  onSave: (task: Task, entry: CreationEntry) => void;
};

export function TaskSetup({
  initial, initialEntry = 'quick', task, categories, token, onClose, onSave,
}: Props) {
  const [selected, setSelected] = useState<Product[]>(initial ? [initial] : []);
  const [productView, setProductView] = useState({ selectedOnly: false, part: 0 });
  const [contents, setContents] = useState<Purpose[]>(task ? [] : ['main']);
  const [entry, setEntry] = useState<CreationEntry>(initialEntry);
  const [adding, setAdding] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const productHeading = useId();
  const productOptions = useId();
  const summaryId = useId();
  const contentsHeading = useId();
  const entryHeading = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const title = task ? '添加商品到本次制作' : '新建制作';
  const missing = !selected.length ? '请先选择商品'
    : !task && !contents.length ? '请选择制作内容' : '';
  const visibleMissing = task ? '' : missing;

  async function submit() {
    if (busy || missing) return;
    setBusy(true);
    setError('');
    try {
      const product_ids = selected.map((product) => product.id);
      const result = task
        ? await addTaskProducts(task, product_ids, token)
        : await createTask({ product_ids, contents }, token);
      onSave(result, entry);
    } catch (cause) {
      setError(
        cause instanceof ApiError && cause.status === 409
          ? '任务资料已变化，请关闭后刷新任务再试。'
          : '操作未完成，请检查商品和内容后重试。',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Modal title={title} onClose={onClose} busy={busy}
        className="task-setup-dialog studio-dialog-plain-close">
        <div className="task-setup">
          <div className="task-setup-body" ref={bodyRef}>
            <fieldset
              className="task-setup-section task-setup-products"
              aria-label={task ? '选择要加入的商品' : undefined}
              aria-labelledby={task ? undefined : productHeading}
              disabled={busy}
            >
              {!task && <h3 id={productHeading}>选择商品</h3>}
              <ProductPicker
                categories={categories}
                initialId={initial?.id}
                optionsId={productOptions}
                selected={selected}
                onChange={setSelected}
                view={productView}
                onViewChange={setProductView}
                excluded={task?.products.map((product) => product.id)}
                revision={revision}
                limit={50 - (task?.products.length ?? 0)}
                onCreate={categories.length > 0 ? () => setAdding(true) : undefined}
              />
            </fieldset>
            {!task && (
              <div className="task-setup-config">
                <fieldset className="task-setup-section" aria-labelledby={contentsHeading} disabled={busy}>
                  <h3 id={contentsHeading}>
                    制作内容 <small>可多选</small>
                  </h3>
                  <div className="task-setup-purposes">
                    {purposes.map((purpose) => (
                      <label key={purpose}>
                        <input
                          type="checkbox"
                          checked={contents.includes(purpose)}
                          onChange={() =>
                            setContents((current) =>
                              current.includes(purpose)
                                ? current.filter((item) => item !== purpose)
                                : [...current, purpose],
                            )
                          }
                        />
                        <span>{purpose === 'main' ? '商品主图' : purposeLabel[purpose]}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <fieldset className="task-setup-section" aria-labelledby={entryHeading} disabled={busy}>
                  <h3 id={entryHeading}>制作方式</h3>
                  <div className="task-setup-purposes task-setup-modes">
                    {creationEntries.map((mode) => {
                      const { label, detail } = creationModes[mode];
                      return (
                        <label key={mode}>
                          <input type="radio" name={entryHeading} value={mode} checked={mode === entry}
                            aria-label={label} aria-describedby={`${entryHeading}-${mode}`}
                            onChange={() => setEntry(mode)} />
                          <span>
                            <strong>{label}</strong>
                            <small id={`${entryHeading}-${mode}`}>{detail}</small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </div>
            )}
          </div>
          <footer className="task-setup-footer" role="group" aria-label="制作操作">
            {error && <p role="alert" className="task-setup-error work-error">{error}</p>}
            <div className="task-setup-summary">
              {(selected.length > 0 || productView.selectedOnly) && (
                <button type="button" className="task-product-selected"
                  disabled={busy}
                  aria-pressed={productView.selectedOnly} aria-controls={productOptions}
                  title={productView.selectedOnly ? '返回商品列表' : '查看已选商品'}
                  onClick={() => {
                    setProductView({ selectedOnly: !productView.selectedOnly, part: 0 });
                    if (bodyRef.current) bodyRef.current.scrollTop = 0;
                  }}>
                  已选 {selected.length} 件
                </button>
              )}
              <span id={summaryId} role="status">
                {visibleMissing || (!task && `${contents.length} 类内容`)}
              </span>
            </div>
            <div className="task-setup-actions">
              <button type="button" disabled={busy} onClick={onClose}>取消</button>
              <button
                type="button"
                className="work-primary"
                disabled={busy || Boolean(missing)}
                aria-describedby={visibleMissing ? summaryId : undefined}
                onClick={() => { void submit(); }}
              >
                {busy ? '保存中…' : task ? '确认添加' : `进入${creationModes[entry].label}`}
                <ArrowRightOutlined aria-hidden="true" />
              </button>
            </div>
          </footer>
        </div>
      </Modal>
      {adding && (
        <ProductEditor
          inSetup
          categories={categories}
          token={token}
          onClose={() => setAdding(false)}
          onSave={(product) => {
            setSelected((current) => [...current, product]);
            setProductView({ selectedOnly: true, part: -1 });
            setRevision((current) => current + 1);
            setAdding(false);
          }}
        />
      )}
    </>
  );
}
