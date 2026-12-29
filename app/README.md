# Parchment & Quills

A local writing app in the style of NovelCrafter that talks to your own OpenAI-compatible AI server or a cloud AI
(ChatGPT, Claude, Gemini, OpenRouter), and writes branching stories (games, visual novels) as well as novels.

## Start

Double-click **`Start Parchment and Quills.cmd`** (one folder up). It installs/builds on first run,
starts the server and opens http://127.0.0.1:8787.

Or from a terminal in this folder:

```
npm install
npm run build
npm start
```

Development (two terminals): `npm run dev:server` and `npm run dev:web` (UI on http://localhost:5173).

## What's in it

| Area | Features |
|---|---|
| Library | Novels, create, delete (moved to `data/trash`) |
| Plan | Acts → chapters → scene cards, summaries, AI "Summarize scene", codex chips, POV per scene, include/exclude from AI |
| Write | Manuscript editor. Highlight text to **Expand / Rephrase / Rewrite / Shorten** (Rephrase keeps your wording; Rewrite fixes bad grammar and sentences) (the toolbar opens next to the highlighted text and stays open while you type; Esc or ✕ closes it) with an optional guide ("more tension…") or on auto, or to **assign it to a beat** (snaps to whole paragraphs). Beat sections get a coloured edge and a numbered tag. Script lines are colour-coded (choices, options by tone, `[IF]` events, speakers, stage directions), choices, answers and `[IF]` parts **fold** to one line and **autocomplete**: `:` at the start of a line offers speaker tags (`FANG:`, `FANG (V.O.):`) most used first, `[` offers tags (`[RESULT: `, `[CHOICE n — ` numbered for you, `[CONTINUE]`…), `(` after `A) ` offers tones, Tab inside `[RESULT:]` / `[IF]` / `[SET:]` offers meters and flags. Tab cycles, Space or Enter accepts, Esc keeps what you typed |
| Read | FimFiction-style reading view (Open Sans, double spacing by default). **Aa Format**: font, size, line spacing, spaced/indented paragraphs, alignment, page width, light/sepia/dark, beat labels. **🔊 Listen** reads the chapter aloud |
| Codex | Entries open formatted for reading (headings, lists, bold, labels, links); **✎ Edit** or a double-click opens the fields, with Bold, Italic, Heading and List buttons. Characters, locations, objects, lore, subplots; aliases, **script names** for characters (the speaker tags the autocomplete offers), tags (autocomplete from tags you've used), notes, "always include", mention list. Entries named in a beat or chat are sent automatically |
| Branching | For games and choose-your-path stories, written as tags in the text: choices whose options each get a **response** before the story continues, **flags** (`SET: KNOWS THE NAME`) and **events** (`[IF KNOWS THE NAME] … [END IF]`) for consequences later on, meters, routes, game overs and endings. They become a **⑂ Map** (jellyfish or outline of dropdowns; pick a flag to see arrows from where it is set to where it is checked), dropdown cards in Read mode, a Choices panel in Write mode and chips on Plan cards. **+ Choice / ✎ Edit / + Event** open form editors that write the tags for you. The map zooms (− / + / Fit / 100%, Ctrl + wheel) and pans (drag the background). Turn it on or off per book in ⚙ Novel settings → **Branching story** (Automatic turns it on when a book has a choice). Every chat gets the choice map and the rules, so the AI can review and edit it. Guide: [docs/branching-guide.md](docs/branching-guide.md) |
| Chat | Threads, General Chat / Scene Beats from Summary / Developmental Editor, inputs + context picker (outline, manuscript, chapters, scenes, codex, notes), a **Sent with your message** line above the message box listing what goes with every message (codex entries and why, the prompt's own sections, earlier messages), **Codex entries to send** (Automatic by mention, or Only the ones I pick), no text sent twice when picks overlap each other or **Working on**, your own dropdown answers with a definition (e.g. a custom genre, described for the AI and saved for reuse), streaming, reasoning shown separately, retry |
| Chat edits | The AI can change the book from any chat (ask for story beats or an outline and each planned chapter becomes a proposed chapter with its beats): edit or add specific passages (find/replace or insert after a paragraph, no need to load the scene), rewrite whole scenes, add scenes and chapters, change scene summaries, and edit or create codex entries. Under **Working on** pick the text it may rewrite (a scene, a chapter or the whole novel); new chapters, summaries and codex edits work without it. Every change waits as a proposal: review it highlighted (green added, red removed) in the chat, in the chapter itself (Write and Read mode), in the codex entry or under **✦ AI changes** in the top bar, then **Accept** or **Reject**. Accepting saves a history version first |
| Reorder | **⇅ Reorder…** (Plan and Write) moves scenes, and the beats and text inside them, by dragging or with ↑ ↓, also into another chapter or scene. Nothing changes until **Save order** (a history version is saved first). Choices stay whole, and it warns when an `[IF]` would come before the choice that sets it. Scenes also have ↑ ↓ of their own |
| Export | **⤓ Export** (top bar, or inside a codex entry) saves Word files (`.docx`, an open format that LibreOffice Writer and Google Docs open too): the whole book, one chapter, every chapter (a `.zip`), one codex entry, the whole codex or every entry (a `.zip`). Files are named after the book and chapter, or the entry. Choice tags stay in the text; private notes are left out unless you tick them |
| Import | **⤒ Import** (top bar) reads a `.docx` back into a chapter: export it, edit it in Word, LibreOffice or Google Docs, and bring it back. Scenes are matched by the `* * *` lines, text stays with its beat, and you see every change, plus any choice it would break, before anything is replaced. A History version is saved first. Tracked changes count as accepted; comments are ignored |
| Beats | Each scene's beats (short summaries) live in the side panel: click one to jump to its text and highlight it, Edit, move it with its text (↑ ↓), delete, or **✦ Write with AI** (adds text at the end of that beat's section). **∿ Beats from text** (Write toolbar or any chapter title) has the AI read existing chapters, propose the beats each scene was written from and which paragraphs belong to each; review and edit them, then Apply to add the beats and mark their sections (a history version is saved first) |
| Covers | Add your own cover image to any book (library card or ⚙ Novel settings); cropped to 2:3 |
| AI Connection | Your own server (vLLM, LM Studio, Ollama) or a cloud AI with an API key: **OpenAI (ChatGPT**, with a Thinking level setting), **Anthropic (Claude**, via the official SDK, with an Effort setting and reasoning shown separately), **Google Gemini**, **OpenRouter** or any other OpenAI-compatible service. Each provider keeps its own key, model and thinking level, and **Saved connections** stores named setups (provider, server, key, model, effort / temperature / max tokens) so you can switch between them in one click |
| Read aloud | Chatterbox (local), ElevenLabs or any OpenAI-style speech server (AI Connection → Voice). ElevenLabs: **Get voices** lists your voices with free ▶ samples, pick a default, choose the model (v3 reads [whispers]-style tags) and tune the style: stability, similarity, style exaggeration, speed, speaker boost. Narrator voice plus one voice per character (**Voices…**, auto-match by name). Dialogue speakers are guessed from names/"said" and back-and-forth; fix them in **Speakers…** or let the AI label them. Clips are cached in `data/audio-cache` |
| Profile | Username and profile picture (header, sidebar, chat), used as author for new novels |
| History | Autosave versions every 10 minutes, labelled versions, word-level diff per scene, restore one scene or the whole novel (a safety version is saved first) |
| Prompts | NovelCrafter's 15 system prompts and their inputs (dropdown options, defaults, scene pickers), word for word as of NovelCrafter build f0d346. Included components bring their own inputs (Instructions, Additional Context). The template engine has NovelCrafter's function library (`scene.*`, `chapter.*`, `act.*`, `codex.*`, `pov.*`, `storySoFar`, `storyToCome`, `textSoFar`, list/text/math/logic helpers); the editor highlights template code and has a searchable function reference. Clone and edit your own; a custom component with the same name overrides the system one |

## How prompts are built

`server/template.js` is a port of NovelCrafter's template language (`{#if}`, `{include()}`, `{input()}`, …).
`server/context.js` fills it with the same data formats NovelCrafter uses (codex XML, `<storySoFar>`,
`<pointOfView/>`). `server/test/parity.test.js` checks the output against requests captured from
NovelCrafter itself (`../capture/*.json`). Run `npm test`.

Requests send only `model`, `stream` and `messages`, like NovelCrafter. Temperature / max tokens can be set
in **AI Connection** if you want them.

## Importing from NovelCrafter

1. In NovelCrafter open the novel, click **Export** (sidebar footer). Set **Novel File Format: Markdown (.md)**,
   turn on **Export Summaries**, **Export Prose**, **Include full Codex** and **Include all Chats**, click **Export**.
   You get `<date> <novel> - full.zip`.
2. With the app running (`npm start`):

```
node tools/import-novelcrafter.mjs "path\to\export - full.zip"
```

This creates a new novel with acts → chapters → scenes (titles, summaries, prose), the codex (type, aliases, tags,
description, "always include" / "no auto include") and the chat threads, then saves the history version
"Imported from NovelCrafter". Add `--dry-run` to only print counts, `--replace <novelId>` to re-import into an
existing novel (a "Before NovelCrafter re-import" version is saved first), `--help` for all options.

What the Markdown export does not contain: scene ↔ codex links (the chips on Plan cards), POV, labels,
snippets, codex images/relations. Scene links can be supplied with `--links links.json`
(`[{ "chapter": "<chapter title>", "scene": 1, "codex": ["Evelynn"] }]`, or `"chapterNo": 3` for untitled chapters); see
`../imports/2026-10-15/scene-links.json` for the one used for *Daughter Of The Sun*. A scene without a `---`
separator is read as summary only (use `--no-summaries` for exports made without summaries). Empty chat threads are
skipped. Chapters NovelCrafter shows unnumbered (e.g. "G01 - …") get regular numbers here.

## Branching stories

Write the game straight into the scene text with bracket tags; nothing is stored separately, so the text stays the
source for the AI, history and read-aloud. The full guide, with examples, is [docs/branching-guide.md](docs/branching-guide.md)
(also in the app: **⑂ Map → 📘 How to write it**). Quick reference:

```
[CHOICE n — TITLE]                    a choice (number and title optional)
A) (TONE) [IF condition] text         an option; tone and condition optional
[RESULT: METER +1. SET: FLAG. → ROUTE X. note]
response lines…                       what happens right after this option
[CONTINUE]                            all options rejoin here
[IF condition — note] … [ELSE] … [END IF]
[SET: FLAG]   [UNSET: FLAG]   [METER +1]
[GAME OVER - TITLE] … [RETURN TO TITLE]
[SCREEN: END — "TITLE" · ROUTE X]
```

Acts whose title starts with **ROUTE** are branches; every other act is the shared story. The **⑂ Map** tab appears
once a novel has a choice, an event or a route, or straight away if you set **⚙ Novel settings → Branching story** to On
(Off hides it again; the tags stay in the text). In Write mode the tags are colour-coded and autocomplete (see Write above). The parser is `shared/branching.js`, used by both the browser and the
server (which gives every chat on a branching novel the choice map and these rules).

Example: `examples/branching-demo.json` is a small two-route story using all of it (responses, flags, an event with
its own choice, a gated option). With the app running:

```
node tools/load-example.mjs examples/branching-demo.json
```

## Data

Everything lives in `../data` (override with `NC_DATA_DIR`):

```
data/settings.json            connection (and saved connections, with their keys) + persona
data/prompts.json             your custom prompts
data/novels/<id>/novel.json   manuscript + codex
data/novels/<id>/chats.json   chat threads
data/novels/<id>/history/     versions
```

Plain JSON, so it's easy to back up or put in git. Port/host: `NC_PORT` (8787), `NC_HOST` (127.0.0.1;
set `0.0.0.0` to use it from other machines on your network).
