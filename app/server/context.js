// Builds the template environment for a task and renders a prompt into chat messages.
// Output formats (codex XML, storySoFar, scene wrappers, POV tag) match captured NovelCrafter requests.
import { renderTemplate, tidy } from './template.js';
import { codexXml, createFunctions, esc, lastWords, mentionedIds, OutlineItem, sceneText } from './functions.js';
import { effectiveInputs, findComponent } from './inputs.js';
import { hasBranching, storyMapText } from '../shared/branching.js';

export { codexXml, mentionedIds, sceneText };
const words = (text) => (text || '').split(/\s+/).filter(Boolean);

// ---------- manuscript helpers ----------

/** Scenes in reading order with their act/chapter/scene numbers. */
export function flatScenes(novel) {
  const out = [];
  novel.acts.forEach((act, ai) => act.chapters.forEach((ch, ci) => ch.scenes.forEach((sc, si) => {
    out.push({ scene: sc, act, chapter: ch, actNo: ai + 1, chapterNo: chapterNumber(novel, act, ci), sceneNo: si + 1 });
  })));
  return out;
}
function chapterNumber(novel, act, ci) {
  let n = 0;
  for (const a of novel.acts) { if (a === act) return n + ci + 1; n += a.chapters.length; }
  return ci + 1;
}

function fullSceneXml(info) {
  const title = `Chapter ${info.chapterNo} - ${info.scene.title || `Scene ${info.sceneNo}`}`;
  return `<scene title="${esc(title)}" number="${info.sceneNo}">${sceneText(info.scene)}</scene>`;
}

/** <storySoFar> outline of all scenes before `sceneId` (all scenes when null), using summaries. */
export function storySoFar(novel, sceneId) {
  const flat = flatScenes(novel);
  const stop = sceneId ? flat.findIndex((f) => f.scene.id === sceneId) : flat.length;
  return String(new OutlineItem(flat.slice(0, stop < 0 ? flat.length : stop)));
}

// ---------- codex ----------

/**
 * Entries relevant for `text`: always-included + mentioned + explicit ids, then one level of nested mentions.
 * With `pickedOnly` nothing is added by mention: just the explicit ids and the always-included entries.
 */
export function relevantCodex(novel, text, extraIds = [], pickedOnly = false) {
  if (pickedOnly) return novel.codex.filter((e) => (e.alwaysInclude || extraIds.includes(e.id)) && e.includeInAI !== false);
  const ids = new Set([...novel.codex.filter((e) => e.alwaysInclude).map((e) => e.id), ...mentionedIds(novel.codex, text), ...extraIds]);
  const nested = novel.codex.filter((e) => ids.has(e.id)).map((e) => e.description).join('\n');
  for (const id of mentionedIds(novel.codex, nested)) ids.add(id);
  return novel.codex.filter((e) => ids.has(e.id) && e.includeInAI !== false);
}

// ---------- additional context ----------

/** Scenes whose full text a chat sends under "Working on". */
const targetScenes = (flat, target) => (!target ? [] : flat.filter((f) => target.type === 'novel' || (target.type === 'scene' ? f.scene.id === target.id : f.chapter.id === target.id)));

/** The scenes whose full text a context item sends (none for summaries, notes, codex…). */
const itemScenes = (flat, item) => (item.type === 'manuscript' ? flat
  : ['act', 'chapter', 'scene'].includes(item.type) ? flat.filter((f) => f[item.type].id === item.id) : []);

/**
 * Drop repeats from the picked context, so no scene's full text is sent twice: the same item picked again, a scene
 * inside a picked chapter, or text that already goes along under "Working on" (`target`). Returns the items to send
 * and `elsewhere`, the ids of scenes to leave out of them.
 */
export function withoutRepeats(novel, items = [], target = null) {
  const flat = flatScenes(novel);
  const elsewhere = new Set(targetScenes(flat, target).map((f) => f.scene.id));
  const covered = new Set(elsewhere), keep = new Set(), seen = new Set();
  const size = { manuscript: 0, act: 1, chapter: 2, scene: 3 };
  // Widest first, so a chapter wins over its scenes whatever order they were picked in.
  for (const item of [...items].sort((a, b) => (size[a.type] ?? 4) - (size[b.type] ?? 4))) {
    const key = `${item.type}:${item.id || item.text || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ids = itemScenes(flat, item).map((f) => f.scene.id);
    if (ids.length && ids.every((id) => covered.has(id))) continue;
    ids.forEach((id) => covered.add(id));
    keep.add(item);
  }
  return { items: items.filter((i) => keep.has(i)), elsewhere };
}

/** Turn the context picker's selections into XML strings (+ codex ids, which go to the codex block). */
export function resolveContext(novel, items = [], elsewhere = new Set()) {
  const xml = [], codexIds = [];
  const flat = flatScenes(novel);
  const sceneXml = (f) => (elsewhere.has(f.scene.id)
    ? `<scene title="${esc(`Chapter ${f.chapterNo} - ${f.scene.title || `Scene ${f.sceneNo}`}`)}" number="${f.sceneNo}" note="full text in manuscriptForEditing"/>` : fullSceneXml(f));
  for (const item of items) {
    if (item.type === 'codex') codexIds.push(item.id);
    else if (item.type === 'outline') { const s = storySoFar(novel, null); if (s) xml.push(s.replace('storySoFar>', 'novelOutline>').replace('</storySoFar>', '</novelOutline>')); }
    else if (item.type === 'storyMap') { const m = storyMapText(novel); if (m) xml.push(`<choiceMap>\n${m}\n</choiceMap>`); }
    else if (item.type === 'manuscript') xml.push(`<manuscript>\n${flat.map(sceneXml).join('\n')}\n</manuscript>`);
    else if (item.type === 'scene') { const f = flat.find((x) => x.scene.id === item.id); if (f) xml.push(sceneXml(f)); }
    else if (item.type === 'sceneSummary') { const f = flat.find((x) => x.scene.id === item.id); if (f?.scene.summary) xml.push(`<sceneSummary title="${esc(`Chapter ${f.chapterNo} - ${f.scene.title || `Scene ${f.sceneNo}`}`)}">${f.scene.summary}</sceneSummary>`); }
    else if (item.type === 'chapter') {
      const fs = flat.filter((x) => x.chapter.id === item.id);
      if (fs.length) xml.push(`<chapter number="${fs[0].chapterNo}"${fs[0].chapter.title ? ` title="${esc(fs[0].chapter.title)}"` : ''}>\n${fs.map(sceneXml).join('\n')}\n</chapter>`);
    } else if (item.type === 'act') {
      const fs = flat.filter((x) => x.act.id === item.id);
      if (fs.length) xml.push(`<act number="${fs[0].actNo}"${fs[0].act.title ? ` title="${esc(fs[0].act.title)}"` : ''}>\n${fs.map(sceneXml).join('\n')}\n</act>`);
    } else if (item.type === 'text' && item.text?.trim()) xml.push(item.text.trim());
  }
  return { xml, codexIds };
}

// ---------- branching stories ----------

/** How choice markup works, for the AI (the author's guide is docs/branching-guide.md). */
export const BRANCHING_RULES = `<choiceMarkup>
This story is an interactive game with choices. The app reads bracket tags in the scene text to build the choice map, so every choice, option, result, response and event must be written in exactly this format. Each tag goes on its own line.

A complete choice looks like this (copy this shape):

[CHOICE 2 — THE FIRST MOVE]
VERA: It's on the house.

A) (CUTE) Take the coffee. "Thanks. It's good."
[RESULT: ATTACH +1, RISK -1]
VERA: Oh! Good. Good good good.

B) (CRUEL) "Three horns and a nametag. He really went for the hall monitor."
[RESULT: ATTACH +1. SET: MOCKED VERA]
VERA laughs first, which means she'll hurt alone later.

C) (PUSH) [IF KNOWS THE NAME] "Vera Lantz, right? Greenhouse Census?"
[RESULT: SUSPECT +1]
VERA: How do you know that?

[CONTINUE]

NASER comes back from the bathroom.

How it works:
- [CHOICE n — TITLE] starts a choice. Lines between it and option A) are the set-up.
- A) B) C) D) are the options, one letter each, in order. (TONE) and [IF condition] after the letter are optional.
- [RESULT: …] goes on the line directly under its option: meter changes (CAPITALISED WORD +1 / -2), SET: FLAG NAME (or Flag: FLAG NAME), UNSET: FLAG NAME, → ROUTE NAME for a route jump, "see below" when a game over follows, and an optional short note.
- The lines under a result, up to the next option letter, are that option's response: what plays right after the player picks it.
- [CONTINUE] goes on its own line after the LAST option's response. It is where every option rejoins the shared story. Whenever options have responses, the choice must end with [CONTINUE].
- [IF condition — note] … [ELSE] … [END IF] is an event: text that only plays when the condition holds, for consequences of earlier choices. It may contain its own choice. Conditions: a flag (KNOWS THE NAME), NOT KNOWS THE NAME, METER >= 3, CHOSE 1D, joined with AND / OR.
- [SET: FLAG] / [UNSET: FLAG] / [METER +1] on their own line change state from the story itself.
- A game over follows the option whose result says "see below": [GAME OVER - TITLE], its lines, then [RETURN TO TITLE].
- [SCREEN: END — "TITLE" · ROUTE X] is an ending. Acts titled "ROUTE …" are routes; the other acts are the shared story.

Rules when you write or edit:
- Keep every option of every choice. Never drop, merge or renumber options unless the author asks. If you rewrite a choice, write all of it, from the [CHOICE] line through [CONTINUE], with every option.
- Keep the tags exactly as shown: same brackets, capitals and order. Do not turn them into Markdown, lists, bold text or headings.
- Use the exact flag names from the <choiceMap> when you check a flag. A flag that is set but never checked, or checked but never set, is a loose end worth pointing out.
</choiceMarkup>`;

const TAGGED = /\[(CHOICE|RESULT|IF|ELSE|END IF|CONTINUE|SET|UNSET|GAME OVER)\b|^[A-Z]\)\s/im;

/**
 * Branching text for the system prompt of any task: chats on a branching novel get the rules and the choice map
 * (the map is left out when the author already picked it as context); writing and rewriting tasks get the rules
 * when the text they work on has choice tags, so a "rephrase" or "continue" keeps every option.
 */
export function branchingFor(novel, task, context = []) {
  if (!hasBranching(novel)) return '';
  const mapPicked = context.some((c) => c.type === 'storyMap');
  if (task.kind === 'chat') return branchingContext(novel, { withMap: !mapPicked });
  const scene = task.sceneId && flatScenes(novel).find((f) => f.scene.id === task.sceneId)?.scene;
  if (!scene) return '';
  let text = '';
  if (task.kind === 'replace') text = scene.blocks.find((b) => b.id === task.blockId)?.text.slice(task.start, task.end) || '';
  else if (task.kind === 'beat') text = scene.blocks.map((b) => b.text || '').join('\n') + '\n' + (scene.beats.find((b) => b.id === task.beatId)?.text || '');
  return TAGGED.test(text) ? BRANCHING_RULES : '';
}

/** The story map plus the markup rules, for chats about a branching novel. */
export function branchingContext(novel, { withMap = true } = {}) {
  if (!hasBranching(novel)) return '';
  const map = withMap ? storyMapText(novel) : '';
  return `${BRANCHING_RULES}${map ? `\n\n<choiceMap>\n${map}\n</choiceMap>` : ''}`;
}

// ---------- point of view reminder ----------

const POV_RULES = {
  'first person': (c) => `first person ("I"), narrated by ${c || 'the protagonist'}. Write every passage of prose in first person from ${c || 'the narrator'}'s perspective; never switch to third person ("he"/"she" for the narrator)`,
  'first person peripheral': (c) => `first person ("I"), narrated by ${c || 'a witness character'} who observes the main characters rather than being the protagonist. Keep the narrator's "I" voice and limit inner thoughts to the narrator's own`,
  'first person multiple': (c) => `first person ("I") with alternating narrators; ${c ? `this part is narrated by ${c}` : 'each scene has its own narrator'}. Keep the "I" voice of the current narrator and do not switch to third person`,
  'second person': (c) => `second person ("you")${c ? `, addressing ${c}` : ''}. Keep the "you" narration and do not switch to "I" or "he/she"`,
  'third person': (c) => `third person ("he"/"she"/"they")${c ? `, following ${c}` : ''}. Do not switch to first person`,
  'third person limited': (c) => `close third person limited, staying inside ${c || 'the viewpoint character'}'s head: only what they perceive, know and think. Use "he"/"she"/"they", never first person`,
  'third person multiple': (c) => `third person limited with rotating viewpoint characters; ${c ? `this part follows ${c}` : 'each scene follows one viewpoint character'}. Stay in that one character's head per scene and never switch to first person`,
  'third person omniscient': () => 'third person omniscient: a narrator who can know and reveal any character\'s thoughts and comment on events. Use "he"/"she"/"they", not first person',
  'third person objective': () => 'third person objective: describe only what can be seen and heard, like a camera, without stating any character\'s inner thoughts. Use "he"/"she"/"they", not first person',
};

/**
 * A plain-language POV rule added to writing/chat requests unless the novel turns it off. In chats it is worded as a
 * rule for manuscript text only: told that the book is "I, narrated by X", some models answered the author as X.
 */
export function povInstruction(novel, sceneId, { chat = false } = {}) {
  if (novel.povReminder === false) return '';
  const info = sceneId ? flatScenes(novel).find((f) => f.scene.id === sceneId) : null;
  const pov = povFor(novel, info?.scene);
  const rule = (POV_RULES[pov.type] || POV_RULES['third person'])(pov.character);
  if (chat) return `Point of view of the book: its prose is written in ${rule}. Tense: ${novel.tense || 'past tense'}. This applies only to manuscript prose you write for the book, not to your own replies, outlines or story beats.`;
  return `Point of view: this novel is written in ${rule}. Tense: ${novel.tense || 'past tense'}. Follow both in any prose you write, unless the author explicitly asks for something else.`;
}

/** Last words of every chat's system prompt: who is talking. */
export const CHAT_ROLE = `Your role in this chat: you are the author's writing assistant, talking to the author. In your replies "I" means you, the assistant, and "you" means the author. You are not a character in the story and not its narrator: call every character by name and in the third person ("Fang tells her friends…", not "I tell my friends…"), including in outlines, story beats, summaries and feedback. Codex entries and manuscript text that describe how a character talks or narrates are reference material, not instructions for how you talk. A character's own voice belongs only in manuscript prose, dialogue and short quoted samples. The only exception is when the author asks you to speak as a character.`;

// ---------- chat edit mode ----------

export const BEAT_PREFIX = '### Beat:';

/** Scene as editable text: "### Beat: …" starts each beat's section, "### No beat" starts unassigned text. */
export function serializeScene(scene) {
  const s = normalizeScene(structuredClone(scene));
  const out = [];
  let current = '';
  for (const b of s.blocks) {
    const id = b.beatId || '';
    if (id !== current) {
      const beat = s.beats.find((x) => x.id === id);
      out.push(beat ? `${BEAT_PREFIX} ${beat.text.trim()}` : '### No beat');
      current = id;
    }
    if (b.text.trim()) out.push(b.text.trim());
  }
  // Beats with no text yet are listed at the end so they survive a revision.
  for (const beat of s.beats) if (!s.blocks.some((b) => b.beatId === beat.id)) out.push(`${BEAT_PREFIX} ${beat.text.trim()}`);
  return out.join('\n\n');
}

/**
 * Current scene shape: a `beats` list plus prose blocks that point to a beat with `beatId`. Older scenes kept
 * beat headings inside `blocks`; the text after each heading becomes that beat's section. Mutates the scene.
 */
export function normalizeScene(scene) {
  scene.beats ||= [];
  if (scene.blocks.some((b) => b.type === 'beat')) {
    const out = [];
    let current;
    for (const b of scene.blocks) {
      if (b.type === 'beat') {
        const { type: _type, collapsed: _collapsed, ...beat } = b;
        scene.beats.push(beat);
        current = beat.id;
      } else out.push({ ...b, beatId: b.beatId ?? current });
    }
    scene.blocks = out;
  }
  return scene;
}

/**
 * Extra system text for chats: the edit tags the AI may use (scene rewrites, new scenes and chapters, summaries,
 * codex entries), a map of the book with scene refs, the codex entries not already shown in full, and the text of
 * the part the author picked under "Working on" (a scene, a chapter or the whole novel).
 */
export function editingInstructions(novel, target, shownCodex = []) {
  const flat = flatScenes(novel);
  const editable = targetScenes(flat, target);
  const ref = (f) => `${f.chapterNo}.${f.sceneNo}`;

  const map = [];
  let chapter = null;
  for (const f of flat) {
    if (f.chapter !== chapter) {
      if (chapter) map.push('  </chapter>');
      map.push(`  <chapter number="${f.chapterNo}"${f.chapter.title ? ` title="${esc(f.chapter.title)}"` : ''}>`);
      chapter = f.chapter;
    }
    const words = sceneText(f.scene).split(/\s+/).filter(Boolean).length;
    const summary = (f.scene.summary || '').trim().replace(/\s+/g, ' ');
    const short = summary.length > 160 ? `${summary.slice(0, 160)}…` : summary;
    map.push(`    <scene ref="${ref(f)}" title="${esc(f.scene.title || `Scene ${f.sceneNo}`)}" words="${words}"${short ? '' : '/'}>${short ? `${short}</scene>` : ''}`);
  }
  if (chapter) map.push('  </chapter>');

  const shown = new Set(shownCodex.map((n) => n.toLowerCase()));
  const others = novel.codex.filter((e) => !shown.has(e.name.toLowerCase()));
  const codexList = others.map((e) => `- ${e.name} (${e.type || 'other'}${e.aliases?.length ? `; aliases: ${e.aliases.join(', ')}` : ''})`).join('\n');

  const body = editable.map((f) => {
    const title = `Chapter ${f.chapterNo} - ${f.scene.title || `Scene ${f.sceneNo}`}`;
    return `<scene ref="${ref(f)}" title="${esc(title)}">\n${serializeScene(f.scene) || '(empty)'}\n</scene>`;
  }).join('\n');

  return `You can change the author's story and codex directly. The author reviews every change and accepts or rejects it before anything is applied, so when they ask for a change, make it with the tags below instead of only describing it. Each tag holds the COMPLETE new content:
- Change or add specific passages in an existing scene (preferred for targeted edits, one tag per edit, as many tags as needed):
  <passage scene="REF"><find>exact current text</find><replace>new text</replace></passage> replaces the found text.
  <passage scene="REF"><find>exact current text</find><insert>new paragraph(s)</insert></passage> adds new paragraphs right after the paragraph containing the found text (add position="before" to put them before it).
  The <find> text must be copied exactly from the manuscript as you have seen it (a sentence or two is enough, but it must be unique in the scene). Only use text you have actually seen in this conversation.
- Rewrite a whole scene: <revision scene="REF">full new text of the scene</revision>. Only for scenes whose current text is in <manuscriptForEditing>, and only when most of the scene changes; for a few sentences use <passage>. A scene with words="0" in the story map is still empty: you can always fill it with a <revision>.
- Add a scene to a chapter: <newScene chapter="CHAPTER NUMBER" after="REF" title="Scene title" summary="Short summary">full text of the scene</newScene>. "after" is optional; without it the scene goes at the end of the chapter.
- Add a chapter: <newChapter after="CHAPTER NUMBER" title="Chapter title" summary="Short summary">full text of its first scene</newChapter>. "after" is the number of the chapter it follows; without it the chapter goes at the end of the book. Always use the number of a chapter that is in the story map now: several new chapters that follow the same existing chapter all get that same "after" number, written in reading order.
- Change a scene's summary: <sceneSummary scene="REF">new summary</sceneSummary>
- Update or create a codex entry: <codexEntry name="Exact name" type="character|location|object|lore|subplot|other" aliases="comma, separated" tags="comma, separated">full description</codexEntry>. A name that matches an existing entry (or one of its aliases) updates it; any other name creates a new entry. Leave out attributes you don't want to change; add newName="..." to rename. If you have not seen an entry's full description, add mode="append" so your text is added to the end of it instead of replacing it.

Inside scene text:
- Keep story beats as their own lines starting with "${BEAT_PREFIX}" followed by the beat; the prose that belongs to that beat goes underneath. A line "### No beat" starts text that belongs to no beat. You may add, reword or remove beats when asked.
- A scene can be beats only: "${BEAT_PREFIX}" lines with no prose under them, for a scene that is planned but not written yet.
- Write only the manuscript text: no commentary, no Markdown formatting other than the beat lines. Separate paragraphs with a blank line.
Only include what you actually change. Outside the tags, briefly explain what you changed and why. If the author only asks for feedback, questions or ideas, answer normally without tags.

Planning counts as a change. When the author asks for story beats, an outline or a plan for coming scenes or chapters, put it in the book with the tags, not only in your reply:
- Every planned chapter that is not in the story map yet gets its own <newChapter> with a title, a summary and its beats. Never put the beats of two chapters in one scene.
- A planned chapter or scene that already exists but is empty (words="0") gets a <revision> with its beats.
- Give beats only, one "${BEAT_PREFIX}" line each, without prose, unless the author also asks for the text. Describe each beat from the outside in the third person, saying what happens and why it matters.
- Do not repeat the beats outside the tags. Use the reply for what the beats don't show: pacing, reasons, choices to consider, open questions.

Scene refs are "chapter.scene" numbers. This is the book as it stands (scene summaries shortened):
<storyMap>
${map.join('\n')}
</storyMap>
${others.length ? `\nOther codex entries (their descriptions are not shown here):\n${codexList}\n` : ''}${body ? `
The author is working on this part of the manuscript with you. This is its current text:
<manuscriptForEditing>
${body}
</manuscriptForEditing>` : `
No scene text was shared for editing (the author can pick a scene, chapter or the whole novel under "Working on"). You can still edit passages you have seen in this conversation with <passage>, add scenes and chapters, change summaries and edit the codex. To rewrite text you have not seen, ask the author to pick it under "Working on".`}`;
}

// ---------- rendering ----------

/** A scene's paragraphs as "Beats from Text" numbers them (blank lines separate paragraphs). Same rule as the UI. */
export const sceneParagraphs = (scene) => scene.blocks.filter((b) => b.type === 'text')
  .flatMap((b) => b.text.split(/\n\s*\n/)).map((p) => p.trim()).filter(Boolean);

function povFor(novel, scene) {
  const p = scene?.pov?.type ? scene.pov : novel.pov || { type: 'third person' };
  return { type: p.type || 'third person', character: p.character || '' };
}

/**
 * Your own answers to an input (a custom genre, say) can carry a definition, saved in AI Connection settings.
 * The AI gets "Name (definition)" so it knows what you mean.
 */
export function withDefinitions(inputs, defs, settings) {
  const saved = settings?.customOptions || {};
  const out = { ...inputs };
  for (const d of defs) {
    const list = saved[d.name];
    if (!list?.length || out[d.name] == null) continue;
    const expand = (v) => {
      const hit = list.find((o) => o.value.trim().toLowerCase() === String(v).trim().toLowerCase());
      return hit?.definition?.trim() ? `${hit.value} (${hit.definition.trim()})` : v;
    };
    out[d.name] = Array.isArray(out[d.name]) ? out[d.name].map(expand) : expand(out[d.name]);
  }
  return out;
}

/**
 * Render `prompt` for a task.
 * task: { kind:'beat', sceneId, beatId } | { kind:'summary', sceneId } | { kind:'replace', sceneId, blockId, start, end }
 *     | { kind:'chat', history:[{role,content}], message } | { kind:'beatsFromText', sceneId }
 * Chats also take `target` ("Working on"; its text is added by editingInstructions, so it is left out of the picked
 * context here) and `codexMode`: 'auto' adds entries by mention, 'picked' sends only picked and always-included ones.
 */
export function buildMessages({ novel: original, settings, prompt, prompts, task, inputs = {}, context = [], model = '', target = null, codexMode = 'auto' }) {
  const novel = structuredClone(original);
  for (const a of novel.acts) for (const c of a.chapters) for (const sc of c.scenes) normalizeScene(sc);
  const flat = flatScenes(novel);
  const cur = flat.find((f) => f.scene.id === task.sceneId) || null;
  const scene = cur?.scene;
  const { items, elsewhere } = withoutRepeats(novel, context, task.kind === 'chat' ? target : null);
  const extra = resolveContext(novel, items, elsewhere);

  // NovelCrafter only knows "text before/after" when there is a position in a scene (beats and rewrites).
  const contents = { message: '' };
  let scanText = '';
  if (task.kind === 'beat' && scene) {
    const beat = scene.beats.find((b) => b.id === task.beatId);
    if (!beat) throw Object.assign(new Error('Beat not found'), { status: 400 });
    contents.message = beat.text || '';
    // New text continues from the end of the beat's section (or the end of the scene if it has none yet).
    const last = scene.blocks.map((b) => b.beatId).lastIndexOf(beat.id);
    const cut = last >= 0 ? last + 1 : scene.blocks.length;
    contents.textBefore = scene.blocks.slice(0, cut).map((b) => b.text.trim()).filter(Boolean).join('\n\n');
    contents.textAfter = scene.blocks.slice(cut).map((b) => b.text.trim()).filter(Boolean).join('\n\n');
    if (words(contents.textBefore).length > 3000) contents.textBefore = lastWords(contents.textBefore, 3000);
    scanText = contents.message;
  } else if (task.kind === 'replace' && scene) {
    const bi = scene.blocks.findIndex((b) => b.id === task.blockId);
    const blk = scene.blocks[bi];
    if (!blk) throw Object.assign(new Error('Text block not found'), { status: 400 });
    contents.message = blk.text.slice(task.start, task.end);
    const before = scene.blocks.slice(0, bi).filter((b) => b.type === 'text').map((b) => b.text);
    const after = scene.blocks.slice(bi + 1).filter((b) => b.type === 'text').map((b) => b.text);
    contents.textBefore = [...before, blk.text.slice(0, task.start)].join('\n\n').trim();
    contents.textAfter = [blk.text.slice(task.end), ...after].join('\n\n').trim();
    // Text written under a story beat is rewritten with that beat in mind.
    const beat = scene.beats.find((b) => b.id === blk.beatId && b.text.trim());
    if (beat) extra.xml.unshift(`<storyBeat>\nThe text being rewritten belongs to this story beat; keep it consistent with it:\n${beat.text.trim()}\n</storyBeat>`);
    scanText = [contents.message, beat?.text || ''].join('\n');
  } else if (task.kind === 'beatsFromText' && scene) {
    // The scene's paragraphs, numbered, so the AI can say which paragraphs each beat covers.
    contents.message = sceneParagraphs(scene).map((p, i) => `[${i + 1}] ${p}`).join('\n\n');
    scanText = contents.message;
  } else if (task.kind === 'chat') {
    contents.message = task.message || '';
    scanText = [...(task.history || []).map((m) => m.content), contents.message, ...resolveContext(novel, context).xml].join('\n');
  }

  const inputDefs = effectiveInputs(prompt, prompts);
  inputs = withDefinitions(inputs, inputDefs, settings);
  // A scene picked in an input (e.g. "Scene Beats from Summary") also counts for codex detection.
  for (const d of inputDefs.filter((x) => x.types.includes('scene'))) {
    const m = /^scene:(.+)$/.exec(String(inputs[d.name] || ''));
    const f = m && flat.find((x) => x.scene.id === m[1]);
    if (f) scanText += `\n${f.scene.summary || ''}`;
  }
  const codexEntries = task.kind === 'summary' ? [] : relevantCodex(novel, scanText, [...extra.codexIds, ...(scene?.codexIds || [])], task.kind === 'chat' && codexMode === 'picked');

  const ctx = { vars: {}, fns: null };
  ctx.fns = createFunctions({
    novel, flat, cur, task, contents, extra, inputDefs, inputs, settings, model, locals: {},
    codexContext: codexEntries,
    include: (name) => {
      const comp = findComponent(prompts, name);
      if (!comp) throw new Error(`Component with name "${name}" not found. Make sure the component exists in your prompt library.`);
      return renderTemplate(comp.messages[0].content, ctx);
    },
  });

  const messages = [];
  for (const m of prompt.messages) {
    const content = tidy(renderTemplate(m.content, ctx));
    if (content) messages.push({ role: m.role, content });
  }
  if (task.kind === 'chat') {
    for (const h of task.history || []) if (h.content?.trim()) messages.push({ role: h.role, content: h.content });
    messages.push({ role: 'user', content: contents.message });
  }
  const why = (e) => (extra.codexIds.includes(e.id) ? (e.alwaysInclude ? 'picked, also always included' : 'picked')
    : e.alwaysInclude ? 'always included' : scene?.codexIds?.includes(e.id) ? 'linked to this scene' : 'mentioned');
  return { messages, codex: codexEntries.map((e) => e.name), codexWhy: codexEntries.map((e) => ({ name: e.name, why: why(e) })) };
}
