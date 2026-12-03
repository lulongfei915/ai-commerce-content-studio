import { DeleteOutlined, ExpandOutlined, LeftOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { ImageExecutionStatus } from '../creation/ImageExecutionStatus';
import { activeImageStatuses, executionStatus } from '../creation/useImageExecution';
import type { FlowNode } from './graph';

export function CanvasVideoResults({ data }: { data: FlowNode['data'] }) {
  const [selection, setSelection] = useState<{ id: string; newest: string }>();
  const all = data.videoResults ?? [];
  const newest = all[0]?.node.id;
  const selected = selection?.newest === newest && all.findIndex(({ node }) => node.id === selection?.id);
  const index = typeof selected === 'number' && selected >= 0 ? selected : 0;
  const result = all[index];
  const job = data.imageJob;
  const update = data.updateImageJob;
  const output = result ? job?.outputs.find(({ id }) => id === result.node.source_id)
    : job?.outputs.find((item) => activeImageStatuses.has(item.status));
  const stage = output ?? result?.node ?? data;
  const actions = data.videoActions;
  const selectedJob = job && output ? { ...job, outputs: [output] } : undefined;
  function change(offset: number) {
    const next = all[(index + offset + all.length) % all.length];
    if (next && newest) setSelection({ id: next.node.id, newest });
  }
  if (!result && !job && !data.syncIssue && !activeImageStatuses.has(data.status)) return null;
  const details = result && actions?.preview;
  const place = result?.node.referenceable && actions?.place;
  const hide = result && actions?.canHide?.(result.node) && actions.hide;
  return (
    <div className="canvas-video-results nodrag nopan nowheel"
      onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      {result?.preview && details && <video key={result.preview} src={result.preview}
        controls playsInline preload="none" aria-label="生成视频" />}
      <div className="canvas-video-version">
        {all.length > 1 && <button type="button" title="上一条" aria-label="上一条视频" onClick={() => change(-1)}><LeftOutlined /></button>}
        <span className="image-output-status" data-status={stage.status} role="status">
          {all.length > 1 ? `${index + 1}/${all.length} · ` : ''}
          {executionStatus('video', { ...stage, error: output?.error ?? null })}
        </span>
        {all.length > 1 && <button type="button" title="下一条" aria-label="下一条视频" onClick={() => change(1)}><RightOutlined /></button>}
      </div>
      {result && (details || place || hide) && <div className="canvas-video-version">
        {details && <button type="button" title="视频详情" aria-label="视频详情" onClick={() => details(result.node)}><ExpandOutlined /></button>}
        {place && <button type="button" title="放到画布" aria-label="放到画布" onClick={() => place(result.node)}><PlusOutlined /></button>}
        {hide && <button type="button" title="从画布隐藏" aria-label="从画布隐藏" onClick={() => hide(result.node)}><DeleteOutlined /></button>}
      </div>}
      {(selectedJob || data.syncIssue) && <ImageExecutionStatus
        compact={{ actions: null }} syncIssue={data.syncIssue} disabled={!update} hideOutputStatus
        execution={{ job: selectedJob, jobs: {}, inProgress: false, loadingHistory: false,
          submit: async () => {}, update: (path) => update?.(path, data.source_id) ?? Promise.resolve() }}
      />}
    </div>
  );
}
