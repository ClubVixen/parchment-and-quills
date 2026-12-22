import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useWorkspace } from '../views/Workspace';
import type { Novel, Scene } from '../types';
import { beatColor, chapterNumber, sceneWords } from '../util';
import { hasBranching, parseScene } from '../branching';
import { applyMove, orderReport, sceneParts, type Move, type ScenePart } from '../reorder';

type Drag = { kind: 'scene'; sceneId: string } | { kind: 'part'; sceneId: string; partId: string };

const snippet = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 110);

/** Drag (or ↑ ↓) scenes and what is inside them into a new order. Nothing changes in the book until Save. */
export function ReorderDialog({ sceneId, onClose }: { sceneId?: string; onClose: () => void }) {
  const { novel, update, saveNow } = useWorkspace();
  // Every step is kept as a whole draft book, so Undo is just the step before.
  const [steps, setSteps] = useState<{ draft: Novel; moves: Move[] }[]>([{ draft: novel, moves: [] }]);
  const { draft, moves } = steps[steps.length - 1];
  const [open, setOpen] = useState<Record<string, boolean>>(sceneId ? { [sceneId]: true } : {});
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState('');
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const body = useRef<HTMLDivElement>(null);
  const branching = hasBranching(novel);
  const report = useMemo(() => (branching && moves.length ? orderReport(novel, draft) : { problems: [], notes: [] }), [novel, draft, moves.length, branching]);

  useEffect(() => { if (sceneId) body.current?.querySelector(`[data-scene="${sceneId}"]`)?.scrollIntoView({ block: 'center' }); }, [sceneId]);
  useEffect(() => { if (last) body.current?.querySelector(`[data-row="${last}"]`)?.scrollIntoView({ block: 'nearest' }); }, [draft, last]);

  const go = (m: Move) => {
    const next = structuredClone(draft);
    if (!applyMove(next, m)) return;
    setSteps([...steps, { draft: next, moves: [...moves, m] }]);
    setLast(m.kind === 'scene' ? m.sceneId : m.partId);
    if (m.kind === 'part') setOpen((o) => ({ ...o, [m.toSceneId]: true }));
  };
  const save = async () => {
    setBusy(true); setError('');
    try {
      await saveNow();
      await api.snapshot(novel.id, 'Before reordering');
      update((n) => { for (const m of moves) applyMove(n, m); });
      onClose();
    } catch (e) { setError(`Could not save a history version first, so nothing was moved: ${(e as Error).message}`); setBusy(false); }
  };
  const close = () => { if (!moves.length || confirm('Close without saving the new order?')) onClose(); };

  const chapters = draft.acts.flatMap((a) => a.chapters);
  const stepScene = (id: string, dir: -1 | 1) => {
    const ci = chapters.findIndex((c) => c.scenes.some((s) => s.id === id));
    const list = chapters[ci].scenes, i = list.findIndex((s) => s.id === id);
    if (list[i + dir]) return go({ kind: 'scene', sceneId: id, chapterId: chapters[ci].id, beforeId: dir < 0 ? list[i - 1].id : list[i + 2]?.id ?? null });
    const to = chapters[ci + dir];
    if (to) go({ kind: 'scene', sceneId: id, chapterId: to.id, beforeId: dir < 0 ? null : to.scenes[0]?.id ?? null });
  };
  /** Makes an element a place to drop on: scenes go before a scene, parts before a part. */
  const drop = (key: string, kind: Drag['kind'], move: (d: Drag) => Move) => ({
    onDragOver: (e: React.DragEvent) => { if (drag?.kind !== kind) return; e.preventDefault(); e.stopPropagation(); if (over !== key) setOver(key); },
    onDrop: (e: React.DragEvent) => { if (drag?.kind !== kind) return; e.preventDefault(); e.stopPropagation(); go(move(drag)); setDrag(null); setOver(''); },
  });
  const grab = (d: Drag) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => { e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); setDrag(d); },
    onDragEnd: () => { setDrag(null); setOver(''); },
  });
  const toPart = (toSceneId: string, beforeId: string | null) => (d: Drag): Move => ({ kind: 'part', sceneId: d.sceneId, partId: (d as { partId: string }).partId, toSceneId, beforeId });
  const toScene = (chapterId: string, beforeId: string | null) => (d: Drag): Move => ({ kind: 'scene', sceneId: d.sceneId, chapterId, beforeId });

  const partRow = (s: Scene, parts: ScenePart[], p: ScenePart, i: number) => {
    const beats = p.beatIds.map((id) => ({ no: s.beats!.findIndex((b) => b.id === id) + 1, beat: s.beats!.find((b) => b.id === id)! }));
    const key = `part:${p.id}`;
    return (
      <div key={p.id} data-row={p.id} className={`ro-part ${over === key ? 'over' : ''} ${last === p.id ? 'moved' : ''}`} {...grab({ kind: 'part', sceneId: s.id, partId: p.id })} {...drop(key, 'part', toPart(s.id, p.id))}>
        <span className="ro-grip" aria-hidden>⠿</span>
        <div className="grow">
          {beats.map(({ no, beat }) => <div key={beat.id} className="ro-beat"><span className="beat-dot" style={{ background: beatColor(s, beat.id) }}>{no}</span><span className="clamp2">{beat.text.trim() || '(beat without a summary)'}</span></div>)}
          <div className="muted tiny ro-snippet">{p.blocks.length ? `“${snippet(p.blocks.map((b) => b.text).join(' '))}…”` : 'no text yet'}</div>
          {p.tied.length > 0 && <div className="tiny ro-tied">🔗 Kept together by {p.tied.join(', ')}</div>}
        </div>
        <button className="icon-btn" aria-label="Move part up" title="Move up" disabled={i === 0} onClick={() => go({ kind: 'part', sceneId: s.id, partId: p.id, toSceneId: s.id, beforeId: parts[i - 1].id })}>↑</button>
        <button className="icon-btn" aria-label="Move part down" title="Move down" disabled={i === parts.length - 1} onClick={() => go({ kind: 'part', sceneId: s.id, partId: p.id, toSceneId: s.id, beforeId: parts[i + 2]?.id ?? null })}>↓</button>
      </div>
    );
  };

  return createPortal(
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide reorder" role="dialog" aria-label="Reorder scenes" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Reorder scenes</h2><button className="btn ghost" onClick={close}>× Close</button></div>
        <div className="modal-body" ref={body}>
          <p className="muted small">Drag a scene, or use its ↑ ↓. Open a scene with ▸ to move the beats and text inside it, also into another scene. Nothing changes until you save.</p>
          {draft.acts.map((act, ai) => (
            <div key={act.id}>
              <div className="ro-act">Act {ai + 1}{act.title ? `: ${act.title}` : ''}</div>
              {act.chapters.map((ch) => (
                <div key={ch.id} className="ro-chapter">
                  <div className="ro-chapter-title">Chapter {chapterNumber(draft, ch.id)}{ch.title ? `: ${ch.title}` : ''}</div>
                  {ch.scenes.map((s, si) => {
                    const key = `scene:${s.id}`;
                    const parts = open[s.id] ? sceneParts(s) : [];
                    const choices = branching ? parseScene(s).choices : [];
                    return (
                      <div key={s.id} data-scene={s.id} data-row={s.id} className={`ro-scene ${over === key ? 'over' : ''} ${last === s.id ? 'moved' : ''}`} {...drop(key, 'scene', toScene(ch.id, s.id))}>
                        <div className="ro-row" {...grab({ kind: 'scene', sceneId: s.id })}
                          onDragOver={drag?.kind === 'part' ? (e) => { e.preventDefault(); if (!open[s.id]) setOpen((o) => ({ ...o, [s.id]: true })); } : undefined}
                          onDrop={drag?.kind === 'part' ? (e) => { e.preventDefault(); go(toPart(s.id, sceneParts(s)[0]?.id ?? null)(drag)); setDrag(null); setOver(''); } : undefined}>
                          <span className="ro-grip" aria-hidden>⠿</span>
                          <button className="icon-btn" aria-expanded={!!open[s.id]} title="Show what is inside" onClick={() => setOpen((o) => ({ ...o, [s.id]: !o[s.id] }))}>{open[s.id] ? '▾' : '▸'}</button>
                          <span className="grow ro-title"><b>Scene {si + 1}</b> {s.title}{choices.map((c) => <span key={c.line} className="ro-choice" title={c.title}>⑂ {c.no || c.title}</span>)}</span>
                          <span className="muted tiny">{sceneWords(s).toLocaleString()} words</span>
                          <button className="icon-btn" aria-label={`Move scene ${s.title} up`} title="Move up" disabled={si === 0 && ch === chapters[0]} onClick={() => stepScene(s.id, -1)}>↑</button>
                          <button className="icon-btn" aria-label={`Move scene ${s.title} down`} title="Move down" disabled={si === ch.scenes.length - 1 && ch === chapters[chapters.length - 1]} onClick={() => stepScene(s.id, 1)}>↓</button>
                        </div>
                        {open[s.id] && (
                          <div className="ro-parts">
                            {parts.map((p, i) => partRow(s, parts, p, i))}
                            <div className={`ro-end ${over === `end:${s.id}` ? 'over' : ''}`} {...drop(`end:${s.id}`, 'part', toPart(s.id, null))}>{parts.length ? '' : 'Empty scene'}</div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div className={`ro-end ${over === `ch:${ch.id}` ? 'over' : ''}`} {...drop(`ch:${ch.id}`, 'scene', toScene(ch.id, null))}>{ch.scenes.length ? '' : 'No scenes'}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
        {(report.problems.length > 0 || report.notes.length > 0 || error) && (
          <div className="ro-report" aria-live="polite">
            {error && <div className="alert">{error}</div>}
            {report.problems.map((m) => <div key={m}>⚠ {m}</div>)}
            {report.notes.map((m) => <div key={m} className="muted">ⓘ {m}</div>)}
          </div>
        )}
        <div className="modal-foot">
          <span className="muted small grow">{moves.length ? `${moves.length} move${moves.length === 1 ? '' : 's'}${branching && !report.problems.length ? ' · choices and map OK' : ''}` : 'No changes yet'}</span>
          <button className="btn" disabled={!moves.length || busy} onClick={() => { setSteps(steps.slice(0, -1)); setLast(''); }}>↶ Undo</button>
          <button className="btn primary" disabled={!moves.length || busy} onClick={save}>{report.problems.length ? 'Save anyway' : 'Save order'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
