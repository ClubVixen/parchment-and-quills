#!/usr/bin/env node
// Load an example story into the running app as a new novel.
//
//   node tools/load-example.mjs examples/branching-demo.json [--server http://127.0.0.1:8787]
//
// Example files are short: acts → chapters → scenes with `title`, `summary` and `text` (blank lines between
// paragraphs). This turns them into the app's novel shape and saves it through the API.

import fs from 'node:fs';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const si = args.indexOf('--server');
const server = (si >= 0 ? args[si + 1] : `http://127.0.0.1:${process.env.NC_PORT || 8787}`).replace(/\/$/, '');
if (!file) { console.error('Usage: node tools/load-example.mjs <example.json> [--server URL]'); process.exit(1); }

const ex = JSON.parse(fs.readFileSync(file, 'utf8'));
const id = () => crypto.randomBytes(9).toString('base64url').slice(0, 12);
const api = async (method, path, body) => {
  const res = await fetch(server + path, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
};

const novel = await api('POST', '/api/novels', { title: ex.title, author: ex.author || '', language: ex.language || 'English' });
novel.acts = ex.acts.map((a) => ({
  id: id(), title: a.title,
  chapters: a.chapters.map((c) => ({
    id: id(), title: c.title,
    scenes: c.scenes.map((s) => ({
      id: id(), title: s.title || '', summary: s.summary || '', includeInAI: true, pov: null, labels: [], codexIds: [], beats: [],
      blocks: [{ id: id(), type: 'text', text: s.text || '' }],
    })),
  })),
}));
await api('PUT', `/api/novels/${novel.id}`, novel);
const scenes = novel.acts.reduce((n, a) => n + a.chapters.reduce((m, c) => m + c.scenes.length, 0), 0);
console.log(`Added "${novel.title}" (${novel.acts.length} acts, ${scenes} scenes): ${server}/#/novel/${novel.id}/map`);
