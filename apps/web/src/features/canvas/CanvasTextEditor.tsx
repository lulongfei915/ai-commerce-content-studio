import { useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../../shared/api/client';
import { actionError } from '../creation/api';
import { generateText, type TextNodeContent } from './api';
import './canvas-text-editor.css';

export function CanvasTextEditor({ task, node, token, content, editable, suspended, reload }: {
  task: string;
  node: string;
  token: string;
  content: TextNodeContent;
  editable: boolean;
  suspended: boolean;
  reload: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<string>();
  const [received, setReceived] = useState<TextNodeContent>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const saved = received && received.version > content.version ? received : content;
  const question = draft ?? saved.question;
  const readOnly = !editable || suspended || running;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (readOnly || inFlight.current || !question.trim()) return;
    inFlight.current = true;
    setRunning(true);
    setError('');
    try {
      const result = await generateText(task, node, token, {
        question: question.trim(), expected_version: saved.version,
      });
      setReceived(result);
      setDraft(undefined);
      void reload().catch(() => {});
    } catch (cause) {
      setError(actionError(cause));
      if (cause instanceof ApiError && cause.status === 409) void reload().catch(() => {});
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }

  return (
    <form className="canvas-text-editor nodrag nopan" aria-busy={running}
      onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()} onSubmit={(event) => void submit(event)}>
      <label>
        <span>问题</span>
        <textarea className="nowheel" rows={2} maxLength={6000} value={question} readOnly={readOnly}
          placeholder={editable ? '输入你想问的问题' : undefined}
          onChange={(event) => setDraft(event.currentTarget.value)} />
      </label>
      {editable && <button type="submit" className="work-primary" disabled={readOnly || !question.trim()}>
        {running ? '正在生成…' : '生成回答'}
      </button>}
      {error && <p className="work-error" role="alert">{error}</p>}
      <label>
        <span>模型回答</span>
        <textarea className="nowheel" rows={5} value={saved.answer} readOnly />
      </label>
    </form>
  );
}
