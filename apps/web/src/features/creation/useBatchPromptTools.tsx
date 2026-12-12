import { useRef, useState } from 'react';
import { FileAddOutlined } from '@ant-design/icons';

import type { Draft } from './api';
import { BatchPromptImportDialog, type PromptImportContext } from './BatchPromptImportDialog';
import { maxBatchItems, promptDocumentAccept, promptRepairs, type PromptRepair } from './batch-prompt-import';
import type { BatchMedia } from './BatchTabs';
import { BatchPromptRepairDialog } from './BatchPromptRepairDialog';
import type { BatchConfig } from './useBatchProgress';
import './batch-prompt-import.css';

type Workflow = { trigger: HTMLElement } & ({ file: File } | { group: PromptRepair });

export function useBatchPromptTools({ path: batchPath, media, config, pending, unselectedItems, invalidReference, disabled, ...context }:
  Omit<PromptImportContext, 'path'> & {
    path: string; media: BatchMedia; config?: BatchConfig; pending: Draft[];
    unselectedItems: ReadonlySet<string>; invalidReference?: string; disabled: boolean;
  }) {
  const [workflow, setWorkflow] = useState<Workflow>();
  const [notice, setNotice] = useState<{ media: BatchMedia; text: string }>();
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const path = `${batchPath}/prompt-imports`;
  const repairs = promptRepairs(pending, invalidReference);
  function close() {
    const trigger = workflow?.trigger;
    setWorkflow(undefined);
    requestAnimationFrame(() => {
      if (trigger && !trigger.isConnected) button.current?.focus({ preventScroll: true });
    });
  }
  const entry = <>
    <button ref={button} className="batch-prompt-import" type="button" disabled={disabled}
      title="支持 .md、.docx · 最大 5 MB" aria-haspopup="dialog" onClick={() => input.current?.click()}>
      <FileAddOutlined aria-hidden="true" /> 导入提示词
    </button>
    <input ref={input} type="file" accept={promptDocumentAccept} hidden aria-label="提示词文档"
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file && button.current) {
          setNotice(undefined);
          setWorkflow({ file, trigger: button.current });
        }
      }} />
  </>;
  const issues = repairs.length ? <div className="batch-prompt-repairs" aria-label="编号参考图待处理">
    {repairs.map((group) => <div className="batch-prompt-repair" key={group.key}>
      <span title={group.source.filename}>{group.source.filename} · {group.affected} 项待补参考图</span>
      <button type="button" disabled={disabled} aria-haspopup="dialog" onClick={(event) => {
        setNotice(undefined);
        setWorkflow({ group, trigger: event.currentTarget });
      }}>补齐参考图</button>
    </div>)}
  </div> : null;
  const overlay = workflow && ('file' in workflow
    ? <BatchPromptImportDialog {...context} file={workflow.file} trigger={workflow.trigger} path={path}
      media={media} config={config} available={Math.max(0, maxBatchItems - pending.length)} onClose={close}
      onSaved={(items, publicImagesUpdated) => {
        context.onSaved(items, publicImagesUpdated);
        setNotice({ media, text: `已添加 ${items.length} 个${media === 'image' ? '图片项' : '视频项'}${publicImagesUpdated ? '，已同步公共参考图' : ''}` });
        close();
      }} />
    : <BatchPromptRepairDialog {...context} path={path} group={workflow.group} trigger={workflow.trigger}
      onClose={close} onSaved={(items) => {
        context.onSaved(items);
        setNotice({ media, text: '已保存编号参考图' });
        close();
      }} />);
  return {
    entry, issues, overlay,
    blocked: repairs.some(({ items }) => items.some(({ id }) => !unselectedItems.has(id))),
    notice: notice?.media === media && <p className="batch-prompt-notice" role="status">{notice.text}</p>,
  };
}
