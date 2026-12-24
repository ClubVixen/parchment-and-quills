import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { bookDocx, chapterDocx, zip } from '../../shared/docx.js';
import { applyImport, docChapters, guessChapter, guessScenes, importProblems, readDocx } from '../../shared/docximport.js';
import { choiceMarkup, parseLines } from '../../shared/branching.js';

const scene = (id, blocks) => ({ id, title: id, summary: '', blocks: blocks.map(([beatId, text], i) => ({ id: `${id}${i}`, type: 'text', text, beatId })), beats: blocks.map(([b]) => ({ id: b, text: b })) });
const book = () => ({
  title: 'Book', author: '', language: 'General English', codex: [], acts: [{ id: 'a', title: '', chapters: [
    { id: 'c1', title: 'One', scenes: [
      scene('S1', [['b1', "FANG: It's *very* cold.\nShe waits.\n\nThe door opens."], ['b2', 'NASER: Hello there, you.\n\nHe sits down slowly.']]),
      scene('S2', [['b3', '[CHOICE 1 — X]\nA) (SLY) Go.\n[RESULT: SET: KEY]\nB) Stay.\n[CONTINUE]\n\n[IF KEY]\nYes.\n[END IF]']])] },
    { id: 'c2', title: 'Two', scenes: [scene('S3', [['b4', 'The end of it all.']])] }] }],
});
let k = 0;
const id = () => `new${k++}`;
const chapters = async (b) => docChapters(await readDocx(b));
const para = (text, style = '', rpr = '') => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}</w:pPr><w:r>${rpr}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const file = (body, more = []) => zip([{ name: 'word/document.xml', data: `<w:document><w:body>${body}</w:body></w:document>` }, ...more]);
const texts = async (body, more) => (await readDocx(file(body, more))).map((p) => p.text);

test('an exported file comes back without a single change', async () => {
  for (const opts of [{}, { sceneTitles: true }]) {
    const n = book(), list = await chapters(bookDocx(n, opts));
    assert.deepEqual(list.map((c) => guessChapter(n, c)), ['c1', 'c2']);
    for (const [i, c] of n.acts[0].chapters.entries()) {
      const r = applyImport(n, c.id, list[i].parts, guessScenes(c, list[i].parts), id);
      assert.ok(r.every((x) => x.kind === 'same'));
    }
    assert.deepEqual(n, book());
  }
});

test('edits land in the right beat; curly quotes alone are not a change', async () => {
  const n = book();
  const [c] = await chapters(file(para('One', 'Title')
    + '<w:p><w:r><w:t xml:space="preserve">FANG: It’s </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>very</w:t></w:r><w:r><w:t xml:space="preserve"> cold.</w:t></w:r></w:p>'
    + para('She doesn’t wait.') + para('The door opens.') + para('NASER: Hello there, you two.') + para('A new line.') + para('He sits down slowly.')));
  const r = applyImport(n, guessChapter(n, c), c.parts, ['S1'], id);
  assert.deepEqual(n.acts[0].chapters[0].scenes[0].blocks.map((b) => [b.beatId, b.text]), [
    ['b1', "FANG: It's *very* cold.\n\nShe doesn't wait.\n\nThe door opens."], ['b2', 'NASER: Hello there, you two.\n\nA new line.\n\nHe sits down slowly.']]);
  assert.equal(r[0].kind, 'changed');
  assert.deepEqual(n.acts[0].chapters[0].scenes[1], book().acts[0].chapters[0].scenes[1]);
});

test('a scene added in the file goes in its place, and a missing one is kept', async () => {
  const n = book(), c = n.acts[0].chapters[0];
  const parts = [{ title: '', lines: ["FANG: It's *very* cold.", 'She waits.', 'The door opens.', 'NASER: Hello there, you.', 'He sits down slowly.'] }, { title: '', lines: ['Unrelated words entirely.'] }, { title: '', lines: ['[CHOICE 1 — X]', 'A) (SLY) Go.', '[RESULT: SET: KEY]', 'B) Stay.', '[CONTINUE]', '[IF KEY]', 'Yes.', '[END IF]'] }];
  const targets = guessScenes(c, parts);
  assert.deepEqual(targets, ['S1', '', 'S2']);
  assert.deepEqual(applyImport(n, 'c1', parts, targets, id).map((r) => r.kind), ['same', 'new', 'same']);
  assert.deepEqual(c.scenes.map((s) => s.title), ['S1', '', 'S2']);
  assert.deepEqual(guessScenes(book().acts[0].chapters[0], [parts[2]]), ['S2']);
});

test('what Word does to a file: compression, tracked changes, lists, line breaks', async () => {
  const body = para('Kept', '', '<w:rPr><w:b w:val="0"/></w:rPr>');
  assert.deepEqual(await texts(body), ['Kept']);
  assert.deepEqual(await texts('<w:p><w:r><w:t>a</w:t></w:r><w:del><w:r><w:delText>b</w:delText></w:r></w:del><w:ins><w:r><w:t>c</w:t></w:r></w:ins></w:p>'), ['ac']);
  assert.deepEqual(await texts('<w:p><w:pPr><w:rPr><w:del w:id="1"/></w:rPr></w:pPr><w:r><w:t>one </w:t></w:r></w:p>' + para('two') + para('three')), ['one two', 'three']);
  assert.deepEqual(await texts('<w:p><w:r><w:t>one</w:t><w:br/><w:t>two</w:t></w:r></w:p>'), ['one', 'two']);
  const item = (t) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const numbering = { name: 'word/numbering.xml', data: '<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>' };
  assert.deepEqual(await texts(item('Go.') + item('Stay.'), [numbering]), ['A) Go.', 'B) Stay.']);
  // Word compresses its files; make one like that from a stored one.
  const data = new TextEncoder().encode(`<w:document><w:body>${body}</w:body></w:document>`), packed = deflateRawSync(data);
  const z = zip([{ name: 'word/document.xml', data: new Uint8Array(packed) }]), v = new DataView(z.buffer);
  v.setUint16(v.getUint32(z.length - 6, true) + 10, 8, true);
  assert.deepEqual((await readDocx(z)).map((p) => p.text), ['Kept']);
  await assert.rejects(readDocx(new Uint8Array(40)), /not a Word/);
});

test('warns about choices the file breaks', async () => {
  const n = book(), after = book();
  applyImport(after, 'c1', [{ title: '', lines: ['[IF KEY]', 'Yes.'] }], ['S2'], id);
  assert.deepEqual(importProblems(n, after).sort(), ['Choice 1 in “S2” is no longer there.', 'Nothing sets KEY any more, but an [IF] still checks it.', '[IF KEY] in “S2” has no [END IF].']);
  assert.deepEqual(importProblems(n, book()), []);
});

test('a result written after the response counts, and stays there when the choice is edited', () => {
  const lines = ['[CHOICE 1 — X]', 'A) Go.', 'FANG: Mine.', '[RESULT: RISK +2. Flag: KEY.]', 'B) Stay.', '[RESULT: RISK -1]', 'FANG: Fine.', '[CONTINUE]'];
  const [c] = parseLines(lines).choices;
  assert.deepEqual(c.options.map((o) => [o.effects[0].delta, o.sets, o.response]), [[2, ['KEY'], ['FANG: Mine.']], [-1, [], ['FANG: Fine.']]]);
  assert.deepEqual(choiceMarkup({ ...c, options: c.options.map((o) => ({ ...o, gate: '' })) }).split('\n').filter(Boolean), lines);
});
