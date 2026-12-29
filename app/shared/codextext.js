// How a codex entry (or its notes) is laid out for reading. Only the look: the stored text never changes.
// Understands simple Markdown plus the habits of story notes: a bold or ALL-CAPS line as a heading,
// "Label: text" lines, and "Term: X; Meaning: Y" records.

const LABEL = /^([A-Z][^.:;!?*`"“”\n]{0,40}):\s+(?=\S)/;

/** "Label: text" → { label, text }, or null when the start is not a short label. */
export function splitLabel(line) {
  const m = line.match(LABEL);
  return m && m[1].trim().split(/\s+/).length <= 5 ? { label: m[1], text: line.slice(m[0].length) } : null;
}

/** "Term: X; Meaning: Y" → its fields, or null when the line is not such a record. */
function record(line) {
  const fields = line.split(/;\s+(?=[A-Z][^.:;!?*`"“”]{0,40}:\s)/).map(splitLabel);
  return fields.length > 1 && fields.every(Boolean) ? fields : null;
}

const isCaps = (l) => l.length <= 60 && /[A-Z]{3}/.test(l) && !/[a-z.!?;]/.test(l);
const NUM = /^(\d+)[.)]\s+(.*)$/;
const isTable = (l) => /^\|.*\|$/.test(l);

/**
 * Blocks: { kind: 'h', level, text } | { kind: 'p', label?, text } | { kind: 'fields', fields }
 * | { kind: 'ul' | 'ol', items: { label?, text }[] } | { kind: 'quote', lines } | { kind: 'hr' }
 * | { kind: 'table', rows } | { kind: 'code', text }
 */
export function codexBlocks(text) {
  const raw = (text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const labelled = (t) => splitLabel(t) || { text: t };
  for (let i = 0; i < raw.length; i++) {
    const l = raw[i].trim();
    const last = out[out.length - 1];
    const joined = i > 0 && !!raw[i - 1].trim(); // directly under the previous line
    if (!l) continue;
    let m;
    if (l.startsWith('```')) {
      const body = [];
      while (++i < raw.length && !raw[i].trim().startsWith('```')) body.push(raw[i]);
      out.push({ kind: 'code', text: body.join('\n') });
    } else if (isTable(l)) {
      const cells = l.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
      if (joined && last?.kind === 'table') { if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) last.rows.push(cells); }
      else out.push({ kind: 'table', rows: [cells] });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(l)) out.push({ kind: 'hr' });
    else if ((m = l.match(/^(#{1,6})\s+(.*)$/))) out.push({ kind: 'h', level: Math.min(m[1].length, 3), text: m[2] });
    else if ((m = l.match(/^\*\*([^*]+)\*\*:?$/)) && m[1].length <= 90) out.push({ kind: 'h', level: 2, text: m[1] });
    else if (isCaps(l)) out.push({ kind: 'h', level: 3, text: l });
    else if ((m = l.match(/^[-*+•]\s+(.*)$/))) {
      if (last?.kind === 'ul') last.items.push(labelled(m[1])); else out.push({ kind: 'ul', items: [labelled(m[1])] });
    } else if ((m = l.match(NUM)) && (Number(m[1]) === 1 || (last?.kind === 'ol' && Number(m[1]) === last.items.length + 1))) {
      // Only a list that counts from 1: "16. Triceratops, small for her species" is a sentence.
      if (Number(m[1]) === 1) out.push({ kind: 'ol', items: [labelled(m[2])] }); else last.items.push(labelled(m[2]));
    } else if (l.startsWith('>')) {
      const q = l.replace(/^>\s?/, '');
      if (joined && last?.kind === 'quote') last.lines.push(q); else out.push({ kind: 'quote', lines: [q] });
    } else {
      const fields = record(l);
      out.push(fields ? { kind: 'fields', fields } : { kind: 'p', ...labelled(l) });
    }
  }
  return out;
}

/** The text without its formatting marks, for short previews. */
export const plainText = (text) => (text || '')
  .replace(/^\s*(#{1,6}|[-*+•]|>)\s+/gm, '').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\s][^*\n]*)\*/g, '$1').replace(/`([^`\n]+)`/g, '$1');

/**
 * Apply a formatting button to the selection. Returns the piece of text to replace and what to select afterwards.
 * kind: 'bold' | 'italic' wrap (or unwrap) the selection; 'heading' | 'list' mark (or unmark) whole lines.
 */
export function formatEdit(text, start, end, kind) {
  if (kind === 'bold' || kind === 'italic') {
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    const mark = kind === 'bold' ? '**' : '*', k = mark.length;
    const sel = text.slice(start, end);
    // Count the stars around the selection: bold is 2, italic is 1, both is 3.
    const before = text.slice(0, start).match(/\*{0,3}$/)[0].length, after = text.slice(end).match(/^\*{0,3}/)[0].length;
    const stars = Math.min(before, after);
    if (sel && (kind === 'bold' ? stars >= 2 : stars % 2 === 1)) return { from: start - k, to: end + k, insert: sel, selStart: start - k, selEnd: end - k };
    return { from: start, to: end, insert: mark + sel + mark, selStart: start + k, selEnd: end + k };
  }
  const from = text.lastIndexOf('\n', start - 1) + 1;
  // A selection ending right after a line break doesn't include the next line.
  const stop = end > start && text[end - 1] === '\n' ? end - 1 : end;
  const nl = text.indexOf('\n', stop), to = nl < 0 ? text.length : nl;
  const mark = kind === 'heading' ? '## ' : '- ';
  const has = kind === 'heading' ? /^#{1,6}\s+/ : /^\s*[-*+•]\s+/;
  const lines = text.slice(from, to).split('\n');
  const full = lines.filter((l) => l.trim());
  const on = full.length > 0 && full.every((l) => has.test(l));
  const insert = lines.map((l) => (!l.trim() && lines.length > 1 ? l : on ? l.replace(has, '') : mark + l.replace(/^\s*(#{1,6}|[-*+•])\s+/, ''))).join('\n');
  const single = lines.length === 1;
  return { from, to, insert, selStart: single ? from + insert.length : from, selEnd: from + insert.length };
}
