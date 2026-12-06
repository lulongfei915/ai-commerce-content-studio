import { expect, test, vi } from 'vitest';

import { getTaskResults } from '../src/features/creation/results';

test('a stalled quick results request aborts after 15 seconds', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn<typeof fetch>((_, init) => new Promise((_, reject) => {
    const signal = init?.signal;
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  })));
  try {
    const request = new AbortController();
    const failed = vi.fn();
    void getTaskResults('task', request.signal, 'mine').catch(failed);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: 'TimeoutError' }));
    expect(vi.getTimerCount()).toBe(0);
    expect(request.signal.aborted).toBe(false);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
