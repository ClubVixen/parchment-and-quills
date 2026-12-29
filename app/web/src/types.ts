export type Pov = { type: string; character: string };

/** A run of prose. `beatId` ties it to one of the scene's beats (its section). */
export type TextBlock = { id: string; type: 'text'; text: string; beatId?: string };
/** A story beat: a short summary of what happens; its text is the blocks that point to it. */
export type Beat = { id: string; text: string; words?: string; promptId?: string; context?: ContextItem[] };
/** Old format (beat headings inside the text); converted to Beat + beatId on load. */
export type BeatBlock = { id: string; type: 'beat'; text: string; words?: string; promptId?: string; collapsed?: boolean; context?: ContextItem[] };
export type Block = TextBlock | BeatBlock;

export type Scene = {
  id: string;
  title: string;
  summary: string;
  includeInAI: boolean;
  pov: Pov | null;
  labels: string[];
  codexIds: string[];
  blocks: Block[];
  beats?: Beat[];
};
export type Chapter = { id: string; title: string; scenes: Scene[] };
export type Act = { id: string; title: string; chapters: Chapter[] };

export const CODEX_TYPES = ['character', 'location', 'object', 'lore', 'subplot', 'other'] as const;
export type CodexType = (typeof CODEX_TYPES)[number];

export type CodexEntry = {
  id: string;
  type: CodexType;
  name: string;
  aliases: string[];
  tags: string[];
  /** Characters: speaker tags for script lines ("FANG", "FANG (V.O.)"), offered by the ":" autocomplete in Write. */
  scriptNames?: string[];
  description: string;
  research?: string;
  alwaysInclude?: boolean;
  includeInAI?: boolean;
};

export type Novel = {
  id: string;
  title: string;
  author: string;
  language: string;
  tense: string;
  pov: Pov;
  povReminder?: boolean;
  /** Branching story (choices, ⑂ Map): 'auto' (default) turns on when the text has choice tags. */
  branching?: 'auto' | 'on' | 'off';
  voices?: NovelVoices;
  createdAt: string;
  updatedAt: string;
  acts: Act[];
  codex: CodexEntry[];
};

export type NovelSummary = { id: string; title: string; author: string; updatedAt: string; createdAt: string; words: number; codex: number; cover: number | null };

/** NovelCrafter-style input: the ways it can be answered (`types`), one or several answers, and a default. */
export type InputType = 'text' | 'dropdown' | 'scene' | 'context' | 'checkbox';
export type PromptInput = {
  name: string;
  key?: string;
  displayName?: string;
  description?: string;
  types: InputType[];
  mode: 'single' | 'multiple';
  required?: boolean;
  options?: string[];
  default?: string | string[];
  placeholder?: string;
  hideInput?: boolean;
  addToContext?: boolean;
  sceneMode?: 'summary' | 'content';
};
export type FunctionDoc = { name: string; section: string; description: string };
export type PromptMessage = { role: 'system' | 'user' | 'assistant'; content: string };
export type Prompt = {
  id: string;
  name: string;
  kind: 'beat' | 'summary' | 'beatsFromText' | 'replace' | 'chat' | 'component';
  system: boolean;
  messages: PromptMessage[];
  inputs: PromptInput[];
  /** Own inputs plus those of included components (computed by the server). */
  allInputs?: PromptInput[];
};

export type ContextItem =
  | { type: 'codex'; id: string }
  | { type: 'scene'; id: string }
  | { type: 'sceneSummary'; id: string }
  | { type: 'chapter'; id: string }
  | { type: 'act'; id: string }
  | { type: 'outline' }
  | { type: 'manuscript' }
  | { type: 'storyMap' }
  | { type: 'text'; text: string };

export type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; reasoning?: string; model?: string; createdAt: string };
export type Thread = {
  id: string;
  title: string;
  promptId: string;
  inputs: Record<string, string | string[]>;
  context: ContextItem[];
  pinned: boolean;
  target?: EditTarget;
  /** 'picked': send only the codex entries picked by hand (and always-included ones), none by mention. */
  codexMode?: 'auto' | 'picked';
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
};

export type Provider = 'local' | 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'custom';
export type Connection = { baseUrl: string; apiKey: string; model: string; effort?: string };
export type CustomOption = { value: string; definition: string };

export type SavedConnection = {
  id: string; name: string; provider: Provider; baseUrl: string; apiKey: string; model: string;
  effort: string; temperature: number | null; maxTokens: number | null;
};

export type Settings = {
  provider: Provider;
  /** Saved connection per provider, so switching keeps each one's key and model. */
  connections: Partial<Record<Provider, Connection>>;
  /** Named connections you can switch between (provider, server, key, model and generation settings). */
  savedConnections: SavedConnection[];
  /** Id of the saved connection in use, '' when the current settings aren't one of them. */
  activeConnection: string;
  /** How hard the model thinks. Claude: '' (model default) | low | medium | high | xhigh | max; OpenAI also none | minimal. */
  effort: string;
  /** Your own answers for prompt inputs (e.g. genres) with a definition sent to the AI; keyed by input name. */
  customOptions: Record<string, CustomOption[]>;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number | null;
  maxTokens: number | null;
  disableThinking: boolean;
  persona: string;
  userName: string;
  avatar: string;
  tts: TtsSettings;
};

export type TtsSettings = {
  provider: 'chatterbox' | 'elevenlabs' | 'openai';
  baseUrl: string;
  apiKey: string;
  model: string;
  defaultVoice: string;
  exaggeration: number | null;
  cfgWeight: number | null;
  temperature: number | null;
  /** ElevenLabs voice settings; null = the voice's own default. */
  stability: number | null;
  similarity: number | null;
  style: number | null;
  speakerBoost: boolean;
  speed: number | null;
};

export type Voice = { id: string; name: string; category?: string; previewUrl?: string; description?: string };

/** Voice per speaker for read-aloud. `characters` maps codex entry id -> voice id. */
export type NovelVoices = { narrator?: string; characters?: Record<string, string> };

export type AudioSegment = { para: number; speaker: string; text: string; quote: boolean };
export type AudioScript = { chapterId: string; hash: string; mode: 'simple' | 'ai'; segments: AudioSegment[]; overrides?: Record<string, string> };

/** Which manuscript text a chat thread shares with the AI for rewriting ("novel" = all of it). */
export type EditTarget = { type: 'scene' | 'chapter' | 'novel'; id: string } | null;

export type CodexFields = { name: string; type: string; aliases: string[]; tags: string[]; description: string };
/** A change the AI proposed in a chat, waiting for the author to accept or reject it. */
export type Change = {
  id: string;
  threadId: string;
  messageId: string;
  index: number;
  kind: 'revision' | 'passage' | 'newScene' | 'newChapter' | 'sceneSummary' | 'codexEntry';
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
  decidedAt?: string;
  sceneId?: string;
  chapterId?: string;
  afterSceneId?: string | null;
  afterChapterId?: string | null;
  /** New scenes and chapters: the id it gets when accepted, and those from the same reply that go before it. */
  newId?: string;
  afterNew?: string[];
  title?: string;
  summary?: string;
  text?: string;
  /** Scene text or summary when the change was proposed (revisions, summaries); old fields for codex updates. */
  base?: string | CodexFields | null;
  entryId?: string | null;
  codex?: CodexFields;
  /** Passage edits: the exact text in block `blockId` to replace, and what replaces it. */
  blockId?: string;
  find?: string;
  replace?: string;
  mode?: 'replace' | 'after' | 'before';
  note?: string;
};

export type HistoryEntry = { file: string; savedAt: string; label: string; auto: boolean; words: number };

export type Task =
  | { kind: 'beat'; sceneId: string; beatId: string }
  | { kind: 'summary'; sceneId: string }
  | { kind: 'beatsFromText'; sceneId: string }
  | { kind: 'replace'; sceneId: string; blockId: string; start: number; end: number }
  | { kind: 'chat'; threadId: string; message?: string; retry?: boolean };

export type GenerateRequest = {
  novelId: string;
  promptId: string;
  model?: string;
  inputs?: Record<string, string | string[]>;
  context?: ContextItem[];
  target?: EditTarget;
  codexMode?: 'auto' | 'picked';
  task: Task;
};

/** What a request sends without being asked: codex entries (and why), prompt sections, earlier chat messages. */
export type AutoContext = {
  codex: { name: string; why: string }[];
  sections: { tag: string; label: string; words: number }[];
  history: number;
  words: number;
  tokens: number;
};
