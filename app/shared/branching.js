// Branching stories: the choice markup written in scene text, parsed into a story graph. Shared by the browser
// (map, read mode, editors) and the server (the story map the AI gets). Nothing is stored separately; the text
// stays the source. The full guide is docs/branching-guide.md; in short:
//
//   [CHOICE 3 — THE NOTEBOOK]            a choice point; lines before the first option are its prompt
//   A) (SLY) Take it.                    an option: letter, optional (TONE), optional [IF …] gate, text
//   [RESULT: RISK +2. SET: KNOWS THE NAME. → ROUTE WORSE]
//                                        meters (WORD +n), flags (SET: / Flag:), route jump, "see below"
//   FANG: Mine now.                      the option's response (ends at the next option; [CONTINUE] ends the last)
//   [CONTINUE]                           every option rejoins the story here
//   [IF KNOWS THE NAME] … [ELSE] … [END IF]
//                                        an event: only plays when the condition holds
//   [SET: X] / [UNSET: X] / [TRUST +1]   flags and meters changed by the story itself
//   [GAME OVER - TITLE] … [RETURN TO TITLE], [SCREEN: END — "TITLE" · ROUTE X]
//
// Acts whose title starts with "ROUTE" are routes (branches); the other acts are the shared trunk.

const RE = {
  choice: /^\[CHOICE\b\s*([^\]—–:-]*?)\s*(?:[—–:-]+\s*(.*?))?\]$/i,
  option: /^([A-Z])\)\s*(.*)$/,
  tone: /^\(([^)]+)\)\s*/,
  gate: /^\[IF\s+([^\]]+)\]\s*/i,
  result: /^\[RESULT:?\s*(.*?)\]?$/i,
  gameOver: /^\[GAME OVER\b\s*[-—–:]*\s*(.*?)\]$/i,
  branch: /^\[BRANCH:\s*(.*?)\]$/i,
  back: /^\[RETURN TO TITLE\]$/i,
  ending: /^\[SCREEN:\s*END\s*[-—–:]\s*(.*?)\]$/i,
  cont: /^\[(?:CONTINUE|END CHOICE)\b[^\]]*\]$/i,
  ifOpen: /^\[(?:ELSE\s+)?IF\s+(.+?)\]$/i,
  elseIf: /^\[ELSE\s+IF\b/i,
  else: /^\[ELSE\b[^\]]*\]$/i,
  endIf: /^\[END\s*IF\b[^\]]*\]$/i,
  set: /^\[(SET|FLAG|UNSET|CLEAR)\s*:\s*(.+?)\]$/i,
  effects: /^\[\s*((?:[A-Z]{3,}\s*[+-]\s*\d+\s*[,.;]?\s*)+)\]$/,
};

const EFFECT = /\b([A-Z]{3,})\s*([+-]\s*\d+)/g;
const FLAG_IN_RESULT = /\b(SET|FLAG|UNSET|CLEAR)\s*:\s*([^.,;·\]→]+)/gi;
const NEGATION = /\b(DOESN'?T|DOES NOT|DIDN'?T|DID NOT|ISN'?T|IS NOT|HASN'?T|HAS NOT|HAVEN'?T|WON'?T|NEVER|NOT|NO)\b/gi;

export const routeName = (s) => s.replace(/\s+/g, ' ').trim().toUpperCase();
export const isRouteAct = (a) => /^\s*ROUTE\b/i.test(a.title);
export const flagName = (s) => s.replace(/[_\s]+/g, ' ').replace(/[.。]+$/, '').trim().toUpperCase();

/** Words of a flag or condition, for loose matching ("FANG KNOWS THE NAME" matches the flag "KNOWS THE NAME"). */
const words = (s) => flagName(s).replace(/[’']/g, '').split(/[^A-Z0-9]+/).filter(Boolean).map((w) => (w.length > 3 && w.endsWith('S') ? w.slice(0, -1) : w));

/** Does condition text name this flag? Every word of the flag has to appear in the condition. */
export function condNamesFlag(text, flag) {
  const c = new Set(words(text));
  const f = words(flag);
  return f.length > 0 && f.every((w) => c.has(w));
}

/**
 * A condition: parts joined by AND / OR. Each part is a flag (optionally negated: NOT X, or natural phrasing like
 * "FANG DOESN'T KNOW THE NAME"), a meter test (TRUST >= 3) or a past choice (CHOSE 3A).
 */
export function parseCond(raw) {
  const text = raw.split(/\s+[—–]\s+|\s+-\s+/)[0].trim();
  const note = raw.slice(text.length).replace(/^\s*[—–-]\s*/, '').trim();
  const join = /\s+OR\s+/i.test(text) ? 'or' : 'and';
  const parts = text.split(/\s+(?:AND|OR)\s+/i).map((p) => {
    let t = p.trim();
    let m;
    if ((m = t.match(/^CHOSE\s+(\d+)\s*([A-Z])$/i))) return { kind: 'chose', choice: m[1], option: m[2].toUpperCase(), negate: false, text: t };
    if ((m = t.match(/^NOT\s+CHOSE\s+(\d+)\s*([A-Z])$/i))) return { kind: 'chose', choice: m[1], option: m[2].toUpperCase(), negate: true, text: t };
    if ((m = t.match(/^([A-Z][A-Z_]{2,})\s*(>=|<=|=>|=<|==|=|>|<)\s*(-?\d+)$/))) return { kind: 'meter', meter: m[1], op: m[2].replace('=>', '>=').replace('=<', '<=').replace('==', '='), value: Number(m[3]), negate: false, text: t };
    const negate = NEGATION.test(t);
    NEGATION.lastIndex = 0;
    const flag = flagName(t.replace(NEGATION, ' ').replace(/\s+/g, ' '));
    return { kind: 'flag', flag, negate, text: t };
  });
  return { raw: text, note, join, parts };
}

export function fmtCond(cond) {
  return cond.parts.map((p) => p.kind === 'meter' ? `${p.meter} ${p.op} ${p.value}`
    : p.kind === 'chose' ? `${p.negate ? 'did not choose' : 'chose'} ${p.choice}${p.option}`
      : `${p.negate ? 'not ' : ''}${p.flag}`).join(cond.join === 'or' ? ' or ' : ' and ');
}

const parseEffects = (text) => [...text.matchAll(EFFECT)].map((x) => ({ meter: x[1], delta: Number(x[2].replace(/\s/g, '')) }));

/** Parse the choice markup in a list of lines (one paragraph per line, as the Read view shows them). */
export function parseLines(lines) {
  const trimmed = lines.map((l) => l.trim());
  const choices = [], endings = [], events = [], markers = [], standaloneSets = [], standaloneEffects = [];

  // Which [IF] lines have their own [END IF]; the others run until the next [IF] / [ELSE] or the end.
  const closedIf = new Set();
  {
    const stack = [];
    trimmed.forEach((l, i) => {
      if (RE.ifOpen.test(l) && !RE.elseIf.test(l)) stack.push(i);
      else if (RE.endIf.test(l) && stack.length) closedIf.add(stack.pop());
    });
  }
  const open = []; // events, innermost last
  const closeEvent = (ev, at) => { ev.endLine = at; const k = open.indexOf(ev); if (k >= 0) open.splice(k, 1); };
  const current = () => open.at(-1);
  const bodyOf = (ev) => (ev.else >= 0 ? ev.elseLines : ev.lines);

  let choice = null, over = null, responding = null;
  const closeChoice = (at) => { if (choice) { choice.lineCount = at - choice.line; choice = null; responding = null; } };
  const continuesAt = (from) => {
    for (let j = from + 1; j < trimmed.length; j++) {
      const l = trimmed[j];
      if (RE.cont.test(l)) return j;
      if (RE.choice.test(l) || RE.ending.test(l)) return -1;
    }
    return -1;
  };
  const extend = (i) => { if (choice) choice.lineCount = i + 1 - choice.line; };
  // Is the next option letter still to come in this choice? Then prose after an option is its response, even
  // without [CONTINUE] (the AI and authors often forget it); only the last option's response is then unclear.
  const nextOptionAhead = (from, key) => {
    const next = String.fromCharCode(key.charCodeAt(0) + 1);
    for (let j = from + 1; j < trimmed.length; j++) {
      const l = trimmed[j];
      if (RE.choice.test(l) || RE.ending.test(l) || RE.cont.test(l) || RE.ifOpen.test(l) || RE.endIf.test(l)) return false;
      const m = l.match(RE.option);
      if (m) return m[1] === next;
    }
    return false;
  };

  trimmed.forEach((line, i) => {
    let m;
    if (!line) return;
    if (over) {
      // A [BRANCH: X] opened this game over early; the [GAME OVER - Y] line names it.
      if ((m = line.match(RE.gameOver)) && over.branch && !over.lines.some((l) => RE.gameOver.test(l))) { over.title = m[1].trim() || over.title; over.lines.push(line); extend(i); return; }
      if (RE.back.test(line)) { over = null; extend(i); return; }
      if (!RE.choice.test(line) && !RE.ifOpen.test(line) && !RE.cont.test(line)) { over.lines.push(line); extend(i); return; }
      over = null;
    }
    if ((m = line.match(RE.choice))) {
      closeChoice(i);
      const ends = continuesAt(i);
      choice = { no: m[1].trim(), title: (m[2] || '').trim(), prompt: [], options: [], gameOvers: [], line: i, lineCount: 1, continues: ends >= 0, missingContinue: false, event:current() ? events.indexOf(current()) : -1 };
      choices.push(choice);
      if (current()) current().choices.push(choices.length - 1);
      return;
    }
    if ((m = line.match(RE.ending))) {
      closeChoice(i);
      const route = m[1].match(/·\s*(ROUTE\b.*)$/i)?.[1];
      endings.push({ title: m[1].replace(/·\s*ROUTE\b.*$/i, '').replace(/^["“]|["”]\s*$/g, '').trim() || 'End', route: route ? routeName(route) : undefined, line: i });
      return;
    }
    if (choice && RE.cont.test(line)) { markers.push({ line: i, kind: 'continue' }); extend(i); closeChoice(i + 1); return; }

    // Events: [IF …] [ELSE] [END IF]
    if ((m = line.match(RE.ifOpen))) {
      if (choice && !choice.continues) closeChoice(i);
      const isElseIf = RE.elseIf.test(line);
      if (isElseIf) { const prev = current(); if (prev) closeEvent(prev, i); }
      else if (!closedIf.has(i)) {
        // An open-ended [IF] ends the previous open-ended one (they read as alternatives in a row).
        while (current() && !current().closed) closeEvent(current(), i);
      }
      const ev = { cond: parseCond(m[1]), line: i, endLine: trimmed.length, closed: closedIf.has(i), else: -1, lines: [], elseLines: [], choices: [], sets: [], effects: [], parent: current() ? events.indexOf(current()) : -1 };
      events.push(ev);
      open.push(ev);
      markers.push({ line: i, kind: 'if', event: events.length - 1 });
      extend(i);
      return;
    }
    if (RE.else.test(line) && current()) { current().else = i; markers.push({ line: i, kind: 'else', event: events.indexOf(current()) }); extend(i); return; }
    if (RE.endIf.test(line)) {
      while (current() && !current().closed) closeEvent(current(), i);
      if (current()) { markers.push({ line: i, kind: 'endif', event: events.indexOf(current()) }); closeEvent(current(), i + 1); }
      extend(i);
      return;
    }
    // Flags and meters changed by the story itself.
    if ((m = line.match(RE.set))) {
      const unset = /^(UNSET|CLEAR)$/i.test(m[1]);
      const name = flagName(m[2]);
      markers.push({ line: i, kind: 'set', flag: name, unset });
      const target = responding || (current() ? current() : null);
      if (target && 'sets' in target) (unset ? (target.unsets ||= []) : target.sets).push(name);
      else standaloneSets.push({ flag: name, unset, line: i, event: current() ? events.indexOf(current()) : -1 });
      if (responding) responding.response.push(line);
      extend(i);
      return;
    }
    if ((m = line.match(RE.effects)) && !choice) {
      const effects = parseEffects(m[1]);
      markers.push({ line: i, kind: 'effect', effects });
      (current() ? current().effects : standaloneEffects).push(...effects);
      return;
    }
    if (current() && !choice) bodyOf(current()).push(line);

    if (!choice) return;
    const opt = choice.options.at(-1);
    if ((m = line.match(RE.option))) {
      let rest = m[2], tone = '', gate;
      for (let k = 0; k < 2; k++) {
        let g;
        if (!tone && (g = rest.match(RE.tone))) { tone = g[1].trim().toUpperCase(); rest = rest.slice(g[0].length); }
        if (!gate && (g = rest.match(RE.gate))) { gate = parseCond(g[1]); rest = rest.slice(g[0].length); }
      }
      const o = { key: m[1], tone, text: rest.trim(), result: '', effects: [], sets: [], unsets: [], seeBelow: false, response: [], gate };
      choice.options.push(o);
      responding = choice.continues ? o : null;
    } else if (opt && !opt.result && (m = line.match(RE.result))) {
      // Usually right under the option, but it may also close the response.
      if (opt.response.length) opt.resultAt = opt.response.length;
      opt.result = m[1].trim();
      opt.effects = parseEffects(opt.result);
      for (const f of opt.result.matchAll(FLAG_IN_RESULT)) (/^(UNSET|CLEAR)$/i.test(f[1]) ? opt.unsets : opt.sets).push(flagName(f[2]));
      const route = opt.result.match(/→\s*(ROUTE\s+[A-Z][A-Z' ]*?)(?=\s*[.,;—–\]]|\s*$|\s+(?:and|but)\b)/i)?.[1];
      if (route) opt.route = routeName(route);
      opt.seeBelow = /see below/i.test(opt.result);
    } else if ((m = line.match(RE.branch)) || (m = line.match(RE.gameOver))) {
      const isBranch = RE.branch.test(line);
      over = { title: m[1].trim() || 'Game over', branch: isBranch ? m[1].trim() : undefined, lines: [] };
      choice.gameOvers.push(over);
      // A game over belongs to the options that say "see below"; without one, to the last option.
      const owners = choice.options.filter((o) => o.seeBelow && !o.gameOver);
      for (const o of owners.length ? owners : choice.options.slice(-1)) if (!o.gameOver) o.gameOver = over;
    } else if (!choice.options.length) {
      choice.prompt.push(line);
    } else if (responding) {
      responding.response.push(line);
    } else if (opt && nextOptionAhead(i, opt.key)) {
      // Responses written without [CONTINUE]: keep reading options instead of ending the choice here.
      choice.missingContinue = true;
      responding = opt;
      opt.response.push(line);
    } else {
      if (choice.missingContinue && opt) opt.responseUnclear = true;
      closeChoice(i); // prose after the options: the choice is over
      if (current()) bodyOf(current()).push(line);
      return;
    }
    extend(i);
  });
  for (const ev of [...open]) closeEvent(ev, trimmed.length);
  return { choices, endings, events, markers, sets: standaloneSets, effects: standaloneEffects };
}

const paragraphs = (text) => text.split(/\n{2,}|\n/).map((p) => p.trim()).filter(Boolean);
export const sceneLines = (s) => s.blocks.filter((b) => b.type === 'text').flatMap((b) => paragraphs(b.text));
export const parseScene = (s) => parseLines(sceneLines(s));

/** Where each parsed line sits in the scene's text blocks, so editors can replace exactly those lines. */
export function lineLocations(s) {
  const out = [];
  for (const b of s.blocks.filter((x) => x.type === 'text')) {
    let at = 0;
    for (const raw of b.text.split('\n')) {
      const t = raw.trim();
      if (t) { const start = at + raw.indexOf(t); out.push({ blockId: b.id, start, end: start + t.length }); }
      at += raw.length + 1;
    }
  }
  return out;
}

// ---------- the whole story as a graph ----------

export const ROUTE_COLORS = ['#c0504d', '#4f7cc4', '#3e9a6c', '#b07a2a', '#8a5cc0', '#c25e8a'];

export function storyGraph(novel) {
  const node = (act, chapter, scene) => ({ act, chapter, scene, ...parseScene(scene) });
  const trunk = [], routes = [];
  for (const act of novel.acts) {
    const nodes = act.chapters.flatMap((c) => c.scenes.map((s) => node(act, c, s)));
    if (isRouteAct(act)) routes.push({ name: routeName(act.title.split(/[—–:]/)[0]), act, nodes, color: ROUTE_COLORS[routes.length % ROUTE_COLORS.length], from: [] });
    else trunk.push(...nodes);
  }
  const meters = new Set(), tones = new Set();
  const flags = new Map(); // name -> { name, setBy: [], checkedBy: [] }
  const flag = (name) => { if (!flags.has(name)) flags.set(name, { name, setBy: [], unsetBy: [], checkedBy: [] }); return flags.get(name); };
  let choiceCount = 0, gameOverCount = 0, eventCount = 0;
  const all = [...trunk, ...routes.flatMap((r) => r.nodes)];
  for (const n of all) {
    for (const s of n.sets) (s.unset ? flag(s.flag).unsetBy : flag(s.flag).setBy).push({ node: n });
    for (const ev of n.events) for (const f of ev.sets) flag(f).setBy.push({ node: n, event: ev });
    for (const e of [...n.effects, ...n.events.flatMap((ev) => ev.effects)]) meters.add(e.meter);
    eventCount += n.events.length;
    for (const ch of n.choices) {
      choiceCount++;
      gameOverCount += ch.gameOvers.length;
      for (const o of ch.options) {
        if (o.tone) tones.add(o.tone);
        for (const e of o.effects) meters.add(e.meter);
        for (const f of o.sets) flag(f).setBy.push({ node: n, choice: ch, option: o });
        for (const f of o.unsets) flag(f).unsetBy.push({ node: n, choice: ch, option: o });
        if (o.route) {
          const r = routes.find((x) => x.name === o.route || routeName(x.act.title).startsWith(o.route));
          if (r) { o.routeActId = r.act.id; r.from.push({ node: n, choice: ch, option: o }); }
        }
      }
    }
  }
  // Conditions: link each flag condition to the flag it names (loosely: "FANG KNOWS THE NAME" → KNOWS THE NAME).
  const known = [...flags.keys()];
  const resolve = (part) => {
    if (part.kind !== 'flag') return;
    const hit = known.filter((k) => condNamesFlag(part.flag, k)).sort((a, b) => b.length - a.length)[0];
    part.flag = hit || part.flag;
    flag(part.flag);
    return part.flag;
  };
  for (const n of all) {
    for (const ev of n.events) for (const p of ev.cond.parts) { const f = resolve(p); if (f) flag(f).checkedBy.push({ node: n, event: ev, negate: p.negate }); }
    for (const ch of n.choices) for (const o of ch.options) for (const p of o.gate?.parts || []) { const f = resolve(p); if (f) flag(f).checkedBy.push({ node: n, choice: ch, option: o, negate: p.negate }); }
  }
  return { trunk, routes, meters: [...meters], tones: [...tones], flags: [...flags.values()], choiceCount, gameOverCount, eventCount };
}

/** Is this a branching story? The book's setting decides ('on' / 'off'); 'auto' (default) looks for choice tags. */
export const hasBranching = (novel) => novel.branching === 'on' ? true : novel.branching === 'off' ? false : hasBranchingText(novel);
export const hasBranchingText = (novel) => novel.acts.some(isRouteAct)
  || novel.acts.some((a) => a.chapters.some((c) => c.scenes.some((s) => s.blocks.some((b) => b.type === 'text' && /\[(CHOICE|IF)\b/i.test(b.text)))));

// ---------- writing markup (editors) ----------

/**
 * Markup for one choice, from the editor's fields. A game over shared by several options is written once, after
 * the last of them (the others say "see below").
 */
export function choiceMarkup(c) {
  const out = [`[CHOICE${c.no ? ` ${c.no}` : ''}${c.title ? ` — ${c.title}` : ''}]`];
  for (const p of c.prompt || []) if (p.trim()) out.push(p.trim());
  const overKey = (g) => (g ? JSON.stringify([g.title, g.branch || '', g.lines]) : '');
  c.options.forEach((o, i) => {
    out.push('');
    out.push(`${o.key}) ${o.tone ? `(${o.tone.trim().toUpperCase()}) ` : ''}${o.gate?.trim() ? `[IF ${o.gate.trim()}] ` : ''}${o.text.trim()}`.trim());
    let result = (o.result || '').trim();
    if (o.gameOver && !/see below/i.test(result)) result = `${result ? `${result.replace(/[.\s]+$/, '')} ` : ''}— see below`;
    const response = c.continues ? (o.response || []).map((r) => r.trim()) : [];
    if (result) response.splice(o.resultAt || 0, 0, `[RESULT: ${result}]`);
    out.push(...response.filter(Boolean));
    const later = c.options.slice(i + 1).some((x) => overKey(x.gameOver) === overKey(o.gameOver));
    if (o.gameOver && !later) {
      if (o.gameOver.branch) out.push(`[BRANCH: ${o.gameOver.branch}]`);
      out.push(`[GAME OVER - ${o.gameOver.title || 'GAME OVER'}]`);
      for (const l of o.gameOver.lines || []) if (l.trim() && !/^\[GAME OVER\b/i.test(l.trim())) out.push(l.trim());
      out.push('[RETURN TO TITLE]');
    }
  });
  if (c.continues) { out.push(''); out.push('[CONTINUE]'); }
  return out.join('\n');
}

/** Markup for an event ([IF] block). */
export function eventMarkup(e) {
  const out = [`[IF ${e.cond}${e.note ? ` — ${e.note}` : ''}]`, ...(e.lines || []).filter((l) => l.trim())];
  if (e.elseLines?.some((l) => l.trim())) out.push('[ELSE]', ...e.elseLines.filter((l) => l.trim()));
  out.push('[END IF]');
  return out.join('\n');
}

// ---------- the story map as text (for the AI) ----------

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A compact outline of the branching structure: routes, choices with what each option does, flags and events. */
export function storyMapText(novel) {
  const g = storyGraph(novel);
  if (!g.choiceCount && !g.routes.length && !g.eventCount) return '';
  const chNo = new Map();
  let k = 0;
  for (const a of novel.acts) for (const c of a.chapters) chNo.set(c.id, ++k);
  const where = (n) => `Chapter ${chNo.get(n.chapter.id)}${n.chapter.title ? ` "${n.chapter.title}"` : ''}${n.scene.title ? `, scene "${n.scene.title}"` : ''}`;
  const out = [];
  const nodeText = (n) => {
    const lines = [];
    if (!n.choices.length && !n.endings.length && !n.events.length && !n.sets.length) return lines;
    lines.push(`- ${where(n)}`);
    // In story order, so the AI sees what happens before what.
    const items = [];
    for (const ev of n.events) {
      const fx = [...ev.effects.map((e) => `${e.meter} ${e.delta > 0 ? '+' : ''}${e.delta}`), ...ev.sets.map((f) => `sets ${f}`)].join(', ');
      items.push([ev.line, [`  - EVENT [IF ${ev.cond.raw}] (plays when ${fmtCond(ev.cond)})${ev.choices.length ? `, contains choice ${ev.choices.map((i) => n.choices[i]?.no).join(', ')}` : ''}${fx ? `, ${fx}` : ''}: ${clip(ev.lines.slice(0, 2).join(' / '), 160)}${ev.elseLines.length ? ` | otherwise: ${clip(ev.elseLines.slice(0, 2).join(' / '), 120)}` : ''}`]]);
    }
    for (const s of n.sets) items.push([s.line, [`  - story ${s.unset ? 'unsets' : 'sets'} flag ${s.flag}`]]);
    for (const c of n.choices) {
      const inEv = c.event >= 0 ? ` (only if ${fmtCond(n.events[c.event].cond)})` : '';
      const block = [`  - CHOICE ${c.no}${c.title ? ` — ${c.title}` : ''}${inEv}${c.continues ? ', options rejoin at [CONTINUE]' : ''}${c.missingContinue ? ' — PROBLEM: options have responses but there is no [CONTINUE] line after the last one' : ''}`];
      for (const o of c.options) {
        const does = [o.effects.map((e) => `${e.meter} ${e.delta > 0 ? '+' : ''}${e.delta}`).join(' '),
          o.sets.length ? `sets ${o.sets.join(', ')}` : '', o.unsets.length ? `unsets ${o.unsets.join(', ')}` : '',
          o.route ? `→ ${o.route}` : '', o.gameOver ? `GAME OVER "${o.gameOver.title}"` : '',
          o.response.length ? `response: ${clip(o.response.join(' / '), 120)}` : ''].filter(Boolean).join('; ');
        block.push(`    ${o.key}) ${o.tone ? `(${o.tone}) ` : ''}${o.gate ? `[only if ${fmtCond(o.gate)}] ` : ''}${clip(o.text, 110)}${does ? ` => ${does}` : ''}`);
      }
      items.push([c.line, block]);
    }
    for (const e of n.endings) items.push([e.line, [`  - ENDING "${e.title}"${e.route ? ` (${e.route})` : ''}`]]);
    for (const [, block] of items.sort((a, b) => a[0] - b[0])) lines.push(...block);
    return lines;
  };
  out.push(`Shared story (acts not titled ROUTE): ${g.trunk.length} scenes`);
  for (const n of g.trunk) out.push(...nodeText(n));
  for (const r of g.routes) {
    out.push(`${r.act.title}: ${r.nodes.length} scenes, reached from ${r.from.map((f) => `choice ${f.choice.no}${f.option.key}`).join(', ') || '(no choice links here yet)'}`);
    for (const n of r.nodes) out.push(...nodeText(n));
  }
  if (g.flags.length) {
    out.push('Flags (story memory):');
    for (const f of g.flags) {
      const by = (x) => (x.option ? `choice ${x.choice.no}${x.option.key}` : x.event ? `event in ${where(x.node)}` : where(x.node));
      out.push(`- ${f.name}: set by ${f.setBy.map(by).join(', ') || 'nothing yet'}${f.unsetBy.length ? `; unset by ${f.unsetBy.map(by).join(', ')}` : ''}; checked in ${f.checkedBy.map((x) => `${by(x)}${x.negate ? ' (when NOT set)' : ''}`).join(', ') || 'nothing yet'}`);
    }
  }
  if (g.meters.length) out.push(`Meters: ${g.meters.join(', ')}`);
  return out.join('\n');
}
