import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { ImageExecutionStatus } from '../creation/ImageExecutionStatus';
import { activeImageStatuses, executionStatus } from '../creation/useImageExecution';
import type { FlowNode } from './graph';

export function CanvasVideoResults({ data, metadata, results }: {
  data: FlowNode['data'];
  metadata: string;
  results: {
    result?: NonNullable<FlowNode['data']['videoResults']>[number];
    index: number;
    count: number;
    change: (offset: number) => void;
  };
}) {
  const { result, index, count, change } = results;
  const job = data.imageJob;
  const update = data.updateImageJob;
  const output = result ? job?.outputs.find(({ id }) => id === result.node.source_id)
    : job?.outputs.find((item) => activeImageStatuses.has(item.status)) ?? job?.outputs[0];
  const stage = output ?? result?.node ?? data;
  const selectedJob = job && output ? { ...job, outputs: [output] } : undefined;
  return <>
    <div className="canvas-video-results nodrag nopan nowheel"
      onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      {count > 1 && <div className="canvas-video-version">
        <button type="button" title="上一条" aria-label="上一条视频" onClick={() => change(-1)}><LeftOutlined /></button>
        <span aria-live="polite">{index + 1}/{count}</span>
        <button type="button" title="下一条" aria-label="下一条视频" onClick={() => change(1)}><RightOutlined /></button>
      </div>}
      {(selectedJob || data.syncIssue) && <ImageExecutionStatus
        compact={{ actions: null }} syncIssue={data.syncIssue} disabled={!update} hideOutputStatus
        execution={{ job: selectedJob, jobs: {}, inProgress: false, loadingHistory: false,
          submit: async () => {}, update: (path) => update?.(path, data.source_id) ?? Promise.resolve() }}
      />}
    </div>
    <div className="canvas-node-meta">
      <span>{metadata}</span>
      <span role="status">{executionStatus('video', { ...stage, error: null })}</span>
    </div>
  </>;
}
