import { useRef, useState, type MouseEvent } from 'react';
import { ArrowRightOutlined, DeleteOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import '../../shared/ui/media-tile.css';
import { SearchBar } from '../../shared/ui/SearchBar';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { Modal } from '../../shared/ui/Modal';
import { ApiError } from '../../shared/api/client';
import { deleteProduct, listProducts } from './api';
import type { Category, Product } from './api';
import { photoPreviewUrl } from './preview';
import { ProductDetails } from './ProductDetails';
import './products.css';

type Props = {
  categories: Category[];
  canCreate: boolean;
  revision: number;
  token: string;
  onCreate: () => void;
  onEdit: (product: Product) => void;
  onStart: (product: Product) => void;
};

export function ProductCatalog({
  categories,
  canCreate,
  revision,
  token,
  onCreate,
  onEdit,
  onStart,
}: Props) {
  const page = useSearchPage(listProducts, revision);
  const [details, setDetails] = useState<Product>();
  const [removing, setRemoving] = useState<Product>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [notice, setNotice] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  function askToDelete(product: Product) {
    setDeleteError('');
    setRemoving(product);
  }

  async function confirmDelete() {
    if (!removing || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteProduct(removing.id, token);
      setNotice(`已删除「${removing.name}」`);
      setRemoving(undefined);
      setDetails(undefined);
      page.reload();
      requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
    } catch (error) {
      setDeleteError(deleteFailureMessage(error));
    } finally {
      setDeleting(false);
    }
  }

  function openDetails(event: MouseEvent<HTMLButtonElement>, product: Product) {
    event.currentTarget.focus({ preventScroll: true });
    setDetails(product);
  }
  return (
    <section className="products-page work-card-scroll work-scroll-page" aria-label="商品资料">
      <header className="products-heading">
        <div>
          <h2 ref={heading} tabIndex={-1}>商品资料</h2>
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
      {notice && <p className="product-delete-notice" role="status">{notice}</p>}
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
      <div className="products-grid work-scroll-content" role="region" aria-label="图片列表" tabIndex={0}>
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
              {canCreate && (
                <Tooltip title="删除商品" trigger={['hover', 'focus']}>
                  <button type="button" aria-label="删除商品" aria-haspopup="dialog"
                    onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      askToDelete(product);
                    }}>
                    <DeleteOutlined aria-hidden="true" />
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
          onDelete={canCreate ? () => askToDelete(details) : undefined}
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
      {removing && (
        <Modal title="删除商品" onClose={() => setRemoving(undefined)} busy={deleting}
          className="product-delete-dialog studio-dialog-plain-close"
          header={<div className="product-delete-heading">
            <span className="product-delete-icon" aria-hidden="true"><DeleteOutlined /></span>
            <span>删除商品</span>
          </div>}>
          <div className="product-delete-content">
            <div className="product-delete-summary">
              <div className="product-delete-photo">
                <CardPreviewImage src={removing.photos[0] && photoPreviewUrl(removing.id, removing.photos[0].file_id, true)}
                  alt="" emptyLabel="" failedLabel="" />
              </div>
              <div className="product-delete-identity">
                <strong>{removing.name}</strong>
                <small>SKU {removing.sku}</small>
              </div>
            </div>
            <p className="product-delete-description">删除后，该商品将从商品库和新建任务中移除。已有任务及实拍记录仍可查看。</p>
            {deleteError && <p role="alert" className="product-delete-error">{deleteError}</p>}
          </div>
          <footer className="product-dialog-footer">
            <button type="button" data-initial-focus disabled={deleting} onClick={() => setRemoving(undefined)}>取消</button>
            <button type="button" className="product-delete-confirm" disabled={deleting}
              onClick={() => void confirmDelete()}>{deleting ? '删除中…' : deleteError ? '重试删除' : '确认删除'}</button>
          </footer>
        </Modal>
      )}
    </section>
  );
}

function deleteFailureMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return '网络连接失败，请检查网络后重试。';
  if (error.status === 401) return '登录状态已失效，请刷新页面后重新登录。';
  if (error.status === 403) return '当前账号没有删除该商品的权限。';
  if (error.status === 404) return '该商品已不存在，请刷新商品列表。';
  if (error.status === 409) return '商品状态已变化，请刷新后重试。';
  if (error.status >= 500) return '服务器暂时无法删除该商品，请稍后重试。';
  return '删除请求未完成，请检查后重试。';
}
