import test from 'node:test';
import assert from 'node:assert/strict';
import { bookDocx, chapterDocx, codexDocx, entryDocx, fileName, zipDocs } from '../../shared/docx.js';

/** Files of a stored (uncompressed) ZIP, read through its directory. */
function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset), out = {};
  const end = bytes.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  let p = v.getUint32(end + 16, true);
  for (let i = 0; i < v.getUint16(end + 10, true); i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const size = v.getUint32(p + 24, true), n = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true);
    out[new TextDecoder().decode(bytes.slice(p + 46, p + 46 + n))] = bytes.slice(at + 30 + n, at + 30 + n + size);
    p += 46 + n;
  }
  return out;
}
const body = (bytes) => new TextDecoder().decode(unzip(bytes)['word/document.xml']);
const paras = (bytes) => [...body(bytes).matchAll(/<w:p>(.*?)<\/w:p>/g)].map(([, p]) => [p.match(/pStyle w:val="(\w+)"/)?.[1] || '', [...p.matchAll(/<w:t [^>]*>([^<]*)/g)].map((m) => m[1]).join('')]);

const scene = (title, text) => ({ id: title, title, summary: '', blocks: [{ id: title, type: 'text', text }] });
const novel = {
  title: 'Tea & Biscuits: A Tale', author: 'M', language: 'General English', acts: [
    { id: 'a', title: '', chapters: [
      { id: 'c1', title: 'One', scenes: [scene('S1', 'She said *no* <twice>.\u0001\n\nFANG (V.O.): Fine.\n[CG: rain]'), scene('empty', ' '), scene('S2', '[CHOICE 1 — X]\nA) (SLY) Go.\n[RESULT: RISK +1]\nVERA: Oh.\nB) Stay.\n[CONTINUE]\nAfter.')] },
      { id: 'c2', title: '', scenes: [scene('S3', 'End.')] }] }],
  codex: [{ id: 'e', type: 'other', name: 'ATTACH / RISK', aliases: ['x'], tags: [], description: '# Rules\n- one\n- KNOWS_THE_NAME', research: 'secret' }],
};

test('a chapter keeps every word and gets its formatting', () => {
  const b = chapterDocx(novel, 'c1');
  assert.deepEqual(paras(b), [['Title', 'One'], ['Subtitle', 'Tea &amp; Biscuits: A Tale'], ['', 'She said no &lt;twice&gt;.'], ['', 'FANG (V.O.): Fine.'], ['StageDirection', '[CG: rain]'],
    ['SceneBreak', '* * *'], ['Choice', '[CHOICE 1 — X]'], ['Option', 'A) (SLY) Go.'], ['OptionResult', '[RESULT: RISK +1]'], ['Answer', 'VERA: Oh.'], ['Option', 'B) Stay.'], ['Choice', '[CONTINUE]'], ['', 'After.']]);
  assert.match(body(b), /<w:i\/><\/w:rPr><w:t xml:space="preserve">no</);
  assert.match(body(b), /<w:b\/><\/w:rPr><w:t xml:space="preserve">FANG \(V\.O\.\):</);
});

test('the whole book has its chapters as headings', () => {
  const p = paras(bookDocx(novel, { sceneTitles: true }));
  assert.deepEqual(p.filter(([s]) => /Title|Heading/.test(s)).map(([, t]) => t), ['Tea &amp; Biscuits: A Tale', 'One', 'S1', 'S2', 'Chapter 2', 'S3']);
});

test('codex entries, with private notes only when asked', () => {
  assert.deepEqual(paras(entryDocx(novel, novel.codex[0])), [['Title', 'ATTACH / RISK'], ['Details', 'Type: Other'], ['Details', 'Also called: x'], ['Heading2', 'Rules'], ['ListBullet', 'one'], ['ListBullet', 'KNOWS_THE_NAME']]);
  assert.ok(!body(codexDocx(novel)).includes('secret'));
  assert.ok(body(codexDocx(novel, { notes: true })).includes('secret'));
});

test('file names are valid and unique', () => {
  assert.equal(fileName('Tea & Biscuits: A Tale - One?'), 'Tea & Biscuits - A Tale - One');
  assert.equal(fileName('ATTACH / SUSPECT / RISK'), 'ATTACH - SUSPECT - RISK');
  assert.equal(fileName('...'), 'Untitled');
  assert.equal(fileName('con'), 'con_');
  const d = new Uint8Array([1]);
  assert.deepEqual(Object.keys(unzip(zipDocs([{ name: 'Élan', data: d }, { name: 'élan', data: d }]))), ['Élan.docx', 'élan (2).docx']);
});
