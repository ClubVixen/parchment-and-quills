// Moving scenes and their parts: typed wrapper around ../../shared/reorder.js.

import type { Novel, Scene, TextBlock } from './types';
import * as R from '../../shared/reorder.js';
import { newId } from './util';

/** A movable part of a scene: the text of a beat (or of none), several tied together by a choice, or an empty beat. */
export type ScenePart = { id: string; blocks: TextBlock[]; beatIds: string[]; tied: string[] };
export type OrderReport = { problems: string[]; notes: string[] };
export type Move =
  | { kind: 'scene'; sceneId: string; chapterId: string; beforeId: string | null }
  | { kind: 'part'; sceneId: string; partId: string; toSceneId: string; beforeId: string | null };

export const sceneParts = R.sceneParts as (s: Scene) => ScenePart[];
export const stepScene = R.stepScene as (n: Novel, sceneId: string, dir: -1 | 1) => boolean;
export const stepPart = (n: Novel, sceneId: string, partId: string, dir: -1 | 1): boolean => R.stepPart(n, sceneId, partId, dir, newId);
export const orderReport = R.orderReport as (before: Novel, after: Novel) => OrderReport;
export const applyMove = (n: Novel, m: Move): boolean => m.kind === 'scene'
  ? R.moveScene(n, m.sceneId, m.chapterId, m.beforeId)
  : R.movePart(n, m.sceneId, m.partId, m.toSceneId, m.beforeId, newId);
