import { useEffect } from 'react';

import type { Session } from '../auth/session';
import type { Draft, DraftEdits } from '../creation/api';
import type { Category } from '../products/api';
import type { Task } from '../tasks/api';
import { CanvasBoard } from './CanvasBoard';
import { putLayout, putViewport } from './api';
import type { Canvas, Positions, Viewport } from './api';
import { useVersionedSave } from './useVersionedSave';

const initialViewport = { x: 0, y: 0, zoom: 1 };

export type CanvasProps = {
  task: Task;
  categories: Category[];
  session: Session;
  active: string;
  drafts: Draft[];
  edits: Record<string, DraftEdits>;
  busy: boolean;
  onSelect: (id: string) => void;
  onCreate: (
    product: string,
    purpose: Draft['purpose'],
    primary: boolean,
  ) => Promise<Draft | undefined>;
  onEdit: (id: string, edits: DraftEdits | undefined) => void;
  onDiscard: (id: string) => void;
  onSaved: (draft: Draft) => void;
  onBusy: (busy: boolean) => void;
  onSpatialDirty: (dirty: boolean) => void;
  onProductDetails?: (productId: string) => void;
  onOpenCases?: () => void;
};

type CanvasPageProps = CanvasProps & {
  reload: () => Promise<Canvas>;
  onReferenceSaved: (draft: Draft) => void;
  onReady: () => void;
};

export function CanvasPage({ canvas, ...props }: CanvasPageProps & { canvas?: Canvas }) {
  return canvas ? <CanvasState {...props} canvas={canvas} /> : null;
}

function CanvasState(props: CanvasPageProps & { canvas: Canvas }) {
  const { task, canvas, session, onSpatialDirty, reload } = props;
  const token = session.csrf_token;
  const layout = useVersionedSave<Positions>(
    canvas.layout.positions ?? [],
    canvas.layout.version ?? 0,
    async (version, next) => {
      const saved = await putLayout(task.id, token, version, next);
      const before = new Set((canvas.layout.positions ?? []).map((point) => point.id));
      const after = new Set(next.map((point) => point.id));
      const isAsset = (id: string) => !id.startsWith('creation:');
      if (
        [...before].some((id) => isAsset(id) && !after.has(id)) ||
        [...after].some((id) => isAsset(id) && !before.has(id))
      ) {
        void reload().catch(() => {});
      }
      return saved;
    },
  );
  const { version: viewportVersion, ...coordinates } = canvas.viewport ?? {
    ...initialViewport,
    version: 0,
  };
  const viewport = useVersionedSave<Viewport>(coordinates, viewportVersion, (version, next) =>
    putViewport(task.id, token, version, next),
  );
  const dirty = layout.state !== 'saved' || viewport.state !== 'saved';
  useEffect(() => {
    onSpatialDirty(dirty);
  }, [dirty, onSpatialDirty]);
  return <CanvasBoard {...props} layout={layout} viewport={viewport} reload={reload} />;
}

export type SaveQueue<T> = ReturnType<typeof useVersionedSave<T>>;
