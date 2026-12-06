import { Popover } from 'antd';
import { useId, useRef, useState, type KeyboardEvent } from 'react';

const detailsLabel = '关联商品';

export function TaskListIdentity({ name, status, products }: {
  name: string;
  status: string;
  products: string[];
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [productLabel] = products;
  const additionalProducts = products.length - 1;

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
          {additionalProducts > 0 && (
            <Popover trigger="click" placement="bottomLeft" open={open} onOpenChange={setOpen}
              afterOpenChange={(visible) => {
                if (visible) panel.current?.focus({ preventScroll: true });
              }}
              destroyOnHidden align={{ overflow: { shiftX: true, shiftY: true } }}
              content={(
                <section ref={panel} id={panelId} className="task-progress-details"
                  aria-label={detailsLabel} tabIndex={-1} onKeyDown={onEscape}>
                  <ul>
                    {products.map((product, index) => <li key={index}>{product}</li>)}
                  </ul>
                </section>
              )}>
              <button ref={trigger} type="button" className="task-progress-product-count"
                title={`查看${detailsLabel}`} aria-label={`查看${detailsLabel}（另有 ${additionalProducts} 件）`}
                aria-expanded={open} aria-controls={open ? panelId : undefined} onKeyDown={onEscape}>
                +{additionalProducts}
              </button>
            </Popover>
          )}
        </div>
      )}
    </div>
  );
}
