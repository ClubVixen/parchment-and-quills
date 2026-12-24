import { useState } from 'react';
import type { ChoiceOption, ChoicePoint, Cond, Ending, StoryEvent, StoryGraph } from '../branching';
import { FLAG_COLOR, flagOf, fmtCond, fmtEffect, optionTarget, toneColor } from '../branching';

/** Where an option leads, as a small chip (route colour, skull for a game over). */
export function TargetChip({ o, graph, onRoute }: { o: ChoiceOption; graph?: StoryGraph; onRoute?: (actId: string) => void }) {
  const t = optionTarget(o, graph);
  if (t.kind === 'next') return null;
  if (t.kind === 'gameover') return <span className="br-chip br-over" title="Game over">☠ {t.label}</span>;
  return (
    <span className={`br-chip br-route ${onRoute && t.actId ? 'click' : ''}`} style={{ ['--route' as string]: t.color || '#666' }} title={onRoute && t.actId ? 'Open this route' : undefined}
      onClick={onRoute && t.actId ? (e) => { e.preventDefault(); e.stopPropagation(); onRoute(t.actId!); } : undefined}>→ {t.label}</span>
  );
}

export function ToneChip({ tone }: { tone: string }) {
  if (!tone) return null;
  return <span className="br-tone" style={{ ['--tone' as string]: toneColor(tone) }}>{tone}</span>;
}

/** A flag (story memory): "⚑ KNOWS THE NAME". Click to see where it is set and checked. */
export function FlagChip({ name, mode = 'set', onFlag }: { name: string; mode?: 'set' | 'unset' | 'if' | 'ifnot'; onFlag?: (name: string) => void }) {
  const label = mode === 'set' ? `⚑ ${name}` : mode === 'unset' ? `⚐ clears ${name}` : mode === 'ifnot' ? `if not ${name}` : `if ${name}`;
  return (
    <span className={`br-chip br-flag ${mode} ${onFlag ? 'click' : ''}`} style={{ ['--flag' as string]: FLAG_COLOR }}
      title={mode === 'set' ? 'Sets this flag: later scenes can check it' : mode === 'unset' ? 'Clears this flag' : 'Only when this holds'}
      onClick={onFlag ? (e) => { e.preventDefault(); e.stopPropagation(); onFlag(name); } : undefined}>{label}</span>
  );
}

/** A condition as chips: flags clickable, meters and past choices as text. */
export function CondChips({ cond, graph, onFlag }: { cond: Cond; graph?: StoryGraph; onFlag?: (name: string) => void }) {
  return (
    <>
      {cond.parts.map((p, i) => (
        <span key={i} className="cond-part">
          {i > 0 && <span className="muted tiny"> {cond.join} </span>}
          {p.kind === 'flag' ? <FlagChip name={flagOf(p, graph)} mode={p.negate ? 'ifnot' : 'if'} onFlag={onFlag} />
            : <span className="br-chip br-cond">{p.kind === 'meter' ? `${p.meter} ${p.op} ${p.value}` : `${p.negate ? 'did not choose' : 'chose'} ${p.choice}${p.option}`}</span>}
        </span>
      ))}
    </>
  );
}

/** Script lines (dialogue, [CG:], [SFX:]) shown compactly inside a dropdown. */
export function ScriptLines({ lines }: { lines: string[] }) {
  return (
    <div className="br-script">
      {lines.map((l, i) => {
        const m = l.match(/^([A-Z][A-Z .'’()-]{1,40}):\s*(.*)$/);
        if (/^\[[^\]]*\]$/.test(l)) return <div key={i} className="br-stage">{l}</div>;
        if (m) return <p key={i}><b className="br-speaker">{m[1]}:</b> {m[2]}</p>;
        return <p key={i}>{l}</p>;
      })}
    </div>
  );
}

/** One choice point: a header plus its options as dropdowns (open one to see the response and what it does). */
export function ChoiceCard({ choice, graph, compact, onRoute, onFlag, defaultOpen, onEdit, events }: {
  choice: ChoicePoint; graph?: StoryGraph; compact?: boolean; onRoute?: (actId: string) => void; onFlag?: (name: string) => void;
  defaultOpen?: boolean; onEdit?: () => void; events?: StoryEvent[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(!!defaultOpen);
  const ev = events && choice.event >= 0 ? events[choice.event] : undefined;
  return (
    <div className={`br-card ${compact ? 'compact' : ''}`}>
      <div className="br-card-head">
        <span className="br-fork" aria-hidden>⑂</span>
        <span className="br-card-title">Choice{choice.no ? ` ${choice.no}` : ''}{choice.title ? <> · <b>{choice.title}</b></> : null}</span>
        <div className="grow" />
        {onEdit && <button className="link-btn" onClick={onEdit}>✎ Edit</button>}
        <button className="link-btn" onClick={() => { setAll(!all); setOpen(null); }}>{all ? 'Collapse ▴' : 'Show all ▾'}</button>
      </div>
      {ev && <div className="br-only-if">Only <CondChips cond={ev.cond} graph={graph} onFlag={onFlag} /></div>}
      {!compact && choice.prompt.length > 0 && <div className="br-prompt">{choice.prompt.map((p, i) => <p key={i}>{p}</p>)}</div>}
      <div className="br-options">
        {choice.options.map((o) => {
          const isOpen = all || open === o.key;
          return (
            <div key={o.key} className={`br-option ${isOpen ? 'open' : ''}`} style={{ ['--tone' as string]: toneColor(o.tone) }}>
              <button className="br-option-row" onClick={() => setOpen(open === o.key ? null : o.key)} aria-expanded={isOpen}>
                <span className="br-key">{o.key}</span>
                <span className="br-option-main">
                  <span className="br-option-text">{o.text}</span>
                  <span className="br-option-meta">
                    <ToneChip tone={o.tone} />
                    {o.gate && <span className="br-gate">only if {fmtCond(o.gate)}</span>}
                    {o.effects.map((e, i) => <span key={i} className={`br-effect ${e.delta > 0 ? 'up' : e.delta < 0 ? 'down' : ''}`}>{fmtEffect(e)}</span>)}
                    {o.sets.map((f) => <FlagChip key={f} name={f} onFlag={onFlag} />)}
                    {o.unsets.map((f) => <FlagChip key={f} name={f} mode="unset" onFlag={onFlag} />)}
                    <TargetChip o={o} graph={graph} onRoute={onRoute} />
                    {o.response.length > 0 && !isOpen && <span className="br-has-response" title="Has a response">💬 {o.response.length}</span>}
                  </span>
                </span>
                <span className="br-caret">{isOpen ? '▴' : '▾'}</span>
              </button>
              {isOpen && (
                <div className="br-option-body">
                  {o.resultAt ? <ScriptLines lines={o.response.slice(0, o.resultAt)} /> : null}
                  {o.result && <p className="br-result">{o.result}</p>}
                  {o.response.length > (o.resultAt || 0) && <ScriptLines lines={o.response.slice(o.resultAt || 0)} />}
                  {o.gameOver && (
                    <div className="br-gameover">
                      <div className="br-gameover-title">☠ Game over · {o.gameOver.title}{o.gameOver.branch && o.gameOver.branch !== o.gameOver.title ? ` (${o.gameOver.branch})` : ''}</div>
                      {o.gameOver.lines.map((l, i) => <p key={i}>{l}</p>)}
                    </div>
                  )}
                  {!o.result && !o.response.length && !o.gameOver && <p className="muted small">No result or response written yet.</p>}
                  {choice.continues && !o.gameOver && !o.route && <div className="br-rejoin">↩ then the story continues</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {choice.continues && <div className="br-continue">↩ All options rejoin the story after their response</div>}
      {choice.missingContinue && (
        <div className="br-warn">⚠ No <code>[CONTINUE]</code> line: the app can't tell where option {choice.options.at(-1)?.key}'s response ends.
          Put <code>[CONTINUE]</code> on its own line in Write mode, right after that response, where all options rejoin the story.</div>
      )}
    </div>
  );
}

/** An event: a part of the story that only plays when its condition holds. */
export function EventCard({ ev, graph, onFlag, onEdit, compact }: { ev: StoryEvent; graph?: StoryGraph; onFlag?: (name: string) => void; onEdit?: () => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`br-event ${compact ? 'compact' : ''}`}>
      <button className="br-event-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="br-event-icon">⚑</span>
        <span className="grow">Event · <CondChips cond={ev.cond} graph={graph} onFlag={onFlag} />{ev.cond.note && <span className="muted tiny"> — {ev.cond.note}</span>}</span>
        {ev.choices.length > 0 && <span className="muted tiny">⑂ {ev.choices.length}</span>}
        <span className="br-caret">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="br-event-body">
          {ev.lines.length ? <ScriptLines lines={ev.lines.slice(0, compact ? 4 : 12)} /> : <p className="muted small">No text yet.</p>}
          {ev.lines.length > (compact ? 4 : 12) && <p className="muted tiny">… {ev.lines.length - (compact ? 4 : 12)} more lines</p>}
          {ev.elseLines.length > 0 && <><div className="muted tiny">Otherwise:</div><ScriptLines lines={ev.elseLines.slice(0, compact ? 3 : 8)} /></>}
          {(ev.sets.length > 0 || ev.effects.length > 0) && (
            <div className="br-option-meta">
              {ev.effects.map((e, i) => <span key={i} className={`br-effect ${e.delta > 0 ? 'up' : 'down'}`}>{fmtEffect(e)}</span>)}
              {ev.sets.map((f) => <FlagChip key={f} name={f} onFlag={onFlag} />)}
            </div>
          )}
          {onEdit && <button className="link-btn small" onClick={onEdit}>✎ Edit event</button>}
        </div>
      )}
    </div>
  );
}

export function EndingCard({ ending, color }: { ending: Ending; color?: string }) {
  return (
    <div className="br-ending" style={{ ['--route' as string]: color || '#555' }}>
      <span className="br-ending-star">★</span> End · <b>{ending.title}</b>{ending.route ? <span className="muted"> · {ending.route}</span> : null}
    </div>
  );
}

/** One line per choice for Plan cards: "⑂ 8 THE BRANCH  A B C D  → ROUTE WORSE  ☠". */
export function ChoiceChips({ choices, endings, events, graph }: { choices: ChoicePoint[]; endings: Ending[]; events?: StoryEvent[]; graph?: StoryGraph }) {
  if (!choices.length && !endings.length && !events?.length) return null;
  return (
    <div className="br-plan">
      {events?.map((ev, i) => <div key={`ev${i}`} className="br-plan-row"><span className="br-fork">⚑</span><span className="small muted">if {fmtCond(ev.cond)}</span></div>)}
      {choices.map((c, i) => (
        <div key={i} className="br-plan-row" title={c.options.map((o) => `${o.key}) ${o.tone ? `(${o.tone}) ` : ''}${o.text}`).join('\n')}>
          <span className="br-fork">⑂</span>
          <span className="br-plan-title">{c.no}{c.title ? ` ${c.title}` : ''}</span>
          <span className="br-dots">{c.options.map((o) => <span key={o.key} className="br-dot" style={{ background: toneColor(o.tone) }}>{o.key}</span>)}</span>
          {c.options.flatMap((o) => o.sets).filter((f, k, a) => a.indexOf(f) === k).map((f) => <FlagChip key={f} name={f} />)}
          {c.options.filter((o, k, all) => (o.route || o.gameOver) && all.findIndex((x) => (x.route || x.gameOver?.title) === (o.route || o.gameOver?.title)) === k)
            .map((o) => <TargetChip key={o.key} o={o} graph={graph} />)}
        </div>
      ))}
      {endings.map((e, i) => <EndingCard key={`e${i}`} ending={e} color={graph?.routes.find((r) => r.name === e.route)?.color} />)}
    </div>
  );
}
