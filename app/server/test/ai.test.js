import test from 'node:test';
import assert from 'node:assert/strict';
import * as ai from '../ai.js';

const chat = ai.streamChat;
const run = async (settings, reply) => {
  const real = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, init) => { sent = JSON.parse(init.body); return reply || new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n'); };
  try { return { result: await chat({ baseUrl: 'http://localhost:1/v1', apiKey: 'x', model: 'm', ...settings }, { messages: [{ role: 'user', content: 'Hello' }] }, () => {}), sent }; } finally { globalThis.fetch = real; }
};

test('the thinking level goes to OpenAI only, and only when set', async () => {
  assert.equal((await run({ provider: 'openai', effort: 'high' })).sent.reasoning_effort, 'high');
  assert.ok(!('reasoning_effort' in (await run({ provider: 'openai', effort: '' })).sent));
  for (const provider of ['local', 'gemini', 'openrouter', 'custom']) assert.ok(!('reasoning_effort' in (await run({ provider, effort: 'high' })).sent));
});

test('a level the model refuses is explained', async () => {
  const no = new Response('{"error":{"message":"Unsupported value: \'reasoning_effort\'"}}', { status: 400 });
  await assert.rejects(run({ provider: 'openai', effort: 'max' }, no), /doesn't accept the thinking level "max"/);
});
