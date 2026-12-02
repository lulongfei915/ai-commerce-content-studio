import { useState } from 'react';
import { CopyOutlined, DeleteOutlined, DownloadOutlined, EditOutlined } from '@ant-design/icons';
import { Tooltip } from 'antd';
import { apiWrite } from '../../shared/api/client';
import { canPreviewVideo, type Session } from '../auth/session';
import { actionError } from '../creation/api';
import { resultPreview, type TaskResult } from '../creation/results';

export function NodeListActions({
  result, session, download, busy, onBusy, onChange,
}: {
  result: TaskResult;
  session: Session;
  download?: string;
  busy: boolean;
  onBusy: (value: boolean) => void;
  onChange: (result: TaskResult | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const availableDownload = result.status === 'approved' ? download : undefined;
  const mayCopy = result.previewable && Boolean(result.file_version) &&
    (result.media === 'image' || canPreviewVideo(session));
  const path = `/tasks/${encodeURIComponent(result.task_id)}/results/${encodeURIComponent(result.version_id)}/node-list`;
  const downloadReason = !session.permissions.includes('download') ? '当前账号无下载权限'
    : ['pending_review', 'candidate', 'needs_review'].includes(result.status) ? '待审核'
    : result.status !== 'approved' ? '该版本未获批准'
    : '等待交付采用及下载条件就绪';
  async function run(operation: () => Promise<void>) {
    setError('');
    setFeedback('');
    onBusy(true);
    try {
      await operation();
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      onBusy(false);
    }
  }

  return (
    <>
      <div className="node-list-actions" role="group" aria-label="作品操作">
        <Tooltip title={result.node_list_editable ? '重命名' : '无重命名权限'} trigger={['hover', 'focus']}>
          <span><button type="button" aria-label="重命名" disabled={busy || !result.node_list_editable}
            onClick={() => {
              setName(result.display_name ?? '');
              setEditing(true);
              setError('');
            }}><EditOutlined aria-hidden="true" /></button></span>
        </Tooltip>
        <Tooltip title={mayCopy ? '复制预览链接' : '预览不可用'} trigger={['hover', 'focus']}>
          <span><button type="button" aria-label="复制预览链接" disabled={busy || !mayCopy}
            onClick={() => {
              if (!result.file_version) return;
              const preview = resultPreview(result.task_id, result.version_id, result.file_version, result.version) +
                (result.media === 'image' ? '&detailed=true' : '');
              void run(async () => {
                await navigator.clipboard.writeText(new URL(preview, window.location.origin).href);
                setFeedback('已复制预览链接');
              });
            }}><CopyOutlined aria-hidden="true" /></button></span>
        </Tooltip>
        <Tooltip title={availableDownload ? '下载采用版本' : downloadReason} trigger={['hover', 'focus']}>
          <span>{availableDownload ? (
            <a href={availableDownload} download aria-label="下载采用版本"><DownloadOutlined aria-hidden="true" /></a>
          ) : (
            <button type="button" aria-label="下载采用版本" disabled><DownloadOutlined aria-hidden="true" /></button>
          )}</span>
        </Tooltip>
        <Tooltip title={result.node_list_editable ? '从节点列表移除' : '无移除权限'} trigger={['hover', 'focus']}>
          <span><button type="button" aria-label="从节点列表移除" disabled={busy || !result.node_list_editable}
            onClick={() => {
              if (!window.confirm('从节点列表移除此作品？已有画布引用和交付记录会保留。')) return;
              void run(async () => {
                await apiWrite<void>(path, session.csrf_token, undefined, 'DELETE');
                onChange(null);
              });
            }}><DeleteOutlined aria-hidden="true" /></button></span>
        </Tooltip>
      </div>
      {editing && (
        <form className="node-list-rename" onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim() || busy) return;
          void run(async () => {
            onChange(await apiWrite<TaskResult>(path, session.csrf_token, { name: name.trim() }, 'PATCH'));
            setEditing(false);
          });
        }}>
          <input autoFocus aria-label="作品名称" value={name} maxLength={120}
            placeholder="作品名称" onChange={(event) => setName(event.target.value)} />
          <button type="submit" disabled={busy || !name.trim()}>保存</button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
        </form>
      )}
      {feedback && <small role="status">{feedback}</small>}
      {error && <p className="work-error" role="alert">{error}</p>}
    </>
  );
}
