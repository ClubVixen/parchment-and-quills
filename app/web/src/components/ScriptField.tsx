import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { Novel } from '../types';
import { AutoTextarea } from './AutoTextarea';
import { caretOffset, MIRROR_PROPS } from '../util';
import { SPEAKER, speakerNames, tagSuggestions, toneSuggestions, wordSuggestions, type LineLook } from '../script';

type Props = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> & {
  value: string;
  onChange: (v: string) => void;
  novel: Novel;
  /** One entry per line of `value`: colours and badges drawn behind the text. */
  looks?: LineLook[];
  /** Fold the part whose header or closing line has this key (its badge was clicked). */
  onFold?: (key: string) => void;
};

/** A line as drawn behind the (see-through) field: speaker names coloured. Colour only, so it lines up exactly. */
function Line({ text, look }: { text: string; look?: LineLook }) {
  const m = look?.kind.includes('speaker') ? text.match(/^\s*/)![0] + (text.trimStart().match(SPEAKER)?.[1] ?? '') : '';
  if (!m.trim()) return <>{text || '\u200b'}</>;
  return <><span className="sl-name">{text.slice(0, m.length + 1)}</span>{text.slice(m.length + 1)}</>;
}

type Mode = {
  kind: 'speaker' | 'tag' | 'tone' | 'word';
  /** Text from..to is replaced by the chosen item (the trigger character itself was never typed in). */
  from: number; to: number;
  /** The key that opened the list (":", "[" or "("), put back if the list is dismissed. */
  trigger: string;
  /** Letters typed while the list is open (tags and tones filter on them). */
  typed: string;
  all: string[]; items: string[]; idx: number;
  /** How much of each item is already on screen (speaker prefix, word fragment). */
  shown: number;
};

const filterBy = (all: string[], text: string, skip = 0) => all.filter((s) => s.slice(skip).toUpperCase().startsWith(text.toUpperCase()));

/**
 * The Write mode text field: an auto-growing textarea with
 * - a backdrop that draws and colours choices, options (by tone), results, responses, [IF] events and speaker lines;
 * - autocomplete: ":" at the start of a line offers speaker tags, "[" offers bracket tags, "(" after "A) " offers
 *   tones, Tab inside [RESULT: …] / [IF …] / [SET: …] offers meters and flags. The suggestion shows faded;
 *   Tab cycles, Space or Enter accepts, Esc keeps what you typed.
 */
export const ScriptField = forwardRef<HTMLTextAreaElement, Props>(function ScriptField({ value, onChange, novel, looks, onFold, onKeyDown, onBlur, onClick, ...rest }, outer) {
  const ta = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(outer, () => ta.current!);
  const back = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; height: number } | null>(null);
  const lastKey = useRef('');
  const programmatic = useRef(false);

  // Keep the backdrop's text metrics identical to the textarea so every coloured line sits behind its text.
  useLayoutEffect(() => {
    const el = ta.current, b = back.current;
    if (!el || !b) return;
    const copy = () => {
      const cs = getComputedStyle(el);
      for (const p of MIRROR_PROPS) (b.style as unknown as Record<string, string>)[p] = cs[p];
      b.style.width = `${el.offsetWidth}px`;
    };
    copy();
    const ro = new ResizeObserver(copy);
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!looks]);

  // Where the faded suggestion goes (at the caret).
  useLayoutEffect(() => {
    const el = ta.current;
    if (!mode || !el) { setPos(null); return; }
    const at = mode.kind === 'speaker' || mode.kind === 'word' ? mode.to : mode.from;
    const o = caretOffset(el, at);
    setPos({ top: el.offsetTop + o.top, left: el.offsetLeft + o.left, height: o.height });
  }, [mode?.from, mode?.to, mode?.kind, value]);

  /** Replace from..to with `text`, keeping the browser's undo history. */
  const replace = (from: number, to: number, text: string) => {
    const el = ta.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(from, to);
    programmatic.current = true;
    const ok = document.execCommand('insertText', false, text);
    if (!ok) { el.setRangeText(text, from, to, 'end'); onChange(el.value); }
    programmatic.current = false;
  };

  const open = (m: Omit<Mode, 'items' | 'idx' | 'typed'> & { typed?: string }) => {
    const typed = m.typed || '';
    const items = m.kind === 'speaker' || m.kind === 'word' ? m.all : filterBy(m.all, typed, m.kind === 'tag' ? 1 : m.kind === 'tone' ? 1 : 0);
    if (!items.length) return false;
    setMode({ ...m, typed, items, idx: 0 });
    return true;
  };
  const accept = (m: Mode, i = m.idx) => { setMode(null); replace(m.from, m.to, m.items[i]); };
  /** Close the list and put back what was typed (the trigger key and any filter letters), plus `extra`. */
  const dismiss = (m: Mode, extra = '', quiet = false) => {
    setMode(null);
    const put = (m.kind === 'speaker' || m.kind === 'word' ? '' : m.trigger + m.typed) + (m.kind === 'speaker' ? m.trigger : '') + extra;
    if (!put) return;
    const el = ta.current;
    // Clicking or leaving the field: put the text back without moving the caret or taking focus back.
    if (quiet && el) { el.setRangeText(put, m.to, m.to, 'preserve'); onChange(el.value); }
    else replace(m.to, m.to, put);
  };

  const keyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    lastKey.current = e.key;
    const el = e.currentTarget;
    const m = mode;
    if (m) {
      if (e.key === 'Tab') { e.preventDefault(); setMode({ ...m, idx: (m.idx + (e.shiftKey ? m.items.length - 1 : 1)) % m.items.length }); return; }
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); accept(m); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss(m); return; }
      if (e.key === 'Backspace' && (m.kind === 'tag' || m.kind === 'tone')) {
        e.preventDefault();
        if (!m.typed) setMode(null);
        else { const typed = m.typed.slice(0, -1); setMode({ ...m, typed, items: filterBy(m.all, typed, 1), idx: 0 }); }
        return;
      }
      if (m.kind === 'word') { setMode(null); onKeyDown?.(e); return; } // keep typing; Tab opens it again
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (m.kind === 'tag' || m.kind === 'tone') {
          const typed = m.typed + e.key;
          const items = filterBy(m.all, typed, 1);
          if (items.length) setMode({ ...m, typed, items, idx: 0 });
          else dismiss({ ...m, typed });
        } else dismiss(m, e.key);
        return;
      }
      if (!['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) { e.preventDefault(); dismiss(m); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || el.selectionStart !== el.selectionEnd) { onKeyDown?.(e); return; }
    const caret = el.selectionStart;
    const lineStart = value.lastIndexOf('\n', caret - 1) + 1;
    const before = value.slice(lineStart, caret);
    if (e.key === ':' && /^\s*([A-Za-z][A-Za-z0-9 .'’()-]*)?$/.test(before)) {
      const prefix = before.trimStart();
      const all = filterBy(speakerNames(novel), prefix).map((s) => `${s}: `);
      if (open({ kind: 'speaker', from: caret - prefix.length, to: caret, trigger: ':', all, shown: prefix.length })) { e.preventDefault(); return; }
    }
    if (e.key === '[' && !before.trim()) {
      if (open({ kind: 'tag', from: caret, to: caret, trigger: '[', all: tagSuggestions(novel), shown: 0 })) { e.preventDefault(); return; }
    }
    if (e.key === '(' && /^\s*[A-Z]\)\s*$/.test(before)) {
      if (open({ kind: 'tone', from: caret, to: caret, trigger: '(', all: toneSuggestions(novel), shown: 0 })) { e.preventDefault(); return; }
    }
    if (e.key === 'Tab' && !e.shiftKey) {
      const ob = before.lastIndexOf('[');
      if (ob >= 0 && ob > before.lastIndexOf(']')) {
        const inside = before.slice(ob + 1);
        const head = inside.trimStart();
        if (/^(RESULT|IF|ELSE IF|SET|UNSET|FLAG|CLEAR)\b/i.test(head)) {
          // The word being typed: after the last ":", ",", ".", "→", AND / OR / NOT, or the tag's own keyword.
          const frag = (inside.split(/[:,.;→]|\bAND\b|\bOR\b|\bNOT\b|^\s*(?:ELSE\s+)?IF\b|[+-]\s*\d+/i).pop() || '').trimStart();
          const all = filterBy(wordSuggestions(novel, head), frag);
          if (open({ kind: 'word', from: caret - frag.length, to: caret, trigger: '', all, shown: frag.length })) { e.preventDefault(); return; }
        }
      }
    }
    onKeyDown?.(e);
  };

  const change = (v: string) => {
    onChange(v);
    // Phones (no key events): ":" typed after a name at the start of a line shows the speaker list to tap.
    const el = ta.current;
    if (programmatic.current || !el || mode || lastKey.current === ':' || v.length !== value.length + 1) return;
    const caret = el.selectionStart;
    if (v[caret - 1] !== ':') return;
    const lineStart = v.lastIndexOf('\n', caret - 1) + 1;
    const before = v.slice(lineStart, caret - 1);
    if (!/^\s*([A-Za-z][A-Za-z0-9 .'’()-]*)?$/.test(before)) return;
    const prefix = before.trimStart();
    open({ kind: 'speaker', from: caret - 1 - prefix.length, to: caret, trigger: '', all: filterBy(speakerNames(novel), prefix).map((s) => `${s}: `), shown: Infinity }); // list only, no faded text
  };

  const item = mode?.items[mode.idx] || '';
  const ghost = !mode ? '' : mode.kind === 'speaker' || mode.kind === 'word' ? item.slice(mode.shown) : item;
  const lines = value.split('\n');

  return (
    <div className={`script-field ${looks ? 'coloured' : ''}`}>
      {looks && (
        <div className="script-back" ref={back} aria-hidden>
          {lines.map((l, i) => {
            const look = looks[i];
            const bars = look?.bars || [];
            const shadow = bars.map((c, k) => `inset ${(k + 1) * 4}px 0 0 ${c}`).join(', ');
            return (
              <div key={i} className={`sl ${look?.kind || ''}`} style={{ ['--c' as string]: look?.color || 'transparent', boxShadow: shadow || undefined, ['--indent' as string]: `${bars.length * 4}px` }}>
                {look?.badge && (look.fold && onFold
                  ? <button className="sl-badge fold" tabIndex={-1} title="Fold this part" onMouseDown={(e) => e.preventDefault()} onClick={() => onFold(look.fold!)}>{look.badge}<i>▾</i></button>
                  : <span className="sl-badge">{look.badge}</span>)}
                <Line text={l} look={look} />
              </div>
            );
          })}
        </div>
      )}
      <AutoTextarea ref={ta} value={value} onChange={change} onKeyDown={keyDown} {...rest}
        onBlur={(e) => { if (mode) dismiss(mode, '', true); onBlur?.(e); }}
        onClick={(e) => { if (mode) dismiss(mode, '', true); onClick?.(e); }} />
      {mode && pos && (
        <>
          <span className="ac-ghost" style={{ top: pos.top, left: pos.left, lineHeight: `${pos.height}px` }}>{ghost}</span>
          <div className="ac-list" style={{ top: pos.top + pos.height + 2, left: Math.max(0, pos.left - 8) }} onMouseDown={(e) => e.preventDefault()}>
            {mode.items.slice(0, 8).map((s, i) => (
              <button key={s} className={i === mode.idx ? 'on' : ''} onClick={() => accept(mode, i)}>{s.trim()}</button>
            ))}
            <span className="muted tiny">Tab next · Space accept · Esc</span>
          </div>
        </>
      )}
    </div>
  );
});
