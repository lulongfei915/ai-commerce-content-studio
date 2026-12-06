import { useState } from 'react';
import { FlagOutlined, RetweetOutlined } from '@ant-design/icons';
import { apiWrite } from '../../shared/api/client';
import type { Category } from '../products/api';
import { factLabel } from '../products/specification';
import { purposeLabel, type Task } from '../tasks/api';
import { actionError, type Draft } from './api';

export function BatchItemScope({ draft, task, categories = [], token, path, busy, onBusy, onSaved }: {
  draft: Draft;
  task: Task;
  categories?: Category[];
  token: string;
  path: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: (draft: Draft) => void;
}) {
  const [position, setPosition] = useState('');
  const [error, setError] = useState('');
  const url = `${path}/items/${draft.id}`;
  const product = task.products.find((item) => item.id === draft.product_id);
  const current = task.positions.find((item) => item.id === draft.batch_position_id);
  const facts = Object.entries(product?.facts ?? {}).filter(([, fact]) => fact.value);
  const category = categories.find((item) => item.id === product?.category);
  const alternatives = task.positions.filter(
    (item) => item.id !== current?.id && (item.purpose === 'video') === (draft.purpose === 'video'),
  );
  const target = alternatives.find((item) => item.id === position);
  const scopeChanges = target && (target.product_id !== draft.product_id || target.purpose !== draft.purpose);

  async function change() {
    if (busy || !target) return;
    setError('');
    onBusy(true);
    try {
      onSaved(await apiWrite<Draft>(url, token, {
        expected_version: draft.version, position_id: target.id,
      }, 'PATCH'));
      setPosition('');
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="batch-scope">
      <section className="batch-scope-current" aria-label="当前交付位置">
        <FlagOutlined aria-hidden="true" />
        <div>
          <h4>当前交付位置</h4>
          {product && <strong>{product.name}</strong>}
          <p className="work-muted">{[product?.sku, current?.module || purposeLabel[draft.purpose]].filter(Boolean).join(' · ')}</p>
          {!current && <p className="work-muted">未绑定交付位置</p>}
        </div>
      </section>
      <div className="work-form batch-scope-change" aria-busy={busy || undefined}>
        <label>
          目标交付位置
          <select value={target?.id ?? ''} disabled={busy || !alternatives.length} onChange={(event) => {
            setPosition(event.target.value);
            setError('');
          }}>
            <option value="">{alternatives.length ? '选择其他交付位置' : '暂无其他可选交付位置'}</option>
            {alternatives.map((item) => {
              const candidate = task.products.find((entry) => entry.id === item.product_id);
              return (
                <option key={item.id} value={item.id}>
                  {[candidate?.name, candidate?.sku, item.module || purposeLabel[item.purpose]].filter(Boolean).join(' · ')}
                </option>
              );
            })}
          </select>
        </label>
        {scopeChanges && (draft.references.length > 0 || draft.template_id) && (
          <p className="work-muted">更换商品或用途会清除已选参考素材和模板。</p>
        )}
        {error && <p role="alert" className="work-error">{error}</p>}
        <div className="work-actions">
          <button type="button" className="work-primary" disabled={busy || !target} onClick={() => void change()}>
            <RetweetOutlined aria-hidden="true" /> 更换并核对
          </button>
        </div>
      </div>
      <section className="batch-scope-facts" aria-label="当前商品资料">
        <h4>当前商品资料</h4>
        {facts.length > 0 ? (
          <dl>
            {facts.map(([key, fact]) => (
              <div key={key}>
                <dt>{key === 'color' || key === 'shade' ? '商品颜色' : factLabel(key, category)}</dt>
                <dd>{fact.value}{fact.evidence && <small>{fact.evidence}</small>}</dd>
              </div>
            ))}
          </dl>
        ) : <p className="work-muted">暂无已录入商品资料</p>}
      </section>
    </div>
  );
}
