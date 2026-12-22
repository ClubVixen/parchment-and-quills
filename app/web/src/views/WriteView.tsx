import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../App';
import { useWorkspace } from './Workspace';
import type { Beat, Prompt, Scene, TextBlock } from '../types';
import { beatColor, blankScene, caretOffset, chapterNumber, flatScenes, mentions, mergeBlocks, newId, sceneWords, serializeScene, textBlocks } from '../util';
import { AutoTextarea } from '../components/AutoTextarea';
import { ScriptField } from '../components/ScriptField';
import { FoldBar } from '../components/FoldBar';
import { carryFolds, foldedIn, outerFolds, replacePiece, sceneRegions, splitPieces, useFolds, type FoldMode, type Folds, type Region, type TextPiece } from '../folds';
import { sceneLooks, type LineLook } from '../script';
import { ReorderDialog } from '../components/Reorder';
import { sceneParts } from '../reorder';
import { SceneCodexChips, SceneMenu, SceneMover, useSceneOps, useSummarizer } from '../components/SceneTools';
import { BeatsFromTextDialog } from '../components/BeatsFromText';
import { ChangeButtons, ChangeCard, newChaptersAfter, newScenesAfter, PendingInsert, ProseDiff, sceneChanges } from '../components/Changes';
import { sceneWithChanges } from '../changes';
import { fmtCond, hasBranching, lineLocations, parseScene, storyGraph, type ChoicePoint, type StoryEvent } from '../branching';
import { ChoiceCard, EventCard } from '../components/Choices';
import { ChoiceEditor, EventEditor } from '../components/BranchEditors';
import { ContextPicker, defaultInputs, GenerateDialog, ModelSelect, promptInputs, Reasoning, useGeneration, type DialogResult, type Inputs } from '../components/Generate';

type Caret = { blockId: string; pos: number } | null;
/** Put the cursor (or a selection) here once the text shows it: after unfolding, or a jump from the side panel. */
type Goto = { blockId: string; start: number; end: number; scroll: boolean } | null;

const FOLD_MODES: [FoldMode, string, string][] = [
  ['none', 'Open', 'Show all branches in full'],
  ['options', 'Answers folded', 'Each answer of a choice is one line, so the main story reads in one go'],
  ['all', 'All folded', 'Choices and [IF] parts are one line each'],
];

export function WriteView() {
  const { novel, focusedSceneId, changes } = useWorkspace();
  const folds = useFolds(novel.id);
  const [reordering, setReordering] = useState(false);
  const [chapterFilter, setChapterFilter] = useState('');
  const chapterIds = novel.acts.flatMap((a) => a.chapters.map((c) => c.id));
  const [beatsFor, setBeatsFor] = useState<string | null>(null);
  const chapters = novel.acts.flatMap((a, ai) => a.chapters.map((c) => ({ c, ai })));

  useEffect(() => {
    if (focusedSceneId) document.getElementById(`scene-${focusedSceneId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focusedSceneId]);

  return (
    <div className="write">
      <div className="write-tools">
        <select className="input inline" value={chapterFilter} onChange={(e) => setChapterFilter(e.target.value)}>
          <option value="">Everything – full manuscript</option>
          {chapters.map(({ c }) => <option key={c.id} value={c.id}>Chapter {chapterNumber(novel, c.id)}{c.title ? `: ${c.title}` : ''}</option>)}
        </select>
        <button className="btn small" onClick={() => setBeatsFor(chapterFilter || chapters[0]?.c.id || '')} title="Let the AI read existing chapters and add their beats">∿ Beats from text…</button>
        <button className="btn small" onClick={() => setReordering(true)} title="Move scenes, and the beats and text inside them">⇅ Reorder…</button>
        {reordering && <ReorderDialog onClose={() => setReordering(false)} />}
        {hasBranching(novel) && (
          <div className="fold-modes" role="group" aria-label="Branches">
            <span className="muted small">Branches</span>
            {FOLD_MODES.map(([m, label, title]) => <button key={m} className={`chip toggle ${folds.mode === m ? 'on' : ''}`} aria-pressed={folds.mode === m} title={title} onClick={() => folds.setMode(m)}>{label}</button>)}
          </div>
        )}
        <span className="muted small write-tip">Tip: highlight a passage to rewrite it or assign it to a beat.</span>
      </div>
      {beatsFor !== null && <BeatsFromTextDialog chapterId={beatsFor} onClose={() => setBeatsFor(null)} />}
      <div className="manuscript">
        {novel.acts.map((act, ai) => {
          const visible = act.chapters.filter((c) => !chapterFilter || c.id === chapterFilter);
          if (!visible.length) return null;
          return (
            <div key={act.id}>
              <div className="ms-act">Act {ai + 1}{act.title ? `: ${act.title}` : ''}</div>
              {visible.map((ch) => (
                <div key={ch.id}>
                <div className="ms-chapter">
                  <div className="ms-chapter-head">
                    <h1 className="ms-chapter-title">{ch.title || `Chapter ${chapterNumber(novel, ch.id)}`}</h1>
                    <button className="btn ghost small" onClick={() => setBeatsFor(ch.id)} title="Let the AI read this chapter and add its beats">∿ Beats from text</button>
                  </div>
                  {ch.scenes.map((s, si) => (
                    <div key={s.id}>
                      {si > 0 && <div className="scene-divider">⟡</div>}
                      <SceneEditor folds={folds} scene={s} number={si + 1} chapterNo={chapterNumber(novel, ch.id)} />
                      {newScenesAfter(changes, ch, s.id).map((c) => <PendingInsert key={c.id} change={c} />)}
                    </div>
                  ))}
                  <ChapterAddScene chapterId={ch.id} />
                </div>
                {newChaptersAfter(changes, ch.id, chapterIds).map((c) => <div key={c.id} className="ms-chapter pending"><PendingInsert change={c} /></div>)}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChapterAddScene({ chapterId }: { chapterId: string }) {
  const { update } = useWorkspace();
  return <button className="btn ghost small" onClick={() => update((n) => { n.acts.flatMap((a) => a.chapters).find((c) => c.id === chapterId)?.scenes.push(blankScene()); })}>+ New scene</button>;
}

// ---------- beat operations ----------

/** Expand a selection to whole paragraphs, so a beat always owns complete paragraphs. */
function snapToParagraphs(text: string, start: number, end: number) {
  let e = end;
  while (e > start && /\s/.test(text[e - 1])) e--;
  const s = text.lastIndexOf('\n', start - 1) + 1;
  const next = text.indexOf('\n', e);
  return { start: s, end: next < 0 ? text.length : next };
}

function useBeatOps(sceneId: string) {
  const ops = useSceneOps();
  const editScene = (fn: (s: Scene) => void) => ops.edit(sceneId, (s) => { s.beats ||= []; fn(s); mergeBlocks(s); });
  return {
    /** Give the paragraphs touched by [start, end) of a block to a beat (or to no beat when beatId is undefined). */
    assign(blockId: string, start: number, end: number, beatId: string | undefined) {
      editScene((s) => {
        const i = s.blocks.findIndex((b) => b.id === blockId);
        const blk = s.blocks[i] as TextBlock;
        if (!blk) return;
        const r = snapToParagraphs(blk.text, start, end);
        const piece = (text: string, id: string | undefined): TextBlock => ({ id: newId(), type: 'text', text, beatId: id });
        const parts = [
          piece(blk.text.slice(0, r.start).replace(/\s+$/, ''), blk.beatId),
          piece(blk.text.slice(r.start, r.end).trim(), beatId),
          piece(blk.text.slice(r.end).replace(/^\s+/, ''), blk.beatId),
        ].filter((p, k) => k === 1 || p.text);
        s.blocks.splice(i, 1, ...parts);
      });
    },
    addBeat(text: string): string {
      const id = newId();
      editScene((s) => { s.beats!.push({ id, text, words: '400' }); });
      return id;
    },
    setBeat(beatId: string, fn: (b: Beat) => void) {
      ops.edit(sceneId, (s) => { const b = s.beats?.find((x) => x.id === beatId); if (b) fn(b); });
    },
    removeBeat(beatId: string) {
      editScene((s) => {
        s.beats = s.beats!.filter((b) => b.id !== beatId);
        for (const b of textBlocks(s)) if (b.beatId === beatId) delete b.beatId;
      });
    },
    /** Add AI text at the end of a beat's section (or as a new section at the end of the scene). */
    appendToBeat(beatId: string, text: string) {
      editScene((s) => {
        const last = s.blocks.map((b) => (b as TextBlock).beatId).lastIndexOf(beatId);
        if (last >= 0) { const b = s.blocks[last] as TextBlock; b.text = b.text.trim() ? `${b.text.trim()}\n\n${text}` : text; }
        else {
          const tail = s.blocks.at(-1) as TextBlock | undefined;
          if (tail && !tail.text.trim()) s.blocks.pop();
          s.blocks.push({ id: newId(), type: 'text', text, beatId });
        }
      });
    },
  };
}

// ---------- scene ----------

function SceneEditor({ scene, number, chapterNo, folds }: { folds: Folds; scene: Scene; number: number; chapterNo: number }) {
  const ops = useSceneOps();
  const beatOps = useBeatOps(scene.id);
  const { trigger, ui } = useSummarizer(scene);
  const caret = useRef<Caret>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [openBeat, setOpenBeat] = useState<{ id: string; mode: 'edit' | 'ai' } | null>(null);
  const beats = scene.beats || [];
  const blocks = textBlocks(scene);
  const { changes, novel } = useWorkspace();
  const proposals = sceneChanges(changes, scene.id);
  // Colours for choices, events and script lines (only blocks that have any get the backdrop).
  const branching = hasBranching(novel);
  const regions = useMemo(() => (branching ? sceneRegions(scene) : []), [scene, branching]);
  const looks = useMemo(() => sceneLooks(scene, novel, regions), [scene, regions, novel.branching, novel.codex]); // eslint-disable-line react-hooks/exhaustive-deps
  const rewrite = proposals.find((c) => c.kind === 'revision');
  const passages = proposals.filter((c) => c.kind === 'passage');
  const [showRewrite, setShowRewrite] = useState(true);
  const passageKey = passages.map((c) => c.id).join();
  const preview = useMemo(() => (passages.length ? serializeScene(sceneWithChanges(scene, passages)) : ''), [scene, passageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Folding: which parts are one line now, and the edits that open, close or move them.
  const overrides = folds.of(scene.id);
  const folded = outerFolds(regions, (r) => foldedIn(folds.mode, r, overrides));
  const [goto, setGoto] = useState<Goto>(null);
  const setFold = (r: Region, on: boolean) => folds.set(scene.id, { ...overrides, [r.key]: on });
  /** Open a choice on one answer, with the other answers folded. */
  const pick = (r: Region, option: string) => {
    const next = { ...overrides, [r.key]: false };
    for (const o of regions) if (o.parent === r.key) next[o.key] = o.option!.key !== option;
    folds.set(scene.id, next);
  };
  /** Open everything around a line of the scene and select it. */
  const reveal = (line: number) => {
    const loc = lineLocations(scene)[line];
    if (!loc) return;
    const around = regions.filter((r) => r.line <= line && line < r.endLine);
    folds.set(scene.id, { ...overrides, ...Object.fromEntries(around.map((r) => [r.key, false])) });
    setGoto({ ...loc, scroll: true });
  };
  /** A piece of a block was edited: put it back between the folds and keep the folds where they were. */
  const editPiece = (block: TextBlock, piece: TextPiece, value: string, caretAt: number) => {
    const { text, at } = replacePiece(block.text, piece, value);
    ops.edit(scene.id, (s) => { const b = s.blocks.find((x) => x.id === block.id); if (b) b.text = text; });
    if (!branching) return;
    const after = sceneRegions({ ...scene, blocks: scene.blocks.map((b) => (b.id === block.id ? { ...b, text } : b)) });
    const isFolded = (r: Region, o: Record<string, boolean>) => foldedIn(folds.mode, r, o);
    const next = carryFolds(overrides, regions, after, { blockId: block.id, before: block.text, after: text, caret: at + caretAt }, isFolded);
    if (JSON.stringify(next) !== JSON.stringify(overrides)) folds.set(scene.id, next);
    // The fields are cut differently now (a part appeared, opened or went away): keep the cursor in its place.
    const shape = (rs: Region[], o: Record<string, boolean>) => outerFolds(rs, (r) => isFolded(r, o)).map((r) => r.key).join('\n');
    if (shape(after, next) !== shape(regions, overrides)) setGoto({ blockId: block.id, start: at + caretAt, end: at + caretAt, scroll: false });
  };

  const jump = (beatId: string) => {
    const first = blocks.find((b) => b.beatId === beatId);
    if (!first) return false;
    document.getElementById(`blk-${first.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(beatId);
    window.setTimeout(() => setFlash((f) => (f === beatId ? null : f)), 2600);
    return true;
  };

  return (
    <div id={`scene-${scene.id}`} className={`ms-scene ${scene.includeInAI === false ? 'excluded' : ''}`}>
      <div className="ms-scene-gutter">
        <div className="scene-place"><span className="muted tiny">CHAPTER {chapterNo} · SCENE {number} – {sceneWords(scene).toLocaleString()} words</span><SceneMover scene={scene} /></div>
        <input className="input bare small" placeholder="Scene title" value={scene.title} onChange={(e) => ops.edit(scene.id, (s) => { s.title = e.target.value; })} />
        <ClampedSummary scene={scene} />
        {ui}
        <BeatPanel scene={scene} open={openBeat} setOpen={setOpenBeat} onJump={jump}
          onAdd={(text, mode) => { const id = beatOps.addBeat(text); setOpenBeat({ id, mode }); }} />
        <SceneChoices scene={scene} onJump={reveal} />
        <SceneCodexChips scene={scene} />
        <div className="row wrap">
          <SceneMenu scene={scene} onSummarize={trigger} />
        </div>
      </div>
      <div className="ms-scene-body">
        {proposals.filter((c) => c.kind === 'sceneSummary').map((c) => <ChangeCard key={c.id} change={c} inBook />)}
        {rewrite && (
          <div className="scene-proposal-bar">
            <span className="grow">✦ The AI proposed a rewrite of this scene.{showRewrite ? ' Showing it with the changes highlighted.' : ''}</span>
            <button className="btn ghost tiny" onClick={() => setShowRewrite(!showRewrite)}>{showRewrite ? 'Edit current text instead' : 'Show proposed changes'}</button>
          </div>
        )}
        {!rewrite && !!passages.length && (
          <>
            <div className="scene-proposal-bar">
              <span className="grow">✦ The AI proposed {passages.length === 1 ? 'an edit' : `${passages.length} edits`} to this scene.{showRewrite ? ' Highlighted below.' : ''}</span>
              {passages.length > 1 && <ChangeButtons list={passages} />}
              <button className="btn ghost tiny" onClick={() => setShowRewrite(!showRewrite)}>{showRewrite ? 'Edit current text instead' : 'Show proposed changes'}</button>
            </div>
            {showRewrite && passages.map((c) => <ChangeCard key={c.id} change={c} open={false} inBook />)}
          </>
        )}
        {rewrite && showRewrite ? <ChangeCard change={rewrite} inBook />
          : !rewrite && passages.length && showRewrite ? <ProseDiff before={serializeScene(scene)} after={preview} />
          : blocks.map((b, i) => {
          const sectionStart = !!b.beatId && blocks[i - 1]?.beatId !== b.beatId;
          const beatNo = beats.findIndex((x) => x.id === b.beatId) + 1;
          return (
            <TextBlockEditor key={b.id} scene={scene} block={b} caret={caret} folded={folded} onEdit={editPiece} goto={goto?.blockId === b.id ? goto : null} onArrived={() => setGoto(null)}
              onOpen={(r) => setFold(r, false)} onPick={pick} onFold={(key) => { const r = regions.find((x) => x.key === key); if (r) setFold(r, true); }} looks={looks.get(b.id)?.some((l) => l.kind || l.bars.length) ? looks.get(b.id) : undefined}
              color={beatColor(scene, b.beatId)} flashing={!!b.beatId && flash === b.beatId}
              tag={sectionStart && beatNo ? { no: beatNo, text: beats[beatNo - 1].text } : null}
              onTag={() => { if (b.beatId) { setOpenBeat({ id: b.beatId, mode: 'edit' }); jump(b.beatId); } }}
              onNewBeat={(id) => setOpenBeat({ id, mode: 'edit' })} />
          );
        })}
      </div>
    </div>
  );
}

// ---------- prose blocks: selection rewrite + beat assignment ----------

const AUTO_GUIDE: Record<string, string> = {
  Rephrase: 'Rephrase it so it reads smoothly and naturally, keeping the meaning, tone and voice.',
};

/**
 * Prompt inputs for a quick rewrite: the optional guide text goes into the prompt's Instructions input, and any
 * other required choice without a default (e.g. Shorten's Length) takes its first option.
 */
function guidedInputs(p: Prompt, guide: string): Inputs {
  const inputs = defaultInputs(p);
  const defs = promptInputs(p);
  const instr = defs.find((i) => i.name === 'Instructions');
  if (instr) {
    const g = guide.trim() || (instr.required ? AUTO_GUIDE[p.name] || 'Improve the passage while keeping its meaning and voice.' : '');
    if (g) inputs.Instructions = instr.mode === 'multiple' ? [g] : g;
  }
  for (const d of defs) if (d.required && d !== instr && !inputs[d.name] && d.options?.length) inputs[d.name] = d.options[0];
  return inputs;
}

function TextBlockEditor({ scene, block, caret, color, flashing, tag, onTag, onNewBeat, looks, folded, onEdit, onOpen, onPick, onFold, goto, onArrived }: {
  folded: Region[]; onEdit: (b: TextBlock, p: TextPiece, value: string, caretAt: number) => void; onOpen: (r: Region) => void;
  onPick: (r: Region, option: string) => void; onFold: (key: string) => void; goto: Goto; onArrived: () => void;
  scene: Scene; block: TextBlock; caret: React.MutableRefObject<Caret>; color: string; flashing: boolean; looks?: LineLook[];
  tag: { no: number; text: string } | null; onTag: () => void; onNewBeat: (id: string) => void;
}) {
  const ops = useSceneOps();
  const beatOps = useBeatOps(scene.id);
  const { novel, saveNow } = useWorkspace();
  const { prompts } = useApp();
  // The text around folded parts is several fields; `ta` is the one in use and `base` where its text starts.
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const base = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const pieces = useMemo(() => splitPieces(block, folded), [block, folded.map((r) => `${r.key}:${r.line}:${r.endLine}`).join('\n')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [openGap, setOpenGap] = useState('');
  const bar = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<{ start: number; end: number } | null>(null);
  const [guide, setGuide] = useState('');
  const [job, setJob] = useState<{ start: number; end: number; original: string; result?: DialogResult } | null>(null);
  const [dialog, setDialog] = useState<{ promptId: string } | null>(null);
  const gen = useGeneration();
  const replacePrompts = prompts.filter((p) => p.kind === 'replace');
  const beats = scene.beats || [];

  const track = (el: HTMLTextAreaElement | null, at: number) => {
    // Only the focused textarea changes the selection: typing a guide in the toolbar (or the phone keyboard
    // opening and closing) must not clear it.
    if (!el || document.activeElement !== el) return;
    ta.current = el;
    base.current = at;
    caret.current = { blockId: block.id, pos: at + el.selectionStart };
    setSel(el.selectionEnd > el.selectionStart ? { start: at + el.selectionStart, end: at + el.selectionEnd } : null);
  };
  useLayoutEffect(() => {
    if (!goto) return;
    const p = pieces.find((x): x is TextPiece => x.type === 'text' && goto.start >= x.at && goto.start <= x.at + x.value.length);
    const el = p && box.current?.querySelector<HTMLTextAreaElement>(`[data-piece="${pieces.indexOf(p)}"] textarea`);
    if (!p || !el) return; // the fold is still opening
    el.focus({ preventScroll: true });
    el.setSelectionRange(goto.start - p.at, Math.min(goto.end - p.at, p.value.length));
    if (goto.scroll) {
      const y = el.getBoundingClientRect().top + caretOffset(el, goto.start - p.at).top;
      document.querySelector('.main-content')?.scrollBy({ top: y - window.innerHeight / 3, behavior: 'smooth' });
    }
    onArrived();
  });
  /** Arrow keys at the very start or end of a field go on to the next one, past the fold. */
  const crossFold = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || el.selectionStart !== el.selectionEnd) return;
    const down = (e.key === 'ArrowDown' || e.key === 'ArrowRight') && el.selectionEnd === el.value.length;
    const up = (e.key === 'ArrowUp' || e.key === 'ArrowLeft') && el.selectionStart === 0;
    if (!down && !up) return;
    const all = [...(box.current?.querySelectorAll<HTMLTextAreaElement>('.script-field > textarea') || [])];
    const next = all[all.indexOf(el) + (down ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
    const pos = down ? 0 : next.value.length;
    next.setSelectionRange(pos, pos);
  };
  // The toolbar stays until you click somewhere else (outside it and this text) or press Escape.
  useEffect(() => {
    if (!sel) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || bar.current?.contains(t) || t === ta.current || t.closest?.('.modal-backdrop')) return;
      setSel(null);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !dialog) setSel(null); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [!!sel, dialog]);
  // Put the toolbar just above the highlighted text (below it when that would hide under the top bar).
  useLayoutEffect(() => {
    const el = ta.current, b = bar.current;
    if (!sel || !el || !b) return;
    const start = caretOffset(el, sel.start - base.current), end = caretOffset(el, sel.end - base.current);
    const fieldTop = el.offsetTop + ((el.offsetParent as HTMLElement | null)?.closest<HTMLElement>('.piece')?.offsetTop || 0);
    const h = b.offsetHeight, w = b.offsetWidth;
    const above = fieldTop + start.top - h - 6;
    const header = document.querySelector('.write-tools')?.getBoundingClientRect().bottom ?? 56;
    const below = el.getBoundingClientRect().top + start.top - h - 6 < header + 4;
    b.style.top = `${below ? fieldTop + end.top + end.height + 6 : above}px`;
    const pw = (el.offsetParent as HTMLElement | null)?.clientWidth ?? el.clientWidth;
    b.style.left = `${Math.max(0, Math.min(pw - w, el.offsetLeft + start.left - 24))}px`;
  }, [sel?.start, sel?.end, !!job]);

  const reqFor = (r: DialogResult, range: { start: number; end: number }) => ({
    novelId: novel.id, promptId: r.promptId, inputs: r.inputs, model: r.model || undefined, context: r.context,
    task: { kind: 'replace' as const, sceneId: scene.id, blockId: block.id, start: range.start, end: range.end },
  });

  const run = async (r: DialogResult, range = sel || job) => {
    if (!range) return;
    setDialog(null);
    setJob({ start: range.start, end: range.end, original: block.text.slice(range.start, range.end), result: r });
    await saveNow();
    await gen.run(reqFor(r, range));
  };

  const quick = (p: Prompt) => run({ promptId: p.id, inputs: guidedInputs(p, guide), model: '', context: [] });

  const apply = () => {
    if (!job) return;
    // Keep the whitespace that surrounded the selection so words don't run together.
    const lead = job.original.match(/^\s*/)![0], trail = job.original.match(/\s*$/)![0];
    const text = lead + gen.content.trim() + trail;
    ops.edit(scene.id, (s) => {
      const b = s.blocks.find((x) => x.id === block.id) as TextBlock | undefined;
      if (!b) return;
      // Use the stored range if the text there is unchanged, otherwise find the original passage.
      if (b.text.slice(job.start, job.end) === job.original) b.text = b.text.slice(0, job.start) + text + b.text.slice(job.end);
      else if (b.text.includes(job.original)) b.text = b.text.replace(job.original, text);
    });
    setJob(null); gen.reset(); setGuide('');
  };

  const assign = (value: string) => {
    if (!sel) return;
    if (value === 'new') {
      const first = block.text.slice(sel.start, sel.end).trim().split(/(?<=[.!?])\s/)[0].slice(0, 140);
      const id = beatOps.addBeat(first);
      beatOps.assign(block.id, sel.start, sel.end, id);
      onNewBeat(id);
    } else beatOps.assign(block.id, sel.start, sel.end, value === 'none' ? undefined : value);
    setSel(null);
  };

  return (
    <div id={`blk-${block.id}`} ref={box} className={`text-block ${block.beatId ? 'in-beat' : ''} ${flashing ? 'flash-section' : ''}`}
      style={{ ['--beat' as string]: color }}>
      {tag && <button className="beat-tag" title={`Beat ${tag.no}: ${tag.text}`} onClick={onTag}>{tag.no}</button>}
      {sel && !job && (
        <div className="sel-toolbar" ref={bar}>
          <input className="guide-input" placeholder="Guide it (optional) – e.g. more tension, add her fear…" value={guide}
            onChange={(e) => setGuide(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && replacePrompts[0]) { e.preventDefault(); quick(replacePrompts[0]); } }} />
          {replacePrompts.map((p) => <button key={p.id} className="btn tiny" onMouseDown={(e) => e.preventDefault()} onClick={() => quick(p)} title={guide.trim() ? `${p.name}, guided` : `${p.name} (auto)`}>{p.name}</button>)}
          <button className="btn tiny ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => setDialog({ promptId: replacePrompts[0]?.id })}>Tweak…</button>
          <select className="beat-assign" value="" onChange={(e) => assign(e.target.value)} title="Ascribe the highlighted paragraphs to a beat">
            <option value="">∿ Beat…</option>
            {beats.map((b, i) => <option key={b.id} value={b.id}>{i + 1}. {b.text.slice(0, 60) || '(untitled)'}</option>)}
            <option value="new">＋ New beat from selection</option>
            {block.beatId && <option value="none">Remove from beat</option>}
          </select>
          <span className="muted tiny">{block.text.slice(sel.start, sel.end).split(/\s+/).filter(Boolean).length} words</span>
          <button className="btn tiny ghost" title="Close (Esc)" onClick={() => setSel(null)}>✕</button>
        </div>
      )}
      {pieces.map((p, i) => {
        if (p.type === 'fold') return <FoldBar key={p.key} region={p.region} first={p.first} onOpen={() => onOpen(p.region)} onPick={(o) => onPick(p.region, o)} />;
        // Nothing between two folded answers; between other folds, a place to add text.
        if (p.gap && pieces.length > 1 && openGap !== p.key) {
          if (p.after?.kind === 'option' && p.before) return null;
          return <button key={p.key} className="fold-gap" title="Write here" onClick={() => { setOpenGap(p.key); }}>＋ write here</button>;
        }
        const line = block.text.slice(0, p.at).split('\n').length - 1;
        return (
          <div key={p.key} className="piece" data-piece={i}>
            <ScriptField
              novel={novel}
              looks={looks?.slice(line, line + p.value.split('\n').length)}
              className="prose"
              placeholder={block.beatId ? 'Write this beat…' : 'Start writing…'}
              autoFocus={openGap === p.key}
              value={p.value}
              onFold={onFold}
              onChange={(v) => {
                const el = document.activeElement instanceof HTMLTextAreaElement ? document.activeElement : null;
                onEdit(block, p, v, el && el.value === v ? el.selectionStart : v.length);
                track(el, p.at);
              }}
              onKeyDown={crossFold}
              onSelect={(e) => track(e.currentTarget, p.at)}
              onKeyUp={(e) => track(e.currentTarget, p.at)}
              onClick={(e) => track(e.currentTarget, p.at)}
              onBlur={(e) => { caret.current = { blockId: block.id, pos: p.at + e.currentTarget.selectionStart }; if (openGap === p.key) setOpenGap(''); }}
            />
          </div>
        );
      })}
      {dialog && sel && (
        <GenerateDialog kind="replace" title="Rewrite selection" initial={{ promptId: dialog.promptId, inputs: guidedInputs(prompts.find((p) => p.id === dialog.promptId)!, guide) }}
          buildRequest={(r) => reqFor(r, sel)} onGenerate={(r) => run(r, sel)} onClose={() => setDialog(null)} />
      )}
      {job && (
        <div className="gen-result docked">
          <div className="muted tiny">Original: “{job.original.length > 160 ? job.original.slice(0, 160) + '…' : job.original}”{guide.trim() ? ` · guided: “${guide.trim()}”` : ' · auto'}</div>
          <Reasoning text={gen.reasoning} busy={gen.busy && !gen.content} />
          {gen.error && <div className="alert">{gen.error}</div>}
          <div className="gen-text prose-preview">{gen.content || (gen.busy ? <span className="muted">Writing…</span> : null)}</div>
          <div className="gen-actions">
            {gen.busy ? <button className="btn small" onClick={gen.stop}>Stop</button> : (
              <>
                <button className="btn small primary" disabled={!gen.content} onClick={apply}>✓ Replace</button>
                <button className="btn small" onClick={() => job.result && run(job.result, job)}>↻ Retry</button>
                <button className="btn small ghost" onClick={() => { setJob(null); gen.reset(); }}>✕ Discard</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- side panel: summary + beats ----------

function ClampedSummary({ scene }: { scene: Scene }) {
  const ops = useSceneOps();
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const long = scene.summary.length > 180 || scene.summary.split('\n').length > 3;
  return (
    <div className="gutter-section">
      <AutoTextarea className={`input bare summary small ${long && !open && !focused ? 'clamped' : ''}`} placeholder="Add summary…" value={scene.summary}
        onChange={(v) => ops.edit(scene.id, (s) => { s.summary = v; })} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
      {long && !focused && <button className="link-btn" onClick={() => setOpen(!open)}>{open ? 'Show less ▴' : 'Show more ▾'}</button>}
    </div>
  );
}

function BeatPanel({ scene, open, setOpen, onJump, onAdd }: {
  scene: Scene;
  open: { id: string; mode: 'edit' | 'ai' } | null;
  setOpen: (o: { id: string; mode: 'edit' | 'ai' } | null) => void;
  onJump: (beatId: string) => boolean;
  onAdd: (text: string, mode: 'edit' | 'ai') => void;
}) {
  const [all, setAll] = useState(false);
  const beats = scene.beats || [];
  const blocks = textBlocks(scene);
  const ops = useSceneOps();
  const parts = useMemo(() => sceneParts(scene), [scene]);
  return (
    <div className="gutter-section beat-shortcuts">
      <div className="gutter-head">
        <span>Beats{beats.length ? ` · ${beats.length}` : ''}</span>
        <div className="grow" />
        {beats.length > 0 && <button className="link-btn" onClick={() => setAll(!all)}>{all ? 'Shrink ▴' : 'Expand all ▾'}</button>}
        <button className="link-btn" onClick={() => onAdd('', 'edit')}>+ Beat</button>
      </div>
      {!beats.length && <div className="muted tiny">No beats yet. Highlight text and choose “∿ Beat…”, add one here, or add beats from a chat reply.</div>}
      <ol>
        {beats.map((b, i) => {
          const isOpen = open?.id === b.id;
          const hasText = blocks.some((x) => x.beatId === b.id);
          const at = parts.findIndex((p) => p.beatIds.includes(b.id));
          return (
            <li key={b.id} className={`beat-item ${isOpen ? 'open' : ''}`}>
              <div className="beat-row" onClick={() => { if (!onJump(b.id)) setOpen({ id: b.id, mode: 'edit' }); }} title={hasText ? 'Jump to this beat in the text' : 'No text assigned yet'}>
                <span className="beat-dot" style={{ background: beatColor(scene, b.id) }}>{i + 1}</span>
                <span className={all || isOpen ? 'beat-summary' : 'beat-summary clamp2'}>{b.text.trim() || <i className="muted">(no summary yet)</i>}</span>
              </div>
              <div className="beat-actions">
                {!hasText && <span className="muted tiny">no text yet</span>}
                <button className="link-btn" onClick={() => setOpen(isOpen && open?.mode === 'edit' ? null : { id: b.id, mode: 'edit' })}>Edit</button>
                <button className="link-btn" onClick={() => setOpen(isOpen && open?.mode === 'ai' ? null : { id: b.id, mode: 'ai' })}>✦ Write with AI</button>
                <span className="beat-move">
                  <button className="link-btn" title="Move this beat and its text up" aria-label="Move beat up" disabled={at <= 0} onClick={() => ops.movePart(scene.id, parts[at].id, -1)}>↑</button>
                  <button className="link-btn" title="Move this beat and its text down" aria-label="Move beat down" disabled={at < 0 || at === parts.length - 1} onClick={() => ops.movePart(scene.id, parts[at].id, 1)}>↓</button>
                </span>
              </div>
              {isOpen && open!.mode === 'edit' && <BeatEdit scene={scene} beat={b} onClose={() => setOpen(null)} />}
              {isOpen && open!.mode === 'ai' && <BeatAI scene={scene} beat={b} onDone={() => { setOpen(null); onJump(b.id); }} />}
            </li>
          );
        })}
      </ol>
      <button className="link-btn" onClick={() => onAdd('Continue the story.', 'ai')}>✦ Continue the story with a new beat</button>
    </div>
  );
}

function BeatEdit({ scene, beat, onClose }: { scene: Scene; beat: Beat; onClose: () => void }) {
  const beatOps = useBeatOps(scene.id);
  return (
    <div className="beat-edit">
      <AutoTextarea className="input small" autoFocus placeholder="What happens in this beat (its summary)…" value={beat.text} onChange={(v) => beatOps.setBeat(beat.id, (b) => { b.text = v; })} />
      <div className="row wrap">
        <button className="btn tiny ghost danger" onClick={() => { if (confirm('Delete this beat? Its text stays in the scene, just no longer assigned.')) { beatOps.removeBeat(beat.id); onClose(); } }}>Delete beat</button>
        <div className="grow" />
        <button className="btn tiny" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}

function BeatAI({ scene, beat, onDone }: { scene: Scene; beat: Beat; onDone: () => void }) {
  const beatOps = useBeatOps(scene.id);
  const { novel, saveNow } = useWorkspace();
  const { prompts } = useApp();
  const gen = useGeneration();
  const [dialog, setDialog] = useState(false);
  const [model, setModel] = useState('');
  const last = useRef<DialogResult | null>(null);
  const beatPrompts = prompts.filter((p) => p.kind === 'beat');
  const promptId = beat.promptId && beatPrompts.some((p) => p.id === beat.promptId) ? beat.promptId : beatPrompts[0]?.id;

  const warnings = useMemo(() => {
    const w: string[] = [];
    const flat = flatScenes(novel);
    const idx = flat.findIndex((f) => f.scene.id === scene.id);
    const missing = flat.slice(0, idx).filter((f) => f.scene.includeInAI !== false && !f.scene.summary.trim());
    if (missing.length) w.push(`${missing.length} earlier scene(s) have no summary, so the AI won't know what happened there.`);
    if (beat.text.trim() && novel.codex.length && !mentions(novel.codex, beat.text).length) w.push('The beat mentions no codex entries; use names so the AI gets their details.');
    return w;
  }, [novel, scene.id, beat.text]);

  const req = (r: DialogResult) => ({
    novelId: novel.id, promptId: r.promptId, inputs: r.inputs, model: r.model || undefined, context: r.context,
    task: { kind: 'beat' as const, sceneId: scene.id, beatId: beat.id },
  });
  const run = async (r: DialogResult) => {
    last.current = r;
    setDialog(false);
    await saveNow();
    await gen.run(req(r));
  };
  const quickRun = () => {
    const p = prompts.find((x) => x.id === promptId);
    run({ promptId: promptId!, inputs: { ...defaultInputs(p), Words: beat.words || '400' }, model, context: beat.context || [] });
  };

  return (
    <div className="beat-ai">
      <AutoTextarea className="input small" placeholder="What should happen in this beat…" value={beat.text} onChange={(v) => beatOps.setBeat(beat.id, (b) => { b.text = v; })} />
      <div className="beat-tools">
        {['200', '400', '600'].map((w) => <button key={w} className={(beat.words || '400') === w ? 'chip toggle on' : 'chip toggle'} onClick={() => beatOps.setBeat(beat.id, (b) => { b.words = w; })}>{w}</button>)}
        <input className="input inline tiny words-input" placeholder="words" value={['200', '400', '600'].includes(beat.words || '400') ? '' : beat.words} onChange={(e) => beatOps.setBeat(beat.id, (b) => { b.words = e.target.value.replace(/\D/g, '') || '400'; })} />
      </div>
      <ContextPicker value={beat.context || []} onChange={(c) => beatOps.setBeat(beat.id, (b) => { b.context = c; })} />
      {!!warnings.length && <ul className="warnings">{warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      <div className="beat-run">
        <select className="input inline tiny" value={promptId} onChange={(e) => beatOps.setBeat(beat.id, (b) => { b.promptId = e.target.value; })}>
          {beatPrompts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <ModelSelect value={model} onChange={setModel} />
      </div>
      <div className="beat-run">
        <button className="btn primary small" disabled={gen.busy || !beat.text.trim()} onClick={quickRun}>▶ Generate</button>
        <button className="btn small" onClick={() => setDialog(true)}>Tweak…</button>
      </div>
      {dialog && (
        <GenerateDialog kind="beat" initial={{ promptId, inputs: { ...defaultInputs(prompts.find((p) => p.id === promptId)), Words: beat.words || '400' }, model, context: beat.context || [] }}
          buildRequest={req} onGenerate={run} onClose={() => setDialog(false)} />
      )}
      {(gen.busy || gen.content || gen.error) && (
        <div className="gen-result">
          {gen.meta && <div className="muted tiny">Codex: {gen.meta.codex.length ? gen.meta.codex.join(', ') : 'none'}</div>}
          <Reasoning text={gen.reasoning} busy={gen.busy && !gen.content} />
          {gen.error && <div className="alert">{gen.error}</div>}
          <div className="gen-text prose-preview small-prose">{gen.content || (gen.busy ? <span className="muted">Writing…</span> : null)}</div>
          <div className="gen-actions">
            {gen.busy ? <button className="btn small" onClick={gen.stop}>■ Stop</button> : (
              <>
                <button className="btn small primary" disabled={!gen.content} onClick={() => { beatOps.appendToBeat(beat.id, gen.content.trim()); gen.reset(); onDone(); }}>✓ Add to beat</button>
                <button className="btn small" onClick={() => (last.current ? run(last.current) : quickRun())}>↻</button>
                <button className="btn small ghost" onClick={() => gen.reset()}>✕</button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- side panel: choices (branching stories) ----------

/** The scene's events and choices as a short list: click one to go to it in the text, ▾ for its details and editor. */
function SceneChoices({ scene, onJump }: { scene: Scene; onJump: (line: number) => void }) {
  const { novel } = useWorkspace();
  const parsed = useMemo(() => parseScene(scene), [scene]);
  const { choices, endings, events } = parsed;
  const graph = useMemo(() => storyGraph(novel), [novel]);
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ kind: 'choice'; choice: ChoicePoint | null } | { kind: 'event'; event: StoryEvent | null } | null>(null);
  if (!hasBranching(novel)) return null;

  const items: { line: number; label: ReactNode; inside: boolean; card?: ReactNode }[] = [
    ...events.map((ev) => ({ line: ev.line, inside: ev.parent >= 0, label: <><span className="br-event-icon">⚑</span> if {fmtCond(ev.cond)}</>,
      card: <EventCard ev={ev} graph={graph} compact onEdit={() => setEditing({ kind: 'event', event: ev })} /> })),
    ...choices.map((c) => ({ line: c.line, inside: c.event >= 0, label: <><span className="br-fork">⑂</span> {c.no} {c.title}{c.missingContinue ? ' ⚠' : ''}</>,
      card: <ChoiceCard choice={c} graph={graph} events={events} compact onEdit={() => setEditing({ kind: 'choice', choice: c })} /> })),
    ...endings.map((e) => ({ line: e.line, inside: false, label: <>★ End · {e.title}</> })),
  ].sort((x, y) => x.line - y.line);

  return (
    <div className="gutter-section gutter-choices">
      <div className="gutter-head">
        <span>Choices{choices.length ? ` · ${choices.length}` : ''}{events.length ? ` · ${events.length} if` : ''}</span>
        <div className="grow" />
        <button className="link-btn" onClick={() => setEditing({ kind: 'choice', choice: null })} title="Add a choice at the end of this scene">+ Choice</button>
        <button className="link-btn" onClick={() => setEditing({ kind: 'event', event: null })} title="Add an event: story that only plays when a condition holds">+ Event</button>
      </div>
      {!items.length && <div className="muted tiny">No choices in this scene.</div>}
      {items.map((x) => (
        <div key={x.line} className={x.inside ? 'branch-item inside' : 'branch-item'}>
          <div className="branch-row">
            <button className="branch-name" title="Go to it in the text" onClick={() => onJump(x.line)}>{x.label}</button>
            {x.card && <button className="link-btn" aria-expanded={open === x.line} title="Details and editing" onClick={() => setOpen(open === x.line ? null : x.line)}>{open === x.line ? '▴' : '▾'}</button>}
          </div>
          {open === x.line && x.card}
        </div>
      ))}
      {editing?.kind === 'choice' && <ChoiceEditor scene={scene} choice={editing.choice} graph={graph} nextNo={graph.choiceCount + 1} onClose={() => setEditing(null)} />}
      {editing?.kind === 'event' && <EventEditor scene={scene} event={editing.event} graph={graph} onClose={() => setEditing(null)} />}
    </div>
  );
}
