import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useWorkspace } from '../views/Workspace';
import { hasBranching } from '../branching';
import { chapterNumber, sceneWords } from '../util';
import { applyImport, guessChapter, guessScenes, importProblems, readChapters, type DocChapter, type PartResult } from '../docximport';
import { ProseDiff } from './Changes';

type Source = { file: string; chapters: DocChapter[]; index: number; chapterId: string; targets: string[] };

const count = (n: number, what: string) => `${n} line${n === 1 ? '' : 's'} ${what}`;
const summary = (r: PartResult) => r.kind === 'skip' ? 'Not imported' : r.kind === 'same' ? 'No changes'
  : [r.kind === 'new' && 'New scene', r.renamed && `title becomes “${r.renamed}”`, r.changed && count(r.changed, 'edited'), r.added && count(r.added, 'new'), r.removed && count(r.removed, 'removed')].filter(Boolean).join(' · ');

/** Update a chapter from a Word (.docx) file, after a preview of every change. */
export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { novel, update, saveNow } = useWorkspace();
  const [src, setSrc] = useState<Source | null>(null);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const chapters = novel.acts.flatMap((a) => a.chapters);
  const chapter = src && chapters.find((c) => c.id === src.chapterId);
  const parts = src?.chapters[src.index].parts;

  const read = async (file?: File) => {
    if (!file) return;
    setError(''); setDone(''); setSrc(null); setOpen({});
    try {
      const list = await readChapters(file);
      if (!list.length) throw new Error('There is no text in this file.');
      if (!chapters.length) throw new Error('This book has no chapter yet. Add one in Plan first.');
      pick(file.name, list, 0);
    } catch (e) { setError((e as Error).message); }
  };
  const pick = (file: string, list: DocChapter[], index: number, chapterId = guessChapter(novel, list[index])) => {
    setOpen({});
    setSrc({ file, chapters: list, index, chapterId, targets: guessScenes(chapters.find((c) => c.id === chapterId)!, list[index].parts) });
  };

  // The import, tried on a copy of the book.
  const plan = useMemo(() => {
    if (!src || done || !novel.acts.some((a) => a.chapters.some((c) => c.id === src.chapterId))) return null;
    const draft = structuredClone(novel);
    const results = applyImport(draft, src.chapterId, src.chapters[src.index].parts, src.targets);
    return { results, problems: hasBranching(novel) || hasBranching(draft) ? importProblems(novel, draft) : [] };
  }, [novel, src, done]);

  const used = src?.targets.filter((t) => t && t !== 'skip') || [];
  const twice = new Set(used).size < used.length;
  const changes = plan?.results.filter((r) => r.kind === 'changed' || r.kind === 'new').length || 0;
  const untouched = chapter ? chapter.scenes.filter((s) => sceneWords(s) && !used.includes(s.id)) : [];
  const beats = !!chapter && !!plan?.results.some((r) => r.kind === 'changed' && chapter.scenes.find((s) => s.id === r.sceneId)?.beats?.length);

  const save = async () => {
    if (!src || !parts) return;
    setBusy(true); setError('');
    try {
      await saveNow();
      await api.snapshot(novel.id, `Before importing ${src.file}`);
      update((n) => { applyImport(n, src.chapterId, parts, src.targets); });
      setDone(`✓ ${changes} scene${changes === 1 ? '' : 's'} updated from ${src.file}. The old text is in ⟲ History.`);
    } catch (e) { setError(`Could not save a history version first, so nothing was changed: ${(e as Error).message}`); }
    setBusy(false);
  };

  return createPortal(
    <div className="modal-backdrop" onClick={() => { if (!src || done) onClose(); }}>
      <div className="modal wide import" role="dialog" aria-label="Import from Word" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Import from Word</h2><button className="btn ghost" onClick={onClose}>× Close</button></div>
        <div className="modal-body form">
          {error && <div className="alert">{error}</div>}
          {done ? <p aria-live="polite">{done}</p> : !src || !plan || !parts ? (
            <>
              <label className={`import-drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
                <input type="file" accept=".docx" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
                <b>Choose a .docx file, or drop it here</b>
                <span className="muted small">You see every change before anything is replaced.</span>
              </label>
              <p className="muted small">Export a chapter, edit it in Word, LibreOffice or Google Docs, then bring it back here. Keep the <code>* * *</code> lines: they separate the scenes.</p>
            </>
          ) : (
            <>
              <div className="row">
                {src.chapters.length > 1 && (
                  <label className="grow">From the file
                    <select className="input" value={src.index} onChange={(e) => pick(src.file, src.chapters, Number(e.target.value))}>
                      {src.chapters.map((c, i) => <option key={i} value={i}>{c.name || `Part ${i + 1}`}</option>)}
                    </select>
                  </label>
                )}
                <label className="grow">Update this chapter
                  <select className="input" value={src.chapterId} onChange={(e) => pick(src.file, src.chapters, src.index, e.target.value)}>
                    {chapters.map((c) => <option key={c.id} value={c.id}>Chapter {chapterNumber(novel, c.id)}{c.title ? `: ${c.title}` : ''}</option>)}
                  </select>
                </label>
              </div>
              {parts.map((p, i) => {
                const r = plan.results[i];
                return (
                  <div key={i} className="import-part">
                    <div className="import-part-head">
                      <span className="small">Scene {i + 1} of the file →</span>
                      <select className="input" aria-label={`Where scene ${i + 1} of the file goes`} value={src.targets[i]} onChange={(e) => setSrc({ ...src, targets: src.targets.map((t, k) => (k === i ? e.target.value : t)) })}>
                        {chapter!.scenes.map((s, k) => <option key={s.id} value={s.id}>Scene {k + 1}{s.title ? `: ${s.title}` : ''}</option>)}
                        <option value="">＋ New scene</option>
                        <option value="skip">Don't import</option>
                      </select>
                      <span className="muted small">{summary(r)}</span>
                      {(r.kind === 'changed' || r.kind === 'new') && <button className="btn small" aria-expanded={!!open[i]} onClick={() => setOpen({ ...open, [i]: !open[i] })}>{open[i] ? 'Hide' : 'Show'} changes</button>}
                    </div>
                    {r.kind === 'skip' ? <p className="muted tiny">{p.lines[0]}</p> : open[i] && <ProseDiff before={r.before || ''} after={r.after || ''} className="prose-diff small" />}
                  </div>
                );
              })}
              {untouched.length > 0 && <p className="muted small">Not in the file, so left as {untouched.length === 1 ? 'it is' : 'they are'}: {untouched.map((s) => s.title || 'an untitled scene').join(', ')}.</p>}
              {beats && <p className="muted small">Text stays with its beat. The beat and scene summaries aren't in the file, so check that they still fit.</p>}
            </>
          )}
        </div>
        {plan && (twice || plan.problems.length > 0) && (
          <div className="ro-report" aria-live="polite">
            {twice && <div>⚠ Two scenes of the file go to the same scene. Pick a different one for each.</div>}
            {plan.problems.map((m) => <div key={m}>⚠ {m}</div>)}
          </div>
        )}
        {(plan || done) && (
          <div className="modal-foot">
            <span className="muted small grow export-file">{done ? '' : changes ? 'A history version is saved first.' : 'Nothing to change: the file says the same as the book.'}</span>
            {done ? <button className="btn primary" onClick={onClose}>Done</button> : (
              <>
                <button className="btn" disabled={busy} onClick={() => setSrc(null)}>Other file</button>
                <button className="btn primary" disabled={busy || twice || !changes} onClick={save}>{plan!.problems.length ? 'Import anyway' : '⤒ Update chapter'}</button>
              </>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
