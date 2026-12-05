import { InfoCircleOutlined } from '@ant-design/icons';
import { Popover } from 'antd';
import { useId, useRef, useState, type KeyboardEvent } from 'react';

const detailsLabel = '完整任务和商品信息';

export function TaskListIdentity({ name, status, products, actionNote }: {
  name: string;
  status: string;
  products: string[];
  actionNote?: string;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [productLabel] = products;

  function onEscape(event: KeyboardEvent) {
    if (!open || event.key !== 'Escape') return;
    event.stopPropagation();
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <div className="task-progress-identity">
      <div className="task-progress-title">
        <h3 title={name}>{name}</h3>
        <span className="task-progress-status work-muted" title={status}>{status}</span>
      </div>
      {productLabel && (
        <div className="task-progress-product work-muted">
          <span className="task-progress-ellipsis" title={productLabel}>{productLabel}</span>
          {products.length > 1 && (
            <span className="task-progress-product-count" aria-label={`另有 ${products.length - 1} 件商品`}>
              +{products.length - 1}
            </span>
          )}
        </div>
      )}
      <Popover trigger="click" placement="bottomLeft" open={open} onOpenChange={setOpen}
        destroyOnHidden align={{ overflow: { shiftX: true, shiftY: true } }}
        content={(
          <section id={panelId} className="task-progress-details" aria-label={detailsLabel}
            tabIndex={0} onKeyDown={onEscape}>
            <strong>{name}</strong>
            {products.length > 0 && (
              <ul aria-label="关联商品">
                {products.map((product) => <li key={product}>{product}</li>)}
              </ul>
            )}
            {actionNote && <p className="task-progress-action-note">{actionNote}</p>}
          </section>
        )}>
        <button ref={trigger} type="button" className="task-progress-details-trigger"
          title={`查看${detailsLabel}`} aria-label={`查看${detailsLabel}：${name}`}
          aria-expanded={open} aria-controls={open ? panelId : undefined} onKeyDown={onEscape}>
          <InfoCircleOutlined aria-hidden="true" />
        </button>
      </Popover>
    </div>
  );
}
