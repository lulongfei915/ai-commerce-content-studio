import { useEffect, useRef, useState } from 'react';
import { CloudUploadOutlined, FolderOpenOutlined, LoadingOutlined, RightOutlined } from '@ant-design/icons';
import { actionError } from '../api';
import { ReferenceThumbnail } from '../ReferenceThumbnail';
import { acceptedMedia, loadMaterial, uploadToolMaterial, type Material, type Media, type ReadyMaterial } from './api';

export function ToolMaterialPicker({ allowed, current, token, reverse, busy, prominent, onBusy, onSelect, onCancel }: {
  allowed: Media[];
  current: Material[];
  token: string;
  reverse: boolean;
  busy: boolean;
  prominent?: boolean;
  onBusy: (busy: boolean) => void;
  onSelect: (source: ReadyMaterial) => void;
  onCancel?: () => void;
}) {
  const [browse, setBrowse] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController>();
  const retry = useRef<() => Promise<Material>>();
  useEffect(() => () => request.current?.abort(), []);
  async function choose(load: () => Promise<Material>) {
    if (busy || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    retry.current = load;
    onBusy(true);
    setError('');
    try {
      const entry = await load();
      retry.current = () => Promise.resolve(entry);
      const next = await loadMaterial(entry, controller.signal);
      if (!controller.signal.aborted) {
        setBrowse(false);
        onSelect(next);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(actionError(cause));
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) onBusy(false);
    }
  }
  const matches = current.filter((item) => allowed.includes(item.media));
  const formats: Record<Media, string> = { image: 'JPG、PNG、WebP', video: 'MP4', audio: 'MP3、WAV' };
  return <section className="tool-material-picker" aria-label="选取素材" data-prominent={prominent || undefined}>
    <input ref={input} type="file" accept={acceptedMedia(allowed)} aria-label="上传工具素材"
      hidden disabled={busy} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void choose(() => uploadToolMaterial(file, token, allowed, reverse));
      }} />
    <div className="tool-picker-actions">
      <button type="button" data-initial-focus disabled={busy} onClick={() => input.current?.click()}>
        <CloudUploadOutlined aria-hidden="true" />
        <span><strong>上传素材</strong>{prominent && <small>{allowed.map((media) => formats[media]).join(' · ')}</small>}</span>
        {prominent && <RightOutlined aria-hidden="true" />}
      </button>
      <button type="button" aria-expanded={browse} disabled={busy} onClick={() => setBrowse(!browse)}>
        <FolderOpenOutlined aria-hidden="true" />
        <span><strong>当前素材</strong>{prominent && <small>{matches.length ? `${matches.length} 项可选` : '从当前创作选取'}</small>}</span>
        {prominent && <RightOutlined aria-hidden="true" />}
      </button>
      {onCancel && <button type="button" className="tool-quiet" disabled={busy} onClick={onCancel}>取消选择</button>}
    </div>
    {browse && <div className="tool-material-options">
      {matches.length ? matches.map((item) => <button key={item.input.id} type="button" disabled={busy}
        onClick={() => void choose(() => Promise.resolve(item))}>
        <ReferenceThumbnail src={item.src} video={item.media === 'video'} /> {item.name}
      </button>) : <p>当前没有符合格式的素材。</p>}
    </div>}
    {busy && <p role="status" className="tool-inline-status"><LoadingOutlined aria-hidden="true" /> 正在读取素材…</p>}
    {error && <p role="alert" className="work-error tool-notice">{error} {retry.current &&
      <button type="button" disabled={busy} onClick={() => retry.current && void choose(retry.current)}>重试</button>}
    </p>}
  </section>;
}
