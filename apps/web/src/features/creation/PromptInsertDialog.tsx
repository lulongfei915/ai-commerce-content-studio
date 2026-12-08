import { useState } from 'react';
import { FileTextOutlined, PlusOutlined, SwapOutlined } from '@ant-design/icons';
import { Modal } from '../../shared/ui/Modal';
import './quick-dialog.css';

export const PROMPT_LIMIT = 6000;

export function PromptInsertDialog({ current, suggestion, onApply, onClose }: {
  current: string; suggestion: string; onApply: (prompt: string) => void; onClose: () => void;
}) {
  const [error, setError] = useState('');
  function apply(prompt: string) {
    if (Array.from(prompt).length > PROMPT_LIMIT) {
      setError('写入后提示词不能超过 6000 字，请缩短正文后重试。');
      return;
    }
    onApply(prompt);
  }
  return <Modal title="预览提示词" className="quick-dialog quick-prompt-insert" onClose={onClose} viewport
    header={<div className="quick-dialog-heading">
      <FileTextOutlined aria-hidden="true" />
      <div><strong>预览提示词</strong><small>选择把新内容放在正文末尾，或用它替换正文。</small></div>
    </div>}>
    <div className="quick-prompt-insert-body">
      <div className="quick-prompt-preview">
        <div><strong>当前正文</strong><p>{current || '暂无正文'}</p></div>
        <div data-incoming><strong>待写入内容</strong><p>{suggestion}</p></div>
      </div>
      {error && <p role="alert" className="work-error">{error}</p>}
    </div>
    <footer className="quick-dialog-footer">
      <button type="button" data-initial-focus onClick={onClose}>取消</button>
      <div className="work-actions">
        <button type="button" onClick={() => apply(suggestion)}><SwapOutlined aria-hidden="true" /> 替换</button>
        <button type="button" className="work-primary" onClick={() => apply(`${current}\n\n${suggestion}`)}>
          <PlusOutlined aria-hidden="true" /> 追加
        </button>
      </div>
    </footer>
  </Modal>;
}
