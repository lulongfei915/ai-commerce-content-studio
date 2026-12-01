import { useState } from 'react';
import { ExclamationCircleOutlined, PictureOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { actionError } from '../creation/api';
import {
  activeImageStatuses,
  archivedImageStatuses,
  canRetryExecution,
  executionStatus,
  type ImageExecution,
} from '../creation/useImageExecution';

type Job = NonNullable<ImageExecution['job']>;
type Output = Job['outputs'][number];
type Progress = Pick<Output, 'status' | 'error' | 'result_size'> & {
  executionId: string;
  canCancel: boolean;
  canRetry: boolean;
};

export type ImageSlot = {
  id: string;
  index: number;
  media: 'image' | 'video';
  work?: { owner: string; job: Job; output: Output };
  progress?: Progress;
  submitter?: string | null;
};

export function StudioImagePlaceholder({
  slot,
  disabled,
  update,
}: {
  slot: ImageSlot;
  disabled: boolean;
  update?: ImageExecution['update'];
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const work = slot.work;
  const output = work?.output ?? slot.progress;
  const archived = output && archivedImageStatuses.has(output.status);
  const loading = !output || archived || activeImageStatuses.has(output.status);
  const isVideo = slot.media === 'video';
  const MediaIcon = isVideo ? VideoCameraOutlined : PictureOutlined;
  const mediaLabel = isVideo ? '视频' : '图片';
  const retryable = slot.progress?.canRetry ?? (work && canRetryExecution(slot.media, work.output));
  const canCancel = slot.progress?.canCancel
    ?? (work && work.job.outputs.find((item) => item.status === 'queued')?.id === slot.id);
  const executionId = slot.progress?.executionId ?? work?.job.id;
  const label = !output
    ? '提交中'
    : archived
      ? `载入${mediaLabel}中`
      : executionStatus(slot.media, output);

  async function run(path: string) {
    if (!update) return;
    setBusy(true);
    setError('');
    try {
      await update(path, work?.owner);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="studio-art studio-art-placeholder" data-loading={loading} aria-hidden="true">
        <MediaIcon />
      </div>
      <span className="studio-type">
        <MediaIcon /> {mediaLabel}
      </span>
      <footer>
        <b>{mediaLabel} {slot.index + 1}</b>
        {slot.submitter && <small className="studio-result-submitter" title={slot.submitter}>{slot.submitter}</small>}
        <div>
          <span role="status" data-failed={!loading && output?.status !== 'cancelled'}>
            {label}
          </span>
          {canCancel && executionId && (
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => void run(`/executions/${executionId}/cancel`)}
            >
              取消排队
            </button>
          )}
          {retryable && (
            <button
              type="button"
              disabled={disabled || busy}
              onClick={() => void run(`/outputs/${slot.id}/retry`)}
            >
              重试该步骤
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="work-error">
            <ExclamationCircleOutlined aria-hidden="true" /> {error}
          </p>
        )}
      </footer>
    </>
  );
}
