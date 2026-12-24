// Reading a .docx back into a chapter: typed wrapper around ../../shared/docximport.js.

import type { Chapter, Novel } from './types';
import * as I from '../../shared/docximport.js';
import { newId } from './util';

/** One scene of the file. */
export type DocPart = { title: string; lines: string[] };
export type DocChapter = { name: string; parts: DocPart[] };
export type PartResult = {
  kind: 'same' | 'changed' | 'new' | 'skip'; sceneId?: string; renamed?: string;
  before?: string; after?: string; changed?: number; added?: number; removed?: number;
};

const readParagraphs = I.readDocx as (b: Uint8Array) => Promise<{ style: string; text: string }[]>;
const docChapters = I.docChapters as (p: { style: string; text: string }[]) => DocChapter[];
export const readChapters = async (file: File) => docChapters(await readParagraphs(new Uint8Array(await file.arrayBuffer())));
export const guessChapter = I.guessChapter as (n: Novel, c: DocChapter) => string;
export const guessScenes = I.guessScenes as (c: Chapter, parts: DocPart[]) => string[];
export const importProblems = I.importProblems as (before: Novel, after: Novel) => string[];
/** Changes `n`. targets[i]: a scene id, '' for a new scene, or 'skip'. */
export const applyImport = (n: Novel, chapterId: string, parts: DocPart[], targets: string[]) => I.applyImport(n, chapterId, parts, targets, newId) as PartResult[];
