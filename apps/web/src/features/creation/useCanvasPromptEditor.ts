import { useLayoutEffect, useRef, type RefObject } from 'react';
import { baseKeymap } from 'prosemirror-commands';
import { closeHistory, history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Schema, Slice, type Node } from 'prosemirror-model';
import { EditorState, Selection, TextSelection, type Command } from 'prosemirror-state';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { Reference } from './api';
import { promptLimit, referencePattern, referenceTag } from './canvasPromptReferences';
import 'prosemirror-view/style/prosemirror.css';

const schema = new Schema({
  nodes: {
    doc: { content: 'prompt' },
    prompt: { content: 'inline*', whitespace: 'pre', toDOM: () => ['div', 0] },
    text: { group: 'inline' },
    reference: {
      inline: true,
      group: 'inline',
      atom: true,
      attrs: { id: {}, label: {}, preview: { default: undefined }, missing: { default: false } },
      leafText: (node) => node.attrs.label,
      toDOM: (node) => [
        'span',
        {
          class: 'canvas-prompt-reference',
          'data-prompt-reference': node.attrs.id,
          'data-missing': node.attrs.missing || null,
          contenteditable: 'false',
        },
        ...(node.attrs.preview ? [['img', { src: node.attrs.preview, alt: '', draggable: 'false' }]] : []),
        ['span', node.attrs.label],
      ],
      parseDOM: [{
        tag: 'span[data-prompt-reference]',
        getAttrs: (dom) => ({ id: dom.getAttribute('data-prompt-reference'), label: dom.textContent }),
      }],
    },
  },
});

type Options = {
  prompt: string;
  maxLength?: number;
  readOnly: boolean;
  references: Reference[];
  preview?: (ref: Reference) => string | undefined;
  referenceLabel?: (ref: Reference) => string;
  inlineMaterials?: HTMLElement;
  inlinePlaceholder?: string;
  attributes: Record<string, string>;
  onChange: (prompt: string) => void;
  onActivity: (view: EditorView, changed: boolean) => void;
  onKeyDown: (view: EditorView, event: KeyboardEvent) => boolean;
  onComposition: (active: boolean, view: EditorView) => void;
  onBlur: (event: FocusEvent) => void;
};

function referenceNode(id: string, { references, preview, referenceLabel }: Options, added?: Reference) {
  const index = references.findIndex((ref) => ref.id === id);
  const ref = references[index] ?? (added?.id === id ? added : undefined);
  const referenceIndex = index < 0 ? references.length : index;
  return schema.nodes.reference.create({
    id,
    label: ref ? referenceLabel?.(ref) ?? `${ref.media === 'video' ? '视频' : '图片'} ${referenceIndex + 1}`
      : '已移除的参考',
    preview: ref?.media === 'image' ? preview?.(ref) : undefined,
    missing: !ref,
  });
}

function parsePrompt(prompt: string, options: Options) {
  const inline: Node[] = [];
  let start = 0;
  for (const match of prompt.matchAll(referencePattern)) {
    if (match.index > start) inline.push(schema.text(prompt.slice(start, match.index)));
    inline.push(referenceNode(match[1], options));
    start = match.index + match[0].length;
  }
  if (start < prompt.length) inline.push(schema.text(prompt.slice(start)));
  return schema.node('doc', undefined, schema.node('prompt', undefined, inline));
}

function serializePrompt(doc: Node) {
  return doc.textBetween(0, doc.content.size, '', (node) => referenceTag(node.attrs.id));
}

function deleteReference(backward: boolean): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    if (!empty) return false;
    const node = backward ? $from.nodeBefore : $from.nodeAfter;
    if (node?.type !== schema.nodes.reference) return false;
    const start = $from.pos - (backward ? node.nodeSize : 0);
    dispatch?.(state.tr.delete(start, start + node.nodeSize));
    return true;
  };
}

export type CanvasPromptHandle = {
  insert: (ref: Reference) => boolean;
  insertText: (text: string) => boolean;
  replaceText: (text: string) => void;
  rememberCaret: () => void;
};

export function useCanvasPromptEditor(
  mount: RefObject<HTMLDivElement>,
  options: Options,
) {
  const latest = useRef(options);
  const view = useRef<EditorView>();
  const hasEditedSelection = useRef(false);

  useLayoutEffect(() => {
    latest.current = options;
    const editor = view.current;
    if (!editor) return;
    const { state } = editor;
    if (options.prompt !== serializePrompt(state.doc)) {
      const doc = parsePrompt(options.prompt, options);
      const change = state.doc.content.findDiffStart(doc.content);
      const end = state.doc.content.findDiffEnd(doc.content);
      if (change !== null && end && end.a >= change && end.b >= change) {
        editor.updateState(state.apply(
          state.tr.replace(change, end.a, doc.slice(change, end.b)).setMeta('addToHistory', false),
        ));
      } else {
        editor.updateState(state.apply(
          state.tr.replaceWith(0, state.doc.content.size, doc.content).setMeta('addToHistory', false),
        ));
      }
    }
    const refresh = editor.state.tr;
    editor.state.doc.descendants((node, position) => {
      if (node.type !== schema.nodes.reference) return;
      const next = referenceNode(node.attrs.id, options);
      if (!node.sameMarkup(next)) refresh.setNodeMarkup(position, undefined, next.attrs);
    });
    if (refresh.docChanged) editor.updateState(editor.state.apply(refresh.setMeta('addToHistory', false)));
    editor.setProps({ attributes: options.attributes });
  });

  useLayoutEffect(() => {
    if (!mount.current) return;
    const editor = new EditorView(mount.current, {
      state: EditorState.create({
        doc: parsePrompt(latest.current.prompt, latest.current),
        plugins: [
          history(),
          keymap({
            'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo,
            Backspace: deleteReference(true), Delete: deleteReference(false),
            Enter: (state, dispatch) => { dispatch?.(state.tr.insertText('\n')); return true; },
            'Shift-Enter': (state, dispatch) => { dispatch?.(state.tr.insertText('\n')); return true; },
          }),
          keymap(baseKeymap),
        ],
      }),
      attributes: latest.current.attributes,
      decorations(state) {
        const { inlineMaterials, inlinePlaceholder } = latest.current;
        const widgets: Decoration[] = [];
        // Keep previews in the text flow but outside the saved prompt.
        if (inlineMaterials) widgets.push(Decoration.widget(1, inlineMaterials, {
          side: -1, stopEvent: () => true, ignoreSelection: true,
        }));
        if (inlinePlaceholder && !state.doc.firstChild?.childCount) {
          widgets.push(Decoration.widget(1, () => {
            const hint = document.createElement('span');
            hint.dataset.inlinePlaceholder = inlinePlaceholder;
            hint.setAttribute('aria-hidden', 'true');
            return hint;
          }, { side: 1, key: inlinePlaceholder }));
        }
        return DecorationSet.create(state.doc, widgets);
      },
      editable: () => !latest.current.readOnly,
      handleKeyDown: (instance, event) => latest.current.onKeyDown(instance, event),
      handleDOMEvents: {
        keydown(_instance, event) {
          // Leave IME confirmation to the browser, including key events reported as 229.
          return event.key === 'Enter' && (event.isComposing || event.keyCode === 229);
        },
        pointerdown() { hasEditedSelection.current = true; },
        compositionstart(instance) { latest.current.onComposition(true, instance); },
        compositionend(instance) { latest.current.onComposition(false, instance); },
        blur(_instance, event) { latest.current.onBlur(event); },
      },
      clipboardTextParser: (text) =>
        new Slice(Fragment.from(text ? schema.text(text.replace(/\r\n?/g, '\n')) : null), 0, 0),
      dispatchTransaction(transaction) {
        const next = editor.state.apply(transaction);
        const prompt = transaction.docChanged ? serializePrompt(next.doc) : undefined;
        if (prompt !== undefined && prompt.length > (latest.current.maxLength ?? promptLimit)) return;
        editor.updateState(next);
        if (editor.hasFocus() && (transaction.docChanged || transaction.selectionSet)) {
          hasEditedSelection.current = true;
        }
        if (prompt !== undefined) latest.current.onChange(prompt);
        if (transaction.docChanged || transaction.selectionSet) {
          latest.current.onActivity(editor, transaction.docChanged);
        }
      },
    });
    view.current = editor;
    return () => {
      view.current = undefined;
      editor.destroy();
    };
  }, [mount]);

  function insert(ref: Reference, range?: { start: number; end: number }) {
    const editor = view.current;
    if (!editor) return false;
    const { state } = editor;
    const { start = state.selection.from, end = state.selection.to } = range ?? {};
    if (start < 1 || end > state.doc.content.size - 1) return false;
    const transaction = state.tr.replaceWith(start, end, referenceNode(ref.id, latest.current, ref));
    if (serializePrompt(transaction.doc).length > (latest.current.maxLength ?? promptLimit)) return false;
    transaction.setSelection(Selection.near(transaction.doc.resolve(start + 1)));
    editor.dispatch(transaction.scrollIntoView());
    editor.focus();
    return true;
  }

  function fitsReference(id: string, { start, end }: { start: number; end: number }) {
    const state = view.current?.state;
    if (!state || end > state.doc.content.size - 1) return false;
    const transaction = state.tr.replaceWith(start, end, referenceNode(id, latest.current));
    return serializePrompt(transaction.doc).length <= (latest.current.maxLength ?? promptLimit);
  }

  function insertText(text: string) {
    const editor = view.current;
    if (!editor || latest.current.readOnly || !text.trim() || text.search(referencePattern) !== -1) return false;
    const { state } = editor;
    const position = hasEditedSelection.current ? state.selection.to : state.doc.content.size - 1;
    const before = state.doc.textBetween(0, position, '', () => '\uFFFC');
    const after = state.doc.textBetween(position, state.doc.content.size, '', () => '\uFFFC');
    const prefix = before && !/\s$/.test(before) ? ' ' : '';
    const suffix = after && !/^\s/.test(after) ? ' ' : '';
    const inserted = `${prefix}${text}${suffix}`;
    const transaction = state.tr.insertText(inserted, position, position);
    if (serializePrompt(transaction.doc).length > (latest.current.maxLength ?? promptLimit)) return false;
    transaction.setSelection(Selection.near(transaction.doc.resolve(position + inserted.length)));
    editor.dispatch(transaction.scrollIntoView());
    requestAnimationFrame(() => {
      if (view.current === editor) editor.focus();
    });
    return true;
  }

  function rememberCaret() {
    const editor = view.current;
    if (!editor?.hasFocus()) return;
    const selection = editor.dom.ownerDocument.getSelection();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection ?? {};
    if (!anchorNode || !focusNode || !editor.dom.contains(anchorNode) || !editor.dom.contains(focusNode)) return;
    const { state } = editor;
    const anchor = state.doc.resolve(editor.posAtDOM(anchorNode, anchorOffset ?? 0));
    const focus = state.doc.resolve(editor.posAtDOM(focusNode, focusOffset ?? 0));
    const next = TextSelection.between(anchor, focus);
    if (hasEditedSelection.current || !next.eq(state.selection)) editor.dispatch(state.tr.setSelection(next));
  }

  function replaceText(text: string) {
    const editor = view.current;
    if (!editor || latest.current.readOnly || text.length > (latest.current.maxLength ?? promptLimit)) return;
    const { state } = editor;
    if (text !== serializePrompt(state.doc)) {
      const content = parsePrompt(text, latest.current).child(0).content;
      const transaction = closeHistory(state.tr.replaceWith(1, state.doc.content.size - 1, content));
      editor.dispatch(transaction.setSelection(Selection.atEnd(transaction.doc)));
      editor.dispatch(closeHistory(editor.state.tr));
    }
    editor.focus();
    editor.dom.scrollTop = editor.dom.scrollHeight;
  }

  return { view, insert, insertText, replaceText, rememberCaret, fitsReference };
}
