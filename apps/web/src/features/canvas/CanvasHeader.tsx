import { ApartmentOutlined, CheckOutlined, DownOutlined } from '@ant-design/icons';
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
  count,
  layout,
  viewport,
  reload,
  onSku,
  onError,
  skuLocked,
}: {
  products: Task['products'];
  sku: string;
  count: number;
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
  const saved = layout.state === 'saved' && viewport.state === 'saved';
  const saving = !saved && [layout.state, viewport.state].every((state) => state === 'saved' || state === 'saving');
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  return (
    <header className="canvas-top">
      <strong className="canvas-title">
        <ApartmentOutlined aria-hidden="true" /> 自由画布
      </strong>
      {products.length > 1 ? (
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
      ) : products[0] && (
        <span className="canvas-sku-label" title={`${products[0].sku} · ${products[0].name}`}>
          {products[0].sku} · {products[0].name}
        </span>
      )}
      <span className="canvas-count">{count} 个节点</span>
      <div className={`canvas-saves${saved || saving ? '' : ' canvas-saves-attention'}`}>
        {saved || saving ? (
          <span className="canvas-save canvas-save-summary" role="status"
            title={saved ? '布局与视口已保存' : '正在保存布局或视口'}>
            {saved && <CheckOutlined aria-hidden="true" />} {saved ? '已保存' : '保存中'}
          </span>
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
      </div>
    </header>
  );
}
