import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_ROLE, editingInstructions, povInstruction } from '../context.js';
import { changesFromReply } from '../changes.js';

const scene = (id) => ({ id, title: '', summary: 'Plan', codexIds: [], beats: [], blocks: [{ id: `b${id}`, type: 'text', text: '' }] });
const novel = { title: 'T', pov: { type: 'first person', character: 'Fang' }, tense: 'present tense', codex: [],
  acts: [{ id: 'a', title: '', chapters: [{ id: 'c1', title: '', scenes: [scene('s1')] }, { id: 'c2', title: '', scenes: [scene('s2')] }] }] };
const changes = (reply) => { let k = 0; return changesFromReply(novel, reply, { threadId: 't', messageId: 'm', newId: () => `i${++k}` }); };

test('chats: the first-person rule is about the book, and the assistant is told it is not the narrator', () => {
  const chat = povInstruction(novel, null, { chat: true });
  assert.match(chat, /its prose is written in first person .*narrated by Fang/);
  assert.match(chat, /not to your own replies/);
  assert.doesNotMatch(chat, /^Point of view: this novel/);
  assert.match(povInstruction(novel, null), /^Point of view: this novel is written in first person/); // writing tasks as before
  assert.equal(povInstruction({ ...novel, povReminder: false }, null, { chat: true }), '');
  assert.match(CHAT_ROLE, /not a character in the story and not its narrator/);
});

test('planning goes into the book: the instructions say so, and an empty scene can be filled without "Working on"', () => {
  const text = editingInstructions(novel, null);
  assert.match(text, /Planning counts as a change/);
  assert.match(text, /words="0"/);
  const [fill] = changes('<revision scene="2.1">### Beat: Fang is late.\n\n### Beat: Trish waits.</revision>');
  assert.deepEqual([fill.kind, fill.sceneId], ['revision', 's2']);
});

test('several new chapters or scenes at one spot remember their order', () => {
  const [a, b, c] = changes('<newChapter after="2" title="Three">### Beat: x</newChapter><newChapter after="2" title="Four">### Beat: y</newChapter><newChapter after="1" title="Other">### Beat: z</newChapter>');
  assert.deepEqual([a.afterNew, b.afterNew, c.afterNew], [[], [a.newId], []]);
  assert.ok(a.newId !== b.newId && a.afterChapterId === 'c2');
  const [s, t] = changes('<newScene chapter="1" after="1.1">one</newScene><newScene chapter="1" after="1.1">two</newScene>');
  assert.deepEqual([s.afterNew, t.afterNew], [[], [s.newId]]);
});
