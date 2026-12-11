import { CheckOutlined, CloseOutlined, LoadingOutlined } from '@ant-design/icons';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { actionError } from '../creation/api';

export type CanvasNodeRename = {
  disabled: boolean;
  save: (name: string) => Promise<void>;
};

export function CanvasNodeTitle({ label, title, rename }: {
  label: string;
  title: string;
  rename?: CanvasNodeRename;
}) {
  const [name, setName] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const composing = useRef(false);
  const editing = name !== undefined;

  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    }
  }, [editing]);

  function close(focus: boolean) {
    restoreFocus.current = focus;
    composing.current = false;
    setName(undefined);
    setError('');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    const next = name?.trim();
    if (!next || !rename || rename.disabled || saving || composing.current) return;
    if (next === label) {
      close(true);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await rename.save(next);
      close(true);
    } catch (cause) {
      setError(actionError(cause));
      input.current?.focus({ preventScroll: true });
    } finally {
      setSaving(false);
    }
  }

  if (editing && rename) {
    return (
      <form className="canvas-node-rename nodrag nopan" aria-busy={saving}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onBlur={(event) => {
          if (!saving && !event.currentTarget.contains(event.relatedTarget)) close(false);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!saving) close(true);
          }
        }} onSubmit={(event) => void save(event)}>
        <input ref={input} aria-label="节点名称" aria-invalid={Boolean(error) || undefined}
          value={name} maxLength={120} readOnly={saving}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={() => { composing.current = false; }}
          onChange={(event) => {
            setName(event.target.value);
            setError('');
          }} />
        <button type="submit" aria-label="保存名称" title="保存名称" disabled={rename.disabled || saving || !name.trim()}>
          {saving ? <LoadingOutlined aria-hidden="true" /> : <CheckOutlined aria-hidden="true" />}
        </button>
        <button type="button" aria-label="取消重命名" title="取消重命名" disabled={saving} onClick={() => close(true)}>
          <CloseOutlined aria-hidden="true" />
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    );
  }

  if (!rename) return <b title={title}>{label}</b>;
  return (
    <button ref={trigger} type="button" className="canvas-node-title nodrag nopan"
      title={`点击重命名 · ${label}`} aria-label={`重命名节点：${label}`}
      aria-disabled={rename.disabled || undefined}
      onClick={(event) => {
        event.stopPropagation();
        if (!rename.disabled) setName(label);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}>
      <b>{label}</b>
    </button>
  );
}
