const waveformLimit = 24 * 1024 * 1024;

export function waveformPeaks(channels: Float32Array[], count: number) {
  const length = channels[0]?.length ?? 0;
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor(index * length / count);
    const end = Math.min(length, Math.max(start + 1, Math.floor((index + 1) * length / count)));
    let peak = 0;
    for (const samples of channels) {
      for (let i = start; i < end; i += 1) peak = Math.max(peak, Math.abs(samples[i]));
    }
    return peak;
  });
}

export async function decodePeaks(src: string, count: number, signal: AbortSignal) {
  if (typeof AudioContext === 'undefined') return;
  const response = await fetch(src, { signal });
  const size = Number(response.headers.get('content-length'));
  if (!response.ok || !size || size > waveformLimit) {
    await response.body?.cancel();
    return;
  }
  const bytes = await response.arrayBuffer();
  if (signal.aborted) return;
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(bytes);
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel));
    return waveformPeaks(channels, count);
  } finally {
    await context.close().catch(() => {});
  }
}
