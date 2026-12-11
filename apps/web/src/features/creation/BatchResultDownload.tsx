import { CheckCircleFilled, DownloadOutlined, LoadingOutlined } from '@ant-design/icons';

import { useBatchDownload } from '../tasks/StudioBatchDownload';
import type { TaskResult } from './results';
import type { BatchMedia } from './BatchTabs';

export function BatchResultDownload({ taskId, token, media, results, disabled }: {
  taskId: string;
  token: string;
  media: BatchMedia;
  results: TaskResult[];
  disabled: boolean;
}) {
  const unit = media === 'image' ? '张' : '条';
  const choices = results.flatMap((result) => {
    if (!result.downloadable || result.media !== media || !result.file_version) return [];
    return [{
      version_id: result.version_id, file_version: result.file_version, source_version: result.version,
      name: result.label,
    }];
  });
  const batch = useBatchDownload(choices, taskId, token, media, media, 'archive');

  return <>
    <button type="button" className="batch-download-action"
      aria-busy={batch.busy || undefined}
      disabled={disabled || batch.busy || !batch.count} onClick={() => void batch.download()}>
      {batch.busy ? <LoadingOutlined aria-hidden="true" /> : <DownloadOutlined aria-hidden="true" />}
      {batch.busy ? ' 正在打包…' : ` 批量下载${batch.count ? ` · ${batch.count} ${unit}` : ''}`}
    </button>
    {batch.feedback && <div className="studio-result-notices batch-download-notices">
      <div className={`studio-result-notice${batch.feedback.error ? ' studio-result-notice-error' : ''}`}>
        {!batch.feedback.error && <CheckCircleFilled className="studio-result-notice-icon" aria-hidden="true" />}
        <span role={batch.feedback.error ? 'alert' : 'status'}>{batch.feedback.message}</span>
        <button type="button" aria-label="关闭下载提示" onClick={batch.dismissFeedback}>关闭</button>
      </div>
    </div>}
  </>;
}
