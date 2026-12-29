import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, editingInstructions, withoutRepeats } from '../context.js';

const scene = (id, text) => ({ id, title: id, summary: '', codexIds: [], beats: [], blocks: [{ id: `b${id}`, type: 'text', text }] });
const entry = (id, name, description, more = {}) => ({ id, type: 'character', name, aliases: [], tags: [], description, ...more });
const novel = {
  title: 'T', language: 'English', pov: { type: 'third person' },
  acts: [{ id: 'a1', title: '', chapters: [{ id: 'c1', title: '', scenes: [scene('s1', 'ALPHA text'), scene('s2', 'BRAVO text')] }, { id: 'c2', title: '', scenes: [scene('s3', 'CHARLIE text with Mara')] }] }],
  codex: [entry('e1', 'Mara', 'Mara knows Tobin.'), entry('e2', 'Tobin', 'A fisherman.'), entry('e3', 'Sela', 'A judge.', { alwaysInclude: true })],
};
const prompt = { id: 'p', messages: [{ role: 'system', content: '<codex>{codex.context}</codex>\n{asXml(input("Additional Context"))}' }], inputs: [{ name: 'Additional Context', types: ['context'], mode: 'multiple' }] };
const build = (o) => buildMessages({ novel, settings: {}, prompt, prompts: [], task: { kind: 'chat', history: o.history || [], message: o.message || 'hi' }, context: o.context, target: o.target, codexMode: o.codexMode });
const all = (o) => `${build(o).messages.map((m) => m.content).join('\n')}\n${editingInstructions(novel, o.target)}`;
const times = (text, word) => text.split(word).length - 1;

test('a scene is sent once, however the picks overlap', () => {
  for (const context of [
    [{ type: 'scene', id: 's1' }, { type: 'chapter', id: 'c1' }],
    [{ type: 'chapter', id: 'c1' }, { type: 'manuscript' }, { type: 'act', id: 'a1' }],
    [{ type: 'scene', id: 's1' }, { type: 'scene', id: 's1' }, { type: 'scene', id: 's2' }],
  ]) {
    const text = all({ context });
    assert.equal(times(text, 'ALPHA'), 1);
    assert.equal(times(text, 'BRAVO'), 1);
  }
});

test('"Working on" text is not repeated in the picked context, the rest of the pick stays', () => {
  for (const target of [{ type: 'chapter', id: 'c1' }, { type: 'novel', id: '' }, { type: 'scene', id: 's1' }]) {
    const text = all({ context: [{ type: 'manuscript' }], target });
    for (const w of ['ALPHA', 'BRAVO', 'CHARLIE']) assert.equal(times(text, w), 1, `${target.type} ${w}`);
  }
  assert.deepEqual(withoutRepeats(novel, [{ type: 'chapter', id: 'c1' }, { type: 'outline' }], { type: 'chapter', id: 'c1' }).items, [{ type: 'outline' }]);
});

test('codex: a picked and mentioned entry is sent once; text that moved to "Working on" still counts as a mention', () => {
  const b = build({ context: [{ type: 'codex', id: 'e1' }, { type: 'codex', id: 'e1' }], message: 'Mara?' });
  assert.equal(times(b.messages[0].content, 'Mara knows Tobin.'), 1);
  assert.deepEqual(b.codex, ['Mara', 'Tobin', 'Sela']);
  assert.ok(build({ context: [{ type: 'chapter', id: 'c2' }], target: { type: 'chapter', id: 'c2' } }).codex.includes('Mara'));
});

test('codex "Only the ones I pick": picked and always-included, nothing by mention', () => {
  assert.deepEqual(build({ context: [{ type: 'codex', id: 'e1' }], message: 'Tobin?', codexMode: 'picked' }).codex, ['Mara', 'Sela']);
  assert.deepEqual(build({ context: [], message: 'Tobin and Mara', codexMode: 'picked' }).codex, ['Sela']);
});
