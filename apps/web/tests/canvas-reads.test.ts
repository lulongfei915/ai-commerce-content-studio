import { expect, test, vi } from 'vitest';

import type { Canvas } from '../src/features/canvas/api';
import { canvasReads } from '../src/features/canvas/canvasReads';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

const snapshot: Canvas = { creations: [], nodes: [], edges: [], layout: { version: 0 }, viewport: null };

test('polls join the current request and mutations share a fresh follow-up snapshot', async () => {
  const first = deferred<Canvas>();
  const second = deferred<Canvas>();
  const read = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const receive = vi.fn();
  const refresh = canvasReads(read, new AbortController().signal, receive, vi.fn());
  const initial = refresh();
  expect(refresh()).toBe(initial);
  const afterWrite = refresh(true);
  expect(refresh(true)).toBe(afterWrite);
  expect(read).toHaveBeenCalledTimes(1);
  const fresh = { ...snapshot, layout: { version: 1 } };
  first.resolve(snapshot);
  await initial;
  expect(read).toHaveBeenCalledTimes(2);
  second.resolve(fresh);
  expect(await afterWrite).toBe(fresh);
  expect(receive.mock.calls).toEqual([[snapshot], [fresh]]);
});

test('failed reads can retry and leaving cancels queued updates', async () => {
  const first = deferred<Canvas>();
  const second = deferred<Canvas>();
  const read = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const receive = vi.fn();
  const fail = vi.fn();
  const controller = new AbortController();
  const refresh = canvasReads(read, controller.signal, receive, fail);
  const initial = refresh();
  first.reject(new Error('timeout'));
  await expect(initial).rejects.toThrow('timeout');
  expect(fail).toHaveBeenCalledTimes(1);

  const retry = refresh();
  const afterWrite = refresh(true);
  controller.abort();
  second.resolve(snapshot);
  await expect(retry).rejects.toMatchObject({ name: 'AbortError' });
  await expect(afterWrite).rejects.toMatchObject({ name: 'AbortError' });
  expect(receive).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(2);
});
