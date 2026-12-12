import type { ReactNode } from 'react';
import type { components } from '../../shared/api/generated';
import { BatchReferenceImages } from './BatchReferenceImages';
import {
  batchImageLimit, publicBatchImageLimit, publicImagePreview, uploadedImage, uploadedImagePreview,
} from './batch-reference-images';
import { CanvasPromptField } from './CanvasPromptField';
import { referenceTag } from './canvasPromptReferences';
import { defaults, type Parameters } from './api';
import { missingImages } from './batch-prompt-import';
import { QuickParameters } from './QuickParameters';
import type { BatchConfig } from './useBatchProgress';

type MediaFile = components['schemas']['MediaFile'];

export function BatchPublicSettings({ alert, config, saved, path, image, token, busy, dirty, onBusy, onChange, onSubmit }: {
  alert?: ReactNode;
  config: BatchConfig;
  image: boolean;
  saved: BatchConfig;
  path: string;
  token: string;
  busy: boolean;
  dirty: boolean;
  onBusy: (busy: boolean) => void;
  onChange: (config: BatchConfig) => void;
  onSubmit: () => void;
}) {
  const references = config.reference_images ?? [];
  const preview = (ref: typeof references[number]) => saved.reference_images?.some(
    (stored) => stored.id === ref.id && stored.file_id === ref.file_id,
  ) ? publicImagePreview(path, ref) : uploadedImagePreview(ref.file_id);
  const prompt = config.prompt.replace(/[@＠]图[ \t]*([0-9]{1,6})(?![0-9])/g, (mention, number) => {
    const ref = references.find((item) => item.number === Number(number));
    return ref ? referenceTag(ref.id) : mention;
  });

  function changePrompt(next: string) {
    for (const ref of references) next = next.replaceAll(referenceTag(ref.id), '@图' + ref.number);
    onChange({ ...config, prompt: next });
  }

  function attachImage(file: MediaFile, replace?: string) {
    const current = references.find((ref) => ref.id === replace);
    const used = new Set(references.map((ref) => ref.number));
    let number = missingImages(config.prompt).find((value) => value > 0 && !used.has(value)) ?? 1;
    while (used.has(number)) number++;
    const next = { ...uploadedImage(file, current?.id ?? crypto.randomUUID()), number: current?.number ?? number };
    onChange({
      ...config,
      reference_images: current ? references.map((ref) => ref.id === current.id ? next : ref) : [...references, next],
    });
  }
  const parameters: Parameters = {
    ...defaults,
    provider: config.provider ?? defaults.provider,
    model: config.model ?? defaults.model,
    ratio: config.ratio ?? defaults.ratio,
    resolution: config.resolution ?? defaults.resolution,
    quality: config.quality,
  };
  const isDefault = !config.prompt && !references.length && config.count === 1 && (!image || (
    parameters.provider === defaults.provider && parameters.model === defaults.model
    && parameters.ratio === defaults.ratio && parameters.resolution === defaults.resolution
    && !parameters.quality
  ));

  function changeImageParameters(next: Parameters) {
    const modelChanged = next.model !== parameters.model || next.provider !== parameters.provider;
    const sizeChanged = next.ratio !== parameters.ratio || next.resolution !== parameters.resolution;
    onChange({
      ...config,
      count: 1,
      ...(modelChanged && { provider: next.provider, model: next.model }),
      ...((modelChanged || sizeChanged) && { ratio: next.ratio, resolution: next.resolution }),
      quality: next.quality,
    });
  }

  return (
    <form className="batch-public-form" onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}>
      <div className="work-form batch-public-fields">
        {alert}
        <div className="batch-public-composer batch-composer">
          <BatchReferenceImages token={token} busy={busy} onBusy={onBusy} limit={publicBatchImageLimit}
            images={references.map((ref) => ({
              id: ref.id, label: `@图${ref.number}`, name: ref.label, preview: preview(ref),
            }))}
            onUpload={attachImage}
            onRemove={(id) => onChange({ ...config, reference_images: references.filter((ref) => ref.id !== id) })}
            onClear={() => onChange({ ...config, reference_images: [] })}
          />
          <span className="batch-public-prompt-label" aria-hidden="true">提示词</span>
          <CanvasPromptField variant="batch" prompt={prompt} video={!image} busy={busy}
            placeholder={image ? '描述画面、光线和构图，输入 @ 引用参考图' : '描述场景、动作和镜头，输入 @ 引用参考图'}
            references={references.map((ref) => ({ ...ref, label: '图' + ref.number }))}
            preview={(ref) => {
              const reference = references.find(({ id }) => id === ref.id);
              return reference && preview(reference);
            }}
            referenceLabel={(ref) => ref.label} onChange={changePrompt} />
        </div>
        {image ? (
          <div className="batch-public-specs batch-image-tools">
            <QuickParameters value={{ prompt: config.prompt, parameters }} disabled={busy} anchored
              hideImageCount onChange={({ parameters: next }) => changeImageParameters(next)} />
          </div>
        ) : <label className="batch-public-video-count">
          每项生成
          <select value={config.count} disabled={busy}
            onChange={(event) => onChange({ ...config, count: Number(event.target.value) })}>
            {[1, 2, 3, 4, 5, 6].map((count) => <option key={count} value={count}>{count} 条视频</option>)}
          </select>
        </label>}
      </div>
      <div className="work-actions batch-public-actions">
        <p className="work-muted">仅更新未提交项中沿用默认的字段。
          {references.length > batchImageLimit && <><br />在公共提示词或导入文档中用 @图编号选图。</>}
        </p>
        <button type="button" className="batch-plain batch-public-reset" disabled={busy || isDefault}
          onClick={() => onChange({ version: config.version, prompt: '', count: 1, reference_images: [] })}>
          恢复默认
        </button>
        <button type="submit" className="work-primary" disabled={busy || !dirty}>应用设置</button>
      </div>
    </form>
  );
}
