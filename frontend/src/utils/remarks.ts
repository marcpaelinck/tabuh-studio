// Helpers for per-system remarks (see typing/score.ts `Remark`).
// Covers: the fixed label set, the owner/admin visibility rule for `personal` remarks,
// a display formatter (used by the button tooltip and the PDF), and timestamp validation.

import type { Remark, RemarkLabel, Score } from '../typing/score'

/** The fixed set of remark labels offered in the editor (no free labels). Each has a monochrome
 *  (text-style) unicode icon shown in place of the name in the button tooltip / remark list. */
export const REMARK_LABELS: { value: RemarkLabel; label: string; icon: string }[] = [
    { value: 'timestamp', label: 'timestamp', icon: '⧗' }, // U+29D7 black hourglass
    { value: 'part', label: 'part', icon: '§' } // U+2314 sector (pie segment)
]

/** The icon for a label (empty string if unknown). */
export function labelIcon(label: RemarkLabel): string {
    return REMARK_LABELS.find((l) => l.value === label)?.icon ?? ''
}

export const WARNING_PERSONAL = 'Do not include confidential information.'

/**
 * Whether the current user may see and edit `personal` remarks of this score.
 * Front-end declutter rule only (not security): the owner and any admin qualify. A score with
 * no `ownerEmail` (newly created, or loaded from a file) is treated as owned by the current user.
 */
export function canSeePersonalRemarks(
    score: Score | undefined,
    userEmail: string | undefined,
    isAdmin: boolean
): boolean {
    if (isAdmin) return true
    const owner = score?.ownerEmail
    return !owner || owner === userEmail
}

/** Remarks visible to the current user: all non-personal ones, plus personal ones when allowed. */
export function visibleRemarks(remarks: Remark[] | undefined, canSeePersonal: boolean): Remark[] {
    if (!remarks) return []
    return canSeePersonal ? remarks : remarks.filter((r) => !r.personal)
}

/** One-line display of a remark for the tooltip / remark list, e.g. `⧗ 1:02:03` or `pengawak`.
 *  The label is shown as its monochrome icon (not its name). The PDF uses the label name instead. */
export function formatRemark(r: Remark): string {
    const body = r.text?.trim() ?? ''
    return r.label ? `${labelIcon(r.label)} ${body}` : body
}

/**
 * Accepts `h:mm:ss`, `mm:ss` or `m:ss` (minutes/seconds 00–59). Empty is allowed (treated as
 * "not yet filled") so the user can create the remark before typing the time.
 */
export function isValidTimestamp(value: string | undefined): boolean {
    const v = (value ?? '').trim()
    if (v === '') return true
    return /^(?:\d{1,3}:)?[0-5]?\d:[0-5]\d$/.test(v)
}
