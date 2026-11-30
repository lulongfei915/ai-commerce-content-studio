import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckOutlined, DownOutlined, FileTextOutlined, PlusOutlined, RightOutlined, ThunderboltOutlined, UndoOutlined, UploadOutlined } from '@ant-design/icons';

import { apiFetch, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { isSelectPickerOpen } from '../../shared/ui/selectPicker';
import { CaseBrowser } from '../cases/CaseBrowser';
import type { Category, Product } from '../products/api';
import { photoPreviewUrl } from '../products/preview';
import { TemplateOptions, TemplatePicker } from '../templates/TemplatePicker';
import type { Template } from '../templates/api';
import { actionError, addProductPhotoReference, defaultVideo, defaults, draftWrite, referencePreview, removeReference,
  saveDraftInputs, uploadReference, type Draft, type DraftEdits } from './api';
import { BatchPhoto } from './BatchList';
import { DraftReferenceList } from './DraftReferenceList';
import { QuickMaterialMenu, QuickPhotoPicker } from './QuickMaterials';
import { QuickParameterPopover } from './QuickParameterPopover';
import { QuickParameters } from './QuickParameters';
import { ReferenceThumbnail } from './ReferenceThumbnail';
import { StoryboardControl } from './StoryboardControl';
import { VideoFields } from './VideoFields';

const presets = {
  image: [
    ['简洁棚拍', '使用干净的棚拍背景与柔和光线，保持商品外观与实拍一致。'],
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
type PromptCard = components['schemas']['Card'];

export function BatchEditor({ draft, product, categories, token, purpose, busy, edits, onEdit,
  onSaved, onBusy, onScope, onReferences, references }: {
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
  onReferences: () => void;
  references?: ReactNode;
}) {
  const isVideo = draft.purpose === 'video';
  const original = {
    prompt: draft.prompt, parameters: draft.parameters ?? defaults,
    video: isVideo ? draft.video_parameters ?? defaultVideo : undefined,
  };
  const value = edits ?? original;
  const specs = value.video ?? value.parameters;
  const [template, setTemplate] = useState(false);
  const [caseView, setCaseView] = useState<'inline' | 'dialog'>();
  const [selectingPhotos, setSelectingPhotos] = useState(false);
  const [parameterMenu, setParameterMenu] = useState<'model' | 'specs'>();
  const [issue, setIssue] = useState('');
  const [undo, setUndo] = useState<string>();
  const [suggestion, setSuggestion] = useState<Suggestion>();
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [cards, setCards] = useState<PromptCard[]>();
  const [cardsFailed, setCardsFailed] = useState(false);
  const upload = useRef<HTMLInputElement>(null);
  const path = `/creations/${draft.id}/assistances`;
  const inherited = !draft.batch_overrides?.includes('prompt') && value.prompt === original.prompt;

  useEffect(() => {
    if (references) return;
    const request = new AbortController();
    void apiFetch<Suggestion[]>(path, { signal: request.signal }).then(([latest]) => {
      if (!request.signal.aborted) setSuggestion(latest);
    }).catch(() => {});
    return () => request.abort();
  }, [path, references]);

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

  function loadCards() {
    setCardsFailed(false);
    void apiFetch<PromptCard[]>('/prompt-cards').then(setCards).catch(() => setCardsFailed(true));
  }

  function cardOptions(close?: () => void) {
    if (cardsFailed) return <button type="button" className="batch-plain" disabled={busy}
      onClick={loadCards}>加载失败，重试</button>;
    if (!cards) return <span role="status">正在加载快捷词…</span>;
    const matching = cards.filter((card) => (card.media ?? 'image') === (isVideo ? 'video' : 'image'));
    return matching.length ? matching.map((card) => (
      <button key={card.id} type="button" className="batch-plain"
        disabled={busy} onClick={() => { append(card.prompt); close?.(); }}>{card.title}</button>
    )) : <small>暂无快捷词</small>;
  }

  function openCase() {
    setIssue('');
    setCaseView('dialog');
  }

  const casePicker = <CaseBrowser categories={categories} category={product.category}
    purpose={draft.purpose} imageOnly={!isVideo} allowVideo={isVideo} disabled={busy}
    onPick={(item) => void run(async () => {
      onSaved(await draftWrite(await prepare(), token, '/references', { kind: 'case', source_id: item.id }));
      setCaseView(undefined);
    })} />;
  const templateLabel = draft.template_version ? `切换模板 · V${draft.template_version}` : '应用模板';
  const templateOptions = {
    category: product.category,
    purpose: draft.purpose,
    hasPrompt: Boolean(value.prompt.trim()),
    busy,
    error: issue,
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

  const pane = references ? (
    <div className="work-form batch-reference-view">
      {product.photos.length > 0 && <div className="batch-reference-group">
        <h3>商品实拍</h3>
        <div className="batch-photo-options" role="group" aria-label="当前商品实拍">
          {product.photos.map((photo, index) => (
            <BatchReferencePhoto key={`${product.id}-${photo.file_id}-${photo.version}`}
              src={photoPreviewUrl(product.id, photo.file_id)}
              label={`实拍 ${index + 1}`}
              added={draft.references.some((reference) => reference.file_id === photo.file_id)}
              busy={busy} onAdd={() => void run(async () => {
                onSaved(await addProductPhotoReference(await prepare(), token, photo));
              })} />
          ))}
        </div>
      </div>}
      <div className="batch-reference-actions">
        <button type="button" disabled={busy} onClick={() => upload.current?.click()}>
          <UploadOutlined aria-hidden="true" /> 本地上传
        </button>
        <button type="button" onClick={() => setCaseView(caseView === 'inline' ? undefined : 'inline')} disabled={busy}
          aria-expanded={caseView === 'inline'}>
          <PlusOutlined aria-hidden="true" /> 添加案例参考
        </button>
      </div>
      {caseView === 'inline' && casePicker}
      {draft.references.length > 0 && <section className="batch-reference-group" aria-label="已添加参考">
        <h3>已添加参考</h3>
        <DraftReferenceList draft={draft} busy={busy}
          preview={(ref) => referencePreview(draft, ref)}
          insert={(ref) => append(`[[ref:${ref.id}]]`)}
          remove={(ref) => void run(async () => onSaved(await removeReference(await prepare(), token, ref.id)))}
          updateUsage={(ref, usage) => void run(async () => {
            onSaved(await draftWrite(await prepare(), token, `/references/${ref.id}`, { usage }, 'PATCH'));
          })} />
      </section>}
      {references}
    </div>
  ) : (
    <>
      <button type="button" className="batch-plain batch-context" aria-label="商品与用途"
        onClick={onScope} disabled={busy}>
        <BatchPhoto product={product} />
        <span><strong>{product.name}</strong><small>{product.sku} · {purpose}</small></span>
        <RightOutlined />
      </button>
      <div className="batch-composer">
        <div className="batch-composer-heading">
          <label htmlFor={`batch-prompt-${draft.id}`}>提示词</label>
          <small>{inherited ? '沿用公共默认' : '已单独调整'}</small>
        </div>
        <textarea id={`batch-prompt-${draft.id}`} maxLength={6000} disabled={busy}
          placeholder={isVideo ? '描述镜头、动作与场景。' : '描述画面、光线与构图，也可以添加参考素材。'}
          value={value.prompt} onChange={(event) => edit({ ...value, prompt: event.target.value })} />
        <div className="batch-composer-tools">
          <div className="batch-material-actions">
            {!isVideo && <QuickMaterialMenu label="添加参考" disabled={busy} onCases={openCase}
              onPhotos={() => { setIssue(''); setSelectingPhotos(true); }}
              onUpload={() => upload.current?.click()} />}
            <button type="button" className="batch-plain" disabled={busy} onClick={() => {
              setCaseView(undefined);
              onReferences();
            }} aria-label={isVideo ? undefined : '管理参考'}>
              {draft.references[0]?.media === 'image'
                ? <img src={referencePreview(draft, draft.references[0])} alt="" />
                : isVideo && <PlusOutlined />}
              {draft.references.length ? `参考 · ${draft.references.length}` : isVideo ? '添加参考' : '管理参考'}
            </button>
          </div>
          <button type="button" className="batch-plain" disabled={busy || !value.prompt.trim()}
            onClick={() => void run(async () => {
              const saved = await prepare();
              setSuggestion(await apiWrite<Suggestion>(path, token, {
                kind: 'optimize', expected_version: saved.version,
              }));
            })}><ThunderboltOutlined aria-hidden="true" /> 优化提示词</button>
        </div>
        {value.video ? <div className="batch-parameter-bar" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setParameterMenu(undefined);
        }} onKeyDown={(event) => {
          if (event.key !== 'Escape' || !parameterMenu || isSelectPickerOpen(event.target)) return;
          event.currentTarget.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
          setParameterMenu(undefined);
          event.preventDefault();
          event.stopPropagation();
        }}>
          <button type="button" className="batch-plain" aria-label="生成模型"
            aria-expanded={parameterMenu === 'model'} disabled={busy}
            onClick={() => setParameterMenu(parameterMenu === 'model' ? undefined : 'model')}>
            {value.video.model === 'seedance-2.5' ? 'Seedance 2.5' : 'Seedance 2.0'} <DownOutlined />
          </button>
          <button type="button" className="batch-plain" aria-label="画面规格"
            aria-expanded={parameterMenu === 'specs'} disabled={busy}
            onClick={() => setParameterMenu(parameterMenu === 'specs' ? undefined : 'specs')}>
            {specs.ratio} · {specs.resolution} · {value.video.duration}s <DownOutlined />
          </button>
          <select aria-label="输出条数" disabled={busy} value={specs.count ?? 1}
            onChange={(event) => {
              const count = Number(event.target.value);
              if (value.video) edit({ ...value, video: { ...value.video, count } });
            }}>
            {[1, 2, 3, 4, 5, 6].map((count) => (
              <option key={count} value={count}>{count} 条</option>
            ))}
          </select>
          {parameterMenu && <fieldset className="batch-parameter-popover work-form" disabled={busy}
            aria-label={parameterMenu === 'model' ? '生成模型' : '画面规格'}>
            <VideoFields value={value.video} group={parameterMenu} onChange={(video) => edit({ ...value, video })} />
          </fieldset>}
        </div> : <div className="batch-parameter-bar batch-image-tools">
          <QuickParameters value={value} onChange={edit} disabled={busy} anchored />
          <QuickParameterPopover label={templateLabel} panelLabel="应用公司模板" width="wide" anchored
            open={template} disabled={busy} onOpen={(open) => {
              if (busy) return;
              setIssue('');
              setTemplate(open);
            }} triggerContent={<>
              <FileTextOutlined aria-hidden="true" /> {templateLabel} <DownOutlined aria-hidden="true" />
            </>}>
            {() => <TemplateOptions {...templateOptions} onClear={clearTemplate} />}
          </QuickParameterPopover>
        </div>}
      </div>
      {isVideo && <div className="batch-template-line">
        <small>{draft.template_version ? `公司模板 · V${draft.template_version}` : '未选模板'}</small>
        <button type="button" className="batch-plain" disabled={busy} onClick={() => setTemplate(true)}>选择公司模板</button>
        {clearTemplate && <button type="button" className="batch-plain" disabled={busy} onClick={clearTemplate}>
          移除模板
        </button>}
      </div>}
      <div className={`batch-shortcuts${isVideo ? '' : ' batch-image-tools'}`}>
        {presets[isVideo ? 'video' : 'image'].map(([label, text]) => (
          <button key={label} type="button" className="batch-plain" disabled={busy} onClick={() => append(text)}>{label}</button>
        ))}
        <button type="button" className="batch-plain" disabled={busy}
          onClick={isVideo ? onReferences : openCase}>更多灵感 <RightOutlined aria-hidden="true" /></button>
        {isVideo ? <details>
          <summary onClick={() => {
            if (!cards && !cardsFailed) loadCards();
          }}>快捷词 <DownOutlined /></summary>
          <div className="batch-parameter-popover">{cardOptions()}</div>
        </details> : <QuickParameterPopover label="快捷词" width="compact" anchored
          open={shortcutsOpen && !busy} disabled={busy} onOpen={(open) => {
            setShortcutsOpen(open);
            if (open && !cards && !cardsFailed) loadCards();
          }} triggerContent={<>快捷词 <DownOutlined aria-hidden="true" /></>}>
          {cardOptions}
        </QuickParameterPopover>}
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
        {value.video && <StoryboardControl draft={draft} product={product} video={value.video}
          token={token} busy={busy} dirty={Boolean(edits)} prepare={async () => {
            onBusy(true);
            try { return await prepare(); } finally { onBusy(false); }
          }} onSaved={onSaved} />}
        {edits && <button type="button" className="batch-plain" disabled={busy}
          onClick={() => void run(async () => { await prepare(); })}>保存草稿</button>}
      </div>
    </>
  );
  return (
    <div className="batch-compose-area" aria-label="创作编辑器">
      {pane}
      <input ref={upload} type="file" hidden aria-label="上传参考素材"
        accept={`image/jpeg,image/png,image/webp${isVideo ? ',video/mp4' : ''}`} disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void run(async () => onSaved(await uploadReference(await prepare(), token, file)));
        }} />
      {issue && !template && !selectingPhotos && caseView !== 'dialog' &&
        <p role="alert" className="work-error">{issue}</p>}
      {isVideo && template && <TemplatePicker {...templateOptions} onClose={() => setTemplate(false)} />}
      {!references && caseView === 'dialog' && <Modal title="案例灵感" busy={busy} onClose={() => {
        setIssue('');
        setCaseView(undefined);
      }}>
        {issue && <p role="alert" className="work-error">{issue}</p>}
        {casePicker}
      </Modal>}
      {selectingPhotos && <QuickPhotoPicker product={product} references={draft.references}
        busy={busy} error={issue} onClose={() => {
          setIssue('');
          setSelectingPhotos(false);
        }} onUpload={() => {
          setSelectingPhotos(false);
          upload.current?.click();
        }} onAdd={(photos) => void run(async () => {
          let saved = await prepare();
          for (const photo of photos) {
            saved = await addProductPhotoReference(saved, token, photo);
            onSaved(saved);
          }
          setSelectingPhotos(false);
        })} />}
    </div>
  );
}

function BatchReferencePhoto({ src, label, added, busy, onAdd }: {
  src: string;
  label: string;
  added: boolean;
  busy: boolean;
  onAdd: () => void;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const name = [label, unavailable && '预览不可用', added && '已添加'].filter(Boolean).join(' · ');
  return (
    <button type="button" className="batch-reference-photo" disabled={busy || added}
      aria-label={name} aria-pressed={added} title={name} onClick={onAdd}>
      <ReferenceThumbnail src={src} onUnavailable={() => setUnavailable(true)} />
      {added && <span className="batch-reference-check"><CheckOutlined aria-hidden="true" /></span>}
      <small>{unavailable ? '预览不可用' : label}</small>
    </button>
  );
}
