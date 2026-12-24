// Branching stories (games, visual novels, choose-your-path): typed wrapper around the shared parser in
// ../../shared/branching.js (the server uses the same file for the story map it gives the AI).
// The markup is described in docs/branching-guide.md.

import type { Act, Chapter, Novel, Scene } from './types';
import * as B from '../../shared/branching.js';

export type Effect = { meter: string; delta: number };
export type CondPart =
  | { kind: 'flag'; flag: string; negate: boolean; text: string }
  | { kind: 'meter'; meter: string; op: string; value: number; negate: boolean; text: string }
  | { kind: 'chose'; choice: string; option: string; negate: boolean; text: string };
export type Cond = { raw: string; note: string; join: 'and' | 'or'; parts: CondPart[] };
export type GameOver = { title: string; branch?: string; lines: string[] };
export type ChoiceOption = {
  /** Lines of the response before the [RESULT] line, when it isn't right under the option. */
  resultAt?: number;
  key: string; tone: string; text: string; result: string; effects: Effect[]; sets: string[]; unsets: string[];
  route?: string; routeActId?: string; seeBelow: boolean; gameOver?: GameOver; response: string[]; gate?: Cond; responseUnclear?: boolean;
};
export type ChoicePoint = {
  no: string; title: string; prompt: string[]; options: ChoiceOption[]; gameOvers: GameOver[]; line: number; lineCount: number;
  /** Ends with [CONTINUE]: every option gets a response, then the story goes on. */
  continues: boolean;
  /** Options have responses but nothing marks where the last one ends (no [CONTINUE]). */
  missingContinue: boolean;
  /** Index into `events` when the choice only happens inside an [IF] event, else -1. */
  event: number;
};
export type StoryEvent = {
  cond: Cond; line: number; endLine: number; closed: boolean; else: number; lines: string[]; elseLines: string[]; choices: number[];
  sets: string[]; effects: Effect[]; parent: number;
};
export type Marker =
  | { line: number; kind: 'if' | 'else' | 'endif'; event: number }
  | { line: number; kind: 'set'; flag: string; unset: boolean }
  | { line: number; kind: 'effect'; effects: Effect[] }
  | { line: number; kind: 'continue' };
export type Ending = { title: string; route?: string; line: number };
export type SceneBranching = {
  choices: ChoicePoint[]; endings: Ending[]; events: StoryEvent[]; markers: Marker[];
  sets: { flag: string; unset: boolean; line: number; event: number }[]; effects: Effect[];
};

export const parseLines = B.parseLines as (lines: string[]) => SceneBranching;
export const sceneLines = B.sceneLines as (s: Scene) => string[];
export const parseScene = B.parseScene as (s: Scene) => SceneBranching;
export const lineLocations = B.lineLocations as (s: Scene) => { blockId: string; start: number; end: number }[];
export const parseCond = B.parseCond as (raw: string) => Cond;
export const fmtCond = B.fmtCond as (c: Cond) => string;
export const isRouteAct = B.isRouteAct as (a: Act) => boolean;
export const hasBranching = B.hasBranching as (n: Novel) => boolean;
export const hasBranchingText = B.hasBranchingText as (n: Novel) => boolean;
export const flagName = B.flagName as (s: string) => string;

// ---------- the whole story as a graph ----------

export type StoryNode = { scene: Scene; chapter: Chapter; act: Act } & SceneBranching;
export type Route = { name: string; act: Act; nodes: StoryNode[]; color: string; from: { node: StoryNode; choice: ChoicePoint; option: ChoiceOption }[] };
export type FlagUse = { node: StoryNode; choice?: ChoicePoint; option?: ChoiceOption; event?: StoryEvent; negate?: boolean };
export type Flag = { name: string; setBy: FlagUse[]; unsetBy: FlagUse[]; checkedBy: FlagUse[] };
export type StoryGraph = {
  trunk: StoryNode[]; routes: Route[]; meters: string[]; tones: string[]; flags: Flag[];
  choiceCount: number; gameOverCount: number; eventCount: number;
};
const graphs = new WeakMap<Novel, StoryGraph>();
/** The story graph, computed once per version of the novel (every panel that asks shares it). */
export function storyGraph(n: Novel): StoryGraph {
  let g = graphs.get(n);
  if (!g) { g = B.storyGraph(n) as StoryGraph; graphs.set(n, g); }
  return g;
}
export const ROUTE_COLORS = B.ROUTE_COLORS as string[];

// ---------- writing markup ----------

export type OptionDraft = {
  key: string; tone: string; gate: string; text: string; result: string; resultAt?: number; response: string[];
  gameOver: { title: string; branch?: string; lines: string[] } | null;
};
export type ChoiceDraft = { no: string; title: string; prompt: string[]; continues: boolean; options: OptionDraft[] };
export const choiceMarkup = B.choiceMarkup as (c: ChoiceDraft) => string;
export type EventDraft = { cond: string; note: string; lines: string[]; elseLines: string[] };
export const eventMarkup = B.eventMarkup as (e: EventDraft) => string;

// ---------- colours and labels ----------

const TONE_COLORS: Record<string, string> = { CUTE: '#d4699a', CRUEL: '#b23b3b', HONEST: '#3f8f6b', STUPID: '#7a7a7a', MEAN: '#b23b3b' };
const PALETTE = ['#4f7cc4', '#d08a3c', '#3e9a8c', '#7c6fd6', '#8aa13d', '#b5654a', '#c25e8a', '#2f8fb0', '#9a7b2f', '#5d6cc2'];
const assigned = new Map<string, string>();
/** Colour for an option tone: fixed for the common ones, otherwise the next free palette colour (stable per session). */
export function toneColor(tone: string) {
  if (!tone) return '#8a8580';
  if (TONE_COLORS[tone]) return TONE_COLORS[tone];
  if (!assigned.has(tone)) assigned.set(tone, PALETTE[assigned.size % PALETTE.length]);
  return assigned.get(tone)!;
}
export const FLAG_COLOR = '#b07a2a';

/** The route an option sends the player to (works for options parsed on their own too). */
export const routeOf = (o: ChoiceOption, graph?: StoryGraph) => graph?.routes.find((r) => r.act.id === o.routeActId || r.name === o.route);

/** Short label for where an option leads. */
export function optionTarget(o: ChoiceOption, graph?: StoryGraph): { kind: 'route' | 'gameover' | 'next'; label: string; color?: string; actId?: string } {
  if (o.gameOver) return { kind: 'gameover', label: o.gameOver.title, color: '#5b5b5b' };
  if (o.route) { const r = routeOf(o, graph); return { kind: 'route', label: o.route, color: r?.color, actId: r?.act.id }; }
  return { kind: 'next', label: 'continues' };
}

export const fmtEffect = (e: Effect) => `${e.meter} ${e.delta > 0 ? '+' : ''}${e.delta}`;

/** The flag a condition part names, resolved against the story's known flags. */
export const flagOf = (p: CondPart, graph?: StoryGraph) => (p.kind === 'flag' ? graph?.flags.find((f) => f.name === p.flag || B.condNamesFlag(p.flag, f.name))?.name || p.flag : '');
