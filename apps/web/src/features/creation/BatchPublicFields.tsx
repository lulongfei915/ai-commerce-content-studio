import { useEffect, useState, type ReactNode } from 'react';
import { defaults, loadCapabilities, type Capabilities, type Draft } from './api';
import { ImageCountOptions } from './ImageCountOptions';
import { imageReferenceCount, selectableImageSizes } from './imageOptions';
import type { BatchConfig } from './useBatchProgress';

export function BatchPublicSettings({ alert, config, image, busy, dirty, pending, onChange, onSubmit }: {
  alert?: ReactNode;
  config: BatchConfig;
  image: boolean;
  busy: boolean;
  dirty: boolean;
  pending: Draft[];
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
  const inheritsCount = pending.filter((item) => item.batch_overrides?.includes('count') === false);
  const referenceCount = Math.max(0, ...inheritsCount.map((item) => imageReferenceCount(item.references)));

  return (
    <form className="batch-public-form" onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}>
      <div className="work-form batch-public-fields">
        {alert}
        <label>
          提示词
          <textarea rows={3} value={config.prompt} maxLength={6000} disabled={busy}
            onChange={(event) => onChange({ ...config, prompt: event.target.value })} />
        </label>
        {image ? (
          <div className="batch-public-specs">
            <label>
              比例 / 清晰度
              <select disabled={busy || !sizes.length} value={currentSize}
                onChange={(event) => {
                  const size = sizes.find((item) => `${item.ratio}/${item.resolution}` === event.target.value);
                  if (size) onChange({ ...config, ratio: size.ratio, resolution: size.resolution });
                }}>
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
            <ImageCountOptions label="每项张数" disabled={busy} value={config.count}
              maxOutputs={capabilities?.max_outputs} referenceCount={referenceCount}
              onChange={(count) => onChange({ ...config, count })} />
          </div>
        ) : <label>
          每项条数
          <input type="number" min={1} max={6} value={config.count} required
            disabled={busy}
            onChange={(event) => onChange({ ...config, count: Number(event.target.value) })} />
        </label>}
      </div>
      <div className="work-actions batch-public-actions">
        <p className="work-muted">仅更新未提交项中沿用默认的字段。</p>
        <button type="submit" className="work-primary" disabled={busy || !dirty}>应用设置</button>
      </div>
    </form>
  );
}
