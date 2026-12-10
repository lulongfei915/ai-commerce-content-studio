import { useState, type MouseEvent } from 'react';
import { ArrowRightOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import '../../shared/ui/media-tile.css';
import { SearchBar } from '../../shared/ui/SearchBar';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listProducts } from './api';
import type { Category, Product } from './api';
import { photoPreviewUrl } from './preview';
import { ProductDetails } from './ProductDetails';
import './products.css';

type Props = {
  categories: Category[];
  canCreate: boolean;
  revision: number;
  onCreate: () => void;
  onEdit: (product: Product) => void;
  onStart: (product: Product) => void;
};

export function ProductCatalog({
  categories,
  canCreate,
  revision,
  onCreate,
  onEdit,
  onStart,
}: Props) {
  const page = useSearchPage(listProducts, revision);
  const [details, setDetails] = useState<Product>();
  function openDetails(event: MouseEvent<HTMLButtonElement>, product: Product) {
    event.currentTarget.focus({ preventScroll: true });
    setDetails(product);
  }
  return (
    <section className="products-page work-scroll-page" aria-label="商品资料">
      <header className="products-heading">
        <div>
          <h2>商品资料</h2>
          <p>管理商品实拍、规格与已确认信息。</p>
        </div>
        {canCreate && categories.length > 0 && (
          <button type="button" onClick={onCreate}>
            <PlusOutlined aria-hidden="true" /> 添加商品
          </button>
        )}
      </header>
      <div className="products-toolbar">
        <SearchBar label="搜索商品或 SKU" onSearch={page.search} />
      </div>
      {page.loading && <p role="status">正在加载商品…</p>}
      {page.error && (
        <p role="alert" className="work-error">
          商品未加载。{' '}
          <button type="button" onClick={page.reload}>
            重试
          </button>
        </p>
      )}
      {!page.loading && !page.error && !page.items.length && (
        <p className="work-muted">暂无符合条件的商品。</p>
      )}
      <div className="products-grid work-scroll-content">
        {page.items.map((product) => (
          <article className="product-card media-tile" key={product.id}>
            <button
              type="button"
              className="product-cover"
              aria-label={`查看资料：${product.name}`}
              aria-haspopup="dialog"
              onClick={(event) => openDetails(event, product)}
            >
              <CardPreviewImage
                src={product.photos[0] && photoPreviewUrl(product.id, product.photos[0].file_id, true)}
                alt="商品实拍"
                emptyLabel="暂无实拍"
                loading="lazy"
              />
            </button>
            <div className="media-tile-caption">
              <div>
                <h3 title={product.name}>{product.name}</h3>
                <small className="media-tile-subtitle" title={product.sku}>{product.sku}</small>
              </div>
            </div>
            <div className="media-tile-actions">
              <Tooltip title="查看商品资料" trigger={['hover', 'focus']}>
                <button type="button" aria-label="查看商品资料" aria-haspopup="dialog"
                  onClick={(event) => openDetails(event, product)}>
                  <EyeOutlined aria-hidden="true" />
                </button>
              </Tooltip>
              {canCreate && (
                <Tooltip title="用此商品制作" trigger={['hover', 'focus']}>
                  <button type="button" aria-label="用此商品制作" aria-haspopup="dialog"
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      onStart(product);
                    }}>
                    <ArrowRightOutlined aria-hidden="true" />
                  </button>
                </Tooltip>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="work-actions">
        {page.hasPrevious && (
          <button type="button" disabled={page.loading} onClick={page.first}>
            回到首页
          </button>
        )}
        {page.next && (
          <button type="button" disabled={page.loading} onClick={page.more}>
            下一页
          </button>
        )}
      </div>
      {details && (
        <ProductDetails
          product={details}
          category={categories.find((item) => item.id === details.category)}
          onClose={() => setDetails(undefined)}
          onEdit={
            canCreate && categories.length
              ? () => {
                  setDetails(undefined);
                  onEdit(details);
                }
              : undefined
          }
          onStart={
            canCreate
              ? () => {
                  setDetails(undefined);
                  onStart(details);
                }
              : undefined
          }
        />
      )}
    </section>
  );
}
