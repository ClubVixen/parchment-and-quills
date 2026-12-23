// Export to .docx (the open Office Open XML format: Word, LibreOffice Writer, Google Docs). Written by hand, so
// the app needs no extra package: a .docx is a ZIP of a few XML files. Used by the browser (Export window).

import { hasBranching, parseLines } from './branching.js';

// ---------- ZIP (stored, no compression) ----------

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const utf8 = new TextEncoder();

/** files: [{ name, data: string | Uint8Array }] */
export function zip(files) {
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [], central = [];
  let at = 0;
  const record = (sig, fields) => {
    const out = new DataView(new ArrayBuffer(4 + fields.reduce((n, f) => n + f[0], 0)));
    out.setUint32(0, sig, true);
    let p = 4;
    for (const [size, v] of fields) { if (size === 2) out.setUint16(p, v, true); else out.setUint32(p, v, true); p += size; }
    return new Uint8Array(out.buffer);
  };
  for (const f of files) {
    const name = utf8.encode(f.name), data = typeof f.data === 'string' ? utf8.encode(f.data) : f.data;
    // version, UTF-8 names, stored, time, date, crc, sizes, name length, extra length
    const shared = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, date], [4, crc32(data)], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    parts.push(record(0x04034b50, shared), name, data);
    central.push(record(0x02014b50, [[2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), name);
    at += 30 + name.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const all = [...parts, ...central, record(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let p = 0;
  for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}

// ---------- the document ----------

/** Text safe for XML: escaped, without the control characters and broken surrogates XML doesn't allow. */
const xml = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const run = (text, { b, i } = {}) => (text ? `<w:r>${b || i ? `<w:rPr>${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}</w:rPr>` : ''}<w:t xml:space="preserve">${xml(text)}</w:t></w:r>` : '');

const INLINE = /\*\*(?=\S)([^*]+)\*\*|(?<!\w)__(?=\S)([^_]+)__(?!\w)|\*(?=\S)([^*]+)\*|(?<!\w)_(?=\S)([^_]+)_(?!\w)/g;
/** **bold** and *italic* become real formatting. */
function runs(text, look = {}) {
  let out = '', last = 0;
  for (const m of text.matchAll(INLINE)) {
    const strong = m[1] ?? m[2];
    out += run(text.slice(last, m.index), look) + run(strong ?? m[3] ?? m[4], strong ? { ...look, b: true } : { ...look, i: true });
    last = m.index + m[0].length;
  }
  return out + run(text.slice(last), look);
}

/** A paragraph: { style, text, lead (bold start), newPage } */
const paragraph = (p) => `<w:p><w:pPr>${p.style ? `<w:pStyle w:val="${p.style}"/>` : ''}${p.newPage ? '<w:pageBreakBefore/>' : ''}</w:pPr>${p.lead ? run(p.lead, { b: true }) : ''}${runs(p.text)}</w:p>`;

const BUILT_IN = /^(Title|Subtitle|Heading\d|ListBullet|Footer)$/;
const style = (id, name, { based = 'Normal', next = 'Normal', ppr = '', rpr = '' } = {}) =>
  `<w:style w:type="paragraph"${BUILT_IN.test(id) ? '' : ' w:customStyle="1"'} w:styleId="${id}"><w:name w:val="${name}"/>${based ? `<w:basedOn w:val="${based}"/>` : ''}<w:next w:val="${next}"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
const size = (pt) => `<w:sz w:val="${pt * 2}"/><w:szCs w:val="${pt * 2}"/>`;
const space = (before, after) => `<w:spacing w:before="${before * 20}" w:after="${after * 20}"/>`;
const heading = (n, pt, before, after) => style(`Heading${n}`, `heading ${n}`, { ppr: `<w:keepNext/><w:keepLines/>${space(before, after)}<w:outlineLvl w:val="${n - 1}"/>`, rpr: `<w:b/><w:bCs/>${size(pt)}` });

const LANGS = { 'UK English': 'en-GB', 'Australian English': 'en-AU', 'Canadian English': 'en-CA', French: 'fr-FR', German: 'de-DE', Spanish: 'es-ES' };
const FONT = 'Times New Roman'; // LibreOffice has a font of the same widths for it, so pages break the same

const styles = (lang) => `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/>${size(12)}<w:lang w:val="${lang}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="320" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
  + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
  + style('Title', 'Title', { ppr: `${space(0, 6)}<w:jc w:val="center"/>`, rpr: `<w:b/><w:bCs/>${size(26)}` })
  + style('Subtitle', 'Subtitle', { ppr: `${space(0, 24)}<w:jc w:val="center"/>`, rpr: `<w:color w:val="595959"/>${size(14)}` })
  + heading(1, 20, 12, 12) + heading(2, 16, 18, 8) + heading(3, 13, 14, 6)
  + style('SceneBreak', 'Scene Break', { ppr: `${space(12, 12)}<w:jc w:val="center"/>` })
  + style('Details', 'Details', { ppr: space(0, 4), rpr: `<w:color w:val="595959"/>${size(11)}` })
  + style('StageDirection', 'Stage Direction', { rpr: '<w:i/><w:iCs/><w:color w:val="595959"/>' })
  + style('Choice', 'Choice', { ppr: `<w:keepNext/>${space(12, 6)}`, rpr: '<w:b/><w:bCs/><w:color w:val="4B3FA7"/>' })
  + style('Option', 'Option', { ppr: `<w:keepNext/>${space(8, 4)}<w:ind w:left="360"/>` })
  + style('OptionResult', 'Option Result', { ppr: '<w:ind w:left="720"/>', rpr: '<w:i/><w:iCs/><w:color w:val="595959"/>' })
  + style('Answer', 'Answer', { ppr: '<w:ind w:left="720"/>' })
  + style('Condition', 'Condition', { ppr: space(10, 6), rpr: '<w:b/><w:bCs/><w:color w:val="8A5A12"/>' })
  + style('ListBullet', 'List Bullet', { next: 'ListBullet', ppr: '<w:numPr><w:numId w:val="1"/></w:numPr><w:spacing w:after="80"/>' })
  + style('Footer', 'footer', { next: 'Footer', ppr: '<w:jc w:val="center"/>', rpr: size(10) })
  + '</w:styles>';

/** One .docx file. doc: { title, author, language, paragraphs } */
export function docx(doc) {
  const lang = LANGS[doc.language] || 'en-US';
  const [w, h] = /US|CA/.test(lang) ? [12240, 15840] : [11906, 16838]; // Letter or A4
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml';
  const part = (n, t) => `<Override PartName="/${n}" ContentType="${t}"/>`;
  const rel = (id, t, target) => `<Relationship Id="${id}" Type="${t}" Target="${target}"/>`;
  const rels = (x) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${x}</Relationships>`;
  const field = (t) => `<w:r><w:fldChar w:fldCharType="${t}"/></w:r>`;
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return zip([
    { name: '[Content_Types].xml', data: `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${part('word/document.xml', `${type}.document.main+xml`)}${part('word/styles.xml', `${type}.styles+xml`)}${part('word/numbering.xml', `${type}.numbering+xml`)}${part('word/footer1.xml', `${type}.footer+xml`)}${part('docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml')}</Types>` },
    { name: '_rels/.rels', data: rels(rel('rId1', `${REL}/officeDocument`, 'word/document.xml') + rel('rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml')) },
    { name: 'docProps/core.xml', data: `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(doc.title)}</dc:title><dc:creator>${xml(doc.author || '')}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>` },
    { name: 'word/_rels/document.xml.rels', data: rels(rel('rId1', `${REL}/styles`, 'styles.xml') + rel('rId2', `${REL}/numbering`, 'numbering.xml') + rel('rId3', `${REL}/footer`, 'footer1.xml')) },
    { name: 'word/document.xml', data: `${HEAD}<w:document ${W} xmlns:r="${REL}"><w:body>${doc.paragraphs.map(paragraph).join('')}<w:sectPr><w:footerReference w:type="default" r:id="rId3"/><w:pgSz w:w="${w}" w:h="${h}"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>` },
    { name: 'word/styles.xml', data: styles(lang) },
    { name: 'word/numbering.xml', data: `${HEAD}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>` },
    { name: 'word/footer1.xml', data: `${HEAD}<w:ftr ${W}><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr>${field('begin')}<w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>${field('separate')}<w:r><w:t>1</w:t></w:r>${field('end')}</w:p></w:ftr>` },
  ]);
}

// ---------- the story and the codex as paragraphs ----------

const linesOf = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const SPEAKER = /^([A-Z][A-Z0-9 .'’()-]{0,40}?:)(\s.*)?$/;

/** A scene's lines, every word as written: speakers in bold, directions in italics, answers indented. */
function sceneParagraphs(scene, branching) {
  const lines = scene.blocks.filter((b) => b.type === 'text').flatMap((b) => linesOf(b.text));
  const look = lines.map((l) => (/^\[.*\]?$/.test(l) && l.startsWith('[') ? 'StageDirection' : ''));
  if (branching) {
    const p = parseLines(lines);
    for (const m of p.markers) look[m.line] = m.kind === 'continue' ? 'Choice' : 'Condition';
    for (const c of p.choices) {
      let inside = false;
      for (let i = c.line; i < c.line + c.lineCount && i < lines.length; i++) {
        if (i === c.line) look[i] = 'Choice';
        else if (/^[A-Z]\)\s/.test(lines[i])) { look[i] = 'Option'; inside = true; }
        else if (/^\[RESULT\b/i.test(lines[i])) look[i] = 'OptionResult';
        else if (inside && !look[i]) look[i] = 'Answer';
        else if (inside && look[i] === 'StageDirection') look[i] = 'OptionResult';
      }
    }
  }
  return lines.map((text, i) => {
    const m = look[i] === 'Option' ? text.match(/^([A-Z]\))(\s.*)$/) : !look[i] || look[i] === 'Answer' ? text.match(SPEAKER) : null;
    return { style: look[i], ...(m ? { lead: m[1], text: m[2] || '' } : { text }) };
  });
}

export const chapterName = (novel, chapter) => chapter.title.trim() || `Chapter ${novel.acts.flatMap((a) => a.chapters).findIndex((c) => c.id === chapter.id) + 1}`;

function chapterParagraphs(novel, chapter, opts) {
  const branching = hasBranching(novel);
  const out = [];
  for (const s of chapter.scenes) {
    const text = sceneParagraphs(s, branching);
    if (!text.length) continue;
    if (opts.sceneTitles && s.title.trim()) out.push({ style: 'Heading3', text: s.title.trim() });
    else if (out.length) out.push({ style: 'SceneBreak', text: '* * *' });
    out.push(...text);
  }
  return out;
}

const about = (novel) => ({ author: novel.author, language: novel.language });

export function bookDocx(novel, opts = {}) {
  const paragraphs = [{ style: 'Title', text: novel.title }];
  if (novel.author) paragraphs.push({ style: 'Subtitle', text: novel.author });
  const acts = novel.acts.length > 1 || novel.acts[0]?.title.trim();
  novel.acts.forEach((act, i) => {
    if (!act.chapters.length) return;
    if (acts) paragraphs.push({ style: 'Heading1', newPage: true, text: act.title.trim() || `Act ${i + 1}` });
    act.chapters.forEach((c, k) => paragraphs.push({ style: 'Heading2', newPage: !acts || k > 0, text: chapterName(novel, c) }, ...chapterParagraphs(novel, c, opts)));
  });
  return docx({ title: novel.title, ...about(novel), paragraphs });
}

export function chapterDocx(novel, chapterId, opts = {}) {
  const c = novel.acts.flatMap((a) => a.chapters).find((x) => x.id === chapterId);
  const name = chapterName(novel, c);
  return docx({ title: `${novel.title} - ${name}`, ...about(novel), paragraphs: [{ style: 'Title', text: name }, { style: 'Subtitle', text: novel.title }, ...chapterParagraphs(novel, c, opts)] });
}

const TYPES = { character: ['Character', 'Characters'], location: ['Location', 'Locations'], object: ['Object', 'Objects'], lore: ['Lore', 'Lore'], subplot: ['Subplot', 'Subplots'], other: ['Other', 'Other'] };
export const entryName = (e) => e.name.trim() || 'Unnamed';

/** Descriptions can use simple Markdown: # headings and - lists. `level` is the smallest heading they may use. */
const prose = (text, level) => linesOf(text).map((l) => {
  const h = l.match(/^#{1,6}\s+(.*)$/), li = l.match(/^[-*•]\s+(.*)$/);
  return h ? { style: `Heading${level}`, text: h[1] } : li ? { style: 'ListBullet', text: li[1] } : { text: l };
});
function entryParagraphs(e, opts, level) {
  const out = [];
  const detail = (lead, list) => { if (list?.length) out.push({ style: 'Details', lead: `${lead}: `, text: list.join(', ') }); };
  if (level === 1) out.push({ style: 'Details', lead: 'Type: ', text: TYPES[e.type]?.[0] || e.type });
  detail('Also called', e.aliases);
  detail('Tags', e.tags);
  out.push(...prose(e.description, level + 1 > 3 ? 3 : level + 1));
  if (opts.notes && e.research?.trim()) out.push({ style: 'Heading3', text: 'Private notes' }, ...prose(e.research, 3));
  return out;
}

export const entryDocx = (novel, e, opts = {}) => docx({ title: entryName(e), ...about(novel), paragraphs: [{ style: 'Title', text: entryName(e) }, ...entryParagraphs(e, opts, 1)] });

export function codexDocx(novel, opts = {}) {
  const paragraphs = [{ style: 'Title', text: 'Codex' }, { style: 'Subtitle', text: novel.title }];
  for (const [type, [, plural]] of Object.entries(TYPES)) {
    const list = novel.codex.filter((e) => e.type === type);
    if (list.length) paragraphs.push({ style: 'Heading1', text: plural }, ...list.flatMap((e) => [{ style: 'Heading2', text: entryName(e) }, ...entryParagraphs(e, opts, 2)]));
  }
  return docx({ title: `${novel.title} - Codex`, ...about(novel), paragraphs });
}

/** A name every system accepts as a file name (without its extension). */
export function fileName(name) {
  const s = name.replace(/\s*[/\\|]\s*/g, ' - ').replace(/\s*:\s+/g, ' - ').replace(/["<>?*:\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 140).replace(/[. ]+$/, '');
  return !s ? 'Untitled' : /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_` : s;
}

/** Several files in one .zip; files with the same name get (2), (3)… */
export function zipDocs(docs) {
  const used = new Set();
  return zip(docs.map(({ name, data }) => {
    let n = fileName(name);
    for (let k = 2; used.has(n.toLowerCase()); k++) n = `${fileName(name)} (${k})`;
    used.add(n.toLowerCase());
    return { name: `${n}.docx`, data };
  }));
}
