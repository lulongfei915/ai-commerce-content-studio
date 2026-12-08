import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { downloadResultArchive, type ResultDownloadItem } from '../creation/results';

type DownloadChoice = ResultDownloadItem & { name: string; url: string };

function saveDownload(url: string, name = '') {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

export function useBatchDownload(
  choices: DownloadChoice[], taskId?: string, token?: string, filter?: string,
) {
  const [active, setActive] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [unavailable, setUnavailable] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const request = useRef<AbortController>();
  const eligible = choices.filter((choice) => !unavailable.has(choice.version_id));
  const picked = eligible.filter((choice) => selected.has(choice.version_id));

  const clearSelection = useCallback(() => {
    request.current?.abort();
    request.current = undefined;
    setActive(false);
    setSelected(new Set());
    setBusy(false);
    setFeedback(undefined);
  }, []);

  useEffect(() => {
    clearSelection();
    setUnavailable(new Set());
    return () => request.current?.abort();
  }, [taskId, token, filter, clearSelection]);

  useEffect(() => {
    if (!feedback || feedback.error) return;
    const timer = window.setTimeout(() => setFeedback(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  function start() {
    clearSelection();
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

  function toggleAll() {
    if (request.current) return;
    setSelected(new Set(picked.length === eligible.length ? [] : eligible.map((choice) => choice.version_id)));
  }

  async function download() {
    const items = picked;
    if (!taskId || !token || !items.length || request.current) return;
    if (items.length === 1) {
      saveDownload(items[0].url);
      clearSelection();
      return;
    }
    if (items.length > 500) {
      setFeedback({ error: true, message: '单次最多下载 500 张原图，请减少选择。' });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFeedback(undefined);
    try {
      const archive = await downloadResultArchive(taskId, token,
        items.map(({ version_id, file_version, source_version }) => ({
          version_id, file_version, source_version,
        })), controller.signal);
      if (controller.signal.aborted) return;
      if (archive.type !== 'application/zip' || !archive.size) throw new Error();
      const url = URL.createObjectURL(archive);
      saveDownload(url, 'studio-originals.zip');
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      clearSelection();
      setFeedback({ message: `已开始下载 ${items.length} 张原图` });
    } catch (cause) {
      if (controller.signal.aborted) return;
      const invalid = cause instanceof ApiError && cause.itemId
        ? items.find((choice) => choice.version_id === cause.itemId) : undefined;
      if (invalid) {
        setUnavailable((current) => new Set(current).add(invalid.version_id));
        setSelected((current) => new Set([...current].filter((id) => id !== invalid.version_id)));
        setFeedback({
          error: true,
          message: `「${invalid.name}」已无法下载，已保留其余选择。`,
        });
      } else {
        setFeedback({ error: true, message: cause instanceof ApiError && cause.status === 413
          ? '所选原图总大小超过 256 MB，请减少选择后重试。'
          : '原图打包失败，请重试。' });
      }
    } finally {
      if (request.current === controller) {
        request.current = undefined;
        setBusy(false);
      }
    }
  }

  return {
    active, busy, feedback, count: picked.length, eligibleCount: eligible.length,
    isSelected: (id: string) => picked.some((choice) => choice.version_id === id),
    isUnavailable: (id: string) => unavailable.has(id),
    dismissFeedback: () => setFeedback(undefined),
    start, clearSelection, toggle, toggleAll, download,
  };
}
