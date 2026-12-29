import test from 'node:test';
import assert from 'node:assert/strict';
import { codexBlocks, formatEdit, plainText } from '../../shared/codextext.js';

const kinds = (t) => codexBlocks(t).map((b) => b.kind).join(' ');

test('headings: Markdown, a bold line, an ALL-CAPS line', () => {
  assert.deepEqual(codexBlocks('# One\n**Two**\nTHREE FOUR\nplain'), [
    { kind: 'h', level: 1, text: 'One' }, { kind: 'h', level: 2, text: 'Two' }, { kind: 'h', level: 3, text: 'THREE FOUR' }, { kind: 'p', text: 'plain' }]);
  assert.equal(kinds('**Bold** start of a sentence.'), 'p');
});

test('an age at the start of a line is not a numbered list; counting from 1 is', () => {
  assert.deepEqual(codexBlocks('16. Small for her species.'), [{ kind: 'p', text: '16. Small for her species.' }]);
  assert.deepEqual(codexBlocks('1. a\n\n2. b\n5. c').map((b) => b.kind), ['ol', 'p']);
});

test('labels and records', () => {
  assert.deepEqual(codexBlocks('Ability: the Thousand Eyes'), [{ kind: 'p', label: 'Ability', text: 'the Thousand Eyes' }]);
  assert.deepEqual(codexBlocks('Element: Ice; Weak against: Fire')[0].fields, [{ label: 'Element', text: 'Ice' }, { label: 'Weak against', text: 'Fire' }]);
  assert.deepEqual(codexBlocks('- Channel: her eyes')[0].items, [{ label: 'Channel', text: 'her eyes' }]);
  assert.equal(codexBlocks('She waited for the long night to finally end: nothing.')[0].label, undefined);
});

test('no words are lost', () => {
  const t = '# A\ntext one\ntext two\n\n- x: y\n> q\n| a | b |\n|---|---|\n| c | d |\nTerm: Z; Meaning: W; and more\n```\ncode\n```';
  const words = JSON.stringify(codexBlocks(t));
  for (const w of ['A', 'text one', 'text two', 'x', 'y', 'q', 'a', 'd', 'Z', 'W; and more', 'code']) assert.ok(words.includes(w), w);
  assert.deepEqual(codexBlocks(''), []);
  assert.deepEqual(codexBlocks(undefined), []);
});

test('preview text drops the marks only', () => {
  assert.equal(plainText('## Pitch\n**Bold** and *soft* 2 * 3'), 'Pitch\nBold and soft 2 * 3');
});

test('formatting buttons switch on and off', () => {
  const run = (t, s, e, k) => { const r = formatEdit(t, s, e, k); const text = t.slice(0, r.from) + r.insert + t.slice(r.to); return { text, sel: text.slice(r.selStart, r.selEnd), r }; };
  for (const k of ['bold', 'italic']) {
    const a = run('one two three', 4, 8, k);
    assert.equal(a.sel, 'two');
    assert.equal(run(a.text, a.r.selStart, a.r.selEnd, k).text, 'one two three');
  }
  assert.equal(run('a **b** c', 4, 5, 'italic').text, 'a ***b*** c');
  assert.equal(run('a ***b*** c', 5, 6, 'bold').text, 'a *b* c');
  assert.equal(run('a\nb\nc', 0, 3, 'list').text, '- a\n- b\nc');
  assert.equal(run('- a\n- b\nc', 0, 7, 'list').text, 'a\nb\nc');
  assert.equal(run('a\nb', 0, 2, 'heading').text, '## a\nb');
  assert.equal(run('', 0, 0, 'list').text, '- ');
});
