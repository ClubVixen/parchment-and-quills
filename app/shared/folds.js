// Folding for Write mode: which parts of a scene can be folded (events, choices, single options) and how a text
// block is cut into editable pieces around the folded parts. The text itself never changes: a fold only hides
// lines while writing, and an edit in a piece is put back between them.

import { lineLocations, parseLines, sceneLines } from './branching.js';

const OPTION = /^([A-Z])\)\s/;
const CONTINUE = /^\[(?:CONTINUE|END CHOICE)\b/i;

/**
 * Everything in the scene that can fold, in story order. `ranges` are the characters it covers, per text block (a
 * part can run across beats). `key` names it by its header line, so it stays the same while other text changes.
 */
export function sceneRegions(scene) {
  const lines = sceneLines(scene);
  const p = parseLines(lines);
  if (!p.choices.length && !p.events.length) return [];
  const locs = lineLocations(scene);
  const seen = new Map();
  const unique = (k) => { const n = seen.get(k) || 0; seen.set(k, n + 1); return n ? `${k}#${n}` : k; };
  const region = (kind, key, line, endLine, extra) => {
    const ranges = [];
    let words = 0;
    for (let i = line; i < endLine && i < locs.length; i++) {
      const { blockId, start, end } = locs[i];
      const last = ranges.at(-1);
      if (last?.blockId === blockId) last.end = end;
      else ranges.push({ blockId, start, end });
      words += lines[i].split(/\s+/).filter(Boolean).length;
    }
    return { kind, key, line, endLine: Math.min(endLine, locs.length), ranges, words, ...extra };
  };
  const out = [];
  p.events.forEach((event) => out.push(region('event', unique(`if|${lines[event.line]}`), event.line, event.endLine, { event, choices: event.choices.map((i) => p.choices[i]) })));
  for (const choice of p.choices) {
    const end = choice.line + choice.lineCount;
    const key = unique(`ch|${lines[choice.line]}`);
    out.push(region('choice', key, choice.line, end, { choice }));
    const starts = [];
    for (let i = choice.line + 1; i < end; i++) {
      const m = lines[i].match(OPTION);
      const option = m && choice.options.find((o) => o.key === m[1]);
      if (option && !starts.some((s) => s.option === option)) starts.push({ line: i, option });
    }
    const stop = CONTINUE.test(lines[end - 1]) ? end - 1 : end;
    starts.forEach((s, k) => out.push(region('option', `${key}|${s.option.key}`, s.line, starts[k + 1]?.line ?? stop, { choice, option: s.option, parent: key })));
  }
  return out.filter((r) => r.ranges.length).sort((a, b) => a.line - b.line || b.endLine - a.endLine);
}

/** The folded regions to show as bars: the outermost ones (whatever is inside a folded part is hidden with it). */
export function outerFolds(regions, isFolded) {
  const out = [];
  let end = -1;
  for (const r of regions) if (r.line >= end && isFolded(r)) { out.push(r); end = r.endLine; }
  return out;
}

/** Up to one empty line next to a fold belongs to the fold, not to the text you edit. */
const lead = (s) => s.match(/^\n{0,2}/)[0].length;
const trail = (s) => s.match(/\n{0,2}$/)[0].length;

/**
 * Cut a block's text into pieces: { type: 'text', key, from, to, at, value } and { type: 'fold', region, first }.
 * from..to is what an edit replaces (with the empty lines next to a fold); `value` is what the text field shows
 * and `at` where it starts. A gap between two folds is a text piece with gap = true.
 */
export function splitPieces(block, folds) {
  const text = block.text;
  const cuts = folds.flatMap((region) => region.ranges.map((r, i) => ({ ...r, region, first: i === 0 })).filter((r) => r.blockId === block.id)).sort((a, b) => a.start - b.start);
  if (!cuts.length) return [{ type: 'text', key: 'start', from: 0, to: text.length, at: 0, value: text, gap: false }];
  const out = [];
  const add = (from, to, prev, next) => {
    const raw = text.slice(from, to);
    const a = prev ? lead(raw) : 0;
    const b = next ? trail(raw.slice(a)) : 0;
    const value = raw.slice(a, raw.length - b);
    out.push({ type: 'text', key: prev ? `after:${prev.region.key}` : 'start', from, to, at: from + a, value, gap: !value.trim(), after: prev?.region, before: next?.region });
  };
  let at = 0, prev = null;
  for (const c of cuts) {
    add(at, c.start, prev, c);
    out.push({ type: 'fold', key: `fold:${c.region.key}`, region: c.region, first: c.first });
    at = c.end;
    prev = c;
  }
  add(at, text.length, prev, null);
  return out;
}

/** The block's text after a piece's field changed to `value`, and where the piece's text now starts. */
export function replacePiece(text, piece, value) {
  const before = piece.after && (value || piece.before) ? '\n\n' : '', after = piece.before && value ? '\n\n' : '';
  return { text: text.slice(0, piece.from) + before + value + after + text.slice(piece.to), at: piece.from + before.length };
}

/**
 * Carry fold settings (region key -> folded?) over an edit of one block. A region whose header moved or was
 * retyped keeps its setting. Any folded part the caret is now in opens, so typing never disappears into a fold.
 */
export function carryFolds(overrides, oldRegions, newRegions, edit, isFolded) {
  const { blockId, before, after, caret } = edit;
  let a = 0;
  while (a < before.length && a < after.length && before[a] === after[a]) a++;
  let b = 0;
  while (b < before.length - a && b < after.length - a && before[before.length - 1 - b] === after[after.length - 1 - b]) b++;
  const moved = (r) => {
    const { blockId: id, start } = r.ranges[0];
    if (id !== blockId || start <= a) return `${r.kind}|${id}|${start}`;
    return start >= before.length - b ? `${r.kind}|${id}|${start + after.length - before.length}` : '';
  };
  const at = new Map(newRegions.map((r) => [`${r.kind}|${r.ranges[0].blockId}|${r.ranges[0].start}`, r]));
  const out = { ...overrides };
  const kept = {};
  for (const r of oldRegions) {
    if (!(r.key in overrides)) continue;
    const now = at.get(moved(r));
    if (now) { delete out[r.key]; kept[now.key] = overrides[r.key]; }
  }
  Object.assign(out, kept);
  for (const r of newRegions) {
    if (r.ranges.some((x) => x.blockId === blockId && caret >= x.start && caret <= x.end) && isFolded(r, out)) out[r.key] = false;
  }
  return out;
}
