import { useState } from 'react';
import { actionError } from '../creation/api';
import {
  activeImageStatuses, canRetryExecution, executionStatus,
} from '../creation/useImageExecution';
import type { FlowNode } from './graph';
import { statusLabel } from './status';

type ImageData = FlowNode['data'];

export function CanvasImageActivity({ data }: { data: ImageData }) {
  const { imageJob: job, updateImageJob: update, status, source_id: owner } = data;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const outputs = job?.outputs ?? [];
  const active = job
    ? outputs.some((output) => activeImageStatuses.has(output.status))
    : activeImageStatuses.has(status);
  const cancel = job && outputs.some((output) => output.status === 'queued')
    ? `/executions/${job.id}/cancel`
    : undefined;
  const failed = outputs.find((output) => canRetryExecution('image', output)) ??
    outputs.find((output) =>
      ['unknown', 'generation_failed', 'result_unavailable', 'save_failed', 'failed'].includes(output.status),
    );
  const retry = failed && canRetryExecution('image', failed) ? `/outputs/${failed.id}/retry` : undefined;
  const cancelled = outputs.length > 0 && outputs.every((output) => output.status === 'cancelled');
  const label = active ? '生成中' : failed ? executionStatus('image', failed) :
    cancelled ? statusLabel.cancelled : '';
  const action = cancel ?? (!active ? retry : undefined);
  const activeBeyondQueue = outputs.some((output) =>
    output.status !== 'queued' && activeImageStatuses.has(output.status),
  );
  const actionLabel = cancel ? (activeBeyondQueue ? '取消未开始项' : '取消任务') : '重试该步骤';

  async function run(path: string) {
    if (!update || pending) return;
    setPending(true);
    setError('');
    try {
      await update(path, owner);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setPending(false);
    }
  }

  if (!label && !error) return null;
  return (
    <div className="canvas-image-activity" data-running={active || undefined}>
      {label && <span className="canvas-image-activity-label" role="status">{label}</span>}
      {active && <span className="canvas-image-activity-track" aria-hidden="true" />}
      {action && update && (
        <button
          type="button"
          className="nodrag nopan"
          disabled={pending}
          onDoubleClick={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            void run(action);
          }}
        >
          {actionLabel}
        </button>
      )}
      {error && <span className="canvas-image-activity-error" role="alert" title={error}>{error}</span>}
    </div>
  );
}
