import { ArrowDownOutlined, ArrowRightOutlined, ArrowUpOutlined, CheckOutlined, DownloadOutlined } from '@ant-design/icons';
import { useState } from 'react';
import type { Product } from '../products/api';
import type { ImportInput, PromptItem, Result } from './api';
import { imageNumbers, moveItem, productPhoto } from './api';

export function ExpertResult({ result, product, kind, platform, stale, canImport, busy, generating,
  chosen, onChange, onDownload, onImport }: {
  result?: Result;
  product?: Product;
  kind?: string;
  platform?: string;
  stale: boolean;
  canImport: boolean;
  busy: boolean;
  generating: boolean;
  chosen: boolean;
  onChange: (items: PromptItem[]) => void;
  onDownload: (format: 'md' | 'docx') => void;
  onImport: (destination: ImportInput['destination']) => void;
}) {
  const [active, setActive] = useState(0);
  const items = result?.items ?? [];
  const index = Math.min(active, items.length - 1);
  const current = items[index];
  const valid = items.length > 0 && items.every(({ prompt }) => prompt.trim());
  const bindings = new Map(result?.bindings.map((row) => [row.number, row.source_id]));
  const refs = imageNumbers(current ? [current] : []);
  function edit(item: PromptItem, label: string) {
    return <label className="expert-editor">
      {label}
      <textarea value={item.prompt} maxLength={6000} rows={8} disabled={busy}
        onChange={(event) => {
          const prompt = event.currentTarget.value;
          onChange(items.map((row, i) => i === index ? { ...row, prompt } : row));
        }} />
      <small>{item.prompt.length} / 6000</small>
    </label>;
  }

  return (
    <section className="expert-panel expert-result" aria-labelledby="expert-result-title">
      <header className="expert-panel-heading">
        <h2 id="expert-result-title">提示词结果</h2>
        {generating ? <small role="status">处理中…</small> : result &&
          <span className="expert-success"><CheckOutlined aria-hidden="true" /> 已生成 {items.length} 条</span>}
      </header>
      {!current ? <div className="expert-empty">
        <div>
          <h3>{generating ? '正在生成提示词…' : '提示词将在这里显示'}</h3>
          <p>{chosen ? '生成后可编辑、下载或导入草稿。' : '选定任务和商品后即可生成。'}</p>
        </div>
      </div> : (
        <>
          <div className="expert-result-body">
            <div className="expert-inline expert-result-meta">
              {platform && <span>{platform}</span>}
              {kind && <span>{kind}</span>}
              {product && <span>{product.name} · {product.sku}</span>}
              {stale && <span role="status">生成条件已变更</span>}
            </div>
            {items.length === 1 ? edit(current, '提示词正文') : <div className="expert-prompt-list">
              {items.map((item, i) => <article key={i} data-active={i === index}>
                <div className="expert-prompt-row">
                  <button className="expert-prompt-toggle" type="button" aria-expanded={i === index}
                    onClick={() => setActive(i)}>
                    <span>{String(i + 1).padStart(2, '0')}</span> {item.title}
                  </button>
                  <button type="button" className="expert-icon-button" aria-label={`上移第 ${i + 1} 条提示词`}
                    disabled={busy || i === 0} onClick={() => { onChange(moveItem(items, i, i - 1)); setActive(i - 1); }}>
                    <ArrowUpOutlined />
                  </button>
                  <button type="button" className="expert-icon-button" aria-label={`下移第 ${i + 1} 条提示词`}
                    disabled={busy || i === items.length - 1}
                    onClick={() => { onChange(moveItem(items, i, i + 1)); setActive(i + 1); }}>
                    <ArrowDownOutlined />
                  </button>
                </div>
                {i === index && edit(item, `第 ${i + 1} 条提示词正文`)}
              </article>)}
            </div>}
            {refs.length > 0 && <div className="expert-bindings">
              <strong>素材引用</strong>
              <div className="expert-inline">{refs.map((n) => {
                const id = bindings.get(n);
                return <span key={n} className="expert-binding">
                  {id && product && <img src={productPhoto(product, id)} alt="" />}
                  <b>@图{n}</b> {id ? '商品实拍' : '待绑定'}
                </span>;
              })}</div>
            </div>}
            {(result?.guidance ?? []).map((line) => <p className="expert-notice" key={line}>{line}</p>)}
          </div>
          <footer className="expert-panel-footer expert-result-footer">
            <details className="expert-download">
              <summary aria-disabled={!valid || busy}><DownloadOutlined /> 下载</summary>
              <div className="expert-download-menu">
                <button type="button" disabled={!valid || busy} onClick={() => onDownload('md')}>Markdown（.md）</button>
                <button type="button" disabled={!valid || busy} onClick={() => onDownload('docx')}>Word（.docx）</button>
              </div>
            </details>
            <div className="expert-inline">
              <button type="button" className={items.length > 1 ? 'expert-primary' : undefined}
                disabled={!valid || !canImport || busy} onClick={() => onImport('batch')}>
                导入批量制作 {items.length > 1 && <ArrowRightOutlined />}
              </button>
              {items.length === 1 && <button type="button" className="expert-primary"
                disabled={!valid || !canImport || busy} onClick={() => onImport('quick')}>
                导入快捷生成 <ArrowRightOutlined />
              </button>}
            </div>
          </footer>
        </>
      )}
    </section>
  );
}
