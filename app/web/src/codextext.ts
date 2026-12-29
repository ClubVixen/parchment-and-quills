// Codex entries laid out for reading: typed wrapper around ../../shared/codextext.js.

import * as C from '../../shared/codextext.js';

export type Labelled = { label?: string; text: string };
export type CodexBlock =
  | { kind: 'h'; level: number; text: string }
  | ({ kind: 'p' } & Labelled)
  | { kind: 'fields'; fields: Required<Labelled>[] }
  | { kind: 'ul' | 'ol'; items: Labelled[] }
  | { kind: 'quote'; lines: string[] }
  | { kind: 'hr' }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'code'; text: string };
export type FormatKind = 'bold' | 'italic' | 'heading' | 'list';

export const codexBlocks = C.codexBlocks as (text: string) => CodexBlock[];
export const plainText = C.plainText as (text: string) => string;
export const formatEdit = C.formatEdit as (text: string, start: number, end: number, kind: FormatKind) =>
  { from: number; to: number; insert: string; selStart: number; selEnd: number };
