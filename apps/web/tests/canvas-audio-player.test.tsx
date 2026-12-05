import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';

import { CanvasAudioPlayer } from '../src/features/canvas/CanvasAudioPlayer';
import { waveformPeaks } from '../src/features/canvas/audioWaveform';

afterEach(cleanup);

test('waveform preserves peaks from all channels', () => {
  const channels = [Float32Array.of(0, 0.25, 0, 0), Float32Array.of(0, 0, -0.75, 0)];
  expect(waveformPeaks(channels, 2)).toEqual([0.25, 0.75]);
});

test('the audio player displays duration, plays and seeks with the keyboard', () => {
  const { container } = render(<CanvasAudioPlayer src="/sample.wav" label="音频节点 1" />);
  const audio = container.querySelector('audio')!;
  const play = vi.spyOn(audio, 'play').mockResolvedValue();
  Object.defineProperty(audio, 'duration', { value: 12 });
  fireEvent.loadedMetadata(audio);
  expect(screen.getByLabelText('总时长')).toHaveTextContent('00:12');
  fireEvent.click(screen.getByRole('button', { name: '播放' }));
  expect(play).toHaveBeenCalledOnce();
  fireEvent.play(audio);
  expect(screen.getByRole('button', { name: '暂停' })).toBeInTheDocument();
  fireEvent.change(screen.getByRole('slider', { name: '播放进度' }), { target: { value: '6' } });
  expect(audio.currentTime).toBe(6);
  expect(screen.getByLabelText('已播时间')).toHaveTextContent('00:06');
});
