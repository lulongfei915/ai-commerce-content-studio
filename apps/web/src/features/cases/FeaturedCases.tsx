import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeftOutlined, CheckOutlined, CloseOutlined, FileTextOutlined, LoadingOutlined,
  PictureOutlined, PlusOutlined, SearchOutlined, VideoCameraOutlined,
} from '@ant-design/icons';
import { apiFetch } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import { Modal } from '../../shared/ui/Modal';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { actionError } from '../creation/api';
import type { Product } from '../products/api';
import { caseLicensePending, casePreview, type UsagePurpose } from './api';
import '../creation/quick-dialog.css';
import './featured-cases.css';

type Schema = components['schemas'];
type CaseItem = Schema['FeaturedCase'];
const purposeLabel: Record<UsagePurpose, string> = { main: '商品主图', detail: '详情素材', video: '带货视频' };
const categoryLabel: Record<Product['category'], string> = {
  apparel: '鞋服', beauty: '美妆个护', home: '家居日用', digital: '数码配件',
};

export function FeaturedCases({ product, purpose, busy, error, existingFiles, canPlayVideo,
  trigger, onClose, onReference, onPrompt,
}: {
  product: Product; purpose: UsagePurpose; busy: boolean; error?: string;
  existingFiles: Set<string>; canPlayVideo: boolean; trigger?: HTMLElement;
  onClose: () => void; onReference: (item: CaseItem) => void; onPrompt: (prompt: string) => void;
}) {
  const [current, setCurrent] = useState<CaseItem>();
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState('');
  const [importError, setImportError] = useState('');
  const returning = useRef<HTMLButtonElement>();
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const position = useRef(0);
  const load = useCallback((q: string, cursor: string | null, signal: AbortSignal) => {
    const params = new URLSearchParams({ q, category: product.category, purpose });
    if (cursor) params.set('cursor', cursor);
    return apiFetch<Schema['FeaturedCasePage']>(`/cases/featured?${params}`, { signal }).then((response) => {
      if (!Array.isArray(response.items)) throw new Error('案例数据不可用');
      return response;
    });
  }, [product.category, purpose]);
  const page = useSearchPage(load);
  useLayoutEffect(() => {
    if (current) back.current?.focus();
    else if (returning.current) {
      if (list.current) list.current.scrollTop = position.current;
      returning.current.focus({ preventScroll: true });
    }
  }, [current]);

  function changeSearch(value: string) {
    setSearch(value);
    position.current = 0;
    if (list.current) list.current.scrollTop = 0;
    page.search(value);
  }
  function clearSearch() {
    changeSearch('');
    searchField.current?.focus();
  }
  async function importPrompt(item: CaseItem) {
    setImporting(true);
    setImportError('');
    try {
      const query = new URLSearchParams({ product_id: product.id, purpose });
      const response = await apiFetch<Schema['FeaturedPrompt']>(`/cases/${item.id}/prompt?${query}`);
      onPrompt(response.prompt);
    } catch (cause) {
      setImportError(actionError(cause));
    } finally {
      setImporting(false);
    }
  }
  const added = current && existingFiles.has(current.file_id);

  return <Modal title="精选案例" className="quick-dialog featured-case-drawer"
    header={<div className="quick-dialog-heading">
      <PictureOutlined aria-hidden="true" />
      <div><strong>精选案例</strong><small>{purposeLabel[purpose]} · {product.sku}</small></div>
    </div>}
    busy={busy || importing} returnFocusTo={trigger} onClose={onClose} viewport dismissOnBackdrop>
    <div className="featured-case-screen" hidden={Boolean(current)}>
      <div className="featured-case-toolbar">
        <div className="featured-case-search">
          <SearchOutlined aria-hidden="true" />
          <input ref={searchField} type="search" data-initial-focus aria-label="搜索案例名称或来源" maxLength={100}
            value={search} placeholder="搜索案例名称或来源" onChange={(event) => changeSearch(event.target.value)} />
          {search && page.items.length > 0 && <button type="button" aria-label="清除搜索词" onClick={clearSearch}>
            <CloseOutlined aria-hidden="true" />
          </button>}
        </div>
        <div className="featured-case-scope"><strong>{page.query ? '搜索结果' : '案例列表'}</strong>
          <span aria-live="polite">{page.loading ? '正在加载…' : !page.error
            ? `${page.next || page.hasPrevious ? '本页 ' : ''}${page.items.length} 个案例` : ''}</span>
        </div>
      </div>
      <div ref={list} role="region" aria-label="案例列表" className="featured-case-scroll">
        {page.loading ? <div className="featured-case-grid" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => <div className="featured-case-skeleton" key={index} />)}
        </div> : page.error ? (
          <div className="featured-case-empty" role="alert">
            <PictureOutlined aria-hidden="true" />
            <p>案例加载失败</p>
            <button type="button" onClick={page.reload}>重试</button>
          </div>
        ) : !page.items.length ? (
          <div className="featured-case-empty">
            {page.query ? <SearchOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
            <p>{page.query ? '没有匹配的案例' : '当前用途暂无可浏览的案例'}</p>
            {page.query && <button type="button" onClick={clearSearch}>清除搜索词</button>}
          </div>
        ) : <div className="featured-case-grid">
          {page.items.map((item) => (
            <article key={item.id}>
              <button type="button" className="featured-case-card" onClick={(event) => {
                returning.current = event.currentTarget;
                position.current = list.current?.scrollTop ?? 0;
                setImportError('');
                setCurrent(item);
              }}>
                <CaseMedia item={item} canPlayVideo={canPlayVideo} />
                <span className="featured-case-caption">
                  <strong title={item.name}>{item.name}</strong>
                  <small>
                    <span>{categoryLabel[item.category]}</span><span aria-hidden="true">·</span>
                    <span data-available={item.can_add_reference || item.can_import_prompt}>
                      {[item.can_import_prompt && '可导入提示词', item.can_add_reference && '可作参考']
                        .filter(Boolean).join(' · ') || '仅供浏览'}
                    </span>
                  </small>
                </span>
              </button>
            </article>
          ))}
        </div>}
        <div className="featured-case-pages">
          {page.hasPrevious && <button type="button" disabled={page.loading} onClick={() => {
            if (list.current) list.current.scrollTop = 0;
            page.previous();
          }}>上一页</button>}
          {page.next && <button type="button" disabled={page.loading} onClick={() => {
            if (list.current) list.current.scrollTop = 0;
            page.more();
          }}>下一页</button>}
        </div>
      </div>
    </div>
    {current && <div className="featured-case-screen">
      <div className="featured-case-scroll featured-case-detail">
        <button ref={back} className="featured-case-back" type="button" disabled={busy || importing}
          onClick={() => setCurrent(undefined)}><ArrowLeftOutlined aria-hidden="true" /> 返回案例</button>
        <h3>{current.name}</h3>
        <CaseMedia item={current} canPlayVideo={canPlayVideo} detail />
        <dl>
          <div><dt>来源</dt><dd>{current.source}</dd></div>
          <div><dt>使用范围</dt><dd>{current.usage_scope || caseLicensePending}</dd></div>
        </dl>
      </div>
      <footer className="quick-dialog-footer featured-case-footer">
        <p><strong>当前 SKU</strong> {product.sku} · {purposeLabel[purpose]}</p>
        {(error || importError) && <p role="alert" className="work-error">{error || importError}</p>}
        <div className="work-actions">
          {current.can_import_prompt && <button type="button" disabled={busy || importing}
            onClick={() => void importPrompt(current)}>{importing ? <LoadingOutlined aria-hidden="true" />
              : <FileTextOutlined aria-hidden="true" />} {importing ? '读取中…' : '导入提示词'}</button>}
          {current.can_add_reference && <button type="button" className="work-primary"
            disabled={busy || importing || added} onClick={() => {
              setImportError('');
              onReference(current);
            }}>{added ? <CheckOutlined aria-hidden="true" /> : <PlusOutlined aria-hidden="true" />}{' '}
              {added ? '已添加为参考' : '添加为参考'}</button>}
        </div>
      </footer>
    </div>}
  </Modal>;
}

function CaseMedia({ item, canPlayVideo, detail = false }: {
  item: CaseItem; canPlayVideo: boolean; detail?: boolean;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const video = item.media === 'video';
  return <div className="featured-case-cover">
    {unavailable ? <span>预览不可用</span> : !video
      ? <img alt={detail ? `${item.name}成品` : ''} loading={detail ? 'eager' : 'lazy'}
        src={casePreview(item.id, detail)} onError={() => setUnavailable(true)} />
      : canPlayVideo
        ? <video aria-label={detail ? `${item.name}成品` : undefined} muted={!detail} playsInline
          controls={detail} preload="metadata" src={`${casePreview(item.id)}#t=0.1`}
          onError={() => setUnavailable(true)} />
        : <span><VideoCameraOutlined aria-hidden="true" /> 视频预览需原件授权</span>}
    {!detail && <span className="featured-case-media-tag">{video ? <VideoCameraOutlined aria-hidden="true" />
      : <PictureOutlined aria-hidden="true" />} {video ? '视频' : '图片'}</span>}
  </div>;
}
