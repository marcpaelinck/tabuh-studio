/**
 * Auto-octave typing (compact editor).
 *
 * When the "Octave: AUTO" toggle is on and the user types a bare melodic tone (i/o/e/u/a), its octave
 * is chosen from the surrounding notes instead of defaulting to octave 0. The decision policy lives in
 * {@link chooseOctave} — that is the part to experiment with; the surrounding code (range lookup,
 * neighbour scan, applying the octave) is mechanical and shouldn't need to change.
 *
 * Notes are compared via their index in the ordered 15-note sequence
 *   ['i,','o,','e,','u,','a,', 'i','o','e','u','a', 'i<','o<','e<','u<','a<']
 * (within an octave the order is i,o,e,u,a; each octave step adds 5). Distance = |index difference|.
 */

import { NoteObject, type Position } from '@tabuhstudio/shared'
import { positionConfigs } from '@tabuhstudio/shared/config/position'

/** The melodic tones this feature reasons about, low → high within an octave. */
export const AUTO_OCTAVE_PITCHES = ['i', 'o', 'e', 'u', 'a'] as const
export type AutoOctavePitch = (typeof AUTO_OCTAVE_PITCHES)[number]

const pitchRank = (pitch: string): number => (AUTO_OCTAVE_PITCHES as readonly string[]).indexOf(pitch)

/** Index of a note in the ordered 15-note sequence, or null if the pitch is outside the sequence. */
export function ordinal(pitch: string, octaveNumber: number): number | null {
    const rank = pitchRank(pitch)
    return rank < 0 ? null : (octaveNumber + 1) * 5 + rank
}

export interface NeighbourNote {
    pitch: string
    octaveNumber: number
}

// ── Instrument range, derived from the config and memoised per position ──────────────────────────
interface PositionMelodicRange {
    /** Distinct octave numbers across all melodic notes of the position. */
    octaves: Set<number>
    /** Octave numbers available for each melodic pitch. */
    octavesByPitch: Map<string, Set<number>>
}
const rangeCache = new Map<Position, PositionMelodicRange>()

function positionRange(position: Position): PositionMelodicRange {
    const cached = rangeCache.get(position)
    if (cached) return cached
    const octaves = new Set<number>()
    const octavesByPitch = new Map<string, Set<number>>()
    for (const sym of Object.keys(positionConfigs[position].symbolToNoteNames)) {
        let note: NoteObject
        try {
            note = new NoteObject(sym, position)
        } catch {
            continue
        }
        const pitch = note.symbol.pitch
        if (note.error || !NoteObject.isMelodic(pitch) || pitchRank(pitch) < 0) continue
        octaves.add(note.octaveNumber)
        if (!octavesByPitch.has(pitch)) octavesByPitch.set(pitch, new Set())
        octavesByPitch.get(pitch)!.add(note.octaveNumber)
    }
    const range = { octaves, octavesByPitch }
    rangeCache.set(position, range)
    return range
}

/** Distinct melodic octaves across a group of positions (union). */
function groupOctaves(positions: Position[]): Set<number> {
    const out = new Set<number>()
    for (const p of positions) for (const o of positionRange(p).octaves) out.add(o)
    return out
}

/** Sorted octave numbers available for `pitch` across a group of positions (union). */
function availableOctaves(positions: Position[], pitch: string): number[] {
    const out = new Set<number>()
    for (const p of positions) {
        const s = positionRange(p).octavesByPitch.get(pitch)
        if (s) for (const o of s) out.add(o)
    }
    return [...out].sort((a, b) => a - b)
}

/** Nearest melodic (sequence-pitch) note on each side of the insertion point. */
function neighbourNotes(
    symbols: NoteObject[],
    cursorIndex: number,
    followingStart: number
): { preceding: NeighbourNote | null; following: NeighbourNote | null } {
    const usable = (n: NoteObject): NeighbourNote | null => {
        const pitch = n.symbol.pitch
        if (n.error || !NoteObject.isMelodic(pitch) || pitchRank(pitch) < 0) return null
        return { pitch, octaveNumber: n.octaveNumber }
    }
    let preceding: NeighbourNote | null = null
    for (let i = cursorIndex - 1; i >= 0; i--) {
        const u = usable(symbols[i])
        if (u) {
            preceding = u
            break
        }
    }
    let following: NeighbourNote | null = null
    for (let i = followingStart; i < symbols.length; i++) {
        const u = usable(symbols[i])
        if (u) {
            following = u
            break
        }
    }
    return { preceding, following }
}

export interface ChooseOctaveContext {
    pitch: AutoOctavePitch
    /** Sorted octave numbers the typed pitch can take on this stave. */
    availableOctaves: number[]
    /** Nearest melodic note before the cursor (sequence pitch only), or null. */
    preceding: NeighbourNote | null
    /** Nearest melodic note at/after the cursor (sequence pitch only), or null. */
    following: NeighbourNote | null
}

/**
 * Chooses the octave for a freshly-typed melodic tone, or returns null to leave it at the default
 * (bare / octave 0). **This is the policy to experiment with.**
 *
 * Current behaviour:
 *  - no neighbour → null (leave as typed);
 *  - one neighbour → the candidate octave nearest to it;
 *  - both neighbours → the candidate whose note lies between them, closest to their midpoint
 *    (falling back to the nearest candidate when none lies between). Ties resolve to the lower octave.
 */
export function chooseOctave({ pitch, availableOctaves, preceding, following }: ChooseOctaveContext): number | null {
    if (availableOctaves.length === 0) return null
    if (availableOctaves.length === 1) return availableOctaves[0]
    const ord = (oct: number) => ordinal(pitch, oct) as number
    const ordOf = (n: NeighbourNote) => ordinal(n.pitch, n.octaveNumber) as number

    if (preceding && following) {
        const lo = Math.min(ordOf(preceding), ordOf(following))
        const hi = Math.max(ordOf(preceding), ordOf(following))
        const mid = (lo + hi) / 2
        const between = availableOctaves.filter((o) => ord(o) >= lo && ord(o) <= hi)
        const pool = between.length > 0 ? between : availableOctaves
        // Closest to the midpoint; ascending scan + strict '<' keeps the lower octave on ties.
        return pool.reduce((best, o) => (Math.abs(ord(o) - mid) < Math.abs(ord(best) - mid) ? o : best), pool[0])
    }

    const neighbour = preceding ?? following
    if (!neighbour) return null
    const target = ordOf(neighbour)
    return availableOctaves.reduce(
        (best, o) => (Math.abs(ord(o) - target) < Math.abs(ord(best) - target) ? o : best),
        availableOctaves[0]
    )
}

/**
 * The octave character (',' / '' / '<') to append to a freshly-typed bare melodic `pitch`, or null to
 * leave it unchanged. Self-guards: returns null for non-sequence tones, an empty stave, instruments
 * with no melodic range or only one octave. `cursorIndex` is the insertion point; `overwrite` means the
 * typed note replaces the symbol currently at the cursor (so it is not counted as the following note).
 */
export function autoOctaveChar(
    pitch: string,
    positions: Position[],
    symbols: NoteObject[],
    cursorIndex: number,
    overwrite: boolean
): string | null {
    if (pitchRank(pitch) < 0) return null
    if (symbols.length === 0) return null
    if (groupOctaves(positions).size <= 1) return null
    const { preceding, following } = neighbourNotes(symbols, cursorIndex, overwrite ? cursorIndex + 1 : cursorIndex)
    const octave = chooseOctave({
        pitch: pitch as AutoOctavePitch,
        availableOctaves: availableOctaves(positions, pitch),
        preceding,
        following
    })
    if (octave === null) return null
    return octave === -1 ? ',' : octave === 1 ? '<' : ''
}
