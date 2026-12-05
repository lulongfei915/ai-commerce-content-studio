import {
  AppstoreOutlined,
  CheckOutlined,
  ExclamationCircleOutlined,
  ExpandOutlined,
  LockOutlined,
  PictureOutlined,
  PlusOutlined,
  SearchOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { useCallback, useRef, useState } from 'react';

import { Modal } from '../../shared/ui/Modal';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import type { Category } from '../products/api';
import { caseLicensePending, casePreview, listCases, type CreativeCase } from './api';
import './canvas-case-picker.css';

const mediaOptions = [
  { value: '', label: '全部' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
] as const;

type MediaFilter = (typeof mediaOptions)[number]['value'];

export function CanvasCasePicker({
  categories, canPlayVideo, addedCases, onOpenCases, onPick,
}: {
  categories: Category[];
  canPlayVideo: boolean;
  addedCases: ReadonlySet<string>;
  onOpenCases?: () => void;
  onPick: (item: CreativeCase) => void;
}) {
  const [input, setInput] = useState('');
  const [category, setCategory] = useState('');
  const [media, setMedia] = useState<MediaFilter>('');
  const [preview, setPreview] = useState<CreativeCase>();
  const results = useRef<HTMLDivElement>(null);
  const load = useCallback(
    (query: string, cursor: string | null, signal: AbortSignal) =>
      listCases(query, cursor, signal, category, media),
    [category, media],
  );
  const page = useSearchPage(load);
  const filtered = Boolean(page.query || category || media);

  function scrollToTop() {
    if (results.current) results.current.scrollTop = 0;
  }

  function clearFilters() {
    setInput('');
    setCategory('');
    setMedia('');
    page.search('');
    page.reload();
    scrollToTop();
  }

  function addButton(item: CreativeCase) {
    const added = addedCases.has(item.id);
    return (
      <button className="case-picker-add" type="button" disabled={added || !item.usage_scope}
        onClick={() => onPick(item)}>
        {added ? <CheckOutlined aria-hidden="true" /> : <PlusOutlined aria-hidden="true" />}
        {added ? '已在画布' : '添加到画布'}
      </button>
    );
  }

  return (
    <section className="case-picker" aria-label="案例列表">
      <div className="case-picker-toolbar">
        <form className="case-picker-search" role="search" onSubmit={(event) => {
          event.preventDefault();
          page.search(input);
          scrollToTop();
        }}>
          <SearchOutlined aria-hidden="true" />
          <input type="search" aria-label="搜索案例名称或来源" placeholder="搜索案例名称或来源"
            maxLength={100} value={input} onChange={(event) => {
              const value = event.target.value;
              setInput(value);
              if (!value && page.query) {
                page.search('');
                scrollToTop();
              }
            }}
          />
          <button type="submit">搜索</button>
        </form>
        <select aria-label="筛选案例品类" value={category} onChange={(event) => {
          setCategory(event.target.value);
          page.reload();
          scrollToTop();
        }}>
          <option value="">全部品类</option>
          {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <div className="case-picker-segments" role="group" aria-label="筛选案例媒体">
          {mediaOptions.map(({ value, label }) => (
            <button type="button" key={value} aria-pressed={media === value} onClick={() => {
              if (media === value) return;
              setMedia(value);
              page.reload();
              scrollToTop();
            }}>{label}</button>
          ))}
        </div>
      </div>

      <div className="case-picker-results" ref={results} aria-busy={page.loading}>
        {page.loading ? (
          <div className="case-picker-grid" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div className="case-picker-card case-picker-skeleton" key={index}>
                <div className="case-picker-media" />
                <div className="case-picker-card-body"><span /><span /><span /></div>
              </div>
            ))}
          </div>
        ) : page.error ? (
          <div className="case-picker-state">
            <ExclamationCircleOutlined aria-hidden="true" />
            <p role="alert">案例加载失败</p>
            <button type="button" onClick={page.reload}>重试</button>
          </div>
        ) : page.items.length === 0 ? (
          <div className="case-picker-state">
            {filtered ? <SearchOutlined aria-hidden="true" /> : <PictureOutlined aria-hidden="true" />}
            <p role="status">{filtered ? '未找到符合条件的案例' : '公司案例库还没有案例'}</p>
            {filtered ? <button type="button" onClick={clearFilters}>清除筛选</button>
              : onOpenCases && !page.hasPrevious && <button type="button" onClick={onOpenCases}>前往案例库</button>}
          </div>
        ) : (
          <div className="case-picker-grid">
            {page.items.map((item) => (
              <article className="case-picker-card" aria-label={item.name} key={item.id}>
                <button className="case-picker-media" type="button" aria-label={`预览 ${item.name}`}
                  onClick={() => setPreview(item)}>
                  {item.media === 'image' ? <CaseImage item={item} /> : <VideoCameraOutlined aria-hidden="true" />}
                  {item.media === 'video' && <span className="case-picker-media-type">视频</span>}
                  <span className="case-picker-expand"><ExpandOutlined aria-hidden="true" /></span>
                </button>
                <div className="case-picker-card-body">
                  <h4 title={item.name}>{item.name}</h4>
                  <p>{categories.find(({ id }) => id === item.category)?.label ?? item.category}
                    {!item.usage_scope && <span className="case-picker-locked"><LockOutlined aria-hidden="true" />仅供浏览</span>}
                  </p>
                  {addButton(item)}
                </div>
              </article>
            ))}
          </div>
        )}
        {!page.loading && !page.error && (page.hasPrevious || page.next) && (
          <nav className="case-picker-pages" aria-label="案例分页">
            {page.hasPrevious && <button type="button" onClick={() => {
              page.first();
              scrollToTop();
            }}>回到首页</button>}
            {page.next && <button type="button" onClick={() => {
              page.more();
              scrollToTop();
            }}>下一页</button>}
          </nav>
        )}
      </div>
      {page.loading && <span className="case-picker-announcement" role="status">正在加载案例…</span>}

      {preview && (
        <Modal title={preview.name} onClose={() => setPreview(undefined)} viewport
          className="case-picker-preview">
          <div className="case-picker-preview-body">
            <div className="case-picker-preview-media">
              {preview.media === 'image' ? <CaseImage item={preview} eager /> : canPlayVideo ? (
                <video aria-label={`${preview.name}预览`} controls preload="metadata" src={casePreview(preview.id)} />
              ) : (
                <p><LockOutlined aria-hidden="true" /> 当前账号无法播放此视频</p>
              )}
            </div>
            <dl>
              <div><dt>来源</dt><dd>{preview.source}</dd></div>
              <div><dt>使用范围</dt><dd>{preview.usage_scope || caseLicensePending}</dd></div>
            </dl>
          </div>
          <footer>
            <button type="button" onClick={() => setPreview(undefined)}>
              <AppstoreOutlined aria-hidden="true" />返回案例列表
            </button>
            {addButton(preview)}
          </footer>
        </Modal>
      )}
    </section>
  );
}

function CaseImage({ item, eager = false }: { item: CreativeCase; eager?: boolean }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="case-picker-image-unavailable"><PictureOutlined aria-hidden="true" />预览不可用</span>
  ) : (
    <img src={casePreview(item.id)} alt={eager ? item.name : ''}
      loading={eager ? 'eager' : 'lazy'} onError={() => setFailed(true)} />
  );
}
