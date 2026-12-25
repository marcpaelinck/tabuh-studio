# TODO / design — focus dimming/boosting via per-instrument volume nodes

**Status:** **IMPLEMENTED.** The design below is kept for context; the "Implementation — as built"
section at the end is authoritative. Goal: replace the current **velocity-based** focus dimming with a
per-instrument **`Tone.Volume`** node (gain in dB), so a non-focused instrument can be attenuated **and**
a focused instrument can be **boosted past its default volume** — the same mechanism just introduced for
the kempli volume.

## Background — how focus dimming works today

When a focus (and optionally a panggul) is selected, every note of a **non-focused** instrument is played
quieter. This is done by scaling the note **velocity** in `createInstrument().play`
(`frontend/src/componentlogic/playback/useInstruments.ts`):

```ts
const dimValue =
    currentFocus.length == 0 ||
    (activePanggul.length > 0 && activePanggul.includes(position)) ||
    (activePanggul.length == 0 && currentFocus.includes(position)) ||
    alwaysFocusPositions.includes(position)
        ? 1
        : dimRateNonFocusedInstruments            // 0.2
…
sampler?.triggerAttackRelease(indices, duration, time, params.velocity * dimValue)
```

So a focused (or always-focus, or "no focus selected") instrument plays at `velocity * 1`; everything
else at `velocity * 0.2`. `focusRef` / `panggulRef` hold the current selections and are kept up to date by
effects in `useInstruments`.

**Limitations of the velocity approach:**
- It can only **attenuate**. Velocity is roughly 0..1, so there is no clean way to make the focused
  instrument *louder than its natural level* — you can only make the others quieter.
- It is applied **per note at trigger time**, so a focus change mid-playback only affects *subsequently
  triggered* notes, not notes already sounding.
- It is entangled with dynamics (velocity also carries the `pp..ff` dynamics), so "focus dim" and
  "musical dynamics" share one scalar.

## Precedent — the kempli volume (already implemented)

The kempli volume feature added a **gain node in the sampler chain** instead of touching velocity
(`useInstruments.ts`):

```ts
const beatVolume = new Tone.Volume(0)                 // module-level gain node (dB)
// in createSampler, for the beat position:
new Tone.Sampler({ … }).chain(beatVolume, Tone.getDestination())
// applied live on slider change:
beatVolume.volume.value = kempliLevelToDb(kempliVolume) // 0..100 → 0..+15 dB (config.ts)
```

A `Tone.Volume.volume` is an `AudioParam`, so setting it affects the output **immediately and
continuously** (including notes already sounding) — which is exactly what we want for focus. This TODO
generalises that one node to **one per position**.

## Proposed approach

### 1. One `Tone.Volume` node per position

Build a `Record<Position, Tone.Volume>` alongside the samplers and splice each into its sampler's chain
(`sampler → volume → destination`), replacing the one-off `beatVolume`. The beat position's node is simply
the one the kempli slider also writes to (see §4).

### 2. Focus/panggul → gain in dB

A pure helper (e.g. in `config.ts`) turns the focus state into a per-position dB offset, reusing the exact
predicate above so behaviour matches:

```ts
// non-focused → FOCUS_DIM_DB (negative), focused  → FOCUS_BOOST_DB (0 or positive) always-focus/no-focus → FOCUS_NOCHANGE_DB (0)
focusGainDb(isFocused: boolean): number
export const FOCUS_DIM_DB = -14     // ≈ today's 0.2 velocity (20*log10(0.2) ≈ -14 dB)
export const FOCUS_BOOST_DB = 0     // raise to e.g. +6 to enhance the focused instrument past default
```

"Focused" is computed with the current rule: focus empty → all focused; else a position is focused if it
is in the active panggul (when one is selected) or in the focus set, or it is an `alwaysFocusPositions`
member (kempli, gongs).

### 3. Apply on focus/panggul change, and drop the velocity scaling

In the effects that already track `selectedFocusOption` / `selectedPanggulOption`, set every position's
`volumes[pos].volume.value` from `focusGainDb(...)`. Then **remove `dimValue` from the velocity** in
`play()` (velocity carries only musical dynamics again):

```ts
sampler?.triggerAttackRelease(indices, duration, time, params.velocity)
```

Consider `volume.rampTo(db, 0.02)` instead of an instant set to avoid a zipper click when focus changes
mid-sustain.

### 4. Reconcile with the kempli volume on the beat position

The beat position (KEMPLI / TAWATAWA) is `alwaysFocus` (never dimmed) **and** has the kempli slider. With
one node per position, its value should be the **sum** of both contributions, from a single writer:

```ts
volumes[beatPosition].volume.value = focusGainDb(true) + kempliLevelToDb(kempliVolume)   // focus part is 0 for always-focus
```

So the beat node's effect keys on both `kempliVolume` and the focus state. Non-beat nodes depend on focus
state only. Keep one effect that recomputes all nodes, or split (beat vs rest) — but the beat node must not
be written by two independent effects that clobber each other.

## Files likely touched

- `frontend/src/componentlogic/playback/useInstruments.ts` — per-position `Tone.Volume` nodes in the
  chains; apply `focusGainDb` (+ kempli term on the beat node) on focus/panggul/kempli change; remove
  `velocity * dimValue` from `play()`.
- `frontend/src/config/config.ts` — `FOCUS_DIM_DB`, `FOCUS_BOOST_DB`, `focusGainDb()` (and keep
  `dimRateNonFocusedInstruments` only if still referenced elsewhere).

## Open questions (decide at implementation time)

1. **Dim depth** — keep the current feel (`FOCUS_DIM_DB ≈ -14 dB`, matching velocity 0.2) or make it
   deeper/shallower.
2. **Boost** — fixed `FOCUS_BOOST_DB` (e.g. +6), or **user-adjustable** via a slider like the kempli one
   (and if so, one global focus-boost or per-orchestra)?
3. **Beat-node reconciliation** — single all-positions effect vs. separate beat/rest effects (must avoid
   double-writes to the beat node).
4. **Ramp vs instant** — `rampTo` to avoid clicks on focus change (recommended) vs. immediate set.
5. **Panggul semantics** — confirm the gain uses the same focus/panggul predicate as today (panggul, when
   active, defines the "focused" set).
6. **MIDI export** — focus dimming is playback-only; confirm the MIDI/PDF paths are unaffected (they derive
   from notation, not these nodes).

---

# Implementation — as built

- **Per-position gain nodes** (`useInstruments.ts`): `createSamplers()` now builds one `new Tone.Volume(0)`
  per position and splices it into that position's chain (`sampler → volume → destination`), returning
  `{ samplers, volumes }`. The old single module-level `beatVolume` is gone. Samplers are built once
  (`useMemo([])`) — they no longer rebuild on `beatPosition` change, since the beat-specific (kempli) part
  is applied by the effect below rather than by the chain.
- **Three-level gain** (`config.ts`): `focusGainDb(position, currentFocus, activePanggul)` returns one of
  `FOCUS_DIM_DB` (−14, non-focused), `FOCUS_BOOST_DB` (0 by default — raise to boost the focused
  instrument past its default), or `FOCUS_NOCHANGE_DB` (0 — always-focus positions, or when no focus is
  selected). It mirrors the original dim predicate (panggul, when active, defines the focused set).
- **Live application** (`useInstruments.ts`): a single effect keyed on
  `[selectedFocusOption, selectedPanggulOption, kempliVolume, beatPosition, volumes]` loops every position
  and sets `volumes[pos].volume.rampTo(db, 0.02)`, where `db = focusGainDb(pos, …)` plus
  `kempliLevelToDb(kempliVolume)` on the beat position only. One writer per node (no clobbering), and the
  short ramp avoids zipper clicks on a mid-sustain focus change.
- **Velocity scaling removed**: `createInstrument().play` no longer takes `focusRef`/`panggulRef` or
  multiplies by `dimValue`; it triggers at plain `params.velocity` (musical dynamics only). `playInstrument`
  and the `InstrumentSampler.play` type were simplified accordingly.
- **Decisions**: dim depth kept at −14 dB (≈ the old 0.2 velocity); boost is a fixed `config` constant
  (`FOCUS_BOOST_DB`, default 0) rather than a slider — a user-facing focus-boost slider can reuse the
  kempli-slider pattern later; beat-node reconciliation uses the single all-positions effect; `rampTo` over
  an instant set; panggul semantics unchanged; MIDI/PDF unaffected (they derive from notation).
- `dimRateNonFocusedInstruments` is now unused by playback but left exported in `config.ts`.

## Background-volume slider (user-adjustable dim level)

The fixed dim level is now a live, persisted setting with a slider in the animation window.

- `config.ts`: `FOCUS_DIM_DB` was **renamed `DEFAULT_DIM_DB`** (it is now only the slider's default).
  `DIM_FLOOR_DB = -20`; `dimLevelToDb(level)` maps 0→-20 dB (very faint) … 100→0 dB (as loud as the
  focused instruments); `defaultDimVolume` is the level reproducing `DEFAULT_DIM_DB` (with the -10 dB
  default and -20 dB floor it lands at the slider's midpoint, 50%). `focusGainDb` gained
  a `dimDb` parameter and returns it for non-focused positions (always-focus kempli/gongs are still
  unaffected — they return `FOCUS_NOCHANGE_DB`).
- `useUserSettingsStore.ts`: `dimVolume` (0–100, default `defaultDimVolume`) + `setDimVolume`, persisted
  via `partialize` (so the user's last setting is retained across focus changes and reloads).
- `useInstruments.ts`: the focus effect computes `dimDb = dimLevelToDb(dimVolume)`, passes it to
  `focusGainDb`, and keys on `dimVolume` — so moving the slider `rampTo`s all background nodes live.
- `Animation.tsx`: a **"background volume"** rsuite `Slider` in the controls `HStack` (next to the notation
  toggle and panggul selector), bound to `dimVolume`/`setDimVolume`. Because that whole controls block only
  renders when a focus is selected, the slider is implicitly unavailable when focus is off; it serves both
  the desktop and mobile layouts (same component).

## Verification

`npx tsc -b` clean (filtering the pre-existing `basetypes.ts` errors). Build/run locally to check the
focus dim/boost by ear; the Rolldown native-binary limitation prevents the bundler from running in the
sandbox.
