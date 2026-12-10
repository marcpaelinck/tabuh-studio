import type { Position } from '@tabuhstudio/shared'
import type { UUID } from '@tabuhstudio/shared/types/basetypes'
import type { Option } from 'rsuite'

// APPEARANCE

export type Appearance = 'full' | 'playerOnly'

// MENUS

type MenuName = string

export type ScoreInfo = {
    title: string
    uuid: UUID
    instrumentgroup: string
    file?: string
    notationversion: string
    pdf?: string
    /** Ids of the music groups whose repertoire includes this score (empty from file source). */
    groups: number[]
    /** Email of the score's owner (from the database; absent for file-sourced scores). */
    ownerEmail?: string
    ownerName?: string
}

export interface ScoreMenuOption {
    value: ScoreInfo
    label: string
}

export type menuValueType = string | number | null | (Position | number | null)[] | ScoreInfo | undefined

export type MenuInfo = { disabled: Record<MenuName, boolean> }

export type MenuItemInfo<T> = { key: string | number | null; displayValue: string; value: T }

export type MenuCollectionInfo = Record<MenuName, MenuInfo>

// Extension of React Suite Option used for SelectPicker elements.
// This interface allows to link an additional object to an option.
// The Option's value attribute only accepts string and numbers.
export interface ExtendedOption<U> extends Option<string> {
    value: string
    objValue: U
}
