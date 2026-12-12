import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckOutlined,
  ExpandOutlined,
  PictureOutlined,
  PlayCircleOutlined,
  LockOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { ReferenceTarget } from '../creation/ReferenceTarget';
import { purposeLabel, type Task } from '../tasks/api';
import type { Category } from '../products/api';
import { caseLicensePending, casePreview, listCases, type CreativeCase } from './api';
import { listDrafts, type Draft } from '../creation/api';
import './inspiration-gallery.css';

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
  const [media, setMedia] = useState('');
  const [category, setCategory] = useState('');
  const [purpose, setPurpose] = useState('');
  const [term, setTerm] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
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
  const filtering = Boolean(term || media || category || purpose);
  function reset() {
    setMedia('');
    setCategory('');
    setPurpose('');
    setTerm('');
    page.search('');
    page.reload();
    searchInput.current?.focus();
  }
  const mediaView = (item: CreativeCase, detail = false) =>
    item.media === 'video' ? (
      canPlayVideo ? (
        detail ? <video aria-label={item.name} src={casePreview(item.id)} controls preload="metadata" />
          : <video aria-hidden="true" src={casePreview(item.id)} muted playsInline preload="metadata" />
      ) : (
        <span>视频预览需原件授权</span>
      )
    ) : (
      <img src={casePreview(item.id, detail)} alt={item.name} loading={detail ? undefined : "lazy"} />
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
    <section aria-label="案例列表" className="inspiration-gallery work-card-scroll resource-section work-scroll-page">
      <div className="inspiration-filters" role="group" aria-label="筛选案例">
        <div className="inspiration-media" role="group" aria-label="案例媒体">
          {[
            { value: '', label: '全部' },
            { value: 'image', label: '图片' },
            { value: 'video', label: '视频' },
          ].map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={media === value} onClick={() => {
              if (media === value) return;
              setMedia(value);
              page.reload();
            }}>
              {label}
            </button>
          ))}
        </div>
        <small className="inspiration-filter-count" aria-live="polite">
          {!page.loading && !page.error && (
            <>{page.next || page.hasPrevious ? '本页 ' : ''}{page.items.length} 个案例</>
          )}
        </small>
        <div className="inspiration-facets">
          <select aria-label="筛选案例品类" data-active={Boolean(category)} value={category} onChange={(event) => {
            setCategory(event.target.value);
            page.reload();
          }}>
            <option value="">全部品类</option>
            {categories.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
          <select aria-label="筛选案例用途" data-active={Boolean(purpose)} value={purpose} onChange={(event) => {
            setPurpose(event.target.value);
            page.reload();
          }}>
            <option value="">全部用途</option>
            {Object.entries(purposeLabel).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
          {filtering && (
            <button className="inspiration-reset" type="button" aria-label="重置筛选" title="重置筛选" onClick={reset}>
              <ReloadOutlined aria-hidden="true" />
            </button>
          )}
          <label className="inspiration-search">
            <SearchOutlined aria-hidden="true" />
            <input
              ref={searchInput}
              type="search"
              aria-label="搜索案例"
              placeholder="搜索案例"
              value={term}
              maxLength={100}
              onChange={(event) => {
                setTerm(event.target.value);
                page.search(event.target.value);
              }}
            />
          </label>
        </div>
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
        <div className="inspiration-empty">
          <SearchOutlined aria-hidden="true" />
          <p>暂无符合条件的案例。</p>
          {filtering && <button type="button" onClick={reset}>清除筛选条件</button>}
        </div>
      )}
      <div className="inspiration-grid work-scroll-content" role="region" aria-label="图片列表" tabIndex={0}>
        {page.items.map((item) => (
          <article className="inspiration-card" key={item.id}>
            <button
              className="inspiration-art"
              aria-label={`预览${item.name}`}
              onClick={() => setPreview(item)}
            >
              {mediaView(item)}
              <span className="inspiration-media-label">
                {item.media === 'video' ? <PlayCircleOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
                {item.media === 'video' ? '视频' : '图片'}
              </span>
              <ExpandOutlined className="inspiration-expand" aria-hidden="true" />
            </button>
            <div className="inspiration-card-copy">
              <div className="inspiration-tags">
                <span>{categories.find((entry) => entry.id === item.category)?.label ?? item.category}</span>
                {item.usage_purposes?.map((value) => <span key={value}>{purposeLabel[value]}</span>)}
              </div>
              <h3>{item.name}</h3>
              <p title={item.source}>{item.source}</p>
              <footer>
                <small title={item.usage_scope || caseLicensePending}>{item.usage_scope || caseLicensePending}</small>
                {referenceButton(item)}
              </footer>
            </div>
          </article>
        ))}
      </div>
      {(page.hasPrevious || page.next) && <div className="work-actions">
        {page.hasPrevious && <button onClick={page.first}>回到首页</button>}
        {page.next && <button onClick={page.more}>下一页</button>}
      </div>}
      {preview && (
        <Modal title={preview.name} className="inspiration-preview" viewport dismissOnBackdrop onClose={() => setPreview(undefined)}>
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
