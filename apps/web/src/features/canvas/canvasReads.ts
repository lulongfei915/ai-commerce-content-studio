import { getCanvas, type Canvas } from './api';

export function prefetchCanvas(taskId: string) {
  const controller = new AbortController();
  const result = getCanvas(taskId, controller.signal);
  void result.catch(() => {});
  return { taskId, result, cancel: () => controller.abort() };
}

export type CanvasPrefetch = ReturnType<typeof prefetchCanvas>;

export function canvasReads(
  read: () => Promise<Canvas>,
  signal: AbortSignal,
  receive: (canvas: Canvas) => void,
  fail: (cause: unknown) => void,
) {
  let active: Promise<Canvas> | undefined;
  let queued: Promise<Canvas> | undefined;

  function start() {
    queued = undefined;
    if (signal.aborted) return Promise.reject(signal.reason);
    active = read().then((canvas) => {
      signal.throwIfAborted();
      receive(canvas);
      return canvas;
    }).catch((cause: unknown) => {
      if (!signal.aborted) fail(cause);
      throw cause;
    }).finally(() => { active = undefined; });
    return active;
  }

  return function refresh(afterCurrent = false) {
    if (signal.aborted) return Promise.reject(signal.reason);
    if (!afterCurrent && active) return active;
    if (queued) return queued;
    if (!active) return start();
    // A write or results event can invalidate the snapshot currently in flight.
    queued = active.then(start, start);
    return queued;
  };
}
