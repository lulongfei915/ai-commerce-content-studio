import { useEffect, useRef, useState } from 'react';
import { apiFetch, apiWrite } from '../../shared/api/client';
import type { components } from '../../shared/api/generated';
import type { Session } from '../auth/session';
import { statusLabel } from '../canvas/status';
import type { Draft } from './api';

type Job = components['schemas']['ExecutionState'];
type Output = Job['outputs'][number];
const videoErrors: Record<string, string> = {
  invalid_request: 'Seedance 拒绝了请求，请检查提示词和参考素材',
  authentication: 'Seedance 鉴权失败，请联系管理员',
  configuration: '尚未配置 Seedance API Key',
  input_unavailable: '参考素材不可用，请重新检查生成输入',
  rate_limited: 'Seedance 调用频繁，请稍后重试',
  video_provider_failed: 'Seedance 生成失败',
  video_output_copyright_restricted: 'Seedance 因版权限制拦截了视频，请调整提示词或使用有授权的素材后重新生成',
  video_provider_cancelled: 'Seedance 已取消任务',
  video_provider_expired: 'Seedance 任务已过期',
  invalid_result: '视频文件校验失败',
  invalid_video: '视频文件无法解码',
  media_type_mismatch: '返回的文件不是预期的视频格式',
  unsupported_video_dimensions_or_duration: '视频尺寸、时长或帧率超出支持范围',
  video_spec_mismatch: '视频规格与提交参数不符',
  result_too_large: '视频文件超过大小上限',
  invalid_result_url: '视频结果地址无效',
  video_result_url_unavailable: '视频结果地址已失效或无访问权限',
  result_download_failed: '视频取回失败，可重试保存',
  media_probe_timeout: '视频校验超时，可重试保存',
  media_probe_unavailable: '视频校验服务不可用，请联系管理员',
};

export function executionStatus(
  media: Job['media'],
  output: Pick<Output, 'status' | 'error' | 'result_size' | 'provider_status'> & Partial<Pick<Output, 'deleted'>>,
) {
  if (output.deleted) return '已删除';
  if (output.error === 'result_size_mismatch')
    return `尺寸不符${output.result_size ? `（${output.result_size.replace('x', '×')}）` : ''}`;
  if (media === 'image' && output.error === 'provider_timeout')
    return '图片服务响应超时，结果待核实';
  if (media === 'video' && output.error) {
    const message = videoErrors[output.error];
    if (message) return message;
  }
  if (media === 'video' && output.status === 'generating' && output.provider_status === 'queued')
    return '排队中';
  if (media === 'video' && output.status === 'save_failed') return '保存失败';
  return statusLabel[output.status] ?? output.status;
}

export function canRetryExecution(media: Job['media'], output: Output) {
  if (output.deleted) return false;
  return (
    output.status === 'save_failed' ||
    (output.status === 'generation_failed' &&
      (media !== 'video' || (!output.provider_id && output.actual_cents === 0)))
  );
}

export function canControlExecution(session: Session, job: Job) {
  return session.permissions.includes('create') && (
    session.permissions.includes('manage') || job.submitted_by === session.user_id
  );
}

export const activeImageStatuses = new Set(['queued', 'running', 'generating', 'saving']);
export const archivedImageStatuses = new Set([
  'candidate',
  'pending_review',
  'needs_review',
  'approved',
  'rejected',
]);

function updateRun(runs: Record<string, Job[]>, owner: string, job: Job, newest = false) {
  const existing = runs[owner] ?? [];
  if (newest) {
    return {
      [owner]: [job, ...existing.filter(({ id }) => id !== job.id)],
      ...Object.fromEntries(Object.entries(runs).filter(([id]) => id !== owner)),
    };
  }
  const next = existing.some(({ id }) => id === job.id)
    ? existing.map((run) => run.id === job.id ? job : run)
    : [...existing, job];
  return { ...runs, [owner]: next };
}

export function useImageExecution(
  draft: Draft | undefined,
  token: string,
  taskId = draft?.task_id,
  positionId?: string,
  canvasJobs?: ReadonlyMap<string, string>,
) {
  const [runs, setRuns] = useState<Record<string, Job[]>>({});
  const [syncIssues, setSyncIssues] = useState<Record<string, boolean>>({});
  const [checkedDraftId, setCheckedDraftId] = useState<string>();
  const latestRuns = useRef(runs);
  const request = useRef<{ id: string; version: number; key: string; position?: string }>();
  const draftId = draft?.id;
  const jobs = Object.fromEntries(Object.entries(runs).map(([owner, [latest]]) => [owner, latest]));
  const job = draftId ? jobs[draftId] : undefined;
  const loadingHistory = Boolean(draftId && !job && checkedDraftId !== draftId);
  const canvasJobId = draftId ? canvasJobs?.get(draftId) : undefined;
  const inProgress = Boolean(
    (canvasJobId && canvasJobId !== job?.id) ||
    (draftId && runs[draftId]?.some((run) =>
      run.outputs.some((output) => activeImageStatuses.has(output.status)),
    )),
  );
  const hasActiveJobs = Object.values(runs).some((items) => items.some((item) =>
    item.outputs.some((output) => activeImageStatuses.has(output.status)),
  ));

  useEffect(() => {
    latestRuns.current = runs;
  }, [runs]);

  useEffect(() => {
    if (!draftId) return;
    const ctl = new AbortController();
    let retry: number | undefined;
    let fetching = false;
    const load = () => {
      if (fetching || ctl.signal.aborted) return;
      fetching = true;
      window.clearTimeout(retry);
      retry = undefined;
      void apiFetch<Job[]>(`/creations/${draftId}/executions`, { signal: ctl.signal })
        .then((history) => {
          if (ctl.signal.aborted) return;
          setSyncIssues((current) => ({ ...current, [draftId]: false }));
          setRuns((current) => {
            const known = new Set((current[draftId] ?? []).map(({ id }) => id));
            const missing = history.filter(({ id }) => !known.has(id));
            return missing.length ? { ...current, [draftId]: [...(current[draftId] ?? []), ...missing] } : current;
          });
        })
        .catch(() => {
          if (ctl.signal.aborted) return;
          setSyncIssues((current) => ({ ...current, [draftId]: true }));
          retry = window.setTimeout(load, 4000);
        })
        .finally(() => {
          fetching = false;
          if (!ctl.signal.aborted) setCheckedDraftId(draftId);
        });
    };
    const reconnect = () => { if (retry !== undefined) load(); };
    load();
    window.addEventListener('online', reconnect);
    return () => {
      ctl.abort();
      window.clearTimeout(retry);
      window.removeEventListener('online', reconnect);
    };
  }, [draftId]);

  useEffect(() => {
    if (!canvasJobs?.size) return;
    const ctl = new AbortController();
    for (const [owner, id] of canvasJobs) {
      const previous = latestRuns.current[owner]?.[0];
      if (previous?.id === id) continue;
      void apiFetch<Job>(`/executions/${id}`, { signal: ctl.signal })
        .then((next) => {
          if (ctl.signal.aborted) return;
          setSyncIssues((current) => ({ ...current, [owner]: false }));
          setRuns((current) => current[owner]?.[0] === previous
            ? updateRun(current, owner, next, true) : current);
        })
        .catch(() => {
          if (!ctl.signal.aborted) setSyncIssues((current) => ({ ...current, [owner]: true }));
        });
    }
    return () => ctl.abort();
  }, [canvasJobs]);

  useEffect(() => {
    if (!hasActiveJobs) return;
    const ctl = new AbortController();
    const polling = new Set<string>();
    const poll = () => {
      for (const [owner, ownerRuns] of Object.entries(latestRuns.current)) {
        for (const currentJob of ownerRuns) {
          if (
            polling.has(currentJob.id) ||
            !currentJob.outputs.some((output) => activeImageStatuses.has(output.status))
          )
            continue;
          polling.add(currentJob.id);
          void apiFetch<Job>(`/executions/${currentJob.id}`, { signal: ctl.signal })
            .then((next) => {
              if (ctl.signal.aborted || !latestRuns.current[owner]?.includes(currentJob)) return;
              setSyncIssues((current) => ({ ...current, [owner]: false }));
              setRuns((current) => current[owner]?.includes(currentJob)
                ? updateRun(current, owner, next) : current);
              const newlyArchived = next.outputs.some(
                (output) =>
                  archivedImageStatuses.has(output.status) &&
                  currentJob.outputs.some(
                    (old) => old.id === output.id && activeImageStatuses.has(old.status),
                  ),
              );
              if (
                newlyArchived ||
                !next.outputs.some((output) => activeImageStatuses.has(output.status))
              )
                window.dispatchEvent(new CustomEvent('studio-results', { detail: taskId }));
            })
            .catch(() => {
              if (!ctl.signal.aborted && latestRuns.current[owner]?.includes(currentJob))
                setSyncIssues((current) => ({ ...current, [owner]: true }));
            })
            .finally(() => polling.delete(currentJob.id));
        }
      }
    };
    const timer = window.setInterval(poll, 2000);
    window.addEventListener('online', poll);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', poll);
      ctl.abort();
    };
  }, [taskId, hasActiveJobs]);

  async function submit(input: Draft) {
    const position = positionId;
    if (request.current?.id !== input.id || request.current.version !== input.version ||
      request.current.position !== position) {
      request.current = { id: input.id, version: input.version, key: crypto.randomUUID(), position };
    }
    const pending = request.current;
    const next = await apiWrite<Job>(`/creations/${input.id}/executions`, token, {
      expected_version: input.version,
      idempotency_key: pending.key,
      position_id: position,
    });
    setRuns((current) => updateRun(current, input.id, next, true));
    setSyncIssues((current) => ({ ...current, [input.id]: false }));
    if (canvasJobs) window.dispatchEvent(new CustomEvent('studio-results', { detail: taskId }));
    if (request.current === pending) request.current = undefined;
  }

  async function update(path: string, owner = draftId) {
    if (!owner) return;
    const next = await apiWrite<Job>(path, token);
    setRuns((current) => updateRun(current, owner, next));
    if (canvasJobs || next.media === 'video')
      window.dispatchEvent(new CustomEvent('studio-results', { detail: taskId }));
  }

  return { job, jobs, runs, inProgress, loadingHistory, submit, update, syncIssues };
}

type ExecutionDetails = 'syncIssues' | 'runs';
export type ImageExecution = Omit<ReturnType<typeof useImageExecution>, ExecutionDetails> &
  Partial<Pick<ReturnType<typeof useImageExecution>, ExecutionDetails>>;
