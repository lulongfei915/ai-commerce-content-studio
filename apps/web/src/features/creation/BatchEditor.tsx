import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { DownOutlined, RightOutlined, SettingOutlined, ThunderboltOutlined, UndoOutlined } from '@ant-design/icons';

import { apiFetch, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { CaseBrowser } from '../cases/CaseBrowser';
import type { Category, Product } from '../products/api';
import type { Task } from '../tasks/api';
import { TemplateOptions } from '../templates/TemplatePicker';
import type { Template } from '../templates/api';
import { actionError, addProductPhotoReference, defaultVideo, defaults, draftWrite, referencePreview, removeReference,
  saveDraftInputs, uploadReference, type Draft, type DraftEdits, type Reference } from './api';
import { BatchPhoto } from './BatchList';
import { CanvasPromptField } from './CanvasPromptField';
import { QuickMaterialMenu, QuickPhotoPicker, SelectedQuickMaterials } from './QuickMaterials';
import { QuickParameterPopover } from './QuickParameterPopover';
import { QuickParameters } from './QuickParameters';
import { imageReferenceCount } from './imageOptions';
import { TaskResultPicker } from './TaskResultPicker';

const presets = {
  mainStudio: ['白底棚拍', '纯白背景，柔和侧光，保留实拍商品外观。'],
  detailStudio: ['简洁棚拍', '使用干净的棚拍背景与柔和光线，保持商品外观与实拍一致。'],
  imageShared: [
    ['日常场景', '将商品置于自然的日常场景中，背景保持克制。'],
    ['细节特写', '聚焦实拍中可确认的结构细节，避免添加未知材质或功能。'],
  ],
  video: [
    ['全貌到细节', '先展示商品全貌，再平稳推进到可确认的细节。'],
    ['平稳环绕', '使用平稳的环绕镜头，保持商品轮廓与比例一致。'],
    ['细节展示', '以短镜头展示实拍中可确认的细节。'],
  ],
};

type Suggestion = components['schemas']['AssistanceView'];

export function BatchEditor({ draft, product, categories, token, purpose, busy, edits, onEdit, generateButton,
  onSaved, onBusy, onScope, restoreParameters, readiness, promptError, task, canPlayVideo }: {
  draft: Draft;
  product: Product;
  categories: Category[];
  token: string;
  purpose: string;
  busy: boolean;
  edits?: DraftEdits;
  onEdit: (edits: DraftEdits | undefined) => void;
  onSaved: (draft: Draft) => void;
  onBusy: (busy: boolean) => void;
  onScope: () => void;
  generateButton?: RefObject<HTMLButtonElement>;
  restoreParameters?: (version: number) => Promise<Draft>;
  readiness?: ReactNode;
  promptError?: string;
  task: Task;
  canPlayVideo: boolean;
}) {
  const isVideo = draft.purpose === 'video';
  const shortcuts = isVideo ? presets.video
    : [draft.purpose === 'main' ? presets.mainStudio : presets.detailStudio, ...presets.imageShared];
  const original = {
    prompt: draft.prompt, parameters: draft.parameters ?? defaults,
    video: isVideo ? draft.video_parameters ?? defaultVideo : undefined,
  };
  const value = edits ?? original;
  const publicFields = isVideo ? ['count'] as const : ['count', 'ratio', 'resolution'] as const;
  const parametersOverridden = publicFields.some((field) =>
    (draft.batch_overrides?.includes(field) ?? true)
    || (value.video ?? value.parameters)[field] !== (original.video ?? original.parameters)[field],
  );
  const [template, setTemplate] = useState(false);
  const [materialPicker, setMaterialPicker] = useState<'cases' | 'photos' | 'results'>();
  const [issue, setIssue] = useState('');
  const [undo, setUndo] = useState<string>();
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const upload = useRef<HTMLInputElement>(null);
  const resultsTrigger = useRef<HTMLButtonElement | null>(null);
  const promptErrorId = useId();
  const path = `/creations/${draft.id}/assistances`;

  useEffect(() => {
    const request = new AbortController();
    void apiFetch<Suggestion[]>(path, { signal: request.signal }).then(([latest]) => {
      if (!request.signal.aborted) setSuggestion(latest);
    }).catch(() => {});
    return () => request.abort();
  }, [path]);

  function edit(next: DraftEdits) {
    onEdit(JSON.stringify(next) === JSON.stringify(original) ? undefined : next);
    setIssue('');
  }

  function append(text: string) {
    const prompt = [value.prompt.trimEnd(), text].filter(Boolean).join('\n');
    if (prompt.length > 6000) {
      setIssue('提示词最多 6000 字，请先精简。');
      return;
    }
    setUndo(value.prompt);
    edit({ ...value, prompt });
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    onBusy(true);
    setIssue('');
    try {
      await action();
    } catch (cause) {
      setIssue(actionError(cause));
    } finally {
      onBusy(false);
    }
  }

  async function prepare() {
    if (!edits) return draft;
    const saved = await saveDraftInputs(draft, token, edits);
    onSaved(saved);
    onEdit(undefined);
    return saved;
  }

  function openMaterials(picker: typeof materialPicker) {
    setIssue('');
    setMaterialPicker(picker);
  }

  function materialLabel(ref: Reference) {
    const index = draft.references.filter((item) => item.media === ref.media)
      .findIndex((item) => item.id === ref.id);
    return `${ref.media === 'video' ? '视频' : '图片'} ${index + 1}`;
  }
  const templateOptions = {
    category: product.category,
    purpose: draft.purpose,
    hasPrompt: Boolean(value.prompt.trim()),
    busy,
    error: issue,
    currentTemplate: draft.template_id && draft.template_version
      ? { id: draft.template_id, version: draft.template_version } : undefined,
    onApply: (selected: Template, action: 'keep' | 'replace') => void run(async () => {
      const saved = await prepare();
      onSaved(await draftWrite(saved, token, '/template', {
        template_id: selected.id, template_version: selected.published_version, prompt_action: action,
      }));
      setTemplate(false);
    }),
  };
  const clearTemplate = draft.template_id ? () => void run(async () => {
    onSaved(await draftWrite(await prepare(), token, '/template/clear', {}));
    setTemplate(false);
  }) : undefined;

  return (
    <div className="batch-compose-area" aria-label="创作编辑器">
      <button type="button" className="batch-plain batch-context" aria-label="商品与用途"
        onClick={onScope} disabled={busy}>
        <BatchPhoto product={product} />
        <span><strong>{product.name}</strong><small>{product.sku} · {purpose}</small></span>
        <RightOutlined />
      </button>
      <div className="batch-composer">
        <SelectedQuickMaterials draft={draft} references={draft.references} label={materialLabel}
          disabled={busy}
          remove={(ref) => void run(async () => {
            onSaved(await removeReference(await prepare(), token, ref.id));
          })}
          updateUsage={(ref, usage) => void run(async () => {
            onSaved(await draftWrite(await prepare(), token, `/references/${ref.id}`, { usage }, 'PATCH'));
          })} />
        <CanvasPromptField variant="batch" prompt={value.prompt} video={isVideo} busy={busy}
          generateButton={generateButton}
          errorId={promptError ? promptErrorId : undefined}
          references={draft.references} preview={(ref) => referencePreview(draft, ref)}
          onChange={(prompt) => edit({ ...value, prompt })} />
        {promptError && <p id={promptErrorId} role="alert" className="work-error batch-readiness">{promptError}</p>}
        <div className="batch-parameter-bar batch-image-tools">
          <QuickMaterialMenu disabled={busy} onCases={() => openMaterials('cases')}
            onPhotos={() => openMaterials('photos')} onResults={(trigger) => {
              resultsTrigger.current = trigger;
              openMaterials('results');
            }}
            onUpload={() => upload.current?.click()} />
          <QuickParameters value={value} onChange={edit} disabled={busy} anchored
            imageReferenceCount={imageReferenceCount(draft.references)}
            hasFirstFrame={draft.references.some((ref) => ref.usage === 'first_frame')} />
          <button type="button" className="batch-plain" disabled={busy || !value.prompt.trim()}
            onClick={() => void run(async () => {
              const saved = await prepare();
              setSuggestion(await apiWrite<Suggestion>(path, token, {
                kind: 'optimize', expected_version: saved.version,
              }));
            })}><ThunderboltOutlined aria-hidden="true" /> 优化提示词</button>
          <QuickParameterPopover label="创作设置" width="wide" anchored
            open={template} disabled={busy} onOpen={(open) => {
              if (busy) return;
              setIssue('');
              setTemplate(open);
            }} triggerContent={<>
              <SettingOutlined aria-hidden="true" /> 创作设置 <DownOutlined aria-hidden="true" />
            </>}>
            {() => <TemplateOptions {...templateOptions} onClear={clearTemplate} />}
          </QuickParameterPopover>
        </div>
        {restoreParameters && parametersOverridden && <button type="button"
          className="batch-plain batch-use-public" disabled={busy}
          onClick={() => void run(async () => {
            const saved = await prepare();
            onSaved(await restoreParameters(saved.version));
          })}>
          <UndoOutlined aria-hidden="true" /> 使用公共设置
        </button>}
        {readiness}
      </div>
      <div className="batch-shortcuts batch-image-tools">
        {shortcuts.map(([label, text]) => (
          <button key={label} type="button" className="batch-plain batch-preset" disabled={busy}
            onClick={() => append(text)}>{label}</button>
        ))}
        {undo !== undefined && <button type="button" className="batch-plain batch-icon" title="撤销追加提示词"
          aria-label="撤销追加提示词" disabled={busy} onClick={() => {
            edit({ ...value, prompt: undo });
            setUndo(undefined);
          }}><UndoOutlined /></button>}
      </div>
      {suggestion?.suggestion && (
        <div className="batch-suggestion">
          <p>{suggestion.suggestion}</p>
          <button type="button" className="batch-plain"
            disabled={busy || Boolean(edits) || (suggestion.status === 'ready'
              ? draft.version !== suggestion.source_version : suggestion.status !== 'applied')}
            onClick={() => void run(async () => {
              const apply = suggestion.status === 'ready';
              onSaved(await apiWrite<Draft>(`/assistances/${suggestion.id}/${apply ? 'apply' : 'undo'}`, token));
              setSuggestion(apply ? { ...suggestion, status: 'applied' } : undefined);
            })}>{suggestion.status === 'applied' ? '撤销建议' : '采用建议'}</button>
        </div>
      )}
      {suggestion && !suggestion.suggestion && <small>提示词建议尚未就绪</small>}
      <div className="work-actions batch-editor-actions">
        {edits && <button type="button" className="batch-plain" disabled={busy}
          onClick={() => void run(async () => { await prepare(); })}>保存草稿</button>}
      </div>
      <input ref={upload} type="file" hidden aria-label="上传参考素材"
        accept={`image/jpeg,image/png,image/webp${isVideo ? ',video/mp4' : ''}`} disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void run(async () => onSaved(await uploadReference(await prepare(), token, file)));
        }} />
      {issue && !template && !materialPicker && <p role="alert" className="work-error">{issue}</p>}
      {materialPicker === 'cases' && <Modal title="案例灵感" busy={busy} onClose={() => openMaterials(undefined)}>
        {issue && <p role="alert" className="work-error">{issue}</p>}
        <CaseBrowser categories={categories} category={product.category} purpose={draft.purpose}
          imageOnly={!isVideo} allowVideo={isVideo} disabled={busy}
          onPick={(item) => void run(async () => {
            onSaved(await draftWrite(await prepare(), token, '/references', { kind: 'case', source_id: item.id }));
            setMaterialPicker(undefined);
          })} />
      </Modal>}
      {materialPicker === 'photos' && <QuickPhotoPicker product={product} references={draft.references}
        busy={busy} error={issue} onClose={() => openMaterials(undefined)} onUpload={() => {
          openMaterials(undefined);
          upload.current?.click();
        }} onAdd={(photos) => void run(async () => {
          let saved = await prepare();
          for (const photo of photos) {
            saved = await addProductPhotoReference(saved, token, photo);
            onSaved(saved);
          }
          setMaterialPicker(undefined);
        })} />}
      {materialPicker === 'results' && <Modal title="任务作品" className="task-result-dialog"
        busy={busy} returnFocusTo={resultsTrigger.current ?? undefined} onClose={() => openMaterials(undefined)}>
        <TaskResultPicker key={draft.id} task={task} productId={draft.product_id} draftId={draft.id}
          busy={busy} error={issue} references={draft.references} allowVideo={isVideo} canPlayVideo={canPlayVideo}
          onReference={(result) => void run(async () => {
            onSaved(await draftWrite(await prepare(), token, '/references', {
              kind: 'result', source_id: result.version_id,
              file_version: result.file_version, source_version: result.version,
            }));
            setMaterialPicker(undefined);
            requestAnimationFrame(() => {
              if (document.activeElement === document.body) resultsTrigger.current?.focus();
            });
          })} />
      </Modal>}
    </div>
  );
}
