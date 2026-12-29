import { useEffect, useRef, useState } from 'react';
import { api, generate, openChatStream, readChatStream, stopChat } from '../api';
import { Avatar, useApp } from '../App';
import { useWorkspace } from './Workspace';
import type { AutoContext, ChatMessage, EditTarget, Thread } from '../types';
import { InputsForm, ModelSelect, PromptPreview, Reasoning, useGeneration, defaultInputs, missingInputs } from '../components/Generate';
import { AssistantContent } from '../components/Revisions';
import { chapterNumber, flatScenes, sceneLabel } from '../util';
import { AutoTextarea } from '../components/AutoTextarea';

export function ChatView() {
  const { threads, activeThreadId, openThread, novel, reloadThreads } = useWorkspace();
  const thread = threads.find((t) => t.id === activeThreadId) || null;

  if (!thread) {
    return (
      <div className="chat-empty">
        <h2>Workshop chat</h2>
        <p className="muted">Talk through story beats, characters and structure with your local AI. Codex entries you mention are included automatically.</p>
        <button className="btn primary" onClick={async () => { const t = await api.newThread(novel.id); await reloadThreads(); openThread(t.id); }}>+ New thread</button>
        <div className="thread-grid">
          {threads.slice(0, 12).map((t) => (
            <div key={t.id} className="list-item card" onClick={() => openThread(t.id)}>
              <div className="clamp2">{t.title || <i className="muted">(Empty thread)</i>}</div>
              <div className="muted tiny">{t.messages.length} messages · {new Date(t.updatedAt).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }
  return <ThreadView key={thread.id} thread={thread} />;
}

function ThreadView({ thread }: { thread: Thread }) {
  const { novel, reloadThreads, saveNow, openThread, reloadChanges } = useWorkspace();
  const { prompts } = useApp();
  const chatPrompts = prompts.filter((p) => p.kind === 'chat');
  const [local, setLocal] = useState<Thread>(thread);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [showInputs, setShowInputs] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [preview, setPreview] = useState<{ messages: { role: 'system' | 'user' | 'assistant'; content: string }[]; codex: string[] } | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [auto, setAuto] = useState<AutoContext | null>(null);
  const gen = useGeneration();
  const bottom = useRef<HTMLDivElement>(null);
  const patchTimer = useRef<number | undefined>(undefined);
  const prompt = prompts.find((p) => p.id === local.promptId) || chatPrompts[0];

  useEffect(() => { setLocal(thread); }, [thread]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [local.messages.length, gen.content, pending]);

  const patch = (p: Partial<Thread>) => {
    setLocal((t) => ({ ...t, ...p }));
    window.clearTimeout(patchTimer.current);
    patchTimer.current = window.setTimeout(() => { api.updateThread(novel.id, thread.id, p).then(() => reloadThreads()); }, 400);
  };

  const missing = missingInputs(prompt, local.inputs);
  const request = (task: { message?: string; retry?: boolean }) => ({
    novelId: novel.id, promptId: prompt.id, model: model || undefined, inputs: local.inputs, context: local.context, target: local.target || null, codexMode: local.codexMode || 'auto',
    task: { kind: 'chat' as const, threadId: thread.id, ...task },
  });

  // Replies are written by the server and saved to the thread even if this page goes away. `follow` shows one
  // as it streams; a reconnect (coming back to the page, the phone waking up) takes over from an older stream.
  const runId = useRef(0);
  const refresh = async () => {
    const fresh = await reloadThreads();
    const t = fresh.find((x) => x.id === thread.id);
    if (t) setLocal(t);
    return t;
  };
  const follow = async (start: Parameters<typeof gen.runWith>[0]) => {
    const id = ++runId.current;
    await gen.runWith(start);
    if (id !== runId.current) return; // a reconnect took over
    await refresh();
    await reloadChanges();
    setPending(null);
    setRetrying(false);
    if (!gen.failed.current) gen.reset();
  };
  const reconnect = async () => {
    const res = await openChatStream(novel.id, thread.id).catch(() => null);
    if (!res) {
      // Nothing running: show what was saved meanwhile, unless this page is still streaming its own request.
      if (!gen.busy) { await refresh(); await reloadChanges(); setPending(null); }
      return;
    }
    await refresh();
    setPending(null);
    await follow((h, signal) => readChatStream(res, h, signal));
  };
  const reconnectRef = useRef(reconnect);
  reconnectRef.current = reconnect;
  useEffect(() => {
    reconnectRef.current();
    const onBack = () => { if (document.visibilityState === 'visible') reconnectRef.current(); };
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('online', onBack);
    window.addEventListener('pageshow', onBack);
    return () => {
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('online', onBack);
      window.removeEventListener('pageshow', onBack);
    };
  }, [thread.id]);

  const send = async (retry = false) => {
    const message = draft.trim();
    if (!retry && !message) return;
    if (missing.length) { setShowInputs(true); return; }
    await saveNow();
    if (!retry) { setPending(message); setDraft(''); }
    setRetrying(retry);
    if (window.matchMedia('(max-width: 700px)').matches) setShowInputs(false); // make room for the reply on phones
    await follow((h, signal) => generate(request(retry ? { retry: true } : { message }), h, signal));
  };

  const stop = async () => {
    // The server keeps what was written so far and ends the stream; fall back to a local stop if it doesn't answer.
    const id = runId.current;
    await stopChat(novel.id, thread.id).catch(() => {});
    window.setTimeout(() => { if (runId.current === id && gen.busy) { gen.stop(); refresh(); setPending(null); setRetrying(false); } }, 4000);
  };

  const showPreview = async () => {
    setPreviewOpen(true); setPreview(null);
    await saveNow();
    setPreview(await api.preview(request({ message: draft.trim() || '(your next message)' })));
  };

  const lastAssistant = [...local.messages].reverse().find((m) => m.role === 'assistant');
  const visible = gen.busy && retrying && local.messages.at(-1)?.role === 'assistant' ? local.messages.slice(0, -1) : local.messages;
  // The server saves the user message as soon as generation starts; a thread reload may already include it.
  const pendingShown = pending !== null && !(visible.at(-1)?.role === 'user' && visible.at(-1)?.content === pending);

  return (
    <div className="chat">
      <div className="chat-head">
        <input className="input bare chat-title" placeholder="Name your thread…" value={local.title} onChange={(e) => patch({ title: e.target.value })} />
        <select className="input inline" value={prompt?.id} onChange={(e) => patch({ promptId: e.target.value, inputs: defaultInputs(prompts.find((p) => p.id === e.target.value)) })}>
          {chatPrompts.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <TargetPicker value={local.target || null} onChange={(t) => patch({ target: t })} />
        <button className={`btn small ${showInputs ? 'on' : ''}`} onClick={() => setShowInputs(!showInputs)}>Inputs & context{local.context.length ? ` (${local.context.length})` : ''}</button>
        <button className="btn small" onClick={showPreview}>Preview prompt</button>
        <button className="btn small" onClick={() => patch({ pinned: !local.pinned })}>{local.pinned ? 'Unpin' : 'Pin'}</button>
        <button className="btn small ghost danger" onClick={async () => { if (!confirm('Delete this thread?')) return; await api.deleteThread(novel.id, thread.id); await reloadThreads(); openThread(''); }}>Delete</button>
      </div>
      {showInputs && prompt && (
        <div className="chat-inputs">
          <label className="codex-mode">
            <b>Codex entries to send</b>
            <select className="input inline" value={local.codexMode || 'auto'} onChange={(e) => patch({ codexMode: e.target.value as Thread['codexMode'] })}>
              <option value="auto">Automatic: every entry the chat or picked text mentions</option>
              <option value="picked">Only the ones I pick</option>
            </select>
            <span className="muted small">Entries set to “Always include” are sent either way. Each entry is sent once, even if you also pick it.</span>
          </label>
          <InputsForm prompt={prompt} inputs={local.inputs} setInputs={(i) => patch({ inputs: i })} context={local.context} setContext={(c) => patch({ context: c })}
            autoCodex={auto?.codex.filter((c) => !c.why.startsWith('picked')).map((c) => c.name)} />
        </div>
      )}
      <div className="chat-log">
        {!visible.length && !pending && (
          <div className="empty">
            Start by typing a message below. Any codex entries you mention will be included in the context.
            <br /><br />The AI can change your story: rewrite scenes, add scenes and chapters, update summaries and edit or create codex entries. To let it rewrite existing text, pick a scene, chapter or the whole novel under <b>Working on</b>, then ask for example “tighten the dialogue in this scene” or “add a chapter where Tobin finds the letter”. Every change waits for you: accept or reject it here, in the chapter itself or in the codex.
          </div>
        )}
        {visible.map((m) => (
          <MessageView key={m.id} m={m} onDelete={async () => { const t = await api.deleteMessage(novel.id, thread.id, m.id); setLocal(t); reloadThreads(); reloadChanges(); }}
            onRetry={m.id === lastAssistant?.id && !gen.busy ? () => send(true) : undefined} />
        ))}
        {pendingShown && <div className="msg user"><div className="msg-row"><div className="bubble">{pending}</div><Avatar size={28} /></div></div>}
        {gen.busy || gen.error ? (
          <div className="msg assistant">
            <div className="bubble">
              {gen.meta && <div className="muted tiny">Codex: {gen.meta.codex.length ? gen.meta.codex.join(', ') : 'none'} · ~{gen.meta.promptTokensApprox.toLocaleString()} prompt tokens</div>}
              <Reasoning text={gen.reasoning} busy={gen.busy && !gen.content} />
              {gen.content ? <AssistantContent content={gen.content} streaming /> : gen.busy && <span className="muted">…</span>}
              {gen.error && <div className="alert">{gen.error}</div>}
            </div>
          </div>
        ) : null}
        <div ref={bottom} />
      </div>
      <div className="composer">
        <AutoTextarea className="input composer-input" placeholder="Ask any question… (Ctrl+Enter to send)" value={draft} onChange={setDraft}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
        <AutoContextBar request={() => request({ message: draft.trim() || '(your next message)' })} deps={[draft, local.inputs, local.context, local.target, local.codexMode, prompt?.id, local.messages.length]}
          auto={auto} setAuto={setAuto} pickedOnly={local.codexMode === 'picked'}
          onPick={() => setShowInputs(true)} />
        <div className="composer-bar">
          <span className="muted small">{prompt?.name}</span>
          <ModelSelect value={model} onChange={setModel} />
          {missing.length > 0 && <span className="muted small">Needs: {missing.map((m) => m.name).join(', ')}</span>}
          <div className="grow" />
          {gen.busy ? <button className="btn" onClick={stop}>■ Stop</button> : <button className="btn primary" disabled={!draft.trim()} onClick={() => send()}>Send</button>}
        </div>
      </div>
      {previewOpen && (
        <div className="modal-backdrop" onClick={() => setPreviewOpen(false)}>
          <div className="modal wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><h2>Prompt preview</h2><button className="btn ghost" onClick={() => setPreviewOpen(false)}>× Close</button></div>
            <div className="modal-body"><PromptPreview preview={preview} error="" /></div>
          </div>
        </div>
      )}
    </div>
  );
}

function MessageView({ m, onDelete, onRetry }: { m: ChatMessage; onDelete: () => void; onRetry?: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={`msg ${m.role}`}>
      {m.role === 'assistant' ? (
        <div className="bubble">
          <Reasoning text={m.reasoning || ''} />
          <AssistantContent content={m.content} messageId={m.id} />
        </div>
      ) : (
        <div className="msg-row"><div className="bubble pre-wrap">{m.content}</div><Avatar size={28} /></div>
      )}
      <div className="msg-actions">
        {onRetry && <button className="btn ghost tiny" onClick={onRetry}>↻ Retry</button>}
        <button className="btn ghost tiny" onClick={() => { navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>{copied ? 'Copied' : 'Copy'}</button>
        <button className="btn ghost tiny" onClick={onDelete}>Delete</button>
        <span className="muted tiny">{m.content.split(/\s+/).filter(Boolean).length} words{m.model ? ` · ${m.model}` : ''}</span>
      </div>
    </div>
  );
}

function TargetPicker({ value, onChange }: { value: EditTarget; onChange: (t: EditTarget) => void }) {
  const { novel } = useWorkspace();
  const scenes = flatScenes(novel);
  const chapters = novel.acts.flatMap((a) => a.chapters);
  const v = value ? `${value.type}:${value.id}` : '';
  return (
    <label className="target-picker" title="The text the AI may rewrite. It can always add scenes and chapters, change summaries and edit the codex">
      <span className="muted small">Working on</span>
      <select className="input inline" value={v} onChange={(e) => {
        const [type, id] = e.target.value.split(':');
        onChange(e.target.value ? { type: type as 'scene' | 'chapter' | 'novel', id: id || '' } : null);
      }}>
        <option value="">No text (new chapters, summaries & codex only)</option>
        <option value="novel:">Whole novel</option>
        <optgroup label="Chapters">
          {chapters.map((c) => <option key={c.id} value={`chapter:${c.id}`}>Chapter {chapterNumber(novel, c.id)}{c.title ? `: ${c.title}` : ''}</option>)}
        </optgroup>
        <optgroup label="Scenes">
          {scenes.map((r) => <option key={r.scene.id} value={`scene:${r.scene.id}`}>{sceneLabel(r)}</option>)}
        </optgroup>
      </select>
    </label>
  );
}

/**
 * "Sent with your message": what goes to the AI with your next message (codex entries and why, the prompt's own
 * sections, earlier messages), so you don't add what is already there.
 */
function AutoContextBar({ request, deps, onPick, auto, setAuto, pickedOnly }: {
  request: () => Parameters<typeof api.preview>[0]; deps: unknown[]; onPick: () => void; auto: AutoContext | null; setAuto: (a: AutoContext | null) => void; pickedOnly: boolean;
}) {
  const { saveNow } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const req = useRef(request);
  req.current = request;
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      try { await saveNow(); const p = await api.preview(req.current()); if (live) { setAuto(p.auto || null); setErr(''); } }
      catch (e) { if (live) setErr((e as Error).message); }
    }, 900);
    return () => { live = false; window.clearTimeout(t); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="auto-ctx muted tiny">Couldn't check the context: {err}</div>;
  if (!auto) return null;
  const picked = auto.codex.length - auto.codex.filter((c) => !c.why.startsWith('picked')).length;
  const autoCodex = auto.codex.filter((c) => !c.why.startsWith('picked'));
  const sections = auto.sections.filter((x) => x.tag !== 'codex'); // already counted entry by entry
  return (
    <div className={`auto-ctx ${open ? 'open' : ''}`}>
      <button className="auto-ctx-line" onClick={() => setOpen(!open)} aria-expanded={open} title="Everything that goes to the AI with your next message">
        <span className="muted tiny">Sent with your message:</span>
        {autoCodex.length > 0 && <span className="auto-chip">Codex ×{autoCodex.length} automatic</span>}
        {picked > 0 && <span className="auto-chip">Codex ×{picked} picked</span>}
        {sections.slice(0, 4).map((x, i) => <span key={i} className="auto-chip">{x.label.length > 28 ? x.label.slice(0, 27) + '…' : x.label}</span>)}
        {sections.length > 4 && <span className="auto-chip">+{sections.length - 4}</span>}
        {auto.history > 0 && <span className="auto-chip">{auto.history} earlier message{auto.history === 1 ? '' : 's'}</span>}
        <span className="muted tiny">~{auto.tokens.toLocaleString()} tokens {open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="auto-ctx-body">
          {auto.codex.length > 0 && (
            <div><b className="small">Codex</b>
              <ul>{auto.codex.map((c) => <li key={c.name}>{c.name} <span className="muted tiny">· {c.why}</span></li>)}</ul>
            </div>
          )}
          {sections.length > 0 && (
            <div><b className="small">From the prompt and your picks</b>
              <ul>{sections.map((x, i) => <li key={i}>{x.label} <span className="muted tiny">· {x.words.toLocaleString()} words</span></li>)}</ul>
            </div>
          )}
          <p className="muted tiny">{auto.history > 0 ? `${auto.history} earlier message(s) of this thread are sent too. ` : ''}The AI keeps nothing between messages, so all of this goes along each time, once and in its current version. {pickedOnly ? 'Only picked and always-included codex entries are sent.' : 'Entries are added when your messages, the AI’s replies, the text you picked or another sent entry mention them; to stop that, choose “Only the ones I pick”.'} Only add context under <button className="link-btn tiny" onClick={onPick}>Inputs & context</button> that isn't listed here.</p>
        </div>
      )}
    </div>
  );
}
