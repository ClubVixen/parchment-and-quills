import { useCallback, useEffect, useRef, useState } from 'react';
import { api, generate, type StreamHandlers, type StreamResult } from '../api';
import { useApp } from '../App';
import { useWorkspace } from '../views/Workspace';
import type { ContextItem, GenerateRequest, Prompt, PromptInput, PromptMessage } from '../types';
import { chapterNumber, flatScenes, sceneLabel } from '../util';

export type Inputs = Record<string, string | string[]>;

/** Inputs a prompt shows: its own plus those of included components (e.g. Instructions, Additional Context). */
export const promptInputs = (p: Prompt | undefined): PromptInput[] => p?.allInputs || p?.inputs || [];

export function defaultInputs(p: Prompt | undefined): Inputs {
  const out: Inputs = {};
  for (const i of promptInputs(p)) if (i.default != null && i.default !== '') out[i.name] = i.default;
  return out;
}

const isEmpty = (v: string | string[] | undefined) => (Array.isArray(v) ? !v.some((x) => x.trim()) : !String(v ?? '').trim());

/** Required inputs that still have no value (context inputs are never required). */
export function missingInputs(p: Prompt | undefined, inputs: Inputs): PromptInput[] {
  return promptInputs(p).filter((i) => i.required && !i.types.includes('context') && isEmpty(inputs[i.name] ?? i.default));
}

// ---------- streaming hook ----------

export function useGeneration() {
  const [busy, setBusy] = useState(false);
  const [content, setContent] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [error, setError] = useState('');
  const [meta, setMeta] = useState<{ codex: string[]; promptTokensApprox: number } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const failed = useRef(false);

  /** Show a stream as it arrives. `start` opens it: a new request, or reconnecting to one the server is running. */
  const runWith = useCallback(async (start: (h: StreamHandlers, signal: AbortSignal) => Promise<StreamResult | null>): Promise<StreamResult | null> => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    failed.current = false;
    setBusy(true); setContent(''); setReasoning(''); setError(''); setMeta(null);
    try {
      return await start({
        onMeta: setMeta,
        onDelta: (d) => {
          if (d.reasoning) setReasoning((r) => r + d.reasoning);
          if (d.content) setContent((c) => c + d.content);
        },
      }, ac.signal);
    } catch (e) {
      if (!ac.signal.aborted && (e as Error).message !== 'Stopped') { failed.current = true; setError((e as Error).message); }
      return null;
    } finally {
      if (abort.current === ac) setBusy(false);
    }
  }, []);
  const run = useCallback((req: GenerateRequest) => runWith((h, signal) => generate(req, h, signal)), [runWith]);

  const stop = useCallback(() => { abort.current?.abort(); setBusy(false); }, []);
  const reset = useCallback(() => { setContent(''); setReasoning(''); setError(''); setMeta(null); }, []);
  useEffect(() => () => abort.current?.abort(), []);
  return { busy, content, reasoning, error, meta, run, runWith, failed, stop, reset, setContent };
}

// ---------- model picker ----------

// Kept per connection, so switching provider or key loads that one's models. A failed load is tried again next time.
let modelCache: { key: string; list: Promise<{ id: string }[]> } | null = null;
export function ModelSelect({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  const { settings } = useApp();
  const [models, setModels] = useState<{ id: string }[]>([]);
  const key = settings ? [settings.provider, settings.baseUrl, settings.apiKey].join('|') : '';
  useEffect(() => {
    if (!key) return;
    if (modelCache?.key !== key) {
      const mine = { key, list: api.models().catch(() => { if (modelCache === mine) modelCache = null; return [] as { id: string }[]; }) };
      modelCache = mine;
    }
    let live = true;
    modelCache.list.then((m) => { if (live) setModels(m); });
    return () => { live = false; };
  }, [key]);
  return (
    <select className="input inline" value={value} onChange={(e) => onChange(e.target.value)} title="Model">
      <option value="">{settings?.model || 'Default model'} (default)</option>
      {models.filter((m) => m.id !== settings?.model).map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
    </select>
  );
}

// ---------- reasoning disclosure ----------

export function Reasoning({ text, busy }: { text: string; busy?: boolean }) {
  if (!text) return null;
  return (
    <details className="reasoning">
      <summary>{busy ? 'Thinking…' : 'Reasoning'} <span className="muted tiny">({text.length.toLocaleString()} chars)</span></summary>
      <pre>{text}</pre>
    </details>
  );
}

// ---------- inputs form ----------

export function InputsForm({ prompt, inputs, setInputs, context, setContext, autoCodex }: {
  prompt: Prompt; inputs: Inputs; setInputs: (i: Inputs) => void; context: ContextItem[]; setContext: (c: ContextItem[]) => void;
  /** Chats: names of the codex entries that go along without being picked. */
  autoCodex?: string[];
}) {
  const set = (name: string, v: string | string[]) => setInputs({ ...inputs, [name]: v });
  const defs = promptInputs(prompt);
  const field = (inp: PromptInput) => (
    <div key={inp.name} className="field">
      <div className="field-head"><b>{inp.displayName || inp.name}</b> {inp.required && <span className="chip tiny">Required</span>} <span className="muted small">{inp.description}</span></div>
      <InputField inp={inp} value={inputs[inp.name] ?? inp.default} onChange={(v) => set(inp.name, v)} context={context} setContext={setContext} autoCodex={autoCodex} />
    </div>
  );
  // Like NovelCrafter, inputs marked hideInput (Instructions, beat Amount) sit behind "More options".
  const shown = defs.filter((i) => !i.hideInput);
  const more = defs.filter((i) => i.hideInput);
  const changed = more.some((i) => !isEmpty(inputs[i.name]) && String(inputs[i.name]) !== String(i.default ?? ''));
  return (
    <div className="form">
      {shown.map(field)}
      {!!more.length && (
        <details className="more-inputs" open={changed}>
          <summary className="muted small">More options: {more.map((i) => i.displayName || i.name).join(', ')}</summary>
          {more.map(field)}
        </details>
      )}
      {!defs.length && <div className="muted small">This prompt has no inputs.</div>}
    </div>
  );
}

/** "Group: Label" options are grouped, like NovelCrafter's dropdowns ("Fantasy: Dark" goes under Fantasy). */
function groupOptions(options: string[]) {
  const groups = new Map<string, string[]>();
  for (const o of options) {
    const i = o.indexOf(': ');
    const g = i > 0 ? o.slice(0, i) : '';
    groups.set(g, [...(groups.get(g) || []), o]);
  }
  return groups;
}

function InputField({ inp, value, onChange, context, setContext, autoCodex }: {
  autoCodex?: string[];
  inp: PromptInput; value: string | string[] | undefined; onChange: (v: string | string[]) => void; context: ContextItem[]; setContext: (c: ContextItem[]) => void;
}) {
  const { novel } = useWorkspace();
  const { settings } = useApp();
  const customs = settings?.customOptions?.[inp.name] || [];
  const types = inp.types;
  const options = types.includes('dropdown') ? inp.options || [] : [];
  const allowText = types.includes('text');
  if (types.includes('context')) return <ContextPicker value={context} onChange={setContext} autoCodex={autoCodex} />;
  if (types.includes('checkbox')) return <label className="row small"><input type="checkbox" checked={value === 'true'} onChange={(e) => onChange(e.target.checked ? 'true' : '')} /> Yes</label>;

  if (types.includes('scene')) {
    const scenes = flatScenes(novel);
    const str = Array.isArray(value) ? value[0] || '' : value || '';
    const picked = str.startsWith('scene:') ? str.slice(6) : '';
    const sc = scenes.find((r) => r.scene.id === picked);
    return (
      <>
        <select className="input" value={picked} onChange={(e) => onChange(e.target.value ? `scene:${e.target.value}` : '')}>
          <option value="">{allowText ? 'Choose a scene… (or write below)' : 'Choose a scene…'}</option>
          {scenes.map((r) => <option key={r.scene.id} value={r.scene.id}>{sceneLabel(r)}{inp.sceneMode !== 'content' && !r.scene.summary ? ' (no summary)' : ''}</option>)}
        </select>
        {sc && <div className="muted small">{inp.sceneMode === 'content' ? 'The scene text is sent.' : sc.scene.summary || 'This scene has no summary yet.'}</div>}
        {allowText && !picked && <textarea className="input" rows={3} value={str} placeholder={inp.placeholder || 'Scene summary'} onChange={(e) => onChange(e.target.value)} />}
      </>
    );
  }

  if (inp.mode === 'multiple') {
    const arr = Array.isArray(value) ? value : value ? [value] : [];
    const chosen = arr.filter((x) => options.includes(x));
    const free = arr.filter((x) => !options.includes(x)).join('\n');
    const toggle = (o: string) => onChange([...(chosen.includes(o) ? chosen.filter((x) => x !== o) : [...chosen, o]), ...(free ? [free] : [])]);
    return (
      <>
        {!!options.length && <div className="chips">{options.map((o) => <button key={o} className={chosen.includes(o) ? 'chip toggle on' : 'chip toggle'} onClick={() => toggle(o)}>{o}</button>)}</div>}
        {allowText && <textarea className="input" rows={2} placeholder={inp.placeholder || 'Your own instructions (optional)'} value={free} onChange={(e) => onChange([...chosen, ...(e.target.value ? [e.target.value] : [])])} />}
      </>
    );
  }

  const str = Array.isArray(value) ? value.join('\n') : value || '';
  const own = allowText && options.length ? customs : [];
  const isOption = options.includes(str) || own.some((o) => o.value === str);
  const groups = groupOptions(options);
  const asSelect = options.length > 8 || groups.size > 1;
  return (
    <div className="input-with-options">
      {!!options.length && (asSelect ? (
        <select className="input" value={isOption ? str : ''} onChange={(e) => onChange(e.target.value)}>
          <option value="">{allowText ? 'Choose… (or type your own below)' : 'Choose…'}</option>
          {own.length > 0 && <optgroup label="Your own">{own.map((o) => <option key={o.value} value={o.value}>{o.value}</option>)}</optgroup>}
          {[...groups].map(([group, opts]) => (group
            ? <optgroup key={group} label={group}>{opts.map((o) => <option key={o} value={o}>{o}</option>)}</optgroup>
            : opts.map((o) => <option key={o} value={o}>{o}</option>)))}
        </select>
      ) : (
        <div className="chips">
          {options.map((o) => <button key={o} className={str === o ? 'chip toggle on' : 'chip toggle'} onClick={() => onChange(str === o ? '' : o)}>{o}</button>)}
          {allowText && <span className="muted small">or</span>}
        </div>
      ))}
      {allowText && (options.length
        ? <input className="input" value={options.includes(str) ? '' : str} placeholder={inp.placeholder || `Your own ${inp.name.toLowerCase()}…`} onChange={(e) => onChange(e.target.value)} />
        : <textarea className="input" rows={3} value={str} placeholder={inp.placeholder || inp.description} onChange={(e) => onChange(e.target.value)} />)}
      {allowText && options.length > 0 && str.trim() && !options.includes(str) && <CustomDefinition name={inp.name} value={str.trim()} />}
    </div>
  );
}

/** Define your own answer (e.g. a genre that isn't in the list): saved for reuse and sent to the AI with it. */
function CustomDefinition({ name, value }: { name: string; value: string }) {
  const { settings, setSettings } = useApp();
  const list = settings?.customOptions?.[name] || [];
  const saved = list.find((o) => o.value.toLowerCase() === value.toLowerCase());
  const [def, setDef] = useState(saved?.definition || '');
  const [state, setState] = useState<'' | 'saving' | 'saved'>('');
  useEffect(() => { setDef(saved?.definition || ''); setState(''); }, [value, saved?.definition]);
  const store = async (next: typeof list) => {
    setState('saving');
    const s = await api.saveSettings({ customOptions: { ...(settings?.customOptions || {}), [name]: next } });
    setSettings(s); setState('saved');
  };
  return (
    <div className="custom-def">
      <label className="small">What “{value}” means <span className="muted">(sent to the AI with it)</span>
        <textarea className="input" rows={3} value={def} onChange={(e) => { setDef(e.target.value); setState(''); }}
          placeholder={name === 'Genre' ? 'e.g. A branching visual-novel romance: player choices, sibling rivalry, slow burn, darkly comic narration…' : 'Describe it for the AI…'} />
      </label>
      <div className="row">
        <button className="btn small" disabled={state === 'saving' || (!!saved && saved.definition === def)} onClick={() => store([...list.filter((o) => o !== saved), { value, definition: def }])}>{saved ? 'Save definition' : `Save “${value}” to the list`}</button>
        {saved && <button className="btn small ghost danger" onClick={() => store(list.filter((o) => o !== saved))}>Remove from list</button>}
        {state === 'saved' && <span className="muted small">Saved.</span>}
      </div>
    </div>
  );
}

// ---------- context picker ----------

export function contextLabel(novel: ReturnType<typeof useWorkspace>['novel'], c: ContextItem) {
  const scenes = flatScenes(novel);
  switch (c.type) {
    case 'outline': return 'Novel outline (all summaries)';
    case 'manuscript': return 'Full manuscript';
    case 'storyMap': return 'Choice map (choices, flags, routes)';
    case 'codex': return `Codex: ${novel.codex.find((e) => e.id === c.id)?.name || '?'}`;
    case 'scene': { const r = scenes.find((s) => s.scene.id === c.id); return r ? `Scene text: ${sceneLabel(r)}` : 'Scene (deleted)'; }
    case 'sceneSummary': { const r = scenes.find((s) => s.scene.id === c.id); return r ? `Summary: ${sceneLabel(r)}` : 'Summary (deleted)'; }
    case 'act': { const i = novel.acts.findIndex((a) => a.id === c.id); return i >= 0 ? `Act ${i + 1}${novel.acts[i].title ? `: ${novel.acts[i].title}` : ''}` : 'Act (deleted)'; }
    case 'chapter': { const ch = novel.acts.flatMap((a) => a.chapters).find((x) => x.id === c.id); return ch ? `Chapter ${chapterNumber(novel, ch.id)}${ch.title ? `: ${ch.title}` : ''}` : 'Chapter (deleted)'; }
    case 'text': return `Note: ${c.text.slice(0, 40)}`;
  }
}

export function ContextPicker({ value, onChange, autoCodex = [] }: { value: ContextItem[]; onChange: (c: ContextItem[]) => void; autoCodex?: string[] }) {
  const { novel } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ContextItem['type']>('outline');
  const [pick, setPick] = useState('');
  const [text, setText] = useState('');
  const scenes = flatScenes(novel);
  const chapters = novel.acts.flatMap((a) => a.chapters);

  const add = () => {
    let item: ContextItem | null = null;
    if (kind === 'outline' || kind === 'manuscript' || kind === 'storyMap') item = { type: kind };
    else if (kind === 'text') item = text.trim() ? { type: 'text', text } : null;
    else if (pick) item = { type: kind, id: pick } as ContextItem;
    const same = (c: ContextItem) => JSON.stringify(c) === JSON.stringify(item);
    if (item && !value.some(same)) onChange([...value, item]);
    setOpen(false); setPick(''); setText('');
  };

  return (
    <div className="context-picker">
      <div className="chips">
        {value.map((c, i) => (
          <span key={i} className="chip">{contextLabel(novel, c)} <button className="chip-x" onClick={() => onChange(value.filter((_, j) => j !== i))}>×</button></span>
        ))}
        <button className="chip toggle" onClick={() => setOpen(!open)}>+ Context</button>
      </div>
      {open && (
        <div className="context-add">
          <select className="input inline" value={kind} onChange={(e) => { setKind(e.target.value as ContextItem['type']); setPick(''); }}>
            <option value="outline">Novel outline (all summaries)</option>
            <option value="manuscript">Full manuscript</option>
            <option value="storyMap">Choice map (choices, flags, routes)</option>
            <option value="act">An act (full text)</option>
            <option value="chapter">A chapter (full text)</option>
            <option value="scene">A scene (full text)</option>
            <option value="sceneSummary">A scene summary</option>
            <option value="codex">A codex entry</option>
            <option value="text">Custom note</option>
          </select>
          {(kind === 'scene' || kind === 'sceneSummary') && (
            <select className="input inline" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose scene…</option>
              {scenes.map((r) => <option key={r.scene.id} value={r.scene.id}>{sceneLabel(r)}</option>)}
            </select>
          )}
          {kind === 'chapter' && (
            <select className="input inline" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose chapter…</option>
              {chapters.map((c) => <option key={c.id} value={c.id}>Chapter {chapterNumber(novel, c.id)}{c.title ? `: ${c.title}` : ''}</option>)}
            </select>
          )}
          {kind === 'act' && (
            <select className="input inline" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose act…</option>
              {novel.acts.map((a, i) => <option key={a.id} value={a.id}>Act {i + 1}{a.title ? `: ${a.title}` : ''}</option>)}
            </select>
          )}
          {kind === 'codex' && (
            <select className="input inline" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose entry…</option>
              {novel.codex.map((e) => {
                const picked = value.some((c) => c.type === 'codex' && c.id === e.id);
                const note = picked ? ' (picked)' : e.includeInAI === false ? ' (set to never be sent)' : autoCodex.includes(e.name) ? ' (already sent)' : '';
                return <option key={e.id} value={e.id} disabled={picked || e.includeInAI === false}>{e.name || 'Unnamed'}{note}</option>;
              })}
            </select>
          )}
          {kind === 'text' && <textarea className="input" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Anything else the AI should know" />}
          <button className="btn small primary" onClick={add}>Add</button>
        </div>
      )}
    </div>
  );
}

// ---------- tweak & generate dialog ----------

export type DialogResult = { promptId: string; inputs: Inputs; model: string; context: ContextItem[] };

export function GenerateDialog({ kind, initial, buildRequest, onGenerate, onClose, title = 'Generate Text' }: {
  kind: Prompt['kind'];
  initial: Partial<DialogResult>;
  buildRequest: (r: DialogResult) => GenerateRequest;
  onGenerate: (r: DialogResult) => void;
  onClose: () => void;
  title?: string;
}) {
  const { prompts } = useApp();
  const { saveNow } = useWorkspace();
  const options = prompts.filter((p) => p.kind === kind);
  const [promptId, setPromptId] = useState(initial.promptId || options[0]?.id || '');
  const prompt = prompts.find((p) => p.id === promptId);
  const [inputs, setInputs] = useState<Inputs>(initial.inputs || defaultInputs(prompt));
  const [context, setContext] = useState<ContextItem[]>(initial.context || []);
  const [model, setModel] = useState(initial.model || '');
  const [tab, setTab] = useState<'tweak' | 'preview'>('tweak');
  const [preview, setPreview] = useState<{ messages: PromptMessage[]; codex: string[] } | null>(null);
  const [previewErr, setPreviewErr] = useState('');

  const result: DialogResult = { promptId, inputs, model, context };
  const missing = missingInputs(prompt, inputs);

  useEffect(() => {
    if (tab !== 'preview') return;
    setPreview(null); setPreviewErr('');
    saveNow().then(() => api.preview(buildRequest(result))).then(setPreview).catch((e) => setPreviewErr(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  if (!prompt) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head"><h2>{title}</h2><button className="btn ghost" onClick={onClose}>× Close</button></div>
        <div className="tabs">
          <button className={tab === 'tweak' ? 'tab active' : 'tab'} onClick={() => setTab('tweak')}>Tweak</button>
          <button className={tab === 'preview' ? 'tab active' : 'tab'} onClick={() => setTab('preview')}>Preview</button>
          <div className="grow" />
          <select className="input inline" value={promptId} onChange={(e) => { setPromptId(e.target.value); setInputs(defaultInputs(prompts.find((p) => p.id === e.target.value))); }}>
            {options.map((p) => <option key={p.id} value={p.id}>{p.name}{p.system ? '' : ' (custom)'}</option>)}
          </select>
        </div>
        <div className="modal-body">
          {tab === 'tweak'
            ? <InputsForm prompt={prompt} inputs={inputs} setInputs={setInputs} context={context} setContext={setContext} />
            : <PromptPreview preview={preview} error={previewErr} />}
        </div>
        <div className="modal-foot">
          <ModelSelect value={model} onChange={setModel} />
          <div className="grow" />
          {!!missing.length && <span className="muted small">Required: {missing.map((m) => m.name).join(', ')}</span>}
          <button className="btn primary" disabled={!!missing.length} onClick={() => onGenerate(result)}>Generate</button>
        </div>
      </div>
    </div>
  );
}

export function PromptPreview({ preview, error }: { preview: { messages: PromptMessage[]; codex: string[] } | null; error: string }) {
  if (error) return <div className="alert">{error}</div>;
  if (!preview) return <div className="muted">Rendering…</div>;
  const total = preview.messages.reduce((n, m) => n + m.content.split(/\s+/).filter(Boolean).length, 0);
  return (
    <div className="preview">
      <div className="muted small">{total.toLocaleString()} words total · codex sent: {preview.codex.length ? preview.codex.join(', ') : 'none'}</div>
      {preview.messages.map((m, i) => (
        <div key={i} className="preview-msg">
          <div className="preview-role">{m.role === 'system' ? 'System Message' : m.role === 'assistant' ? 'AI' : 'User'} <button className="btn ghost tiny" onClick={() => navigator.clipboard.writeText(m.content)}>Copy</button></div>
          <pre>{m.content}</pre>
        </div>
      ))}
    </div>
  );
}
