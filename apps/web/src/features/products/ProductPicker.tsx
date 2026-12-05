import { useState, useSyncExternalStore } from 'react';
import { LeftOutlined, PlusOutlined, RightOutlined, SearchOutlined } from '@ant-design/icons';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listProducts } from './api';
import type { Category, Product } from './api';
import { photoPreviewUrl } from './preview';

type PickerView = { selectedOnly: boolean; part: number };

type Props = {
  categories: Category[];
  initialId?: string;
  optionsId: string;
  selected: Product[];
  onChange: (products: Product[]) => void;
  view: PickerView;
  onViewChange: (view: PickerView) => void;
  excluded?: string[];
  revision?: number;
  onCreate?: () => void;
  limit: number;
};

const catalogPageSize = 6;
const narrowPicker = '(max-width: 560px)';

function subscribeToPickerWidth(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(narrowPicker);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function visiblePageSize() {
  return window.matchMedia?.(narrowPicker).matches ? 2 : catalogPageSize;
}

function listPickerProducts(query: string, cursor: string | null, signal: AbortSignal) {
  return listProducts(query, cursor, signal, undefined, catalogPageSize);
}

export function ProductPicker({
  categories,
  initialId,
  optionsId,
  selected,
  onChange,
  view: { selectedOnly, part },
  onViewChange,
  excluded = [],
  revision,
  onCreate,
  limit,
}: Props) {
  const page = useSearchPage(listPickerProducts, revision);
  const pageSize = useSyncExternalStore(subscribeToPickerWidth, visiblePageSize);
  const [query, setQuery] = useState('');
  const setPart = (part: number) => onViewChange({ selectedOnly, part });
  const matches = page.items.filter((product) => !excluded.includes(product.id));
  const initial = !page.query && !page.hasPrevious && selected.find((product) => product.id === initialId);
  const catalog = initial ? [initial, ...matches.filter((product) => product.id !== initial.id)] : matches;
  const options = selectedOnly ? selected : catalog;
  const parts = Math.max(1, Math.ceil(options.length / pageSize));
  const index = part === -1 ? parts - 1 : Math.min(part, parts - 1);
  const visible = options.slice(index * pageSize, (index + 1) * pageSize);
  const previous = index > 0 || (!selectedOnly && page.hasPrevious);
  const next = index + 1 < parts || (!selectedOnly && Boolean(page.next));
  const loading = !selectedOnly && page.loading;
  const error = !selectedOnly && page.error;
  const emptyCatalog = !page.query && !page.items.length && !page.hasPrevious && !page.next;

  return (
    <div className="task-product-picker">
      <div className="task-product-toolbar">
        <div className="task-product-search">
          <SearchOutlined aria-hidden="true" />
          <input
            type="search"
            aria-label="搜索可选商品"
            placeholder="搜索商品名或 SKU"
            maxLength={100}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              onViewChange({ selectedOnly: false, part: 0 });
              page.search(event.target.value);
            }}
          />
        </div>
        {onCreate && (
          <button className="task-product-add" type="button"
            disabled={selected.length >= limit} onClick={onCreate}>
            <PlusOutlined aria-hidden="true" /> 添加新商品
          </button>
        )}
      </div>
      <div id={optionsId} className="task-product-options" role="group"
        aria-label={selectedOnly ? '已选商品' : '可选商品'} aria-busy={loading}>
        {error && (
          <p role="alert" className="task-product-message work-error">
            商品未加载。{' '}
            <button type="button" onClick={() => { setPart(0); page.reload(); }}>重试</button>
          </p>
        )}
        {loading && !visible.length && <p className="task-product-message" role="status">正在加载商品…</p>}
        {!loading && !error && visible.length === 0 && (
          <p className="task-product-message">
            {selectedOnly ? '尚未选择商品' : page.query ? '没有匹配的可选商品'
              : emptyCatalog ? '还没有可用商品' : '本页没有可选商品'}
          </p>
        )}
        {!error && visible.map((product) => {
          const checked = selected.some((item) => item.id === product.id);
          const category = categories.find(({ id }) => id === product.category);
          const photo = product.photos[0];
          const metadata = `${product.sku} · ${category?.label ?? product.category}`;
          return (
            <label className="task-product-option" key={product.id}>
              <input
                type="checkbox"
                aria-label={`${product.name} ${metadata}`}
                checked={checked}
                disabled={loading || (!checked && selected.length >= limit)}
                onChange={() => {
                  setPart(index);
                  onChange(checked
                    ? selected.filter((item) => item.id !== product.id)
                    : [...selected, product]);
                }}
              />
              <span className="task-product-thumb">
                <CardPreviewImage
                  src={photo && photoPreviewUrl(product.id, photo.file_id)}
                  alt="商品实拍"
                  emptyLabel="暂无实拍"
                  failedLabel="加载失败"
                  loading="eager"
                />
              </span>
              <strong className="task-product-name" title={product.name}>{product.name}</strong>
              <small className="task-product-sku" title={product.sku}>
                <span aria-hidden="true">SKU</span>
                <span>{product.sku}</span>
              </small>
            </label>
          );
        })}
      </div>
      {(previous || next) && (
          <div className="task-product-pagination" role="group" aria-label="商品分页">
            <button type="button" aria-label="上一页" title="上一页" disabled={!previous || loading}
              onClick={() => {
                if (index > 0) setPart(index - 1);
                else { setPart(-1); page.previous(); }
              }}>
              <LeftOutlined aria-hidden="true" />
            </button>
            <button type="button" aria-label="下一页" title="下一页" disabled={!next || loading}
              onClick={() => {
                if (index + 1 < parts) setPart(index + 1);
                else { setPart(0); page.more(); }
              }}>
              <RightOutlined aria-hidden="true" />
            </button>
          </div>
      )}
    </div>
  );
}
