import test from 'node:test';
import assert from 'node:assert/strict';
import { movePart, moveScene, orderReport, sceneParts, stepPart, stepScene } from '../../shared/reorder.js';
import { storyGraph } from '../../shared/branching.js';

let k = 0;
const newId = () => `new${++k}`;
const scene = (id, blocks, beats = []) => ({ id, title: id, summary: '', blocks: blocks.map(([bid, text, beatId]) => ({ id: bid, type: 'text', text, ...(beatId ? { beatId } : {}) })), beats: beats.map((b) => ({ id: b, text: b })) });
const SETS = '[CHOICE 1 — JUDGE]\nA) Stay.\n[RESULT: SET: KNOWS THE NAME]\nFANG: Fine.\nB) Go.\n[CONTINUE]';
const book = () => ({ acts: [
  { id: 'a1', title: 'Prologue', chapters: [
    { id: 'c1', title: 'One', scenes: [scene('s1', [['b1', SETS]]), scene('s2', [['b2', '[IF KNOWS THE NAME]\nVERA: Oh.\n[END IF]']]), scene('s3', [['b3', '[CHOICE 2 — X]\nA) Yes.\nB) No.\n[CONTINUE]']]), scene('s4', [['b4', 'Titles.']])] },
    { id: 'c2', title: 'Two', scenes: [scene('s5', [['x1', 'One.', 'p'], ['x2', 'Two.', 'q'], ['x3', 'Three.']], ['p', 'empty', 'q'])] },
  ] },
] });
const order = (n) => n.acts.flatMap((a) => a.chapters.map((c) => c.scenes.map((s) => s.id).join(' ')));
const after = (fn) => { const n = book(); fn(n); return n; };

test('scenes move within and between chapters, and the map follows', () => {
  const n = after((x) => moveScene(x, 's4', 'c1', 's2'));
  assert.deepEqual(order(n), ['s1 s4 s2 s3', 's5']);
  assert.deepEqual(storyGraph(n).trunk.map((t) => t.scene.id), ['s1', 's4', 's2', 's3', 's5']);
  assert.deepEqual(orderReport(book(), n), { problems: [], notes: [] });
  assert.deepEqual(order(after((x) => stepScene(x, 's4', 1))), ['s1 s2 s3', 's4 s5']);
  assert.deepEqual(order(after((x) => stepScene(x, 's5', -1))), ['s1 s2 s3 s4 s5', '']);
  assert.deepEqual(order(after((x) => stepScene(x, 's2', 1))), ['s1 s3 s2 s4', 's5']);
  assert.equal(stepScene(book(), 's1', -1), false);
  assert.equal(moveScene(book(), 's2', 'c1', 's3'), false);
});

test('an IF moved before the choice that sets its flag is reported', () => {
  const r = orderReport(book(), after((x) => moveScene(x, 's2', 'c1', 's1')));
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /KNOWS THE NAME.*before choice 1/);
  const swapped = orderReport(book(), after((x) => moveScene(x, 's3', 'c1', 's1')));
  assert.deepEqual([swapped.problems.length, swapped.notes.length], [0, 1]);
});

test('a beat moves with its text, and beats follow the order of the text', () => {
  const n = after((x) => stepPart(x, 's5', 'x2', -1, newId));
  const s = n.acts[0].chapters[1].scenes[0];
  assert.deepEqual(sceneParts(s).map((p) => p.id), ['x1', 'x2', 'beat:empty', 'x3']);
  stepPart(n, 's5', 'x2', -1, newId);
  assert.deepEqual(s.blocks.map((b) => b.text), ['Two.', 'One.', 'Three.']);
  assert.deepEqual(s.beats.map((b) => b.id), ['q', 'p', 'empty']);
});

test('a part moves to another scene with its beat', () => {
  const n = after((x) => movePart(x, 's5', 'x1', 's4', 'b4', newId));
  const [s4, s5] = [n.acts[0].chapters[0].scenes[3], n.acts[0].chapters[1].scenes[0]];
  assert.deepEqual([s4.blocks.map((b) => b.text), s4.beats.map((b) => b.id)], [['One.', 'Titles.'], ['p']]);
  assert.deepEqual([s5.blocks.map((b) => b.text), s5.beats.map((b) => b.id)], [['Two.', 'Three.'], ['empty', 'q']]);
  movePart(n, 's4', 'x1', 's5', null, newId);
  movePart(n, 's4', 'b4', 's5', null, newId);
  assert.equal(s4.blocks.length, 1);
  assert.equal(s4.blocks[0].text, '');
});

test('a choice that runs across beats stays in one piece', () => {
  const s = scene('t', [['t1', 'Before.', 'p'], ['t2', '[CHOICE 1 — X]\nA) Yes.\nOh.', 'q'], ['t3', 'B) No.\n[CONTINUE]', 'r'], ['t4', 'After.']], ['p', 'q', 'r']);
  assert.deepEqual(sceneParts(s).map((p) => p.blocks.length), [1, 2, 1]);
  const n = { acts: [{ id: 'a', title: '', chapters: [{ id: 'c', title: '', scenes: [s] }] }] };
  const old = structuredClone(n);
  stepPart(n, 't', 't2', -1, newId);
  assert.deepEqual(s.blocks.map((b) => b.id), ['t2', 't3', 't1', 't4']);
  assert.deepEqual(orderReport(old, n).problems, []);
});

test('text pulled into an [IF] that is never closed is reported', () => {
  const n = { acts: [{ id: 'a', title: '', chapters: [{ id: 'c', title: '', scenes: [scene('t', [['t1', 'Before.', 'p'], ['t2', '[IF BRAVE]\nGo.', 'q']], ['p', 'q'])] }] }] };
  const old = structuredClone(n);
  stepPart(n, 't', 't1', 1, newId);
  assert.match(orderReport(old, n).problems[0], /IF BRAVE.*END IF/);
});
