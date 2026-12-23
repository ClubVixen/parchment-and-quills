import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspace } from '../views/Workspace';
import { chapterNumber } from '../util';
import { bookDocx, chapterDocx, chapterName, codexDocx, entryDocx, entryName, fileName, saveFile, zipDocs } from '../docx';

type What = 'book' | 'chapter' | 'chapters' | 'entry' | 'codex' | 'entries';

/** Save the story or the codex as Word (.docx) files. */
export function ExportDialog({ entryId, onClose }: { entryId?: string; onClose: () => void }) {
  const { novel } = useWorkspace();
  const chapters = novel.acts.flatMap((a) => a.chapters);
  const entries = [...novel.codex].sort((a, b) => entryName(a).localeCompare(entryName(b)));
  const [what, setWhat] = useState<What>(entryId ? 'entry' : 'book');
  const [chapterId, setChapterId] = useState(chapters[0]?.id || '');
  const [codexId, setCodexId] = useState(entryId || entries[0]?.id || '');
  const [sceneTitles, setSceneTitles] = useState(false);
  const [notes, setNotes] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');

  const chapter = chapters.find((c) => c.id === chapterId);
  const entry = entries.find((e) => e.id === codexId);
  const story = what === 'book' || what === 'chapter' || what === 'chapters';
  const zip = what === 'chapters' || what === 'entries';
  const name = what === 'book' ? novel.title : what === 'chapter' ? (chapter ? `${novel.title} - ${chapterName(novel, chapter)}` : '')
    : what === 'chapters' ? `${novel.title} - Chapters` : what === 'entry' ? (entry ? entryName(entry) : '') : what === 'codex' ? `${novel.title} - Codex` : `${novel.title} - Codex entries`;
  const file = name ? `${fileName(name)}.${zip ? 'zip' : 'docx'}` : '';

  const save = () => {
    setError('');
    try {
      const o = { sceneTitles, notes };
      const data = what === 'book' ? bookDocx(novel, o)
        : what === 'chapter' ? chapterDocx(novel, chapterId, o)
        : what === 'chapters' ? zipDocs(chapters.map((c) => ({ name: `${novel.title} - ${chapterName(novel, c)}`, data: chapterDocx(novel, c.id, o) })))
        : what === 'entry' ? entryDocx(novel, entry!, o)
        : what === 'codex' ? codexDocx(novel, o)
        : zipDocs(entries.map((e) => ({ name: entryName(e), data: entryDocx(novel, e, o) })));
      saveFile(file, data);
      setSaved(file);
    } catch (e) { setError(`Could not make the file: ${(e as Error).message}`); }
  };
  const option = (value: What, label: string, hint: string, disabled = false) => (
    <label className={`export-option ${what === value ? 'on' : ''}`}>
      <input type="radio" name="export" checked={what === value} disabled={disabled} onChange={() => { setWhat(value); setSaved(''); }} />
      <span><b>{label}</b> <span className="muted small">{hint}</span></span>
    </label>
  );

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal export" role="dialog" aria-label="Export to Word" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Export to Word</h2><button className="btn ghost" onClick={onClose}>× Close</button></div>
        <div className="modal-body form">
          <div className="field">
            <div className="field-head"><b>Story</b></div>
            {option('book', 'Whole book', 'one file', !chapters.length)}
            {option('chapter', 'One chapter', '', !chapters.length)}
            {what === 'chapter' && (
              <select className="input" aria-label="Chapter" value={chapterId} onChange={(e) => { setChapterId(e.target.value); setSaved(''); }}>
                {chapters.map((c) => <option key={c.id} value={c.id}>Chapter {chapterNumber(novel, c.id)}{c.title ? `: ${c.title}` : ''}</option>)}
              </select>
            )}
            {option('chapters', 'Every chapter', 'a file each, in a .zip', !chapters.length)}
          </div>
          <div className="field">
            <div className="field-head"><b>Codex</b></div>
            {option('entry', 'One entry', '', !entries.length)}
            {what === 'entry' && (
              <select className="input" aria-label="Codex entry" value={codexId} onChange={(e) => { setCodexId(e.target.value); setSaved(''); }}>
                {entries.map((e) => <option key={e.id} value={e.id}>{entryName(e)}</option>)}
              </select>
            )}
            {option('codex', 'Whole codex', 'one file', !entries.length)}
            {option('entries', 'Every entry', 'a file each, in a .zip', !entries.length)}
          </div>
          {story ? <label className="check"><input type="checkbox" checked={sceneTitles} onChange={(e) => setSceneTitles(e.target.checked)} /> Include scene titles</label>
            : <label className="check"><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> Include private notes</label>}
          <div className="muted small">Opens in Word, Google Docs and the free LibreOffice Writer.</div>
          {error && <div className="alert">{error}</div>}
        </div>
        <div className="modal-foot">
          <span className="small grow export-file" aria-live="polite">{saved ? `✓ Saved to your downloads: ${saved}` : file}</span>
          <button className="btn primary" disabled={!file} onClick={save}>⤓ Export</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
