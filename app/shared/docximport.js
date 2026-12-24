// Reading a Word file (.docx) back into a chapter: the counterpart of docx.js. The file's scenes are found by the
// "* * *" lines (or scene titles), matched to the chapter's scenes, and merged line by line, so text stays with its
// beat and lines that only Word touched (curly quotes, spacing) don't count as changes.

import { chapterName } from './docx.js';
import { sceneLines, storyGraph } from './branching.js';
import { tooEarly } from './reorder.js';

// ---------- ZIP ----------

async function inflate(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** The named files of a ZIP as text (missing ones are left out). */
async function unzip(bytes, names) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('This is not a Word .docx file. In Word or LibreOffice use Save As and pick .docx.');
  const out = {};
  let p = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + n));
    if (names.includes(name)) {
      const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
      const data = bytes.subarray(start, start + size);
      out[name] = new TextDecoder().decode(method === 8 ? await inflate(data) : data);
    }
    p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

// ---------- the document's paragraphs ----------

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : NAMED[n] ?? m));
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\sw:${name}="([^"]*)"`)); return m ? plain(m[1]) : undefined; };
const isOn = (tag) => !/^(0|false|off|none)$/.test(attr(tag, 'val') ?? '1');

/** Style id → its name in lower case ("heading 1"), whatever language the ids are in. */
function styleNames(xml = '') {
  const out = {};
  for (const [, tag, body] of xml.matchAll(/(<w:style\s[^>]*>)(.*?)<\/w:style>/gs)) out[attr(tag, 'styleId')] = (attr(body.match(/<w:name\s[^>]*>/)?.[0] || '', 'val') || '').toLowerCase();
  return out;
}

/** Word can turn a typed "A) …" into an automatic list, where the letter is no longer text: work it out again. */
function listLabels(xml = '') {
  const levels = {}, nums = {}, counts = {};
  for (const [, tag, body] of xml.matchAll(/(<w:abstractNum\s[^>]*>)(.*?)<\/w:abstractNum>/gs)) {
    const one = levels[attr(tag, 'abstractNumId')] = {};
    for (const [, lvl, x] of body.matchAll(/(<w:lvl\s[^>]*>)(.*?)<\/w:lvl>/gs)) {
      const val = (n) => attr(x.match(new RegExp(`<w:${n}\\s[^>]*>`))?.[0] || '', 'val');
      one[attr(lvl, 'ilvl')] = { start: Number(val('start') ?? 1), format: val('numFmt') || 'decimal', text: val('lvlText') || '' };
    }
  }
  for (const [, tag, body] of xml.matchAll(/(<w:num\s[^>]*>)(.*?)<\/w:num>/gs)) {
    nums[attr(tag, 'numId')] = { abstract: attr(body.match(/<w:abstractNumId\s[^>]*>/)?.[0] || '', 'val'), start: attr(body.match(/<w:startOverride\s[^>]*>/)?.[0] || '', 'val') };
  }
  return (numId, level) => {
    const num = nums[numId], l = num && levels[num.abstract]?.[level];
    if (!l || l.format === 'none') return '';
    if (l.format === 'bullet') return '- ';
    const key = `${num.start === undefined ? `a${num.abstract}` : `n${numId}`}:${level}`;
    const n = counts[key] = (counts[key] ?? Number(num.start ?? l.start) - 1) + 1;
    const letter = String.fromCharCode(65 + ((n - 1) % 26));
    const shown = l.format === 'upperLetter' ? letter : l.format === 'lowerLetter' ? letter.toLowerCase() : String(n);
    return `${l.text.replace(/%\d/g, shown)} `;
  };
}

const LEAD = /^(?:[A-Z]\)|[A-Z][A-Z0-9 .'’()-]{0,40}?:)\s*$/;

/** One line's runs as text, with **bold** and *italic* written the way the app does. */
function lineText(runs) {
  const segs = [];
  for (const r of runs) {
    const prev = segs.at(-1);
    if (!r.t) continue;
    // A formatted space in between doesn't matter; joining it avoids "*a* *b*".
    if (prev && ((prev.b === r.b && prev.i === r.i) || !r.t.trim())) prev.t += r.t; else segs.push({ ...r });
  }
  const all = segs.map((s) => s.t).join('');
  if (segs[0]?.b && LEAD.test(segs[0].t.trimStart())) segs[0].b = false; // a speaker or answer letter: the export's own bold
  if (/^\s*\[/.test(all) && segs.every((s) => s.b === segs[0].b && s.i === segs[0].i)) return all.trim();
  return segs.map((s) => {
    const mark = s.b ? '**' : s.i ? '*' : '';
    const [, a, mid, z] = s.t.match(/^(\s*)(.*?)(\s*)$/s);
    return mark && mid ? `${a}${mark}${mid}${mark}${z}` : s.t;
  }).join('').trim();
}

/** The paragraphs of a .docx: [{ style, text }]. Tracked changes read as accepted; comments are left out. */
export async function readDocx(bytes) {
  const files = await unzip(bytes, ['word/document.xml', 'word/styles.xml', 'word/numbering.xml']);
  const xml = files['word/document.xml'];
  if (!xml) throw new Error('This file has no Word document in it. In Word or LibreOffice use Save As and pick .docx.');
  const styles = styleNames(files['word/styles.xml']), label = listLabels(files['word/numbering.xml']);
  const out = [], stack = [];
  let p = null, run = null, inText = false, skip = 0, joined = null;
  const add = (t) => { if (p) p.lines.at(-1).push({ t, b: !!run?.b, i: !!run?.i }); };
  for (const m of xml.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const [tag, close, name, , self, text] = m;
    if (text !== undefined) { if (inText && !skip) add(plain(text)); continue; }
    if (name === 'mc:Fallback' || name === 'w:moveFrom' || name === 'w:del') {
      if (name === 'w:del' && self) { if (p && !run) p.markDeleted = true; } else if (!self) skip += close ? -1 : 1;
      continue;
    }
    if (skip) continue;
    if (name === 'w:p') {
      if (self) continue;
      if (!close) { stack.push(p); p = joined && !stack.at(-1) ? joined : { style: '', lines: [[]] }; joined = null; run = null; continue; }
      const done = p;
      p = stack.pop();
      if (done.markDeleted) { done.markDeleted = false; joined = done; continue; }
      const style = styles[done.style] ?? done.style.toLowerCase();
      done.lines.map(lineText).forEach((t, i) => { if (t) out.push({ style, text: i || !done.num ? t : label(...done.num) + t }); });
      continue;
    }
    if (!p) continue;
    if (name === 'w:pStyle') p.style = attr(tag, 'val') || '';
    else if (name === 'w:ilvl') p.level = attr(tag, 'val');
    else if (name === 'w:numId') p.num = attr(tag, 'val') === '0' ? null : [attr(tag, 'val'), p.level || '0'];
    else if (name === 'w:r') run = close || self ? null : { b: false, i: false };
    else if (name === 'w:b' && run) run.b = isOn(tag);
    else if (name === 'w:i' && run) run.i = isOn(tag);
    else if (name === 'w:t') inText = !close && !self;
    else if (name === 'w:tab' && run && !close) add(' ');
    else if (name === 'w:noBreakHyphen') add('-');
    else if ((name === 'w:br' || name === 'w:cr') && !/^(page|column)$/.test(attr(tag, 'type') || '')) p.lines.push([]);
  }
  return out;
}

const BREAK = /^(?:[*#⁂~•—–-]\s*){1,5}$/;

/** The chapters in a file: [{ name, parts: [{ title, lines }] }], a part being a scene. */
export function docChapters(paragraphs) {
  const level = paragraphs.some((p) => p.style === 'heading 2') ? 'heading 2' : 'heading 1';
  const chapters = [];
  let ch = { name: '', parts: [] }, part = null, title = '';
  const open = (name) => { ch = { name, parts: [] }; chapters.push(ch); part = null; };
  chapters.push(ch);
  for (const { style, text } of paragraphs) {
    if (style === 'title') { title ||= text; continue; }
    if (style === 'subtitle') continue;
    if (style === level) { open(text); continue; }
    if (style === 'heading 1') { open(''); continue; }
    if (style === 'heading 3') { part = { title: text, lines: [] }; ch.parts.push(part); continue; }
    if (style === 'scene break' || BREAK.test(text)) { part = null; continue; }
    if (!part) { part = { title: '', lines: [] }; ch.parts.push(part); }
    part.lines.push(text);
  }
  for (const c of chapters) c.parts = c.parts.filter((x) => x.lines.length);
  const found = chapters.filter((c) => c.parts.length);
  for (const c of found) c.name ||= title;
  return found;
}

// ---------- comparing ----------

const straight = (s) => s.replace(/[‘’‚‛]/g, "'").replace(/[“”„]/g, '"');
/** What a line says, without what Word changes by itself: quote style, "…", dashes, spacing. */
const key = (s) => straight(s).replace(/…/g, '...').replace(/\s*(?:--|—|–)\s*/g, '—').replace(/(?<!\w)__(?=\S)([^_]+)__(?!\w)/g, '**$1**').replace(/(?<!\w)_(?=\S)([^_]+)_(?!\w)/g, '*$1*').replace(/\s+/g, ' ').trim();
const wordsOf = (s) => new Set(straight(s).toLowerCase().match(/[\p{L}\p{N}']+/gu) || []);
const likeness = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return (2 * n) / (a.size + b.size);
};

/** For each new line the old line it comes from (or -1), in order. */
function align(oldLines, newLines) {
  const ok = oldLines.map(key), nk = newLines.map(key), ow = oldLines.map(wordsOf), nw = newLines.map(wordsOf);
  const n = ok.length, m = nk.length;
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const score = (i, j) => { if (ok[i] === nk[j]) return 2; const s = likeness(ow[i], nw[j]); return s > 0.45 ? s : -1; };
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const s = score(i, j);
    dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], s > 0 ? s + dp[i + 1][j + 1] : 0);
  }
  const from = Array(m).fill(-1);
  for (let i = 0, j = 0; i < n && j < m;) {
    const s = score(i, j);
    if (s > 0 && dp[i][j] === s + dp[i + 1][j + 1]) { from[j++] = i++; } else if (dp[i][j] === dp[i + 1][j]) i++; else j++;
  }
  return { from, same: (j) => from[j] >= 0 && ok[from[j]] === nk[j] };
}

/** Does this chapter write quotes straight? Then Word's curly ones are turned back. */
function usesStraight(chapter) {
  const t = chapter.scenes.flatMap(sceneLines).join('\n');
  return (t.match(/['"]/g) || []).length >= (t.match(/[‘’“”]/g) || []).length;
}

/**
 * A scene's text blocks with the file's lines. Lines that say the same stay exactly as they were; new and rewritten
 * ones go to the beat of the lines around them. Returns { blocks, changed, added, removed }.
 */
function mergeLines(scene, lines, newId) {
  const blocks = scene.blocks.filter((b) => b.type === 'text');
  const old = [];
  blocks.forEach((b, block) => {
    let gap = '';
    for (const raw of b.text.split('\n')) {
      if (raw.trim()) { old.push({ block, text: raw.trim(), gap }); gap = '\n'; } else if (gap) gap = '\n\n';
    }
  });
  const { from, same } = align(old.map((o) => o.text), lines);
  const gaps = old.map((o) => o.gap).filter(Boolean);
  const usual = gaps.filter((g) => g === '\n').length > gaps.length / 2 ? '\n' : '\n\n';

  // Where each old block ends in the new lines: between the last line known to be before the edge and the first after it.
  const owner = Array(lines.length).fill(0);
  let edge = 0;
  for (let b = 1; b < blocks.length; b++) {
    const start = old.findIndex((o) => o.block >= b);
    if (start < 0) break;
    let lo = edge, hi = lines.length, a = -1, z = old.length;
    from.forEach((o, j) => { if (o >= 0 && o < start) { lo = Math.max(lo, j + 1); a = Math.max(a, o); } });
    for (let j = lines.length - 1; j >= 0; j--) if (from[j] >= start) { hi = j; z = from[j]; }
    edge = Math.max(lo, Math.min(hi, lo + Math.round(((hi - lo) * (start - a - 1)) / Math.max(1, z - a - 1))));
    for (let j = edge; j < lines.length; j++) owner[j] = b;
  }

  const texts = blocks.map(() => '');
  let changed = 0, added = 0;
  lines.forEach((line, j) => {
    const o = from[j], keep = same(j);
    if (o < 0) added++; else if (!keep) changed++;
    const gap = o > 0 && from[j - 1] === o - 1 && old[o].gap ? old[o].gap : usual;
    const b = owner[j];
    texts[b] += (texts[b] ? gap : '') + (keep ? old[o].text : line);
  });
  const removed = old.length - from.filter((o) => o >= 0).length;
  const out = blocks.map((b, i) => ({ ...b, text: texts[i] })).filter((b) => b.text);
  return { blocks: out.length ? out : [{ id: newId(), type: 'text', text: lines.join('\n\n') }], changed, added, removed };
}

// ---------- the import ----------

/** Which chapter of the book a chapter of the file is: by its name, else the one with the most similar words. */
export function guessChapter(novel, docChapter) {
  const chapters = novel.acts.flatMap((a) => a.chapters);
  const name = key(docChapter.name).toLowerCase();
  const byName = chapters.filter((c) => key(chapterName(novel, c)).toLowerCase() === name);
  if (byName.length === 1) return byName[0].id;
  const w = wordsOf(docChapter.parts.flatMap((p) => p.lines).join(' '));
  const scored = (byName.length ? byName : chapters).map((c) => [likeness(w, wordsOf(c.scenes.flatMap(sceneLines).join(' '))), c.id]).sort((a, b) => b[0] - a[0]);
  return scored[0]?.[1] || '';
}

/** The scene each part of the file belongs to ('' = a new scene), in the chapter's order. */
export function guessScenes(chapter, parts) {
  const scenes = chapter.scenes.filter((s) => sceneLines(s).length);
  const titled = parts.map((p) => (p.title ? scenes.filter((s) => key(s.title) === key(p.title)) : []));
  if (parts.every((p, i) => titled[i].length === 1) && new Set(titled.map((t) => t[0].id)).size === parts.length) return titled.map((t) => t[0].id);
  if (parts.length === scenes.length) return scenes.map((s) => s.id);
  const pw = parts.map((p) => wordsOf(p.lines.join(' '))), sw = scenes.map((s) => wordsOf(sceneLines(s).join(' ')));
  const dp = Array.from({ length: parts.length + 1 }, () => Array(scenes.length + 1).fill(0));
  const score = (i, j) => (titled[i].includes(scenes[j]) ? 2 : likeness(pw[i], sw[j]));
  for (let i = parts.length - 1; i >= 0; i--) for (let j = scenes.length - 1; j >= 0; j--) dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], score(i, j) + dp[i + 1][j + 1]);
  const out = parts.map(() => '');
  for (let i = 0, j = 0; i < parts.length && j < scenes.length;) {
    if (dp[i][j] === score(i, j) + dp[i + 1][j + 1] && score(i, j) > 0.1) out[i++] = scenes[j++].id;
    else if (dp[i][j] === dp[i + 1][j]) i++; else j++;
  }
  return out;
}

/**
 * Put the file's parts into a chapter (changes `novel`). targets[i] is a scene id, '' for a new scene or 'skip'.
 * Scenes that no part goes to are left alone. Returns what happened to each part.
 */
export function applyImport(novel, chapterId, parts, targets, newId) {
  const chapter = novel.acts.flatMap((a) => a.chapters).find((c) => c.id === chapterId);
  const plainQuotes = usesStraight(chapter);
  let last = null;
  return parts.map((part, i) => {
    if (targets[i] === 'skip') return { kind: 'skip' };
    const lines = part.lines.map((l) => (plainQuotes ? straight(l) : l));
    let scene = chapter.scenes.find((s) => s.id === targets[i]);
    if (!scene) {
      scene = { id: newId(), title: part.title, summary: '', includeInAI: true, pov: null, labels: [], codexIds: [], blocks: [{ id: newId(), type: 'text', text: lines.join('\n\n') }], beats: [] };
      chapter.scenes.splice(last ? chapter.scenes.indexOf(last) + 1 : 0, 0, scene);
      last = scene;
      return { kind: 'new', sceneId: scene.id, before: '', after: lines.join('\n\n'), changed: 0, added: lines.length, removed: 0 };
    }
    last = scene;
    const before = sceneLines(scene).join('\n\n');
    const { blocks, ...counts } = mergeLines(scene, lines, newId);
    const renamed = part.title && key(part.title) !== key(scene.title) ? part.title : undefined;
    if (renamed) scene.title = renamed;
    if (counts.changed || counts.added || counts.removed) scene.blocks = blocks;
    return { kind: counts.changed || counts.added || counts.removed || renamed ? 'changed' : 'same', sceneId: scene.id, renamed, before, after: sceneLines(scene).join('\n\n'), ...counts };
  });
}

/** What the import would newly break in the choices, compared with the book as it is. */
export function importProblems(before, after) {
  const look = (novel) => {
    const g = storyGraph(novel), out = new Map(tooEarly(g));
    const names = new Set();
    for (const n of [...g.trunk, ...g.routes.flatMap((r) => r.nodes)]) {
      const where = `“${n.scene.title || n.chapter.title || 'a scene'}”`;
      for (const c of n.choices) {
        const name = `Choice ${c.no || c.title || '(unnamed)'}`;
        names.add(`${name} in ${where}`);
        if (!c.options.length) out.set(`${n.scene.id}|${name}|empty`, `${name} in ${where} has no answers. They have to start with A), B)…`);
        if (c.missingContinue) out.set(`${n.scene.id}|${name}|continue`, `${name} in ${where} has no [CONTINUE] line after its last answer.`);
      }
      for (const e of n.events) if (!e.closed) out.set(`${n.scene.id}|${e.cond.raw}|open`, `[IF ${e.cond.raw}] in ${where} has no [END IF].`);
    }
    for (const f of g.flags) if (f.checkedBy.length && !f.setBy.length) out.set(`flag|${f.name}`, `Nothing sets ${f.name} any more, but an [IF] still checks it.`);
    return { out, names };
  };
  const a = look(before), b = look(after);
  return [...[...a.names].filter((n) => !b.names.has(n)).map((n) => `${n} is no longer there.`), ...[...b.out].filter(([k]) => !a.out.has(k)).map(([, m]) => m)];
}
