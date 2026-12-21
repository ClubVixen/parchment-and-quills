import test from 'node:test';
import assert from 'node:assert/strict';
import { carryFolds, outerFolds, replacePiece, sceneRegions, splitPieces } from '../../shared/folds.js';

const TEXT = `Before.

[IF KNOWS THE NAME — drop]
FANG: Vera.

[CHOICE 2 — FIRST MOVE]
A) (CUTE) Smile.
[RESULT: ATTACH +1]
VERA: Oh.

B) (CRUEL) Laugh.
[CONTINUE]
After the choice.
[END IF]

[IF NOT KNOWS THE NAME]
FANG: Hm.
[END IF]

The end.`;
const scene = (text) => ({ blocks: [{ id: 'b', type: 'text', text }] });
const keys = (rs) => rs.map((r) => r.kind);
const join = (block, pieces) => pieces.filter((p) => p.type === 'text').map((p) => p.value);

test('regions cover events, choices and options', () => {
  const rs = sceneRegions(scene(TEXT));
  assert.deepEqual(keys(rs), ['event', 'choice', 'option', 'option', 'event']);
  const cut = (r) => TEXT.slice(r.ranges[0].start, r.ranges[0].end);
  assert.match(cut(rs[0]), /^\[IF KNOWS[\s\S]*\[END IF\]$/);
  assert.match(cut(rs[1]), /^\[CHOICE 2[\s\S]*\[CONTINUE\]$/);
  assert.equal(cut(rs[2]), 'A) (CUTE) Smile.\n[RESULT: ATTACH +1]\nVERA: Oh.');
  assert.equal(cut(rs[3]), 'B) (CRUEL) Laugh.');
});

test('folded parts split the text; an edit lands between them', () => {
  const s = scene(TEXT), rs = sceneRegions(s);
  const pieces = splitPieces(s.blocks[0], outerFolds(rs, (r) => r.kind === 'event'));
  assert.deepEqual(join(s, pieces), ['Before.', '', 'The end.']);
  assert.equal(pieces[2].gap, true);
  const r = replacePiece(TEXT, pieces[2], 'Between.');
  assert.ok(r.text.includes('[END IF]\n\nBetween.\n\n[IF NOT'));
  assert.equal(r.text.slice(r.at, r.at + 8), 'Between.');
  assert.equal(replacePiece(TEXT, pieces[2], '').text, TEXT);
  // Unchanged values give the same text back; Enter at the end of a piece is kept.
  for (const p of pieces.filter((x) => x.type === 'text')) assert.equal(replacePiece(TEXT, p, p.value).text.replace(/\n+/g, '\n'), TEXT.replace(/\n+/g, '\n'));
  const enter = replacePiece(TEXT, pieces[0], 'Before.\n').text;
  assert.equal(splitPieces({ id: 'b', text: enter }, outerFolds(sceneRegions(scene(enter)), (x) => x.kind === 'event'))[0].value, 'Before.\n');
});

test('folds survive edits, and never swallow the caret', () => {
  const folded = (r, o) => !!o[r.key];
  const rs = sceneRegions(scene(TEXT));
  const over = { [rs[2].key]: true };
  // Renaming the choice keeps option A folded.
  const renamed = TEXT.replace('FIRST MOVE', 'FIRST MOVES');
  const rs2 = sceneRegions(scene(renamed));
  assert.equal(carryFolds(over, rs, rs2, { blockId: 'b', before: TEXT, after: renamed, caret: renamed.indexOf('MOVES') + 5 }, folded)[rs2[2].key], true);
  // An [IF] whose [END IF] goes missing would swallow what follows: it opens instead.
  const t = '[IF X]\nOne.\n[END IF]\n\nTyping here';
  const a = sceneRegions(scene(t)), t2 = '[IF X]\nOne.\n\nTyping here!';
  assert.equal(carryFolds({ [a[0].key]: true }, a, sceneRegions(scene(t2)), { blockId: 'b', before: t, after: t2, caret: t2.length }, folded)[a[0].key], false);
});

test('a part running across beats folds in both blocks', () => {
  const s = { blocks: [{ id: 'a', type: 'text', text: 'Hi.\n\n[IF X]\nOne.' }, { id: 'b', type: 'text', text: 'Two.\n[END IF]\n\nBye.' }] };
  const f = outerFolds(sceneRegions(s), () => true);
  assert.deepEqual(join(s, splitPieces(s.blocks[0], f)), ['Hi.', '']);
  assert.deepEqual(join(s, splitPieces(s.blocks[1], f)), ['', 'Bye.']);
  assert.equal(splitPieces(s.blocks[1], f)[1].first, false);
});
