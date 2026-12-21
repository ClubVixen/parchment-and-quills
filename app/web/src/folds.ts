// Folding in Write mode: typed wrapper around ../../shared/folds.js, plus the remembered fold settings per book.

import { useState } from 'react';
import type { Scene, TextBlock } from './types';
import type { ChoiceOption, ChoicePoint, StoryEvent } from './branching';
import * as F from '../../shared/folds.js';

export type Region = {
  kind: 'event' | 'choice' | 'option'; key: string; line: number; endLine: number; words: number;
  ranges: { blockId: string; start: number; end: number }[];
  event?: StoryEvent; choices?: ChoicePoint[]; choice?: ChoicePoint; option?: ChoiceOption;
  /** Options: key of their choice. */
  parent?: string;
};
export type TextPiece = { type: 'text'; key: string; from: number; to: number; at: number; value: string; gap: boolean; after?: Region; before?: Region };
export type FoldPiece = { type: 'fold'; key: string; region: Region; first: boolean };
export type Piece = TextPiece | FoldPiece;
export type Overrides = Record<string, boolean>;

export const sceneRegions = F.sceneRegions as (s: Scene) => Region[];
export const outerFolds = F.outerFolds as (r: Region[], isFolded: (r: Region) => boolean) => Region[];
export const splitPieces = F.splitPieces as (b: TextBlock, folds: Region[]) => Piece[];
export const replacePiece = F.replacePiece as (text: string, p: TextPiece, value: string) => { text: string; at: number };
export const carryFolds = F.carryFolds as (o: Overrides, oldR: Region[], newR: Region[],
  edit: { blockId: string; before: string; after: string; caret: number }, isFolded: (r: Region, o: Overrides) => boolean) => Overrides;

/** What folds unless you open it: nothing, each option of a choice, or whole choices and events. */
export type FoldMode = 'none' | 'options' | 'all';
export const foldedIn = (mode: FoldMode, r: Region, o: Overrides) => o[r.key] ?? (mode === 'all' ? r.kind !== 'option' : mode === 'options' && r.kind === 'option');

type Saved = { mode: FoldMode; scenes: Record<string, Overrides> };
export type Folds = { mode: FoldMode; setMode: (m: FoldMode) => void; of: (sceneId: string) => Overrides; set: (sceneId: string, o: Overrides) => void };

const NONE: Overrides = {};
/** Fold settings of a book, remembered in this browser. */
export function useFolds(novelId: string): Folds {
  const store = `pq.folds.${novelId}`;
  const [saved, setSaved] = useState<Saved>(() => {
    try { const s = JSON.parse(localStorage.getItem(store) || ''); if (s?.mode && s.scenes) return s; } catch { /* first visit */ }
    return { mode: 'options', scenes: {} };
  });
  const put = (fn: (s: Saved) => Saved) => setSaved((s) => {
    const next = fn(s);
    try { localStorage.setItem(store, JSON.stringify(next)); } catch { /* private window */ }
    return next;
  });
  return {
    mode: saved.mode,
    setMode: (mode) => put(() => ({ mode, scenes: {} })),
    of: (id) => saved.scenes[id] || NONE,
    set: (id, o) => put((s) => ({ ...s, scenes: { ...s.scenes, [id]: o } })),
  };
}
