import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { ImageExecutionStatus } from '../creation/ImageExecutionStatus';
import type { ImageExecution } from '../creation/useImageExecution';
import type { FlowNode } from './graph';

export function CanvasVideoResults({ data, output, results }: {
  data: FlowNode['data'];
  output?: NonNullable<ImageExecution['job']>['outputs'][number];
  results: {
    result?: NonNullable<FlowNode['data']['videoResults']>[number];
    index: number;
    count: number;
    change: (offset: number) => void;
  };
}) {
  const { index, count, change } = results;
  const job = data.imageJob;
  const update = data.updateImageJob;
  const selectedJob = job && output ? { ...job, outputs: [output] } : undefined;
  return (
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
  );
}
