import { useState } from 'react';

import type { components } from '../../shared/api/generated';
import { actionError, referencePreview, type Draft, type Reference } from './api';
import { BatchReferenceImages } from './BatchReferenceImages';
import { uploadedImage, uploadedImagePreview } from './batch-reference-images';
import { CanvasPromptField } from './CanvasPromptField';
import { referenceTag } from './canvasPromptReferences';

export type BatchReworkEdits = { prompt: string; images: Record<string, Reference | null> };
export type BatchReferenceChange = components['schemas']['BatchReferenceChange'];

export function BatchPromptReworkEditor({ draft, edits, token, busy, onBusy, onChange, onRegenerate }: {
  draft: Draft;
  edits?: BatchReworkEdits;
  token: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onChange: (edits?: BatchReworkEdits) => void;
  onRegenerate: (prompt: string, changes: BatchReferenceChange[]) => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const { prompt, images } = edits ?? { prompt: draft.prompt, images: {} };
  const references = [...new Map([
    ...draft.references.map((ref) => [ref.id, ref] as const), ...Object.entries(images),
  ] as [string, Reference | null][]).values()].filter((ref): ref is Reference => ref !== null);
  const imageReferences = references.filter((ref) => ref.media === 'image');
  const preview = (ref: Reference) => images[ref.id] ? uploadedImagePreview(ref.file_id) : referencePreview(draft, ref);
  const label = (ref: Reference) => ref.media === 'image' ? `图片 ${imageReferences.indexOf(ref) + 1}` : ref.label;

  function change(next: string, nextImages: BatchReworkEdits['images']) {
    setError('');
    onChange(next === draft.prompt && !Object.keys(nextImages).length ? undefined : { prompt: next, images: nextImages });
  }

  async function regenerate() {
    setError('');
    try {
      await onRegenerate(prompt, Object.entries(images).map(([id, image]) => ({ id, source_id: image?.file_id ?? null })));
      setRetryable(false);
    } catch (cause) {
      setError(actionError(cause));
      setRetryable(true);
    }
  }

  return (
    <div className="batch-compose-area batch-prompt-rework">
      <BatchReferenceImages token={token} busy={busy} onBusy={onBusy}
        images={imageReferences.map((ref) => ({
          id: ref.id, label: label(ref), name: ref.label, preview: preview(ref), editable: ref.origin === 'independent',
        }))}
        onUpload={(file, replace) => {
          const id = replace ?? crypto.randomUUID();
          change(prompt, { ...images, [id]: uploadedImage(file, id) });
        }}
        onRemove={(id) => {
          const next = { ...images };
          if (draft.references.some((ref) => ref.id === id)) next[id] = null;
          else delete next[id];
          change(prompt.replaceAll(referenceTag(id), ''), next);
        }}
      />
      <CanvasPromptField variant="batch" prompt={prompt} video={draft.purpose === 'video'} busy={busy}
        references={references} preview={preview} referenceLabel={label} onChange={(value) => change(value, images)} />
      {error && <p className="work-error" role="alert">{error}</p>}
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={busy || !prompt.trim() || (!edits && !retryable)}
          onClick={() => void regenerate()}>
          保存并重新生成
        </button>
      </div>
    </div>
  );
}
