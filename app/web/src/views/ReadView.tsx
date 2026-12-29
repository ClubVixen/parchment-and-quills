import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fmtEffect, hasBranching, parseLines, storyGraph } from '../branching';
import { ChoiceCard, CondChips, EndingCard, FlagChip } from '../components/Choices';
import { useWorkspace } from './Workspace';
import type { Change } from '../types';
import type { SceneBranching } from '../branching';

const NO_BRANCHING: SceneBranching = { choices: [], endings: [], events: [], markers: [], sets: [], effects: [] };
import { ChangeButtons, newChaptersAfter, newScenesAfter, ProseDiff, sceneChanges } from '../components/Changes';
import { changeLabel, sceneWithChanges } from '../changes';
import { beatColor, chapterNumber, chapterWords, paragraphs, textBlocks, serializeScene } from '../util';
import { AudioPlayer } from '../components/Audio';
import { emphasis } from '../components/Markdown';

export const READ_FONTS = [
  { name: 'Open Sans', css: "'Open Sans', sans-serif" },
  { name: 'Source Serif 4', css: "'Source Serif 4', Georgia, serif" },
  { name: 'Lora', css: "'Lora', Georgia, serif" },
  { name: 'Merriweather', css: "'Merriweather', Georgia, serif" },
  { name: 'Literata', css: "'Literata', Georgia, serif" },
  { name: 'Georgia', css: 'Georgia, serif' },
  { name: 'Atkinson Hyperlegible', css: "'Atkinson Hyperlegible', sans-serif" },
  { name: 'Inter', css: 'Inter, sans-serif' },
  { name: 'Courier Prime', css: "'Courier Prime', 'Courier New', monospace" },
];

const SPACING = { single: { label: 'Single', lh: 1.4 }, onehalf: { label: '1.5', lh: 1.6 }, double: { label: 'Double', lh: 1.8 }, airy: { label: 'Extra', lh: 2.1 } };
const WIDTHS = { narrow: { label: 'Narrow', px: 640 }, medium: { label: 'Medium', px: 830 }, wide: { label: 'Wide', px: 1040 }, full: { label: 'Full', px: 0 } };
const THEMES = { light: 'Light', sepia: 'Sepia', dark: 'Dark' };

type Fmt = {
  font: string; size: number; spacing: keyof typeof SPACING; paragraphs: 'spaced' | 'indented';
  align: 'justify' | 'left'; width: keyof typeof WIDTHS; theme: keyof typeof THEMES; beats: boolean;
};
// FimFiction's default look: Open Sans 16px, 1.8 line height, blank line between paragraphs, justified, ~830px.
const DEFAULT_FMT: Fmt = { font: 'Open Sans', size: 16, spacing: 'double', paragraphs: 'spaced', align: 'justify', width: 'medium', theme: 'light', beats: false };

function loadFmt(): Fmt {
  try { return { ...DEFAULT_FMT, ...JSON.parse(localStorage.getItem('pq.read.fmt') || '{}') }; } catch { return DEFAULT_FMT; }
}

/** Distraction-free reading of the manuscript, one chapter or the whole book, with read-aloud. */
export function ReadView() {
  const { novel, readChapterId, focusScene, changes } = useWorkspace();
  const branching = hasBranching(novel);
  const [showAi, setShowAi] = useState(true);
  const chapterIds = novel.acts.flatMap((a) => a.chapters.map((c) => c.id));
  const chapters = novel.acts.flatMap((a, ai) => a.chapters.map((c) => ({ c, ai })));
  const [chapterId, setChapterId] = useState<string>(readChapterId || chapters[0]?.c.id || '');
  const [fmt, setFmt] = useState<Fmt>(loadFmt);
  const [menu, setMenu] = useState(false);
  const graph = useMemo(() => storyGraph(novel), [novel]);
  // A route chip in a choice opens that route's first chapter.
  const goRoute = (actId: string) => {
    const a = novel.acts.find((x) => x.id === actId);
    if (!a?.chapters[0]) return;
    setChapterId(a.chapters[0].id);
    document.querySelector('.main-content')?.scrollTo(0, 0);
  };
  const [listening, setListening] = useState(false);
  const [reading, setReading] = useState<number | null>(null);
  const [seek, setSeek] = useState<{ para: number; n: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (readChapterId) setChapterId(readChapterId); }, [readChapterId]);
  useEffect(() => { try { localStorage.setItem('pq.read.fmt', JSON.stringify(fmt)); } catch { /* storage unavailable */ } }, [fmt]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);
  useEffect(() => {
    if (reading == null) return;
    document.querySelector(`[data-para="${reading}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [reading]);
  const onPara = useCallback((p: number | null) => setReading(p), []);

  const set = <K extends keyof Fmt>(k: K, v: Fmt[K]) => setFmt((f) => ({ ...f, [k]: v }));
  const idx = chapters.findIndex((x) => x.c.id === chapterId);
  const shown = chapterId === 'all' ? chapters : chapters.filter((x) => x.c.id === chapterId);
  const font = READ_FONTS.find((f) => f.name === fmt.font) || READ_FONTS[0];
  const width = WIDTHS[fmt.width].px;
  const go = (i: number) => { setChapterId(chapters[i].c.id); setListening(false); document.querySelector('.main-content')?.scrollTo(0, 0); };

  return (
    <div className={`read theme-${fmt.theme}`}>
      <div className="read-tools">
        <select className="input inline" value={chapterId} onChange={(e) => { setChapterId(e.target.value); setListening(false); }}>
          <option value="all">Whole book</option>
          {chapters.map(({ c }) => <option key={c.id} value={c.id}>Chapter {chapterNumber(novel, c.id)}{c.title ? `: ${c.title}` : ''}</option>)}
        </select>
        <div className="grow" />
        {chapterId !== 'all' && !listening && <button className="btn small" onClick={() => setListening(true)}>🔊 Listen</button>}
        <div className="menu-wrap" ref={menuRef}>
          {changes.some((x) => x.status === 'pending' && x.kind !== 'codexEntry') && <button className={`btn small ${showAi ? 'on' : ''}`} onClick={() => setShowAi(!showAi)} title="Show the changes the AI proposed, highlighted">✦ {showAi ? 'Hide' : 'Show'} AI changes</button>}
          <button className={`btn small ${menu ? 'on' : ''}`} onClick={() => setMenu(!menu)}>Aa Format</button>
          {menu && (
            <div className="menu format-menu">
              <div className="fmt-row"><span>Font</span>
                <select className="input inline" value={fmt.font} onChange={(e) => set('font', e.target.value)}>
                  {READ_FONTS.map((f) => <option key={f.name} value={f.name} style={{ fontFamily: f.css }}>{f.name}</option>)}
                </select>
              </div>
              <div className="fmt-row"><span>Size</span>
                <div className="segmented small">
                  <button onClick={() => set('size', Math.max(12, fmt.size - 1))}>A−</button>
                  <button className="active">{fmt.size}px</button>
                  <button onClick={() => set('size', Math.min(30, fmt.size + 1))}>A+</button>
                </div>
              </div>
              <Choice label="Line spacing" value={fmt.spacing} options={Object.fromEntries(Object.entries(SPACING).map(([k, v]) => [k, v.label]))} onChange={(v) => set('spacing', v as Fmt['spacing'])} />
              <Choice label="Paragraphs" value={fmt.paragraphs} options={{ spaced: 'Spaced', indented: 'Indented' }} onChange={(v) => set('paragraphs', v as Fmt['paragraphs'])} />
              <Choice label="Alignment" value={fmt.align} options={{ justify: 'Justified', left: 'Left' }} onChange={(v) => set('align', v as Fmt['align'])} />
              <Choice label="Page width" value={fmt.width} options={Object.fromEntries(Object.entries(WIDTHS).map(([k, v]) => [k, v.label]))} onChange={(v) => set('width', v as Fmt['width'])} />
              <Choice label="Theme" value={fmt.theme} options={THEMES} onChange={(v) => set('theme', v as Fmt['theme'])} />
              <label className="menu-check"><input type="checkbox" checked={fmt.beats} onChange={(e) => set('beats', e.target.checked)} /> Show beat labels</label>
              <button className="link-btn" onClick={() => setFmt(DEFAULT_FMT)}>Reset to default</button>
            </div>
          )}
        </div>
      </div>
      {listening && chapterId !== 'all' && (
        <AudioPlayer chapterId={chapterId} seek={seek} onPara={onPara} onClose={() => setListening(false)} />
      )}
      <article className={`read-page para-${fmt.paragraphs}`} style={{
        fontFamily: font.css, fontSize: fmt.size, lineHeight: SPACING[fmt.spacing].lh, textAlign: fmt.align,
        maxWidth: width ? width + 128 : undefined,
      }}>
        {shown.map(({ c, ai }) => {
          let para = 0; // paragraph numbers match the read-aloud script
          return (
            <section key={c.id} className="read-chapter">
              <div className="read-act">Act {ai + 1}{novel.acts[ai].title ? ` · ${novel.acts[ai].title}` : ''}</div>
              <h1>{c.title || `Chapter ${chapterNumber(novel, c.id)}`}</h1>
              <div className="muted small read-meta">Chapter {chapterNumber(novel, c.id)} · {chapterWords(c).toLocaleString()} words</div>
              {c.scenes.map((s, si) => {
                const blocks = textBlocks(s);
                const empty = !blocks.some((b) => b.text.trim());
                const rewrite = showAi ? sceneChanges(changes, s.id).find((x) => x.kind === 'revision') : undefined;
                const passages = showAi && !rewrite ? sceneChanges(changes, s.id).filter((x) => x.kind === 'passage') : [];
                const inserts = showAi ? newScenesAfter(changes, c, s.id) : [];
                if (passages.length) return (
                  <div key={s.id} className="read-scene">
                    {si > 0 && <div className="scene-divider">* * *</div>}
                    <div className="read-proposal">
                      <div className="read-proposal-bar"><span className="ai-chip chip tiny">✦ AI</span> <span className="grow">{passages.length === 1 ? 'One proposed edit' : `${passages.length} proposed edits`} in this scene</span><ChangeButtons list={passages} /></div>
                      {passages.length > 1 && <ul className="read-proposal-list">{passages.map((x) => <li key={x.id}><span className="grow">{changeLabel(novel, x)}</span><ChangeButtons list={[x]} /></li>)}</ul>}
                      <ProseDiff before={serializeScene(s)} after={serializeScene(sceneWithChanges(s, passages))} className="read-diff" />
                    </div>
                    {inserts.map((x) => <div key={x.id}><div className="scene-divider">* * *</div><ReadProposal change={x} /></div>)}
                  </div>
                );
                if (rewrite) return (
                  <div key={s.id} className="read-scene">
                    {si > 0 && <div className="scene-divider">* * *</div>}
                    <ReadProposal change={rewrite} before={serializeScene(s)} />
                    {inserts.map((x) => <div key={x.id}><div className="scene-divider">* * *</div><ReadProposal change={x} /></div>)}
                  </div>
                );
                return (
                  <div key={s.id} className="read-scene">
                    {si > 0 && <div className="scene-divider">* * *</div>}
                    {empty && <p className="muted read-empty">{s.summary ? `(Not written yet. Summary: ${s.summary})` : '(Empty scene)'}</p>}
                    {blocks.map((b, bi) => {
                      const beat = (s.beats || []).find((x) => x.id === b.beatId);
                      const label = fmt.beats && beat && blocks[bi - 1]?.beatId !== b.beatId
                        ? <div className="read-beat" style={{ color: beatColor(s, b.beatId) }}>{beat.text}</div> : null;
                      return (
                        <div key={b.id}>
                          {label}
                          {(() => {
                            // Choice markup shows as a dropdown card; its lines still count as paragraphs for read-aloud.
                            const lines = paragraphs(b.text);
                            const { choices, endings, events, markers } = branching ? parseLines(lines) : NO_BRANCHING;
                            const out = [];
                            for (let i = 0; i < lines.length;) {
                              const ch = choices.find((c) => c.line === i);
                              if (ch) {
                                const n0 = para;
                                para += ch.lineCount;
                                out.push(<div key={`c${i}`} data-para={n0} className="read-choice"><ChoiceCard choice={ch} graph={graph} onRoute={goRoute} /></div>);
                                i += ch.lineCount;
                                continue;
                              }
                              const end = endings.find((e) => e.line === i);
                              const mk = markers.find((x) => x.line === i);
                              const n = para++;
                              if (mk) {
                                // Event and flag tags show as small labelled bars instead of raw brackets.
                                const ev = 'event' in mk ? events[mk.event] : undefined;
                                out.push(<div key={`m${i}`} data-para={n} className={`read-marker ${mk.kind}`}>
                                  {mk.kind === 'if' && ev && <>⚑ Only <CondChips cond={ev.cond} graph={graph} />{ev.cond.note && <span className="muted"> — {ev.cond.note}</span>}</>}
                                  {mk.kind === 'else' && ev && <>⚑ Otherwise (not {ev.cond.raw.toLowerCase()})</>}
                                  {mk.kind === 'endif' && <>end of the “if”</>}
                                  {mk.kind === 'set' && <>The story {mk.unset ? 'forgets' : 'remembers'} <FlagChip name={mk.flag} mode={mk.unset ? 'unset' : 'set'} /></>}
                                  {mk.kind === 'effect' && mk.effects.map((e, k) => <span key={k} className={`br-effect ${e.delta > 0 ? 'up' : 'down'}`}>{fmtEffect(e)}</span>)}
                                  {mk.kind === 'continue' && <>↩ continues</>}
                                </div>);
                                i++;
                                continue;
                              }
                              if (end) out.push(<div key={`e${i}`} data-para={n}><EndingCard ending={end} color={graph.routes.find((r) => r.name === end.route)?.color} /></div>);
                              else out.push(<p key={n} data-para={n} className={reading === n ? 'reading' : ''}
                                onClick={listening ? () => setSeek({ para: n, n: Date.now() }) : undefined}>{emphasis(lines[i])}</p>);
                              i++;
                            }
                            return out;
                          })()}
                        </div>
                      );
                    })}
                    <button className="btn ghost tiny read-edit" onClick={() => focusScene(s.id)}>✎ Edit scene</button>
                    {inserts.map((x) => <div key={x.id}><div className="scene-divider">* * *</div><ReadProposal change={x} /></div>)}
                  </div>
                );
              })}
              {showAi && newChaptersAfter(changes, c.id, chapterIds).map((x) => (
                <div key={x.id} className="read-proposed-chapter">
                  <h1>{x.title || 'New chapter'}</h1>
                  <ReadProposal change={x} />
                </div>
              ))}
            </section>
          );
        })}
        {chapterId !== 'all' && (
          <div className="read-nav">
            <button className="btn" disabled={idx <= 0} onClick={() => go(idx - 1)}>← Previous chapter</button>
            <button className="btn" disabled={idx < 0 || idx >= chapters.length - 1} onClick={() => go(idx + 1)}>Next chapter →</button>
          </div>
        )}
      </article>
    </div>
  );
}

function Choice({ label, value, options, onChange }: { label: string; value: string; options: Record<string, string>; onChange: (v: string) => void }) {
  return (
    <div className="fmt-row"><span>{label}</span>
      <div className="segmented small">
        {Object.entries(options).map(([k, v]) => <button key={k} className={value === k ? 'active' : ''} onClick={() => onChange(k)}>{v}</button>)}
      </div>
    </div>
  );
}

/** A proposed rewrite, new scene or new chapter, highlighted in the reading layout with Accept / Reject. */
function ReadProposal({ change, before = '' }: { change: Change; before?: string }) {
  const { novel } = useWorkspace();
  return (
    <div className="read-proposal">
      <div className="read-proposal-bar"><span className="ai-chip chip tiny">✦ AI</span> <span className="grow">{changeLabel(novel, change)}</span><ChangeButtons list={[change]} /></div>
      <ProseDiff before={before} after={change.text || ''} className="read-diff" />
    </div>
  );
}
