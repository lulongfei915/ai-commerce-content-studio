import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { EditOutlined, FileTextOutlined, PictureOutlined } from '@ant-design/icons';

import { ApiError, apiWrite } from '../../shared/api/client';
import { Modal } from '../../shared/ui/Modal';
import { purposeLabel, taskProductName, type Task } from '../tasks/api';
import { defaultVideo, defaults, loadCapabilities, type Capabilities, type Draft, type VideoParameters } from './api';
import {
  importError, maxPromptLength, missingImages, neededImages, previewPromptDocument, promptDocumentAccept, promptExcerpt,
  syncImageRatio, type PromptDocument, type PromptImageSize, type PromptImportInput,
} from './batch-prompt-import';
import type { BatchMedia } from './BatchTabs';
import { publicBatchImageLimit, publicImagePreview } from './batch-reference-images';
import { selectableImageSizes } from './imageOptions';
import { PromptImportBindings, type ImportBindings } from './PromptImportBindings';
import type { BatchConfig } from './useBatchProgress';
import { VideoFields } from './VideoFields';

export type PromptImportContext = {
  task: Task;
  path: string;
  token: string;
  beforeWrite: () => Promise<Draft | undefined>;
  onSaved: (items: Draft[], publicImagesUpdated?: boolean) => void;
};

type DialogProps = PromptImportContext & {
  file: File;
  media: BatchMedia;
  config?: BatchConfig;
  available: number;
  trigger: HTMLElement;
  onClose: () => void;
};

type FormProps = Omit<DialogProps, 'file' | 'trigger'> & { document: PromptDocument; working: boolean;
  onBusy: (busy: boolean) => void };
type PreviewRow = PromptDocument['items'][number] & { chosen: boolean; ratio?: PromptImageSize['ratio'] };

function DocumentExample() {
  return <div className="prompt-import-example">
    <p>支持编号列表、标题下的提示词代码块，以及单图提示词专家文档。</p>
    <code>0. 白底商品图，产品居中。<br />1. 参考@图1，展示使用场景。</code>
    <code>## 商品卖点图<br />{'```text'}<br />生成一张商品卖点图，保留文案和排版。<br />{'```'}</code>
  </div>;
}

export function BatchPromptImportDialog({ file, trigger, onClose, ...props }: DialogProps) {
  const [source, setSource] = useState(file);
  const [document, setDocument] = useState<PromptDocument>();
  const [readingError, setReadingError] = useState('');
  const [working, setWorking] = useState(false);
  const replacement = useRef<HTMLInputElement>(null);
  const { path, token, media } = props;
  const noun = media === 'image' ? '图片项' : '视频项';

  useEffect(() => {
    const request = new AbortController();
    void previewPromptDocument(path, token, source, request.signal)
      .then((value) => { if (!request.signal.aborted) setDocument(value); })
      .catch((cause: unknown) => { if (!request.signal.aborted) setReadingError(importError(cause)); });
    return () => request.abort();
  }, [source, path, token]);

  return (
    <Modal title={`确认导入${noun}`} className="prompt-import-dialog studio-dialog-plain-close"
      viewport busy={working} returnFocusTo={trigger} onClose={onClose}>
      <div className="prompt-import-file">
        <div><span className="prompt-import-filename"><FileTextOutlined aria-hidden="true" />
          <span title={source.name}>{source.name}</span></span>
          {!document && <small>Markdown（.md）或 Word（.docx） · 最大 5 MB</small>}</div>
        <button type="button" className="prompt-import-text-button" data-initial-focus onClick={() => replacement.current?.click()}
          disabled={working}>更换文档</button>
        <input type="file" accept={promptDocumentAccept} ref={replacement} hidden aria-label="更换提示词文档"
          onChange={(event) => {
            const next = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!next) return;
            setDocument(undefined);
            setReadingError('');
            setSource(next);
          }} />
      </div>
      {document ? <PromptImportForm {...props} document={document} working={working} onBusy={setWorking} onClose={onClose} />
        : <>
          <div className="prompt-import-scroll">
            {readingError ? <><p role="alert" className="work-error">{readingError}</p><DocumentExample /></>
              : <p role="status">正在识别提示词…</p>}
          </div>
          <footer className="prompt-import-footer work-actions">
            <button type="button" onClick={onClose}>取消</button>
          </footer>
        </>}
    </Modal>
  );
}

function PromptImportForm({
  task, path, token, media, config, document, available, working, onBusy, beforeWrite, onSaved, onClose,
}: FormProps) {
  const image = media === 'image';
  const noun = image ? '图片项' : '视频项';
  const [rows, setRows] = useState<PreviewRow[]>(() => document.items.map((item) => ({ ...item, chosen: true })));
  const [expanded, setExpanded] = useState<number>();
  const editor = useRef<HTMLDivElement>(null);
  const [productChoice, setProductChoice] = useState('');
  const [slotChoice, setSlotChoice] = useState('');
  const [sizeChoice, setSizeChoice] = useState('');
  const [videoChoice, setVideoChoice] = useState<Partial<VideoParameters>>({});
  const [bindings, setBindings] = useState<ImportBindings>({});
  const [shareImages, setShareImages] = useState(true);
  const [extraImage, setExtraImage] = useState(false);
  const [caps, setCaps] = useState<Capabilities>();
  const [capsError, setCapsError] = useState(false);

  useLayoutEffect(() => {
    editor.current?.scrollIntoView?.({ block: 'nearest' });
  }, [expanded]);
  const [retryCaps, setRetryCaps] = useState(0);
  const [limit, setLimit] = useState<number>();
  const [error, setError] = useState('');
  const request = useRef<{ key: string; payload: string }>();
  const saving = useRef(false);

  useEffect(() => {
    if (!image) return;
    const controller = new AbortController();
    void loadCapabilities(controller.signal)
      .then((data) => { if (!controller.signal.aborted) setCaps(data); })
      .catch(() => { if (!controller.signal.aborted) setCapsError(true); });
    return () => controller.abort();
  }, [image, retryCaps]);

  const positions = task.positions.filter((item) => (item.purpose === 'video') === !image);
  const products = task.products.filter((item) => positions.some((placement) => placement.product_id === item.id));
  const product = products.find((item) => item.id === productChoice) ?? (products.length === 1 ? products[0] : undefined);
  const productPositions = positions.filter((item) => item.product_id === product?.id);
  const preferredPurpose = image ? 'main' : 'video';
  const purpose = productPositions.find((item) => item.purpose === preferredPurpose)?.purpose
    ?? productPositions[0]?.purpose;
  const slots = productPositions.filter((item) => item.purpose === purpose);
  const slot = slots.find((item) => item.id === slotChoice)
    ?? slots.find((item) => item.status !== 'adopted') ?? slots[0];
  const fixed = slot?.ratio && slot.resolution ? slot : undefined;
  const images = caps?.models?.find((model) => model.model === (config?.model ?? defaults.model)
    && model.provider === (config?.provider ?? defaults.provider))?.sizes
    ?? caps?.sizes ?? [];
  const sizeKey = (value: { ratio?: string | null; resolution?: string | null }) =>
    `${value.ratio}|${value.resolution}`;
  const supported = fixed ? images.filter((size) => sizeKey(size) === sizeKey(fixed)) : selectableImageSizes(images);
  const sizes = supported.flatMap<PromptImageSize>(({ ratio, resolution }) =>
    ratio === '1:1' || ratio === '3:4' || ratio === '4:3' || ratio === '9:16' || ratio === '16:9'
      ? [{ ratio, resolution }] : []);
  const preferred = sizeChoice || sizeKey({ ratio: config?.ratio ?? defaults.ratio, resolution: config?.resolution ?? defaults.resolution });
  const size = sizes.find((value) => sizeKey(value) === preferred) ?? sizes[0];
  const videoDefaults = { ...defaultVideo, count: config?.count ?? 1,
    ...(fixed ? { ratio: fixed.ratio, resolution: fixed.resolution, duration: fixed.duration ?? defaultVideo.duration } : {}),
  } as VideoParameters;
  const video = { ...videoDefaults, ...videoChoice };
  const currentConfig = fixed ? [fixed.ratio, fixed.resolution, !image && fixed.duration && `${fixed.duration} 秒`].filter(Boolean).join(' · ') : '';
  const videoConflict = !image && fixed && (
    video.ratio !== videoDefaults.ratio || video.resolution !== videoDefaults.resolution || video.duration !== videoDefaults.duration
  );
  const specConflict = Boolean((image && caps && fixed && !size) || videoConflict);
  const format = (row: PreviewRow) => size && row.ratio !== size.ratio
    ? syncImageRatio(row.prompt, size.ratio) : row.prompt;
  const selections = rows.filter((row) => row.chosen);
  const needs = neededImages(selections.map((row) => missingImages(row.prompt)));
  const shared = (config?.reference_images ?? []).filter((ref) => !ref.product_id || ref.product_id === product?.id);
  const required = needs.length ? needs : extraImage ? [[1, selections.length] as [number, number]] : [];
  const selectedBindings = required.flatMap(([number]) => bindings[number] ? [bindings[number].input] : []);
  const updatePublicImages = (!needs.length || shareImages) && selectedBindings.length > 0;
  const publicLimit = updatePublicImages && new Set([
    ...(config?.reference_images ?? []).map((ref) => ref.number), ...selectedBindings.map((item) => item.number),
  ]).size > publicBatchImageLimit;
  const incomplete = selections.filter((row) => missingImages(row.prompt).some((number) =>
    !bindings[number] && !shared.some((ref) => ref.number === number))).length;
  const blank = selections.some((row) => !row.prompt.trim());
  const tooLong = selections.some((row) => [...format(row)].length > maxPromptLength);
  const remaining = limit ?? available;
  const overLimit = selections.length > remaining;
  const issue = error || (overLimit ? `当前最多可再添加 ${remaining} 个待提交项，请调整勾选。` : '')
    || (publicLimit ? `公共设置最多保存 ${publicBatchImageLimit} 张参考图。${needs.length ? '可取消同步，仅为本次导入绑定参考图。' : ''}` : '');
  const canAdd = slot && !(working || specConflict || blank || tooLong || overLimit || publicLimit)
    && (!image || size) && selections.length;

  function changeScope() {
    setSlotChoice('');
    setSizeChoice('');
    setVideoChoice({});
    setBindings({});
    setExtraImage(false);
    setShareImages(true);
    setError('');
  }

  function editRow(index: number, changes: Partial<PreviewRow>) {
    setRows((previous) => previous.map((item, i) => i === index ? { ...item, ...changes } : item));
    setError('');
  }

  async function submit() {
    if (saving.current || !canAdd || !slot) return;
    const data: Omit<PromptImportInput, 'idempotency_key'> = {
      filename: document.filename, position_id: slot.id,
      update_public_images: updatePublicImages,
      items: selections.map((item) => ({ number: item.number, prompt: format(item) })),
      ...(size && image ? { image_size: size } : {}),
      ...(!image && Object.keys(videoChoice).length ? { video_parameters: videoChoice } : {}),
      bindings: selectedBindings,
    };
    const payload = JSON.stringify(data);
    if (request.current?.payload !== payload) request.current = { key: crypto.randomUUID(), payload };
    saving.current = true;
    onBusy(true);
    setError('');
    try {
      await beforeWrite();
      onSaved(await apiWrite<Draft[]>(path, token, { ...data, idempotency_key: request.current.key }), updatePublicImages);
    } catch (cause) {
      if (cause instanceof ApiError && cause.available !== undefined) setLimit(cause.available);
      setError(importError(cause));
    } finally {
      saving.current = false;
      onBusy(false);
    }
  }

  return <>
    <div className="prompt-import-scroll">
      <fieldset className="prompt-import-settings" disabled={working}>
        {products.length === 1 ? <div className="prompt-import-scope"><span>商品 / SKU</span>
          <strong>{taskProductName(task, product)}</strong><small>{product?.sku}</small></div>
          : <label>商品（SKU）
          <select value={product?.id ?? ''} onChange={(event) => {
            setProductChoice(event.target.value);
            changeScope();
          }}>
            <option value="" disabled>选择商品</option>
            {products.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}
          </select>
        </label>}
        {purpose && <div className="prompt-import-scope"><span>用途</span>
          <strong>{purposeLabel[purpose]}</strong></div>}
        {slots.length > 1 && <label>交付位置
          <select value={slot?.id ?? ''} onChange={(event) => {
            const next = event.target.value;
            changeScope();
            setSlotChoice(next);
          }}>
            <option value="" disabled>选择交付位置</option>
            {slots.map((item) => <option key={item.id} value={item.id}>
              {item.module || purposeLabel[item.purpose]}{item.sequence ? ` · ${item.sequence}` : ''}
              {item.ratio ? ` · ${item.ratio} · ${item.resolution}` : ''}
            </option>)}
          </select>
        </label>}
        {image ? <label>图片画幅
          <span className="prompt-import-image-size">
            <PictureOutlined aria-hidden="true" />
            {fixed && size ? <input type="text" readOnly value={`${size.ratio} · ${size.resolution}`} />
              : <select disabled={!size} value={size ? sizeKey(size) : ''} onChange={(event) => {
                setSizeChoice(event.target.value);
                setError('');
              }}>
                {!size && <option value="">{caps ? '无可用规格' : '正在读取规格…'}</option>}
                {sizes.map((option) => <option key={sizeKey(option)} value={sizeKey(option)}>
                  {option.ratio} · {option.resolution}
                </option>)}
              </select>}
          </span>
        </label> : <VideoFields value={video} onChange={(next) => {
          setVideoChoice(Object.fromEntries(Object.entries(next).filter(
            ([key, value]) => value !== videoDefaults[key as keyof VideoParameters],
          )));
          setError('');
        }} />}
      </fieldset>
      {products.length === 0 && <p role="alert" className="work-error">请先补齐当前任务的商品和用途。</p>}
      {currentConfig && <p className={specConflict ? 'work-error' : 'work-muted'} role={specConflict ? 'alert' : undefined}>
        该交付位置要求 {currentConfig}。{specConflict && '请选择兼容的规格或交付位置。'}
      </p>}
      {capsError && <p className="work-error" role="alert">图片规格读取失败。 <button type="button"
        onClick={() => { setCapsError(false); setRetryCaps((value) => value + 1); }}>重试</button></p>}
      {!needs.length && !extraImage && <button type="button" className="prompt-import-text-button prompt-import-extra"
        disabled={working || !product || !selections.length} onClick={() => setExtraImage(true)}>添加共用参考图</button>}
      <PromptImportBindings needs={required} taskId={task.id} product={product} token={token} disabled={working}
        bindings={bindings} onBusy={onBusy} defaults={Object.fromEntries(shared.map((ref) => [ref.number, {
          label: `${ref.label} · 公共设置`, preview: publicImagePreview(path.slice(0, -'/prompt-imports'.length), ref),
        }]))} onChange={(number, binding) => {
          setBindings((previous) => {
            const next = { ...previous };
            if (binding) next[number] = binding;
            else delete next[number];
            return next;
          });
          setError('');
        }} />
      {selectedBindings.length > 0 && <label className="work-check prompt-import-sync">
        <input type="checkbox" checked={!needs.length || shareImages} disabled={working || !needs.length}
          onChange={(event) => setShareImages(event.target.checked)} />
        同步到公共设置（替换同编号参考图）
      </label>}
      <div className="prompt-import-list">
        <div className="prompt-import-list-heading">
          <label>
            <input type="checkbox" aria-label="全选提示词" checked={selections.length === rows.length} disabled={working}
              ref={(node) => { if (node) node.indeterminate = selections.length > 0 && selections.length < rows.length; }}
              onChange={(event) => {
                const chosen = event.target.checked;
                setRows((previous) => previous.map((row) => ({ ...row, chosen })));
                setError('');
              }} />
            <strong>识别到 {rows.length} 条提示词</strong>
          </label><span>参考图</span>
        </div>
        <ul>
          {rows.map((row, index) => {
            const prompt = format(row);
            const numbers = missingImages(prompt);
            const empty = !prompt.trim();
            const length = [...prompt].length;
            const long = length > maxPromptLength;
            const excerpt = promptExcerpt(prompt);
            return <li key={index} className={expanded === index ? 'prompt-import-expanded' : undefined}>
              <div className="prompt-import-item">
                <input type="checkbox" disabled={working} checked={row.chosen} aria-label={`选择第 ${row.number} 条`}
                  onChange={(event) => editRow(index, { chosen: event.target.checked })} />
                <span className="prompt-import-number">{row.number}</span>
                <div className="prompt-import-copy" title={prompt.slice(0, 120)}>
                  <strong>{excerpt.title}</strong>
                  {excerpt.summary && <span className="prompt-import-summary">{excerpt.summary}</span>}
                </div>
                <small className={empty || long ? 'prompt-import-warning' : 'prompt-import-refs'}>
                  {empty ? '待补写' : long ? '超过 6,000 字符' :
                    numbers.length ? numbers.map((number) => <span key={number}>@图{number}</span>) : '—'}
                </small>
                <button type="button" className="prompt-import-text-button" aria-label={`编辑第 ${row.number} 条提示词`}
                  aria-expanded={expanded === index} aria-controls={`prompt-import-editor-${index}`}
                  onClick={() => setExpanded(expanded === index ? undefined : index)}>
                  <EditOutlined aria-hidden="true" />{expanded === index ? '收起' : '编辑'}
                </button>
              </div>
              {expanded === index && <div ref={editor} className="prompt-import-editor" id={`prompt-import-editor-${index}`}>
                <div className="prompt-import-editor-heading">
                  <label htmlFor={`prompt-import-text-${index}`}>完整提示词</label>
                  <span id={`prompt-import-length-${index}`} className={long ? 'prompt-import-warning' : undefined}>
                    {length.toLocaleString('zh-CN')} / {maxPromptLength.toLocaleString('zh-CN')}
                  </span>
                </div>
                <textarea id={`prompt-import-text-${index}`} aria-label={`第 ${row.number} 条提示词`} value={prompt} rows={5}
                  aria-describedby={`prompt-import-length-${index}`} aria-invalid={long || undefined}
                  disabled={working} onChange={(event) => editRow(index, { prompt: event.target.value, ratio: size?.ratio })} />
              </div>}
            </li>;
          })}
        </ul>
      </div>
      {blank && <DocumentExample />}
    </div>
    <footer className="prompt-import-footer work-actions">
      {issue && <p role="alert" className="work-error">{issue}</p>}
      <div className="prompt-import-selection" role="status"><strong>已选 {selections.length} 项</strong>
        {incomplete > 0 && <> · <span className="prompt-import-warning">{incomplete} 项待补参考图</span>
          <small>可先添加，生成前补齐参考图。</small></>}
      </div>
      <button type="button" className="prompt-import-text-button" disabled={working} onClick={onClose}>取消</button>
      <button type="button" className="work-primary" disabled={!canAdd}
        onClick={() => void submit()}>
        {saving.current ? '正在添加…' : `${error ? '重试' : ''}添加 ${selections.length} 个${noun}`}
      </button>
    </footer>
  </>;
}
