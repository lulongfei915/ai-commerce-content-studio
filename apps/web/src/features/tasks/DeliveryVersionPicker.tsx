import { useState } from 'react';
import { ApiError, apiWrite } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { actionError } from '../creation/api';
import type { TaskResult } from '../creation/results';
import type { Task } from './api';
import type { Adoption } from './DeliveryChecklist';
import { assetSpec, positionLabel } from './delivery-labels';
import { DeliveryMedia } from './DeliveryMedia';
import './delivery-dialogs.css';

export function DeliveryVersionPicker({
  position, productName, candidates, selectedId, token, refreshing, canAdopt, onClose, onRefresh, onSaved,
  onSelect,
}: {
  position: Task['positions'][number];
  productName?: string;
  candidates: TaskResult[];
  selectedId?: string;
  token: string;
  refreshing: boolean;
  canAdopt: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onSaved?: (adoption: Adoption, message: string) => void;
  onSelect?: (id: string) => void;
}) {
  const [choice, setChoice] = useState(selectedId ?? '');
  const [invalid, setInvalid] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const available = candidates.filter((item) => !invalid.includes(item.version_id));
  const canSave = canAdopt && !busy && !refreshing && choice !== selectedId
    && available.some((item) => item.version_id === choice);
  const title = [productName, positionLabel(position)].filter(Boolean).join(' · ');

  async function save() {
    if (!canSave) return;
    if (onSelect) {
      onSelect(choice);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const adoption = await apiWrite<Adoption>(
        `/delivery-positions/${position.id}/adoption`, token,
        { version_id: choice, expected_version_id: selectedId ?? null }, 'PUT',
      );
      onSaved?.(adoption, selectedId ? '交付版本已更换' : '已采用为交付版本');
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        if (cause.code === 'delivery_version_changed') {
          setChoice('');
          setError(actionError(cause));
          onRefresh();
          return;
        }
        setInvalid((previous) => [...previous, choice]);
        setChoice('');
        setError(cause.code === 'version_already_adopted'
          ? '该版本已被其他交付位置采用，请重新选择。'
          : '该版本已无法交付，请重新选择。');
        onRefresh();
      } else {
        setError(actionError(cause));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={onSelect ? '选择送审版本' : '选择交付版本'} className="delivery-dialog delivery-version-dialog" busy={busy} onClose={onClose}>
      <form className="delivery-dialog-form" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <div className="delivery-dialog-scroll">
          <fieldset className="delivery-version-options" disabled={busy || refreshing}>
            <legend>{title}</legend>
            <div className="delivery-version-grid" data-count={Math.min(available.length, 3)}>
              {available.map((item, index) => {
                const current = item.version_id === selectedId;
                return (
                  <label className="delivery-version-option" key={item.version_id} data-selected={item.version_id === choice}>
                    <span className="delivery-version-image"><DeliveryMedia item={item} /></span>
                    <span className="delivery-version-choice">
                      <input type="radio" name="delivery-version" checked={item.version_id === choice}
                        aria-label={`候选 ${index + 1} · V${item.version}${current ? (onSelect ? ' · 已选' : ' · 当前交付') : ''}`}
                        data-initial-focus={(current || (!selectedId && index === 0)) ? '' : undefined}
                        onChange={() => { setChoice(item.version_id); setError(''); }} />
                      <strong>V{item.version}</strong>
                      {current && <span className="delivery-badge" data-state="ready">{onSelect ? '已选' : '当前交付'}</span>}
                    </span>
                    {assetSpec(item) && <small>{assetSpec(item)}</small>}
                    <small className="delivery-version-filename" title={item.label}>{item.label}</small>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {refreshing && <p className="work-muted" role="status">正在更新可选版本…</p>}
          {!refreshing && !available.some((item) => item.version_id !== selectedId) && (
            <p className="work-muted" role="status">{selectedId ? '暂无其他可选版本' : '暂无可选版本'}</p>
          )}
        </div>
        <footer className="delivery-dialog-footer">
          {error && <p role="alert" className="work-error">{error}</p>}
          <div className="delivery-footer-actions">
            <button type="button" disabled={busy} onClick={onClose}>取消</button>
            <button className="work-primary" type="submit" disabled={!canSave}>
              {onSelect ? '确认选版' : busy ? '正在保存…' : selectedId ? '确认更换' : '采用此版本'}
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}
