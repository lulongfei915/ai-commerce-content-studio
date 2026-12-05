import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import { Modal } from '../../shared/ui/Modal';
import { actionError, draftWrite, type Draft } from '../creation/api';
import { resultPreview, type TaskResult } from '../creation/results';
import { statusLabel } from '../canvas/status';
import { purposeLabel, purposes, type Task } from './api';

type SourceDetails = components['schemas']['SourceDetails'];

function useLibraryData<T>(path?: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    if (!path) return;
    const ctl = new AbortController();
    setData(undefined);
    setError('');
    void apiFetch<T>(path, { signal: ctl.signal })
      .then((value) => {
        if (!ctl.signal.aborted) setData(value);
      })
      .catch((e) => {
        if (!ctl.signal.aborted) setError(actionError(e));
      });
    return () => ctl.abort();
  }, [path, attempt]);
  return { data, error, retry };
}

function productName(product: string, sku: string) {
  const suffix = ` · ${sku}`;
  return sku && product.endsWith(suffix) ? product.slice(0, -suffix.length) : product;
}

function LibraryFields({ fields }: { fields: Record<string, string | undefined> }) {
  return (
    <dl className="library-fields">
      {Object.entries(fields).map(([label, value]) => value && (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function LibrarySource({
  item,
  title,
  canUse,
  canPlay,
  close,
  reference,
}: {
  item: TaskResult;
  title: string;
  canUse: boolean;
  canPlay: boolean;
  close: () => void;
  reference: () => void;
}) {
  const { data, error, retry } = useLibraryData<SourceDetails>(
    `/assets/${item.version_id}/source`,
  );
  const [videoFailed, setVideoFailed] = useState(false);
  const preview =
    item.previewable && item.file_version
      ? resultPreview(item.task_id, item.version_id, item.file_version, item.version)
      : undefined;
  const creator = data?.creator;
  const evidence = data?.evidence?.split(' · ').filter((part) =>
    !/^0\s*份/.test(part) && part !== '历史输入快照未记录',
  ).join(' · ');
  const template = data?.template === '未使用模板' || data?.template === '历史版本未记录'
    ? undefined : data?.template;
  const provenance = {
    创建人: creator?.startsWith('retired-') ? '历史成员' : creator ?? undefined,
    模板版本: template,
    输入依据: evidence,
    场景: item.scene ?? undefined,
    SKU: item.sku,
  };
  return (
    <Modal title="公司素材详情" className="library-dialog library-source-dialog" onClose={close}>
      <div className="library-dialog-body">
        <div className="library-source-preview">
          {item.media === 'image' ? (
            <CardPreviewImage src={preview && `${preview}&detailed=true`} alt={title} />
          ) : canPlay && preview && !videoFailed ? (
            <video controls src={preview} aria-label={title} onError={() => setVideoFailed(true)} />
          ) : (
            <span className="work-muted">
              {videoFailed ? '视频加载失败' : canPlay ? '暂无预览' : '当前权限不可预览视频'}
            </span>
          )}
        </div>
        <h3 className="library-source-name">{title} · V{item.version}</h3>
        {error ? (
          <p role="alert">
            {error} <button onClick={retry}>重试</button>
          </p>
        ) : !data ? (
          <p role="status">正在读取来源…</p>
        ) : (
          <>
            <LibraryFields fields={{
              所属商品: item.product_name ?? productName(data.product, item.sku),
              来源任务: data.task,
              审核状态: data.referenceable
                ? '已批准，可作为表达参考'
                : `${statusLabel[data.status ?? item.status] ?? data.status ?? item.status}，当前不可引用`,
            }} />
            {Object.values(provenance).some(Boolean) && (
              <details className="library-provenance">
                <summary>来源与版本</summary>
                <LibraryFields fields={provenance} />
              </details>
            )}
          </>
        )}
      </div>
      {canUse && (
        <footer>
          <button className="work-primary" disabled={!data?.referenceable} onClick={reference}>
            引用至制作
          </button>
        </footer>
      )}
    </Modal>
  );
}

function replacedReferences(draft?: Draft) {
  return draft?.entry === 'batch'
    ? draft.references.filter((ref) => ref.origin === 'independent' && ref.usage === 'expression')
    : [];
}

function draftLabel(draft: Draft, index: number) {
  const entry = { quick: '快捷生成', canvas: '画布节点', batch: '批量项' }[draft.entry ?? 'quick'];
  const prompt = draft.prompt.replace(/\[\[ref:[^\]]+\]\]/g, '').trim().slice(0, 24);
  return `${entry} · ${purposeLabel[draft.purpose]} · 草稿 ${index + 1}${prompt ? ` · ${prompt}` : ''}`;
}

export function LibraryReference({
  item,
  task,
  token,
  close,
  saved,
}: {
  item: TaskResult;
  task: Task;
  token: string;
  close: () => void;
  saved: (draft: Draft, updatedTask?: Task) => void;
}) {
  const { data, error, retry } = useLibraryData<Draft[]>(
    `/assets/${item.version_id}/reference-targets?task_id=${encodeURIComponent(task.id)}`,
  );
  const [id, setId] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const attemptedWrite = useRef(false);
  const writing = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const needsProduct = !task.products.some((product) => product.id === item.product_id);
  const canCreate = data?.length === 0 && !!item.file_version;
  const target = data?.find((d) => d.id === id) ?? data?.[0];
  const replacements = replacedReferences(target);
  const direct = data?.length === 1 && !needsProduct && !replacements.length && !failure;
  const source = useLibraryData<SourceDetails>(
    canCreate && needsProduct && !item.product_name ? `/assets/${item.version_id}/source` : undefined,
  );
  const confirm = useCallback(async () => {
    if ((!target && !canCreate) || writing.current) return;
    attemptedWrite.current = true;
    writing.current = true;
    setBusy(true);
    try {
      if (!target) {
        const result = await apiWrite<components['schemas']['ReferencedDraft']>(
          `/assets/${item.version_id}/reference-draft`, token, {
            task_id: task.id, request_id: requestId, expected_version: task.version,
            source_version: item.version, file_version: item.file_version, add_product: needsProduct,
          },
        );
        if (active.current) saved(result.draft, result.task);
        return;
      }
      const draft = await draftWrite(target, token, '/references', {
        kind: 'result',
        source_id: item.version_id,
        file_version: item.file_version,
        source_version: item.version,
        company_library: true,
      });
      if (active.current) saved(draft);
    } catch (e) {
      if (active.current) {
        setFailure(actionError(e));
        retry();
      }
    } finally {
      writing.current = false;
      if (active.current) setBusy(false);
    }
  }, [canCreate, item, needsProduct, requestId, retry, saved, target, task, token]);
  useEffect(() => {
    if (direct && !attemptedWrite.current) void confirm();
  }, [confirm, direct]);

  if ((!data && !error && !failure) || direct) {
    return <p className="library-reference-status" role="status">
      {direct ? '正在引用素材…' : '正在查找可引用的草稿…'}
    </p>;
  }

  const product = item.product_name || (source.data && productName(source.data.product, item.sku));
  const delivery = purposes.filter((purpose) => task.positions.some((p) => p.purpose === purpose))
    .map((purpose) => purposeLabel[purpose]).join('、');
  let action = '确认引用';
  if (canCreate) action = needsProduct ? '加入商品并引用' : '新建草稿并引用';
  if (replacements.length) action = '替换并引用';
  return (
    <Modal title="引用到当前制作" className="library-dialog" busy={busy} onClose={close}>
      <div className="library-dialog-body work-form">
        <LibraryFields fields={{ 目标任务: task.name }} />
        {!!target && data && data.length > 1 && (
          <label>
            引用至
            <select data-initial-focus disabled={busy} value={target.id} onChange={(e) => setId(e.target.value)}>
              {data.map((draft, index) => (
                <option key={draft.id} value={draft.id}>{draftLabel(draft, index)}</option>
              ))}
            </select>
          </label>
        )}
        {target && data?.length === 1 && <LibraryFields fields={{ 引用至: draftLabel(target, 0) }} />}
        {replacements.length > 0 && <p className="library-reference-impact">
          将替换已有参考：{replacements.map((ref) => `「${ref.label}」`).join('、')}。
        </p>}
        {canCreate && !needsProduct && <p>没有兼容的草稿。将新建快捷草稿并引用此素材。</p>}
        {canCreate && needsProduct && product && <p className="library-reference-impact">
          将把「{product}」加入当前任务{delivery && `，为该商品新增${delivery}的交付位置`}，并新建快捷草稿引用此素材。
        </p>}
        {canCreate && needsProduct && !product && !source.error && <p role="status">正在读取商品…</p>}
        {source.error && canCreate && <p role="alert">{source.error} <button onClick={source.retry}>重试</button></p>}
        {error && <p role="alert">{error} <button onClick={retry}>重试</button></p>}
        {data?.length === 0 && !canCreate && <p>没有兼容的草稿，当前版本无法新建引用。</p>}
        {failure && <p role="alert">{failure}</p>}
      </div>
      <footer>
        <button disabled={busy} onClick={close}>
          取消
        </button>
        <button className="work-primary" disabled={busy || (!target && (!canCreate || (needsProduct && !product)))}
          onClick={() => void confirm()}>
          {busy ? '正在引用…' : action}
        </button>
      </footer>
    </Modal>
  );
}
