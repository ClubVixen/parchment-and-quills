# Writing branching stories

Write the game straight into your scenes with a few bracket tags. The app reads them and builds the **⑂ Map**
(jellyfish and outline), the choice dropdowns in Read mode, the Choices panel in Write mode and the chips on Plan
cards. Nothing is stored anywhere else: the text is the story, so the AI, history and read-aloud all see exactly
what you wrote. You can type the tags yourself or use **+ Choice** and **+ Event** (Map or Write side panel),
which write them for you.

**Turning it on or off:** each book has a **Branching story** setting in its ⚙ settings (next to the title, top
left). *Automatic* (the default) turns it on as soon as the book has a choice; *On* shows the ⑂ Map right away so
you can start adding choices; *Off* hides the map, choice cards and AI choice rules (your tags stay in the text).

## The four building blocks

| What | Looks like | Use it for |
|---|---|---|
| **Choice** | `[CHOICE 3 — THE NOTEBOOK]` then `A)`, `B)`… | A question the player answers |
| **Response** | lines under an option, ended by `[CONTINUE]` | What happens right after that answer, before the story goes on |
| **Flag** | `SET: KNOWS THE NAME` in a result | The story remembering something the player did |
| **Event** | `[IF KNOWS THE NAME]` … `[END IF]` | A part that only plays because of something earlier |

Plus **routes** (acts titled `ROUTE …`), **game overs** and **endings**, described further down.

## 1. A choice with responses

Most choices are not branches: the player answers, gets a reaction, and the story carries on. Give every option
its own response lines and close the choice with `[CONTINUE]`:

```
[CHOICE 2 — THE FIRST MOVE]
VERA: It's on the house. He said you'd—

A) (CUTE) Take the coffee. "Thanks. It's good."
[RESULT: ATTACH +1, RISK -1]
VERA: Oh! Good. Good good good.
FANG (V.O.): In the bathroom, the tap shuts off. He heard it.

B) (CRUEL) "Three horns and a nametag. He really did go for the hall monitor."
[RESULT: ATTACH +1]
VERA laughs first, which means she'll have to hurt alone later.

C) (HONEST) "You made my drink right on the first try. That's the whole problem."
[RESULT: ATTACH +1, SUSPECT -1]
VERA: I— thank you? I think?

[CONTINUE]

NASER comes back from the bathroom. Everyone pretends nothing happened.
```

* `A)` … `Z)` start an option. `(CUTE)` is its **tone** (optional; every tone gets a colour on the map).
* `[RESULT: …]` comes right after the option line, or after the option's response. It holds what the option changes (see below) and any short note.
* Every line after the result, up to the next option, is that option's **response**. Dialogue, narration,
  `[CG: …]`, `[SFX: …]` all work.
* `[CONTINUE]` (or `[END CHOICE]`) ends the choice: whichever option the player picked, the story goes on from
  here. Everything after it is shared again.
* Always put `[CONTINUE]` after the last option's response. If it's missing, the app still reads the responses of
  A, B, C… (each ends at the next option letter), but it can't tell where the last option's response stops, so the
  choice gets a ⚠ warning. A choice with no responses at all (the result line is the whole reaction) doesn't
  need `[CONTINUE]`.
* Lines between the `[CHOICE]` line and option `A)` are the set-up shown above the options.

## 2. What a result can change

Inside `[RESULT: …]`, in any order, separated by full stops or commas:

| Write | Meaning |
|---|---|
| `TRUST +1`, `RISK -2` | A **meter** goes up or down. Any capitalised word of 3+ letters works as a meter name |
| `SET: KNOWS THE NAME` (or `Flag: KNOWS THE NAME`) | Turns a **flag** on |
| `UNSET: KNOWS THE NAME` | Turns it off again |
| `→ ROUTE WORSE` | Sends the player to the route act titled `ROUTE WORSE …` |
| `see below` | This option leads to the game over written after it |
| anything else | A note for you; shown in the dropdown |

Example: `[RESULT: RISK +2. SET: KNOWS THE NAME. You take the name and leave the paper.]`

## 3. Flags and events: consequences later on

A **flag** is the story remembering something. Set it in a result (or anywhere in the story with `[SET: NAME]`),
then check it later with an **event**: text that only plays when the condition holds.

```
[IF KNOWS THE NAME — the brother leaves]
FANG: Vera Lantz. Greenhouse Census.
NASER: I should— bathroom. I'll be right back.
[SFX: a lock going over, small and final]

[CHOICE 2 — ALONE WITH VERA]
A) (CUTE) "So. Seed banks."
[RESULT: ATTACH +1]
VERA: Nobody ever asks about the seed banks.
B) (CRUEL) "He'll never vote for you, you know."
[RESULT: SUSPECT +1, RISK +1]
VERA goes very still.
[CONTINUE]

[ELSE]
FANG: I know who you are.
[END IF]
```

* `[IF condition]` starts the event. Anything after ` — ` is a note for you.
* `[ELSE]` (optional) is what plays instead when the condition doesn't hold.
* `[END IF]` closes it. If you leave it out, the event runs until the next `[IF …]` or the end of the scene,
  so two open `[IF …]` lines in a row read as "this, or that".
* Events can hold anything, including choices (as above: the alone-with-Vera choice only happens if Fang took
  the name), meter changes (`[SUSPECT +1]` on its own line) and new flags (`[SET: SAW THE BATHROOM DOOR]`).

### Conditions

| Write | Plays when |
|---|---|
| `[IF KNOWS THE NAME]` | the flag is set |
| `[IF NOT KNOWS THE NAME]` | the flag is not set |
| `[IF FANG DOESN'T KNOW THE NAME]` | natural phrasing works too: the app finds the flag inside the sentence and reads "doesn't / didn't / not / never" as *not* |
| `[IF TRUST >= 3]` | a meter is high (or low) enough; `>`, `>=`, `=`, `<`, `<=` |
| `[IF CHOSE 1D]` | the player picked option D of choice 1 |
| `[IF KNOWS THE NAME AND TRUST >= 2]` | combine with `AND` or `OR` |

### Options that only appear sometimes

Put a condition right after the option letter (or after its tone):

```
D) (PUSH) [IF KNOWS THE NAME] "Vera Lantz, right? From the census?"
```

## 4. Routes, game overs and endings

* **Routes** are acts whose title starts with `ROUTE` ("ROUTE WORSE — A Brother Is All I Need"). Every other act
  is the shared story. An option with `→ ROUTE WORSE` in its result is where the story splits.
* **Game over**: give the option `see below` in its result, then write the game over after it:

  ```
  D) (STUPID) Pocket the lost-and-found box on the way out.
  [RESULT: RISK +9 — see below]
  [GAME OVER - CAUGHT ON THE DOOR CAM]
  FANG (V.O.): Naomi has the tape within the hour.
  [RETURN TO TITLE]
  ```

  `[BRANCH: NAME]` just before it gives the game over a second name.
* **Ending**: `[SCREEN: END — "I HATE YOU" · ROUTE BAD]` at the end of a route.

## 5. Typing it quickly

Write mode helps with the tags as you type. A suggestion appears faded at the cursor: **Tab** cycles to the next one,
**Space** or **Enter** accepts it, **Esc** keeps what you typed. On a phone, tap a suggestion in the list.

| Type | At | Offers |
|---|---|---|
| `:` | the start of a line (or after the start of a name: `Na:`) | speaker tags, most used first: `FANG:`, `NASER:`, `FANG (V.O.):`. Set a character's tags in the Codex under **Script names** |
| `[` | the start of a line | `[RESULT: `, `[CHOICE 12 — ` (the next free number), `[CONTINUE]`, `[IF `, `[END IF]`, `[CG: `… most used first; type letters to filter |
| `(` | after `A) ` | the tones you use, most used first |
| Tab | inside `[RESULT: …]`, `[IF …]`, `[SET: …]` | your meters (`TRUST +1`), flags and routes, so names stay consistent |

The text is colour-coded while you write: the choice header and `[CONTINUE]` in purple, a bar in the option's tone
colour next to everything that belongs to that option, an amber bar next to `[IF]` events (nested ones get one bar
each), speaker names in blue, stage directions and results in grey.

### Folding branches while you write

**Branches** at the top of Write mode sets how much of the branching you see. The text itself never changes.

* **Open**: everything in full.
* **Answers folded** (the default): each answer of a choice is one line, so the main story reads in one go.
* **All folded**: whole choices and `[IF]` parts are one line each.

Click a folded line to open just that part, and the badge in the margin (`A`, ⑂, ⚑, ↩) to fold it again. On a folded
choice, click a letter to write along that answer with the others folded. **＋ write here** adds text between two
folded parts. The **Choices** list next to the scene (under it in a narrow window) goes to a choice or event and opens
it; ▾ shows its details and editor. The app remembers what you folded in each book, in this browser.

### Changing the order

**⇅ Reorder…** (Plan and Write) moves scenes, and the beats and text inside them, by dragging or with ↑ ↓. The map
follows the new order by itself. A choice or `[IF]` that runs across several beats moves in one piece. You get a warning
before saving when:

- an `[IF]` (or an answer with a condition) would come before the choice that sets its flag
- a choice or `[IF]` that is never closed would swallow other text: add `[CONTINUE]` or `[END IF]` first

Choice numbers are only names. They stay as they are when a scene moves, so `CHOSE 3A` keeps working.

## 6. Seeing and connecting it all

* **⑂ Map → 🪼 Jellyfish**: zoom with − / + / **Fit** (whole map) / 100% or Ctrl + mouse wheel, drag the background to
  move around. The shared story is the bell, routes hang down as tentacles, game overs curl off the
  side. Dots are options coloured by tone; a gold ring means the option sets a flag; an “if” badge means the scene
  has events. Click a scene for its choices (each option a dropdown with its result and response) and events.
* **Flags bar** (above the map): click a flag to draw arrows from where it is set to every event that checks it,
  and to list them. Use it to find flags that are set but never used, or checked but never set.
* **☰ Outline**: the same as nested dropdowns, best on a phone.
* **✎ Edit** on a choice opens the choice editor: change options, tones, conditions, results, responses and
  game overs in a form; it rewrites the markup in the scene for you. **+ Choice** / **+ Event** add new ones at the
  end of the scene (move them in Write mode if they belong earlier).
* **Read mode** shows choices as dropdown cards and events as “⚑ only if …” bars, so you can read every path.

## 7. Working with the AI

When a novel has choices, every chat gets the **choice map** (all choices, what each option does, flags and where
they are set and checked, routes and endings) and this markup, automatically. So you can ask things like:

* “Review the map: which flags are set but never used?”
* “Add a response to every option of choice 2, in Vera's voice.”
* “Write the event where Naser leaves if Fang knows the name, with a 3-option choice alone with Vera.”
* “Give choice 5 a fourth, STUPID option that ends in a game over.”

To let the AI edit the text, pick the scene or chapter under **Working on**, as with any other edit. Its changes
arrive as proposals you accept or reject; the map updates as soon as you accept. You can also add **Choice map**
under *Inputs & context* for prompts outside chat.

## Quick reference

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
