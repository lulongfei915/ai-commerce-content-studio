import type { Capabilities, VideoParameters } from './api';

type VideoModel = NonNullable<VideoParameters['model']>;

export const videoLabels: Record<VideoModel, string> = {
  'seedance-2.0': 'Seedance 2.0',
  'seedance-2.0-fast': 'Seedance 2.0 Fast',
  'seedance-2.0-mini': 'Seedance 2.0 Mini',
  'seedance-2.5': 'Seedance 2.5',
};

export const videoRatios = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const;

export function availableVideoModels(capabilities?: Capabilities) {
  return (capabilities?.video_models ?? []).filter(
    (id): id is VideoModel => Object.hasOwn(videoLabels, id),
  );
}

export function videoMaxDuration(model: VideoParameters['model']) {
  return model === 'seedance-2.5' ? 30 : 15;
}

export function changeVideoModel(
  value: VideoParameters,
  model: VideoModel,
  capabilities?: Capabilities,
  hasFirstFrame?: boolean,
): VideoParameters {
  const resolutions = capabilities?.video_resolutions?.[model] ?? [];
  return {
    ...value,
    model,
    ratio: model === 'seedance-2.5' && hasFirstFrame ? 'adaptive'
      : value.ratio === 'adaptive' ? '16:9' : value.ratio,
    resolution: resolutions.includes(value.resolution) ? value.resolution
      : (resolutions.includes('720p') ? '720p' : resolutions[0] ?? value.resolution),
    duration: Math.min(value.duration ?? 5, videoMaxDuration(model)),
  };
}
