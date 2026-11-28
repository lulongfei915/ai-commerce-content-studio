import { AimOutlined, ArrowLeftOutlined, CloseOutlined } from '@ant-design/icons';
import { useLayoutEffect, useRef } from 'react';
import { CompanyAssetPicker } from '../creation/CompanyAssetPicker';
import { usageLabel, type Draft, type ReferenceUsage } from '../creation/api';
import type { CanvasNode } from './api';
import { allowedUsages } from './graph';

export function CanvasReferenceMode({
  draft, token, source, busy, error, hasCandidates, onReturn, onAdd, onSaved, onBusy,
}: {
  draft: Draft;
  token: string;
  source?: CanvasNode;
  busy: boolean;
  error: string;
  hasCandidates: boolean;
  onReturn: () => void;
  onAdd: (usage: ReferenceUsage) => void;
  onSaved: (draft: Draft) => void;
  onBusy: (busy: boolean) => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  const usages = source ? allowedUsages(source, draft) : [];
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="canvas-reference-mode" role="group" aria-label="画布参考">
      <div className="canvas-reference-mode-bar">
        <div className="canvas-reference-mode-label" role="status">
          <AimOutlined aria-hidden="true" />
          {busy ? '正在添加参考…' : hasCandidates ? '从画布选择参考素材' : '没有可新增的画布素材'}
        </div>
        <div className="canvas-reference-mode-actions">
          <CompanyAssetPicker draft={draft} token={token} onSaved={onSaved} onBusy={onBusy} disabled={busy} />
          <button ref={back} type="button" onClick={onReturn} disabled={busy}>
            <ArrowLeftOutlined aria-hidden="true" /> 返回节点
          </button>
          <button type="button" onClick={onReturn} disabled={busy} aria-label="退出画布参考" title="退出画布参考">
            <CloseOutlined aria-hidden="true" />
          </button>
        </div>
      </div>
      {source && (
        <form key={source.id} className="canvas-reference-usage" onSubmit={(event) => {
          event.preventDefault();
          const usage = new FormData(event.currentTarget).get('usage') as ReferenceUsage;
          if (!busy && usages.some((item) => item === usage)) onAdd(usage);
        }}>
          <label>
            引用用途
            <select name="usage" disabled={busy}>
              {usages.map((usage) => <option key={usage} value={usage}>{usageLabel[usage]}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy}>添加参考</button>
        </form>
      )}
      {error && <p role="alert" className="canvas-reference-error">{error}</p>}
    </div>
  );
}
