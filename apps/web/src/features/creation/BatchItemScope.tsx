import { useState } from 'react';
import { RetweetOutlined } from '@ant-design/icons';
import { apiWrite } from '../../shared/api/client';
import { purposeLabel, type Task } from '../tasks/api';
import { actionError, type Draft } from './api';

export function BatchItemScope({ draft, task, token, path, busy, onBusy, onSaved }: {
  draft: Draft;
  task: Task;
  token: string;
  path: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onSaved: (draft: Draft) => void;
}) {
  const [position, setPosition] = useState('');
  const [error, setError] = useState('');
  const url = `${path}/items/${draft.id}`;
  const positions = task.positions.filter(
    (item) => (item.purpose === 'video') === (draft.purpose === 'video'),
  );
  async function change() {
    if (busy || !position) return;
    setError('');
    onBusy(true);
    try {
      onSaved(await apiWrite<Draft>(url, token, {
        expected_version: draft.version, position_id: position,
      }, 'PATCH'));
      setPosition('');
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="work-form">
        <label>
          目标交付位置
          <select value={position} disabled={busy} onChange={(e) => setPosition(e.target.value)}>
            <option value="">请选择</option>
            {positions.map((item) => (
              <option key={item.id} value={item.id}>
                    {task.products.find((product) => product.id === item.product_id)?.sku} ·{' '}
                {item.module || purposeLabel[item.purpose]}
              </option>
            ))}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="work-actions">
          <button disabled={busy || !position} onClick={() => void change()}>
            <RetweetOutlined /> 更换并核对
          </button>
        </div>
        <dl className="batch-facts">
          {Object.entries(task.products.find((item) => item.id === draft.product_id)?.facts ?? {})
            .filter(([, fact]) => fact?.value).map(([key, fact]) => (
              <div key={key}><dt>{String(fact?.value)}</dt><dd>{fact?.evidence}</dd></div>
            ))}
        </dl>
    </div>
  );
}
