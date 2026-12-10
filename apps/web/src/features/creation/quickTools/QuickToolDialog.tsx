import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckOutlined, LoadingOutlined } from '@ant-design/icons';
import { Modal } from '../../../shared/ui/Modal';
import { actionError } from '../api';
import {
  loadMaterial, replacementLabels, toolLabels, toolPreview, type Material, type Media,
  type ReadyMaterial, type Replacement, type ToolKind, type ToolRegion,
} from './api';
import { ToolMaterialPicker } from './ToolMaterialPicker';
import { ToolRegionEditor } from './ToolRegionEditor';
import { useToolRun } from './useToolRun';
import '../quick-dialog.css';
import './quick-tools.css';

type Destination = 'source' | 'supplement' | Replacement;

function ToolMedia({ source, name, onError }: {
  source: { src: string; media: Media }; name: string; onError?: () => void;
}) {
  if (source.media === 'video') return <video src={source.src} aria-label={name}
    playsInline controls preload="metadata" onError={onError} />;
  if (source.media === 'audio') return <audio src={source.src} aria-label={name}
    controls preload="metadata" onError={onError} />;
  return <img src={source.src} alt={name} onError={onError} />;
}

function FileDetails({ source }: { source: ReadyMaterial }) {
  return <div className="tool-file-info">
    <strong title={source.name}>{source.name}</strong>
    <small>{source.media === 'image' ? `${source.width} × ${source.height}`
      : source.duration !== undefined ? `${Number(source.duration.toFixed(1))} 秒` : ''}</small>
  </div>;
}

export function QuickToolDialog({ kind, context, taskId, productId, draftId, token, current, initial, trigger,
  onClose, onPrompt,
}: {
  kind: ToolKind; context: string; taskId: string; productId: string; draftId?: string; token: string;
  current: Material[]; initial?: Material; trigger?: HTMLElement;
  onClose: () => void; onPrompt: (prompt: string) => void;
}) {
  const reverse = kind.endsWith('-reverse');
  const imageEdit = kind === 'image-edit';
  const remake = kind === 'video-remake';
  const media: Media = kind.startsWith('image-') ? 'image' : 'video';
  const mediaLabel = media === 'image' ? '图片' : '视频';
  const sourceLabel = imageEdit ? '原图' : media === 'image' ? '参考图' : reverse || remake ? '参考视频' : '原视频';
  const [source, setSource] = useState<ReadyMaterial>();
  const [picker, setPicker] = useState<Destination>();
  const [reading, setReading] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const [retryInitial, setRetryInitial] = useState(0);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [prompt, setPrompt] = useState('');
  const instruction = useRef<HTMLTextAreaElement>(null);
  const [regions, setRegions] = useState<ToolRegion[]>([]);
  const [references, setReferences] = useState<ReadyMaterial[]>([]);
  const [replacements, setReplacements] = useState<Partial<Record<Replacement, ReadyMaterial>>>({});
  const [edited, setEdited] = useState<string>();
  const [copyStatus, setCopyStatus] = useState('');
  const tool = useToolRun(token);
  const result = tool.run;
  const frozen = reading || tool.processing;

  useEffect(() => {
    if (!initial) return;
    const controller = new AbortController();
    setReading(true);
    setSourceError('');
    void loadMaterial(initial, controller.signal).then((file) => {
      if (!controller.signal.aborted) setSource(file);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setSourceError(actionError(cause));
    }).finally(() => {
      if (!controller.signal.aborted) setReading(false);
    });
    return () => controller.abort();
  }, [initial, retryInitial]);

  function clearResult() {
    tool.reset();
    setEdited(undefined);
    setCopyStatus('');
  }

  function chooseMaterial(destination: Destination, material: ReadyMaterial) {
    clearResult();
    setSourceError('');
    if (destination === 'source') {
      if (source?.fileId !== material.fileId || source.input.version !== material.input.version) setRegions([]);
      setSource(material);
    } else if (destination === 'supplement') {
      setReferences((items) => items.some((ref) => ref.fileId === material.fileId) ? items : [...items, material]);
    } else {
      setReplacements((items) => ({ ...items, [destination]: material }));
    }
    setPicker(undefined);
  }

  function materialPicker(destination: Destination, allowed: Media[], dismissible = true) {
    return <ToolMaterialPicker key={destination} allowed={allowed} current={current}
      token={token} reverse={reverse} busy={reading}
      onBusy={setReading}
      onSelect={(file) => chooseMaterial(destination, file)} onCancel={dismissible ? () => setPicker(undefined) : undefined} />;
  }

  const sourcePicker = !source || picker === 'source' ? materialPicker('source', [media], Boolean(source)) : null;
  const isSuggestion = reverse && result?.status === 'ready';
  const isComparison = Boolean(result?.previewable);
  const suggestion = edited ?? result?.suggestion ?? '';
  const valid = Boolean(source && (reverse || (remake ? Object.values(replacements).some(Boolean)
    : prompt.trim() && (!imageEdit || regions.length))));
  const title = reverse ? `${mediaLabel}提示词反推` : toolLabels[kind];
  const twoPane = isSuggestion || isComparison || Boolean(source && !reverse);

  function process() {
    if (!source || !valid || frozen) return;
    setSourceError('');
    void tool.process({
      kind, source: source.input, task_id: taskId, product_id: productId, draft_id: draftId,
      prompt: reverse ? '' : prompt, regions: imageEdit ? regions : undefined,
      references: references.map((item) => item.input),
      replacements: remake ? Object.fromEntries(Object.entries(replacements).flatMap(
        ([key, item]) => item ? [[key, item.input]] : [])) : undefined,
    });
  }

  let body: ReactNode;
  const sourceInfo = source && <div className="tool-source-info">
    <div><span className="tool-source-caption">{sourceLabel}</span><FileDetails source={source} /></div>
    <button type="button" disabled={frozen} onClick={() => setPicker('source')}>更换素材</button>
  </div>;
  const sourceDetails = source && <div className="tool-source">
    {sourceInfo}
    <div className="tool-source-media">
      <ToolMedia source={source} name="原素材" onError={() => setSourceError('素材预览不可用，请重新读取或更换素材。')} />
    </div>
  </div>;

  const promptField = <label className="tool-prompt">
    <strong>{remake ? '补充要求（可选）' : '编辑提示词'}</strong>
    <textarea ref={instruction} rows={4} maxLength={2500} disabled={frozen} value={prompt} onChange={(event) => {
      clearResult();
      setPrompt(event.target.value);
    }} placeholder={imageEdit ? '例如：移除区域 1 内的道具，区域 2 换成参考图中的物品。'
      : remake ? '补充哪些镜头需要应用替换。' : '例如：2–4 秒移除桌边的水杯，保留商品和原运镜。'} />
  </label>;

  const supplements = <>
    <div className="tool-supplements">
      {references.map((file) => <div className="tool-file-line" key={file.fileId}>
        <FileDetails source={file} />
        <button type="button" disabled={frozen} aria-label={`移除${file.name}`} onClick={() => {
          clearResult();
          setReferences(references.filter((ref) => ref.fileId !== file.fileId));
        }}>移除</button>
      </div>)}
      {references.length < 3 && <button type="button" disabled={frozen} onClick={() => setPicker('supplement')}>
        {imageEdit ? '添加参考图（可选）' : '添加参考素材（可选）'}
      </button>}
    </div>
    {picker === 'supplement' && materialPicker('supplement', imageEdit ? ['image'] : ['image', 'video', 'audio'])}
  </>;

  if (source && isComparison && result) {
    body = <>
      <div className="tool-compare" aria-label="处理前后对比">
        <figure><figcaption>处理前</figcaption><ToolMedia source={source} name="处理前" /></figure>
        <figure data-result><figcaption>处理后</figcaption><ToolMedia source={{ src: `${toolPreview(result.id)}?preview=${previewRevision}`, media }} name="处理后"
          onError={() => setSourceError('结果预览读取失败，请重试。')} /></figure>
      </div>
      <div className="tool-file-line"><FileDetails source={source} />
        <button type="button" disabled={frozen} onClick={() => setPicker('source')}>更换素材</button>
      </div>
      {sourcePicker}
    </>;
  } else if (source && isSuggestion) {
    body = <div className="tool-result-grid">
      <div className="tool-suggestion">
        <label className="tool-prompt"><strong>提示词建议</strong>
          <textarea rows={8} maxLength={6000} value={suggestion} onChange={(event) => {
            setEdited(event.target.value); setCopyStatus('');
          }} />
        </label>
        {result?.summary && <details><summary>镜头摘要</summary><p>{result.summary}</p></details>}
      </div>
      <aside>{sourceDetails}{sourcePicker}</aside>
    </div>;
  } else if (source && imageEdit) {
    body = <div className="tool-edit-grid">
      <div className="tool-settings tool-edit-stage">
        {sourceInfo}
        <ToolRegionEditor source={source} regions={regions} disabled={frozen} onChange={setRegions} />
        {sourcePicker}
      </div>
      <div className="tool-settings">
        {promptField}
        <div className="tool-edit-presets">
          {['人物', '物品'].map((subject) => <button type="button" key={subject} disabled={frozen} onClick={() => {
            const location = regions.length ? `区域 ${regions.length} 内` : '选区内';
            const next = `移除${location}的${subject}，保留商品和其他区域。`;
            setPrompt((current) => current.includes(next) ? current
              : [current.trimEnd(), next].filter(Boolean).join('\n').slice(0, 2500));
            instruction.current?.focus();
          }}>去{subject}</button>)}
        </div>
        {supplements}
      </div>
    </div>;
  } else if (source && remake) {
    body = <div className="tool-video-grid">
      <aside className="tool-video-source">
        {sourceDetails}{sourcePicker}
      </aside>
      <div className="tool-settings">
        <strong>替换内容</strong>
        <div className="tool-replacements">
          {(Object.keys(replacementLabels) as Replacement[]).map((key) => {
            const file = replacements[key];
            const label = replacementLabels[key];
            return <div key={key} className="tool-replacement-row">
              <strong>{label}</strong>
              <span title={file?.name}>{file?.name ?? '不替换'}</span>
              <button type="button" disabled={frozen} aria-label={`${file ? '更换' : '选择'}${label}`}
                onClick={() => setPicker(key)}>{file ? '更换' : '选择'}</button>
              {file && <button type="button" disabled={frozen} aria-label={`移除${label}`}
                onClick={() => { clearResult(); setReplacements({ ...replacements, [key]: undefined }); }}>×</button>}
            </div>;
          })}
        </div>
        {picker && picker !== 'source' && picker !== 'supplement'
          && materialPicker(picker, picker === 'audio' ? ['audio'] : ['image', 'video'])}
        <div className="tool-replacement-prompt">{promptField}</div>
      </div>
    </div>;
  } else if (source && !reverse) {
    body = <div className="tool-video-grid">
      <aside className="tool-video-source">{sourceDetails}{sourcePicker}</aside>
      <div className="tool-settings">{promptField}{supplements}</div>
    </div>;
  } else {
    body = <>
      {sourceDetails ?? <div className="tool-source-label">
        <strong>选择{sourceLabel}</strong>
      </div>}
      {sourcePicker}
    </>;
  }

  function close() {
    if (frozen && !tool.retryPoll) return;
    tool.reset();
    onClose();
  }

  return <Modal title={title} viewport returnFocusTo={trigger} onClose={close}
    header={<div className="quick-dialog-heading"><strong>{title}</strong><small>{context}</small></div>}
    busy={frozen && !tool.retryPoll} className={`quick-dialog quick-tool-dialog${twoPane
      ? ' quick-tool-expanded' : ''}`}>
    <div className="quick-tool-body">
      {body}
      {sourceError && <p role="alert" className="work-error tool-notice">{sourceError}{initial && !source &&
        <button type="button" disabled={reading} onClick={() => setRetryInitial((n) => n + 1)}>重试</button>}
      </p>}
      {sourceError && isComparison && <button type="button" onClick={() => {
        setSourceError('');
        setPreviewRevision((value) => value + 1);
      }}>重试预览</button>}
      {tool.error && <div className="tool-notice tool-status" role="alert">
        {tool.error} {tool.retryPoll && <button type="button" onClick={tool.retryPoll}>重试读取结果</button>}
      </div>}
      {copyStatus && <p role="status">{copyStatus}</p>}
    </div>
    <footer className="quick-dialog-footer quick-tool-footer">
      {tool.processing && <span role="status" className="tool-inline-status"><LoadingOutlined aria-hidden="true" /> 处理中…</span>}
      {isSuggestion && <span className="tool-inline-status">尚未应用</span>}
      {result?.status === 'saved' && <span role="status" className="tool-saved"><CheckOutlined aria-hidden="true" /> 已保存到资产库</span>}
      <div className="work-actions">
        {result?.status === 'saved' && <button type="button" onClick={close}>完成</button>}
        {isSuggestion ? <>
          <button type="button" className="tool-copy" disabled={!suggestion.trim()} onClick={() => {
            if (!navigator.clipboard) {
              setCopyStatus('自动复制失败，可选中正文手动复制。');
              return;
            }
            void navigator.clipboard.writeText(suggestion).then(() => setCopyStatus('已复制'))
              .catch(() => setCopyStatus('自动复制失败，可选中正文手动复制。'));
          }}>复制提示词</button>
          <button type="button" className="work-primary" disabled={!suggestion.trim()}
            onClick={() => onPrompt(suggestion.trim())}>引入提示词框</button>
        </> : isComparison
          ? result?.status === 'ready' && <>
            <button type="button" disabled={frozen} onClick={() => { clearResult(); setSourceError(''); }}>返回设置</button>
            <button type="button" className="work-primary" disabled={frozen || Boolean(sourceError)}
              onClick={() => void tool.save()}>另存为新素材</button>
          </>
          : <button type="button" className="work-primary" disabled={frozen || !valid || Boolean(sourceError)}
            onClick={process}>{reverse ? '开始反推' : remake ? '执行替换' : '生成编辑预览'}</button>}
      </div>
    </footer>
  </Modal>;
}
