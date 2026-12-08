import { useEffect, useRef, useState } from 'react';
import { ApiError, apiDelete, apiWrite } from '../../../shared/api/client';
import { actionError } from '../api';
import { basePath, pollTool, startTool, type ToolRequest, type ToolView } from './api';

function newRequestId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export function useToolRun(token: string) {
  const [run, setRun] = useState<ToolView>();
  const [busy, setBusy] = useState(false);
  const [pollError, setPollError] = useState('');
  const [error, setError] = useState('');
  const [resume, setResume] = useState<string>();
  const working = useRef(false);
  const requestId = useRef<string>();

  useEffect(() => {
    const id = run?.status === 'processing' ? run.id : resume;
    if (!id || pollError) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void pollTool(id, token).then((result) => {
        if (cancelled) return;
        if (!resume) setRun(result);
        else if (result.status === 'processing') {
          setResume(undefined);
          setError('另一项操作仍在处理中，等候片刻后请重试。');
        }
        else { setResume(undefined); setError('上一项操作已结束，请重新开始。'); }
      }).catch((cause: unknown) => {
        if (!cancelled) setPollError(actionError(cause));
      });
    }, resume ? 0 : 3000);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [run, token, pollError, resume]);

  function reset() {
    if (run?.status === 'ready' && run.previewable) {
      void apiDelete(`${basePath}/${run.id}/preview`, token).catch(() => undefined);
    }
    setRun(undefined);
    setError('');
    setPollError('');
    requestId.current = undefined;
  }

  async function process(input: Omit<ToolRequest, 'request_id'>) {
    if (working.current || run?.status === 'processing' || resume) return;
    working.current = true;
    setBusy(true);
    setError('');
    setPollError('');
    if (run?.status === 'failed') requestId.current = undefined;
    try {
      requestId.current ??= newRequestId();
      setRun(await startTool({ ...input, request_id: requestId.current }, token));
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'quick_tool_active' && cause.itemId) {
        setResume(cause.itemId);
        setError('正在核对上一项工具操作。');
      } else {
        setError(actionError(cause));
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function save() {
    if (working.current || !run?.previewable || run.status !== 'ready') return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      await apiWrite(`${basePath}/${run.id}/save`, token);
      setRun({ ...run, status: 'saved' });
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return { run, busy, processing: busy || run?.status === 'processing' || Boolean(resume),
    error: error || pollError || (run?.error ? actionError(new ApiError(422, run.error)) : ''),
    retryPoll: pollError && (run?.status === 'processing' || resume) ? () => setPollError('') : undefined,
    process, save, reset };
}
