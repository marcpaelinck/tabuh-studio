# TODO / design — instrument-specific keyboard mapping

**Status:** Design only, not implemented. This supersedes the `TODO(instruments)` note in
`frontend/src/componentlogic/editor/keyMap.ts` (`compileKeyMap`). The orchestra-specific position
renaming is **explicitly deferred** (see Part B); the partition work in Part A is the near-term path.

## Background (what exists, what's missing)

A keyboard mapping is data, not code. A `KeyMapDefinition` holds a list of `EditableKeyMapping` rows,
each `{ id, keystroke, symbol, instruments }` (`shared/types/keymap.ts`). `compileKeyMap(def)` turns a
definition into a runnable `KeyMap: (keystroke) => EditorAction`, consulted by the editor in three
layers: a fixed control layer (arrows, delete, Ctrl±octave — not rebindable), then the user's mappings
(keystroke → notation string), then a fallback that types the literal character.

The `EditableKeyMapping.instruments` field — typed `(PositionGroup | Position)[]` — is meant to scope a
mapping to particular instruments, and the settings UI **already collects it** (`KeyMapEditor.tsx`, the
picker bound to `row.instruments`, ~lines 295–297). But `compileKeyMap` **never reads it** (it
destructures only `mappings` and the evaluator ignores scope). So every mapping is active regardless of
the edited instrument. The data path is complete end-to-end except for the one step that would enforce
scope.

### Why enforcement was deferred: the compact-view aggregation problem

The editor has two views. The **expanded** view is per-position (one instrument per staff) — there "the
edited instrument" is a single `Position`, so scoping would be unambiguous, but that view is currently
read-only. The **compact** view is where typing happens, and a compact line **aggregates several
positions** (`CompactLine.positions: Position[]`; symbols are entered position-independently,
`COMPACT_POSITION = undefined`). So when the cursor is in a compact line covering, say, several gangsa
positions plus reyong, there is no single instrument to match a scope against — there is a *set*. With
the current **overlapping** `positionGroups`, that set does not determine a unique scope, so there is no
well-defined "any vs. all" rule for whether a scoped mapping should fire. That unsettled rule is the
blocker.

## Part A — partition the groups so a compact line resolves to one scope (near-term)

### Core idea

`positionGroups` (`shared/config/position.ts`) is today an **overlapping lattice** (e.g. `REYONG_1..4`
sit in both `MELODIC` and `PERCUSSION`; `GANGSA_POLOS ⊂ GANGSA ⊂ MELODIC`). Introduce a set of
**top-level scopes that are pairwise disjoint and together cover every position**, plus **singletons**
for positions in no group (e.g. `GONGS`, `KEMPLI`, `KENDANG*`, `CENGCENG`, `TAWATAWA`). Then every
position belongs to exactly one scope, and scope resolution for a compact line is simply: take any
position in the line → its top-level scope. Unique, no "any vs. all" decision.

### What this buys

- **Ambiguity removed.** A compact line maps to exactly one scope.
- **Precedence removed.** Because scopes form a partition, each `(keystroke, position)` pair matches at
  most one user mapping — no most-specific-wins logic needed. (Contrast the overlapping model, which
  would have required a collision rule.)
- **Simpler scope UI.** The `KeyMapEditor` scope control collapses from a multi-select over ~15
  overlapping groups to a single-select over a handful of disjoint scopes, and cannot be configured into
  a contradiction.

### The invariant it depends on

**Every compact grouping in `positionGroups` must be a subset of exactly one top-level scope.** Only
then is "take any position in the line → its scope" well-defined. This must be enforced (build-time
constant assertion or a unit test), and it becomes a **standing constraint on future compact groupings**:
no grouping may straddle two scopes.

Checked against the current groupings (assuming reyong is split out of melodic): `PEMADE`, `KANTILAN`,
`GANGSA*`, `GANGSA_RANGE` (incl. `UGAL`), `POKOK`, `DAUN` all fit inside a melodic scope;
`REYONG_13/24/REYONG` inside a reyong scope; `CENGCENG_KOPYAK` inside a percussion scope. `PERCUSSION` is
discarded (it mixes kendang + cengceng + reyong — the intersection with melodic). 

**The one group that does not fit:** the current **`MELODIC`** compact grouping itself includes the
reyongs and `PONGGANG` alongside gangsa/pokok.

### Decision required (the crux) — where the melodic/reyong boundary sits

You cannot have both of these at once:
- a **reyong-only keyboard scope** (reyong as its own top-level cell), **and**
- a **compact grouping that places reyong and gangsa on the same line** (the current broad `MELODIC`).

Pick one:
- **(A1) Broad melodic scope.** `MELODIC` (incl. reyong) is the top-level scope; reyong is only a
  sub-level. Keeps the combined gangsa+reyong compact line. Keyboard mappings can be scoped to "melodic"
  but **not** to "reyong only".
- **(A2) Reyong as its own scope.** Split reyong out; keyboard mappings can target reyong specifically,
  but the combined gangsa+reyong compact grouping is dropped (redefine `MELODIC` to exclude reyong, or
  remove it as an offered grouping).

This is a musical/editing-workflow call. `PONGGANG` (baleganjur, currently in `MELODIC`) needs the same
placement decision.

### Keep two concerns separate (recommended modelling)

`positionGroups` serves the **compact-grouping menu** (deliberately overlapping — GANGSA, GANGSA_POLOS,
DAUN, MELODIC as alternative lenses on the same positions). Keyboard **scopes must not overlap**. Folding
both into one hierarchy forces the compact menu to give up its overlaps — a real loss.

Prefer **two linked structures**:
- keep `positionGroups` as the overlapping compact-grouping menu, and
- add a separate `positionScopes` — the disjoint partition + singletons — used only for keyboard scoping,
- with an assertion (build-time or test) that every `positionGroups` entry ⊆ exactly one `positionScope`.

Also relate this to the existing `PositionConfig.type` (`'daun' | 'percussion' | 'chimes'`), which is
already a rough disjoint classification and carries a standing TODO ("move type to instrument and
grouping info"). Decide whether `positionScopes` *is* that classification unified, rather than adding a
third parallel taxonomy.

### Implementation sketch (once the boundary is decided)

1. **Define `positionScopes`** (partition + singletons) in `shared/config/position.ts`, and a
   `PositionScope` type in `shared/types/position.ts`. Add the subset-invariant assertion/test.
2. **Helper** `scopeOfPosition(p: Position): PositionScope` (and its inverse, scope → positions).
3. **Thread the active scope into lookup.** `compileKeyMap` currently takes no position context and
   `SystemNode` compiles one `KeyMap` per system (~lines 105–108). The context is already available at
   keystroke time — the compact handler computes `editPositions = lines[cursor.line].positions`. Either
   change the signature to `KeyMap(ks, scope)` (preferred), or recompile per active line.
4. **Filter by scope** in `keystrokeToString` / `compileKeyMap`: a mapping applies only if the active
   scope is in its `instruments` set (translated to scopes). **Empty `instruments` = all scopes** — this
   keeps every existing mapping (all currently have `instruments: []`) working unchanged; a good
   backwards-compatibility default.
5. **Constrain the scope UI** in `KeyMapEditor.tsx` to top-level scopes + singletons (single-select),
   and make the "empty = all instruments" semantics explicit.

## Part B — orchestra-specific position names (DEFERRED)

Making positions orchestra-specific by prefixing (`GK_PEMADE_POLOS`, `SP_PEMADE_POLOS`) would let keyboard
mappings inherit orchestra-specificity through the identifiers. It is logically clean and probably the
correct long-term model (alphabets `symbolToNoteNames` and tunings differ per orchestra; the current
single shared `PEMADE_POLOS` already leaks this by hard-coding `GK_` into every `sampletemplate` /
`svg_file`). **But it is deferred** — it is a much larger, riskier change than Part A and is **not a
prerequisite** for instrument-specific keymaps:

- `Position` is a pervasive identity. Prefixing changes the `Position` union and ripples through
  `positionConfigs`, `positionGroups`, parsers, and SVG/sample lookups — and, critically, **stored score
  data**: existing scores reference positions by these identifiers, so it needs a **data migration** (or
  an aliasing compatibility layer) for every score in the DB.
- It roughly multiplies the position/config tables by the number of orchestras, mostly duplicated.

### Cheaper path to orchestra-specific keymaps (use with Part A)

A score is always a single orchestra, and the editor already knows it (`useScoreStore().orchestra`). Add
an **`orchestra` field to `KeyMapDefinition`** (or per mapping) and filter by the active orchestra at
compile time — orchestra-specific keyboards immediately, using the existing unprefixed positions. If the
full Part B prefixing is ever done, orchestra-specificity falls out of the prefixed scopes for free and
this explicit field can be retired.

## Files likely touched (Part A)

- `shared/config/position.ts` — add `positionScopes` (partition + singletons); subset-invariant assertion.
- `shared/types/position.ts` — add `PositionScope`; possibly relate to / replace `PositionConfig.type`.
- `shared/types/keymap.ts` — (if adopting the cheaper orchestra path) add `orchestra` to
  `KeyMapDefinition`.
- `frontend/src/componentlogic/editor/keyMap.ts` — scope param on `KeyMap`/`compileKeyMap`; scope filter
  in `keystrokeToString`; remove the `TODO(instruments)` note.
- `frontend/src/components/editor/SystemNode.tsx` — pass the active scope (from the compact line's
  positions) into the compiled map / lookup.
- `frontend/src/componentlogic/editor/useCompactSystemEditor.ts` — supply the active line's scope at
  keystroke time (`editPositions` already computed).
- `frontend/src/components/editor/KeyMapEditor.tsx` — constrain the scope picker to scopes + singletons;
  surface "empty = all".

## Open questions (decide at implementation time)

1. **Melodic/reyong boundary** — option A1 (broad melodic scope, no reyong-only keymaps) vs. A2 (reyong
   its own scope, drop the combined gangsa+reyong compact line). Also place `PONGGANG`.
2. **One taxonomy or two** — separate `positionScopes` alongside `positionGroups` (recommended) vs. a
   single hierarchy; and whether scopes unify with `PositionConfig.type`.
3. **Empty-scope semantics** — confirm empty `instruments` = "all scopes" (recommended for
   backwards-compatibility) rather than "no scopes".
4. **Orchestra-specificity now or later** — the cheap `orchestra`-field path (recommended with Part A)
   vs. waiting for the full Part B position renaming.
