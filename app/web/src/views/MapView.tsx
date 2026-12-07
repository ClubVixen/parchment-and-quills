import { useEffect, useMemo, useRef, useState } from 'react';
import { useWorkspace } from './Workspace';
import { FLAG_COLOR, storyGraph, toneColor, type ChoicePoint, type Route, type StoryEvent, type StoryGraph, type StoryNode } from '../branching';
import { ChoiceCard, EndingCard, EventCard, FlagChip, TargetChip, ToneChip } from '../components/Choices';
import { ChoiceEditor, EventEditor, FlagInfo } from '../components/BranchEditors';
import { Markdown } from '../components/Markdown';
import { chapterNumber } from '../util';
import guide from '../../../docs/branching-guide.md?raw';

const trunc = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const chapterLabel = (n: StoryNode, novelChapterNo: number) => n.chapter.title || `Chapter ${novelChapterNo}`;

type Editing = { kind: 'choice'; node: StoryNode; choice: ChoicePoint | null } | { kind: 'event'; node: StoryNode; event: StoryEvent | null } | null;

/**
 * The story as a jellyfish: the shared trunk is the bell, each route hangs down from the branch choice as a
 * tentacle ending in its ending, and game overs curl off to the side. Flags (story memory) link the option that
 * sets them to the events that check them. "Outline" shows the same as dropdowns.
 */
export function MapView() {
  const { novel } = useWorkspace();
  const graph = useMemo(() => storyGraph(novel), [novel]);
  const narrow = typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;
  const [view, setView] = useState<'jelly' | 'outline'>(narrow ? 'outline' : 'jelly');
  const [sel, setSel] = useState<string | null>(null);
  const [flag, setFlag] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [showGuide, setShowGuide] = useState(false);
  const all = [...graph.trunk, ...graph.routes.flatMap((r) => r.nodes)];
  const selected = all.find((n) => n.scene.id === sel) || null;
  const pickFlag = (f: string) => setFlag(f === flag ? null : f);
  const ctx: MapCtx = { graph, flag, onFlag: pickFlag, edit: setEditing, select: (id) => setSel(id) };

  const editor = editing && (editing.kind === 'choice'
    ? <ChoiceEditor scene={editing.node.scene} choice={editing.choice} graph={graph} nextNo={graph.choiceCount + 1} onClose={() => setEditing(null)} />
    : <EventEditor scene={editing.node.scene} event={editing.event} graph={graph} onClose={() => setEditing(null)} />);
  const guideModal = showGuide && (
    <div className="modal-backdrop" onClick={() => setShowGuide(false)}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>Writing branching stories</h2><button className="btn ghost" onClick={() => setShowGuide(false)}>× Close</button></div>
        <div className="modal-body guide-body"><Markdown text={guide} /></div>
      </div>
    </div>
  );

  if (!graph.choiceCount && !graph.routes.length && !graph.eventCount) return <><MapEmpty onGuide={() => setShowGuide(true)} />{guideModal}</>;
  return (
    <div className="map-page">
      <div className="map-tools">
        <div className="segmented small">
          <button className={view === 'jelly' ? 'active' : ''} onClick={() => setView('jelly')}>🪼 Jellyfish</button>
          <button className={view === 'outline' ? 'active' : ''} onClick={() => setView('outline')}>☰ Outline</button>
        </div>
        <span className="muted small">{graph.choiceCount} choices · {graph.eventCount} events · {graph.routes.length} routes · {graph.gameOverCount} game overs</span>
        <button className="btn small ghost" onClick={() => setShowGuide(true)}>📘 How to write it</button>
        <div className="grow" />
        <div className="map-legend">
          {graph.tones.map((t) => <ToneChip key={t} tone={t} />)}
          {graph.meters.length > 0 && <span className="muted tiny">Meters: {graph.meters.join(' · ')}</span>}
        </div>
      </div>
      {graph.flags.length > 0 && (
        <div className="map-flags">
          <span className="muted small">Flags (story memory):</span>
          {graph.flags.map((f) => (
            <span key={f.name} className={flag === f.name ? 'flag-on' : ''}>
              <FlagChip name={f.name} onFlag={pickFlag} />
              <span className="muted tiny"> {f.setBy.length}→{f.checkedBy.length}</span>
            </span>
          ))}
          {flag && <button className="link-btn small" onClick={() => setFlag(null)}>clear</button>}
        </div>
      )}
      {view === 'jelly' ? (
        <div className={`map-split ${selected || flag ? 'with-detail' : ''}`}>
          <Jellyfish ctx={ctx} sel={sel} onSelect={(id) => setSel(id === sel ? null : id)} />
          {(selected || flag) && (
            <aside className="map-detail">
              {flag && <div className="map-flag-detail"><div className="map-detail-head"><b className="small">Flag</b><button className="icon-btn" onClick={() => setFlag(null)} title="Close">×</button></div>
                <FlagInfo name={flag} graph={graph} onScene={(id) => setSel(id)} /></div>}
              {selected && <NodeDetail node={selected} ctx={ctx} onClose={() => setSel(null)} onRoute={(id) => setSel(graph.routes.find((r) => r.act.id === id)?.nodes[0]?.scene.id || null)} />}
            </aside>
          )}
        </div>
      ) : (
        <>
          {flag && <div className="map-detail ol-flag"><div className="map-detail-head"><b className="small">Flag</b><button className="icon-btn" onClick={() => setFlag(null)}>×</button></div><FlagInfo name={flag} graph={graph} /></div>}
          <Outline ctx={ctx} />
        </>
      )}
      {editor}
      {guideModal}
    </div>
  );
}

type MapCtx = { graph: StoryGraph; flag: string | null; onFlag: (f: string) => void; edit: (e: Editing) => void; select: (sceneId: string) => void };

function MapEmpty({ onGuide }: { onGuide: () => void }) {
  return (
    <div className="map-empty">
      <h2>⑂ Branching map</h2>
      <p>This story has no choices yet. Write them into a scene (or use <b>+ Choice</b> in the Write mode side panel) and they show up here as a map, as dropdowns in Read mode and on the Plan cards:</p>
      <pre>{`[CHOICE 1 — THE FIRST MOVE]
A) (KIND) Take the coffee. "Thanks."
[RESULT: TRUST +1.]
VERA: You're welcome. I think.
B) (SLY) Steal her notebook.
[RESULT: RISK +2. SET: KNOWS THE NAME]
FANG (V.O.): Nine names. One of them matters.
[CONTINUE]

[IF KNOWS THE NAME]
FANG: Vera Lantz. Greenhouse Census.
[END IF]`}</pre>
      <button className="btn" onClick={onGuide}>📘 Read the guide</button>
    </div>
  );
}

// ---------- jellyfish diagram ----------

const W = 1000, ROW = 104, BOX_H = 58;

function Jellyfish({ ctx, sel, onSelect }: { ctx: MapCtx; sel: string | null; onSelect: (sceneId: string) => void }) {
  const { graph, flag } = ctx;
  const { novel } = useWorkspace();
  const trunkBox = 330;
  const top = 70;
  const trunkY = graph.trunk.map((_, i) => top + 50 + i * ROW);
  const lastTrunk = trunkY.at(-1) ?? top;
  const bellBottom = lastTrunk + BOX_H / 2 + 30;
  const branchNode = [...graph.trunk].reverse().find((n) => n.choices.some((c) => c.options.some((o) => o.routeActId))) || graph.trunk.at(-1);
  const branchY = branchNode ? trunkY[graph.trunk.indexOf(branchNode)] : top;
  const R = graph.routes.length;
  const colX = (i: number) => (W * (i + 1)) / (R + 1);
  const routeBox = Math.min(290, W / (R + 1) - 34);
  const routeTop = bellBottom + 150;
  const routeY = (j: number) => routeTop + j * (ROW + 14);
  const longest = Math.max(0, ...graph.routes.map((r) => r.nodes.length));
  const height = (R ? routeY(longest) + 120 : bellBottom + 60);

  // Where each scene box sits, for the flag links.
  const pos = new Map<string, { x: number; y: number; w: number }>();
  graph.trunk.forEach((n, i) => pos.set(n.scene.id, { x: 500, y: trunkY[i], w: trunkBox }));
  graph.routes.forEach((r, i) => r.nodes.forEach((n, j) => pos.set(n.scene.id, { x: colX(i), y: routeY(j), w: routeBox })));
  const f = flag ? graph.flags.find((x) => x.name === flag) : undefined;
  const setters = new Set(f?.setBy.map((u) => u.node.scene.id) || []);
  const checkers = new Set(f?.checkedBy.map((u) => u.node.scene.id) || []);

  // Bell outline with a scalloped rim.
  const bx0 = 500 - trunkBox / 2 - 110, bx1 = 500 + trunkBox / 2 + 110;
  let rim = '';
  const n = 8, step = (bx1 - bx0) / n;
  for (let k = 0; k < n; k++) rim += ` Q ${bx1 - step * k - step / 2} ${bellBottom + 26} ${bx1 - step * (k + 1)} ${bellBottom}`;
  const bell = `M ${bx0} ${bellBottom} C ${bx0 - 30} ${top + 60}, ${bx0 + 80} ${top - 40}, 500 ${top - 40} C ${bx1 - 80} ${top - 40}, ${bx1 + 30} ${top + 60}, ${bx1} ${bellBottom}${rim} Z`;
  const wave = (x1: number, y1: number, x2: number, y2: number, amp = 16) =>
    `M ${x1} ${y1} C ${x1 + amp} ${y1 + (y2 - y1) / 3}, ${x2 - amp} ${y1 + (2 * (y2 - y1)) / 3}, ${x2} ${y2}`;

  const box = (node: StoryNode, cx: number, cy: number, w: number, color?: string) => {
    const ch = node.choices[0];
    const no = chapterNumber(novel, node.chapter.id);
    const max = Math.round(w / 7.4);
    const sets = node.choices.some((c) => c.options.some((o) => o.sets.length)) || node.sets.length > 0 || node.events.some((e) => e.sets.length);
    const role = setters.has(node.scene.id) && checkers.has(node.scene.id) ? 'both' : setters.has(node.scene.id) ? 'setter' : checkers.has(node.scene.id) ? 'checker' : '';
    return (
      <g key={node.scene.id} className={`jf-node ${sel === node.scene.id ? 'sel' : ''} ${role ? `flag-${role}` : ''} ${flag && !role ? 'dim' : ''}`} onClick={() => onSelect(node.scene.id)} role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'Enter') onSelect(node.scene.id); }}>
        <title>{`${chapterLabel(node, no)}\n${node.scene.title}${node.scene.summary ? `\n\n${node.scene.summary}` : ''}`}</title>
        <rect x={cx - w / 2} y={cy - BOX_H / 2} width={w} height={BOX_H} rx={12} style={{ stroke: color || 'var(--line)' }} />
        <text x={cx} y={cy - 7} className="jf-t1">{trunc(chapterLabel(node, no), max)}</text>
        <text x={cx} y={cy + 13} className="jf-t2">{ch ? trunc(`⑂ ${ch.no ? `${ch.no} ` : ''}${ch.title || 'Choice'}${node.choices.length > 1 ? ` +${node.choices.length - 1}` : ''}`, max) : trunc(node.scene.title || '', max)}</text>
        {(node.events.length > 0 || sets) && (
          <g className="jf-badges">
            {node.events.length > 0 && <><rect x={cx + w / 2 - 44} y={cy - BOX_H / 2 - 9} width={40} height={18} rx={9} className="jf-badge ev" /><text x={cx + w / 2 - 24} y={cy - BOX_H / 2 + 4} className="jf-badge-t">if ×{node.events.length}</text></>}
            {sets && <><rect x={cx - w / 2 + 4} y={cy - BOX_H / 2 - 9} width={22} height={18} rx={9} className="jf-badge set" /><text x={cx - w / 2 + 15} y={cy - BOX_H / 2 + 4} className="jf-badge-t">⚑</text></>}
          </g>
        )}
      </g>
    );
  };

  /** Option dots for a node; game overs curl out to `side` and end in a skull label. */
  const dots = (node: StoryNode, cx: number, cy: number, w: number, side: 1 | -1, below: boolean) => {
    const opts = node.choices.flatMap((c) => c.options);
    if (!opts.length) return null;
    const gap = 21;
    const start = below ? cx - ((opts.length - 1) * gap) / 2 : side > 0 ? cx + w / 2 + 18 : cx - w / 2 - 18 - (opts.length - 1) * gap;
    const y = below ? cy + BOX_H / 2 + 14 : cy;
    return opts.map((o, i) => {
      const x = start + i * gap;
      const over = o.gameOver;
      const ex = side > 0 ? W - 18 : 18;
      const lit = flag && o.sets.includes(flag);
      return (
        <g key={`${node.scene.id}-${i}`} className="jf-opt" onClick={() => onSelect(node.scene.id)}>
          {over && (
            <>
              <path d={`M ${x} ${y + 8} C ${x + side * 30} ${y + 46}, ${ex - side * 60} ${y + 2}, ${ex - side * 20} ${y + 30} S ${ex} ${y + 48}, ${ex - side * 8} ${y + 40}`} className="jf-over-line" />
              <text x={ex} y={y + 64} className="jf-over" textAnchor={side > 0 ? 'end' : 'start'}>☠ {trunc(over.title, 26)}</text>
            </>
          )}
          <circle cx={x} cy={y} r={lit ? 11 : 9} style={{ fill: toneColor(o.tone), stroke: lit ? FLAG_COLOR : o.sets.length ? FLAG_COLOR : undefined, strokeWidth: lit ? 3 : o.sets.length ? 2 : 0 }} />
          <text x={x} y={y + 3.6} className="jf-key">{o.key}</text>
          <title>{`${o.key}) ${o.tone ? `(${o.tone}) ` : ''}${o.text}${o.result ? `\n${o.result}` : ''}${o.response.length ? `\n\n${o.response.slice(0, 3).join('\n')}` : ''}`}</title>
        </g>
      );
    });
  };

  // Flag links: from each scene that sets the flag to each scene that checks it, curving out on the left.
  const links = f ? f.setBy.flatMap((s) => f.checkedBy.map((c) => [s, c] as const)).map(([s, c], i) => {
    const a = pos.get(s.node.scene.id), b = pos.get(c.node.scene.id);
    if (!a || !b || a === b) return null;
    const x1 = a.x - a.w / 2, x2 = b.x - b.w / 2;
    const bulge = Math.min(x1, x2) - 60 - (i % 3) * 18;
    return (
      <g key={`lk${i}`} className={`jf-flag-link ${c.negate ? 'neg' : ''}`}>
        <path d={`M ${x1} ${a.y} C ${bulge} ${a.y}, ${bulge} ${b.y}, ${x2} ${b.y}`} markerEnd="url(#jf-arrow)" />
        <text x={bulge + 4} y={(a.y + b.y) / 2} className="jf-flag-label">{c.negate ? 'if not' : 'if'}</text>
      </g>
    );
  }) : null;

  return (
    <div className="jf-wrap">
      <ZoomBox width={W} height={height}>
      <svg viewBox={`0 0 ${W} ${height}`} className={`jf ${flag ? 'flagging' : ''}`} role="img" aria-label="Branching map of the story">
        <defs>
          <marker id="jf-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={FLAG_COLOR} />
          </marker>
        </defs>
        <path d={bell} className="jf-bell" />
        <text x={500} y={top - 6} className="jf-bell-label">{trunc(novel.title, 60)}</text>
        {trunkY.length > 1 && <path d={`M 500 ${trunkY[0]} L 500 ${lastTrunk}`} className="jf-spine" />}
        {graph.routes.map((r, i) => {
          const x = colX(i);
          const ys = r.nodes.map((_, j) => routeY(j));
          const end = (ys.at(-1) ?? routeTop) + BOX_H / 2;
          const via = r.from.map((fr) => `${fr.option.key}${fr.option.tone ? ` ${fr.option.tone}` : ''}`).join(' · ');
          return (
            <g key={r.act.id} style={{ ['--route' as string]: r.color }}>
              <path d={wave(500, branchY + BOX_H / 2, x, routeTop - BOX_H / 2, 70)} className="jf-tentacle thick" />
              <path d={wave(500 + 8, branchY + BOX_H / 2, x + 8, routeTop - BOX_H / 2, 90)} className="jf-tentacle thin" />
              <text x={x} y={routeTop - BOX_H / 2 - 30} className="jf-route-label">{r.name}</text>
              {via && <text x={x} y={routeTop - BOX_H / 2 - 13} className="jf-via">via {via}</text>}
              {ys.length > 1 && <path d={ys.slice(1).map((y, j) => wave(x, ys[j] + BOX_H / 2 + (r.nodes[j].choices.length ? 24 : 0), x, y - BOX_H / 2, 14).replace(/^M/, j ? ' M' : 'M')).join('')} className="jf-tentacle" />}
              <path d={wave(x, end + 18, x - 6, end + 92, 18)} className="jf-tentacle tail" />
            </g>
          );
        })}
        {graph.trunk.map((node, i) => (
          <g key={node.scene.id}>
            {box(node, 500, trunkY[i], trunkBox)}
            {dots(node, 500, trunkY[i], trunkBox, 1, false)}
          </g>
        ))}
        {graph.routes.map((r, i) => r.nodes.map((node, j) => (
          <g key={node.scene.id} style={{ ['--route' as string]: r.color }}>
            {box(node, colX(i), routeY(j), routeBox, r.color)}
            {dots(node, colX(i), routeY(j), routeBox, i < R / 2 ? -1 : 1, true)}
          </g>
        )))}
        {graph.routes.map((r, i) => {
          const endings = r.nodes.flatMap((nd) => nd.endings);
          const y = routeY(Math.max(0, r.nodes.length - 1)) + BOX_H / 2 + 50;
          return endings.map((e, k) => (
            <g key={`${r.act.id}-end-${k}`} className="jf-ending" style={{ ['--route' as string]: r.color }}>
              <rect x={colX(i) - routeBox / 2} y={y + k * 34} width={routeBox} height={28} rx={14} />
              <text x={colX(i)} y={y + k * 34 + 18.5}>★ {trunc(e.title, Math.round(routeBox / 7.6))}</text>
            </g>
          ));
        })}
        {links}
      </svg>
      </ZoomBox>
      <div className="muted tiny jf-hint">Tap a scene for its choices, responses and events. Dots are options (by tone; a gold ring sets a flag); ☠ tentacles are game overs; “if” badges are events. Pick a flag above to see where it is set and checked.</div>
    </div>
  );
}

/**
 * Zoom and pan for the map: − / + / Fit / 100% buttons, Ctrl + mouse wheel (or a trackpad pinch) to zoom, drag the
 * background to move around. Fit shows the whole map at once. The zoom is remembered per browser.
 */
function ZoomBox({ width, height, children }: { width: number; height: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<number>(() => { try { return Number(localStorage.getItem('pq.mapZoom')) || 1; } catch { return 1; } });
  const set = (z: number) => { const v = Math.min(3, Math.max(0.15, Math.round(z * 100) / 100)); setZoom(v); try { localStorage.setItem('pq.mapZoom', String(v)); } catch { /* private mode */ } };
  const fit = () => {
    const el = box.current;
    if (!el) return;
    const fullH = (el.clientWidth / width) * height; // height at 100% (the map fills the width)
    set(Math.min(1, (el.clientHeight - 8) / fullH));
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => { const v = Math.min(3, Math.max(0.15, z * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); try { localStorage.setItem('pq.mapZoom', String(v)); } catch { /* */ } return v; });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  // Drag the background to pan.
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    const t = e.target as Element;
    if (e.button !== 0 || e.pointerType === 'touch' || t.closest('.jf-node, .jf-opt, a, button')) return;
    const el = box.current!;
    drag.current = { x: e.clientX, y: e.clientY, l: el.scrollLeft, t: el.scrollTop };
    el.setPointerCapture(e.pointerId);
    el.classList.add('panning');
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current, el = box.current;
    if (!d || !el) return;
    el.scrollLeft = d.l - (e.clientX - d.x);
    el.scrollTop = d.t - (e.clientY - d.y);
  };
  const up = () => { drag.current = null; box.current?.classList.remove('panning'); };
  return (
    <div className="jf-zoom">
      <div className="jf-zoom-bar">
        <button className="btn tiny" onClick={() => set(zoom / 1.25)} title="Zoom out (Ctrl + wheel)">−</button>
        <span className="muted tiny jf-zoom-pct">{Math.round(zoom * 100)}%</span>
        <button className="btn tiny" onClick={() => set(zoom * 1.25)} title="Zoom in (Ctrl + wheel)">＋</button>
        <button className="btn tiny ghost" onClick={fit} title="Show the whole map">Fit</button>
        <button className="btn tiny ghost" onClick={() => set(1)}>100%</button>
      </div>
      <div className="jf-scroll" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <div className="jf-zoomed" style={{ width: `${zoom * 100}%` }}>{children}</div>
      </div>
    </div>
  );
}

function NodeDetail({ node, ctx, onClose, onRoute }: { node: StoryNode; ctx: MapCtx; onClose: () => void; onRoute: (actId: string) => void }) {
  const { novel, focusScene, readChapter } = useWorkspace();
  const { graph } = ctx;
  const route = graph.routes.find((r) => r.act.id === node.act.id);
  return (
    <div className="map-node-detail">
      <div className="map-detail-head">
        <div>
          <div className="muted tiny">{route ? route.name : node.act.title}</div>
          <div className="map-detail-title">{chapterLabel(node, chapterNumber(novel, node.chapter.id))}</div>
          {node.scene.title && <div className="muted small">{node.scene.title}</div>}
        </div>
        <button className="icon-btn" onClick={onClose} title="Close">×</button>
      </div>
      {node.scene.summary && <p className="small">{node.scene.summary}</p>}
      <div className="map-detail-actions">
        <button className="btn small" onClick={() => focusScene(node.scene.id)}>✎ Write</button>
        <button className="btn small" onClick={() => readChapter(node.chapter.id)}>📖 Read</button>
        <div className="grow" />
        <button className="btn small" onClick={() => ctx.edit({ kind: 'choice', node, choice: null })} title="Add a choice at the end of this scene">+ Choice</button>
        <button className="btn small" onClick={() => ctx.edit({ kind: 'event', node, event: null })} title="Add an event (story that only plays when a condition holds)">+ Event</button>
      </div>
      <NodeItems node={node} ctx={ctx} onRoute={onRoute} color={route?.color} />
    </div>
  );
}

/** A scene's events, choices (options as dropdowns with their responses) and endings, in story order. */
function NodeItems({ node, ctx, onRoute, color }: { node: StoryNode; ctx: MapCtx; onRoute?: (actId: string) => void; color?: string }) {
  const { graph, onFlag, edit } = ctx;
  const items = [
    ...node.events.map((ev) => ({ line: ev.line, el: <EventCard key={`ev${ev.line}`} ev={ev} graph={graph} onFlag={onFlag} onEdit={() => edit({ kind: 'event', node, event: ev })} /> })),
    ...node.choices.map((c) => ({ line: c.line, el: <ChoiceCard key={`c${c.line}`} choice={c} graph={graph} onRoute={onRoute} onFlag={onFlag} events={node.events} onEdit={() => edit({ kind: 'choice', node, choice: c })} /> })),
    ...node.endings.map((e) => ({ line: e.line, el: <EndingCard key={`e${e.line}`} ending={e} color={color} /> })),
    ...node.sets.map((s) => ({ line: s.line, el: <div key={`s${s.line}`} className="br-story-set small">The story {s.unset ? 'clears' : 'sets'} <FlagChip name={s.flag} mode={s.unset ? 'unset' : 'set'} onFlag={onFlag} /></div> })),
  ].sort((a, b) => a.line - b.line);
  if (!items.length) return <p className="muted small">No choices or events in this scene.</p>;
  return <>{items.map((x) => x.el)}</>;
}

// ---------- outline (dropdowns) ----------

function Outline({ ctx }: { ctx: MapCtx }) {
  const { graph } = ctx;
  const branchFrom = graph.routes.flatMap((r) => r.from.map((f) => ({ ...f, route: r })));
  const branchChoice = branchFrom[0]?.choice;
  return (
    <div className="map-outline">
      <section className="ol-section">
        <h3 className="ol-head"><span className="ol-swatch trunk" /> Shared story <span className="muted small">· {graph.trunk.length} scenes</span></h3>
        {graph.trunk.map((n) => <OutlineNode key={n.scene.id} node={n} ctx={ctx} />)}
      </section>
      {branchChoice && (
        <div className="ol-branch">
          <div className="ol-branch-title">⑂ The story splits at choice {branchChoice.no} {branchChoice.title}</div>
          {branchFrom.map((f, i) => (
            <div key={i} className="ol-branch-row">
              <span className="br-key small" style={{ background: toneColor(f.option.tone) }}>{f.option.key}</span>
              <span className="grow small">{f.option.text}</span>
              <TargetChip o={f.option} graph={graph} />
            </div>
          ))}
        </div>
      )}
      {graph.routes.map((r) => <OutlineRoute key={r.act.id} route={r} ctx={ctx} />)}
    </div>
  );
}

function OutlineRoute({ route, ctx }: { route: Route; ctx: MapCtx }) {
  return (
    <details className="ol-section ol-route" open style={{ ['--route' as string]: route.color }}>
      <summary className="ol-head"><span className="ol-swatch" /> {route.act.title} <span className="muted small">· {route.nodes.length} scenes</span></summary>
      {route.nodes.map((n) => <OutlineNode key={n.scene.id} node={n} ctx={ctx} color={route.color} />)}
    </details>
  );
}

function OutlineNode({ node, ctx, color }: { node: StoryNode; ctx: MapCtx; color?: string }) {
  const { novel, focusScene, readChapter } = useWorkspace();
  const opts = node.choices.flatMap((c) => c.options);
  const touches = ctx.flag && (node.choices.some((c) => c.options.some((o) => o.sets.includes(ctx.flag!)))
    || ctx.graph.flags.find((f) => f.name === ctx.flag)?.checkedBy.some((u) => u.node === node));
  return (
    <details className={`ol-node ${touches ? 'ol-flag-hit' : ''}`} style={color ? { ['--route' as string]: color } : undefined}>
      <summary>
        <span className="ol-node-title">{chapterLabel(node, chapterNumber(novel, node.chapter.id))}</span>
        {node.scene.title && <span className="muted small">{node.scene.title}</span>}
        {node.events.map((e, i) => <span key={`ev${i}`} className="ol-event">⚑ if {e.cond.raw}</span>)}
        {node.choices.map((c, i) => <span key={i} className="ol-choice">⑂ {c.no} {c.title}</span>)}
        <span className="br-dots">{opts.map((o, i) => <span key={i} className={`br-dot ${o.gameOver ? 'over' : ''} ${o.sets.length ? 'sets' : ''}`} style={{ background: toneColor(o.tone) }} title={o.text}>{o.gameOver ? '☠' : o.key}</span>)}</span>
        {node.endings.map((e, i) => <span key={i} className="ol-end">★ {e.title}</span>)}
      </summary>
      <div className="ol-body">
        {node.scene.summary && <p className="small muted">{node.scene.summary}</p>}
        <div className="map-detail-actions">
          <button className="btn small" onClick={() => focusScene(node.scene.id)}>✎ Write</button>
          <button className="btn small" onClick={() => readChapter(node.chapter.id)}>📖 Read</button>
          <div className="grow" />
          <button className="btn small" onClick={() => ctx.edit({ kind: 'choice', node, choice: null })}>+ Choice</button>
          <button className="btn small" onClick={() => ctx.edit({ kind: 'event', node, event: null })}>+ Event</button>
        </div>
        <NodeItems node={node} ctx={ctx} color={color} />
      </div>
    </details>
  );
}
