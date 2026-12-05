import { useEffect, useRef, useState, type ReactNode } from 'react';

import { Modal } from '../../shared/ui/Modal';
import { CaseBrowser } from '../cases/CaseBrowser';
import { DraftReferenceList } from './DraftReferenceList';
import type { Category, Product } from '../products/api';
import { TemplatePicker } from '../templates/TemplatePicker';
import { ParametersFields } from './ParametersFields';
import { ReferenceStrip } from './ReferenceStrip';
import { CanvasComposer } from './CanvasComposer';
import { QuickPhotoPicker } from './QuickMaterials';
import { CreationAssetLibrary } from './CreationAssetLibrary';
import { CanvasPromptField, DraftPromptField, type CanvasMentionMaterial } from './CanvasPromptField';
import { promptLimit, referencePattern, referenceTag } from './canvasPromptReferences';
import type { CanvasPromptHandle } from './useCanvasPromptEditor';
import { VideoFields } from './VideoFields';
import { ImageProduction } from './ImageProduction';
import type { ImageExecution } from './useImageExecution';
import { BoundPhotos } from './BoundPhotos';
import {
  actionError,
  addProductPhotoReference,
  checkDraft,
  defaultVideo,
  defaults,
  draftWrite,
  issueText,
  removeReference,
  saveDraftInputs,
  uploadReference,
} from './api';
import type { Draft, DraftEdits, Issue, Reference } from './api';
import './creation.css';

export function CreationEditor({
  draft,
  product,
  categories,
  token,
  onSaved,
  onBusy,
  edits,
  onEdit,
  inCanvas = false,
  externalBusy = false,
  previewUrl,
  onLocateReference,
  imageExecution,
  canvasReference,
  mentionMaterials = [],
}: {
  draft: Draft;
  product: Product;
  categories: Category[];
  token: string;
  onSaved: (draft: Draft) => void;
  onBusy: (busy: boolean) => void;
  edits?: DraftEdits;
  onEdit: (edits: DraftEdits | undefined) => void;
  inCanvas?: boolean;
  externalBusy?: boolean;
  previewUrl?: (reference: Reference) => string | undefined;
  onLocateReference?: (reference: Reference) => void;
  imageExecution?: ImageExecution;
  canvasReference?: ReactNode;
  mentionMaterials?: CanvasMentionMaterial[];
}) {
  const isVideo = draft.purpose === 'video';
  const savedVideo = isVideo ? (draft.video_parameters ?? defaultVideo) : undefined;
  const values = edits ?? {
    prompt: draft.prompt,
    parameters: draft.parameters ?? defaults,
    video: savedVideo,
  };
  const { prompt, parameters } = values;
  const video = values.video ?? savedVideo;
  const canvasPrompt = useRef<CanvasPromptHandle>(null);
  const generateButton = useRef<HTMLButtonElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);
  const localFile = useRef<HTMLInputElement>(null);
  const [picker, setPicker] = useState<'case' | 'template' | 'photos' | 'library'>();
  const [working, setBusy] = useState(false);
  const busy = working || externalBusy;
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [issues, setIssues] = useState<Issue[]>();
  const dirty = Boolean(edits);
  const known = new Set(draft.references.map((ref) => ref.id));
  const dangling = [...prompt.matchAll(referencePattern)].some(
    ([, id]) => !known.has(id),
  );
  useEffect(() => {
    onBusy(working);
    return () => onBusy(false);
  }, [working, onBusy]);

  function edit(next: DraftEdits) {
    onEdit(
      next.prompt === draft.prompt &&
        JSON.stringify(next.parameters) === JSON.stringify(draft.parameters ?? defaults) &&
        JSON.stringify(next.video ?? savedVideo) === JSON.stringify(savedVideo)
        ? undefined
        : next,
    );
    setNotice('');
    setIssues(undefined);
  }

  function start() {
    setBusy(true);
    setError('');
    setNotice('');
    setIssues(undefined);
  }
  function run(operation: () => Promise<Draft>, mode: 'save' | 'references' | 'keep' | 'replace') {
    if (busy) return;
    start();
    void operation()
      .then((updated) => {
        if (mode === 'save' || mode === 'replace') onEdit(undefined);
        if (mode === 'keep') {
          onEdit(
            prompt === updated.prompt
              ? undefined
              : {
                  prompt,
                  parameters: updated.parameters ?? defaults,
                  video: isVideo ? (updated.video_parameters ?? defaultVideo) : undefined,
                },
          );
        }
        onSaved(updated);
        setPicker(undefined);
        if (mode === 'save') setNotice('草稿已保存');
        else if (!inCanvas) setNotice('配置已更新');
      })
      .catch((cause: unknown) => setError(actionError(cause)))
      .finally(() => setBusy(false));
  }
  const promptField = inCanvas ? (
    <CanvasPromptField
      control={canvasPrompt}
      generateButton={imageExecution ? generateButton : undefined}
      prompt={prompt}
      video={isVideo}
      busy={busy}
      references={draft.references}
      materials={mentionMaterials}
      preview={previewUrl}
      onChange={(value) => edit({ ...values, prompt: value })}
      onAttach={async (attach) => {
        start();
        try {
          const attached = await attach();
          onSaved(attached.updated);
          return attached;
        } finally {
          setBusy(false);
        }
      }}
    />
  ) : (
    <DraftPromptField text={text} prompt={prompt} busy={busy}
      onChange={(value) => edit({ ...values, prompt: value })} />
  );
  const outputSettings = (
    <fieldset className="work-form creative-output-settings" disabled={busy}>
      {!inCanvas && <legend>{isVideo ? '视频参数' : '图片参数'}</legend>}
      {isVideo && video ? (
        <VideoFields value={video} onChange={(value) => edit({ ...values, video: value })}
          hasFirstFrame={draft.references.some((ref) => ref.usage === 'first_frame')} />
      ) : (
        <ParametersFields
          value={parameters}
          onChange={(value) => edit({ ...values, parameters: value })}
        />
      )}
    </fieldset>
  );

  const strip = !!draft.references.length && inCanvas && (
    <ReferenceStrip
      references={draft.references}
      busy={busy}
      preview={previewUrl}
      insert={(ref) => canvasPrompt.current?.insert(ref)}
      locate={onLocateReference}
      remove={(ref) => run(() => removeReference(draft, token, ref.id), 'references')}
    />
  );
  function upload(file?: File) {
    if (!file) return;
    const videoFile = isVideo && file.type === 'video/mp4';
    if (file.size > (videoFile ? 100 : 10) * 1024 * 1024) {
      setError(videoFile ? '参考视频不能超过 100 MB。' : '参考图片不能超过 10 MB。');
      return;
    }
    run(() => uploadReference(draft, token, file), 'references');
  }
  function openCanvasUpload() {
    setPicker(undefined);
    setError('');
    localFile.current?.click();
  }

  function addPhotos(photos: Product['photos']) {
    run(async () => {
      let updated = draft;
      try {
        for (const photo of photos) {
          if (updated.references.some((ref) => ref.file_id === photo.file_id)) continue;
          updated = await addProductPhotoReference(updated, token, photo);
        }
      } catch (cause) {
        if (updated !== draft) onSaved(updated);
        throw cause;
      }
      return updated;
    }, 'references');
  }

  const feedback = (
    <>
      {dangling && (
        <p role="alert" className="work-error">
          提示词含已移除的引用标签。
        </p>
      )}
      {!picker && error && (
        <p role="alert" className="work-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="work-muted">
          {notice}
        </p>
      )}
      {issues &&
        (issues.length ? (
          <ul className="work-error" aria-label="生成前检查结果">
            {issues.map((issue) => (
              <li key={`${issue.field}:${issue.code}`}>{issueText(issue)}</li>
            ))}
          </ul>
        ) : (
          <p role="status">已保存的草稿通过生成前检查。</p>
        ))}
    </>
  );
  const legacyBody = !inCanvas && (
    <div className="creative-body work-form">
      <div className="creative-product-context">
        <div className="work-row">
          {draft.entry !== 'batch' && <h3>快捷创作</h3>}
          <span className="work-muted">
            {product.sku} · {isVideo ? '视频' : draft.purpose === 'main' ? '主图' : '详情素材'}
          </span>
        </div>
        {(isVideo || draft.entry === 'canvas' || draft.entry === 'batch') && (
          <BoundPhotos product={product} />
        )}
      </div>
      {promptField}
      {outputSettings}
      <div className="work-actions creative-reference-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError('');
            setPicker('template');
          }}
        >
          {draft.template_version ? `切换模板 · V${draft.template_version}` : '应用模板'}
        </button>
        {draft.template_id && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => draftWrite(draft, token, '/template/clear', {}), 'references')}
          >
            取消应用模板
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setError('');
            setPicker('case');
          }}
        >
          添加案例
        </button>
        {(isVideo || draft.entry !== 'batch') && <label className="creative-upload">
          {isVideo ? '上传参考素材' : '上传参考图'}
          <input
            type="file"
            accept={`image/jpeg,image/png,image/webp${isVideo ? ',video/mp4' : ''}`}
            disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              upload(file);
            }}
          />
        </label>}
      </div>
      {!!draft.references.length && (
        <DraftReferenceList
          draft={draft}
          busy={busy}
          preview={previewUrl}
          insert={(ref) => {
            const field = text.current;
            if (!field) return;
            const start = field.selectionStart;
            const tag = referenceTag(ref.id);
            const next = `${prompt.slice(0, start)}${tag}${prompt.slice(field.selectionEnd)}`;
            if (next.length > promptLimit) return;
            edit({ ...values, prompt: next });
            requestAnimationFrame(() => {
              field.focus();
              field.setSelectionRange(start + tag.length, start + tag.length);
            });
          }}
          remove={(ref) => run(() => removeReference(draft, token, ref.id), 'references')}
          updateUsage={(ref, usage) =>
            run(
              () => draftWrite(draft, token, `/references/${ref.id}`, { usage }, 'PATCH'),
              'references',
            )
          }
        />
      )}
      {feedback}
    </div>
  );
  function resetParameters() {
    edit({
      ...values,
      parameters: defaults,
      video: isVideo ? defaultVideo : undefined,
    });
  }

  const saveDraft = (
    <button
      type="button"
      className="work-primary"
      disabled={busy || !dirty}
      onClick={() => run(() => saveDraftInputs(draft, token, values), 'save')}
    >
      保存草稿
    </button>
  );
  const draftActions = !inCanvas && (
    <>
      <button
        type="button"
        aria-label="检查已保存草稿"
        title="检查已保存草稿"
        disabled={busy || dirty}
        onClick={() => {
          start();
          void checkDraft(draft)
            .then((result) => setIssues(result.issues))
            .catch((cause: unknown) => setError(actionError(cause)))
            .finally(() => setBusy(false));
        }}
      >
        检查已保存草稿
      </button>
      {saveDraft}
    </>
  );

  return (
    <article
      className={`work-form creative-editor${inCanvas ? ' creative-in-canvas' : ' work-card'}`}
      aria-label="创作编辑器"
    >
      {inCanvas && imageExecution && (
        <input
          ref={localFile}
          type="file"
          hidden
          disabled={busy}
          aria-label="本地上传文件"
          accept={`image/jpeg,image/png,image/webp${isVideo ? ',video/mp4' : ''}`}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            upload(file);
          }}
        />
      )}
      {inCanvas && imageExecution ? (
        <CanvasComposer
          execution={imageExecution}
          draft={draft}
          sku={product.sku}
          token={token}
          values={{ ...values, video }}
          busy={busy}
          dangling={dangling}
          promptField={promptField}
          generateButton={generateButton}
          references={strip}
          canvasReference={canvasReference}
          feedback={feedback}
          onSaved={onSaved}
          onInsertPreset={(value) => canvasPrompt.current?.insertText(value) ?? false}
          onRememberCaret={() => canvasPrompt.current?.rememberCaret()}
          onChangeParameters={edit}
          onTemplate={() => {
            setError('');
            setPicker('template');
          }}
          onCase={() => {
            setError('');
            setPicker('case');
          }}
          onUpload={openCanvasUpload}
          onLibrary={() => {
            setError('');
            setPicker('library');
          }}
          onPhotos={() => {
            setError('');
            setPicker('photos');
          }}
          onResetParameters={resetParameters}
          onGenerate={async (submit) => {
            start();
            try {
              const saved = dirty ? await saveDraftInputs(draft, token, values) : draft;
              try {
                await submit(saved);
              } finally {
                onSaved(saved);
                if (dirty) onEdit(undefined);
              }
            } catch (cause) {
              setError(actionError(cause));
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : (
        <>
          {legacyBody}
          {(!isVideo || draft.entry === 'batch' || draft.entry === 'quick') && (
            <ImageProduction
              key={draft.id}
              draft={draft}
              token={token}
              disabled={busy || dangling}
              unsaved={dirty}
              promptToolsOnly={isVideo || draft.entry === 'batch'}
              onSaved={onSaved}
              onPrompt={(value) => edit({ ...values, prompt: value })}
              execution={imageExecution}
            />
          )}
          <footer className="work-actions creative-footer">{draftActions}</footer>
        </>
      )}
      {picker === 'photos' && (
        <QuickPhotoPicker
          product={product}
          references={draft.references}
          busy={busy}
          error={error}
          onClose={() => {
            setError('');
            setPicker(undefined);
          }}
          onAdd={addPhotos}
          onUpload={openCanvasUpload}
        />
      )}
      {picker === 'library' && (
        <CreationAssetLibrary taskId={draft.task_id} productId={product.id} sku={product.sku}
          canvasId={draft.id} video={isVideo} references={draft.references} busy={busy} error={error}
          onClose={() => {
            setError('');
            setPicker(undefined);
          }}
          onAdd={(operation) => run(() => operation(draft, token), 'references')} />
      )}
      {picker === 'case' && (
        <Modal title="添加案例参考" className="case-reference-dialog"
          onClose={() => setPicker(undefined)} busy={busy}>
          <CaseBrowser
            categories={categories}
            category={product.category}
            purpose={draft.purpose}
            imageOnly={!isVideo}
            allowVideo={isVideo}
            disabled={busy}
            onPick={(item) =>
              run(
                () => draftWrite(draft, token, '/references', { kind: 'case', source_id: item.id }),
                'references',
              )
            }
          />
          {error && (
            <p role="alert" className="work-error">
              {error}
            </p>
          )}
        </Modal>
      )}
      {picker === 'template' && (
        <TemplatePicker
          title={inCanvas ? '创作设置' : undefined}
          category={product.category}
          purpose={draft.purpose}
          hasPrompt={Boolean(prompt.trim())}
          busy={busy}
          error={error}
          currentTemplate={inCanvas && draft.template_id && draft.template_version
            ? { id: draft.template_id, version: draft.template_version } : undefined}
          onClear={inCanvas && draft.template_id
            ? () => run(() => draftWrite(draft, token, '/template/clear', {}), 'references') : undefined}
          onClose={() => setPicker(undefined)}
          onApply={(template, action) => {
            run(
              () =>
                draftWrite(draft, token, '/template', {
                  template_id: template.id,
                  template_version: template.published_version,
                  prompt_action: action,
                }),
              action,
            );
          }}
        />
      )}
    </article>
  );
}
