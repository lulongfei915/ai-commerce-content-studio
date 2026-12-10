import { useState } from 'react';

import { actionError, referencePreview, type Draft } from './api';
import { CanvasPromptField } from './CanvasPromptField';

export function BatchPromptReworkEditor({ draft, prompt, busy, onChange, onRegenerate }: {
  draft: Draft;
  prompt: string;
  busy: boolean;
  onChange: (prompt: string) => void;
  onRegenerate: (prompt: string) => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const changed = prompt !== draft.prompt;

  async function regenerate() {
    setError('');
    try {
      await onRegenerate(prompt);
      setRetryable(false);
    } catch (cause) {
      setError(actionError(cause));
      setRetryable(true);
    }
  }

  return (
    <div className="batch-compose-area batch-prompt-rework">
      <CanvasPromptField variant="batch" prompt={prompt} video={draft.purpose === 'video'} busy={busy}
        references={draft.references} preview={(ref) => referencePreview(draft, ref)} onChange={onChange} />
      {error && <p className="work-error" role="alert">{error}</p>}
      <div className="work-actions">
        <button type="button" className="work-primary" disabled={busy || !prompt.trim() || (!changed && !retryable)}
          onClick={() => void regenerate()}>
          保存并重新生成
        </button>
      </div>
    </div>
  );
}
