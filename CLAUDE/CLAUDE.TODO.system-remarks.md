# TODO / design — per-system remarks / annotations

**Status:** Design only, not implemented. Goal: let the user attach one or more **remarks** to each
system (gongan), for two uses: (1) **temporary editing aids** (e.g. the YouTube timestamp while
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
