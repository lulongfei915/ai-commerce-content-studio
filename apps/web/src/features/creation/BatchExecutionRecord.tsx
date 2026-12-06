import { RightOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';

import { apiFetch } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { photoPreviewUrl } from '../products/preview';
import { purposeLabel, type Task } from '../tasks/api';
import { imageModelLabel, referencePreview, usageLabel } from './api';
import { referencePattern } from './canvasPromptReferences';
import { ReferenceThumbnail } from './ReferenceThumbnail';

type RecordView = components['schemas']['BatchExecutionRecord'];

export function BatchExecutionRecord({ path, product, onClose, returnFocusTo }: {
  path: string;
  product?: Task['products'][number];
  onClose: () => void;
  returnFocusTo?: HTMLElement;
}) {
  const [record, setRecord] = useState<RecordView>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void apiFetch<RecordView>(path, { signal: request.signal })
      .then((data) => {
        if (!request.signal.aborted) setRecord(data);
      })
      .catch(() => {
        if (!request.signal.aborted) setError(true);
      });
    return () => request.abort();
  }, [path, retry]);
  return (
    <Modal title="生成信息" onClose={onClose} className="batch-record" returnFocusTo={returnFocusTo}>
      <div className="batch-record-body">
        {error ? (
          <p role="alert" className="work-error">
            生成信息未加载。{' '}
            <button type="button" onClick={() => {
              setError(false);
              setRetry((n) => n + 1);
            }}>重试</button>
          </p>
        ) : !record ? <p role="status">正在读取生成信息…</p> : (
          <RecordInputs record={record} product={product} />
        )}
      </div>
    </Modal>
  );
}

function RecordInputs({ record, product }: { record: RecordView; product?: Task['products'][number] }) {
  const { draft, references, product_photos } = record.inputs;
  const video = draft.video_parameters;
  const parameters = video ?? draft.parameters;
  const specs = [
    { label: '模型', value: video?.model ?? imageModelLabel(draft.parameters.model) },
    { label: '比例', value: parameters.ratio },
    { label: '清晰度', value: parameters.resolution },
    ...(video ? [{ label: '时长', value: `${video.duration} 秒` }] : []),
    { label: '数量', value: `${parameters.count} ${video ? '条' : '张'}` },
  ];
  const referenceNumbers = new Map(references.map((ref, index) => [ref.id, index + 1]));
  const prompt = draft.prompt.replace(referencePattern, (_, id: string) => {
    const number = referenceNumbers.get(id);
    return number ? `「参考 ${number}」` : '「参考素材」';
  });
  const photos = product_photos.filter((photo) => !references.some(
    (ref) => ref.file_id === photo.file_id && ref.file_version === photo.version,
  ));

  return (
    <>
      <section aria-label="提交摘要">
        <dl className="batch-record-context">
          <div>
            <dt>商品 / 用途</dt>
            <dd>{[product?.name, product?.sku, purposeLabel[draft.purpose]].filter(Boolean).join(' · ')}</dd>
          </div>
          <div>
            <dt>提交时间</dt>
            <dd><time dateTime={record.submitted_at}>{new Date(record.submitted_at).toLocaleString('zh-CN')}</time></dd>
          </div>
        </dl>
        <dl className="batch-record-specs">
          {specs.map(({ label, value }) => (
            <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>
          ))}
        </dl>
      </section>
      <section aria-label="提示词">
        <h3>提示词</h3>
        {prompt.trim() ? <p className="batch-record-prompt">{prompt}</p> : <p className="work-muted">未填写提示词</p>}
      </section>
      <section aria-label="参考素材">
        <h3>参考素材</h3>
        {photos.length || references.length ? (
          <ul className="batch-record-materials" aria-label="提交时的素材">
            {photos.map((photo, index) => {
              const available = product?.photos.some((current) =>
                current.file_id === photo.file_id && current.version === photo.version);
              return (
                <li key={photo.file_id}>
                  <ReferenceThumbnail src={product && available ? photoPreviewUrl(product.id, photo.file_id) : undefined} />
                  <span><span>商品实拍 {index + 1}</span><small>文件 V{photo.version}</small></span>
                </li>
              );
            })}
            {references.map((ref, index) => (
              <li key={ref.id}>
                <ReferenceThumbnail src={referencePreview(draft, ref)} video={ref.media === 'video'} />
                <span><span>参考 {index + 1} · {ref.label}</span>
                  <small>{usageLabel[ref.usage ?? 'expression']} · 文件 V{ref.file_version}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : <p className="work-muted">无参考素材</p>}
      </section>
      <details className="batch-record-diagnostics">
        <summary><RightOutlined aria-hidden="true" /> 排查信息</summary>
        <dl><dt>执行编号</dt><dd><code>{record.execution.id}</code></dd></dl>
      </details>
    </>
  );
}
