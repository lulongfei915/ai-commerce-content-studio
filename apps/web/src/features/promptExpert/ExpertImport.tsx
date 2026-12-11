import { useEffect, useRef, useState } from 'react';
import { AppstoreOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { ApiError } from '../../shared/api/client';
import { purposeLabel, type Task } from '../tasks/api';
import type { Product } from '../products/api';
import { confirmImport, expertError, previewImport } from './api';
import type { Draft, ExpertMedia, ImportInput, ImportPreview, Result } from './api';

export function ExpertImport({ task, product, media, kind, destination, result, token, onClose, onImported }: {
  task: Task;
  product: Product;
  media: ExpertMedia;
  kind: string;
  destination: ImportInput['destination'];
  result: Result;
  token: string;
  onClose: () => void;
  onImported: (draft: Draft, destination: ImportInput['destination'], position: string) => void;
}) {
  const positions = task.positions.filter((p) =>
    p.product_id === product.id && (p.purpose === 'video') === (media === 'video'));
  const preferred = kind === 'detail-set' ? 'detail' : media === 'video' ? 'video' : 'main';
  const [position, setPosition] = useState(positions.find((p) => p.purpose === preferred)?.id ?? positions[0]?.id ?? '');
  const [ratio, setRatio] = useState<ImportInput['ratio']>();
  const [action, setAction] = useState<NonNullable<ImportInput['action']>>('append');
  const [preview, setPreview] = useState<ImportPreview>();
  const [reviewedDraft, setReviewedDraft] = useState<Draft | null>();
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [refreshNeeded, setRefreshNeeded] = useState(false);
  const key = useRef(crypto.randomUUID());
  const previewVersion = preview?.draft?.version;
  const quick = destination === 'quick';
  const target = quick ? '快捷生成' : '批量制作';
  const positionRow = positions.find((row) => row.id === position);
  const ratios = media === 'video' ? ['9:16', '16:9'] : ['1:1', '3:4', '9:16'];
  const canChooseRatio = !quick && positionRow && !positionRow.ratio && kind !== 'main-set';
  const spec = preview?.specification;
  const existing = reviewedDraft?.prompt;
  const existingText = existing?.replace(/\[\[ref:([^\]]+)\]\]/g, (tag, id: string) => {
    const i = reviewedDraft?.references.findIndex((ref) => ref.id === id) ?? -1;
    return i < 0 ? tag : `@图${i + 1}`;
  });

  useEffect(() => {
    if (!position) return;
    let alive = true;
    void previewImport(result.id, {
      position_id: position, destination, idempotency_key: key.current, action, ratio, items: result.items,
    }, token).then((data) => {
      if (alive) {
        setPreview(data);
        setReviewedDraft(data.draft);
      }
    }).catch((cause: unknown) => {
      if (alive) setError(expertError(cause, '导入预览未加载，请重试。'));
    });
    return () => { alive = false; };
  }, [action, destination, position, ratio, result, retry, token]);

  function change(next: () => void) {
    setError('');
    setPreview(undefined);
    setRefreshNeeded(false);
    key.current = crypto.randomUUID();
    next();
  }

  async function confirm() {
    if (!preview || busy) return;
    setBusy(true);
    setError('');
    try {
      const drafts = await confirmImport(result.id, {
        position_id: position, destination, idempotency_key: key.current, action, ratio, items: result.items,
        expected_version: quick ? previewVersion : undefined,
      }, token);
      if (!drafts[0]) throw new Error('Draft unavailable');
      onImported(drafts[0], destination, position);
    } catch (cause) {
      setError(expertError(cause, '导入尚未确认，请用本次确认重试。'));
      setUncertain(!(cause instanceof ApiError) || cause.status >= 500);
      setRefreshNeeded(cause instanceof ApiError && cause.status === 409 && cause.code === 'version_conflict');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`导入${target}`} onClose={onClose} busy={busy} className="expert-dialog">
      <div className="expert-dialog-body">
        <div className="expert-handoff-target">
          {quick ? <ThunderboltOutlined /> : <AppstoreOutlined />}
          <span><strong>{task.name}</strong><small>{product.name} · {product.sku} · {media === 'video' ? '视频' : '图片'}</small></span>
        </div>
        {positions.length ? (
          <label className="expert-field">制作位置
            <select value={position} disabled={busy || uncertain} onChange={(event) => {
              const value = event.currentTarget.value;
              change(() => { setPosition(value); setRatio(undefined); setAction('append'); setReviewedDraft(undefined); });
            }}>
              {positions.map((p) => <option value={p.id} key={p.id}>
                {purposeLabel[p.purpose]}{p.module ? ` · ${p.module}` : ''}{(p.sequence ?? 0) > 0 ? ` · ${(p.sequence ?? 0) + 1}` : ''}
              </option>)}
            </select>
          </label>
        ) : <p role="alert">当前商品在此任务中没有可用的{media === 'video' ? '视频' : '图片'}制作位置。</p>}
        {position && !preview && !error && <p role="status">正在检查目标草稿和素材…</p>}
        {canChooseRatio && <label className="expert-field">画幅
          <select value={ratio ?? ''} disabled={busy || uncertain} onChange={(event) => {
            const value = event.currentTarget.value as ImportInput['ratio'] | '';
            change(() => setRatio(value || undefined));
          }}>
            <option value="">沿用批量规格</option>
            {ratios.map((option) => <option value={option} key={option}>{option}</option>)}
          </select>
        </label>}
        {spec && <p className="expert-muted">{spec.ratio} · {spec.resolution}{spec.duration ? ` · ${spec.duration} 秒` : ''} · {spec.model}</p>}
        {quick && existing?.trim() && <fieldset className="expert-import-options" disabled={busy || uncertain}>
          <legend>草稿已有正文</legend>
          <div className="expert-inline">
            <label><input type="radio" name="expert-action" value="append" checked={action === 'append'}
              onChange={() => change(() => setAction('append'))} /> 追加到末尾</label>
            <label><input type="radio" name="expert-action" value="replace" checked={action === 'replace'}
              onChange={() => change(() => setAction('replace'))} /> 替换正文</label>
          </div>
          <pre>{existingText}</pre>
        </fieldset>}
        <section className="expert-import-content" aria-label="待导入提示词">
          {result.items.map((item, index) => <details key={index} open={quick || undefined}>
            <summary>{index + 1}. {item.title}</summary>
            <pre>{item.prompt}</pre>
          </details>)}
        </section>
        {!!preview?.ready_images.length && <p className="expert-muted">带入商品实拍 {preview.ready_images.map((n) => `@图${n}`).join('、')}</p>}
        {!!preview?.missing_images.length && <p className="expert-notice">
          待绑定 {preview.missing_images.map((n) => `@图${n}`).join('、')}，可在制作草稿中补齐。
        </p>}
        {error && <p className="expert-error" role="alert">{error}</p>}
        <footer className="expert-row">
          <small>{quick ? '写入草稿后，由你确认是否生成。' : `按当前顺序追加 ${result.items.length} 个待提交项。`}</small>
          <div className="expert-inline">
            <button type="button" onClick={onClose} disabled={busy}>取消</button>
            {position && error && (!preview || refreshNeeded) ? (
              <button type="button" onClick={() => change(() => setRetry((n) => n + 1))}>刷新预览</button>
            ) : <button type="button" className="expert-primary" disabled={!preview || busy}
              onClick={() => void confirm()}>{busy ? '正在导入…' : uncertain ? '重试确认' : '确认导入'}</button>}
          </div>
        </footer>
      </div>
    </Modal>
  );
}
