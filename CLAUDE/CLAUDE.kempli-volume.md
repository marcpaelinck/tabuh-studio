# TODO / design — user-adjustable kempli (beat-instrument) volume

**Status:** **IMPLEMENTED.** The design below is kept for context; the "Implementation — as built" section
at the end is authoritative. Goal: let the user change the kempli's playback volume, with a control in both
the desktop (PC) layout and the mobile (small-screen) layout.

## Background (how volume works today)

Each position gets its own `Tone.Sampler`, built once in `useInstruments.createSamplers()`
(`frontend/src/componentlogic/playback/useInstruments.ts`). The sampler's volume is set **at construction
time** from the static `positionConfigs[position].volume` (dB) in `shared/config/position.ts` — e.g.
`KEMPLI` is `-15`. There is also a master gain (`Tone.getDestination().volume.value = 5`). Nothing lets
the user change a volume at runtime; the samplers are created in a `useMemo([])` and never exposed.

The kempli is played as an ordinary instrument: the timeline emits a beat note at the score's
**`beatPosition`** (`timelineBuilder.ts`, `KEMPLI_BEAT_CHAR`), which is `KEMPLI` for `GONG_KEBYAR` but
**`TAWATAWA` for `BALEGANJUR`** (`orchestraConfigs[...].beatPosition`). So the feature is really "the beat
instrument's volume"; for gong kebyar that instrument is the kempli. The control should target the
current score's `beatPosition`, not a hard-coded `KEMPLI`, so it works for both orchestras.

**Distinct from the existing kempli on/off.** `system.kempli.state` (`on | off | notation`) is a
**per-system notation** property that governs whether a beat is sounded/drawn for that system. The new
control is a **global playback volume** for the beat instrument. They are independent and should not be
conflated — volume at minimum (mute) is not the same as a system's kempli being off.

Tone detail that makes this feasible: a sampler's `volume` is an `AudioParam`, so
`sampler.volume.value = <dB>` can be changed **live** at any time; no sampler rebuild is needed.

## Proposed approach

Three pieces: a persisted setting, wiring that setting into the beat-instrument sampler, and two UI
controls (PC + mobile) that share the same state.

### 1. State (new persisted setting)

Add a single user setting to `useUserSelectionStore` (`stores/useUserSettingsStore.ts`), alongside
`selectedSpeedOption` etc., so it persists to IndexedDB and survives reloads:

- `kempliVolume: number` — a **0–100 UI level** (see units below), default `50`.
- `setKempliVolume: Dispatch<number>`.
- Add `kempliVolume` to the `partialize` allow-list so it is persisted (and nothing else changes).

Keeping it a plain 0–100 number (not an `ExtendedOption`) is simplest for a continuous slider. **Default
`50` corresponds to the `positionConfigs` value** (the balance the configs were tuned to), so the midpoint
reproduces today's behaviour and the user can move *above* it to boost the kempli as well as below it to
attenuate. (Note the recently removed master override: `useInstruments.ts` line ~68 set
`Tone.getDestination().volume.value = 5`, which swamped the per-instrument volumes; it is now commented
out so the `positionConfigs` levels — and this feature — actually take effect.)

Optional later: mirror it into the server-side `user.preferences` (like `defaultFocusByOrchestra`) so it
follows the user across devices on login. Local IDB persistence is enough for the first version.

### 2. Units / mapping (UI level → dB)

A raw dB slider is unintuitive. Map the 0–100 level to the sampler's dB in a pure helper (e.g.
`kempliLevelToDb(level, defaultDb)` in `config.ts` or a small util), so both the control and the wiring
agree. **The midpoint `50` anchors to the `positionConfigs` default**, giving a symmetric
attenuate/boost range:

- `level === 50` → the position's **default** dB (`positionConfigs[beatPosition].volume`), i.e. unchanged.
- `level === 100` → **boosted**: `default + maxBoostDb` (suggest `maxBoostDb ≈ +12 dB`).
- `level === 0` → **mute** (`-Infinity` dB), a clean "silence the kempli" without touching the per-system
  kempli state.
- `0 < level < 50` → linear in **dB** from a floor (suggest about `default − 30 dB`) just above `0` up to
  `default` at `50`.
- `50 < level < 100` → linear in **dB** from `default` up to `default + maxBoostDb`.

So the two halves use independent linear-in-dB slopes meeting at the default; dB is roughly perceptually
linear, so each half feels smooth. Keep the floor, `maxBoostDb`, and the mute handling in the single
helper.

Decisions to confirm: the floor dB below 50, `maxBoostDb` above 50, and whether `0` means hard mute
(`-Infinity`) or just the floor.

### 3. Wiring the setting into the sampler

In `useInstruments`, after `createSamplers()`, apply the setting to the beat instrument and keep it live:

- read `beatPosition` from `useScoreStore` and `kempliVolume` from `useUserSelectionStore`;
- in an effect keyed on `[kempliVolume, beatPosition, samplers]`, set
  `samplers[beatPosition].volume.value = kempliLevelToDb(kempliVolume, positionConfigs[beatPosition].volume)`.

Notes:
- This re-applies correctly when the orchestra (hence `beatPosition`) changes or the samplers are rebuilt.
- `useInstruments` is called in more than one place (e.g. `usePlaybackManager`, and preview/animation
  paths). Each instance owns its own samplers, so the effect lives inside `useInstruments` and every
  instance applies the same store value — no central sampler registry needed.
- No change to `timelineBuilder`/`executionManager`; scaling note velocity is **not** the chosen route
  (volume on the sampler is continuous and simpler).

### 4a. PC control (desktop)

`PlaybackMenu.tsx` already hosts the desktop-only selectors (focus / speed / cursor) as an `HStack`. Add a
compact **rsuite `Slider`** (or `InputNumber`) labelled `kempli:`, bound to `kempliVolume` /
`setKempliVolume`, wrapped in a `Tip` ("Kempli volume") and given a `data-tour` hook to match the others.
Range 0–100, with a sensible step (e.g. 5).

### 4b. Mobile control (small screen)

The mobile layout uses a bottom tab bar (`MobileBottomNav`) with `MobileTab = 'player' | 'scores' |
'focus' | 'speed'`, and `MainWindow` renders a panel per tab (the `speed` tab shows an `OptionList`).
Two options:

- **(B1, recommended) New `'kempli'` tab** with a single horizontal `Slider` (0–100) bound to the same
  store value. Requires: extend the `MobileTab` union in `useUserSettingsStore`, add a button to
  `MobileBottomNav` (reuse a kempli icon — `TsKempliOnIcon` already exists in `reacticons/`), and add a
  `mobileTab === 'kempli'` branch in `MainWindow` mirroring the `'speed'` branch but rendering a slider.
- **(B2) Discrete levels** (Off / Low / Med / High) via `OptionList`, matching the existing `speed` tab
  exactly. Simpler and more finger-friendly, but coarser. If chosen, map the four labels to levels
  `0 / 40 / 70 / 100` through the same helper.

Recommend B1 for parity with the PC slider (one continuous setting, one source of truth). Use B2 only if a
slider proves fiddly on touch.

## Files likely touched

- `frontend/src/stores/useUserSettingsStore.ts` — `kempliVolume` + setter + `partialize`; extend
  `MobileTab` union if B1.
- `frontend/src/config/config.ts` (or a small util) — `kempliLevelToDb()` mapping helper.
- `frontend/src/componentlogic/playback/useInstruments.ts` — effect applying the level to
  `samplers[beatPosition].volume.value`.
- `frontend/src/components/PlaybackMenu.tsx` — PC slider.
- `frontend/src/components/MobileBottomNav.tsx` — new kempli tab button (B1).
- `frontend/src/components/MainWindow.tsx` — mobile `'kempli'` tab panel (B1); pass any needed props.

## Open questions (decide at implementation time)

1. **Mapping** — the floor dB below the `50` midpoint, the `maxBoostDb` above it, and whether level `0`
   means hard mute (`-Infinity`) or just the floor. (Decided: `50` = `positionConfigs` default, with boost
   available above it.)
2. **Mobile control style** — continuous slider (B1, recommended) vs. discrete levels (B2).
3. **Scope** — beat instrument only (recommended, matches the request and generalises kempli→tawatawa), or
   lay groundwork for **per-instrument** volume later. If the latter is foreseen, make `kempliVolume` the
   first entry of a future `volumeByPosition` map rather than a standalone field.
4. **Cross-device persistence** — local IDB only (first version) vs. also storing in server
   `user.preferences`.

## Implementation decisions / answers to open questions
1. **Mapping** —	let D = default volume setting in `positionConfigs`, then the mapping should be:
					0 -> D - 25dB
					100 -> D + 25dB
2. **Mobile control style** — continuous slider.
3. **Scope** — beat instrument only.
4. **Cross-device persistence** — local IDB only for now.

---

# Implementation — as built

- **Mapping** (`frontend/src/config/config.ts`): `kempliLevelToDb(level, defaultDb) = defaultDb + ((clamp0_100(level) − 50) / 50) * 25`.
  So 0 → D−25 dB, 50 → D (unchanged), 100 → D+25 dB — a single linear-in-dB ramp, **no mute**. Also exports
  `defaultKempliVolume = 50` and `KEMPLI_VOLUME_RANGE_DB = 25`.
- **State** (`frontend/src/stores/useUserSettingsStore.ts`): `kempliVolume: number` (default
  `defaultKempliVolume = 50`) + `setKempliVolume`, added to `partialize` (persisted to IndexedDB). The
  `MobileTab` union gains `'kempli'`.
- **Wiring** (`frontend/src/componentlogic/playback/useInstruments.ts`): reads `kempliVolume` from the
  settings store and `beatPosition` from `useScoreStore`, and in an effect keyed on
  `[kempliVolume, beatPosition, samplers]` sets
  `samplers[beatPosition].volume.value = kempliLevelToDb(kempliVolume, positionConfigs[beatPosition].volume)`.
  Live (AudioParam), no sampler rebuild; targets the current orchestra's beat instrument (KEMPLI / TAWATAWA).
- **PC control** (`frontend/src/components/PlaybackMenu.tsx`): a `kempli:` rsuite `Slider` (0–100, step 5)
  bound to `kempliVolume` / `setKempliVolume`, in a bordered `HStack` matching the cursor control, wrapped
  in a `Tip` with `data-tour="pb-kempli"`.
- **Mobile control**: a new **Kempli** tab in `MobileBottomNav.tsx` (icon `BsVolumeUp`), and a
  `mobileTab === 'kempli'` panel in `MainWindow.tsx` with a full-width `Slider` (0–100, step 5) bound to
  the same store value (continuous slider, option B1).

Scope is the beat instrument only; persistence is local IndexedDB only (both as decided). Mapping has no
mute at 0 (it is D−25 dB), overriding the earlier "mute at 0" design note.

## Verification

`npx tsc -b` clean (filtering the pre-existing `basetypes.ts` path-mapping errors). Build/run locally to
confirm bundling and to check the slider feel; a Rolldown native-binary limitation prevents the bundler
from running in the sandbox.