import { useMemo, useState } from 'react';
import type { Scene, TextBlock } from '../types';
import {
  choiceMarkup, eventMarkup, fmtCond, lineLocations, parseCond, parseLines, toneColor,
  type ChoiceDraft, type ChoicePoint, type OptionDraft, type StoryEvent, type StoryGraph,
} from '../branching';
import { CondChips, FlagChip, TargetChip } from './Choices';
import { useSceneOps } from './SceneTools';
import { newId, textBlocks } from '../util';

// ---------- editing scene text by parsed line ----------

/** Replace parsed lines [from, from+count) of a scene (as numbered by sceneLines) with `text`. */
export function replaceSceneLines(s: Scene, from: number, count: number, text: string) {
  const locs = lineLocations(s);
  const a = locs[from], z = locs[from + count - 1];
  if (!a || !z) return false;
  const blocks = textBlocks(s);
  const ai = blocks.findIndex((b) => b.id === a.blockId), zi = blocks.findIndex((b) => b.id === z.blockId);
  if (ai === zi) blocks[ai].text = blocks[ai].text.slice(0, a.start) + text + blocks[ai].text.slice(z.end);
  else {
    blocks[ai].text = blocks[ai].text.slice(0, a.start) + text;
    for (let k = ai + 1; k < zi; k++) blocks[k].text = '';
    blocks[zi].text = blocks[zi].text.slice(z.end);
  }
  for (const b of blocks) b.text = b.text.replace(/\n{3,}/g, '\n\n');
  return true;
}

/** Add markup at the end of a scene (in a new paragraph). */
export function appendToScene(s: Scene, text: string) {
  const last = textBlocks(s).at(-1) as TextBlock | undefined;
  if (last) last.text = `${last.text.trimEnd()}${last.text.trim() ? '\n\n' : ''}${text}`;
  else s.blocks.push({ id: newId(), type: 'text', text });
}

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const blankOption = (i: number): OptionDraft => ({ key: letters[i], tone: '', gate: '', text: '', result: '', response: [], gameOver: null });

function draftOf(c: ChoicePoint): ChoiceDraft {
  return {
    no: c.no, title: c.title, prompt: c.prompt, continues: c.continues || c.missingContinue,
    options: c.options.map((o) => ({
      key: o.key, tone: o.tone, gate: o.gate ? [o.gate.raw, o.gate.note].filter(Boolean).join(' — ') : '', text: o.text, result: o.result, response: o.response,
      resultAt: o.resultAt && o.resultAt >= o.response.length ? Infinity : o.resultAt, // written after the response: stays there
      gameOver: o.gameOver ? { title: o.gameOver.title, branch: o.gameOver.branch, lines: o.gameOver.lines.filter((l) => !/^\[GAME OVER\b/i.test(l)) } : null,
    })),
  };
}

const lines = (t: string) => t.split('\n');
const joinLines = (l: string[]) => l.join('\n');

// ---------- choice editor ----------

/**
 * Form for one choice: options with tone, condition, result (meters, flags, route), the response that plays
 * right after, and an optional game over. Writes the markup back into the scene.
 */
export function ChoiceEditor({ scene, choice, graph, nextNo, onClose }: {
  scene: Scene; choice: ChoicePoint | null; graph: StoryGraph; nextNo: number; onClose: () => void;
}) {
  const ops = useSceneOps();
  const [d, setD] = useState<ChoiceDraft>(() => choice ? draftOf(choice) : {
    no: String(nextNo), title: '', prompt: [], continues: true, options: [blankOption(0), blankOption(1)],
  });
  const [open, setOpen] = useState<number>(choice ? -1 : 0);
  const [showMarkup, setShowMarkup] = useState(false);
  const markup = useMemo(() => choiceMarkup(d), [d]);
  const parsed = useMemo(() => parseLines(markup.split('\n').filter((l) => l.trim())).choices[0], [markup]);
  const setOpt = (i: number, patch: Partial<OptionDraft>) => setD({ ...d, options: d.options.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  const relabel = (opts: OptionDraft[]) => opts.map((o, k) => ({ ...o, key: letters[k] }));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= d.options.length) return;
    const opts = [...d.options];
    [opts[i], opts[j]] = [opts[j], opts[i]];
    setD({ ...d, options: relabel(opts) });
    setOpen(j);
  };

  const save = () => {
    ops.edit(scene.id, (s) => {
      if (choice) replaceSceneLines(s, choice.line, choice.lineCount, markup);
      else appendToScene(s, markup);
    });
    onClose();
  };
  const remove = () => {
    if (!choice || !confirm('Delete this choice and all its options, responses and game overs from the scene text?')) return;
    ops.edit(scene.id, (s) => replaceSceneLines(s, choice.line, choice.lineCount, ''));
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide br-editor" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>{choice ? `Edit choice ${choice.no}` : 'New choice'}</h2><button className="btn ghost" onClick={onClose}>× Close</button></div>
        <div className="modal-body">
          <datalist id="br-tones">{graph.tones.map((t) => <option key={t} value={t} />)}</datalist>
          <datalist id="br-flags">{graph.flags.map((f) => <option key={f.name} value={f.name} />)}</datalist>
          <datalist id="br-meters">{graph.meters.map((m) => <option key={m} value={m} />)}</datalist>
          <div className="row">
            <label style={{ width: 90 }}>Number<input className="input" value={d.no} onChange={(e) => setD({ ...d, no: e.target.value })} /></label>
            <label className="grow">Title<input className="input" value={d.title} placeholder="THE NOTEBOOK" onChange={(e) => setD({ ...d, title: e.target.value.toUpperCase() })} /></label>
          </div>
          <label>Set-up before the options <span className="muted small">(optional; one line per paragraph)</span>
            <textarea className="input" rows={2} value={joinLines(d.prompt)} onChange={(e) => setD({ ...d, prompt: lines(e.target.value) })} placeholder="FANG (V.O.): His bag is right there." />
          </label>
          <label className="row small"><input type="checkbox" checked={d.continues} onChange={(e) => setD({ ...d, continues: e.target.checked })} />
            Each option gets its own response, then the story continues (adds <code>[CONTINUE]</code>)</label>

          <div className="br-edit-options">
            {d.options.map((o, i) => {
              const po = parsed?.options[i];
              const isOpen = open === i;
              return (
                <div key={i} className={`br-edit-option ${isOpen ? 'open' : ''}`} style={{ ['--tone' as string]: toneColor(o.tone.toUpperCase()) }}>
                  <div className="br-edit-row" onClick={() => setOpen(isOpen ? -1 : i)}>
                    <span className="br-key">{o.key}</span>
                    <span className="grow br-edit-summary">
                      {o.tone && <b className="small">({o.tone.toUpperCase()}) </b>}{o.text || <span className="muted">New option</span>}
                      <span className="br-option-meta">
                        {po?.gate && <span className="br-gate">only if {fmtCond(po.gate)}</span>}
                        {po?.effects.map((e, k) => <span key={k} className={`br-effect ${e.delta > 0 ? 'up' : 'down'}`}>{e.meter} {e.delta > 0 ? '+' : ''}{e.delta}</span>)}
                        {po?.sets.map((f) => <FlagChip key={f} name={f} />)}
                        {po && <TargetChip o={po} graph={graph} />}
                        {o.response.some((r) => r.trim()) && <span className="br-has-response">💬 {o.response.filter((r) => r.trim()).length}</span>}
                      </span>
                    </span>
                    <span className="br-caret">{isOpen ? '▴' : '▾'}</span>
                  </div>
                  {isOpen && (
                    <div className="br-edit-body">
                      <div className="row">
                        <label style={{ width: 130 }}>Tone<input className="input" list="br-tones" value={o.tone} placeholder="CUTE" onChange={(e) => setOpt(i, { tone: e.target.value.toUpperCase() })} /></label>
                        <label className="grow">What the player picks<input className="input" value={o.text} placeholder="Steal the notebook." onChange={(e) => setOpt(i, { text: e.target.value })} /></label>
                      </div>
                      <label>Only available if <span className="muted small">(optional: a flag, NOT flag, METER &gt;= n, CHOSE 1D)</span>
                        <input className="input" list="br-flags" value={o.gate} placeholder="KNOWS THE NAME" onChange={(e) => setOpt(i, { gate: e.target.value })} />
                      </label>
                      <ResultField value={o.result} onChange={(v) => setOpt(i, { result: v })} graph={graph} />
                      {d.continues && (
                        <label>Response: what happens right after <span className="muted small">(dialogue, narration, [CG: …], [SET: FLAG])</span>
                          <textarea className="input mono-ish" rows={4} value={joinLines(o.response)} onChange={(e) => setOpt(i, { response: lines(e.target.value) })}
                            placeholder={'VERA: You know my name?\nFANG (V.O.): Everyone tells you everything if you let them.'} />
                        </label>
                      )}
                      <label className="row small"><input type="checkbox" checked={!!o.gameOver} onChange={(e) => setOpt(i, { gameOver: e.target.checked ? { title: '', lines: [] } : null })} /> This option ends the game (game over)</label>
                      {o.gameOver && (
                        <div className="br-edit-over">
                          <label>Game over title<input className="input" value={o.gameOver.title} placeholder="CAUGHT ON THE DOOR CAM" onChange={(e) => setOpt(i, { gameOver: { ...o.gameOver!, title: e.target.value.toUpperCase() } })} /></label>
                          <label>Game over text<textarea className="input" rows={3} value={joinLines(o.gameOver.lines)} onChange={(e) => setOpt(i, { gameOver: { ...o.gameOver!, lines: lines(e.target.value) } })} /></label>
                        </div>
                      )}
                      <div className="row">
                        <button className="btn tiny" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                        <button className="btn tiny" disabled={i === d.options.length - 1} onClick={() => move(i, 1)}>↓</button>
                        <div className="grow" />
                        <button className="btn tiny ghost danger" disabled={d.options.length <= 1} onClick={() => { setD({ ...d, options: relabel(d.options.filter((_, k) => k !== i)) }); setOpen(-1); }}>Remove option</button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <button className="btn small" disabled={d.options.length >= 26} onClick={() => { setD({ ...d, options: [...d.options, blankOption(d.options.length)] }); setOpen(d.options.length); }}>+ Option</button>
          </div>
          <button className="link-btn small" onClick={() => setShowMarkup(!showMarkup)}>{showMarkup ? 'Hide' : 'Show'} the markup this writes</button>
          {showMarkup && <pre className="br-markup">{markup}</pre>}
        </div>
        <div className="modal-foot">
          {choice && <button className="btn ghost danger" onClick={remove}>Delete choice</button>}
          <div className="grow" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!d.options.some((o) => o.text.trim())} onClick={save}>{choice ? 'Save changes' : 'Add to scene'}</button>
        </div>
      </div>
    </div>
  );
}

/** The [RESULT: …] line, with helpers that add meter changes, flags and a route jump to it. */
function ResultField({ value, onChange, graph }: { value: string; onChange: (v: string) => void; graph: StoryGraph }) {
  const [meter, setMeter] = useState(graph.meters[0] || '');
  const [delta, setDelta] = useState(1);
  const [flag, setFlag] = useState('');
  const add = (bit: string) => onChange(value.trim() ? `${value.trim().replace(/[.]+$/, '')}. ${bit}` : bit);
  const route = value.match(/→\s*(ROUTE\s+[A-Z][A-Z' ]*?)(?=\s*[.,;—–\]]|\s*$)/i)?.[1]?.toUpperCase() || '';
  const setRoute = (r: string) => {
    const without = value.replace(/\s*→\s*ROUTE\s+[A-Z][A-Z' ]*?(?=\s*[.,;—–\]]|\s*$)\.?/i, '').trim();
    onChange(r ? (without ? `${without.replace(/[.]+$/, '')}. → ${r}` : `→ ${r}`) : without);
  };
  return (
    <div className="br-result-field">
      <label>Result <span className="muted small">(what it changes: meters, flags, route; plus any note)</span>
        <input className="input" value={value} placeholder="TRUST +1. SET: KNOWS THE NAME. She files that away." onChange={(e) => onChange(e.target.value)} />
      </label>
      <div className="row wrap small">
        <span className="muted">Add:</span>
        <input className="input inline" list="br-meters" style={{ width: 110 }} value={meter} placeholder="METER" onChange={(e) => setMeter(e.target.value.toUpperCase().replace(/[^A-Z_]/g, ''))} />
        <input className="input inline" type="number" style={{ width: 64 }} value={delta} onChange={(e) => setDelta(Number(e.target.value))} />
        <button className="btn tiny" disabled={meter.length < 3 || !delta} onClick={() => add(`${meter} ${delta > 0 ? '+' : ''}${delta}`)}>+ meter</button>
        <input className="input inline" list="br-flags" style={{ width: 170 }} value={flag} placeholder="FLAG NAME" onChange={(e) => setFlag(e.target.value.toUpperCase())} />
        <button className="btn tiny" disabled={!flag.trim()} onClick={() => { add(`SET: ${flag.trim()}`); setFlag(''); }}>+ set flag</button>
        <select className="input inline" value={route} onChange={(e) => setRoute(e.target.value)}>
          <option value="">No route jump</option>
          {graph.routes.map((r) => <option key={r.act.id} value={r.name}>→ {r.name}</option>)}
        </select>
      </div>
    </div>
  );
}

// ---------- event editor ----------

type CondMode = 'flag' | 'meter' | 'chose' | 'text';

/**
 * An event: story that only plays when a condition holds ("if she stole the notebook, the brother leaves and
 * she talks to Vera alone"). New events get their text here; for existing ones this changes the condition line
 * only (the event's text, which may hold choices, stays where it is in the scene).
 */
export function EventEditor({ scene, event, graph, onClose }: { scene: Scene; event: StoryEvent | null; graph: StoryGraph; onClose: () => void }) {
  const ops = useSceneOps();
  const first = event?.cond.parts[0];
  const [mode, setMode] = useState<CondMode>(event ? (event.cond.parts.length > 1 ? 'text' : first?.kind || 'text') : 'flag');
  const [flag, setFlag] = useState(first?.kind === 'flag' ? first.flag : graph.flags[0]?.name || '');
  const [negate, setNegate] = useState(first?.negate || false);
  const [meter, setMeter] = useState(first?.kind === 'meter' ? first.meter : graph.meters[0] || '');
  const [op, setOp] = useState(first?.kind === 'meter' ? first.op : '>=');
  const [value, setValue] = useState(first?.kind === 'meter' ? first.value : 3);
  const [chose, setChose] = useState(first?.kind === 'chose' ? `${first.choice}${first.option}` : '');
  const [text, setText] = useState(event?.cond.raw || '');
  const [note, setNote] = useState(event?.cond.note || '');
  const [body, setBody] = useState('');
  const [elseBody, setElseBody] = useState('');

  const cond = mode === 'flag' ? `${negate ? 'NOT ' : ''}${flag.trim().toUpperCase()}`
    : mode === 'meter' ? `${meter} ${op} ${value}`
      : mode === 'chose' ? `${negate ? 'NOT ' : ''}CHOSE ${chose.replace(/\s+/g, '').toUpperCase()}`
        : text.trim();
  const parsed = cond ? parseCond(cond) : null;
  const choices = [...graph.trunk, ...graph.routes.flatMap((r) => r.nodes)].flatMap((n) => n.choices);

  const save = () => {
    ops.edit(scene.id, (s) => {
      if (event) replaceSceneLines(s, event.line, 1, `[IF ${cond}${note.trim() ? ` — ${note.trim()}` : ''}]`);
      else appendToScene(s, eventMarkup({ cond, note: note.trim(), lines: lines(body), elseLines: lines(elseBody) }));
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide br-editor" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>{event ? 'Edit event condition' : 'New event'}</h2><button className="btn ghost" onClick={onClose}>× Close</button></div>
        <div className="modal-body">
          <p className="muted small">An event is part of the story that only plays when something earlier happened: a flag an option set, a meter that is high enough, or a choice the player made.</p>
          <div className="segmented small">
            {([['flag', '⚑ Flag'], ['meter', 'Meter'], ['chose', 'Past choice'], ['text', 'Write it']] as [CondMode, string][]).map(([k, l]) =>
              <button key={k} className={mode === k ? 'active' : ''} onClick={() => setMode(k)}>{l}</button>)}
          </div>
          {mode === 'flag' && (
            <div className="row wrap">
              <select className="input inline" value={negate ? 'not' : 'is'} onChange={(e) => setNegate(e.target.value === 'not')}><option value="is">If</option><option value="not">If NOT</option></select>
              <input className="input grow" list="br-flags-ev" value={flag} placeholder="KNOWS THE NAME" onChange={(e) => setFlag(e.target.value.toUpperCase())} />
              <datalist id="br-flags-ev">{graph.flags.map((f) => <option key={f.name} value={f.name} />)}</datalist>
            </div>
          )}
          {mode === 'meter' && (
            <div className="row wrap">
              <input className="input inline" list="br-meters-ev" value={meter} style={{ width: 140 }} onChange={(e) => setMeter(e.target.value.toUpperCase().replace(/[^A-Z_]/g, ''))} />
              <datalist id="br-meters-ev">{graph.meters.map((m) => <option key={m} value={m} />)}</datalist>
              <select className="input inline" value={op} onChange={(e) => setOp(e.target.value)}>{['>=', '>', '=', '<', '<='].map((x) => <option key={x}>{x}</option>)}</select>
              <input className="input inline" type="number" style={{ width: 80 }} value={value} onChange={(e) => setValue(Number(e.target.value))} />
            </div>
          )}
          {mode === 'chose' && (
            <div className="row wrap">
              <select className="input inline" value={negate ? 'not' : 'is'} onChange={(e) => setNegate(e.target.value === 'not')}><option value="is">If the player chose</option><option value="not">If the player did NOT choose</option></select>
              <select className="input grow" value={chose} onChange={(e) => setChose(e.target.value)}>
                <option value="">Pick an option…</option>
                {choices.flatMap((c) => c.options.map((o) => <option key={`${c.no}${o.key}`} value={`${c.no}${o.key}`}>{c.no}{o.key} · {c.title} · {o.text.slice(0, 60)}</option>))}
              </select>
            </div>
          )}
          {mode === 'text' && <input className="input" value={text} placeholder="KNOWS THE NAME AND TRUST >= 2" onChange={(e) => setText(e.target.value)} />}
          {parsed && <div className="small">Plays when: <CondChips cond={parsed} graph={graph} /></div>}
          <label>Note for yourself <span className="muted small">(optional, shown after a dash)</span><input className="input" value={note} placeholder="the brother leaves; she talks to Vera alone" onChange={(e) => setNote(e.target.value)} /></label>
          {event ? (
            <p className="muted small">This changes the <code>[IF …]</code> line only. Edit the event's text in Write mode{event.choices.length ? ' (it contains a choice, which you can edit from its card)' : ''}.</p>
          ) : (
            <>
              <label>What happens <span className="muted small">(one line per paragraph; you can add a choice inside later)</span>
                <textarea className="input" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'NASER: I should— bathroom. I\'ll be right back.\n[SFX: the bathroom door]\nVERA: So. You know my name.'} />
              </label>
              <label>Otherwise <span className="muted small">(optional [ELSE])</span>
                <textarea className="input" rows={3} value={elseBody} onChange={(e) => setElseBody(e.target.value)} />
              </label>
            </>
          )}
        </div>
        <div className="modal-foot">
          <div className="grow" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!cond || (mode === 'chose' && !chose)} onClick={save}>{event ? 'Save condition' : 'Add to scene'}</button>
        </div>
      </div>
    </div>
  );
}

/** Where a flag is set and where the story checks it. */
export function FlagInfo({ name, graph, onScene }: { name: string; graph: StoryGraph; onScene?: (sceneId: string) => void }) {
  const f = graph.flags.find((x) => x.name === name);
  if (!f) return null;
  const label = (u: (typeof f.setBy)[number]) => `${u.node.chapter.title || 'Scene'}${u.option ? ` · choice ${u.choice?.no}${u.option.key}` : u.event ? ' · event' : ''}`;
  const row = (u: (typeof f.setBy)[number], i: number, kind: string) => (
    <li key={`${kind}${i}`}><button className="link-btn small" onClick={() => onScene?.(u.node.scene.id)}>{label(u)}</button>
      {u.event && <> <CondChips cond={u.event.cond} graph={graph} /></>}{u.negate ? <span className="muted tiny"> (when not set)</span> : null}</li>
  );
  return (
    <div className="flag-info">
      <div><FlagChip name={f.name} /></div>
      <div className="small"><b>Set by</b>{f.setBy.length ? <ul>{f.setBy.map((u, i) => row(u, i, 's'))}</ul> : <span className="muted"> nothing yet: add “SET: {f.name}” to an option's result</span>}</div>
      {f.unsetBy.length > 0 && <div className="small"><b>Cleared by</b><ul>{f.unsetBy.map((u, i) => row(u, i, 'u'))}</ul></div>}
      <div className="small"><b>Checked in</b>{f.checkedBy.length ? <ul>{f.checkedBy.map((u, i) => row(u, i, 'c'))}</ul> : <span className="muted"> nowhere yet: add an event “[IF {f.name}]”</span>}</div>
    </div>
  );
}
