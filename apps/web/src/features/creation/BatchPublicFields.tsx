import { useEffect, useState } from 'react';
import { defaults, loadCapabilities, type Capabilities, type Draft } from './api';
import { batchItemTitle } from './batch-labels';
import { ImageCountOptions } from './ImageCountOptions';
import { imageReferenceCount, selectableImageSizes } from './imageOptions';
import type { BatchConfig } from './useBatchProgress';

export function BatchPublicSettings({ config, image, busy, dirty, pending, onChange, onSubmit }: {
  config: BatchConfig;
  image: boolean;
  busy: boolean;
  dirty: boolean;
  pending: { item: Draft; index: number }[];
  onChange: (config: BatchConfig) => void;
  onSubmit: () => void;
}) {
  const [capabilities, setCapabilities] = useState<Capabilities>();
  useEffect(() => {
    if (!image) return;
    const request = new AbortController();
    void loadCapabilities(request.signal).then((data) => {
      if (!request.signal.aborted) setCapabilities(data);
    }).catch(() => {});
    return () => request.abort();
  }, [image]);

  const sizes = selectableImageSizes(capabilities?.sizes ?? []);
  const currentSize = `${config.ratio ?? defaults.ratio}/${config.resolution ?? defaults.resolution}`;
  const inheritsCount = pending.filter(({ item }) => item.batch_overrides?.includes('count') === false);
  const referenceCount = Math.max(0, ...inheritsCount.map(({ item }) => imageReferenceCount(item.references)));

  return (
    <form className="work-form batch-public-form" onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}>
      <p className="work-muted">公共设置只更新未提交项中沿用默认的字段。</p>
      <label>
        公共提示词
        <textarea rows={5} value={config.prompt} maxLength={6000} disabled={busy}
          onChange={(event) => onChange({ ...config, prompt: event.target.value })} />
      </label>
      {image && (
        <label>
          公共比例 / 清晰度
          <select
            disabled={busy || !sizes.length}
            value={currentSize}
            onChange={(event) => {
              const size = sizes.find((item) => `${item.ratio}/${item.resolution}` === event.target.value);
              if (size) onChange({ ...config, ratio: size.ratio, resolution: size.resolution });
            }}
          >
            {!sizes.some(({ ratio, resolution }) => `${ratio}/${resolution}` === currentSize) && (
              <option value={currentSize} disabled>
                {config.ratio ?? defaults.ratio} · {config.resolution ?? defaults.resolution}
              </option>
            )}
            {sizes.map(({ ratio, resolution }) => (
              <option value={`${ratio}/${resolution}`} key={`${ratio}/${resolution}`}>
                {ratio} · {resolution}
              </option>
            ))}
          </select>
        </label>
      )}
      {image ? (
        <ImageCountOptions label="每项生成张数" disabled={busy} value={config.count}
          maxOutputs={capabilities?.max_outputs} referenceCount={referenceCount}
          onChange={(count) => onChange({ ...config, count })} />
      ) : <label>
        每项产出
        <input type="number" min={1} max={6} value={config.count} required
          disabled={busy}
          onChange={(event) => onChange({ ...config, count: Number(event.target.value) })} />
      </label>}
      {pending.length > 0 && <details className="batch-prompt-sources">
        <summary>查看各项提示词来源</summary>
        <ul>
          {pending.map(({ item, index }) => <li key={item.id}>
            <span>{batchItemTitle(item, index)}</span>
            <small>{(item.batch_overrides?.includes('prompt') ?? true) ? '已单独调整' : '沿用公共默认'}</small>
          </li>)}
        </ul>
      </details>}
      <div className="work-actions">
        <button type="submit" className="work-primary" disabled={busy || !dirty}>应用到继承项</button>
      </div>
    </form>
  );
}
