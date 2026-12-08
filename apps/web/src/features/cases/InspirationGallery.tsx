import { useCallback, useEffect, useState } from 'react';
import {
  CheckOutlined,
  LockOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { ReferenceTarget } from '../creation/ReferenceTarget';
import type { Task } from '../tasks/api';
import type { Category } from '../products/api';
import { caseLicensePending, casePreview, listCases, type CreativeCase } from './api';
import { listDrafts, type Draft } from '../creation/api';

export function InspirationGallery({
  categories,
  token,
  current,
  canCreate,
  canPlayVideo,
  revision,
  onEdit,
}: {
  categories: Category[];
  token: string;
  current?: Task;
  canCreate: boolean;
  canPlayVideo: boolean;
  revision: number;
  onEdit?: (item: CreativeCase) => void;
}) {
  const [category, setCategory] = useState('');
  const [media, setMedia] = useState('');
  const [purpose, setPurpose] = useState('');
  const [preview, setPreview] = useState<CreativeCase>();
  const [reference, setReference] = useState<CreativeCase>();
  const [message, setMessage] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>();
  const [draftError, setDraftError] = useState(false);
  const [retry, setRetry] = useState(0);
  const taskId = current?.id;
  useEffect(() => {
    const ctl = new AbortController();
    setDrafts(undefined);
    setMessage('');
    setReference(undefined);
    setDraftError(false);
    if (taskId && canCreate)
      void Promise.all(
        (['quick', 'canvas', 'batch'] as const).map((entry) =>
          listDrafts(taskId, ctl.signal, entry),
        ),
      )
        .then((groups) => {
          if (!ctl.signal.aborted) setDrafts(groups.flat());
        })
        .catch(() => {
          if (!ctl.signal.aborted) setDraftError(true);
        });
    return () => ctl.abort();
  }, [taskId, canCreate, retry]);
  const load = useCallback(
    (q: string, cursor: string | null, signal: AbortSignal) =>
      listCases(q, cursor, signal, category, media, purpose),
    [category, media, purpose],
  );
  const page = useSearchPage(load, revision);
  const mediaView = (item: CreativeCase, detail = false) =>
    item.media === 'video' ? (
      canPlayVideo ? (
        <video aria-label={item.name} src={casePreview(item.id)} controls={detail} preload="none" />
      ) : (
        <span>视频预览需原件授权</span>
      )
    ) : (
      <img src={casePreview(item.id)} alt={item.name} loading="lazy" />
    );
  function referenceButton(item: CreativeCase) {
    const allowed = !!item.usage_scope;
    const added = drafts?.some((d) =>
      d.references.some((r) => r.kind === 'case' && r.source_id === item.id),
    );
    return (
      <button
        disabled={!allowed || !canCreate || !current || !drafts}
        aria-pressed={allowed ? !!added : undefined}
        title={!allowed ? caseLicensePending : !current ? '请先选择制作任务' : undefined}
        onClick={() => {
          setPreview(undefined);
          setReference(item);
        }}
      >
        {!allowed ? (
          <>
            <LockOutlined aria-hidden="true" /> 暂不可引用
          </>
        ) : added ? (
          <>
            <CheckOutlined aria-hidden="true" /> 已添加
          </>
        ) : (
          <>
            <PlusOutlined aria-hidden="true" /> 添加为参考
          </>
        )}
      </button>
    );
  }
  return (
    <section aria-label="案例列表" className="resource-section work-scroll-page">
      <div className="resource-toolbar">
        <label className="resource-search">
          <SearchOutlined />
          <input
            type="search"
            aria-label="搜索案例"
            placeholder="搜索案例名称、场景或风格"
            onChange={(e) => page.search(e.target.value)}
          />
        </label>
        <div className="resource-segments" role="group" aria-label="案例媒体">
          {Object.entries({ '': '全部', image: '图片', video: '视频' }).map(([id, label]) => (
            <button
              key={id}
              aria-pressed={media === id}
              onClick={() => {
                setMedia(id);
                page.reload();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="筛选案例品类"
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            page.reload();
          }}
        >
          <option value="">全部品类</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <select aria-label="筛选案例用途" value={purpose} onChange={(event) => {
          setPurpose(event.target.value);
          page.reload();
        }}>
          <option value="">全部用途</option>
          <option value="main">商品主图</option>
          <option value="detail">详情素材</option>
          <option value="video">带货视频</option>
        </select>
        <small className="resource-count">
          {page.next || page.hasPrevious ? '本页 ' : ''}
          {page.items.length} 个案例
        </small>
      </div>
      {message && <p role="status">{message}</p>}
      {draftError && (
        <p role="alert">
          目标草稿未加载。<button onClick={() => setRetry((n) => n + 1)}>重新读取草稿</button>
        </p>
      )}
      {page.error && (
        <p role="alert">
          公司案例未加载。 <button onClick={page.reload}>重试</button>
        </p>
      )}
      {page.loading && <p role="status">正在加载公司案例…</p>}
      {!page.items.length && !page.loading && !page.error && (
        <p className="resource-empty">暂无符合条件的案例。</p>
      )}
      <div className="resource-gallery work-scroll-content">
        {page.items.map((item) => (
          <article className="resource-card" key={item.id}>
            <button
              className="resource-art"
              aria-label={`预览${item.name}`}
              onClick={() => setPreview(item)}
            >
              {mediaView(item)}
            </button>
            <div className="resource-copy">
              <h3>{item.name}</h3>
              <p>{item.source}</p>
              <footer>
                <small>
                  {categories.find((x) => x.id === item.category)?.label ?? item.category} · 公司案例
                  <span className="case-license-note">{item.usage_scope || caseLicensePending}</span>
                </small>
                {referenceButton(item)}
              </footer>
            </div>
          </article>
        ))}
      </div>
      <div className="work-actions">
        {page.hasPrevious && <button onClick={page.first}>回到首页</button>}
        {page.next && <button onClick={page.more}>下一页</button>}
      </div>
      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(undefined)}>
          <div className="resource-preview">
            {mediaView(preview, true)}
            <p>{preview.source}</p>
            <p>{preview.usage_scope || caseLicensePending}</p>
            {referenceButton(preview)}
            {onEdit && (
              <button
                onClick={() => {
                  onEdit(preview);
                  setPreview(undefined);
                }}
              >
                编辑授权
              </button>
            )}
          </div>
        </Modal>
      )}
      {reference && current && (
        <ReferenceTarget
          source={reference}
          task={current}
          token={token}
          existingDrafts={drafts}
          onClose={() => setReference(undefined)}
          onSaved={(updated, removed) => {
            setDrafts((previous) => previous?.map((d) => (d.id === updated.id ? updated : d)));
            setReference(undefined);
            setMessage(removed ? '已从目标草稿移除' : '已添加至目标草稿');
          }}
        />
      )}
    </section>
  );
}
