import type { ReactNode } from 'react';
import { defaults, type Parameters } from './api';
import { QuickParameters } from './QuickParameters';
import type { BatchConfig } from './useBatchProgress';

export function BatchPublicSettings({ alert, config, image, busy, dirty, onChange, onSubmit }: {
  alert?: ReactNode;
  config: BatchConfig;
  image: boolean;
  busy: boolean;
  dirty: boolean;
  onChange: (config: BatchConfig) => void;
  onSubmit: () => void;
}) {
  const parameters: Parameters = {
    ...defaults,
    provider: config.provider ?? defaults.provider,
    model: config.model ?? defaults.model,
    ratio: config.ratio ?? defaults.ratio,
    resolution: config.resolution ?? defaults.resolution,
    quality: config.quality,
  };

  function changeImageParameters(next: Parameters) {
    const modelChanged = next.model !== parameters.model || next.provider !== parameters.provider;
    const sizeChanged = next.ratio !== parameters.ratio || next.resolution !== parameters.resolution;
    onChange({
      ...config,
      count: 1,
      ...(modelChanged && { provider: next.provider, model: next.model }),
      ...((modelChanged || sizeChanged) && { ratio: next.ratio, resolution: next.resolution }),
      quality: next.quality,
    });
  }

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
          <div className="batch-public-specs batch-image-tools">
            <QuickParameters value={{ prompt: config.prompt, parameters }} disabled={busy} anchored
              hideImageCount onChange={({ parameters: next }) => changeImageParameters(next)} />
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
