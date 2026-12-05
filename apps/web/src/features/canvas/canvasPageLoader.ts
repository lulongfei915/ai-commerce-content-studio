type CanvasPageModule = { default: typeof import('./CanvasPage').CanvasPage };

let pending: Promise<CanvasPageModule> | undefined;

export function loadCanvasPage() {
  return pending ??= import('./CanvasPage')
    .then(({ CanvasPage }) => ({ default: CanvasPage }))
    .catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
}

export function preloadCanvasPage() {
  void loadCanvasPage().catch(() => {});
}
