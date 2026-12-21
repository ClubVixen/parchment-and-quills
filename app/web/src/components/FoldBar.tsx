import type { ChoicePoint } from '../branching';
import { fmtEffect, toneColor } from '../branching';
import { CondChips, FlagChip, TargetChip, ToneChip } from './Choices';
import type { Region } from '../folds';

/** The choice's options as letters: click one to open the choice on just that answer. */
function Letters({ choice, onPick }: { choice: ChoicePoint; onPick?: (key: string) => void }) {
  return (
    <span className="fold-letters">
      {choice.options.map((o) => (
        <button key={o.key} className="fold-letter" style={{ background: toneColor(o.tone) }} title={`Write along answer ${o.key}: ${o.text}`}
          onClick={(e) => { e.stopPropagation(); onPick?.(o.key); }}>{o.key}</button>
      ))}
    </span>
  );
}

/** One line standing in for a folded event, choice or option in the Write text. Click to open it. */
export function FoldBar({ region: r, first, onOpen, onPick }: { region: Region; first: boolean; onOpen: () => void; onPick: (key: string) => void }) {
  const words = <span className="fold-words">{r.words} words</span>;
  const color = r.kind === 'option' ? toneColor(r.option!.tone) : r.kind === 'choice' ? '#7c6fd6' : '#b07a2a';
  return (
    <div className={`fold-bar ${r.kind}`} style={{ ['--c' as string]: color }} role="button" tabIndex={0} aria-expanded={false} title="Folded. Click to open and edit"
      onClick={onOpen} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}>
      <span className="fold-arrow" aria-hidden>▸</span>
      {!first && <span className="muted">continued:</span>}
      {r.kind === 'event' && (
        <>
          <span className="fold-text"><CondChips cond={r.event!.cond} />{r.event!.cond.note && <span> {r.event!.cond.note}</span>}{r.event!.else >= 0 && <span className="muted"> · has an otherwise</span>}</span>
          {r.choices!.map((c) => <span key={c.line} className="fold-words">⑂ choice {c.no}</span>)}
        </>
      )}
      {r.kind === 'choice' && (
        <>
          <span className="fold-text">⑂ Choice {r.choice!.no}{r.choice!.title && <> · <b>{r.choice!.title}</b></>}</span>
          <Letters choice={r.choice!} onPick={onPick} />
        </>
      )}
      {r.kind === 'option' && (
        <>
          <span className="fold-letter" style={{ background: color }}>{r.option!.key}</span>
          <ToneChip tone={r.option!.tone} />
          <span className="fold-text">{r.option!.text}</span>
          <span className="fold-does">
            {r.option!.effects.map((e, i) => <span key={i} className={`br-effect ${e.delta > 0 ? 'up' : 'down'}`}>{fmtEffect(e)}</span>)}
            {r.option!.sets.map((f) => <FlagChip key={f} name={f} />)}
            <TargetChip o={r.option!} />
          </span>
        </>
      )}
      {words}
    </div>
  );
}
