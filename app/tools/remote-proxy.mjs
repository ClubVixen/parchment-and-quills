#!/usr/bin/env node
// Password gate for using the app from outside your network (e.g. through a Cloudflare tunnel).
//
//   node tools/remote-proxy.mjs            listens on 127.0.0.1:8788, forwards to the app on 127.0.0.1:8787
//
// Every request needs HTTP Basic auth. User "writer"; the password is created on first run and kept in
// <data>/remote-access.txt (data/ is gitignored). Delete that file to get a new password.
// Env: NC_PROXY_PORT (8788), NC_PORT (8787), NC_DATA_DIR.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.NC_DATA_DIR || path.join(APP_DIR, '..', 'data');
const PORT = Number(process.env.NC_PROXY_PORT || 8788);
const TARGET = Number(process.env.NC_PORT || 8787);
const USER = 'writer';
const FILE = path.join(DATA, 'remote-access.txt');

if (!fs.existsSync(FILE)) {
  const pw = crypto.randomBytes(12).toString('base64url');
  fs.writeFileSync(FILE, `Remote access for Parchment & Quills\nuser: ${USER}\npassword: ${pw}\n`);
}
const password = fs.readFileSync(FILE, 'utf8').match(/^password: (.+)$/m)[1].trim();
const expected = Buffer.from(`${USER}:${password}`);

// Slow down guessing: after 10 failures from one address, refuse it for 15 minutes.
const failures = new Map();
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress);

// API calls get JSON errors (the app parses every /api reply); pages get plain text.
function fail(req, res, status, msg, headers = {}) {
  const api = req.url.startsWith('/api/');
  res.writeHead(status, { ...headers, 'Content-Type': api ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8' });
  res.end(api ? JSON.stringify({ error: msg }) : msg);
}

function authorized(req) {
  const m = /^Basic (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const given = Buffer.from(m[1], 'base64');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

http.createServer((req, res) => {
  const ip = clientIp(req);
  const f = failures.get(ip);
  if (f && f.count >= 10 && Date.now() - f.since < 15 * 60_000) { fail(req, res, 429, 'Too many attempts'); return; }
  if (!authorized(req)) {
    if (req.headers.authorization) {
      const fresh = !f || Date.now() - f.since >= 15 * 60_000;
      failures.set(ip, fresh ? { count: 1, since: Date.now() } : { count: f.count + 1, since: f.since });
    }
    fail(req, res, 401, 'Login required', { 'WWW-Authenticate': 'Basic realm="Parchment & Quills", charset="UTF-8"' });
    return;
  }
  failures.delete(ip);
  const headers = { ...req.headers, host: `127.0.0.1:${TARGET}` };
  delete headers.authorization;
  const up = http.request({ host: '127.0.0.1', port: TARGET, method: req.method, path: req.url, headers }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res); // streams AI replies as they arrive
  });
  up.on('error', () => { if (res.headersSent) res.end(); else fail(req, res, 502, 'The app is not running on port ' + TARGET); });
  req.pipe(up);
}).listen(PORT, '127.0.0.1', () => console.log(`Password gate on http://127.0.0.1:${PORT} -> app on ${TARGET} (login in ${FILE})`));
