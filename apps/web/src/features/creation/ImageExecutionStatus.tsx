import { useState } from 'react';
import { createPortal } from 'react-dom';
import { actionError } from './api';
import { canRetryExecution, executionStatus, type ImageExecution } from './useImageExecution';

export function ImageExecutionStatus({
  execution,
  disabled,
  compact,
  syncIssue,
  hideOutputStatus = false,
}: {
  execution: ImageExecution;
  disabled: boolean;
  compact?: { actions: HTMLElement | null };
  syncIssue?: boolean;
  hideOutputStatus?: boolean;
}) {
  const { job, update } = execution;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canCancel = job?.outputs.some((output) => output.status === 'queued');
  const outputs = job?.outputs.filter((output) => !compact ||
    ['save_failed', 'generation_failed', 'unknown', 'result_unavailable', 'failed'].includes(output.status));
  const cancel = canCancel && job && (
    <button type="button" disabled={disabled || busy}
      onClick={() => void run(`/executions/${job.id}/cancel`)}>取消排队</button>
  );

  async function run(path: string) {
    setBusy(true);
    setError('');
    try {
      await update(path);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  const details = !!outputs?.length && job && (
    <>
      <ul aria-live="polite">
        {outputs.map((output) => (
          <li key={output.id}>
            {!hideOutputStatus && <span className="image-output-status" data-status={output.status}>
              {job.media === 'video' ? '视频' : '图片'} {job.outputs.indexOf(output) + 1} ·{' '}
              {executionStatus(job.media, output)}
            </span>}
            {canRetryExecution(job.media, output) && (
              <button
                type="button"
                disabled={disabled || busy}
                onClick={() => void run(`/outputs/${output.id}/retry`)}
              >
                {job.media === 'video' && output.status === 'save_failed' ? '重试保存' : '重试该步骤'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
  return (
    <div className={compact ? 'composer-execution' : 'image-execution'}>
      {compact && job && job.outputs.length > 1 && outputs?.length ? (
        <details><summary>{outputs.length} 条视频需要处理</summary>{details}</details>
      ) : details}
      {compact ? compact.actions && cancel && createPortal(cancel, compact.actions) : cancel}
      {syncIssue && <p role="status">状态同步异常，连接恢复后将继续查询原任务。</p>}
      {job?.media === 'video' && <VideoExecutionDetails job={job} />}
      {error && (
        <p className="work-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function VideoExecutionDetails({ job }: { job: NonNullable<ImageExecution['job']> }) {
  const [copied, setCopied] = useState(false);
  const latest = job.outputs.map((output) => output.updated_at ?? '').sort().at(-1);
  return <>
    {latest && <small className="work-muted">最近更新 <time dateTime={latest}>
      {new Date(latest).toLocaleString('zh-CN')}
    </time></small>}
    <details>
      <summary>执行详情</summary>
      <code>{job.id}</code>{' '}
      <button type="button" onClick={() => {
        void navigator.clipboard.writeText(job.id).then(() => setCopied(true), () => setCopied(false));
      }}>{copied ? '已复制' : '复制执行编号'}</button>
    </details>
  </>;
}
