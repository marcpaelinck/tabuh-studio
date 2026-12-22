# TODO / design — per-system remarks / annotations

**Status:** **IMPLEMENTED.** The design below is kept for context; the authoritative "as-built" summary
is the final section ("Implementation — as built"). Goal: let the user attach one or more **remarks** to
each system (gongan), for two uses: (1) **temporary editing aids** (e.g. the YouTube timestamp while
transcribing), and (2) **instructive notes for the reader** (dance movements, interpretation hints).

## Where remarks live (data model)

A `System` (`frontend/src/typing/score.ts`) already carries `label?`, `execution?: ExecutionItem[]`,
`kempli`, and copy-lineage fields. Add an optional, backward-compatible field:

```ts
export type RemarkLabel = string   // free text, but offer a known set: 'timestamp' | 'dance' | 'interpretation' | 'note' | …

export interface Remark {
  id: string              // stable uuid (for edit/remove/merge)
  text: string            // the remark body; multiline allowed
  label?: RemarkLabel     // category tag (see known-set + free text below)
  private?: boolean        // owner-only: shown/editable only to the owner (and admins). Front-end declutter filter, NOT a security control (see below)
  includeInPdf?: boolean   // render this remark in the PDF export
  video?: { url: string; seconds?: number }  // optional: makes a 'timestamp' remark a deep link (see suggestions)
  createdAt?: string       // optional metadata, useful for sorting/auditing
}

// on System:
remarks?: Remark[]
```

Because scores are persisted as JSON `content` in the DB, adding `remarks?` needs **no schema change**
and old scores simply have none.

**Multiple discrete remarks, not one multiline field.** The requirements — per-remark label, per-remark
private flag, per-remark "include in PDF", and "remove all remarks with label X" — only work cleanly if
each remark is its own object. A single bulleted/multiline field could not carry per-item flags. So model
`remarks` as a list of `Remark` objects; the editor can still *present* them as a list.

**`private` is a dedicated boolean, not merely a label.** The requirement example lists `private` among
labels, but it drives visibility/edit behaviour (see below), so it must be a real flag. A `label` of
`timestamp` / `dance` / etc. is orthogonal and can coexist with `private`.

## Editing UI (mirror the Execution field)

The per-system summary (`frontend/src/components/editor/SummaryItem.tsx`) already renders each attribute
as a **button + field + tooltip**. Add a new `remarks` item exactly like `execution`:

- **Button** opens a `RemarksForm` dialog/drawer (modelled on `ExecutionForm`). Each row edits one
  remark: a multiline `text`, a `label` picker (known set + free entry), a **Private** toggle, an
  **In PDF** toggle, add/remove row, and reordering. (A drawer/dialog is better than editing inside a
  tooltip, since remarks can be long.)
- **Field** shows a compact summary — e.g. remark count or the joined labels
  (`sysData.remarks?.map(r => r.label ?? '•').join(' | ')`), mirroring execution's `fieldval`.
- **Tooltip** (`fieldTooltip`) shows **all remarks of the system**, joined (e.g. `label: text` per line),
  exactly like `execution`'s `fieldTooltip = …map(item => item.tooltip).join('\n')`. This satisfies the
  "see all remarks in a tooltip like the Execution field" requirement directly.
- A small **private indicator** (lock icon) on the field/button when any remark is private, and a visual
  marker (color/icon) per label for quick scanning, echoing execution's styling.

## Private (owner-only) remarks — front-end only

**Decision:** `private` is **not** a security/confidentiality control. Its only purpose is to avoid
cluttering the remark section with entries that wouldn't be useful or wouldn't make sense to other users,
while ensuring that **only the author/owner (and admins) can edit them**. This is handled **entirely in
the front end** — no backend changes, no read-stripping, and therefore **no save-time data-loss hazard**
and no need to re-read stored remarks before saving.

How it works:

- The backend keeps returning the **full** `content` (private remarks included) to everyone, and saves it
  back as-is. Nothing about the score routes changes for this feature.
- The front end decides visibility/editability from the **current user vs. the score's owner**:
  - `isOwner = useAuth().user?.email === score.owner_email` (the single-score `GET /scores/:uuid`
    already returns `owner_email`; `owner_email` is also on the list items).
  - `isAdmin = useAuth().user?.role === 'admin'`.
  - If `!isOwner && !isAdmin`: **hide** `remarks` where `private === true` from the summary field, the
    tooltip, the remarks form, and the PDF (see below). They remain in the data but are simply not shown.
  - If `isOwner || isAdmin`: private remarks are **shown and editable** (an admin can see/edit the private
    remarks of any user's score).
- **Non-owners save freely.** Because private remarks are never removed from `content`, a grantee editing
  and saving the score round-trips them untouched — no merge logic required.

Note (acknowledged, acceptable): since the data is still delivered to every viewer, "private" is a
*visibility convenience*, not secrecy — the remark text is present in the network payload and in a raw
JSON export. That is fine for the stated goal (decluttering + edit-locking), and it's what keeps this
front-end-only and hazard-free. If true confidentiality is ever needed, it would require server-side
stripping + save-merge (explicitly out of scope here).

## Labels and bulk operations

- **Known-set + free labels.** Offer a small known set (`timestamp`, `dance`, `interpretation`, `note`)
  with optional color/icon (like execution item types), while allowing arbitrary strings. A shared
  constant (e.g. in `config/config.ts` or the shared package) keeps the set and its styling in one place.
- **Remove all remarks with a label.** Provide a bulk action — most useful **score-wide** (the motivating
  case: "remove all timestamp remarks once the score is done"), and optionally per-system. A score-level
  "Manage remarks" action iterates every system and drops `remarks` whose `label === X`. Put it in a
  score/editor menu; confirm with a count ("Remove 42 remarks labelled 'timestamp'?").

## PDF export (`includeInPdf`)

`pdfModel.ts` builds per-system `PdfSystemBlock`s with `above` / `below` `PdfMetaRow[]`. Render remarks
with `includeInPdf === true` as metadata rows — but **skip `private` remarks unless the exporter is the
owner or an admin** (same `isOwner || isAdmin` test as the on-screen filter, so the PDF matches what the
exporter sees) — most naturally in the
`below` block, after the notation, with a new `PdfMetaStyle` of `'remark'` (and the label as a prefix).
Long/multiline remark text needs wrapping in the renderer (`pdfGenerator.ts`), unlike the short execution
directives. Keep them visually distinct from execution/tempo rows.

## Copying a system (add "copy remarks")

The copy dialog (`SystemMenu.tsx`) already has an **Include execution items** toggle feeding
`mode: 'entire' | 'staffs'` via `SystemActionValue`. Add a parallel **Include remarks** toggle, extend
`SystemActionValue` with `copyRemarks?: boolean` (or widen `CopyMode`), and copy `remarks` through in the
copy handler (`updateScoreFromItemAction` / `useScoreManager`). Decisions: new remark `id`s on copy (yes,
keep them stable-but-unique); whether **private** remarks copy (only when the copier is the owner);
whether temporary labels like `timestamp` should default to **not** copied.

## Other requirements worth adding (suggestions)

- **Clickable video deep link.** Since the trigger was YouTube transcription, let a `timestamp` remark
  store `video: { url, seconds }` and render the field/tooltip entry as a link that opens the video at
  that time (`…&t=<seconds>s`). Turns the timestamp from a note into a one-click jump back to the source.
- **Show/hide remarks by label in the editor.** A visibility toggle (e.g. hide `timestamp` while
  presenting, show `dance`) — purely a view filter, complementing the private flag.
- **Score-wide remarks overview.** A read-only list of all remarks across systems (grouped by system or
  label), handy for review and as the confirmation surface for bulk-remove.
- **Default `includeInPdf` per label.** e.g. `dance`/`interpretation` default to in-PDF, `timestamp`
  defaults to not — reduces per-remark toggling.
- **Validation / limits.** A sane max length per remark and a cap per system to keep tooltips and PDF
  rows manageable.
- **Ordering.** Manual reordering in the form; stable order persisted in the array.

## Files likely touched

- `frontend/src/typing/score.ts` — `Remark` type + `System.remarks?`.
- `frontend/src/components/editor/SummaryItem.tsx` — new `remarks` item (button/field/tooltip).
- `frontend/src/components/editor/RemarksForm.tsx` (new) — the per-system remark editor (model on
  `ExecutionForm`/`ExecutionItemForm`).
- `frontend/src/components/editor/SystemMenu.tsx` + `frontend/src/typing/score.ts`
  (`SystemActionValue`) + `frontend/src/componentlogic/useScoreManager.tsx` — "Include remarks" on copy.
- `frontend/src/componentlogic/export/pdfModel.ts` + `pdfGenerator.ts` — `'remark'` metadata rows, with
  text wrapping.
- `frontend/src/config/config.ts` (or shared) — known label set + styling; per-label PDF defaults.
- `frontend/src/context/AuthContext` / `useAuth` + the loaded score's `owner_email` — the
  `isOwner || isAdmin` test that drives the private-remark filter (no backend changes).
- A score/editor menu entry — score-wide "remove remarks by label" / remarks overview.

**No backend changes** are required for this feature (private is front-end only; `content` round-trips
unchanged).

## Open questions (decide at implementation time)

1. **Private scope** — **resolved:** owner **and** admins can see/edit private remarks; front-end only,
   no backend changes. (Admins can see/edit any user's private remarks.)
2. **Copy defaults** — do `private` remarks copy (owner only)? Do temporary labels (`timestamp`) copy by
   default?
3. **Label model** — fixed enum vs. free text vs. known-set-plus-free (recommended). Where the set +
   colors live.
4. **PDF placement** — remarks in the `below` block (recommended) vs. `above`; how much multiline text to
   allow before truncation.
5. **Bulk remove scope** — score-wide only, or also per-system; confirmation UX.
6. **Timestamp richness** — plain text vs. structured `video { url, seconds }` with a clickable link
   (recommended for the YouTube workflow).

---

# Implementation — as built

What actually shipped (supersedes the design above where they differ). All front-end; **no backend
changes**.

## Decisions taken (from the user)

- The flag is named **`personal`** (not `private`), to avoid implying confidentiality.
- `personal` is **front-end only**: the data is still sent to everyone and round-trips untouched;
  the front end merely hides/locks it to declutter. Visible & editable to the **owner and admins**.
- Editing a `personal` remark shows the warning **"Do not include confidential information."**
- Labels are a **fixed set** (no free text): `timestamp` and `part`. **At most one** label per remark.
  A `timestamp` remark edits its body as an **`h:mm:ss`** field with validation.
- Each label has a **monochrome unicode icon** (`timestamp` → ⧗ U+29D7 hourglass, `part` → ⌔ U+2314
  sector) shown in place of the name in the button tooltip / remark list — **on-screen only** (see PDF).
- **No bulk-remove** (dropped), **no `video`/deep-link attribute** (dropped — the user keeps the YouTube
  tab and the app side by side, and a link would spawn a new video instance).
- The remarks control is a **button-only** `SummaryItem` (no inline text field). The icon colours in when
  the system has visible remarks; hovering lists them; clicking opens a drawer with the **execution**
  look-and-feel.
- Turning **`personal` on auto-switches `includeInPdf` off** (re-enablable).
- `personal` remarks are **never copied** when copying a system.
- When `includeInPdf` is on, two selectors set the PDF position: **above/below** the system and
  **first/last** among that side's annotations. (Showing the label *icons* in the PDF was considered but
  dropped — the standard PDF fonts lack the glyphs and drawing vector shapes was too complex for the
  payoff — so the PDF shows the label **name** as text, `"timestamp: "` / `"part: "`.)

## Data model

`frontend/src/typing/score.ts`:
- `export type RemarkLabel = 'timestamp' | 'part'`
- `export interface Remark { id; text; label?; personal?; includeInPdf?; pdfPlacement?; pdfOrder?; createdAt? }`
  where `pdfPlacement?: 'above' | 'below'` (default below) and `pdfOrder?: 'first' | 'last'` (default last).
- `System.remarks?: Remark[]` (optional → backward-compatible; stored inside the score's JSON `content`,
  no DB schema change).
- `Score.ownerEmail?: string` — threaded onto the in-memory score from the DB record so the editor can
  run the owner/admin check. Set in `useScoreReader.loadScoreFromDb` from `record.owner_email`.

## Visibility rule (`frontend/src/utils/remarks.ts`)

- `REMARK_LABELS` (each with a monochrome `icon`), `WARNING_PERSONAL`, `labelIcon(label)`.
- `canSeePersonalRemarks(score, userEmail, isAdmin)` → `isAdmin || !score.ownerEmail || ownerEmail === userEmail`
  (a new/file score with no owner is treated as owned by the current user).
- `visibleRemarks(remarks, canSeePersonal)` — drops `personal` ones when not allowed.
- `formatRemark(r)` → `"<icon> text"` for the on-screen tooltip / remark list (the PDF builds its own
  `"label: "` text prefix instead). `isValidTimestamp(v)` — allows `h:mm:ss`/`mm:ss`/`m:ss` and empty
  (while still being typed).

## UI

- **Icon:** `frontend/src/reacticons/TsRemarkIcon.tsx` — speech bubble + three lines + bottom-left tail
  (matches the user's reference image), same `Ts*Icon` SVG convention.
- **SummaryItem** (`frontend/src/components/editor/SummaryItem.tsx`): new `remarks` item, `hasfield: false`,
  `fieldeditor: 'remarksform'`. Reads `useAuth()` → `canSeePersonal`; `visRemarks = visibleRemarks(...)`.
  Icon colour `tsBlue` when `visRemarks.length > 0` else grey `#c0c0c0`. `buttonTooltip` lists the visible
  remarks (personal marked 🔒) or a help string; rendered multi-line via a new `buttonTooltipPre` flag that
  adds `whitespace-pre-wrap` to the button Tooltip. The button-only drawer renders outside the field slot.
  The existing `ExecutionFormContext` "a drawer is open" signal now also fires for `remarks` (editor inert
  while open).
- **Drawer** (`frontend/src/components/editor/RemarksForm.tsx`): modelled on `ExecutionForm` (non-modal
  `Drawer`, Cancel/Confirm). List of remarks + detail panel: label `SelectPicker` (`(no label)` / timestamp
  / part), body (`Input as="textarea"`, or an `h:mm:ss` `Input` when label is timestamp, with inline
  validation), **Personal** `Toggle` (owner/admin only; shows the warning; turning it on clears
  `includeInPdf`), **Include in PDF** `Toggle`. When Include-in-PDF is on, two `RadioGroup`s appear —
  **Side** (above/below) and **Order** (first/last) — defaulting to below/last. On Confirm: empty-text
  remarks are dropped, and **hidden personal remarks are merged back in** (`[...hidden, ...cleaned]`) so a
  non-owner editing never drops the owner's personal remarks. Blocks confirm while any timestamp is invalid.
- **Placement** (`frontend/src/components/editor/SystemNode.tsx`): a new `SCol` after `kempli`, passing
  `score={currentScore}`. The column is sized to the button: **no `span`** + inline `style={{ flex: '0 0 auto' }}`.
  (Pitfall: rsuite `span="auto"` is NOT fit-content — it maps to `rs-col-auto-xs { flex-grow: 1 }` and
  *expands* the column. A numeric span sets a grid %; omitting span + `flex:0 0 auto` gives content width.)

## Persistence & copy

- The drawer mutates `systemData.remarks` then calls `execute('remarks')`; `useScoreManager`'s
  `updateScoreFromItemAction` has a `case 'remarks'` (clone carries the mutation — same pattern as
  `execution`).
- Copy: `SystemActionValue.copyRemarks?: boolean`; `SystemMenu` copy dialog has an **Include remarks**
  toggle (default on). The copy handler copies **non-personal** remarks only, with fresh `id`s.

## PDF export

- `pdfModel.ts`: `PdfMetaStyle` gains `'remark'`; `BuildPdfOptions.includePersonalRemarks?: boolean`;
  `buildSystemBlock` emits remark rows (those with `includeInPdf`, personal only when allowed), newlines
  collapsed to spaces, with a `"label: "` text prefix. The rows are **split by `pdfPlacement` and
  `pdfOrder`**: `firstOn(side)` rows prepend and `lastOn(side)` rows append to that side's block, so the
  `above` block is `remark(first) · label · suppress · tempo · dynamics · remark(last)` and `below` is
  `remark(first) · loop · goto · sequence · remark(last)`.
- `pdfGenerator.ts`: `metaFont('remark')` (uses the `GOLD` colour, size 8); a dedicated wrapped `MetaLine`
  kind `'remark'` with `drawRemark` + `remarkLineCount` (word-wrap with a hanging indent under the
  `label:` prefix), handled in `packLines` / `linesHeight` / `drawLine`.
- `useScoreReader.openScoreAsPdf` passes `includePersonalRemarks: canSeePersonalRemarks(score, user?.email, isAdmin)`.

## Files touched / added

Added: `utils/remarks.ts`, `reacticons/TsRemarkIcon.tsx`, `components/editor/RemarksForm.tsx`.
Changed: `typing/score.ts`, `componentlogic/useScoreReader.ts`, `componentlogic/useScoreManager.tsx`,
`components/editor/SummaryItem.tsx`, `components/editor/SystemNode.tsx`, `components/editor/SystemMenu.tsx`,
`componentlogic/export/pdfModel.ts`, `componentlogic/export/pdfGenerator.ts`.

## Verification

`npx tsc -b` is clean (filtering the pre-existing `basetypes.ts` path-mapping errors). The full bundler
build could not run in the sandbox (Rolldown's native Linux binary is absent in the Windows-installed
`node_modules`) — build locally to confirm bundling.

## Not done / possible follow-ups

Bulk-remove by label, the structured video deep-link, a show/hide-by-label view filter, a score-wide
remarks overview, per-label default `includeInPdf`, and explicit reordering were all left out (either
dropped by the user or deferred).

## Implementation decisions and answers to open questions
- The term `private` should be renamed to `personal` which better reflects the functionality. `private` might suggest confidentiality.
- When the user marks a remark as `personal`, a warning 'Do not include confidential information.' should be displayed while it is being edited.
- Only a fixed number of labels should be offered, no free labels. To start with: 'timestamp' and 'part'. A remark may contain at most one label. A 'timestamp' should enable input with format 'h:mm:ss'.
- Bulk-remove functionality should be omitted.
- `personal` remarks should not be copied.
- Skip the video attribute, 'timestamp' is sufficient for now. Reason: my way of working is to have the Youtube video and the Tabuh.Studio app open side-by-side. A clickable link would open a new Youtube instance which is not desirable. And I suppose that there is no way to cause the clickable link to relocate the video cursor in the active Youtube browser tab.
- The remark button should be a SummaryItem containing only a button (no text field next to it). Clicking the button should open a drawer with the same look-and-feel as that of the 'execution' item.