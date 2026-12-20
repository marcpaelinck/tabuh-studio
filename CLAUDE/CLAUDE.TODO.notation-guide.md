# TODO / design — notation guide (move the "notation explained" table into tabuh.studio)

**Status:** Design only, not implemented. Goal: bring the notation-explanation content currently on the
WordPress page `https://swarasanti.nl/music-notation/` into tabuh.studio as **data-driven,
easy-to-edit** content, drop the WordPress overhead, and link to it from the exported PDF.

## Source material (what we are moving)

The page is a set of two-column reference **tables grouped under section headers**: left = a notation
**example**, right = a **description**. Sections, in order: **Melodic instruments**, **Reyong**,
**Kendang**, **Gong**, and **Note durations and stroke types**. It opens with an **intro bullet list**
(gongan grids, gong/gir placement, kempli-beat vertical lines, vertical alignment, gongan labels,
sequences) and ends with a **footnote/citation** (Tenzer 2000); the Kendang section also has a one-line
**note** under its header.

Two facts make this an excellent fit for the approach below (and simpler than the earlier les-8 page):
- The page is **already in English** — no translation needed.
- The examples are **already written as the app's own notation strings** — `ioeua`, `i,o,e,u,a,`,
  `i<o<e<u<a<`, `r s`, reyong `x` / `x?` / `b` / `b/` / `b?` / `t`, kendang `8 * 9 ( 0 )`, gong
  `G P T`, grace `Ai Io Oe Eu Ua`, durations `i_o_e_u_a_`, `i-o-e-u-a-`, muting `i.o.e.u.a.`,
  `i/.o/.e/.u/.a/.`, `i?.o?.e?.u?.a?.`, extension `—–`, silence `…..`. So the `kind: 'notation'`
  rendering path (below) is a near-perfect match and **no `.gif` images are needed at all**.

Two things make this a good move rather than a copy:
- **We own the font.** tabuh.studio already embeds BaliMusic5 on-screen (`@font-face` in
  `frontend/src/index.css`: `BaliMusic5` / `BaliMusic5-spaced`, rendered by `NotationEditor.tsx`). So the
  example column can be rendered **live from notation** — no `.gif` images, always consistent with the
  app, and restylable/zoomable.
- **We own the sound.** The playback engine (`useInstruments` + the stroke/timeline builders) can
  **synthesise audio from the same notation**, so audio examples need not be static files.

## Recommended approach — in-app, data-driven, deep-linkable (Option A)

A single JSON/TS **data file** describes the rows; a React **component** renders them; a lightweight
**deep link** makes the guide reachable at a stable URL for the PDF. This satisfies all three goals at
once (render from data, edit as JSON, link from PDF) and reuses the font + playback the app already has.

### 1. Data model (the "easy to edit as JSON" part)

A typed structure (keep a `zod` schema or TS type for safety) in e.g.
`frontend/src/data/notationGuide.ts` — or `frontend/public/data/notation-guide.json` if edit-without-
rebuild matters more than type-checking. Shape:

```ts
type GuideExample =
  | { kind: 'notation'; notation: string; position?: Position } // rendered via the app font + playable
  | { kind: 'fontchars'; chars: string }                        // raw BaliMusic5 glyph string
  | { kind: 'image'; src: string; alt: string }                 // fallback for non-notational pictograms
  | { kind: 'text'; text: string }                              // plain label: 'G', '4', 'norot', …

interface GuideRow {
  id: string
  example: GuideExample
  description: { en: string; nl?: string }  // see i18n note; en is required (app UI is English)
  audio?: { kind: 'synth' } | { kind: 'file'; src: string }
  seeAlso?: { label: string; href: string }[]  // internal links; drop the WordPress les-x links
}

interface GuideSection {
  id: string
  title: { en: string; nl?: string }
  note?: { en: string; nl?: string }   // optional prose under the header (e.g. the Kendang note)
  rows: GuideRow[]
}

interface NotationGuide {
  intro?: { en: string; nl?: string }[]          // the opening bullet list (gongan/kempli/labels/…)
  sections: GuideSection[]                        // Melodic / Reyong / Kendang / Gong / Durations & strokes
  footnotes?: { id: string; text: { en: string; nl?: string } }[]  // e.g. Tenzer [1]
}

export const notationGuide: NotationGuide = { /* intro, sections, footnotes */ }
```

This is the one small structural addition versus the first draft: besides `sections[].rows`, the model
also carries a top-level **`intro`** (the bullet list), an optional per-section **`note`**, and
**`footnotes`** (the Tenzer citation, referenced by `seeAlso`/inline markers). The sections-with-headers
layout the page already uses maps directly onto `sections`; nothing else about the structure changes.

### 2. Rendering the example column

Prefer **`kind: 'notation'`** and reuse the app's own renderer (`NotationEditor` / the BaliMusic5 CSS
classes in `index.css`), parsing with the existing `tabuhParser` where a NoteObject sequence is wanted.
Most rows are expressible in the app's notation model, which already supports the needed strokes — grace
notes, damped/muted, half/double values, tremolo, and reyong strokes (`b`, `x`, `t` in
`positionConfigs` for `REYONG_*`). Benefits: no image assets, auto-consistency with the app, and the
examples double as playable snippets.

Fallbacks, in order: `fontchars` (a raw BaliMusic5 string rendered with `font-family: BaliMusic5`) for
anything awkward to express as parsed notation; `image` (copy the specific `.gif`/make an SVG into
`public/`) only for genuinely non-notational pictograms; `text` for the letter/word rows (`G`, `4`,
`norot`). Aim to retire the `.gif`s entirely — list any row that truly needs an image as an open item.

### 3. Audio examples

Default **`audio: { kind: 'synth' }`**: a Play button that feeds the row's `notation` (+ `position`,
defaulting per section — e.g. a gangsa position for melodic rows, a reyong position for reyong rows, a
gong position for `G/L/W`) through the existing sampler/stroke engine. No audio files to host, and the
sound always matches the shown notation. Provide `{ kind: 'file', src }` as an option for authentic
recorded-instrument clips placed in `public/` if desired. (Factor a small "play this notation once"
helper out of the player path so the guide and the player share it.)

### 4. Making it a page reachable from the PDF (the deep-link)

The app has **no router** — it renders `MainWindow` with view states. Add a tiny, dependency-free deep
link rather than pulling in react-router:

- On boot, `App` checks `window.location.hash` (or a `?page=` query). If it matches e.g.
  `#notation-guide`, render the guide **full-screen as a standalone view**, independent of auth and of any
  loaded score / recovery snapshot (the guide must work for a not-logged-in visitor arriving straight from
  the PDF link).
- Also expose it in-app from a Help/menu entry (and optionally as a drawer/modal) so users find it without
  the PDF.
- Stable URL for the PDF: `https://tabuh.studio/#notation-guide` (confirm the deployed origin; Vite
  `base` is `''`).

### 4a. How the guide can be opened from the app menu (confirmed possible)

All three of the following are feasible; the menu can offer whichever (or several). Once the guide is
deep-linkable at `https://tabuh.studio/#notation-guide`, opening it is a one-liner.

- **New browser tab** — `window.open('…/#notation-guide', '_blank')`. Works in every browser; a menu
  click is a user gesture, so no popup-blocker issue.
- **New browser window** — same call with window features, e.g.
  `window.open(url, 'notationGuide', 'popup,width=900,height=800')`. The `popup` feature (or explicit
  `width/height`) makes the browser open a separate, chrome-light OS window rather than a tab. This **is**
  the "browser popup window" option — (2) and the window form of (1) are the same `window.open` call,
  differing only in the features string. Browsers may ignore the exact size/position but will still open
  a separate window.
- **In-app popup (modal/drawer)** — render `NotationGuide` inside an rsuite `Modal`/`Drawer` overlay in
  the *current* page. No second app instance; it shares the already-running React tree, font, and audio
  engine, opens instantly, and closes back to where the user was.

Trade-off to decide (open question 7): a **new tab/window loads a second, independent instance** of the
SPA — its own bundle load and its own Tone audio context (so its Play buttons are independent of the main
app's playback; fine for a reference page, and good for side-by-side use while editing). The **in-app
modal** is lighter and keeps one audio context, but isn't detachable. Recommended: offer the **in-app
modal** for quick in-session lookups *and* a "**open in new tab**" affordation for a detachable reference;
the PDF link naturally uses the new-tab URL. Because the URL is a **hash** route, a second tab/window
loads with no server rewrite rules (the `#…` part never reaches the server) — this works even on plain
static hosting.

### 5. Point the PDF (and MIDI) link at it (goal 3)

`NOTATION_WEBPAGE` currently = `https://swarasanti.nl/music-notation/` and is **duplicated** in
`frontend/src/componentlogic/export/pdfGenerator.ts` (line 20) and
`frontend/src/componentlogic/export/midiNoteMap.ts` (line 120). De-duplicate into one shared constant
(e.g. in `config/config.ts`) and set it to the new guide URL. The header label text in `pdfGenerator`
(`'notation explained: ' + NOTATION_WEBPAGE`) should be updated too. The "open in a new tab" question is
tracked separately and is viewer-dependent; it does not block this.

## Alternative — static page (Option B)

A standalone `public/notation-guide.html` (or a persisted HTML artifact) served from the site. Trivially
URL-addressable for the PDF and simplest to deploy, **but** it cannot reuse the React notation renderer or
the playback engine, so it would re-embed the font and either keep the `.gif`s or hand-roll audio — i.e.
it re-introduces exactly the asset overhead Option A removes, and drifts from the app. Use only if an in-
app view proves undesirable. Option A is recommended.

## Content work (separate from the mechanism)

- **No translation needed** — the `music-notation/` page is already in English. `description.en` is the
  required field; keep the optional `nl` only if a bilingual toggle is wanted later (no i18n framework
  today, so a simple `{ en, nl }` with a language flag suffices).
- **Transcribe** the five sections, the intro bullets, the Kendang note, and the Tenzer footnote into the
  data file; refresh anything stale while doing so.
- **Keep the Tenzer citation** (`footnotes`), referenced from the Kendang section.
- Drop all WordPress chrome (nav, header/footer menus, copyright, login).

## Files likely touched

- `frontend/src/data/notationGuide.ts` (or `public/data/notation-guide.json`) — the content + schema.
- `frontend/src/components/NotationGuide.tsx` (new) — renders sections/rows; reuses `NotationEditor` /
  BaliMusic5 classes; Play buttons.
- `frontend/src/App.tsx` (+ `MainWindow`) — hash/query deep-link to render the guide standalone; Help/menu
  entry.
- `frontend/src/config/config.ts` — single shared `NOTATION_WEBPAGE` (now the tabuh.studio guide URL).
- `frontend/src/componentlogic/export/pdfGenerator.ts`, `.../midiNoteMap.ts` — use the shared constant;
  update the header label.
- `frontend/public/…` — only any fallback images/audio that cannot be expressed as notation.

## Open questions (decide at implementation time)

1. **Example source of truth** — app-notation strings rendered via the renderer (recommended) vs. raw
   `fontchars` vs. keeping some `.gif`s. Which rows, if any, genuinely need an image?
2. **Audio** — synthesised from notation (recommended, no assets) vs. recorded files vs. both.
3. **Data location** — typed TS in `src` (type-safe, needs rebuild) vs. JSON in `public` (edit without
   rebuild, validate at load).
4. **Language** — English only now, or carry `{ en, nl }` with a toggle.
5. **URL form** — hash route `#notation-guide` (no server config) vs. a real path (needs SPA rewrite rules
   on the host). Confirm the deployed origin for the PDF link.
6. **Placement in-app** — standalone full-screen view, drawer/modal, or both.
7. **Open mechanism from the menu** — in-app modal/drawer (shares the running app, one audio context) vs.
   new browser tab vs. new browser window (both via `window.open`; each loads a second SPA instance with
   its own audio context). Recommended: in-app modal + an "open in new tab" option. See §4a.
