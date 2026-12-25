// AI providers. Local servers (vLLM, LM Studio, Ollama), OpenAI, Gemini, OpenRouter and any other
// OpenAI-compatible service go through /chat/completions; Claude goes through the official Anthropic SDK.
// Every provider streams `reasoning` and `content` deltas separately.
import Anthropic from '@anthropic-ai/sdk';

/** Presets shown in AI Connection. `baseUrl` is fixed for the cloud services. */
export const PROVIDERS = {
  local: { label: 'Local server (vLLM, LM Studio, Ollama…)', baseUrl: '', model: '' },
  openai: { label: 'OpenAI (ChatGPT)', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5' },
  anthropic: { label: 'Anthropic (Claude)', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-5-5' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-pro' },
  openrouter: { label: 'OpenRouter (many models)', baseUrl: 'https://openrouter.ai/api/v1', model: '' },
  custom: { label: 'Other OpenAI-compatible service', baseUrl: '', model: '' },
};

const providerOf = (settings) => (PROVIDERS[settings.provider] ? settings.provider : 'local');
const baseUrlOf = (settings) => {
  const p = providerOf(settings);
  return (['local', 'custom'].includes(p) ? settings.baseUrl : PROVIDERS[p].baseUrl || settings.baseUrl).replace(/\/+$/, '');
};

// ---------- OpenAI-compatible ----------

function headers(settings) {
  return { 'Content-Type': 'application/json', ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}) };
}

async function call(url, init) {
  try { return await fetch(url, init); }
  catch (e) {
    if (e.name === 'AbortError' || e.name === 'TimeoutError') throw e;
    throw new Error(`Can't reach the AI server at ${new URL(url).origin} (${e.cause?.code || e.message}).`);
  }
}

const OPENAI_SKIP = /audio|realtime|transcribe|tts|image|dall-e|embedding|moderation|search|whisper|davinci|babbage|codex/i;

async function listOpenAIModels(settings) {
  const res = await call(baseUrlOf(settings) + '/models', { headers: headers(settings), signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Model list failed: HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 300)}`);
  const json = await res.json();
  let models = (json.data || json.models || []).map((m) => ({ id: String(m.id || m.name || '').replace(/^models\//, ''), maxLen: m.max_model_len ?? m.context_length ?? null }));
  if (providerOf(settings) === 'openai') models = models.filter((m) => /^(gpt|o\d|chatgpt)/.test(m.id) && !OPENAI_SKIP.test(m.id));
  return models.filter((m) => m.id).sort((a, b) => a.id.localeCompare(b.id));
}

async function streamOpenAI(settings, model, messages, onDelta, signal) {
  const provider = providerOf(settings);
  const body = { model, stream: true, messages };
  if (settings.temperature != null && settings.temperature !== '') body.temperature = Number(settings.temperature);
  // OpenAI's current models take max_completion_tokens; most other servers still use max_tokens.
  if (settings.maxTokens) body[provider === 'openai' ? 'max_completion_tokens' : 'max_tokens'] = Number(settings.maxTokens);
  if (settings.effort && provider === 'openai') body.reasoning_effort = settings.effort;
  if (settings.disableThinking && provider === 'local') body.chat_template_kwargs = { enable_thinking: false };
  if (provider !== 'local') body.stream_options = { include_usage: true };

  const res = await call(baseUrlOf(settings) + '/chat/completions', { method: 'POST', headers: headers(settings), body: JSON.stringify(body), signal });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (body.reasoning_effort && res.status === 400) {
      if (/reasoning.?effort/i.test(text)) throw new Error(`${model} doesn't accept the thinking level "${body.reasoning_effort}". Pick another one under AI Connection → Thinking level, or "Model default". OpenAI said: ${text.slice(0, 400)}`);
      if (body.temperature != null && /temperature/i.test(text)) throw new Error(`${model} doesn't accept a temperature with this thinking level. Empty Temperature under AI Connection. OpenAI said: ${text.slice(0, 400)}`);
    }
    throw new Error(`AI server returned HTTP ${res.status}: ${text.slice(0, 500)}`);
  }
  const decoder = new TextDecoder();
  let buf = '', content = '', reasoning = '', finish = null, usage = null;
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      let json;
      try { json = JSON.parse(data); } catch { continue; }
      if (json.usage) usage = json.usage;
      const choice = json.choices?.[0];
      if (!choice) continue;
      const d = choice.delta || {};
      const r = d.reasoning ?? d.reasoning_content;
      if (r) { reasoning += r; onDelta({ reasoning: r }); }
      if (d.content) { content += d.content; onDelta({ content: d.content }); }
      if (choice.finish_reason) finish = choice.finish_reason;
    }
  }
  return { content, reasoning, finish, usage, model };
}

// ---------- Claude (Anthropic SDK) ----------

const claudeClient = (settings) => new Anthropic({ apiKey: settings.apiKey || undefined });

/** Models that take adaptive thinking; older ones run without thinking. */
const ADAPTIVE = /^claude-(fable|mythos|opus-5|sonnet-5|haiku-5|opus-4-[678]|sonnet-4-6)/;
/** Models with the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK = /^claude-(fable-5-[12]|opus-5-5|opus-5$|sonnet-5-5)/;

/** System messages become the `system` field; the rest must alternate user/assistant and end with the user. */
function toClaude(messages) {
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
  const turns = [];
  for (const m of messages.filter((x) => x.role !== 'system' && String(x.content || '').trim())) {
    const last = turns.at(-1);
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else turns.push({ role: m.role, content: String(m.content) });
  }
  if (!turns.length || turns[0].role !== 'user') turns.unshift({ role: 'user', content: '(The conversation so far follows.)' });
  if (turns.at(-1).role !== 'user') turns.push({ role: 'user', content: 'Continue.' });
  return { system, messages: turns };
}

function claudeError(e) {
  if (e instanceof Anthropic.APIError) {
    const msg = e.error?.error?.message || e.message;
    return new Error(e.status ? `Claude returned HTTP ${e.status}: ${msg}` : `Can't reach Claude: ${msg}`);
  }
  return e;
}

async function listClaudeModels(settings) {
  try {
    const out = [];
    for await (const m of claudeClient(settings).models.list()) out.push({ id: m.id, maxLen: m.max_input_tokens ?? null });
    return out;
  } catch (e) { throw claudeError(e); }
}

async function streamClaude(settings, model, messages, onDelta, signal) {
  const { system, messages: turns } = toClaude(messages);
  const params = { model, max_tokens: Number(settings.maxTokens) || 64000, messages: turns };
  if (system) params.system = system;
  if (ADAPTIVE.test(model)) params.thinking = { type: 'adaptive', display: 'summarized' };
  if (settings.effort) params.output_config = { effort: settings.effort };
  if (FALLBACK.test(model)) { params.betas = ['server-side-fallback-2026-07-01']; params.fallbacks = 'default'; }

  let content = '', reasoning = '';
  try {
    const stream = claudeClient(settings).beta.messages.stream(params, { signal });
    for await (const ev of stream) {
      if (ev.type !== 'content_block_delta') continue;
      if (ev.delta.type === 'text_delta') { content += ev.delta.text; onDelta({ content: ev.delta.text }); }
      else if (ev.delta.type === 'thinking_delta' && ev.delta.thinking) { reasoning += ev.delta.thinking; onDelta({ reasoning: ev.delta.thinking }); }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal' && !content.trim()) {
      const why = final.stop_details?.explanation || final.stop_details?.category || '';
      throw new Error(`Claude declined this request${why ? ` (${why})` : ''}.`);
    }
    const usage = { prompt_tokens: final.usage?.input_tokens, completion_tokens: final.usage?.output_tokens };
    return { content, reasoning, finish: final.stop_reason, usage, model: final.model || model };
  } catch (e) {
    if (signal?.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
    throw claudeError(e);
  }
}

// ---------- public ----------

export async function listModels(settings) {
  return providerOf(settings) === 'anthropic' ? listClaudeModels(settings) : listOpenAIModels(settings);
}

/**
 * Stream a chat completion. Calls onDelta({ reasoning?, content? }) per chunk.
 * Body mirrors NovelCrafter (model + stream + messages); optional settings are only added when set.
 */
export async function streamChat(settings, { model, messages }, onDelta, signal) {
  const m = model || settings.model || PROVIDERS[providerOf(settings)].model;
  if (!m) throw new Error('Choose a model in AI Connection first.');
  return providerOf(settings) === 'anthropic'
    ? streamClaude(settings, m, messages, onDelta, signal)
    : streamOpenAI(settings, m, messages, onDelta, signal);
}
