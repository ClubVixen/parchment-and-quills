import { useRef } from 'react';
import { codexBlocks, formatEdit, type FormatKind, type Labelled } from '../codextext';
import { emphasis } from './Markdown';

const Lead = ({ label, text }: Labelled) => <>{label && <strong className="cx-label">{label}: </strong>}{emphasis(text)}</>;

/** A codex description or its notes, formatted for reading in the book's own typeface. */
export function CodexText({ text }: { text: string }) {
  return (
    <div className="codex-text">
      {codexBlocks(text).map((b, i) => {
        switch (b.kind) {
          case 'h': { const Tag = `h${b.level + 1}` as 'h2'; return <Tag key={i}>{emphasis(b.text)}</Tag>; }
          case 'p': return <p key={i}><Lead {...b} /></p>;
          case 'fields': return <dl key={i}>{b.fields.map((f, k) => <div key={k}><dt>{f.label}</dt><dd>{emphasis(f.text)}</dd></div>)}</dl>;
          case 'ul': return <ul key={i}>{b.items.map((it, k) => <li key={k}><Lead {...it} /></li>)}</ul>;
          case 'ol': return <ol key={i}>{b.items.map((it, k) => <li key={k}><Lead {...it} /></li>)}</ol>;
          case 'quote': return <blockquote key={i}>{b.lines.map((l, k) => <p key={k}>{emphasis(l)}</p>)}</blockquote>;
          case 'hr': return <hr key={i} />;
          case 'code': return <pre key={i} className="md-code">{b.text}</pre>;
          case 'table': return (
            <div key={i} className="md-table-wrap"><table className="md-table">
              <thead><tr>{b.rows[0].map((c, k) => <th key={k}>{emphasis(c)}</th>)}</tr></thead>
              <tbody>{b.rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, j) => <td key={j}>{emphasis(c)}</td>)}</tr>)}</tbody>
            </table></div>
          );
        }
      })}
    </div>
  );
}

const TOOLS: { kind: FormatKind; label: React.ReactNode; title: string }[] = [
  { kind: 'bold', label: <b>B</b>, title: 'Bold (Ctrl+B)' },
  { kind: 'italic', label: <i>I</i>, title: 'Italic (Ctrl+I)' },
  { kind: 'heading', label: 'Heading', title: 'Make these lines headings' },
  { kind: 'list', label: '• List', title: 'Make these lines a bulleted list' },
];

/** The text box for a description or notes, with a few formatting buttons. */
export function CodexTextEdit({ value, onChange, rows, label }: { value: string; onChange: (v: string) => void; rows: number; label: string }) {
  const ta = useRef<HTMLTextAreaElement>(null);
  const format = (kind: FormatKind) => {
    const el = ta.current;
    if (!el) return;
    const r = formatEdit(el.value, el.selectionStart, el.selectionEnd, kind);
    el.focus();
    el.setSelectionRange(r.from, r.to);
    // insertText keeps the browser's undo (Ctrl+Z) working.
    if (!document.execCommand('insertText', false, r.insert)) { el.setRangeText(r.insert, r.from, r.to, 'end'); onChange(el.value); }
    requestAnimationFrame(() => el.setSelectionRange(r.selStart, r.selEnd));
  };
  return (
    <div className="codex-edit">
      <div className="codex-edit-tools">
        {TOOLS.map((t) => <button key={t.kind} type="button" className="btn tiny" title={t.title} onMouseDown={(e) => e.preventDefault()} onClick={() => format(t.kind)}>{t.label}</button>)}
      </div>
      <textarea ref={ta} className="input" aria-label={label} rows={rows} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
          const kind = e.key.toLowerCase() === 'b' ? 'bold' : e.key.toLowerCase() === 'i' ? 'italic' : null;
          if (kind) { e.preventDefault(); format(kind); }
        }} />
    </div>
  );
}
