// Moving scenes, and the parts inside them, to another place in the story. A part is a stretch of text that
// belongs to one beat (or to none), or a beat that has no text yet. A choice or [IF] block that runs across
// several parts keeps them together, so a move never cuts one in half. The ⑂ Map follows the order by itself.

import { condNamesFlag, fmtCond, storyGraph } from './branching.js';
import { sceneRegions } from './folds.js';

const textOf = (s) => s.blocks.filter((b) => b.type === 'text');

/**
 * The movable parts of a scene, in story order: { id, blocks, beatIds, tied }. `tied` names the choices and events
 * that hold several stretches of text together. A beat without text sits after the beat before it in the list.
 */
export function sceneParts(scene) {
  const blocks = textOf(scene).filter((b) => b.text.trim() || b.beatId);
  const index = new Map(blocks.map((b, i) => [b.id, i]));
  const joins = []; // [first, last, name]
  for (const r of sceneRegions(scene)) {
    if (r.kind === 'option') continue;
    const at = r.ranges.map((x) => index.get(x.blockId)).filter((i) => i !== undefined);
    const a = Math.min(...at), b = Math.max(...at);
    if (b > a) joins.push([a, b, r.kind === 'choice' ? `choice ${r.choice.no || r.choice.title}` : `[IF ${r.event.cond.raw}]`]);
  }
  const parts = [];
  for (let i = 0; i < blocks.length;) {
    let end = i;
    const tied = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const j of joins) if (j[0] <= end && j[1] >= i && !tied.includes(j[2])) { tied.push(j[2]); end = Math.max(end, j[1]); grew = true; }
    }
    const own = blocks.slice(i, end + 1);
    parts.push({ id: own[0].id, blocks: own, beatIds: [...new Set(own.map((b) => b.beatId).filter(Boolean))], tied });
    i = end + 1;
  }
  const beats = scene.beats || [];
  beats.forEach((b, i) => {
    if (parts.some((p) => p.beatIds.includes(b.id))) return;
    const prev = beats[i - 1]?.id;
    const at = prev ? parts.findIndex((p) => p.beatIds.includes(prev)) + 1 : 0;
    parts.splice(at, 0, { id: `beat:${b.id}`, blocks: [], beatIds: [b.id], tied: [] });
  });
  return parts;
}

/** Write parts back to a scene: the text in this order, and the beats in the order their text appears. */
function setParts(scene, parts, beats, newId) {
  const blocks = [];
  for (const b of parts.flatMap((p) => p.blocks)) {
    const prev = blocks.at(-1);
    if (prev && (prev.beatId || '') === (b.beatId || '')) prev.text = [prev.text.trimEnd(), b.text.trimStart()].filter(Boolean).join('\n\n');
    else blocks.push(b);
  }
  scene.blocks = blocks.length ? blocks : [{ id: newId(), type: 'text', text: '' }];
  const order = [...new Set(parts.flatMap((p) => p.beatIds))];
  scene.beats = order.map((id) => beats.find((b) => b.id === id)).filter(Boolean);
}

const chaptersOf = (novel) => novel.acts.flatMap((a) => a.chapters);
const findScene = (novel, id) => {
  for (const chapter of chaptersOf(novel)) {
    const i = chapter.scenes.findIndex((s) => s.id === id);
    if (i >= 0) return { chapter, i, scene: chapter.scenes[i] };
  }
  return null;
};

/** Put a scene before another one of a chapter (or last, with beforeId = null). Returns whether anything moved. */
export function moveScene(novel, sceneId, chapterId, beforeId) {
  const from = findScene(novel, sceneId);
  const to = chaptersOf(novel).find((c) => c.id === chapterId);
  if (!from || !to || beforeId === sceneId) return false;
  if (from.chapter === to && (to.scenes[from.i + 1]?.id ?? null) === beforeId) return false;
  if (beforeId && !to.scenes.some((s) => s.id === beforeId)) return false;
  from.chapter.scenes.splice(from.i, 1);
  to.scenes.splice(beforeId ? to.scenes.findIndex((s) => s.id === beforeId) : to.scenes.length, 0, from.scene);
  return true;
}

/** One place up (-1) or down (1); at the edge of a chapter it goes on to the next one. */
export function stepScene(novel, sceneId, dir) {
  const at = findScene(novel, sceneId);
  if (!at) return false;
  const { chapter, i } = at;
  const j = i + dir;
  if (j >= 0 && j < chapter.scenes.length) return moveScene(novel, sceneId, chapter.id, dir < 0 ? chapter.scenes[j].id : chapter.scenes[j + 1]?.id ?? null);
  const list = chaptersOf(novel);
  const next = list[list.indexOf(chapter) + dir];
  return next ? moveScene(novel, sceneId, next.id, dir < 0 ? null : next.scenes[0]?.id ?? null) : false;
}

/** Put a part of a scene before another part, in the same scene or a different one (last with beforeId = null). */
export function movePart(novel, sceneId, partId, toSceneId, beforeId, newId) {
  const from = findScene(novel, sceneId)?.scene, to = findScene(novel, toSceneId)?.scene;
  if (!from || !to || beforeId === partId) return false;
  const parts = sceneParts(from);
  const i = parts.findIndex((p) => p.id === partId);
  if (i < 0) return false;
  if (from === to) {
    if ((parts[i + 1]?.id ?? null) === beforeId) return false;
    const [p] = parts.splice(i, 1);
    const j = beforeId ? parts.findIndex((x) => x.id === beforeId) : parts.length;
    if (j < 0) return false;
    parts.splice(j, 0, p);
    setParts(from, parts, from.beats || [], newId);
    return true;
  }
  const target = sceneParts(to);
  const j = beforeId ? target.findIndex((x) => x.id === beforeId) : target.length;
  if (j < 0) return false;
  const [p] = parts.splice(i, 1);
  const moving = (from.beats || []).filter((b) => p.beatIds.includes(b.id)).map((b) => {
    // The beat has more text that stays behind: both scenes get their own beat.
    if (!parts.some((x) => x.beatIds.includes(b.id))) return b;
    const copy = { ...structuredClone(b), id: newId() };
    for (const t of p.blocks) if (t.beatId === b.id) t.beatId = copy.id;
    p.beatIds = p.beatIds.map((x) => (x === b.id ? copy.id : x));
    return copy;
  });
  target.splice(j, 0, p);
  setParts(from, parts, from.beats || [], newId);
  setParts(to, target, [...(to.beats || []), ...moving], newId);
  return true;
}

/** One place up or down inside the scene. */
export function stepPart(novel, sceneId, partId, dir, newId) {
  const scene = findScene(novel, sceneId)?.scene;
  const parts = scene ? sceneParts(scene) : [];
  const i = parts.findIndex((p) => p.id === partId), j = i + dir;
  if (i < 0 || j < 0 || j >= parts.length) return false;
  return movePart(novel, sceneId, partId, sceneId, dir < 0 ? parts[j].id : parts[j + 1]?.id ?? null, newId);
}

// ---------- what a new order means for the choices ----------

const nameChoice = (c) => `choice ${c.no || c.title || '(unnamed)'}`;

/** Conditions that look back at something that only happens later: [key, message]. */
export function tooEarly(graph) {
  const lanes = [graph.trunk, ...graph.routes.map((r) => r.nodes)];
  const place = new Map();
  lanes.forEach((nodes, lane) => nodes.forEach((n, i) => place.set(n, { lane, i })));
  const before = (a, aLine, b, bLine) => {
    const x = place.get(a), y = place.get(b);
    if (x.lane !== y.lane) return x.lane === 0;
    return x.i < y.i || (x.i === y.i && aLine < bLine);
  };
  const all = lanes.flat();
  const out = new Map();
  const check = (node, line, cond, what) => {
    for (const p of cond.parts) {
      let makers = [];
      if (p.kind === 'chose') makers = all.flatMap((n) => n.choices.filter((c) => c.no === p.choice).map((c) => ({ n, line: c.line, name: nameChoice(c) })));
      else if (p.kind === 'flag') {
        for (const n of all) {
          for (const s of n.sets) if (!s.unset && condNamesFlag(p.flag, s.flag)) makers.push({ n, line: s.line, name: `[SET: ${s.flag}]` });
          for (const e of n.events) if (e.sets.some((f) => condNamesFlag(p.flag, f))) makers.push({ n, line: e.line, name: `[IF ${e.cond.raw}]` });
          for (const c of n.choices) if (c.options.some((o) => o.sets.some((f) => condNamesFlag(p.flag, f)))) makers.push({ n, line: c.line, name: nameChoice(c) });
        }
      }
      if (!makers.length || makers.some((m) => before(m.n, m.line, node, line))) continue;
      out.set(`${node.scene.id}|${what}|${p.text}`, `${what} in “${node.scene.title || node.chapter.title || 'a scene'}” now comes before ${makers[0].name}, which decides it.`);
    }
  };
  for (const n of all) {
    for (const e of n.events) check(n, e.line, e.cond, `[IF ${fmtCond(e.cond)}]`);
    for (const c of n.choices) for (const o of c.options) if (o.gate) check(n, c.line, o.gate, `Answer ${c.no}${o.key}`);
  }
  return out;
}

/** What each choice and [IF] contains, to notice when a move changes it (one that is never closed swallows more). */
function contents(graph) {
  const out = new Map();
  const add = (name, value) => { const k = `${name}\n${JSON.stringify(value)}`; out.set(k, { name, n: (out.get(k)?.n || 0) + 1 }); };
  for (const n of [...graph.trunk, ...graph.routes.flatMap((r) => r.nodes)]) {
    for (const e of n.events) add(`[IF ${fmtCond(e.cond)}]`, [e.lines, e.elseLines, e.choices.map((i) => n.choices[i].no)]);
    for (const c of n.choices) add(nameChoice(c), [c.title, c.prompt, c.options.map((o) => [o.key, o.text, o.result, o.response]), c.gameOvers.map((g) => g.lines)]);
  }
  return out;
}

const numbers = (graph) => {
  const out = new Map();
  const nos = graph.trunk.flatMap((n) => n.choices).map((c) => c.no).filter((x) => /^\d+$/.test(x)).map(Number);
  nos.forEach((x, i) => { if (i && x < nos[i - 1]) out.set(`${nos[i - 1]}>${x}`, `Choice ${nos[i - 1]} now comes before choice ${x}. The numbers are only names, so nothing breaks.`); });
  return out;
};

/** What a new order newly gets wrong (`problems`) or is just worth knowing (`notes`), compared with the old one. */
export function orderReport(before, after) {
  const a = storyGraph(before), b = storyGraph(after);
  const fresh = (f) => { const old = f(a); return [...f(b)].filter(([k]) => !old.has(k)).map(([, m]) => m); };
  const old = contents(a);
  const changed = [...contents(b)].filter(([k, v]) => (old.get(k)?.n || 0) < v.n).map(([, v]) => v.name);
  return {
    problems: [...new Set([...fresh(tooEarly), ...changed.map((n) => `${n[0].toUpperCase()}${n.slice(1)} would cover different text than before. Close it first with [CONTINUE] or [END IF].`)])],
    notes: fresh(numbers),
  };
}
