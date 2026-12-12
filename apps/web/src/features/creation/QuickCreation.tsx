import { useRef, useState } from 'react';
import {
  ArrowRightOutlined,
  ExclamationCircleOutlined,
  PictureOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { FeaturedCases } from '../cases/FeaturedCases';
import type { Category, Product } from '../products/api';
import { purposeLabel, type Task } from '../tasks/api';
import { CanvasPromptField } from './CanvasPromptField';
import { QuickMaterialMenu, QuickPhotoPicker, SelectedQuickMaterials } from './QuickMaterials';
import { QuickParameters } from './QuickParameters';
import { QuickShortcuts } from './QuickShortcuts';
import { PromptInsertDialog, PROMPT_LIMIT } from './PromptInsertDialog';
import { currentMaterials, toolReference, type Material, type ToolKind } from './quickTools/api';
import { QuickToolDialog } from './quickTools/QuickToolDialog';
import { imageReferenceCount } from './imageOptions';
import { CreationAssetLibrary } from './CreationAssetLibrary';
import {
  actionError,
  addProductPhotoReference,
  defaults,
  draftWrite,
  referencePreview,
  removeReference,
  saveDraftInputs,
  uploadReference,
  type Draft,
  type DraftEdits,
  type Reference,
  type VideoParameters,
} from './api';
import { referenceTag } from './canvasPromptReferences';
import type { ImageExecution } from './useImageExecution';
import type { CanvasPromptHandle } from './useCanvasPromptEditor';

type Props = {
  task: Task;
  product: Product;
  purpose: Draft['purpose'];
  editorId: string;
  categories: Category[];
  token: string;
  canPlayCaseVideo?: boolean;
  selected?: Draft;
  targetSpec?: { ratio: string; resolution: string };
  targetVideoSpec?: Pick<VideoParameters, 'ratio' | 'resolution' | 'duration'>;
  edits?: DraftEdits;
  busy: boolean;
  loading: boolean;
  onRetryDrafts?: () => void;
  onCreate: (
    product: string,
    purpose: Draft['purpose'],
    primary: boolean,
  ) => Promise<Draft | undefined>;
  onSaved: (draft: Draft) => void;
  onEdit: (id: string, edits: DraftEdits | undefined) => void;
  onBusy: (busy: boolean) => void;
  execution: ImageExecution;
  onSubmitting: (count: number, media: 'image' | 'video') => void;
};

export function QuickCreation({
  task,
  product,
  purpose,
  editorId,
  token,
  canPlayCaseVideo = false,
  selected,
  targetSpec,
  targetVideoSpec,
  edits,
  busy,
  loading,
  onRetryDrafts,
  onCreate,
  onSaved,
  onEdit,
  onBusy,
  execution,
  onSubmitting,
}: Props) {
  const [panel, setPanel] = useState<'photos' | 'featured' | 'library'>();
  const [feedback, setFeedback] = useState<{ id: string; message: string }>();
  const [optimizing, setOptimizing] = useState(false);
  const scope = `${task.id}:${product.id}:${purpose}`;
  const [featuredScope, setFeaturedScope] = useState<string>();
  const [tool, setTool] = useState<{ scope: string; kind: ToolKind; initial?: Material; trigger?: HTMLElement }>();
  const [insert, setInsert] = useState<{ scope: string; prompt: string; fromTool: boolean }>();
  const isVideo = purpose === 'video';
  const working = useRef(false);
  const localFile = useRef<HTMLInputElement>(null);
  const promptField = useRef<CanvasPromptHandle>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const featuredButton = useRef<HTMLButtonElement>(null);
  const toolsButton = useRef<HTMLButtonElement>(null);
  const preferred = selected?.parameters ?? defaults;
  const base: DraftEdits = edits ?? {
    prompt: selected?.prompt ?? '',
    parameters: preferred,
    video: selected?.video_parameters ?? undefined,
  };
  const video: VideoParameters = base.video ?? selected?.video_parameters ??
    { model: 'seedance-2.0', ratio: '16:9', resolution: '720p', duration: 5, count: 1 };
  const value: DraftEdits = isVideo
    ? { ...base, video: { ...video, ...targetVideoSpec,
      model: (targetVideoSpec?.duration ?? 0) > 15 ? 'seedance-2.5' : video.model } }
    : { ...base, video: undefined, parameters: targetSpec ? { ...base.parameters, ...targetSpec } : base.parameters };
  const spec = value.video ?? value.parameters;
  const references = selected?.references ?? [];
  const orderedReferences = isVideo ? references : [
    ...references.filter((ref) => ref.usage === 'product'),
    ...references.filter((ref) => ref.usage !== 'product'),
  ];
  const disabled = busy || loading || (execution.inProgress && isVideo);
  const editorFeedback = feedback?.id === editorId ? feedback : undefined;
  const missingExpertImages = selected?.batch_import?.filename === '提示词专家.md' &&
    /[@＠]图[ \t]*[0-9]+/.test(value.prompt);

  function change(next: DraftEdits) {
    if (disabled || working.current) return;
    onEdit(editorId, next);
    setFeedback(undefined);
  }
  function insertPrompt(text: string, fromTool = false) {
    if (disabled || working.current || !text.trim()) return;
    if (value.prompt.trim() || Array.from(text).length > PROMPT_LIMIT) {
      setInsert({ scope, prompt: text, fromTool });
    } else {
      change({ ...value, prompt: text });
      if (fromTool) setTool(undefined);
    }
  }

  async function withDraft(operation: (draft: Draft) => Promise<void>, outputCount = 0) {
    if (disabled || working.current) return;
    working.current = true;
    onBusy(true);
    const media = isVideo ? 'video' : 'image';
    if (outputCount) onSubmitting(outputCount, media);
    setFeedback(undefined);
    let id = editorId;
    try {
      const draft = selected ?? (await onCreate(product.id, purpose, true));
      if (!draft) return;
      id = draft.id;
      if (editorId !== id && edits) {
        onEdit(id, edits);
        onEdit(editorId, undefined);
      }
      await operation(draft);
    } catch (cause) {
      setFeedback({ id, message: actionError(cause) });
    } finally {
      working.current = false;
      if (outputCount) onSubmitting(0, media);
      onBusy(false);
    }
  }

  async function saveInputs(draft: Draft) {
    const hasImageTarget = !isVideo && targetSpec && (
      draft.parameters.ratio !== targetSpec.ratio ||
      draft.parameters.resolution !== targetSpec.resolution
    );
    const hasVideoTarget = isVideo && targetVideoSpec && (
      draft.video_parameters?.ratio !== targetVideoSpec.ratio ||
      draft.video_parameters?.resolution !== targetVideoSpec.resolution ||
      draft.video_parameters?.duration !== targetVideoSpec.duration ||
      draft.video_parameters?.model !== value.video?.model
    );
    if (!edits && !hasImageTarget && !hasVideoTarget) return draft;
    const updated = await saveDraftInputs(draft, token, value);
    onSaved(updated);
    onEdit(draft.id, undefined);
    return updated;
  }

  function closePromptTool() {
    setPanel(undefined);
    setFeedback(undefined);
  }

  async function optimizePrompt() {
    if (disabled || working.current || !value.prompt.trim()) return;
    setPanel(undefined);
    setOptimizing(true);
    try {
      await withDraft(async (draft) => {
        const saved = await saveInputs(draft);
        const result = await apiWrite<components['schemas']['AssistanceView']>(
          `/creations/${saved.id}/assistances`, token,
          { kind: 'optimize', expected_version: saved.version },
        );
        if (result.status !== 'ready' || !result.suggestion) {
          throw new Error('暂未收到可用的优化内容，原提示词已保留。');
        }
        onSaved(await apiWrite<Draft>(`/assistances/${result.id}/apply`, token));
      });
    } finally {
      setOptimizing(false);
    }
  }

  function addMaterial(operation: (draft: Draft) => Promise<Draft>, keepOpen = false) {
    void withDraft(async (draft) => {
      onSaved(await operation(draft));
      if (!keepOpen) setPanel(undefined);
    });
  }

  function addPhotos(photos: Product['photos']) {
    void withDraft(async (draft) => {
      let updated = draft;
      for (const photo of photos) {
        if (updated.references.some((ref) => ref.file_id === photo.file_id)) continue;
        updated = await addProductPhotoReference(updated, token, photo);
        onSaved(updated);
      }
      setPanel(undefined);
    });
  }

  function referenceLabel(ref: Reference) {
    const index = orderedReferences.filter((item) => item.media === ref.media)
      .findIndex((item) => item.id === ref.id);
    return `${ref.media === 'video' ? '视频' : '图片'} ${index + 1}`;
  }

  function removeMaterial(ref: Reference) {
    void withDraft(async (draft) => {
      const updated = await removeReference(draft, token, ref.id);
      onSaved(updated);
      if (edits) {
        onEdit(draft.id, { ...edits, prompt: edits.prompt.replaceAll(referenceTag(ref.id), '') });
      }
    });
  }

  function openLocalUpload() {
    setPanel(undefined);
    setFeedback(undefined);
    localFile.current?.click();
  }

  function uploadMaterial(file: File) {
    const videoFile = isVideo && file.type === 'video/mp4';
    if (file.size > (videoFile ? 100 : 10) * 1024 * 1024) {
      setFeedback({ id: editorId, message: videoFile ? '视频不能超过 100 MB。' : '图片不能超过 10 MB。' });
      return;
    }
    addMaterial((draft) => uploadReference(draft, token, file));
  }
  return (
    <section className="studio-quick" aria-label="快捷创作">
      <div className="studio-composer">
        <div className="studio-input">
          <input
            ref={localFile}
            type="file"
            hidden
            aria-label="本地上传文件"
            accept={`image/jpeg,image/png,image/webp${isVideo ? ',video/mp4' : ''}`}
            disabled={disabled}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) uploadMaterial(file);
            }}
          />
          {selected && (
            <SelectedQuickMaterials draft={selected} references={orderedReferences}
              label={referenceLabel} disabled={disabled} remove={removeMaterial} compact
              onTool={(ref, kind, trigger) => setTool({
                scope, kind, initial: toolReference(selected, ref), trigger,
              })} />
          )}
          <CanvasPromptField
            key={editorId}
            variant="quick"
            control={promptField}
            generateButton={generateButton}
            prompt={value.prompt}
            video={isVideo}
            busy={disabled}
            references={orderedReferences}
            referenceLabel={referenceLabel}
            preview={selected ? (ref) => referencePreview(selected, ref) : undefined}
            onChange={(prompt) => change({ ...value, prompt })}
          />
        </div>
        <div className="studio-toolbar">
          <QuickMaterialMenu disabled={disabled} onPhotos={() => {
            setFeedback(undefined);
            setPanel('photos');
          }} onLibrary={() => {
            setFeedback(undefined);
            setPanel('library');
          }} onUpload={openLocalUpload} />
          <b>
            {isVideo ? <VideoCameraOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}{' '}
            {isVideo ? '视频生成' : '图片生成'}
          </b>
          <QuickParameters key={editorId} value={value} targetSpec={targetVideoSpec ?? targetSpec}
            imageReferenceCount={imageReferenceCount(references)}
            hasFirstFrame={references.some((ref) => ref.usage === 'first_frame')}
            fixedDuration={targetVideoSpec?.duration} disabled={disabled} onChange={change} />
          <button type="button" className="studio-optimize-prompt" aria-busy={optimizing}
            disabled={disabled || !value.prompt.trim()} onClick={optimizePrompt}>
            <ThunderboltOutlined aria-hidden="true" /> {optimizing ? '优化中…' : '优化提示词'}
          </button>
          <button
            type="button"
            ref={generateButton}
            className="work-primary studio-save"
            disabled={disabled || !value.prompt.trim() || missingExpertImages}
            onClick={() =>
              void withDraft(
                async (draft) => {
                  const updated = await saveInputs(draft);
                  await execution.submit(updated);
                },
                spec.count ?? 1,
              )
            }
          >
            <ArrowRightOutlined aria-hidden="true" />{' '}
            {execution.inProgress ? (isVideo ? '制作中' : '再生成图片') : isVideo ? '生成视频' : '生成图片'}
          </button>
        </div>
        {onRetryDrafts && (
          <div className="studio-generation-feedback studio-draft-load-error" data-error>
            <ExclamationCircleOutlined aria-hidden="true" />
            <span role="alert">草稿加载失败</span>
            <button type="button" onClick={onRetryDrafts}>重试读取草稿</button>
          </div>
        )}
        {missingExpertImages && (
          <div className="studio-generation-feedback" data-error role="status">
            <ExclamationCircleOutlined aria-hidden="true" />
            <span>提示词有待绑定的编号参考图。添加素材后，用编辑器的 @ 引用替换对应编号。</span>
          </div>
        )}
        {editorFeedback && !panel && (
          <div
            className="studio-generation-feedback"
            data-error
            role="alert"
          >
            <ExclamationCircleOutlined aria-hidden="true" />
            <span>{editorFeedback.message}</span>
          </div>
        )}
      </div>
      <QuickShortcuts product={product} purpose={purpose} current={value.prompt}
        disabled={disabled} featuredButton={featuredButton} toolsButton={toolsButton}
        onStarter={(prompt) => {
          if (!disabled && !working.current) promptField.current?.replaceText(prompt);
        }} onFeatured={() => {
          setFeedback(undefined);
          setFeaturedScope(scope);
          setPanel('featured');
        }} onTool={(kind) => {
          setFeedback(undefined);
          setTool({ scope, kind, trigger: toolsButton.current ?? undefined });
        }} />
      {panel === 'photos' && (
        <QuickPhotoPicker
          key={product.id}
          product={product}
          references={references}
          busy={disabled}
          error={editorFeedback?.message}
          onClose={closePromptTool}
          onAdd={addPhotos}
          onUpload={openLocalUpload}
        />
      )}
      {panel === 'featured' && featuredScope === scope && (
        <FeaturedCases product={product} purpose={purpose} busy={disabled}
          error={editorFeedback?.message}
          existingFiles={new Set(references.map((ref) => ref.file_id))} canPlayVideo={canPlayCaseVideo}
          trigger={featuredButton.current ?? undefined} onClose={closePromptTool}
          onPrompt={insertPrompt} onReference={(item) => addMaterial((draft) =>
            draftWrite(draft, token, '/references', {
              kind: 'case', source_id: item.id,
              source_version: item.version, file_version: item.file_version,
            }), true)}
        />
      )}
      {tool?.scope === scope && (
        <QuickToolDialog key={`${scope}:${tool.kind}:${tool.initial?.input.id ?? ''}`}
          kind={tool.kind} context={`${product.name} · ${purpose === 'main' ? '商品主图' : purposeLabel[purpose]}`}
          taskId={task.id} productId={product.id} draftId={selected?.id} token={token}
          current={currentMaterials(product, selected)} initial={tool.initial} trigger={tool.trigger}
          onClose={() => setTool(undefined)} onPrompt={(prompt) => insertPrompt(prompt, true)} />
      )}
      {insert?.scope === scope && (
        <PromptInsertDialog current={value.prompt} suggestion={insert.prompt}
          onClose={() => setInsert(undefined)} onApply={(prompt) => {
            change({ ...value, prompt });
            if (insert.fromTool) setTool(undefined);
            setInsert(undefined);
          }} />
      )}
      {panel === 'library' && (
        <CreationAssetLibrary key={product.id} taskId={task.id} productId={product.id} sku={product.sku}
          video={isVideo} references={references} busy={disabled}
          error={editorFeedback?.message} onClose={closePromptTool}
          onAdd={({ source }) => addMaterial((draft) => draftWrite(draft, token, '/references', source))} />
      )}
    </section>
  );
}
