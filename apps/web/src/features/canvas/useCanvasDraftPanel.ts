import { useCallback, useRef, useState } from 'react';
import type { XYPosition } from '@xyflow/react';
import { actionError, saveDraftInputs } from '../creation/api';
import type { CanvasProps } from './CanvasPage';
import type { AddKind } from './CanvasTools';

export type PanelState =
  | { kind: Exclude<AddKind, 'text'>; position?: XYPosition; point?: XYPosition; origin?: HTMLElement; productId?: string; choosePurpose?: boolean; hover?: boolean }
  | { kind: 'edit' | 'preview'; id: string };

type PanelMutation = { run: () => Promise<void>; discardEdits?: boolean };

export function useCanvasDraftPanel(
  { drafts, edits, busy, session, onBusy, onEdit, onSaved }: CanvasProps,
  onError: (message: string) => void,
  saveAudio?: (id: string) => Promise<void>,
) {
  const [panel, setPanel] = useState<PanelState>();
  const saving = useRef(false);
  const draft = panel?.kind === 'edit'
    ? drafts.find((item) => `creation:${item.id}` === panel.id)
    : undefined;
  const changes = draft && edits[draft.id];
  const token = session.csrf_token;

  const changePanel = useCallback(async (
    next?: PanelState | (() => PanelState | undefined),
    after?: () => void,
    mutation?: PanelMutation,
  ) => {
    if (saving.current) return;
    const panelId = panel?.kind === 'edit' ? panel.id : undefined;
    const sameDraft = panelId && typeof next !== 'function' && next?.kind === 'edit' && next.id === panelId;
    if (sameDraft && !mutation) return;
    if (panelId && busy) return;
    const saveChanges = !sameDraft && !mutation?.discardEdits && draft && changes;
    const saveAudioChanges = !draft && panelId && !sameDraft && !mutation?.discardEdits && saveAudio;
    if (saveChanges || saveAudioChanges || mutation) {
      saving.current = true;
      onBusy(true);
      onError('');
      try {
        if (draft && saveChanges) {
          try {
            const saved = await saveDraftInputs(draft, token, saveChanges);
            onSaved(saved);
            onEdit(draft.id, undefined);
          } catch (cause) {
            onError(`草稿保存失败。${actionError(cause)}`);
            return;
          }
        }
        if (saveAudioChanges && panelId) {
          try {
            await saveAudioChanges(panelId);
          } catch (cause) {
            onError(`草稿保存失败。${actionError(cause)}`);
            return;
          }
        }
        if (mutation) {
          try {
            await mutation.run();
          } catch (cause) {
            onError(actionError(cause));
            return;
          }
        }
      } finally {
        saving.current = false;
        onBusy(false);
      }
    }
    setPanel(typeof next === 'function' ? next() : next);
    after?.();
  }, [busy, changes, draft, onBusy, onEdit, onError, onSaved, panel, saveAudio, token]);

  return [panel, changePanel] as const;
}
