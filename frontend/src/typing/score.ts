import type { NoteObject, Position } from '@tabuhstudio/shared'
import type { MutingType, NoteSymbol, StrokeLocation, ToneType, UUID } from '@tabuhstudio/shared/types/basetypes'
import type { Orchestra } from '@tabuhstudio/shared/types/position'
import type { CastingInstruction } from '../componentlogic/castingRulesManager'
import type { BeatSliceInfo, ExecutionItem } from './execution'

export type Note = {
    tone: ToneType // corresponds with a specific key, chime, gong or (in case of a kendang) stroke type.
    octave: number | null // 0, 1 or 2: relative to the instrument. Scale always start with DING.
    stroke: StrokeLocation | null // Striking location or method in case multiple ways exist to strike a key, chime or gong.
    muting: MutingType // whether and how the key, chime or gong is muted (OPEN, ABBREVIATED or MUTED)
}

// 'JSON': standard score format (loaded from server/database)
// 'JSON-file': standard score format loaded from a local file chosen by the user
// 'Laras'or 'Notation': text versions that can be imported. Each format needs its own parser.
export type ScoreFormat = 'JSON' | 'JSON-file' | 'Laras' | 'Notation'
// 'on': kempli will be added during playback. 'notation': system contains a kempli staff.
// See https://stackoverflow.com/questions/54607961/how-to-define-a-type-based-on-values-of-an-array
export const kempliStates = ['on', 'off', 'notation']
export type KempliState = (typeof kempliStates)[number]
// if state is 'on', frequency must be given.
export interface KempliSetting {
    state: KempliState
    frequency?: number
    beatAtEnd?: boolean
}

// Notation of one instrument position within a System (flat, not subdivided into measures)
// 'notation' and 'notation_' are kept for backward compatibility until the entire codebase has been
// refactored to use the NoteObject class exclusively.
export interface Staff {
    notation: NoteSymbol[]
    notation_?: NoteSymbol[] // cache used to keep user edits that have not been saved yet. Enables to revert changes.
    objNotation: NoteObject[]
    objNotation_?: NoteObject[]
}

export type Staffs = Partial<Record<Position, Staff>>

// Canonical "compact" notation group — the source of truth for the dual editor.
// Like a Staff, `notation` is a single FLAT list of position-independent compact
// symbols (may contain shorthand such as norot). It is built by padding each measure
// with spaces up to the per-beat column width (`System.beatColWidths`) and
// concatenating, so the compact columns line up 1:1 with the expanded notation.
// The expanded per-position `staffs` are DERIVED from a system's groups via
// expandSystem() (see componentlogic/expandNotation.ts).
export interface GroupedNotation {
    id: string
    positions: Position[] // 1..n; a single-position group is a "solo" line
    notation: NoteSymbol[] // flat, space-padded compact symbols (measures concatenated)
}
// A remark / annotation attached to a system (gongan). Two uses: temporary editing aids
// (e.g. a video timestamp while transcribing) and instructive notes for the reader.
// `label` is a single fixed category (no free labels). `personal` is a FRONT-END-ONLY
// visibility/edit restriction (owner + admins) to avoid cluttering the view for others — it
// is NOT a confidentiality control (the data is still delivered to every viewer).
export type RemarkLabel = 'timestamp' | 'part'

export interface Remark {
    id: string // stable uuid (edit / remove / copy)
    text: string // remark body; multiline allowed. For a 'timestamp' label this holds an h:mm:ss value.
    label?: RemarkLabel // at most one label
    personal?: boolean // owner/admin-only visibility & edit (front-end declutter, not security)
    includeInPdf?: boolean // render in the PDF export
    pdfPlacement?: 'above' | 'below' // PDF: which side of the system (default 'below')
    pdfOrder?: 'first' | 'last' // PDF: position among that side's annotations (default 'last')
    createdAt?: string // optional metadata
}

// Subdivision of a score, typically spans one gongan

export type System = {
    uuid: UUID // unique uuid, never changes
    id: number // system id as shown to user, starts with 1, can change when data items are  added / deleted
    index: number // row index, starts with 0, can change when data items are added / deleted
    line?: number // in case the score was parsed from a text file, the first line of the system
    groups: GroupedNotation[] // CANONICAL compact notation (source of truth for the dual editor).
    staffs: Partial<Record<Position, Staff>> // Derived (cache) flat notation for each position.
    beatSlices: BeatSliceInfo[]
    castingInstructions?: CastingInstruction[] // system-wide casting context (e.g. AUTOKEMPYUNG=off) used to re-derive staffs.
    kempli: KempliSetting
    label?: string
    execution?: ExecutionItem[]
    remarks?: Remark[] // user annotations (editing aids / reader instructions)
    copyFrom?: string // Label of the system of which the current system is a copy
    copyFromUuid?: string // UUID of the system of which the current system is a copy
}

export type Score = {
    uuid: UUID
    title: string
    composer: string
    instrumenttype: Orchestra
    parts?: Record<string, UUID[]> // deprecated
    positions: Position[]
    systems: System[]
    // Email of the score's owner, threaded in from the DB record on load (see useScoreReader).
    // Used front-end to decide who may see/edit `personal` remarks. Absent for new/file scores,
    // which are treated as owned by the current user.
    ownerEmail?: string
}

// Return type for the validation of a Score object
export interface ValidationResult {
    isValid: boolean
    hasCycle: boolean
    message: string
}

// How a system copy is scoped (see the system hamburger menu / updateScoreFromItemAction).
export type CopyMode = 'entire' | 'staffs'

export type ItemPosition = 'above' | 'below'

// Structured payload for the new / copy / move system actions, passed as the `value`
// argument of executeItemAction / updateScoreFromItemAction.
export interface SystemActionValue {
    /** Placement relative to the reference system (new/copy = current; move = target). */
    position?: ItemPosition
    /** Source system to copy from (copy). */
    sourceUuid?: UUID
    /** Target system to move next to (move). */
    targetUuid?: UUID
    /** What to copy (copy). */
    mode?: CopyMode
    /** Copy: positions whose group notation should be cleared (deselected in the copy dialog). */
    omitPositions?: Position[]
    /** Copy: whether to carry the source system's remarks (personal remarks are never copied). */
    copyRemarks?: boolean
}
