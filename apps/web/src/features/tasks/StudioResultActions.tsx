import { useEffect, useRef, type RefObject } from 'react';
import { CloseOutlined, DownloadOutlined, LoadingOutlined, SplitCellsOutlined } from '@ant-design/icons';
import type { useBatchDownload } from './StudioBatchDownload';
import './studio-result-actions.css';

type Batch = ReturnType<typeof useBatchDownload>;
// The gallery and dialog share the same selection order.
// eslint-disable-next-line react-refresh/only-export-components
export const comparisonSlots = ['A', 'B'] as const;

export function StudioResultActions({
  canCompare, comparing, compared, showDownload, batch,
  onCompare, onDownload, onCancel, compareButton, downloadButton,
}: {
  canCompare: boolean;
  comparing: boolean;
  compared: number;
  showDownload: boolean;
  batch: Batch;
  onCompare: () => void;
  onDownload: () => void;
  onCancel: () => void;
  compareButton: RefObject<HTMLButtonElement>;
  downloadButton: RefObject<HTMLButtonElement>;
}) {
  const cancelButton = useRef<HTMLButtonElement>(null);
  const selecting = comparing || batch.active;
  useEffect(() => {
    if (selecting) cancelButton.current?.focus({ preventScroll: true });
  }, [selecting]);

  const cancelLabel = comparing ? '取消对比' : '取消选择';
  const downloadLabel = batch.busy ? '打包中' : batch.count ? `下载已选（${batch.count}）` : '下载已选';
  return (
    <div className="studio-mode-actions" role="group" aria-label="结果操作">
      {comparing && (
        <span className="studio-compare-slots" role="status" aria-label={`已选 ${compared}/2`}>
          {comparisonSlots.map((slot, index) => (
            <span key={slot} className="studio-compare-slot" data-filled={index < compared} aria-hidden="true">{slot}</span>
          ))}
        </span>
      )}
      {batch.active && (
        <button type="button" className="studio-select-all" onClick={batch.toggleAll}
          disabled={batch.busy || !batch.eligibleCount}>
          {batch.eligibleCount > 0 && batch.count === batch.eligibleCount ? '清空' : '全选'}
        </button>
      )}
      {selecting && (
        <button ref={cancelButton} type="button" className="studio-selection-cancel" onClick={onCancel}
          aria-label={cancelLabel} title={cancelLabel}>
          <CloseOutlined aria-hidden="true" />
        </button>
      )}
      {showDownload && !comparing && (
        <button ref={downloadButton} type="button"
          className={`studio-download-action${batch.active ? ' work-primary' : ''}`}
          aria-busy={batch.busy || undefined}
          disabled={batch.active ? !batch.count || batch.busy : !batch.eligibleCount}
          onClick={onDownload}>
          {batch.busy ? <LoadingOutlined aria-hidden="true" /> : <DownloadOutlined aria-hidden="true" />}
          {downloadLabel}
        </button>
      )}
      {!batch.active && (
        <button ref={compareButton} type="button"
          className={`studio-compare-action${comparing ? ' work-primary' : ''}`}
          aria-haspopup={comparing ? 'dialog' : undefined}
          disabled={!canCompare || (comparing && compared !== 2)}
          onClick={(event) => {
            if (comparing) event.currentTarget.focus({ preventScroll: true });
            onCompare();
          }}>
          <SplitCellsOutlined aria-hidden="true" />
          并排对比
        </button>
      )}
    </div>
  );
}
