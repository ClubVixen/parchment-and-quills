# Parchment & Quills

A local, self-hosted novel-writing app in the style of NovelCrafter. It works with your own
OpenAI-compatible AI server (vLLM, LM Studio, Ollama, …) or a cloud AI with an API key (ChatGPT, Claude, Gemini,
OpenRouter), and keeps every book on your own computer.
It includes a codex, story beats, version history, an AI workshop chat that can revise scenes,
a reader mode inspired by the one found on FimFiction, and a read-aloud with a voice per character (local or ElevenLabs).
It also writes **branching stories** (games, visual novels, choose-your-path): choices, responses, flags, events,
routes and endings, shown as a map.
This takes two great services and tailors those experiences into a more specific experience.

Full documentation is in [app/README.md](app/README.md).

## Quick start

Double-click **`Start Parchment and Quills.cmd`**. It installs and builds the app on first run, then starts
the server on port 8787, which other computers on your home network can also reach. Set your AI server under
**AI Connection**; you can save several connections (say, your local server and Claude) and switch between them.

```
cd app
npm install
npm run build
npm start
```

## Screenshots

*The screenshots use a short demo story, "The Lighthouse Letter".*

### Library
Your novels, each with its own cover.

![Library](docs/screenshots/library.png)

### Plan
Acts, chapters, and scene cards, each with a summary, beats, and codex mentions. The codex sidebar is on the left.

![Plan view](docs/screenshots/plan.png)

### Write
The manuscript editor. Each beat's section has a coloured edge. The side panel lists the scene's beats: click one to jump to its text, or have the AI continue the story from it.

![Write view](docs/screenshots/write.png)

### Rewrite a passage or assign it to a beat
Highlight text to **Expand**, **Rephrase**, **Rewrite**, or **Shorten** it, with an optional guide for the AI. Rephrase keeps your wording and sentence shapes; Rewrite is free to fix bad grammar and clumsy sentences. You can also attach the highlighted text to a beat.

![Selection toolbar](docs/screenshots/rewrite.png)

### Chat that edits your story
Choose a chapter or scene under **Working on** and ask for changes. The AI replies with a revision card that shows a word-level diff. **Commit to scene** saves a history version first, then applies the change.

![AI chat with a revision](docs/screenshots/chat.png)

### Read
A FimFiction-style reader (Open Sans, double-spaced). **🔊 Listen** reads the chapter aloud.

![Read view](docs/screenshots/read.png)

### Reading format
Font, size, line spacing, paragraph style, alignment, page width and theme.

![Format menu](docs/screenshots/format.png)

## Branching stories

For games and visual novels. You write the choices straight into the scene text with a few bracket tags, and the app
turns them into dropdowns, colour-coded sections and a map. Turn it on per book in **⚙ Novel settings → Branching
story** (or leave it on *Automatic*: it switches on as soon as a book has a choice).

### Writing a choice

```
[CHOICE 1 — WHAT DO YOU DO WITH A JUDGE]

A) (CUTE) Take some of the weight back off him. "Nine futures? …"
[RESULT: ATTACH +1]
NASER: The underwear thing is a system. It's a good system.
FANG: It's a symptom some psychologist would write down in your file.

B) (CRUEL) Make it heavier, for the sport of it. "Wow. I mean…"
[RESULT: ATTACH +1, SUSPECT +1]
NASER: (laughs first — he always does) Ten percent. Huh.

D) (PUSH) Steal the notebook. While he's stuck at the sink, go through his bag.
[RESULT: RISK +2. SET: KNOWS THE NAME]
FANG (V.O.): Nine names, and one of them is Vera Lantz.

[CONTINUE]
```

| Tag | What it does |
|---|---|
| `[CHOICE n — TITLE]` | Starts a choice. Lines before option `A)` are its set-up |
| `A) (TONE) text` | An option. The tone (CUTE, CRUEL, HONEST…) is optional and gives the option its colour |
| `[RESULT: …]` | Right under its option: meters (`TRUST +1`), flags (`SET: KNOWS THE NAME`), a route jump (`→ ROUTE WORSE`), `see below` for a game over |
| response lines | Everything under the result, up to the next option, plays right after the player picks it |
| `[CONTINUE]` | After the last option's response: every option rejoins the story here |
| `[IF KNOWS THE NAME] … [ELSE] … [END IF]` | An **event**: only plays when the condition holds (a flag, `NOT` a flag, `TRUST >= 3`, `CHOSE 1D`, joined with AND / OR). Events can hold their own choices |
| `[GAME OVER - TITLE] … [RETURN TO TITLE]` | A game over, after an option whose result says `see below` |
| Acts titled `ROUTE …` | Routes: where the story splits. Every other act is the shared story |

The full guide, with a worked example, is [app/docs/branching-guide.md](app/docs/branching-guide.md) (also in the app
under **⑂ Map → 📘 How to write it**). You don't have to type the tags: **+ Choice**, **✎ Edit** and **+ Event** open
forms that write them for you.

### In Write mode

Choices and events are colour-coded as you type: the choice header and `[CONTINUE]` in purple, a bar in the option's
tone colour next to everything that belongs to that option, and an amber bar next to `[IF]` events.

Branches fold while you write. **Branches** at the top sets it: *Open*, *Answers folded* (each answer is one line, so
the main story reads in one go) or *All folded*. Click a folded line to open it, its badge in the margin to fold it
again, or a letter on a folded choice to write along that one answer.

**⇅ Reorder…** moves scenes, and the beats inside them, to another place. The map follows, choices stay whole, and you
get a warning if an `[IF]` would come before the choice that decides it.

![Write mode with one answer open and the others folded](docs/screenshots/write-colours.jpg)

**Autocomplete** keeps names and tags consistent. The suggestion appears faded; **Tab** cycles to the next one,
**Space** or **Enter** accepts it, **Esc** keeps what you typed:

- **`:`** at the start of a line offers speaker tags (`FANG:`, `NASER:`, `FANG (V.O.):`), most used first. Type
  the start of a name first (`Na:`) to narrow it down. Add a character's tags in the Codex under **Script names**.
- **`[`** at the start of a line offers tags: `[RESULT: `, `[CHOICE 12 — ` (numbered for you), `[CONTINUE]`, `[IF `,
  `[CG: `… most used first; type a few letters to filter.
- **`(`** after `A) ` offers the tones you already use.
- **Tab** inside `[RESULT: …]`, `[IF …]` or `[SET: …]` offers your meters and flags.

On a phone, tap a suggestion instead.

### Choices, responses and events

Each choice is a card; every option opens as a dropdown with its result and response.

![A choice card with four options](docs/screenshots/choice-card.png)

![An option's response](docs/screenshots/option-response.png)

In Read mode an event shows as an "Only if …" bar, so you can read every path.

![An event in Read mode](docs/screenshots/read-event.png)

### The map

**⑂ Map** draws the story as a jellyfish: the shared story is the bell, routes hang down as tentacles, game overs
curl off the side, and the dots are options in their tone colour. Click a scene for its choices and events; pick a
flag in the bar above to draw arrows from where it is set to where it is checked. Zoom with **− / + / Fit / 100%**
or Ctrl + mouse wheel, and drag the background to move around. **☰ Outline** shows the same as dropdowns (best on a phone).

![The jellyfish map: two routes, their scenes, choices and endings](docs/screenshots/jellyfish-map.png)

### With the AI

Every chat on a branching book gets the choice map (all choices, what each option does, the flags and where they are
set and checked) and the rules for writing the tags, so you can ask it to review loose ends, add responses or write
an event. Its edits arrive as proposals you accept or reject.
