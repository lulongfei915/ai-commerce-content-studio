import { useEffect, useRef, useState } from 'react';
import { ArrowLeftOutlined, ArrowRightOutlined, CloseOutlined, PlusOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { apiPrefix } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { moveItem } from './api';
import type { ExpertMedia, Generate } from './api';

export type Reference = NonNullable<Generate['references']>[number] & { name: string };

function referenceUrl(ref: Reference) {
  return `${apiPrefix}/files/uploads/${encodeURIComponent(ref.id)}/preview`;
}

export function ExpertReferences({ media, items, limit, busy, uploading, onUpload, onChange }: {
  media: ExpertMedia;
  items: Reference[];
  limit: number;
  busy: boolean;
  uploading: boolean;
  onUpload: (files: File[]) => void;
  onChange: (items: Reference[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Reference>();
  const video = media === 'video';
  const [previewFailed, setPreviewFailed] = useState(false);
  useEffect(() => {
    if (!preview) setPreviewFailed(false);
  }, [preview]);
  return (
    <section className="expert-field" aria-label={video ? '参考视频' : '拆解参考'}>
      <div className="expert-row"><strong>{video ? '参考视频' : '拆解参考'} <small>必填</small></strong>
        {!video && <small>{items.length} 张</small>}</div>
      {video && items[0] && <div className="expert-video-file">
        <VideoCameraOutlined aria-hidden="true" /><span title={items[0].name}>{items[0].name}</span>
        <button type="button" onClick={() => setPreview(items[0])}>预览</button>
        <button type="button" aria-label="移除参考视频" className="expert-icon-button" disabled={busy}
          onClick={() => onChange([])}><CloseOutlined /></button>
      </div>}
      {!video && items.length > 0 && <div className="expert-reference-grid">
        {items.map((item, i) => <div className="expert-reference" key={item.id}>
          <button type="button" className="expert-thumb" aria-label={`预览 ${item.name}`}
            onClick={() => setPreview(item)}>
            <img src={referenceUrl(item)} alt="" /><span>{i + 1}</span>
          </button>
          <small title={item.name}>{item.name}</small>
          <div className="expert-inline">
            <button type="button" className="expert-icon-button" aria-label={`提前第 ${i + 1} 张参考图`}
              disabled={busy || i === 0} onClick={() => onChange(moveItem(items, i, i - 1))}><ArrowLeftOutlined /></button>
            <button type="button" className="expert-icon-button" aria-label={`延后第 ${i + 1} 张参考图`}
              disabled={busy || i === items.length - 1} onClick={() => onChange(moveItem(items, i, i + 1))}><ArrowRightOutlined /></button>
            <button type="button" className="expert-icon-button" aria-label={`移除第 ${i + 1} 张参考图`}
              disabled={busy} onClick={() => onChange(items.filter((row) => row.id !== item.id))}><CloseOutlined /></button>
          </div>
        </div>)}
      </div>}
      <div className="expert-inline">
        <button type="button" disabled={busy || (limit > 1 && items.length >= limit)}
          onClick={() => input.current?.click()}>
          <PlusOutlined aria-hidden="true" /> {uploading ? '正在上传…' :
            video ? items.length ? '替换视频' : '上传参考视频' : limit === 1 && items.length ? '替换参考图' : '上传参考图'}
        </button>
        <input ref={input} type="file" hidden aria-label={video ? '选择参考视频文件' : '选择参考图片文件'}
          accept={video ? 'video/mp4,.mp4' : 'image/jpeg,image/png,image/webp'}
          multiple={!video && limit > 1} onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            if (files.length) onUpload(files);
          }} />
      </div>
      <small>{video ? '支持 MP4，最大 45 MB。参考镜头、运镜和节奏。' :
        limit === 1 ? '支持 JPG、PNG、WebP，单张最大 10 MB。' :
        '可上传有序分图或一张清晰的详情页长截图，最多 8 张。'}</small>
      {preview && <Modal title={preview.name} onClose={() => setPreview(undefined)} className="expert-dialog">
        <div className="expert-dialog-body">
          {previewFailed ? <p role="alert">素材暂时无法预览。</p> : video ? (
            <video className="expert-media-preview" src={referenceUrl(preview)} controls playsInline
              onError={() => setPreviewFailed(true)} />
          ) : <img className="expert-media-preview" src={referenceUrl(preview) + '?detailed=true'}
            alt={preview.name} onError={() => setPreviewFailed(true)} />}
        </div>
      </Modal>}
    </section>
  );
}
