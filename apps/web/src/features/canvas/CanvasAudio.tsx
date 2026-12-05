import { DownloadOutlined, LeftOutlined, RightOutlined, ThunderboltFilled } from '@ant-design/icons';
import { useId, useRef, useState } from 'react';
import { apiWrite } from '../../shared/api/client';
import { actionError } from '../creation/api';
import { CanvasPromptField } from '../creation/CanvasPromptField';
import '../creation/canvas-composer.css';
import { audioContent, audioPath, type AudioEdit, type AudioNode, type AudioParameters, type AudioRun } from './api';
import { CanvasAudioPlayer } from './CanvasAudioPlayer';
import { statusLabel } from './status';

const active = new Set(['queued', 'generating', 'saving']);
const defaultModel = 'doubao-seed-audio-1-5-261128';
const legacyModel = 'seed-audio-1.0';
const models = { [defaultModel]: 'Seed Audio 1.5', [legacyModel]: 'Seed Audio 1.0' };
const samples = [8000, 16000, 24000, 32000, 40000, 44100, 48000] as const;
const formats = { wav: 'WAV', mp3: 'MP3', ogg_opus: 'OGG Opus' };
const errors: Record<string, string> = {
  invalid_request: '请求不符合模型要求，请检查是否填写了完整台词',
  authentication: '音频模型鉴权失败，请联系管理员',
  rate_limited: '模型调用频繁，请稍后重试',
  provider_status_unknown: '模型结果待核实',
  result_download_failed: '音频取回失败，可重试保存',
  audio_url_expired: '音频结果地址已失效',
  invalid_audio: '返回的音频文件无法通过校验',
  saving_failed: '音频保存失败，可重试保存',
};
const noReferences: [] = [];

function sampleRates({ model, output_format }: AudioParameters): readonly AudioParameters['sample_rate'][] {
  if (output_format === 'ogg_opus') return [48000];
  return samples.filter((rate) => rate !== 40000 || (model === legacyModel && output_format === 'wav'));
}

export type AudioValues = { prompt: string; parameters: AudioParameters };
export function audioValues(node: AudioNode): AudioValues {
  return {
    prompt: node.prompt,
    parameters: {
      ...node.parameters,
      model: node.parameters.model ?? defaultModel,
      speech_rate: 0,
      loudness_rate: 0,
      pitch_rate: 0,
      watermark: false,
    },
  };
}

export function CanvasAudioEditor({ node, task, token, busy, values, onChange, onBusy, onRefresh }: {
  node: AudioNode;
  task: string;
  token: string;
  busy: boolean;
  values: AudioValues;
  onChange: (values?: AudioValues) => void;
  onBusy: (busy: boolean) => void;
  onRefresh: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [pending, setPending] = useState<AudioRun>();
  const limitErrorId = useId();
  const request = useRef<{ fingerprint: string; key: string }>();
  const generateButton = useRef<HTMLButtonElement>(null);
  const current = [pending, ...node.runs].find((run) => run && active.has(run.status));
  const { parameters } = values;
  const prompt = values.prompt.trim();
  const tooLong = parameters.model === legacyModel && [...prompt].length > 3000;
  const disabled = busy || Boolean(pending && !node.runs.some(({ id }) => id === pending.id));
  async function refresh() {
    await onRefresh();
    setPending(undefined);
    onChange();
    request.current = undefined;
  }
  const submit = async () => {
    if (disabled) return;
    onBusy(true);
    setError('');
    try {
      const inputs: AudioEdit = { expected_version: node.version, ...values };
      const path = audioPath(task, node.id);
      const fingerprint = JSON.stringify(inputs);
      if (request.current?.fingerprint !== fingerprint)
        request.current = { fingerprint, key: crypto.randomUUID() };
      const run = await apiWrite<AudioRun>(`${path}/runs`, token, {
        ...inputs, idempotency_key: request.current.key,
      });
      setPending(run);
      await refresh();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
    }
  };
  function parameter<K extends keyof AudioParameters>(key: K, value: AudioParameters[K]) {
    const next = { ...parameters, [key]: value };
    const rates = sampleRates(next);
    if (!rates.includes(next.sample_rate)) {
      next.sample_rate = next.output_format === 'ogg_opus' ? 48000 : 44100;
    }
    onChange({ ...values, parameters: next });
  }
  const status = current ? statusLabel[current.status] : '生成音频';
  return (
    <form className="canvas-composer canvas-audio-composer" data-media="audio" onSubmit={(event) => {
      event.preventDefault();
      if (current || !prompt || tooLong) return;
      if (node.runs[0]?.status === 'unknown' &&
        !window.confirm('上一次调用结果待核实。继续会提交新的模型任务，可能再次计费。')) return;
      void submit();
    }}>
      <div className="composer-writing-surface">
        <CanvasPromptField prompt={values.prompt} busy={disabled} onChange={(prompt) => onChange({ ...values, prompt })}
          audio video={false} references={noReferences} errorId={tooLong ? limitErrorId : undefined}
          generateButton={generateButton} />
        {tooLong && <p id={limitErrorId} className="work-error" role="alert">Seed Audio 1.0 的提示词最多为 3,000 字符。</p>}
        {error && <p className="work-error" role="alert">{error}</p>}
        {error && pending && <button type="button" onClick={() => {
          void refresh().then(() => setError(''), (cause: unknown) => setError(actionError(cause)));
        }}>重新同步状态</button>}
      </div>
      <footer className="composer-bar" role="group" aria-label="生成设置">
        <div className="canvas-composer-parameters">
          <select aria-label="音频模型" value={parameters.model} disabled={disabled}
            onChange={(event) => parameter('model', event.currentTarget.value as AudioParameters['model'])}>
            {Object.entries(models).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="音频格式" value={parameters.output_format} disabled={disabled}
            onChange={(event) => parameter('output_format', event.currentTarget.value as AudioParameters['output_format'])}>
            {Object.entries(formats).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <select aria-label="采样率" value={parameters.sample_rate} disabled={disabled || parameters.output_format === 'ogg_opus'}
            onChange={(event) => parameter('sample_rate', Number(event.currentTarget.value) as AudioParameters['sample_rate'])}>
            {sampleRates(parameters).map((value) => <option key={value} value={value}>{value / 1000} kHz</option>)}
          </select>
        </div>
        <div className="composer-submit-actions">
          <button type="submit" ref={generateButton} className="image-generate" disabled={disabled || !!current || !prompt || tooLong}>
            <ThunderboltFilled aria-hidden="true" /> {status}
          </button>
        </div>
      </footer>
    </form>
  );
}

export function CanvasAudioResults({ node, task, token, user, manage, editable, play, download, label, onRefresh }: {
  node: AudioNode;
  label: string;
  task: string;
  token: string;
  user: string;
  manage: boolean;
  editable: boolean;
  play: boolean;
  download: boolean;
  onRefresh: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const runs = node.runs.filter((run) => run.playable);
  const latest = node.runs.find((run) => active.has(run.status)) ?? node.runs[0];
  const index = Math.max(0, runs.findIndex((run) => run.id === selected));
  const result = runs[index];
  if (!latest) return null;
  const canControl = editable && (manage || latest.submitted_by === user);
  const action = latest.status === 'queued' ? 'cancel' : latest.status === 'save_failed' ? 'retry' : undefined;
  async function run() {
    if (!action || busy) return;
    setBusy(true);
    setError('');
    try {
      await apiWrite(`${audioPath(task, node.id)}/runs/${latest.id}/${action}`, token);
      await onRefresh();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setBusy(false);
    }
  }
  return <div className="canvas-video-results canvas-audio-results nodrag nopan nowheel"
    onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
    {result && play && <CanvasAudioPlayer key={result.id} label={label} src={audioContent(task, node.id, result.id)} />}
    {(!result || !play || latest.status !== 'saved') && <span role="status" className="image-output-status" data-status={latest.status}>
      {(latest.error && errors[latest.error]) || statusLabel[latest.status] || latest.status}
    </span>}
    {canControl && action && <button type="button" disabled={busy} onClick={() => void run()}>
      {action === 'retry' ? '重试保存' : '取消排队'}
    </button>}
    {error && <span role="alert" className="work-error">{error}</span>}
    {result && (runs.length > 1 || download) && <div className="canvas-video-version">
      {runs.length > 1 && <>
        <button type="button" aria-label="上一条音频" title="上一条音频"
          onClick={() => setSelected(runs[(index + runs.length - 1) % runs.length].id)}><LeftOutlined /></button>
        <span>{index + 1}/{runs.length}</span>
        <button type="button" aria-label="下一条音频" title="下一条音频"
          onClick={() => setSelected(runs[(index + 1) % runs.length].id)}><RightOutlined /></button>
      </>}
      {download && <a href={audioContent(task, node.id, result.id, true)} download title="下载音频" aria-label="下载音频">
        <DownloadOutlined aria-hidden="true" />
      </a>}
    </div>}
  </div>;
}
