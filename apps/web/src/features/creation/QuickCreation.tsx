import { useRef, useState } from 'react';
import {
  ArrowRightOutlined,
  DownOutlined,
  ExclamationCircleOutlined,
  FileTextOutlined,
  PictureOutlined,
  ProfileOutlined,
  ThunderboltOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { CaseBrowser } from '../cases/CaseBrowser';
import type { Category, Product } from '../products/api';
import { TemplateOptions } from '../templates/TemplatePicker';
import type { Template } from '../templates/api';
import { CanvasPromptField } from './CanvasPromptField';
import { QuickMaterialMenu, QuickPhotoPicker, SelectedQuickMaterials } from './QuickMaterials';
import { QuickParameterPopover } from './QuickParameterPopover';
import { QuickParameters } from './QuickParameters';
import { StoryboardDialog } from './StoryboardControl';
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
} from './api';
import { referenceTag } from './canvasPromptReferences';
import type { ImageExecution } from './useImageExecution';

type Props = {
  product: Product;
  purpose: Draft['purpose'];
  editorId: string;
  categories: Category[];
  token: string;
  selected?: Draft;
  targetSpec?: { ratio: string; resolution: string };
  edits?: DraftEdits;
  busy: boolean;
  loading: boolean;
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
  product,
  purpose,
  editorId,
  categories,
  token,
  selected,
  targetSpec,
  edits,
  busy,
  loading,
  onCreate,
  onSaved,
  onEdit,
  onBusy,
  execution,
  onSubmitting,
}: Props) {
  const [panel, setPanel] = useState<'storyboard' | 'photos' | 'inspiration' | 'optimize' | 'template'>();
  const [feedback, setFeedback] = useState<{ id: string; message: string; error?: boolean }>();
  const [suggestion, setSuggestion] = useState<components['schemas']['AssistanceView']>();
  const isVideo = purpose === 'video';
  const working = useRef(false);
  const localFile = useRef<HTMLInputElement>(null);
  const preferred = selected?.parameters ?? defaults;
  const base: DraftEdits = edits ?? {
    prompt: selected?.prompt ?? '',
    parameters: preferred,
    video: selected?.video_parameters ?? undefined,
  };
  const value: DraftEdits = isVideo
    ? { ...base, video: base.video ?? selected?.video_parameters ??
      { model: 'seedance-2.0', ratio: '16:9', resolution: '720p', duration: 5, count: 1 } }
    : { ...base, video: undefined, parameters: targetSpec ? { ...base.parameters, ...targetSpec } : base.parameters };
  const spec = value.video ?? value.parameters;
  const labels = isVideo
    ? ['商品环绕', '细节推进', '分镜展示']
    : ['简洁棚拍', '生活场景', '细节特写'];
  const phrases = isVideo
    ? [
        '镜头平稳环绕，展示商品全貌。',
        '镜头缓慢推进，展现实拍可见的细节。',
        '从全貌切入细节，再回到完整商品。',
      ]
    : [
        '简洁暖灰背景，柔和自然光，突出商品真实轮廓与细节，画面留出适当呼吸空间。',
        '置于符合实际用途的日常场景中，采用自然光，保持商品颜色和结构一致。',
        '近距离拍摄商品结构，用柔和侧光表现层次。',
      ];
  const references = selected?.references ?? [];
  const orderedReferences = isVideo ? references : [
    ...references.filter((ref) => ref.usage === 'product'),
    ...references.filter((ref) => ref.usage !== 'product'),
  ];
  const hasPhotos = references.some((ref) => ref.usage === 'product');
  const prompts = phrases.map(
    (phrase) => `以${product.name}${hasPhotos ? '实拍' : ''}为主体，${phrase}`,
  );
  const disabled = busy || loading || execution.inProgress;
  const editorFeedback = feedback?.id === editorId ? feedback : undefined;
  const templateLabel = selected?.template_version ? `切换模板 · V${selected.template_version}` : '应用模板';

  function change(next: DraftEdits) {
    if (disabled || working.current) return;
    onEdit(editorId, next);
    setFeedback(undefined);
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
      if (!draft) {
        setPanel((current) => current === 'template' || current === 'optimize' ? undefined : current);
        return;
      }
      id = draft.id;
      if (editorId !== id && edits) {
        onEdit(id, edits);
        onEdit(editorId, undefined);
      }
      await operation(draft);
    } catch (cause) {
      setFeedback({ id, message: actionError(cause), error: true });
    } finally {
      working.current = false;
      if (outputCount) onSubmitting(0, media);
      onBusy(false);
    }
  }

  async function saveInputs(draft: Draft) {
    const hasTargetSpec = !isVideo && targetSpec && (
      draft.parameters.ratio !== targetSpec.ratio ||
      draft.parameters.resolution !== targetSpec.resolution
    );
    if (!edits && !hasTargetSpec) return draft;
    const updated = await saveDraftInputs(draft, token, value);
    onSaved(updated);
    onEdit(draft.id, undefined);
    return updated;
  }

  function closePromptTool() {
    setPanel(undefined);
    setFeedback(undefined);
    setSuggestion(undefined);
  }

  function optimizePrompt() {
    setSuggestion(undefined);
    setPanel('optimize');
    void withDraft(async (draft) => {
      const saved = await saveInputs(draft);
      const result = await apiWrite<components['schemas']['AssistanceView']>(
        `/creations/${saved.id}/assistances`,
        token,
        { kind: 'optimize', expected_version: saved.version },
      );
      setSuggestion(result);
    });
  }

  function updateSuggestion(action: 'apply' | 'undo') {
    if (!suggestion) return;
    void withDraft(async () => {
      const updated = await apiWrite<Draft>(`/assistances/${suggestion.id}/${action}`, token);
      onSaved(updated);
      setSuggestion({ ...suggestion, status: action === 'apply' ? 'applied' : 'undone' });
    });
  }

  function applyTemplate(template: Template, action: 'keep' | 'replace') {
    void withDraft(async (draft) => {
      const updated = await draftWrite(draft, token, '/template', {
        template_id: template.id,
        template_version: template.published_version,
        prompt_action: action,
      });
      onSaved(updated);
      onEdit(draft.id, action === 'keep' && value.prompt !== updated.prompt
        ? {
            prompt: value.prompt,
            parameters: updated.parameters,
            video: updated.video_parameters ?? undefined,
          }
        : undefined);
      closePromptTool();
    });
  }

  function addMaterial(operation: (draft: Draft) => Promise<Draft>) {
    void withDraft(async (draft) => {
      onSaved(await operation(draft));
      setPanel(undefined);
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
      setFeedback({ id: editorId, message: videoFile ? '视频不能超过 100 MB。' : '图片不能超过 10 MB。', error: true });
      return;
    }
    addMaterial((draft) => uploadReference(draft, token, file));
  }
  return (
    <section className="studio-quick" aria-label="快捷创作">
      <div className="studio-composer">
        <div className="studio-material-row">
          <QuickMaterialMenu
            disabled={disabled}
            onPhotos={() => {
              setFeedback(undefined);
              setPanel('photos');
            }}
            onUpload={openLocalUpload}
          />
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
              label={referenceLabel} disabled={disabled} remove={removeMaterial} />
          )}
        </div>
        <div className="studio-input">
          <CanvasPromptField
            key={editorId}
            variant="quick"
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
          <b>
            {isVideo ? <VideoCameraOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}{' '}
            {isVideo ? '视频生成' : '图片生成'}
          </b>
          <QuickParameters key={editorId} value={value} targetSpec={targetSpec} disabled={disabled} onChange={change} />
          <div className="studio-prompt-actions">
            <button type="button" aria-haspopup="dialog" disabled={disabled || !value.prompt.trim()}
              onClick={optimizePrompt}>
              <ThunderboltOutlined aria-hidden="true" /> 优化提示词
            </button>
            <QuickParameterPopover
              label={templateLabel}
              panelLabel="应用公司模板"
              width="wide"
              open={panel === 'template'}
              disabled={disabled}
              onOpen={(open) => {
                if (disabled) return;
                if (open) {
                  setFeedback(undefined);
                  setPanel('template');
                } else if (panel === 'template') {
                  closePromptTool();
                }
              }}
              triggerContent={<>
                <FileTextOutlined aria-hidden="true" /> {templateLabel} <DownOutlined aria-hidden="true" />
              </>}
            >
              {() => (
                <TemplateOptions
                  key={`${product.category}:${purpose}`}
                  category={product.category}
                  purpose={purpose}
                  hasPrompt={Boolean(value.prompt.trim())}
                  busy={disabled}
                  error={editorFeedback?.message ?? ''}
                  onApply={applyTemplate}
                  onClear={selected?.template_id ? () => void withDraft(async (draft) => {
                    onSaved(await draftWrite(draft, token, '/template/clear', {}));
                    closePromptTool();
                  }) : undefined}
                />
              )}
            </QuickParameterPopover>
          </div>
          {isVideo && (
            <button type="button" disabled={disabled} onClick={() => void withDraft(async () => setPanel('storyboard'))}>
              <ProfileOutlined aria-hidden="true" />{' '}
              {selected?.storyboard && !edits && selected.storyboard.confirmed_version === selected.version &&
                selected.storyboard.product_fact_version === product.fact_version ? '已确认分镜' : '成片分镜'}
            </button>
          )}
          <button
            type="button"
            className="work-primary studio-save"
            disabled={disabled || !value.prompt.trim()}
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
            {execution.inProgress ? '制作中' : isVideo ? '生成视频' : '生成图片'}
          </button>
        </div>
        {editorFeedback && !panel && (
          <div
            className="studio-generation-feedback"
            data-error={editorFeedback.error || undefined}
            role={editorFeedback.error ? 'alert' : 'status'}
          >
            {editorFeedback.error && <ExclamationCircleOutlined aria-hidden="true" />}
            <span>{editorFeedback.message}</span>
          </div>
        )}
      </div>
      <div className="studio-shortcuts" aria-label="快捷提示词">
        {labels.map((label, i) => (
          <button
            key={label}
            disabled={disabled}
            aria-pressed={value.prompt === prompts[i]}
            onClick={() => change({ ...value, prompt: prompts[i] })}
          >
            / &nbsp;{label}
          </button>
        ))}
        <button disabled={disabled} onClick={() => {
          setFeedback(undefined);
          setPanel('inspiration');
        }}>
          更多灵感 ›
        </button>
      </div>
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
      {panel === 'inspiration' && (
        <Modal title="更多灵感" busy={disabled} onClose={closePromptTool}>
          {editorFeedback?.error && <p role="alert" className="work-error">{editorFeedback.message}</p>}
          <CaseBrowser categories={categories} category={product.category} purpose={purpose}
            imageOnly={!isVideo} allowVideo={isVideo} disabled={disabled}
            onPick={(item) => addMaterial((draft) =>
              draftWrite(draft, token, '/references', { kind: 'case', source_id: item.id }),
            )}
          />
        </Modal>
      )}
      {panel === 'optimize' && (
        <Modal title="优化提示词" busy={busy} onClose={closePromptTool}>
          <div className="work-form">
            {busy && !suggestion && <p role="status">正在优化提示词…</p>}
            {editorFeedback?.error && <p role="alert" className="work-error">{editorFeedback.message}</p>}
            {suggestion?.status === 'unverified' && (
              <p role="alert" className="work-error">暂未收到可用的优化建议，原提示词已保留。</p>
            )}
            {suggestion?.suggestion && <p className="creative-prewrap">{suggestion.suggestion}</p>}
            {suggestion?.status === 'ready' && (
              <div className="work-actions">
                <button type="button" className="work-primary"
                  disabled={busy || !!edits || suggestion.source_version !== selected?.version}
                  onClick={() => updateSuggestion('apply')}>
                  采用建议
                </button>
              </div>
            )}
            {suggestion?.status === 'applied' && (
              <div className="work-actions">
                <span role="status">已采用建议</span>
                <button type="button" disabled={busy} onClick={() => updateSuggestion('undo')}>
                  撤销建议
                </button>
              </div>
            )}
            {suggestion?.status === 'undone' && <p role="status">已恢复原提示词</p>}
          </div>
        </Modal>
      )}
      {panel === 'storyboard' && selected && value.video && (
        <StoryboardDialog draft={selected} product={product} video={value.video} token={token}
          prepare={() => saveInputs(selected)} onSaved={onSaved} onClose={() => setPanel(undefined)} />
      )}
    </section>
  );
}
