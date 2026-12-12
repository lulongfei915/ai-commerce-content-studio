import { useRef, useState } from 'react';
import { CloseOutlined, SwapOutlined, UploadOutlined } from '@ant-design/icons';

import { uploadMediaFile } from '../../shared/api/upload';
import { actionError } from './api';
import { batchImageLimit, type BatchImageFile } from './batch-reference-images';
import { ReferenceThumbnail } from './ReferenceThumbnail';

type Image = { id: string; label: string; name: string; preview: string; editable?: boolean };

export function BatchReferenceImages({ images, token, busy, limit = batchImageLimit, onBusy, onUpload, onRemove, onClear }: {
  images: Image[];
  token: string;
  busy: boolean;
  limit?: number;
  onBusy: (busy: boolean) => void;
  onUpload: (file: BatchImageFile, replace?: string) => void;
  onRemove: (id: string) => void;
  onClear?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const replacement = useRef<string>();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  function choose(id?: string) {
    replacement.current = id;
    input.current?.click();
  }

  async function upload(file: File, replace?: string) {
    setError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError('参考图支持 10 MB 以内的 JPG、PNG 或 WebP。');
      return;
    }
    setUploading(true);
    onBusy(true);
    try {
      onUpload(await uploadMediaFile(file, token), replace);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
      setUploading(false);
    }
  }

  return (
    <section className="batch-reference-images" aria-label="参考图">
      <div className="batch-reference-heading">
        <strong>参考图</strong>
        {(onClear || images.length > 0) && <small>{images.length} / {limit}</small>}
        {onClear && <button type="button" className="batch-plain" disabled={busy || images.length === 0}
          onClick={() => { setError(''); onClear(); }}>清空参考图</button>}
        <button type="button" className="batch-upload-image" disabled={busy || images.length >= limit}
          onClick={() => choose()}>
          <UploadOutlined aria-hidden="true" /> {uploading ? '上传中…' : '上传参考图'}
        </button>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" aria-label="参考图文件" hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void upload(file, replacement.current);
        }} />
      {images.length > 0 && <ul className="batch-reference-list">
        {images.map(({ id, label, name, preview, editable = true }) => (
          <li key={id}>
            {editable ? <button type="button" className="batch-reference-tile" disabled={busy}
              aria-label={`更换参考图 ${label}`} title={`更换 ${label} · ${name}`} onClick={() => choose(id)}>
              <ReferenceThumbnail src={preview} />
              <span className="batch-reference-caption">{label}<SwapOutlined aria-hidden="true" /></span>
            </button> : <div className="batch-reference-tile" title={name}>
              <ReferenceThumbnail src={preview} />
              <span className="batch-reference-caption">{label}</span>
            </div>}
            {editable && <button type="button" className="batch-reference-remove" disabled={busy}
              aria-label={`移除参考图 ${label}`} title={`移除 ${label}`} onClick={() => onRemove(id)}>
              <CloseOutlined aria-hidden="true" />
            </button>}
          </li>
        ))}
      </ul>}
      {error && <p role="alert" className="work-error">{error}</p>}
    </section>
  );
}
