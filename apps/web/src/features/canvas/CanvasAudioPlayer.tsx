import { CaretRightFilled, PauseOutlined, SoundOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import { decodePeaks } from './audioWaveform';
import './canvas-audio-player.css';

const barCount = 52;

function timeLabel(seconds: number, padMinutes = true) {
  const whole = Math.floor(seconds);
  return `${String(Math.floor(whole / 60)).padStart(padMinutes ? 2 : 1, '0')}:${String(whole % 60).padStart(2, '0')}`;
}

export function CanvasAudioPlayer({ src, label }: { src: string; label: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const waveform = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  const [peaks, setPeaks] = useState<number[]>();

  useEffect(() => {
    if (!waveform.current || typeof AudioContext === 'undefined' ||
      typeof IntersectionObserver === 'undefined') return;
    const controller = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      void decodePeaks(src, barCount, controller.signal).then((values) => {
        if (!controller.signal.aborted && values) setPeaks(values);
      }).catch(() => {});
    });
    observer.observe(waveform.current);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [src]);

  function toggle() {
    const media = audio.current;
    if (!media) return;
    if (playing) media.pause();
    else {
      setError(false);
      if (media.error) media.load();
      void media.play().catch(() => setError(true));
    }
  }

  function updateDuration(media: HTMLAudioElement) {
    if (Number.isFinite(media.duration) && media.duration > 0) setDuration(media.duration);
  }

  const progress = duration ? current / duration * 100 : 0;
  const seek = (seconds: number) => {
    if (audio.current && duration) {
      audio.current.currentTime = seconds;
      setCurrent(seconds);
    }
  };
  return <div className="canvas-audio-player" onKeyDown={(event) => event.stopPropagation()}>
    <audio ref={audio} src={src} preload="metadata" aria-hidden="true"
      onLoadedMetadata={(event) => updateDuration(event.currentTarget)}
      onDurationChange={(event) => updateDuration(event.currentTarget)}
      onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onEnded={() => setPlaying(false)} onError={() => { setPlaying(false); setError(true); }} />
    <div className="canvas-audio-player-heading">
      <SoundOutlined aria-hidden="true" />
      <b title={label}>{label}</b>
      <span>{duration ? timeLabel(duration, false) : '--:--'}</span>
    </div>
    <div className="canvas-audio-player-body">
      <div className="canvas-audio-waveform" ref={waveform}>
        <div className="canvas-audio-waveform-bars" aria-hidden="true">
          {(peaks ?? Array<number>(barCount).fill(0)).map((peak, index) => (
            <span key={index} style={{ height: `${Math.max(5, peak * 84)}%` }} />
          ))}
          <i style={{ left: `${progress}%` }} />
        </div>
        <input type="range" aria-label="播放进度" aria-valuetext={`${timeLabel(current)} / ${timeLabel(duration)}`}
          min={0} max={duration || 1} step="any" value={current} disabled={!duration}
          onChange={(event) => seek(event.currentTarget.valueAsNumber)}
          onKeyDown={(event) => {
            const delta = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
            if (!delta) return;
            event.preventDefault();
            seek(Math.min(duration, Math.max(0, current + delta)));
          }} />
      </div>
      <div className="canvas-audio-player-controls">
        <span aria-label="已播时间">{timeLabel(current)}</span>
        <button type="button" title={playing ? '暂停' : '播放'} aria-label={playing ? '暂停' : '播放'} onClick={toggle}>
          {playing ? <PauseOutlined aria-hidden="true" /> : <CaretRightFilled aria-hidden="true" />}
        </button>
        <span aria-label="总时长">{duration ? timeLabel(duration) : '--:--'}</span>
      </div>
      {error && <span role="alert" className="work-error">音频播放失败</span>}
    </div>
  </div>;
}
