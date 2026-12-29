import { useEffect, useState } from 'react';
import { api } from '../api';
import { TopNav, useApp } from '../App';
import type { Provider, SavedConnection, Settings, TtsSettings as Tts, Voice } from '../types';

type Presets = Record<Provider, { label: string; baseUrl: string; model: string }>;

const KEY_HINT: Record<Provider, string> = {
  local: 'Only if your server asks for one (vLLM --api-key, LM Studio, …).',
  openai: 'From platform.openai.com → API keys (starts with sk-). A ChatGPT Plus subscription does not include API use; the API is billed separately.',
  anthropic: 'From console.anthropic.com → API keys (starts with sk-ant-).',
  gemini: 'From aistudio.google.com → Get API key.',
  openrouter: 'From openrouter.ai → Keys. One key gives access to models from many companies.',
  custom: 'The key that service gave you.',
};

export function SettingsPage() {
  const { settings, setSettings } = useApp();
  const [s, setS] = useState<Settings | null>(settings);
  const [presets, setPresets] = useState<Presets | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [models, setModels] = useState<{ id: string; maxLen: number | null }[]>([]);
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (settings && !s) setS(settings); }, [settings, s]);
  useEffect(() => { api.providers().then(setPresets).catch(() => {}); }, []);
  if (!s) return <div className="page loading">Loading…</div>;

  const provider: Provider = s.provider || 'local';
  const set = (patch: Partial<Settings>) => { setS({ ...s, ...patch }); setSaved(false); };
  // Each provider keeps its own URL, key, model and thinking level; the top-level fields are the active connection.
  const withConn = (x: Settings): Settings => ({ ...x, connections: { ...x.connections, [x.provider || 'local']: { baseUrl: x.baseUrl, apiKey: x.apiKey, model: x.model, effort: x.effort || '' } } });
  const save = async () => { const next = await api.saveSettings(withConn(s)); setSettings(next); setS(next); setSaved(true); return next; };
  const switchProvider = (p: Provider) => {
    const cur = withConn(s);
    const conn = cur.connections[p] || { baseUrl: p === 'local' ? 'http://192.168.0.48:8000/v1' : presets?.[p]?.baseUrl || '', apiKey: '', model: presets?.[p]?.model || '' };
    setS({ ...cur, provider: p, ...conn, effort: conn.effort || '' }); setModels([]); setStatus(null); setSaved(false);
  };
  const test = async () => {
    setStatus({ ok: true, text: 'Connecting…' });
    try {
      await save();
      const m = await api.models();
      setModels(m);
      setStatus({ ok: true, text: `Connected. ${m.length} model${m.length === 1 ? '' : 's'}${m.length ? ': pick one below' : ''}.` });
    } catch (e) { setStatus({ ok: false, text: (e as Error).message }); }
  };
  const ownUrl = provider === 'local' || provider === 'custom';

  // ---- saved connections: switch between named setups without retyping URL, key and model ----
  const saved_ = s.savedConnections || [];
  const active = saved_.find((c) => c.id === s.activeConnection);
  const snapshot = (id: string, name: string): SavedConnection => ({
    id, name, provider, baseUrl: s.baseUrl, apiKey: s.apiKey, model: s.model, effort: s.effort || '', temperature: s.temperature, maxTokens: s.maxTokens,
  });
  const persist = async (patch: Partial<Settings>) => {
    const next = await api.saveSettings(withConn({ ...s, ...patch }));
    setSettings(next); setS(next); setSaved(true); setModels([]); setStatus(null);
  };
  const switchTo = (id: string) => {
    const c = saved_.find((x) => x.id === id);
    if (!c) return persist({ activeConnection: '' });
    const { id: _id, name: _name, ...fields } = c;
    return persist({ ...fields, activeConnection: c.id });
  };
  const saveAsNew = () => {
    const name = window.prompt('Name for this connection', `${presets?.[provider]?.label || provider} · ${s.model || 'default model'}`);
    if (!name?.trim()) return;
    const id = Math.random().toString(36).slice(2, 10);
    return persist({ savedConnections: [...saved_, snapshot(id, name.trim())], activeConnection: id });
  };
  const updateActive = () => active && persist({ savedConnections: saved_.map((c) => (c.id === active.id ? snapshot(c.id, c.name) : c)) });
  const removeActive = () => active && window.confirm(`Remove the saved connection “${active.name}”? (The current settings stay as they are.)`)
    && persist({ savedConnections: saved_.filter((c) => c.id !== active.id), activeConnection: '' });
  const FIELDS = ['provider', 'baseUrl', 'apiKey', 'model', 'effort', 'temperature', 'maxTokens'] as const;
  const now = active ? snapshot(active.id, active.name) : null;
  const changed = !!active && !!now && FIELDS.some((k) => (now[k] ?? '') !== (active[k] ?? ''));

  return (
    <div className="page">
      <TopNav active="settings" />
      <main className="page-body">
        <h1 className="page-title">AI Connection</h1>
        <p className="page-sub">Your own server or a cloud AI with an API key. Requests go from this app's backend, so browser CORS rules don't apply; keys are stored only in <code>data/settings.json</code> on this computer.</p>
        <div className="card form narrow">
          <div className="saved-conns">
            <label>Saved connections
              <select className="input" value={active?.id || ''} onChange={(e) => switchTo(e.target.value)}>
                <option value="">{saved_.length ? '— not one of the saved ones —' : '— none saved yet —'}</option>
                {saved_.map((c) => <option key={c.id} value={c.id}>{c.name}{c.model ? ` (${c.model})` : ''}</option>)}
              </select>
            </label>
            <div className="row wrap">
              <button className="btn small" onClick={saveAsNew}>＋ Save as new…</button>
              {active && <button className="btn small" disabled={!changed} onClick={updateActive} title="Store the fields below in this saved connection">Update “{active.name}”</button>}
              {active && <button className="btn small ghost" onClick={removeActive}>Remove</button>}
            </div>
            <p className="muted small">Pick one to switch to it straight away: provider, server, key, model and generation settings all change together. {changed ? 'You changed fields below since picking it: Update stores them in it.' : ''}</p>
          </div>
          <label>Provider
            <select className="input" value={provider} onChange={(e) => switchProvider(e.target.value as Provider)}>
              {(presets ? Object.entries(presets).map(([k, v]) => [k, v.label]) : [['local', 'Local server']]).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          {ownUrl
            ? <label>Base URL<input className="input" value={s.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder={provider === 'local' ? 'http://192.168.0.48:8000/v1' : 'https://…/v1'} /></label>
            : <p className="muted small">Server: {presets?.[provider]?.baseUrl}</p>}
          <label>API key<input className="input" type="password" autoComplete="off" value={s.apiKey} onChange={(e) => set({ apiKey: e.target.value })} placeholder={provider === 'local' ? '(optional)' : 'paste your key'} /></label>
          <p className="muted small">{KEY_HINT[provider]}{provider !== 'local' && ' Text you send to the AI (your scenes, codex, chats) goes to this company.'}</p>
          <label>Default model
            <div className="row">
              <input className="input grow" value={s.model} onChange={(e) => set({ model: e.target.value })} placeholder={presets?.[provider]?.model || 'model id'} />
              <button className="btn" onClick={test}>Test & load models</button>
            </div>
          </label>
          {status && <div className={status.ok ? 'notice' : 'alert'}>{status.text}</div>}
          {models.length > 0 && <ModelList models={models} value={s.model} onPick={(model) => set({ model })} />}
          <h3>Generation</h3>
          {provider === 'anthropic' ? (
            <>
              <label>Effort (how hard Claude thinks before answering)
                <select className="input" value={s.effort || ''} onChange={(e) => set({ effort: e.target.value })}>
                  <option value="">Model default</option>
                  {['low', 'medium', 'high', 'xhigh', 'max'].map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </label>
              <label>Max tokens per answer<input className="input" type="number" min="1" value={s.maxTokens ?? ''} placeholder="64000" onChange={(e) => set({ maxTokens: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              <p className="muted small">Claude's reasoning is shown in the collapsible “Reasoning” box. Current Claude models don't take a temperature, so none is sent. If Claude declines a request, it is retried once on a fallback Claude model automatically.</p>
            </>
          ) : (
            <>
              {provider === 'openai' && (
                <>
                  <label>Thinking level (how hard the model thinks before answering)
                    <select className="input" value={s.effort || ''} onChange={(e) => set({ effort: e.target.value })}>
                      <option value="">Model default</option>
                      {['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map((x) => <option key={x} value={x}>{x}</option>)}
                    </select>
                  </label>
                  <p className="muted small">Higher levels are slower and cost more. Each model takes only some of them (low, medium and high are the safest); you get a message if yours doesn't. For models that don't think, keep “Model default”. Thinking models may also refuse a temperature.</p>
                </>
              )}
              <p className="muted small">NovelCrafter sends no sampling settings, so the server defaults apply. Leave these empty to behave the same.</p>
              <div className="row">
                <label className="grow">Temperature<input className="input" type="number" step="0.05" min="0" max="2" value={s.temperature ?? ''} onChange={(e) => set({ temperature: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label className="grow">Max tokens<input className="input" type="number" min="1" value={s.maxTokens ?? ''} onChange={(e) => set({ maxTokens: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              </div>
              {provider === 'local' && <p className="muted small">GLM always reasons before answering; the reasoning is kept out of your text and shown in a collapsible “Reasoning” box.</p>}
            </>
          )}
          <h3>Persona</h3>
          <label>Details about you, sent to the AI as {'{personas}'}<textarea className="input" rows={5} value={s.persona} onChange={(e) => set({ persona: e.target.value })} placeholder="e.g. I write dark fantasy for adults; I prefer British spelling…" /></label>
          <div className="row"><button className="btn primary" onClick={save}>Save</button>{saved && <span className="muted small">Saved.</span>}</div>
        </div>
        <TtsSettings s={s} set={set} save={save} />
      </main>
    </div>
  );
}

const PROVIDERS: Record<Tts['provider'], { label: string; hint: string }> = {
  chatterbox: { label: 'Chatterbox (local)', hint: 'Your Chatterbox TTS API, e.g. http://192.168.0.48:4123 on the Linux machine. Start it with the “Start Chatterbox” launcher there.' },
  elevenlabs: { label: 'ElevenLabs', hint: 'Cloud voices from elevenlabs.io: paste an API key from elevenlabs.io → Developers → API keys, then Get voices. Text you listen to is sent to ElevenLabs.' },
  openai: { label: 'OpenAI-compatible', hint: 'Any server with POST /audio/speech (OpenAI, Kokoro, etc.).' },
};

/** Every model the server offers, in a list that scrolls, with a filter for the long ones. */
function ModelList({ models, value, onPick }: { models: { id: string; maxLen: number | null }[]; value: string; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const shown = models.filter((m) => m.id.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="model-list">
      {models.length > 8 && <input className="input" aria-label="Filter models" placeholder={`Filter ${models.length} models…`} value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="model-list-items" role="listbox" aria-label="Models">
        {shown.map((m) => (
          <button key={m.id} type="button" role="option" aria-selected={m.id === value} className={m.id === value ? 'on' : ''} onClick={() => onPick(m.id)}>
            <span>{m.id}</span>{m.maxLen ? <span className="muted tiny">{m.maxLen.toLocaleString()} ctx</span> : null}
          </button>
        ))}
        {!shown.length && <div className="muted small">No model matches “{q}”.</div>}
      </div>
    </div>
  );
}

const ELEVEN_MODELS = [
  ['eleven_multilingual_v2', 'Multilingual v2 (most natural, default)'],
  ['eleven_v3', 'Eleven v3 (most expressive; understands [whispers], [laughs]…)'],
  ['eleven_flash_v2_5', 'Flash v2.5 (fastest, cheapest)'],
  ['eleven_turbo_v2_5', 'Turbo v2.5'],
];

function Slider({ label, hint, value, onChange, min = 0, max = 1, step = 0.05, def }: {
  label: string; hint: string; value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; def: number;
}) {
  return (
    <label className="slider-row">
      <span className="row"><b className="small">{label}</b><span className="muted small">{value == null ? `voice default (${def})` : value}</span><span className="grow" />
        {value != null && <button type="button" className="link-btn small" onClick={() => onChange(null)}>reset</button>}</span>
      <input type="range" min={min} max={max} step={step} value={value ?? def} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="muted tiny">{hint}</span>
    </label>
  );
}

function TtsSettings({ s, set, save }: { s: Settings; set: (p: Partial<Settings>) => void; save: () => Promise<Settings> }) {
  const tts = s.tts;
  const [voices, setVoices] = useState<Voice[]>([]);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const t = (patch: Partial<Tts>) => set({ tts: { ...tts, ...patch } });
  const num = (v: string) => (v === '' ? null : Number(v));
  const eleven = tts.provider === 'elevenlabs';

  const getVoices = async () => {
    setStatus({ ok: true, text: 'Loading voices…' });
    try {
      await save();
      const v = await api.voices();
      setVoices(v);
      setStatus({ ok: true, text: `Connected. ${v.length} voice(s).` });
      return v;
    } catch (e) { setStatus({ ok: false, text: (e as Error).message }); return []; }
  };
  const test = async () => {
    const v = voices.length ? voices : await getVoices();
    try {
      setStatus({ ok: true, text: 'Playing a sample…' });
      await save();
      const url = await api.speak('Hello! This is how your stories will sound.', tts.defaultVoice || v[0]?.id || '');
      await new Audio(url).play();
      setStatus({ ok: true, text: 'Playing a sample.' });
    } catch (e) { setStatus({ ok: false, text: (e as Error).message }); }
  };
  const shown = voices.filter((v) => !filter || `${v.name} ${v.description} ${v.category}`.toLowerCase().includes(filter.toLowerCase()));
  const current = voices.find((v) => v.id === tts.defaultVoice);

  return (
    <div className="card form narrow" style={{ marginTop: 24 }}>
      <h3>Voice (read aloud)</h3>
      <p className="muted small">Used by 📖 Read → 🔊 Listen. Each character can get their own voice from the Voices… button in the player.</p>
      <label>Provider
        <select className="input" value={tts.provider} onChange={(e) => t({ provider: e.target.value as Tts['provider'] })}>
          {Object.entries(PROVIDERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </label>
      <p className="muted small">{PROVIDERS[tts.provider].hint}</p>
      {!eleven && <label>Server URL<input className="input" value={tts.baseUrl} onChange={(e) => t({ baseUrl: e.target.value })} placeholder="http://192.168.0.48:4123" /></label>}
      {tts.provider !== 'chatterbox' && <label>API key<input className="input" type="password" autoComplete="off" value={tts.apiKey} onChange={(e) => t({ apiKey: e.target.value })} /></label>}
      {eleven ? (
        <label>Model
          <select className="input" value={tts.model || 'eleven_multilingual_v2'} onChange={(e) => t({ model: e.target.value })}>
            {ELEVEN_MODELS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            {tts.model && !ELEVEN_MODELS.some(([id]) => id === tts.model) && <option value={tts.model}>{tts.model}</option>}
          </select>
        </label>
      ) : tts.provider !== 'chatterbox' && <label>Model<input className="input" value={tts.model} onChange={(e) => t({ model: e.target.value })} placeholder="tts-1" /></label>}
      <label>Default voice
        <div className="row">
          <input className="input grow" list="tts-voices" value={tts.defaultVoice} onChange={(e) => t({ defaultVoice: e.target.value })} placeholder="(server default)" />
          <datalist id="tts-voices">{voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</datalist>
          <button className="btn" onClick={getVoices}>Get voices</button>
          <button className="btn" onClick={test}>Test voice</button>
        </div>
        {current && <span className="muted small">{current.name}{current.description ? ` · ${current.description}` : ''}</span>}
      </label>
      {status && <div className={status.ok ? 'notice' : 'alert'}>{status.text}</div>}
      {voices.length > 0 && (
        <div className="voice-browser">
          <input className="input" placeholder={`Search ${voices.length} voices…`} value={filter} onChange={(e) => setFilter(e.target.value)} />
          <div className="voice-list">
            {shown.map((v) => (
              <div key={v.id} className={`voice-item ${v.id === tts.defaultVoice ? 'on' : ''}`}>
                <div className="grow">
                  <b>{v.name}</b>{v.category ? <span className="muted tiny"> · {v.category}</span> : null}
                  {v.description && <div className="muted tiny">{v.description}</div>}
                </div>
                {v.previewUrl && <button className="btn tiny" title="Play ElevenLabs' sample (free)" onClick={() => new Audio(v.previewUrl).play()}>▶</button>}
                <button className="btn tiny" disabled={v.id === tts.defaultVoice} onClick={() => t({ defaultVoice: v.id })}>{v.id === tts.defaultVoice ? 'Default' : 'Use'}</button>
              </div>
            ))}
          </div>
          <p className="muted tiny">Per-character voices: 📖 Read → 🔊 Listen → Voices…</p>
        </div>
      )}
      {eleven && (
        <>
          <h4>Voice style</h4>
          <Slider label="Stability" def={0.5} value={tts.stability} onChange={(v) => t({ stability: v })} hint="Low = more emotional and varied; high = steady and consistent." />
          <Slider label="Similarity" def={0.75} value={tts.similarity} onChange={(v) => t({ similarity: v })} hint="How closely to stick to the original voice." />
          <Slider label="Style exaggeration" def={0} value={tts.style} onChange={(v) => t({ style: v })} hint="Amplifies the speaker's style. Above 0 is slower and less stable." />
          <Slider label="Speed" def={1} min={0.7} max={1.2} step={0.01} value={tts.speed} onChange={(v) => t({ speed: v })} hint="0.7 (slow) to 1.2 (fast)." />
          <label className="row small"><input type="checkbox" checked={tts.speakerBoost !== false} onChange={(e) => t({ speakerBoost: e.target.checked })} /> Speaker boost (closer to the original voice, slightly slower)</label>
          {tts.model === 'eleven_v3' && <p className="muted small">Eleven v3 reads audio tags in the text, e.g. <code>[whispers]</code>, <code>[sighs]</code>, <code>[excited]</code>.</p>}
        </>
      )}
      {tts.provider === 'chatterbox' && (
        <div className="row">
          <label className="grow">Emotion (0.25–2)<input className="input" type="number" step="0.05" min="0.25" max="2" value={tts.exaggeration ?? ''} placeholder="0.5" onChange={(e) => t({ exaggeration: num(e.target.value) })} /></label>
          <label className="grow">Pace / CFG (0–1)<input className="input" type="number" step="0.05" min="0" max="1" value={tts.cfgWeight ?? ''} placeholder="0.5" onChange={(e) => t({ cfgWeight: num(e.target.value) })} /></label>
          <label className="grow">Temperature<input className="input" type="number" step="0.05" min="0.05" max="5" value={tts.temperature ?? ''} placeholder="0.8" onChange={(e) => t({ temperature: num(e.target.value) })} /></label>
        </div>
      )}
      <div className="row"><button className="btn primary" onClick={save}>Save voice settings</button></div>
    </div>
  );
}
