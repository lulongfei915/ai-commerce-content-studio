import { CheckOutlined, DownOutlined } from '@ant-design/icons';
import { useReactFlow } from '@xyflow/react';
import { Dropdown } from 'antd';
import { useRef, useState } from 'react';

import { actionError } from '../creation/api';
import type { Task } from '../tasks/api';
import type { Canvas, Positions, Viewport } from './api';
import type { SaveQueue } from './CanvasPage';
import { SaveNotice } from './CanvasTools';
import type { FlowNode } from './graph';

export function CanvasHeader({
  products,
  sku,
  layout,
  viewport,
  reload,
  onSku,
  onError,
  skuLocked,
}: {
  products: Task['products'];
  sku: string;
  layout: SaveQueue<Positions>;
  viewport: SaveQueue<Viewport>;
  reload: () => Promise<Canvas>;
  onSku: (sku: string) => void;
  onError: (message: string) => void;
  skuLocked?: boolean;
}) {
  const flow = useReactFlow<FlowNode>();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const product = products.find(({ id }) => id === sku);
  const scope = product ? `${product.sku} · ${product.name}` : '全部 SKU';
  const filterable = products.length > 1;
  const saved = layout.state === 'saved' && viewport.state === 'saved';
  const attention = [layout.state, viewport.state].some((state) => state === 'error' || state === 'conflict');
  if (!filterable && saved) return null;

  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <header className={`canvas-top${filterable ? ' canvas-top-filterable' : ''}`}>
      {filterable && (
        <Dropdown
          trigger={['click']}
          placement="bottomRight"
          overlayClassName="studio-canvas-menu canvas-sku-menu"
          autoFocus
          open={open && !skuLocked}
          onOpenChange={setOpen}
          menu={{
            selectedKeys: [sku || 'all'],
            items: [
              { key: 'all', name: '全部 SKU' },
              ...products.map(({ id, sku, name }) => ({ key: id, name: `${sku} · ${name}` })),
            ].map(({ key, name }) => ({
              key,
              label: (
                <span className="studio-canvas-menu-row" aria-current={key === (sku || 'all') ? 'true' : undefined}>
                  <span title={name}>{name}</span>
                  {key === (sku || 'all') && <CheckOutlined aria-hidden="true" />}
                </span>
              ),
            })),
            onKeyDown: (event) => {
              if (event.key !== 'Escape') return;
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
              requestAnimationFrame(() => trigger.current?.focus());
            },
            onClick: ({ key }) => {
              close();
              const next = key === 'all' ? '' : key;
              if (next !== sku) onSku(next);
            },
          }}
        >
          <button ref={trigger} type="button" className="canvas-sku-trigger"
            aria-label={`画布 SKU：${scope}`} aria-haspopup="menu" aria-expanded={open && !skuLocked}
            disabled={skuLocked} title={scope}>
            <span>{scope}</span><DownOutlined aria-hidden="true" />
          </button>
        </Dropdown>
      )}
      {!saved && <div className={`canvas-saves${attention ? ' canvas-saves-attention' : ''}`}>
        {!attention ? (
          <span className="canvas-save" role="status" title="正在保存布局或视口">保存中</span>
        ) : <>
          {layout.state !== 'saved' && <SaveNotice
            title="布局"
            state={layout.state}
            retry={() => void layout.retry()}
            reload={() => {
              void reload()
                .then((next) => layout.reset(next.layout.positions ?? [], next.layout.version ?? 0))
                .catch((cause: unknown) => onError(actionError(cause)));
            }}
          />}
          {viewport.state !== 'saved' && <SaveNotice
            title="视口"
            state={viewport.state}
            retry={() => void viewport.retry()}
            reload={() => {
              void reload()
                .then((next) => {
                  const { version, ...view } = next.viewport ?? { x: 0, y: 0, zoom: 1, version: 0 };
                  viewport.reset(view, version);
                  void flow.setViewport(view);
                })
                .catch((cause: unknown) => onError(actionError(cause)));
            }}
          />}
        </>}
      </div>}
    </header>
  );
}
