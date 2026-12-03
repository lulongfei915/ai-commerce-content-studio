import { useEffect, useState } from 'react';
import { loadCapabilities, type Capabilities, type VideoParameters } from './api';
import { availableVideoModels, changeVideoModel, videoLabels, videoMaxDuration, videoRatios } from './videoOptions';

export function VideoFields({
  value,
  onChange,
  group,
  hasFirstFrame,
}: {
  value: VideoParameters;
  onChange: (value: VideoParameters) => void;
  group?: 'model' | 'specs';
  hasFirstFrame?: boolean;
}) {
  const [capabilities, setCapabilities] = useState<Capabilities>();
  useEffect(() => {
    const controller = new AbortController();
    void loadCapabilities(controller.signal)
      .then((data) => setCapabilities(data))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  const model = value.model ?? 'seedance-2.0';
  const models = availableVideoModels(capabilities);
  const resolutions = capabilities?.video_resolutions?.[model] ?? [];
  const ratios: readonly VideoParameters['ratio'][] = model === 'seedance-2.5' && hasFirstFrame
    ? ['adaptive'] : videoRatios;
  const maxDuration = videoMaxDuration(model);
  return (
    <div className="creative-parameters">
      {group !== 'specs' && <label>
        模型
        <select disabled={!models.length} value={models.includes(model) ? model : ''} onChange={(event) => {
          const next = models.find((id) => id === event.target.value);
          if (next) onChange(changeVideoModel(value, next, capabilities, hasFirstFrame));
        }}>
          {!models.includes(model) && <option value="" hidden>{videoLabels[model]}</option>}
          {models.map((id) => <option key={id} value={id}>{videoLabels[id]}</option>)}
        </select>
      </label>}
      {group !== 'model' && <><label>
        比例
        <select
          value={ratios.includes(value.ratio) ? value.ratio : ''}
          onChange={(event) =>
            onChange({
              ...value,
              ratio: event.target.value as VideoParameters['ratio'],
            })
          }
        >
          {!ratios.includes(value.ratio) && <option value="" hidden>请选择比例</option>}
          {ratios.map((ratio) => (
            <option key={ratio} value={ratio}>
              {ratio === 'adaptive' ? '自适应首帧' : ratio}
            </option>
          ))}
        </select>
      </label>
      <label>
        清晰度
        <select disabled={!resolutions.length} value={resolutions.includes(value.resolution) ? value.resolution : ''}
          onChange={(event) => onChange({
          ...value, resolution: event.target.value as VideoParameters['resolution'],
        })}>
          {!resolutions.includes(value.resolution) && <option value="" hidden>请选择清晰度</option>}
          {resolutions.map((resolution) => (
            <option key={resolution} value={resolution}>{resolution === '4k' ? '4K' : resolution}</option>
          ))}
        </select>
      </label></>}
      {!group && <label>
        时长
        <select
          value={(value.duration ?? 5) <= maxDuration ? value.duration ?? 5 : ''}
          onChange={(event) =>
            onChange({
              ...value,
              duration: Number(event.target.value),
            })
          }
        >
          {(value.duration ?? 5) > maxDuration && <option value="" hidden>请选择时长</option>}
          {Array.from({ length: maxDuration - 3 }, (_, i) => i + 4).map((duration) => (
            <option key={duration} value={duration}>{duration} 秒</option>
          ))}
        </select>
      </label>}
      <label>
        条数
        <select value={value.count} onChange={(event) => onChange({
          ...value, count: Number(event.target.value),
        })}>
          {[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count} 条</option>)}
        </select>
      </label>
    </div>
  );
}
