// Script writing helpers for Write mode: speaker / tag suggestions (the autocomplete) and how each line of a
// text block is coloured (choices, options, results, responses, [IF] events, speaker lines, stage directions).

import type { CodexEntry, Novel, Scene } from './types';
import type { Region } from './folds';
import { hasBranching, lineLocations, parseLines, sceneLines, storyGraph, toneColor } from './branching';

/** "FANG:" / "FANG (V.O.):" at the start of a line. */
export const SPEAKER = /^([A-Z][A-Z0-9 .'’()-]{0,40}?):(?:\s|$)/;
const OPTION = /^[A-Z]\)\s/;

const allLines = (n: Novel) => n.acts.flatMap((a) => a.chapters.flatMap((c) => c.scenes.flatMap((s) => s.blocks.filter((b) => b.type === 'text').flatMap((b) => b.text.split('\n')))));

/** What the Script names field suggests when it is empty: the first name in capitals. */
export const defaultScriptName = (e: CodexEntry) => (e.name.trim().split(/\s+/)[0] || '').toUpperCase();

const byCount = (counts: Map<string, number>) => [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);

/** Speaker tags, most used first: the ones in the text, then the characters' script names from the Codex. */
export function speakerNames(n: Novel): string[] {
  const counts = new Map<string, number>();
  for (const raw of allLines(n)) {
    const l = raw.trim();
    if (OPTION.test(l)) continue;
    const m = l.match(SPEAKER);
    if (m) counts.set(m[1].trim(), (counts.get(m[1].trim()) || 0) + 1);
  }
  for (const e of n.codex.filter((x) => x.type === 'character')) {
    const names = e.scriptNames?.length ? e.scriptNames : [defaultScriptName(e)];
    for (const s of names) if (s && !counts.has(s)) counts.set(s, 0);
  }
  return byCount(counts);
}

/** Bracket tags for "[" at the start of a line, most used first; [CHOICE] gets the next free number. */
export function tagSuggestions(n: Novel): string[] {
  const counts = new Map<string, number>();
  const known: [RegExp, string][] = [
    [/^\[CHOICE\b/i, 'CHOICE'], [/^\[RESULT\b/i, '[RESULT: '], [/^\[CONTINUE\]/i, '[CONTINUE]'], [/^\[IF\b/i, '[IF '],
    [/^\[ELSE\]/i, '[ELSE]'], [/^\[END IF\]/i, '[END IF]'], [/^\[SET:/i, '[SET: '], [/^\[UNSET:/i, '[UNSET: '],
    [/^\[GAME OVER\b/i, '[GAME OVER - '], [/^\[RETURN TO TITLE\]/i, '[RETURN TO TITLE]'], [/^\[BRANCH:/i, '[BRANCH: '],
  ];
  let maxChoice = 0;
  for (const raw of allLines(n)) {
    const l = raw.trim();
    if (!l.startsWith('[')) continue;
    const c = l.match(/^\[CHOICE\s+(\d+)/i);
    if (c) maxChoice = Math.max(maxChoice, Number(c[1]));
    const k = known.find(([re]) => re.test(l));
    // Anything else in brackets that names a kind of line: [CG: …], [SFX: …], [SCREEN: …], [BEAT]
    const key = k ? k[1] : l.match(/^\[([A-Z][A-Z .]{0,20}?)(:|\])/)?.[0].replace(/:$/, ': ');
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const [, key] of known) if (!counts.has(key)) counts.set(key, 0);
  for (const key of ['[CG: ', '[SFX: ']) if (!counts.has(key)) counts.set(key, 0);
  return byCount(counts).map((k) => (k === 'CHOICE' ? `[CHOICE ${maxChoice + 1} — ` : k));
}

/** Option tones for "(" after "A) ", most used first. */
export function toneSuggestions(n: Novel): string[] {
  const counts = new Map<string, number>();
  if (hasBranching(n)) {
    const g = storyGraph(n);
    for (const node of [...g.trunk, ...g.routes.flatMap((r) => r.nodes)]) for (const c of node.choices) for (const o of c.options) if (o.tone) counts.set(o.tone, (counts.get(o.tone) || 0) + 1);
  }
  for (const t of ['CUTE', 'CRUEL', 'HONEST', 'STUPID']) if (!counts.has(t)) counts.set(t, 0);
  return byCount(counts).map((t) => `(${t}) `);
}

/** Meters, flags and routes for Tab inside [RESULT: …], [IF …], [SET: …]. */
export function wordSuggestions(n: Novel, head: string): string[] {
  if (!hasBranching(n)) return [];
  const g = storyGraph(n);
  const flags = g.flags.map((f) => f.name);
  const meters = g.meters;
  if (/^(SET|UNSET|FLAG|CLEAR)\b/i.test(head)) return flags;
  if (/^(ELSE\s+)?IF\b/i.test(head)) return [...flags, ...meters.map((m) => `${m} >= `), 'NOT ', 'CHOSE '];
  return [...meters.map((m) => `${m} +1`), 'SET: ', ...flags, ...g.routes.map((r) => `→ ${r.name}`), 'see below'];
}

// ---------- colouring the lines of a text block ----------

export type LineLook = {
  kind: string; color?: string; badge?: string;
  /** Nesting: [IF] events and choices this line sits in, outermost first (each draws a bar on the left). */
  bars: string[];
  /** Header or closing line of a part that can fold: the part's key (its badge folds it). */
  fold?: string;
};

const IF_COLOR = '#b07a2a';
const CHOICE_COLOR = '#7c6fd6';

/** How each raw line of each text block in the scene looks: blockId -> one entry per line of block.text. */
export function sceneLooks(scene: Scene, novel: Novel, regions: Region[] = []): Map<string, LineLook[]> {
  const blocks = scene.blocks.filter((b) => b.type === 'text');
  const out = new Map<string, LineLook[]>();
  for (const b of blocks) out.set(b.id, b.text.split('\n').map(() => ({ kind: '', bars: [] })));
  const lines = sceneLines(scene);
  const locs = lineLocations(scene);
  // parsed line index -> the raw line it came from
  const starts = new Map(blocks.map((b) => {
    const s: number[] = [];
    let at = 0;
    for (const raw of b.text.split('\n')) { s.push(at); at += raw.length + 1; }
    return [b.id, s];
  }));
  const lookOf = (i: number): LineLook | undefined => {
    const loc = locs[i];
    if (!loc) return;
    const s = starts.get(loc.blockId)!;
    let k = 0;
    while (k + 1 < s.length && s[k + 1] <= loc.start) k++;
    return out.get(loc.blockId)?.[k];
  };
  // Everything that isn't a choice or event: speaker lines and stage directions.
  lines.forEach((l, i) => {
    const look = lookOf(i);
    if (!look) return;
    if (SPEAKER.test(l) && !OPTION.test(l)) look.kind = 'speaker';
    else if (l.startsWith('[')) look.kind = 'stage';
  });
  if (!hasBranching(novel)) return out;

  const p = parseLines(lines);
  for (const ev of p.events) {
    for (let i = ev.line + 1; i < ev.endLine && i < lines.length; i++) lookOf(i)?.bars.push(IF_COLOR);
    const head = lookOf(ev.line);
    if (head) { head.kind = 'if-head'; head.badge = '⚑'; head.color = IF_COLOR; }
    const els = ev.else >= 0 ? lookOf(ev.else) : undefined;
    if (els) { els.kind = 'if-else'; els.color = IF_COLOR; }
  }
  for (const m of p.markers) {
    const look = lookOf(m.line);
    if (!look) continue;
    if (m.kind === 'endif') { look.kind = 'if-end'; look.badge = '⚑'; look.color = IF_COLOR; look.bars.pop(); }
    else if (m.kind === 'set' || m.kind === 'effect') { look.kind = 'mark'; look.color = IF_COLOR; }
  }
  for (const c of p.choices) {
    let opt: (typeof c.options)[number] | undefined;
    for (let i = c.line; i < c.line + c.lineCount && i < lines.length; i++) {
      const look = lookOf(i);
      if (!look) continue;
      const l = lines[i];
      if (i === c.line) { look.kind = 'ch-head'; look.badge = '⑂'; look.color = CHOICE_COLOR; continue; }
      const om = l.match(/^([A-Z])\)\s/);
      if (om) opt = c.options.find((o) => o.key === om[1]) || opt;
      // The bar takes the option's own colour, so it is clear which answer a line belongs to.
      look.bars.push(opt && !/^\[(CONTINUE|END CHOICE)\b/i.test(l) ? toneColor(opt.tone || '') : CHOICE_COLOR);
      if (om) { look.kind = 'ch-opt'; look.badge = om[1]; look.color = toneColor(opt?.tone || ''); continue; }
      if (/^\[RESULT\b/i.test(l)) { look.kind = 'ch-result'; look.color = toneColor(opt?.tone || ''); continue; }
      if (/^\[(GAME OVER|BRANCH:|RETURN TO TITLE)/i.test(l) || (opt?.gameOver && opt.gameOver.lines.includes(l) && !opt.response.includes(l))) { look.kind = 'ch-over'; continue; }
      if (/^\[(CONTINUE|END CHOICE)\b/i.test(l)) { look.kind = 'ch-cont'; look.badge = '↩'; look.color = CHOICE_COLOR; continue; }
      if (opt) { look.kind = `ch-resp${look.kind === 'speaker' ? ' speaker' : ''}`; look.color = toneColor(opt.tone || ''); }
      else look.kind = 'ch-prompt';
    }
  }
  for (const r of regions) {
    const head = lookOf(r.line), end = r.kind === 'option' ? undefined : lookOf(r.endLine - 1);
    if (head) head.fold = r.key;
    if (end && (end.kind === 'if-end' || end.kind === 'ch-cont')) end.fold = r.key;
  }
  // Blank lines inside a choice or event keep its bars (and an option's colour), so sections read as one piece.
  for (const looksOf of out.values()) {
    looksOf.forEach((look, i) => {
      if (look.kind || look.bars.length) return;
      const prev = looksOf.slice(0, i).reverse().find((l) => l.kind || l.bars.length);
      const next = looksOf.slice(i + 1).find((l) => l.kind || l.bars.length);
      if (!prev || !next) return;
      let k = 0;
      while (k < prev.bars.length && k < next.bars.length && prev.bars[k] === next.bars[k]) k++;
      look.bars = prev.bars.slice(0, k);
      if (/^ch-(opt|result|resp)/.test(prev.kind) && /^ch-(result|resp)/.test(next.kind) && prev.color === next.color) { look.kind = 'ch-resp'; look.color = next.color; }
    });
  }
  return out;
}
