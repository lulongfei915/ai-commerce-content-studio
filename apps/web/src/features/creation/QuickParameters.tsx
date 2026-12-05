import { useEffect, useState, type ReactNode } from 'react';
import { BorderOutlined, CheckOutlined } from '@ant-design/icons';
import { QuickParameterPopover } from './QuickParameterPopover';
import { ImageCountOptions } from './ImageCountOptions';
import {
  imageModelLabel, loadCapabilities, type Capabilities, type DraftEdits,
} from './api';
import { selectableImageSizes } from './imageOptions';
import { availableVideoModels, changeVideoModel, videoLabels, videoMaxDuration, videoRatios } from './videoOptions';
import './quick-parameters.css';

type Field = 'model' | 'specs' | 'count' | 'duration';
type TargetSpec = { ratio: string; resolution: string };
const qualityLabels: Record<string, string> = {
  auto: '自动', low: '低', medium: '中', high: '高', xhigh: '超高', max: '最高',
};
const ratioLabel = (ratio: string) => ratio === 'adaptive' ? '自适应' : ratio;
const resolutionLabel = (resolution: string) => resolution === '4k' ? '4K' : resolution;
const composerModelLabel = (label: string) => label === 'gpt-image-2' ? 'GPT Image 2' : label;

function ratioShape(ratio: string) {
  const [width, height] = ratio.split(':').map(Number);
  const longest = Math.max(width, height);
  return longest > 0 ? { width: 22 * width / longest, height: 22 * height / longest } : undefined;
}

function RatioOptions<T extends string>({
  options, value, onChange,
}: { options: readonly T[]; value: string; onChange: (option: T) => void }) {
  return (
    <div className="quick-parameter-section" role="group" aria-label="画面比例">
      <span className="quick-parameter-label">画面比例</span>
      <div className="quick-ratio-options">
        {options.map((ratio) => (
          <button key={ratio} type="button" aria-pressed={ratio === value} onClick={() => onChange(ratio)}>
            <span className="quick-ratio-icon" aria-hidden="true">
              <span data-adaptive={ratio === 'adaptive' || undefined} style={ratioShape(ratio)} />
            </span>
            {ratioLabel(ratio)}
          </button>
        ))}
      </div>
    </div>
  );
}

function ChoiceOptions<T extends string | number>({
  options, value, onChange, label, caption = String,
}: {
  options: readonly T[];
  value: T;
  onChange: (option: T) => void;
  label?: string;
  caption?: (option: T) => string;
}) {
  return (
    <div className="quick-parameter-section" role={label ? 'group' : undefined} aria-label={label}>
      {label && <span className="quick-parameter-label">{label}</span>}
      <div className="quick-value-options">
        {options.map((option) => (
          <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)}>
            {caption(option)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function QuickParameters({
  value, onChange, disabled, targetSpec, fixedDuration, canvas, hasFirstFrame, imageReferenceCount,
  anchored = Boolean(canvas),
}: {
  value: DraftEdits;
  onChange: (value: DraftEdits) => void;
  disabled: boolean;
  targetSpec?: TargetSpec;
  fixedDuration?: number;
  hasFirstFrame?: boolean;
  imageReferenceCount?: number;
  anchored?: boolean;
  canvas?: {
    onReset: () => void;
  };
}) {
  const [active, setActive] = useState<Field>();
  const [capabilities, setCapabilities] = useState<Capabilities>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void loadCapabilities(controller.signal).then((loaded) => {
      if (!controller.signal.aborted) setCapabilities(loaded);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [retry]);

  const { parameters, video } = value;
  const spec = video ?? parameters;
  const models = capabilities?.models ?? [];
  const provider = parameters.provider ?? 'ark';
  const model = models.find((item) => item.provider === provider && item.model === parameters.model);
  const sizes = model?.sizes ?? (provider === 'ark' && !models.length ? capabilities?.sizes ?? [] : []);
  const size = sizes.find((item) => item.ratio === parameters.ratio && item.resolution === parameters.resolution);
  const selectableSizes = selectableImageSizes(sizes);
  const sizeMatches = (item: TargetSpec, target: TargetSpec) =>
    item.ratio === target.ratio && item.resolution === target.resolution;
  const count = spec.count ?? 1;
  const countLabel = (option: number) => `${option} ${video ? '条' : '张'}`;
  const videoCounts = [1, 2, 3, 4, 5, 6];
  const imageCountProps = {
    value: count, maxOutputs: capabilities?.max_outputs, referenceCount: imageReferenceCount,
  };
  const specText = `${ratioLabel(spec.ratio)} · ${resolutionLabel(spec.resolution)}`;
  const duration = video?.duration ?? 5;
  const maxDuration = videoMaxDuration(video?.model ?? 'seedance-2.0');
  const durations = Array.from({ length: maxDuration - 3 }, (_, i) => i + 4);
  const videoResolutions = capabilities?.video_resolutions?.[video?.model ?? 'seedance-2.0'] ?? [];

  function popover(field: Field) {
    return {
      disabled,
      anchored,
      open: !disabled && active === field,
      onOpen: (open: boolean) => setActive((current) => open ? field : current === field ? undefined : current),
    };
  }

  const capabilityStatus = error ? (
    <button type="button" onClick={() => { setError(false); setRetry((current) => current + 1); }}>
      加载失败，重试
    </button>
  ) : !capabilities ? <span className="quick-parameter-label" role="status">正在读取可用选项…</span> : null;

  function modelOptions(close: () => void) {
    if (capabilityStatus) return capabilityStatus;
    if (video) {
      return availableVideoModels(capabilities).filter((id) =>
        (fixedDuration ?? 0) <= videoMaxDuration(id) &&
        (!targetSpec || capabilities?.video_resolutions?.[id]?.some((item) => item === targetSpec.resolution))
      ).map((id) => (
        <ModelChoice key={id} label={videoLabels[id]} selected={id === (video.model ?? 'seedance-2.0')}
          onClick={() => {
            if (id !== video.model) onChange({
              ...value, video: changeVideoModel(video, id, capabilities, hasFirstFrame),
            });
            close();
          }} />
      ));
    }
    if (!models.length) {
      return <ModelChoice label={composerModelLabel(imageModelLabel(parameters.model))}
        selected onClick={close} />;
    }
    return models.map((item) => {
      const selected = item === model;
      const options = targetSpec ? item.sizes : selectableImageSizes(item.sizes);
      const nextSize = options.find((option) => sizeMatches(option, targetSpec ?? parameters))
        ?? (!targetSpec ? options.find((option) => option.ratio === parameters.ratio) ?? options[0] : undefined);
      return (
        <ModelChoice key={`${item.provider}:${item.model}`} label={composerModelLabel(item.label)}
          selected={selected} disabled={!selected && !nextSize}
          onClick={() => {
            if (!selected && nextSize) onChange({ ...value, parameters: {
              ...parameters,
              provider: item.provider, model: item.model,
              ratio: nextSize.ratio, resolution: nextSize.resolution,
              quality: parameters.quality && item.qualities.includes(parameters.quality)
                ? parameters.quality : (item.default_quality ?? null),
            } });
            close();
          }} />
      );
    });
  }

  function specOptions(): ReactNode {
    if (video) {
      if (targetSpec) return <span className="quick-parameter-label">交付规格 · {specText}</span>;
      if (capabilityStatus) return capabilityStatus;
      const ratios = video.model === 'seedance-2.5' && hasFirstFrame
        ? ['adaptive'] as const : videoRatios;
      return <>
        <RatioOptions options={ratios} value={video.ratio}
          onChange={(ratio) => onChange({ ...value, video: { ...video, ratio } })} />
        <ChoiceOptions options={videoResolutions} value={video.resolution} label="清晰度"
          caption={resolutionLabel}
          onChange={(resolution) => onChange({ ...value, video: { ...video, resolution } })} />
      </>;
    }
    if (capabilityStatus) return capabilityStatus;
    const ratios = [...new Set(selectableSizes.map((item) => item.ratio))];
    if (size && !ratios.includes(size.ratio)) ratios.push(size.ratio);
    const resolutions = selectableSizes.filter((item) => item.ratio === parameters.ratio).map((item) => item.resolution);
    const currentIsSelectable = resolutions.includes(parameters.resolution);
    return <>
      {targetSpec ? (
        <span className="quick-parameter-label">交付规格 · {targetSpec.ratio} · {targetSpec.resolution}</span>
      ) : ratios.length ? (
        <>
          <RatioOptions options={ratios} value={parameters.ratio} onChange={(ratio) => {
            if (ratio === parameters.ratio) return;
            const next = selectableSizes.find((item) => item.ratio === ratio && item.resolution === parameters.resolution)
              ?? selectableSizes.find((item) => item.ratio === ratio);
            if (next) onChange({ ...value, parameters: { ...parameters, ratio, resolution: next.resolution } });
          }} />
          {size && resolutions.length < 2 && currentIsSelectable && (
            <span className="quick-parameter-label">清晰度 · {parameters.resolution}</span>
          )}
          {size && !currentIsSelectable && (
            <span className="quick-parameter-label">当前清晰度 · {parameters.resolution}</span>
          )}
          {(resolutions.length > 1 || (resolutions.length === 1 && !currentIsSelectable)) && (
            <ChoiceOptions options={resolutions} value={parameters.resolution} label="清晰度"
              onChange={(resolution) => onChange({ ...value, parameters: { ...parameters, resolution } })} />
          )}
        </>
      ) : <span className="quick-parameter-label" role="status">当前模型无可用画面规格</span>}
      {size && <output className="quick-parameter-label">{size.width} × {size.height}</output>}
      {model && model.qualities.length > 0 && (
        <ChoiceOptions options={model.qualities} value={parameters.quality ?? model.default_quality ?? ''}
          label="生成质量" caption={(quality) => qualityLabels[quality] ?? quality}
          onChange={(quality) => onChange({ ...value, parameters: { ...parameters, quality } })} />
      )}
    </>;
  }

  return (
    <>
      <QuickParameterPopover label="生成模型" value={video ? videoLabels[video.model ?? 'seedance-2.0']
        : composerModelLabel(model?.label ?? imageModelLabel(parameters.model))} width="compact" {...popover('model')}>
        {modelOptions}
      </QuickParameterPopover>
      <QuickParameterPopover label="画面规格"
        value={canvas ? `${specText}${video ? ` · ${duration}s` : ''} · ${countLabel(count)}` : specText}
        width="wide" icon={canvas && <BorderOutlined aria-hidden="true" />} {...popover('specs')}>
        {() => (
          <>
            {specOptions()}
            {canvas && (
              <>
                {video && (
                  <label className="canvas-video-duration">
                    <span className="quick-parameter-label">时长</span>
                    <select value={duration <= maxDuration ? duration : ''} onChange={(event) =>
                      onChange({ ...value, video: { ...video, duration: Number(event.target.value) } })
                    }>
                      {duration > maxDuration && <option value="" hidden>请选择时长</option>}
                      {durations.map((seconds) => <option key={seconds} value={seconds}>{seconds} 秒</option>)}
                    </select>
                  </label>
                )}
                {video ? (
                  <ChoiceOptions options={videoCounts} value={count} label="生成条数" caption={countLabel}
                    onChange={(next) => onChange({ ...value, video: { ...video, count: next } })} />
                ) : !capabilityStatus && (
                  <ImageCountOptions {...imageCountProps} label="生成张数"
                    onChange={(next) => onChange({ ...value, parameters: { ...parameters, count: next } })} />
                )}
                <div className="canvas-spec-actions">
                  <button type="button" onClick={canvas.onReset}>恢复默认参数</button>
                </div>
              </>
            )}
          </>
        )}
      </QuickParameterPopover>
      {video && !canvas && (
        <QuickParameterPopover label="视频时长" value={`${duration} 秒`} width="wide" {...popover('duration')}>
          {(close) => fixedDuration ? <span className="quick-parameter-label">交付时长 · {fixedDuration} 秒</span> : <ChoiceOptions
            options={durations}
            value={duration} caption={(seconds) => `${seconds} 秒`}
            onChange={(duration) => { onChange({ ...value, video: { ...video, duration } }); close(); }} />}
        </QuickParameterPopover>
      )}
      {!canvas && <QuickParameterPopover label={video ? '生成条数' : '生成张数'} value={countLabel(count)}
        width="count" {...popover('count')}>
        {(close) => video ? <ChoiceOptions options={videoCounts}
          value={count} caption={countLabel} onChange={(next) => {
            onChange({ ...value, video: { ...video, count: next } });
            close();
          }} /> : <ImageCountOptions {...imageCountProps} onChange={(next) => {
            onChange({ ...value, parameters: { ...parameters, count: next } });
            close();
          }} />}
      </QuickParameterPopover>}
    </>
  );
}

function ModelChoice({
  label, selected, disabled, onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="quick-model-option" aria-pressed={selected} disabled={disabled} onClick={onClick}>
      <span className="quick-model-name">{label}</span>
      {selected && <CheckOutlined aria-hidden="true" />}
    </button>
  );
}
