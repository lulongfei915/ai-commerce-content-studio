import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRightOutlined,
  CloseOutlined,
  PlusOutlined,
  LoadingOutlined,
} from '@ant-design/icons';

import { ApiError } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { createProduct, updateFacts, uploadPhoto } from './api';
import type { Category, Facts, Product } from './api';
import { photoPreviewUrl } from './preview';
import { specificationKey, specificationLabel, specificationText } from './specification';
import './products.css';

type Props = {
  categories: Category[];
  token: string;
  product?: Product;
  inSetup?: boolean;
  onClose: () => void;
  onSave: (product: Product, start: boolean) => void;
};

type ErrorField = 'name' | 'sku' | 'confirmed';
type FieldErrors = Partial<Record<ErrorField, string>>;

export function ProductEditor({ categories, product, token, inSetup, onClose, onSave }: Props) {
  const [category, setCategory] = useState<Category['id']>(product?.category ?? categories[0].id);
  const originalSpecification = specificationText(
    product,
    categories.find((item) => item.id === product?.category),
  );
  const [specification, setSpecification] = useState(originalSpecification);
  const [existingPhotos, setExistingPhotos] = useState(product?.photos ?? []);
  const [files, setFiles] = useState<File[]>([]);
  const [uploads, setUploads] = useState<Map<File, string>>(() => new Map());
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const pendingFocus = useRef<ErrorField | null>(null);
  const errorId = useId();
  const [preview, setPreview] = useState<{ url: string; name: string } | null>(null);
  const [removed, setRemoved] = useState<
    { index: number; photo: Product['photos'][number] } | { index: number; file: File } | null
  >(null);
  const [uploading, setUploading] = useState<File | null>(null);
  const [failed, setFailed] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const count = existingPhotos.length + files.length;
  const value = specification.trim();
  const filled: Facts =
    product && value === originalSpecification.trim()
      ? product.facts
      : value
        ? { [specificationKey]: { value, evidence: '录入人已核对商品信息' } }
        : {};
  const needsConfirmation = count > 0 || Object.keys(filled).length > 0;

  useLayoutEffect(() => {
    const field = pendingFocus.current;
    if (busy || !field || !fieldErrors[field]) return;
    pendingFocus.current = null;
    const input = formRef.current?.elements.namedItem(field);
    if (input instanceof HTMLInputElement) input.focus();
  }, [busy, fieldErrors]);

  function showFieldErrors(errors: FieldErrors, first: ErrorField) {
    pendingFocus.current = first;
    setFieldErrors(errors);
  }

  function clearFieldError(field: ErrorField) {
    setFieldErrors((current) => (current[field] ? { ...current, [field]: undefined } : current));
  }

  function fieldErrorProps(field: ErrorField) {
    const invalid = Boolean(fieldErrors[field]) && (field !== 'confirmed' || needsConfirmation);
    return {
      'aria-invalid': invalid || undefined,
      'aria-describedby': invalid ? `${errorId}-${field}` : undefined,
    };
  }

  function renderFieldError(field: ErrorField) {
    if (!fieldErrorProps(field)['aria-invalid']) return null;
    return (
      <p className="product-field-error" id={`${errorId}-${field}`}>
        {fieldErrors[field]}
      </p>
    );
  }

  function renderRequiredField(field: 'name' | 'sku', label: string, maxLength: number, placeholder: string) {
    return (
      <div className="product-field">
        <label>
          <span>
            {label}
            <span className="product-required-mark" aria-hidden="true" />
          </span>
          <input
            name={field}
            required
            maxLength={maxLength}
            placeholder={placeholder}
            {...fieldErrorProps(field)}
            onChange={(event) => {
              if (event.target.value.trim()) clearFieldError(field);
            }}
          />
        </label>
        {renderFieldError(field)}
      </div>
    );
  }

  function addFiles(next: File[]) {
    if (busy || !next.length) return;
    if (
      count + next.length > 8 ||
      next.some(
        (file) =>
          !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
          file.size > 10 * 1024 * 1024 ||
          !file.size,
      )
    ) {
      setError('实拍最多 8 张，每张须为 10 MB 以内的 JPG、PNG 或 WebP。');
      return;
    }
    setFiles((current) => [...current, ...next]);
    setError('');
    setConfirmed(false);
  }

  function undoRemoval() {
    if (!removed || count >= 8 || busy) return;
    const { index } = removed;
    if ('photo' in removed) {
      setExistingPhotos((current) => [
        ...current.slice(0, index),
        removed.photo,
        ...current.slice(index),
      ]);
    } else {
      setFiles((current) => [...current.slice(0, index), removed.file, ...current.slice(index)]);
    }
    setRemoved(null);
    setConfirmed(false);
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const start = submitter?.getAttribute('value') === 'start';
    const name = String(form.get('name') ?? '').trim();
    const sku = String(form.get('sku') ?? '').trim();
    setError('');
    if (!product && (!name || !sku)) {
      const errors: FieldErrors = {};
      if (!name) errors.name = '请输入商品名称';
      if (!sku) errors.sku = '请输入 SKU 编码';
      showFieldErrors(errors, !name ? 'name' : 'sku');
      return;
    }
    if (needsConfirmation && !confirmed) {
      showFieldErrors({ confirmed: '请核对并确认已填写的事实和实拍。' }, 'confirmed');
      return;
    }
    setFieldErrors({});
    setBusy(true);
    setFailed(null);
    try {
      const photo_ids = existingPhotos.map((photo) => photo.file_id);
      for (const file of files) {
        let id = uploads.get(file);
        if (!id) {
          setUploading(file);
          try {
            id = await uploadPhoto(file, token);
          } catch (cause) {
            setFailed(file);
            throw cause;
          } finally {
            setUploading(null);
          }
        }
        setUploads((current) => new Map(current).set(file, id));
        photo_ids.push(id);
      }
      const saved = product
        ? await updateFacts(
            product.id,
            { expected_version: product.version, facts: filled, photo_ids },
            token,
          )
        : await createProduct({ name, sku, category, facts: filled, photo_ids }, token);
      onSave(saved, start);
    } catch (cause) {
      if (!product && cause instanceof ApiError && cause.code === 'product_sku_duplicate')
        showFieldErrors({ sku: '此 SKU 已存在，请修改编码或选择已有商品。' }, 'sku');
      else if (cause instanceof ApiError && cause.code === 'version_conflict')
        setError('资料已被更新。请关闭并重新打开，再核对已保存的内容。');
      else if (cause instanceof ApiError && cause.status === 422)
        setError('资料未通过校验，请检查字段与实拍。');
      else
        setError(
          cause instanceof Error && !(cause instanceof ApiError)
            ? cause.message
            : '商品未保存，请重试。',
        );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={product ? '编辑商品资料' : '添加新商品'} onClose={onClose} busy={busy}
      viewport>
      <form
        ref={formRef}
        className="product-editor"
        noValidate
        onSubmit={(event) => {
          void save(event);
        }}
      >
        <div className="product-dialog-body">
          <fieldset disabled={busy} className="work-form product-fields">
            <section
              className={`new-product-photos${count === 0 ? ' is-empty' : ''}${dragging ? ' is-dragging' : ''}`}
              aria-label="商品实拍"
              onDragOver={(event) => {
                if (!event.dataTransfer.types.includes('Files')) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = busy || count >= 8 ? 'none' : 'copy';
                setDragging(!busy && count < 8);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null))
                  setDragging(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                addFiles(Array.from(event.dataTransfer.files));
              }}
            >
              <div className="new-product-photo-info">
                <div className="new-product-photo-heading">
                  <strong>商品实拍</strong>
                  <small className="work-muted" role="status">
                    已选 {count} / 8
                  </small>
                </div>
                <div className="product-photo-hint">
                  <small className="work-muted">JPG / PNG / WebP，≤ 10 MB/张</small>
                  {removed && (
                    <span className="product-photo-undo" role="status">
                      已移除图片
                      <button type="button" onClick={undoRemoval} disabled={count >= 8}>
                        撤销
                      </button>
                    </span>
                  )}
                </div>
              </div>
              <ul aria-label="所选实拍与上传">
                {product &&
                  existingPhotos.map((photo, index) => (
                    <li key={photo.file_id}>
                      <PhotoThumbnail
                        url={photoPreviewUrl(product.id, photo.file_id)}
                        previewUrl={photoPreviewUrl(product.id, photo.file_id, true)}
                        name={`实拍 ${index + 1}`}
                        removeLabel={`移除实拍 ${index + 1}`}
                        onPreview={setPreview}
                        onRemove={() => {
                          setRemoved({ index, photo });
                          setExistingPhotos((current) =>
                            current.filter((item) => item.file_id !== photo.file_id),
                          );
                          setConfirmed(false);
                        }}
                      />
                    </li>
                  ))}
                {files.map((file, index) => (
                  <li key={`${file.name}-${file.lastModified}-${index}`}>
                    <LocalPhoto
                      file={file}
                      onPreview={setPreview}
                      onRemove={() => {
                        setRemoved({ index, file });
                        setFiles((current) => current.filter((_, i) => i !== index));
                        if (failed === file) setFailed(null);
                        setConfirmed(false);
                      }}
                      uploading={uploading === file}
                      failed={failed === file}
                    />
                  </li>
                ))}
                <li hidden={count >= 8}>
                  <label className="product-upload">
                    <PlusOutlined aria-hidden="true" />
                    <strong>添加图片</strong>
                    <input
                      aria-label="上传商品实拍"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      disabled={busy || count >= 8}
                      onChange={(event) => {
                        const next = Array.from(event.target.files ?? []);
                        event.target.value = '';
                        addFiles(next);
                      }}
                    />
                  </label>
                </li>
              </ul>
            </section>
            {!product && renderRequiredField('name', '商品名称', 80, '例如：轻行低帮运动鞋')}
            <div className="product-field-row">
              {!product && renderRequiredField('sku', 'SKU 编码', 60, '例如 NEW-001')}
              <label>
                商品品类
                <select
                  value={category}
                  disabled={Boolean(product)}
                  onChange={(event) => {
                    setCategory(event.target.value as Category['id']);
                    setConfirmed(false);
                  }}
                >
                  {categories.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="product-specification">
              <span>{specificationLabel} <small className="work-muted" aria-hidden="true">选填</small></span>
              <textarea
                aria-label={specificationLabel}
                rows={2}
                maxLength={500}
                value={specification}
                placeholder="例如：米白色、低帮、36–44 码"
                onChange={(event) => {
                  setSpecification(event.target.value);
                  setConfirmed(false);
                }}
              />
            </label>
            <div className="product-field product-confirmation">
              <label className="work-check">
                <input
                  name="confirmed"
                  type="checkbox"
                  checked={confirmed}
                  {...fieldErrorProps('confirmed')}
                  onChange={(event) => {
                    setConfirmed(event.target.checked);
                    if (event.target.checked) clearFieldError('confirmed');
                  }}
                />
                我已核对实拍和上述商品信息
              </label>
              {renderFieldError('confirmed')}
            </div>
          </fieldset>
        </div>
        {error && (
          <p className="work-error" role="alert">
            {error}
          </p>
        )}
        <footer className="product-dialog-footer">
          <button type="button" disabled={busy} onClick={onClose}>
            {inSetup ? '返回选择' : '取消'}
          </button>
          <button
            type="submit"
            className={product || inSetup ? 'work-primary' : undefined}
            disabled={busy}
          >
            {busy ? '保存中…' : inSetup ? '保存并选中' : '保存商品'}
          </button>
          {!product && !inSetup && (
            <button type="submit" className="work-primary" value="start" disabled={busy}>
              <ArrowRightOutlined aria-hidden="true" /> 保存并开始制作
            </button>
          )}
        </footer>
      </form>
      {preview && (
        <Modal
          title={preview.name}
          className="product-photo-preview"
          viewport
          dismissOnBackdrop
          onClose={() => setPreview(null)}
        >
          <img src={preview.url} alt={preview.name} />
        </Modal>
      )}
    </Modal>
  );
}

type ThumbnailProps = {
  url: string;
  previewUrl?: string;
  name: string;
  removeLabel: string;
  onPreview: (preview: { url: string; name: string }) => void;
  onRemove: () => void;
  uploading?: boolean;
  failed?: boolean;
};

function PhotoThumbnail({
  url,
  previewUrl = url,
  name,
  removeLabel,
  onPreview,
  onRemove,
  uploading,
  failed,
}: ThumbnailProps) {
  return (
    <>
      <button
        type="button"
        className="product-photo-image"
        aria-label={`预览 ${name}`}
        title={`预览 ${name}`}
        onClick={() => onPreview({ url: previewUrl, name })}
        disabled={!url}
      >
        {url && <img src={url} alt={name} />}
      </button>
      <button
        type="button"
        className="product-photo-remove"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
      >
        <CloseOutlined aria-hidden="true" />
      </button>
      {uploading && (
        <span className="product-photo-state" role="status">
          <LoadingOutlined aria-hidden="true" /> 上传中
        </span>
      )}
      {failed && (
        <span className="product-photo-state is-failed" role="status">
          上传失败，请重新保存
        </span>
      )}
    </>
  );
}

function LocalPhoto({
  file,
  ...props
}: Omit<ThumbnailProps, 'url' | 'name' | 'removeLabel'> & { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);
  return <PhotoThumbnail {...props} url={url} name={file.name} removeLabel={`移除 ${file.name}`} />;
}
