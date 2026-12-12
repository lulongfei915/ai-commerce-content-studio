import { useEffect, useRef, useState } from 'react';
import { PictureOutlined } from '@ant-design/icons';

import { uploadMedia } from '../../shared/api/upload';
import type { Task } from '../tasks/api';
import { photoPreviewUrl } from '../products/preview';
import { actionError } from './api';
import type { PromptImageBinding } from './batch-prompt-import';
import { CreationAssetLibrary } from './CreationAssetLibrary';
import { QuickMaterialMenu, QuickPhotoPicker } from './QuickMaterials';
import { ReferenceThumbnail } from './ReferenceThumbnail';

export type ImportBinding = { input: PromptImageBinding; label: string; preview?: string; file?: File };
export type ImportBindings = Record<number, ImportBinding>;

function BindingThumbnail({ binding }: { binding: ImportBinding }) {
  const [local, setLocal] = useState<string>();
  useEffect(() => {
    if (!binding.file) return;
    const url = URL.createObjectURL(binding.file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [binding.file]);
  return <ReferenceThumbnail src={binding.preview ?? local} />;
}

export function PromptImportBindings({ needs, taskId, product, token, disabled, bindings, defaults, onChange, onBusy }: {
  needs: [number, number][];
  taskId: string;
  product?: Task['products'][number];
  token: string;
  disabled: boolean;
  bindings: ImportBindings;
  defaults?: Record<number, Pick<ImportBinding, 'label' | 'preview'>>;
  onChange: (number: number, bind?: ImportBinding) => void;
  onBusy: (busy: boolean) => void;
}) {
  const [picker, setPicker] = useState<{ number: number; kind: 'photos' | 'library' }>();
  const [uploading, setUploading] = useState<number>();
  const [issue, setIssue] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<number>();

  async function upload(file: File, number: number) {
    setIssue('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setIssue('参考图支持 10 MB 以内的 JPG、PNG 或 WebP。');
      return;
    }
    setUploading(number);
    onBusy(true);
    try {
      const source_id = await uploadMedia(file, token);
      onChange(number, { input: { number, kind: 'upload', usage: 'expression', source_id }, label: file.name, file });
    } catch (cause) {
      setIssue(actionError(cause));
    } finally {
      setUploading(undefined);
      onBusy(false);
    }
  }

  function chooseUpload(number: number) {
    target.current = number;
    setPicker(undefined);
    input.current?.click();
  }

  if (!needs.length) return null;
  return (
    <section className="prompt-import-bindings" aria-label="编号参考图">
      {needs.map(([number, count]) => {
        const binding = bindings[number];
        const shared = defaults?.[number];
        const assigned = binding ?? shared;
        return (
          <div key={number} className={`prompt-import-binding${assigned ? '' : ' prompt-import-binding-missing'}`}>
            {binding ? <BindingThumbnail key={binding.input.source_id} binding={binding} />
              : shared ? <ReferenceThumbnail src={shared.preview} />
              : <span className="prompt-import-binding-icon"><PictureOutlined aria-hidden="true" /></span>}
            <div className="prompt-import-binding-copy"><div><strong>@图{number}</strong><span>{count} 项共用</span></div>
              {(assigned || uploading === number) && <small>{uploading === number ? '上传中…' : assigned?.label}</small>}
            </div>
            <QuickMaterialMenu label={assigned ? '更换' : '选择参考图'} ariaLabel={`${assigned ? '更换参考图' : '选择参考图'} @图${number}`}
              disabled={disabled || !product || uploading !== undefined}
              onPhotos={() => setPicker({ number, kind: 'photos' })}
              onLibrary={() => setPicker({ number, kind: 'library' })}
              onUpload={() => chooseUpload(number)} />
            {binding && <button type="button" className="prompt-import-text-button" aria-label={`移除 @图${number} 的绑定`}
              disabled={disabled} onClick={() => onChange(number)}>移除</button>}
          </div>
        );
      })}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          const number = target.current;
          if (file && number !== undefined) void upload(file, number);
        }} />
      {issue && <p role="alert" className="work-error">{issue}</p>}
      {product && picker?.kind === 'photos' && <QuickPhotoPicker product={product} references={[]}
        busy={false} single onClose={() => setPicker(undefined)} onUpload={() => chooseUpload(picker.number)}
        onAdd={([photo]) => {
          const number = picker.number;
          onChange(number, {
            label: `商品实拍 ${product.photos.indexOf(photo) + 1}`,
            preview: photoPreviewUrl(product.id, photo.file_id),
            input: { number, kind: 'upload', usage: 'product', source_id: photo.file_id, file_version: photo.version },
          });
          setPicker(undefined);
        }} />}
      {product && picker?.kind === 'library' && <CreationAssetLibrary taskId={taskId} productId={product.id}
        sku={product.sku} video={false} onClose={() => setPicker(undefined)}
        onAdd={(asset) => {
          onChange(picker.number, {
            label: asset.name,
            preview: asset.thumbnail,
            input: { number: picker.number, usage: 'expression', ...asset.source },
          });
          setPicker(undefined);
        }} />}
    </section>
  );
}
