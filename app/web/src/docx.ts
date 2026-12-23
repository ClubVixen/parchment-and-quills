// Export to .docx: typed wrapper around ../../shared/docx.js, and saving a file from the browser.

import type { Chapter, CodexEntry, Novel } from './types';
import * as D from '../../shared/docx.js';

export type ExportOptions = { sceneTitles?: boolean; notes?: boolean };
export const bookDocx = D.bookDocx as (n: Novel, o?: ExportOptions) => Uint8Array;
export const chapterDocx = D.chapterDocx as (n: Novel, chapterId: string, o?: ExportOptions) => Uint8Array;
export const codexDocx = D.codexDocx as (n: Novel, o?: ExportOptions) => Uint8Array;
export const entryDocx = D.entryDocx as (n: Novel, e: CodexEntry, o?: ExportOptions) => Uint8Array;
export const zipDocs = D.zipDocs as (docs: { name: string; data: Uint8Array }[]) => Uint8Array;
export const chapterName = D.chapterName as (n: Novel, c: Chapter) => string;
export const entryName = D.entryName as (e: CodexEntry) => string;
export const fileName = D.fileName as (name: string) => string;

export function saveFile(name: string, data: Uint8Array) {
  const type = name.endsWith('.zip') ? 'application/zip' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
