import { useEffect, useState, type ReactNode } from 'react';
import {
  AimOutlined, AudioOutlined, BgColorsOutlined, CheckOutlined, CopyOutlined, ExperimentOutlined,
  FileImageOutlined, FileTextOutlined, LoadingOutlined, PlusOutlined, RetweetOutlined, SwapOutlined,
  UserOutlined,
} from '@ant-design/icons';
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

const toolAppearance = {
  'image-reverse': { icon: FileTextOutlined, subtitle: '提取构图、光线和主体描述' },
  'video-reverse': { icon: FileTextOutlined, subtitle: '提取镜头、运镜和节奏' },
  'image-edit': { icon: AimOutlined, subtitle: '标记区域并描述要改动的内容' },
  'video-remake': { icon: RetweetOutlined, subtitle: '替换原片中的物品、人物、场景或音频' },
  'video-edit': { icon: ExperimentOutlined, subtitle: '用文字指定镜头里的改动' },
};

const replacementIcons = {
  object: FileImageOutlined, person: UserOutlined, scene: BgColorsOutlined, audio: AudioOutlined,
};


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

export function QuickToolDialog({ kind, taskId, productId, draftId, token, current, initial, trigger,
  onClose, onPrompt,
}: {
  kind: ToolKind; taskId: string; productId: string; draftId?: string; token: string;
  current: Material[]; initial?: Material; trigger?: HTMLElement;
  onClose: () => void; onPrompt: (prompt: string) => void;
}) {
  const reverse = kind.endsWith('-reverse');
  const imageEdit = kind === 'image-edit';
  const remake = kind === 'video-remake';
  const media: Media = kind.startsWith('image-') ? 'image' : 'video';
  const [source, setSource] = useState<ReadyMaterial>();
  const [picker, setPicker] = useState<Destination>();
  const [reading, setReading] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const [retryInitial, setRetryInitial] = useState(0);
  const [previewRevision, setPreviewRevision] = useState(0);
  const [prompt, setPrompt] = useState('');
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
      token={token} reverse={reverse} busy={reading} prominent={destination === 'source' && !source}
      onBusy={setReading}
      onSelect={(file) => chooseMaterial(destination, file)} onCancel={dismissible ? () => setPicker(undefined) : undefined} />;
  }

  const sourcePicker = !source || picker === 'source' ? materialPicker('source', [media], Boolean(source)) : null;
  const isSuggestion = reverse && result?.status === 'ready';
  const isComparison = Boolean(result?.previewable);
  const suggestion = edited ?? result?.suggestion ?? '';
  const valid = Boolean(source && (reverse || (remake ? Object.values(replacements).some(Boolean)
    : prompt.trim() && (!imageEdit || regions.length))));
  const title = toolLabels[kind];
  const { icon: ToolIcon, subtitle } = toolAppearance[kind];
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
  const sourceDetails = source && <div className="tool-source">
    <div className="tool-source-media">
      <ToolMedia source={source} name="原素材" onError={() => setSourceError('素材预览不可用，请重新读取或更换素材。')} />
    </div>
    <FileDetails source={source} />
    <button type="button" className="tool-quiet" disabled={frozen} onClick={() => setPicker('source')}>
      <SwapOutlined aria-hidden="true" /> 更换素材
    </button>
  </div>;

  const promptField = <label className="tool-prompt">
    <strong>{remake ? '补充替换要求（选填）' : '编辑提示词'}</strong>
    <textarea rows={5} maxLength={2500} disabled={frozen} value={prompt} onChange={(event) => {
      clearResult();
      setPrompt(event.target.value);
    }} placeholder={imageEdit ? '例如：移除区域 1 内的道具，区域 2 换成参考图中的物品。'
      : remake ? '补充哪些镜头需要应用替换。' : '例如：2–4 秒移除桌边的水杯，保留商品和原运镜。'} />
  </label>;

  const supplements = <>
    <div className="tool-supplements">
      <strong>补充参考 <small>选填</small></strong>
      {references.map((file) => <div className="tool-file-line" key={file.fileId}>
        <FileDetails source={file} />
        <button type="button" disabled={frozen} aria-label={`移除${file.name}`} onClick={() => {
          clearResult();
          setReferences(references.filter((ref) => ref.fileId !== file.fileId));
        }}>移除</button>
      </div>)}
      {references.length < 3 && <button type="button" disabled={frozen} onClick={() => setPicker('supplement')}><PlusOutlined aria-hidden="true" /> 添加参考素材</button>}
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
        <label className="tool-prompt"><strong>反推提示词</strong>
          <textarea rows={8} maxLength={6000} value={suggestion} onChange={(event) => {
            setEdited(event.target.value); setCopyStatus('');
          }} />
        </label>
        {result?.summary && <details><summary>镜头摘要</summary><p>{result.summary}</p></details>}
      </div>
      <aside><strong className="tool-section-label">参考素材</strong>{sourceDetails}{sourcePicker}</aside>
    </div>;
  } else if (source && imageEdit) {
    body = <div className="tool-edit-grid">
      <div className="tool-settings tool-edit-stage">
        <ToolRegionEditor source={source} regions={regions} disabled={frozen} onChange={setRegions} />
        <div className="tool-file-line"><FileDetails source={source} />
          <button type="button" className="tool-quiet" disabled={frozen}
            onClick={() => setPicker('source')}><SwapOutlined aria-hidden="true" /> 更换素材</button>
        </div>
        {sourcePicker}
      </div>
      <div className="tool-settings">{promptField}{supplements}</div>
    </div>;
  } else if (source && remake) {
    const armed = Object.values(replacements).filter(Boolean).length;
    body = <div className="tool-video-grid">
      <aside className="tool-video-source">
        <strong className="tool-section-label">参考视频</strong>
        {sourceDetails}{sourcePicker}
      </aside>
      <div className="tool-settings">
        <div className="tool-replacement-heading">
          <strong>替换项</strong><small>{armed ? `已选择 ${armed} 项` : '选择要替换的内容'}</small>
        </div>
        <div className="tool-replacements">
          {(Object.keys(replacementLabels) as Replacement[]).map((key) => {
            const file = replacements[key];
            const label = replacementLabels[key];
            const Icon = replacementIcons[key];
            return <div key={key} className="tool-replacement-row" data-selected={Boolean(file)}>
              <strong><Icon aria-hidden="true" /> {label}</strong>
              <span title={file?.name}>{file?.name ?? '保留原片'}</span>
              <button type="button" disabled={frozen} aria-label={`${file ? '更换' : '选择'}${label}`}
                onClick={() => setPicker(key)}>{file ? '更换' : '选择'}</button>
              {file && <button type="button" disabled={frozen} aria-label={`移除${label}`}
                onClick={() => { clearResult(); setReplacements({ ...replacements, [key]: undefined }); }}>移除</button>}
            </div>;
          })}
        </div>
        {picker && picker !== 'source' && picker !== 'supplement'
          && materialPicker(picker, picker === 'audio' ? ['audio'] : ['image', 'video'])}
        {promptField}
      </div>
    </div>;
  } else if (source && !reverse) {
    body = <div className="tool-video-grid">
      <aside className="tool-video-source"><strong className="tool-section-label">原视频</strong>
        {sourceDetails}{sourcePicker}
      </aside>
      <div className="tool-settings">{promptField}{supplements}</div>
    </div>;
  } else {
    body = <>
      {sourceDetails ?? <div className="tool-source-label">
        <strong>{reverse ? `选择用于反推的${media === 'image' ? '图片' : '视频'}`
          : imageEdit ? '选择要编辑的原图' : remake ? '选择参考视频' : '选择原视频'}</strong>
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
    header={<div className="quick-dialog-heading">
      <ToolIcon aria-hidden="true" />
      <div><strong>{title}</strong><small>{subtitle}</small></div>
    </div>}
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
      {result?.status === 'saved' && <span role="status" className="tool-saved"><CheckOutlined aria-hidden="true" /> 已保存到资产库</span>}
      <div className="work-actions">
        <button type="button" className="tool-footer-dismiss" disabled={frozen && !tool.retryPoll} onClick={close}>{result?.status === 'saved' ? '完成' : '返回'}</button>
        {isSuggestion ? <>
          <button type="button" className="tool-copy" disabled={!suggestion.trim()} onClick={() => {
            if (!navigator.clipboard) {
              setCopyStatus('自动复制失败，可选中正文手动复制。');
              return;
            }
            void navigator.clipboard.writeText(suggestion).then(() => setCopyStatus('已复制'))
              .catch(() => setCopyStatus('自动复制失败，可选中正文手动复制。'));
          }}><CopyOutlined aria-hidden="true" /> 复制提示词</button>
          <button type="button" className="work-primary" disabled={!suggestion.trim()}
            onClick={() => onPrompt(suggestion.trim())}><FileTextOutlined aria-hidden="true" /> 引入提示词框</button>
        </> : isComparison
          ? <button type="button" className="work-primary" disabled={frozen || result?.status === 'saved' || Boolean(sourceError)}
            onClick={() => void tool.save()}>另存为新素材</button>
          : <button type="button" className="work-primary" disabled={frozen || !valid || Boolean(sourceError)}
            onClick={process}>{reverse ? '开始反推' : remake ? '执行替换' : '开始编辑'}</button>}
      </div>
    </footer>
  </Modal>;
}
