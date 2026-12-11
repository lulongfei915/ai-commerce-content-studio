import { CheckOutlined, DownOutlined, FileTextOutlined, RightOutlined } from '@ant-design/icons';
import { CardPreviewImage } from '../../shared/ui/CardPreviewImage';
import { Modal } from '../../shared/ui/Modal';
import { useSearchPage } from '../../shared/ui/useSearchPage';
import { listTasks } from '../tasks/api';
import type { Task } from '../tasks/api';
import { TaskSearch } from '../tasks/TaskList';
import type { Product } from '../products/api';
import { photoPreviewUrl } from '../products/preview';

import { productPhoto } from './api';
import './expert-task-picker.css';

const taskDate = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' });

export function ExpertTask({ task, product, open, onPick, onFacts, onProduct }: {
  task?: Task;
  product?: Product;
  open: boolean;
  onPick: () => void;
  onFacts: () => void;
  onProduct: (id: string) => void;
}) {
  const photo = product?.photos[0];
  return (
    <div className="expert-field">
      <div className="expert-row">
        <strong>任务与商品</strong>
        {product && <button className="expert-link" type="button" onClick={onFacts}>查看商品资料</button>}
      </div>
      <button className="expert-task-trigger" type="button" onClick={onPick} aria-haspopup="dialog"
        aria-expanded={open} aria-label={task ? '切换任务' : '选择任务'}>
        {photo ? <img src={productPhoto(product, photo.file_id)} alt="" /> :
          <span className="expert-task-icon"><FileTextOutlined /></span>}
        <span className="expert-task-name">
          <strong>{task?.name ?? '选择任务'}</strong>
          {task && <small>{product ? `${product.name} · ${product.sku}` : '请选择当前 SKU'}</small>}
        </span>
        <DownOutlined aria-hidden="true" />
      </button>
      {task && task.products.length > 1 && (
        <label className="expert-field">
          当前 SKU
          <select value={product?.id ?? ''} onChange={(event) => onProduct(event.currentTarget.value)}>
            <option value="">选择商品</option>
            {task.products.map((row) => <option key={row.id} value={row.id}>{row.name} · {row.sku}</option>)}
          </select>
        </label>
      )}
    </div>
  );
}

export function ExpertTaskPicker({ currentId, onSelect, onClose, busy, error }: {
  currentId?: string;
  onSelect: (id: string) => void;
  onClose: () => void;
  busy: boolean;
  error: string;
}) {
  const page = useSearchPage(listTasks);
  return (
    <Modal title="选择任务" onClose={onClose} busy={busy} className="expert-dialog expert-task-dialog studio-dialog-plain-close"
      dismissOnBackdrop>
      <div className="expert-dialog-body expert-task-dialog-body">
        <TaskSearch onSearch={page.search} inPicker />
        {error && <p role="alert" className="expert-error">{error}</p>}
        <div className="expert-task-options" key={page.query}
          role="group" aria-label="可选任务" aria-busy={page.loading}>
          {page.loading ? <p className="expert-task-message" role="status">正在加载任务…</p> : page.error ? (
            <p className="expert-task-message" role="alert">
              任务未加载。 <button type="button" onClick={page.reload}>重试</button>
            </p>
          ) : page.items.length === 0 ? <p className="expert-task-message">
            {page.query ? '没有匹配的任务' : '暂无可选任务'}
          </p> : page.items.map((row) => {
            const first = row.products?.[0];
            const current = row.id === currentId;
            const more = (row.products?.length ?? 1) - 1;
            const date = row.created_at ? taskDate.format(new Date(row.created_at)) : undefined;
            return (
              <button className="expert-task-option" key={row.id} type="button" aria-current={current || undefined}
                disabled={busy} onClick={() => onSelect(row.id)}>
                <span className="expert-task-option-cover" aria-hidden="true">
                  {first?.id && first.cover_file_id
                    ? <CardPreviewImage src={photoPreviewUrl(first.id, first.cover_file_id)} alt=""
                      emptyLabel="" failedLabel="" loading="lazy" />
                    : <FileTextOutlined />}
                </span>
                <span className="expert-task-name">
                  <strong title={row.name}>{row.name}</strong>
                  {first && <small title={`${first.name} · ${first.sku}`}>
                    {first.name !== row.name && `${first.name} · `}SKU {first.sku}{more > 0 && ` · 等 ${more + 1} 件商品`}
                  </small>}
                </span>
                <span className="expert-task-option-meta">
                  {current ? <span><CheckOutlined aria-hidden="true" /> 当前任务</span> :
                    date && <time dateTime={row.created_at}>{date}</time>}
                  {!current && <RightOutlined aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
        {(page.hasPrevious || page.next) && (
          <div className="expert-task-pagination">
            <button type="button" onClick={page.previous} disabled={page.loading || !page.hasPrevious}>上一页</button>
            <button type="button" onClick={page.more} disabled={page.loading || !page.next}>下一页</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function ExpertProductFacts({ product, onClose }: { product: Product; onClose: () => void }) {
  const labels: Record<string, string> = {
    color: '颜色', size: '尺码', dimensions: '尺寸', capacity: '容量', structure: '结构',
    selling_point: '卖点', specification: '规格说明', material: '材质', packaging: '包装形态',
    parts: '部件', compatibility: '适配信息', label: '商品标签', shade: '色号',
    ingredients: '已确认成分', efficacy: '已确认功效',
  };
  return (
    <Modal title="商品资料" onClose={onClose} className="expert-dialog">
      <div className="expert-dialog-body">
        <strong>{product.name} · {product.sku}</strong>
        {product.photos.length > 0 && <div className="expert-photos">
          {product.photos.map((photo) => <img key={photo.file_id} src={productPhoto(product, photo.file_id)}
            alt={product.name + '实拍'} />)}
        </div>}
        <dl className="expert-facts">
          {Object.entries(product.facts).map(([key, row]) => <div key={key}>
            <dt>{labels[key] ?? key}</dt><dd>{row.value} <small>{row.evidence}</small></dd>
          </div>)}
        </dl>
        {Object.keys(product.facts).length === 0 && <p>暂无已确认事实，请在商品资料中补充。</p>}
      </div>
    </Modal>
  );
}
