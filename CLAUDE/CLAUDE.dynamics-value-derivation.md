# Fix — derive dynamics numeric value from the `dynamics` string at playback

**Status:** IMPLEMENTED.

## Problem

A `dynamics` execution item stores both a **string** (`dynamics`, and `fromDynamics` for a gradual item)
and the **numeric** values derived from it at creation time (`value` / `fromValue`, via the
`dynamicsToNumber` lookup in `config.ts`). Playback (`executionManager`: `getDynamicsValue` →
`getExpressionValues`) used **only the stored numbers** and ignored the strings.

Consequence: the numeric values were frozen at the moment an item was created. **Changing
`dynamicsToNumber` had no effect on any score already saved** (to the database or a file), because those
scores carried their own (now stale) numbers.

## Fix (chosen approach: derive at the point of use)

The `dynamics` / `fromDynamics` **strings are the single source of truth**; the numeric values are derived
from them, via the **current** `dynamicsToNumber`, at the moment playback needs them.

- `componentlogic/playback/executionManager.ts` — `getDynamicsValue` now builds a numerically **resolved**
  item from the strings and feeds that to `getExpressionValues`:
  ```ts
  const resolved = {
    isGradual, fromBeat, toBeat,
    value: dynamicsToNumber[item.dynamics],
    fromValue: item.fromDynamics ? dynamicsToNumber[item.fromDynamics] : undefined,
  }
  ```
  `getExpressionValues` now takes a small `ResolvedExpression` shape (`value: number`, `fromValue?`), which
  keeps it generic over tempo (numeric is the source of truth) and dynamics (numeric is derived). Tempo is
  unchanged.
- `typing/execution.ts` — `ExpressionItemBase.value` / `fromValue` are now **optional**; `TempoItem`
  redeclares `value: number` (still required — BPM is its source of truth). For `DynamicsItem` they are
  derived and no longer stored.
- `components/editor/ExecutionItemForm.tsx` — the dynamics `fromForm` **no longer writes** `value` /
  `fromValue` (it sets them to `undefined`, so they are dropped on JSON serialization). Only the strings
  are stored for new/edited items.
- `config.ts` — `defaultDynamics` is now `dynamicsToNumber.mf` (was a hard-coded `0.67`), so the default
  dynamic follows the table too instead of silently diverging.

## Why this approach

Deriving at use (vs. recomputing on load) means the mapping is consulted exactly when the number is
needed: a change to `dynamicsToNumber` takes effect immediately for **every** score, with no reload, no
per-load-path recomputation (DB vs. file vs. future importers), and no load-time mutation that would
re-persist the derived numbers. See the discussion that preceded this fix.

## IMPORTANT — stored numeric values are now ignored

After this fix, any `value` / `fromValue` numbers already present on `dynamics` items **in stored scores
are ignored**. They are dead data and **may no longer match the numbers the app actually uses** (which now
come from the current `dynamicsToNumber` table applied to the item's `dynamics` string). This is intended:
retuning `dynamicsToNumber` is meant to affect existing scores.

New and re-edited dynamics items no longer carry these numbers at all. The leftover numbers in older saved
scores are harmless (ignored) and can optionally be stripped by a one-off migration later; there is no need
to do so for correctness.

## Verification

`npx tsc -b` clean (filtering the pre-existing `basetypes.ts` path-mapping errors). Build/run locally to
confirm; the Rolldown native-binary limitation prevents the bundler from running in the sandbox.
