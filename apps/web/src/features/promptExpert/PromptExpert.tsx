import { useRef, useState } from 'react';
import { FileImageOutlined, ScanOutlined, StarOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { uploadMediaFile } from '../../shared/api/upload';
import { getTask, type Task } from '../tasks/api';
import { generatePrompts, downloadPrompts, expertError } from './api';
import type { Draft, ExpertMedia, Generate, ImportInput, Result } from './api';
import { ExpertImport } from './ExpertImport';
import { ExpertReferences, type Reference } from './ExpertReferences';
import { ExpertResult } from './ExpertResult';
import { ExpertProductFacts, ExpertTask, ExpertTaskPicker } from './ExpertTask';
import './expert.css';

const imageKinds = [
  ['white', '白底图'], ['spec', '规格图'], ['selling', '卖点图'], ['scene', '场景图'],
  ['detail', '细节图'], ['comparison', '对比图'], ['main-set', '1:1 主图套图'], ['detail-set', '详情页套图'],
] as const;

type Work = {
  mode: Generate['mode'];
  kind: Generate['kind'];
  platform: NonNullable<Generate['platform']>;
  count: number;
  requirements: string;
  references: Reference[];
  last?: { result: Result; input: Generate; task: Task };
};

function defaults(media: ExpertMedia): Work {
  return {
    mode: 'requirements', kind: media === 'image' ? 'selling' : 'video',
    platform: 'domestic', count: 1, requirements: '', references: [],
  };
}

export function PromptExpert({ initialTask, initialProduct, token, onImported }: {
  initialTask?: Task;
  initialProduct?: string;
  token: string;
  onImported: (task: Task, draft: Draft, destination: ImportInput['destination'], position: string) => void;
}) {
  const [media, setMedia] = useState<ExpertMedia>('image');
  const [work, setWork] = useState({ image: defaults('image'), video: defaults('video') });
  const [task, setTask] = useState(initialTask);
  const [productId, setProductId] = useState(initialProduct ??
    (initialTask?.products.length === 1 ? initialTask.products[0].id : ''));
  const [picker, setPicker] = useState(false);
  const [facts, setFacts] = useState(false);
  const [replace, setReplace] = useState(false);
  const [destination, setDestination] = useState<ImportInput['destination']>();
  const [busy, setBusy] = useState<'generate' | 'upload' | 'task' | 'download'>();
  const [error, setError] = useState('');
  const requestInFlight = useRef(false);
  const state = work[media];
  const product = task?.products.find((p) => p.id === productId);
  const video = media === 'video';
  const videoReference = video && state.mode === 'reference';
  const multiple = video ? state.count > 1 : state.kind.endsWith('-set');
  const limit = !video && multiple ? 8 : 1;
  const input: Generate | undefined = task && product && {
    task_id: task.id, product_id: product.id, media, kind: state.kind, mode: state.mode,
    ...(!videoReference && { platform: state.platform, count: state.count }),
    requirements: state.requirements,
    references: state.mode === 'reference' ? state.references.map(({ id, version }) => ({ id, version })) : [],
  };
  const last = state.last;
  const resultProduct = last?.task.products.find((p) => p.id === last.input.product_id);
  const currentScope = Boolean(last && task?.id === last.input.task_id && product?.id === last.input.product_id);
  const stale = !!last && (JSON.stringify(input) !== JSON.stringify(last.input) ||
    product?.fact_version !== last.result.fact_version);

  function update(changes: Partial<Work>) {
    setWork((current) => ({ ...current, [media]: { ...current[media], ...changes } }));
  }

  async function choose(id: string) {
    setBusy('task');
    setError('');
    try {
      const next = await getTask(id);
      if (next.status === 'archived') throw new Error('任务已归档，请选择其他任务。');
      setTask(next);
      setProductId((previous) => next.products.length === 1 ? next.products[0].id :
        next.id === task?.id && next.products.some((row) => row.id === previous) ? previous : '');
      setPicker(false);
    } catch (cause) {
      setError(expertError(cause, '任务未加载，请重试。'));
    } finally {
      setBusy(undefined);
    }
  }

  async function upload(files: File[]) {
    if (requestInFlight.current) return;
    const accepted = video ? ['video/mp4'] : ['image/jpeg', 'image/png', 'image/webp'];
    const maxBytes = (video ? 45 : 10) * 1024 * 1024;
    if (files.some((file) => !accepted.includes(file.type) || !file.size || file.size > maxBytes) ||
      files.length > limit || (limit > 1 && state.references.length + files.length > limit)) {
      setError(video ? '请选择一个不超过 45 MB 的 MP4 视频。' : `请选择最多 ${limit} 张 10 MB 以内的 JPG、PNG 或 WebP 图片。`);
      return;
    }
    requestInFlight.current = true;
    setError('');
    setBusy('upload');
    const refs: Reference[] = [];
    try {
      for (const file of files) {
        const ready = await uploadMediaFile(file, token);
        refs.push({ id: ready.id, version: ready.version, name: ready.filename });
      }
      update({ references: limit === 1 ? refs : [...state.references, ...refs] });
    } catch (cause) {
      if (limit > 1 && refs.length) update({ references: [...state.references, ...refs] });
      setError(expertError(cause, '参考素材上传失败，请重试。'));
    } finally {
      requestInFlight.current = false;
      setBusy(undefined);
    }
  }

  async function generate() {
    if (!input || !task || requestInFlight.current) return;
    requestInFlight.current = true;
    setReplace(false);
    setError('');
    setBusy('generate');
    try {
      const result = await generatePrompts(input, token);
      update({ last: { result, input, task } });
    } catch (cause) {
      setError(expertError(cause, '提示词生成失败，请重试。'));
    } finally {
      requestInFlight.current = false;
      setBusy(undefined);
    }
  }

  async function download(format: 'md' | 'docx') {
    if (!last || busy) return;
    setBusy('download');
    setError('');
    try {
      await downloadPrompts(last.result.items, format, token);
    } catch (cause) {
      setError(expertError(cause, '文档下载失败，请重试。'));
    } finally {
      setBusy(undefined);
    }
  }

  const generateLabel = state.mode === 'requirements' ? '生成提示词' : video ? '生成参考改写提示词' : '一键拆解';
  const referenceReady = state.mode === 'requirements' ||
    (state.references.length > 0 && state.references.length <= limit);
  const requirementsLabel = state.mode === 'reference' ? '希望保留' : '创作要求';
  const hint = video ? (state.mode === 'reference' ? '例如：保留开场推进和特写节奏' :
    '例如：镜头重点、节奏、字幕或声音') : (state.mode === 'reference' ?
    '例如：保留左侧留白和顶部标题位置' : '例如：要突出的卖点、场景、风格或文案');
  const videoPosition = video && task?.positions.find((p) => p.product_id === product?.id && p.purpose === 'video');
  const showCount = !videoReference && multiple;
  const showFactsHint = state.kind === 'comparison' || (state.kind === 'spec' &&
    !['size', 'dimensions', 'capacity', 'specification'].some((key) => product?.facts[key]));

  return (
    <section className="expert-page">
      <header className="expert-toolbar">
        <h1>提示词专家</h1>
        <div className="expert-tabs" role="group" aria-label="提示词类型">
          <button type="button" aria-pressed={!video} disabled={!!busy} onClick={() => { setMedia('image'); setError(''); }}>
            <FileImageOutlined aria-hidden="true" /> 图片提示词
          </button>
          <button type="button" aria-pressed={video} disabled={!!busy} onClick={() => { setMedia('video'); setError(''); }}>
            <VideoCameraOutlined aria-hidden="true" /> 视频提示词
          </button>
        </div>
      </header>
      <div className="expert-columns">
        <section className="expert-panel expert-config" aria-labelledby="expert-input-title">
          <header className="expert-panel-heading"><h2 id="expert-input-title">创作输入</h2></header>
          <div className="expert-config-body">
            <ExpertTask task={task} product={product} open={picker} onPick={() => { if (!busy) { setError(''); setPicker(true); } }}
              onFacts={() => setFacts(true)} onProduct={setProductId} />
            <div className="expert-switch" role="group" aria-label="生成方式">
              <button type="button" aria-pressed={state.mode === 'requirements'} disabled={!!busy}
                onClick={() => update({ mode: 'requirements' })}><StarOutlined aria-hidden="true" /> {video ? '按要求写提示词' : '按需求生成'}</button>
              <button type="button" aria-pressed={state.mode === 'reference'} disabled={!!busy}
                onClick={() => update({ mode: 'reference' })}><ScanOutlined aria-hidden="true" /> {video ? '上传参考视频改写' : '按参考适配'}</button>
            </div>
            {!videoReference && <div className="expert-fields">
              <label className="expert-field">平台分类
                <select value={state.platform} disabled={!!busy}
                  onChange={(event) => update({ platform: event.currentTarget.value as Work['platform'] })}>
                  <option value="domestic">国内电商</option><option value="crossborder">跨境电商</option>
                </select>
              </label>
              {video ? <label className="expert-field">生成范围
                <select value={multiple ? 'multiple' : 'single'} disabled={!!busy} onChange={(event) =>
                  update({ count: event.currentTarget.value === 'single' ? 1 : 3 })}>
                  <option value="single">单条视频</option><option value="multiple">多条视频</option>
                </select>
              </label> : <label className="expert-field">素材类型
                <select value={state.kind} disabled={!!busy} onChange={(event) => {
                  const kind = event.currentTarget.value as Generate['kind'];
                  update({ kind, count: kind.endsWith('-set') ? 5 : 1 });
                }}>
                  <optgroup label="单图">{imageKinds.slice(0, 6).map(([key, name]) =>
                    <option value={key} key={key}>{name}</option>)}</optgroup>
                  <optgroup label="套图">{imageKinds.slice(6).map(([key, name]) =>
                    <option value={key} key={key}>{name}</option>)}</optgroup>
                </select>
              </label>}
            </div>}
            {showCount && <label className="expert-field">生成条数
              <select value={state.count} disabled={!!busy} onChange={(event) => update({ count: Number(event.currentTarget.value) })}>
                {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>}
            {state.mode === 'reference' && <ExpertReferences media={media} items={state.references} limit={limit}
              busy={!!busy} uploading={busy === 'upload'} onUpload={(files) => void upload(files)}
              onChange={(references) => update({ references })} />}
            {showFactsHint && <p className="expert-notice">{state.kind === 'comparison' ?
              '对比数据使用商品资料中有依据的记录。可先补充对比对象、维度及规格说明。' :
              '具体尺寸需取自已确认的商品资料。请先在商品库补充尺寸或规格说明。'}</p>}
            <label className="expert-field expert-requirements">
              <span>{requirementsLabel} <small>选填</small></span>
              <textarea value={state.requirements} placeholder={hint} rows={state.mode === 'reference' ? 3 : 4}
                maxLength={2000} disabled={!!busy} onChange={(event) => update({ requirements: event.currentTarget.value })} />
            </label>
            {videoPosition && <small>任务规格 {videoPosition.ratio ?? '按制作位置'}{videoPosition.duration ? ` · ${videoPosition.duration} 秒` : ''}</small>}
            {error && !picker && <p role="alert" className="expert-error">{error}</p>}
          </div>
          <footer className="expert-panel-footer">
            <button className="expert-primary expert-generate" type="button"
              disabled={!!busy || !input || !referenceReady} onClick={() => last ? setReplace(true) : void generate()}>
              {state.mode === 'reference' ? <ScanOutlined aria-hidden="true" /> : <StarOutlined aria-hidden="true" />}
              {busy === 'generate' ? '正在处理…' : generateLabel}
            </button>
          </footer>
        </section>
        <ExpertResult key={media} result={last?.result} stale={stale} product={resultProduct}
          kind={video
            ? last?.input.mode === 'reference' ? '参考视频改写' : last?.input.count === 1 ? '单条视频' : '多条视频'
            : imageKinds.find(([kind]) => kind === last?.input.kind)?.[1]}
          platform={last?.input.platform ? last.input.platform === 'domestic' ? '国内电商' : '跨境电商' : undefined}
          busy={!!busy} generating={busy === 'generate'} canImport={currentScope} chosen={!!input}
          onChange={(items) => last && update({ last: { ...last, result: { ...last.result, items } } })}
          onDownload={(format) => void download(format)} onImport={setDestination} />
      </div>
      {picker && <ExpertTaskPicker currentId={task?.id} busy={busy === 'task'} error={error}
        onClose={() => { setPicker(false); setError(''); }} onSelect={(id) => void choose(id)} />}
      {facts && product && <ExpertProductFacts product={product} onClose={() => setFacts(false)} />}
      {replace && <Modal title="重新生成提示词" onClose={() => setReplace(false)} className="expert-dialog">
        <div className="expert-dialog-body">
          <p>新结果生成成功后将替换当前正文。你可以先下载已编辑的内容。</p>
          <footer className="expert-inline expert-dialog-actions">
            <button type="button" data-initial-focus onClick={() => setReplace(false)}>取消</button>
            <button className="expert-primary" type="button" onClick={() => void generate()}>确认重新生成</button>
          </footer>
        </div>
      </Modal>}
      {destination && last && task && product && <ExpertImport task={task} product={product}
        media={media} kind={last.input.kind} result={last.result} destination={destination} token={token}
        onClose={() => setDestination(undefined)} onImported={(draft, target, position) => {
          setDestination(undefined);
          onImported(task, draft, target, position);
        }} />}
    </section>
  );
}
