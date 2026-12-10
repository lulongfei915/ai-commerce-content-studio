import { FileImageOutlined, VideoCameraOutlined } from '@ant-design/icons';
import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { EditorView } from 'prosemirror-view';
import { actionError, type Draft, type Reference } from './api';
import { promptLimit } from './canvasPromptReferences';
import { useCanvasPromptEditor, type CanvasPromptHandle } from './useCanvasPromptEditor';
import './canvas-prompt.css';

type Material = {
  id: string;
  media: string;
  label: string;
  preview?: string;
};
export type CanvasMentionMaterial = Material & {
  attach: () => Promise<{ updated: Draft; ref: Reference }>;
};

type Choice = Material & { reference?: Reference; attach?: CanvasMentionMaterial['attach'] };
type Mention = { start: number; end: number; query: string };

const mentionLabels = {
  quick: { hint: '输入 @ 引用已添加的图片', list: '已添加图片', empty: '没有匹配的图片' },
  canvas: { hint: '输入 @ 引用画布素材', list: '画布素材', empty: '没有匹配的画布素材' },
  batch: { hint: '输入 @ 引用此项已添加的参考素材', list: '此项已添加的参考素材', empty: '没有匹配的参考素材' },
};

function mentionAt(view: EditorView): Mention | undefined {
  const { empty, $from } = view.state.selection;
  const before = $from.nodeBefore?.text;
  if (!empty || !before) return;
  const end = $from.pos;
  const match = /[@＠]([^\s@＠[\]，。！？、；：,!?;:]*)$/.exec(before);
  if (match) return { start: end - match[0].length, end, query: match[1] };
}

type PromptFieldProps = {
  prompt: string;
  busy: boolean;
  onChange: (prompt: string) => void;
};

export function DraftPromptField({ text, prompt, busy, onChange }: PromptFieldProps & {
  text: RefObject<HTMLTextAreaElement>;
}) {
  return (
    <label className="work-form creative-prompt">
      提示词
      <textarea
        aria-label="提示词"
        ref={text}
        rows={5}
        maxLength={promptLimit}
        value={prompt}
        disabled={busy}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
    </label>
  );
}

export function CanvasPromptField({
  control, prompt, video, busy, references, materials = [], preview, onChange, onAttach,
  variant = 'canvas', referenceLabel, audio = false, errorId, generateButton, inlineMaterials,
}: PromptFieldProps & {
  control?: RefObject<CanvasPromptHandle>;
  video: boolean;
  references: Reference[];
  materials?: CanvasMentionMaterial[];
  preview?: (ref: Reference) => string | undefined;
  onAttach?: (attach: CanvasMentionMaterial['attach']) => ReturnType<CanvasMentionMaterial['attach']>;
  variant?: keyof typeof mentionLabels;
  referenceLabel?: (ref: Reference) => string;
  audio?: boolean;
  errorId?: string;
  generateButton?: RefObject<HTMLButtonElement>;
  inlineMaterials?: ReactNode;
}) {
  const id = useId();
  const quick = variant === 'quick';
  const [materialsMount] = useState(() => quick ? document.createElement('div') : undefined);
  const popup = useRef<HTMLDivElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const [mention, setMention] = useState<Mention>();
  const [index, setIndex] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const query = mention?.query.toLocaleLowerCase() ?? '';
  const matches = (label: string) => label.toLocaleLowerCase().includes(query);
  const canvas = variant === 'canvas';
  const labels = mentionLabels[variant];
  const linked: Choice[] = mention ? references
    .filter((ref) => (!quick && video) || canvas || ref.media === 'image')
    .map((ref) => ({
      id: ref.id, media: ref.media, label: referenceLabel?.(ref) ?? ref.label,
      preview: preview?.(ref), reference: ref,
    }))
    .filter(({ label }) => matches(label)) : [];
  const available: Choice[] = mention ? materials.filter((material) => matches(material.label)) : [];
  const choices = [...linked, ...available];
  const active = Math.min(index, choices.length - 1);
  const open = Boolean(mention);
  const guidance = video ? '描述场景、动作和镜头' : canvas ? '描述想生成的图片' : '描述画面、光线和构图';
  const placeholder = audio ? '输入完整台词，并描述语言、音色、语速、配乐或环境声'
    : `${guidance}，${canvas ? '可输入 @ 引用素材' : labels.hint}`;
  const editor = useCanvasPromptEditor(mount, {
    prompt,
    maxLength: audio ? 10000 : undefined,
    readOnly: busy || pending,
    references,
    preview,
    referenceLabel,
    inlineMaterials: references.length ? materialsMount : undefined,
    inlinePlaceholder: quick && !prompt ? placeholder : undefined,
    attributes: {
      class: 'canvas-prompt-editor',
      role: 'textbox',
      'aria-label': '提示词',
      'aria-placeholder': placeholder,
      'aria-multiline': 'true',
      ...(!audio ? { 'aria-autocomplete': 'list' } : {}),
      'aria-readonly': String(busy || pending),
      ...(errorId ? { 'aria-invalid': 'true', 'aria-describedby': errorId } : {}),
      ...(open ? { 'aria-controls': id } : {}),
      ...(open && active >= 0 ? { 'aria-activedescendant': `${id}-${active}` } : {}),
      'data-placeholder': prompt ? '' : placeholder,
      tabindex: '0',
    },
    onChange,
    onActivity: (view, changed) => {
      if (!audio && !pending && !composing.current && (changed || open)) sync(view);
    },
    onKeyDown: (_view, event) => {
      if (composing.current || event.isComposing) return false;
      const plainEnter = event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey;
      if (plainEnter && (open || generateButton)) {
        if (busy || pending || event.repeat) return true;
        if (active >= 0) void choose(choices[active]);
        else if (open) setMention(undefined);
        else generateButton?.current?.click();
        return true;
      }
      if (!open) return false;
      if (event.key === 'Escape') {
        event.stopPropagation();
        if (!pending) setMention(undefined);
      } else if (choices.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setIndex((active + step + choices.length) % choices.length);
      } else return false;
      return true;
    },
    onComposition: (active, view) => {
      composing.current = active;
      if (active) setMention(undefined);
      else requestAnimationFrame(() => {
        if (!audio && view.hasFocus() && !composing.current) sync(view);
      });
    },
    onBlur: (event) => {
      if (!(event.relatedTarget instanceof Node) || !popup.current?.contains(event.relatedTarget)) {
        setMention(undefined);
      }
    },
  });
  useImperativeHandle(control, () => ({
    insert: editor.insert, insertText: editor.insertText, replaceText: editor.replaceText, rememberCaret: editor.rememberCaret,
  }));

  useLayoutEffect(() => {
    const field = editor.view.current?.dom;
    const menu = popup.current;
    if (!open || !field || !menu) return;
    function place() {
      if (!field || !menu) return;
      const bounds = field.getBoundingClientRect();
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const above = bounds.top - top - 14;
      const below = bottom - bounds.bottom - 14;
      const preferredHeight = Math.min(menu.scrollHeight, 220);
      const flip = (canvas || below < preferredHeight) && (above >= preferredHeight || above > below);
      menu.style.maxHeight = `${Math.max(0, Math.min(220, flip ? above : below))}px`;
      menu.style.top = `${flip ? bounds.top - menu.offsetHeight - 6 : bounds.bottom + 6}px`;
      menu.style.left = `${Math.max(8, Math.min(bounds.left, document.documentElement.clientWidth - menu.offsetWidth - 8))}px`;
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
    };
  }, [canvas, choices.length, editor.view, error, open]);

  useLayoutEffect(() => {
    const menu = popup.current;
    const row = document.getElementById(`${id}-${active}`);
    if (!menu || !row) return;
    const bounds = menu.getBoundingClientRect();
    const item = row.getBoundingClientRect();
    if (item.top < bounds.top) menu.scrollTop -= bounds.top - item.top;
    if (item.bottom > bounds.bottom) menu.scrollTop += item.bottom - bounds.bottom;
  }, [active, id, query]);

  function sync(view: EditorView) {
    const next = mentionAt(view);
    if (next?.start !== mention?.start || next?.end !== mention?.end || next?.query !== mention?.query) {
      setMention(next);
      setIndex(0);
      setError('');
    }
  }

  async function choose(choice: Choice) {
    if (!mention || busy || pending) return;
    // New reference IDs are UUIDs. Reserve token space before attaching a new source.
    if (!editor.fitsReference(choice.reference?.id ?? '0'.repeat(36), mention)) {
      setError('提示词空间不足，无法插入引用。');
      return;
    }
    setPending(true);
    setError('');
    try {
      const attached = choice.attach && await onAttach?.(choice.attach);
      const ref = choice.reference ?? attached?.ref;
      if (!ref) return;
      if (!editor.insert(ref, mention)) return;
      setMention(undefined);
    } catch (cause) {
      setError(actionError(cause));
    } finally {
      setPending(false);
    }
  }

  function rows(items: Choice[], offset: number) {
    return items.map((item, i) => {
      const position = i + offset;
      return (
        <button
          key={item.id}
          id={`${id}-${position}`}
          type="button"
          role="option"
          aria-selected={position === active}
          aria-disabled={pending || busy}
          tabIndex={-1}
          title={item.label}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void choose(item)}
        >
          <span className="canvas-mention-preview" aria-hidden="true">
            {item.media === 'video' ? <VideoCameraOutlined /> : item.preview
              ? <img src={item.preview} alt="" loading="lazy" /> : <FileImageOutlined />}
          </span>
          <span className="canvas-mention-label">{item.label}</span>
        </button>
      );
    });
  }

  return (
    <div className="work-form creative-prompt" data-prompt-variant={variant}
      data-reference-mention-open={open || undefined}>
      <div ref={mount} />
      {materialsMount && createPortal(inlineMaterials, materialsMount)}
      {open && (
        <div className="canvas-mention-popup" data-variant={variant} ref={popup}>
          <div id={id} role="listbox" aria-label={labels.list} aria-busy={pending}>
            {!canvas && rows(linked, 0)}
            {canvas && !!linked.length && (
              <div role="group" aria-label="已引用">
                <div className="canvas-mention-caption" aria-hidden="true">已引用</div>
                {rows(linked, 0)}
              </div>
            )}
            {!!available.length && (
              <div role="group" aria-label="画布素材">
                <div className="canvas-mention-caption" aria-hidden="true">画布素材</div>
                {rows(available, linked.length)}
              </div>
            )}
          </div>
          {!choices.length && <p role="status">{labels.empty}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
