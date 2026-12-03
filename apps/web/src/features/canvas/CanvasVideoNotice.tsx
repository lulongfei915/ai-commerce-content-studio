import { CloseOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import { activeImageStatuses, executionStatus, type ImageExecution } from '../creation/useImageExecution';

const failureStatuses = new Set(['save_failed', 'generation_failed', 'result_unavailable', 'unknown', 'failed']);
const copyrightError = 'video_output_copyright_restricted';

type Notice = { title: string; body?: string };

export function CanvasVideoNotice({ jobs }: { jobs: ImageExecution['jobs'] }) {
  const previousJobs = useRef<ImageExecution['jobs']>({});
  const [notice, setNotice] = useState<Notice>();

  useEffect(() => {
    const previous = previousJobs.current;
    previousJobs.current = jobs;
    for (const [owner, job] of Object.entries(jobs)) {
      const prior = previous[owner];
      if (job.media !== 'video' || prior?.id !== job.id) continue;
      const failed = job.outputs.filter((output) => failureStatuses.has(output.status) &&
        prior.outputs.some((item) => item.id === output.id && activeImageStatuses.has(item.status)));
      if (!failed.length) continue;
      if (failed.length > 1) {
        setNotice({ title: `${failed.length} 条视频需要处理`, body: '右键点击节点，在「视频详情」中查看原因。' });
        continue;
      }
      const [output] = failed;
      const status = executionStatus('video', { ...output, error: null });
      const reason = executionStatus('video', output);
      setNotice({
        title: output.error === copyrightError ? '视频生成失败 · 版权限制' : `视频${status}`,
        body: output.error === copyrightError ? '调整提示词或换用有授权的素材后，重新生成。'
          : reason !== status ? reason : undefined,
      });
    }
  }, [jobs]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(undefined), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!notice) return null;
  return (
    <div className="canvas-video-notice">
      <ExclamationCircleOutlined className="canvas-video-notice-icon" aria-hidden="true" />
      <div className="canvas-video-notice-text" role="alert">
        <strong>{notice.title}</strong>
        {notice.body && <p>{notice.body}</p>}
      </div>
      <button type="button" aria-label="关闭提示" title="关闭提示" onClick={() => setNotice(undefined)}>
        <CloseOutlined aria-hidden="true" />
      </button>
    </div>
  );
}
