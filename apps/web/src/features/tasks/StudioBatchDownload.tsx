import { useEffect, useRef, useState, type RefObject } from 'react';
import { Checkbox, Dropdown, type CheckboxRef } from 'antd';
import { DiffOutlined, DownloadOutlined, DownOutlined } from '@ant-design/icons';
import { ApiError } from '../../shared/api/client';
import { downloadResultArchive, type ResultDownloadItem } from '../creation/results';
import './studio-batch-download.css';

export type DownloadChoice = ResultDownloadItem & { name: string };

function saveArchive(archive: Blob) {
  const url = URL.createObjectURL(archive);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'studio-originals.zip';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// The hook and controls are local to the gallery and change together.
// eslint-disable-next-line react-refresh/only-export-components
export function useBatchDownload(
  choices: DownloadChoice[], taskId?: string, token?: string, filter?: string,
) {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [unavailable, setUnavailable] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const request = useRef<AbortController>();
  const previousFilter = useRef(filter);
  const eligible = choices.filter((choice) => !unavailable.has(choice.version_id));
  const picked = eligible.filter((choice) => selected.has(choice.version_id));

  function close(message = '') {
    request.current?.abort();
    request.current = undefined;
    setActive(false);
    setSelected(new Set());
    setUnavailable(new Set());
    setBusy(false);
    setError('');
    setNotice(message);
  }

  useEffect(() => {
    close();
    return () => request.current?.abort();
  }, [taskId, token]);

  useEffect(() => {
    if (previousFilter.current !== filter && active) {
      close(selected.size ? '筛选已更改，已清空选择' : '');
    }
    previousFilter.current = filter;
  }, [filter, active, selected.size]);

  function start() {
    close();
    setActive(true);
  }

  function toggle(id: string) {
    if (request.current || !eligible.some((choice) => choice.version_id === id)) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    setSelected(new Set(checked ? eligible.map((choice) => choice.version_id) : []));
  }

  async function download() {
    if (!taskId || !token || picked.length < 2 || request.current) return;
    if (picked.length > 500) {
      setError('单次最多下载 500 张图片，请减少选择。');
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const archive = await downloadResultArchive(taskId, token,
        picked.map(({ version_id, file_version, source_version }) => ({
          version_id, file_version, source_version,
        })), controller.signal);
      if (controller.signal.aborted) return;
      if (archive.type !== 'application/zip' || !archive.size) throw new Error();
      saveArchive(archive);
      close(`已开始下载 ${picked.length} 张原图`);
    } catch (cause) {
      if (controller.signal.aborted) return;
      const invalid = cause instanceof ApiError && cause.itemId
        ? picked.find((choice) => choice.version_id === cause.itemId) : undefined;
      if (invalid) {
        setUnavailable((current) => new Set(current).add(invalid.version_id));
        setSelected((current) => new Set([...current].filter((id) => id !== invalid.version_id)));
        setError(`「${invalid.name}」已无法下载，已保留其余选择。`);
      } else {
        setError(cause instanceof ApiError && cause.status === 413
          ? '所选原图总大小超过 256 MB，请减少选择后重试。'
          : '原图打包失败，请重试。');
      }
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }

  return {
    active, busy, error, notice, count: picked.length, eligibleCount: eligible.length,
    isSelected: (id: string) => selected.has(id), isUnavailable: (id: string) => unavailable.has(id),
    start, close, toggle, toggleAll, download,
  };
}

export function ResultModeActions({
  canCompare, canDownload, showDownload, onCompare, onDownload, downloadButton, menuButton,
}: {
  canCompare: boolean;
  canDownload: boolean;
  showDownload: boolean;
  onCompare: () => void;
  onDownload: () => void;
  downloadButton: RefObject<HTMLButtonElement>;
  menuButton: RefObject<HTMLButtonElement>;
}) {
  return (
    <div className="studio-mode-actions" data-has-download={showDownload}>
      <button type="button" className="studio-mode-button" disabled={!canCompare} onClick={onCompare}>
        <DiffOutlined aria-hidden="true" /> 对比
      </button>
      {showDownload && (
        <>
          <button ref={downloadButton} type="button" className="studio-mode-button"
            disabled={!canDownload} onClick={onDownload}>
            <DownloadOutlined aria-hidden="true" /> 批量下载
          </button>
          <Dropdown trigger={['click']} menu={{
            items: [
              { key: 'compare', label: '对比', icon: <DiffOutlined />, disabled: !canCompare },
              { key: 'download', label: '批量下载', icon: <DownloadOutlined />, disabled: !canDownload },
            ],
            onClick: ({ key }) => (key === 'compare' ? onCompare() : onDownload()),
          }}>
            <button ref={menuButton} type="button" className="studio-mode-menu" aria-haspopup="menu"
              disabled={!canCompare && !canDownload}>
              结果操作 <DownOutlined aria-hidden="true" />
            </button>
          </Dropdown>
        </>
      )}
    </div>
  );
}

export function BatchSelectionBar({ batch, onCancel }: {
  batch: ReturnType<typeof useBatchDownload>;
  onCancel: () => void;
}) {
  const selectAll = useRef<CheckboxRef>(null);
  useEffect(() => { selectAll.current?.focus({ preventScroll: true }); }, []);
  return (
    <div className="studio-batch-bar" role="group" aria-label="批量下载选择">
      <Checkbox
        ref={selectAll}
        disabled={batch.busy || !batch.eligibleCount}
        checked={Boolean(batch.eligibleCount && batch.count === batch.eligibleCount)}
        indeterminate={batch.count > 0 && batch.count < batch.eligibleCount}
        onChange={(event) => batch.toggleAll(event.target.checked)}
      >
        全选可下载图片（{batch.eligibleCount}）
      </Checkbox>
      <span className="studio-batch-count" role="status">已选 {batch.count} 张</span>
      <div className="studio-batch-buttons">
        <button type="button" onClick={onCancel}>取消</button>
        <button type="button" className="work-primary" disabled={batch.busy || batch.count < 2}
          onClick={() => void batch.download()}>
          <DownloadOutlined aria-hidden="true" /> {batch.busy ? '正在打包…' : `下载 ${batch.count} 张`}
        </button>
      </div>
      {batch.error && <p className="studio-batch-error" role="alert">{batch.error}</p>}
    </div>
  );
}
