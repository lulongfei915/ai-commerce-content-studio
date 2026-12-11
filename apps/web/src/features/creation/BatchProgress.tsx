import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { ArrowRightOutlined, ThunderboltOutlined } from '@ant-design/icons';

import { checkDraft, issueText, type Draft, type Issue } from './api';

export function BatchReadiness({ draft, hidden }: { draft: Draft; hidden: boolean }) {
  const [issues, setIssues] = useState<Issue[]>();
  useEffect(() => {
    const request = new AbortController();
    void checkDraft(draft, request.signal)
      .then((value) => {
        if (!request.signal.aborted) setIssues(value.issues);
      })
      .catch(() => {}); // Submission runs the authoritative check.
    return () => request.abort();
  }, [draft]);
  const messages = new Set(
    issues
      ?.filter(({ code }) => code !== 'prompt_required')
      .map((issue) => issueText(issue, false)),
  );
  if (hidden || !messages.size) return null;
  return (
    <div role="status" className="work-error batch-readiness">
      {[...messages].map((message) => (
        <p key={message}>{message}</p>
      ))}
    </div>
  );
}
export function BatchSubmit({
  selected,
  total,
  image,
  disabled,
  issue,
  blockedReason,
  onSubmit,
  generateButton,
}: {
  selected: Draft[];
  total: number;
  image: boolean;
  disabled: boolean;
  issue?: ReactNode;
  blockedReason?: string;
  onSubmit: () => void;
  generateButton: RefObject<HTMLButtonElement>;
}) {
  const unit = image ? '张' : '条';
  return (
    <div className="batch-submit-region">
      {issue}
      <footer className="batch-submit">
        <div className="batch-submit-summary">
          <strong aria-live="polite">
            {new Set(selected.map((item) => item.product_id)).size} 个 SKU · 已选 {selected.length}{' '}
            项 · 共 {total} {unit}
          </strong>
          {blockedReason && <small role="status">{blockedReason}</small>}
        </div>
        <button
          type="button"
          ref={generateButton}
          className="work-primary"
          disabled={disabled || !selected.length}
          onClick={onSubmit}
        >
          <ThunderboltOutlined aria-hidden="true" /> 生成 {total} {unit}
          {image ? '图片' : '视频'} <ArrowRightOutlined aria-hidden="true" />
        </button>
      </footer>
    </div>
  );
}
