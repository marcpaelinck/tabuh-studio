import type { Position } from '@tabuhstudio/shared'
import { positionConfigs } from '@tabuhstudio/shared/config/position'
import { createContext, useContext, useMemo, type Dispatch, type ReactNode, type SyntheticEvent } from 'react'
import { CheckPicker, Form, InputPicker, Toggle } from 'rsuite'
import type { InputOption } from 'rsuite/esm/InputPicker/hooks/useData'
import { dynamicValues } from '../../config/config'
import type {
    DynamicsItem,
    DynamicsValue,
    ExecutionItem,
    ExecutionItemType,
    GotoItem,
    KempliItem,
    KempliValue,
    LoopItem,
    SequenceItem,
    SuppressItem,
    TempoItem,
    WaitItem
} from '../../typing/execution'
import SequenceEditor from './SequenceEditor'

// ===========================================================================
// The execution-item form is driven by a per-type DESCRIPTOR REGISTRY.
//
// Everything type-specific lives in one descriptor object per item type:
//   - label         the option shown in the "add item" type picker
//   - createDefault a fresh draft item of that type
//   - toForm        item  -> flat form values (deserialize)
//   - fromForm      form  -> item            (serialize)
//   - Fields        the subform JSX for that type
//   - hasIterations whether the item supports the per-iteration condition
//
// Adding a new execution-item type = add one descriptor here (+ a tooltip case
// in utils/executionItems.ts). The validation schema (`formModel`) is the only
// other place that lists fields; add any new type-specific fields there.
// ===========================================================================

export type FlowConditionType = 'pass' | 'nthpass' | 'iteration'

// Flat form value: a superset of every type's editable fields. Each descriptor
// reads/writes only the fields relevant to its type, so the rest of the form
// machinery never needs to know which fields belong to which type.
export interface FormValueType {
    type: ExecutionItemType | ''
    // goto
    targetuuid?: string
    // loop
    count?: number
    // wait
    seconds?: number
    // tempo
    fromBPM?: number
    toBPM?: number
    // dynamics
    fromDynamics?: DynamicsValue
    toDynamics?: DynamicsValue
    dynamicsPositions?: Position[]
    // tempo + dynamics
    isGradual?: boolean
    fromBeat?: number
    toBeat?: number
    // sequence
    sequenceUuids?: string[]
    // suppress
    suppressPositions?: Position[]
    suppressBeats?: number[]
    // kempli
    kempliValue?: KempliValue
    kempliBeats?: number[]
    // conditions (shared)
    conditions: FlowConditionType[]
    passes?: number[]
    iterations?: number[]
}

// A draft is a list item that may still be incomplete while the user fills the
// form (and, for a freshly added item, has no `type` yet). The index signature
// keeps it decoupled from the discriminated `ExecutionItem` union, so adding any
// type's fields here does not run into cross-type property conflicts.
export interface ExecutionItemDraft {
    type?: ExecutionItemType
    seqId: number
    tooltip: string
    tooltipshort: string
    [field: string]: any
}

interface FromFormContext {
    uuidToName: Record<string, string>
}

// ---------------------------------------------------------------------------
// Validation schema
// ---------------------------------------------------------------------------

// Plain, pure validation (replaces the rsuite SchemaModel, which was unusable here: its
// `.isRequired()` fields re-report an error on *any* form change — passing `true` for an empty
// value and running the rule twice, the second time with undefined args — so filled fields showed
// "required" and errors flared across the whole form). `validateItem` returns a map of
// fieldName → error message for the invalid fields of the item's current type; an empty map means
// the item is valid. Error tooltips are shown via each Form.Control's own `errorMessage` prop (no
// model needed), driven by this map through `ErrorsContext`.

const isBlank = (v: any) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)

type NumberRule = { required?: boolean; integer?: boolean; min?: number }
function checkNumber(
    errors: Record<string, string>,
    value: FormValueType,
    name: string,
    label: string,
    rule: NumberRule
) {
    const raw = (value as any)[name]
    if (isBlank(raw)) {
        if (rule.required) errors[name] = `${label} is required`
        return
    }
    const n = Number(raw)
    if (Number.isNaN(n)) {
        errors[name] = `${label} must be a number`
        return
    }
    if (rule.integer && !Number.isInteger(n)) {
        errors[name] = `${label} must be an integer`
        return
    }
    if (rule.min != undefined && n < rule.min) errors[name] = `${label} must be greater than or equal to ${rule.min}`
}
function checkRequired(errors: Record<string, string>, value: FormValueType, name: string, label: string) {
    if (isBlank((value as any)[name])) errors[name] = `${label} is required`
}

export function validateItem(value: FormValueType): Record<string, string> {
    const e: Record<string, string> = {}
    switch (value.type) {
        case 'goto':
            checkRequired(e, value, 'targetuuid', 'Target system')
            break
        case 'loop':
            checkNumber(e, value, 'count', 'count', { required: true, integer: true })
            break
        case 'wait':
            checkNumber(e, value, 'seconds', 'seconds', { required: true })
            break
        case 'tempo':
            checkNumber(e, value, 'fromBPM', 'fromBPM', { integer: true, min: 1 })
            checkNumber(e, value, 'toBPM', 'toBPM', { required: true, integer: true, min: 1 })
            checkNumber(e, value, 'fromBeat', 'fromBeat', { required: true, integer: true, min: 1 })
            if (value.isGradual) {
                checkNumber(e, value, 'toBeat', 'toBeat', { required: true, integer: true, min: 1 })
                if (!e.toBeat && value.fromBeat && value.toBeat && value.toBeat < value.fromBeat)
                    e.toBeat = 'should be larger than from-beat'
            }
            break
        case 'dynamics':
            checkRequired(e, value, 'toDynamics', 'Dynamics')
            checkNumber(e, value, 'fromBeat', 'fromBeat', { required: true, integer: true, min: 1 })
            if (value.isGradual) checkNumber(e, value, 'toBeat', 'toBeat', { required: true, integer: true, min: 1 })
            break
        case 'sequence':
            if (isBlank(value.sequenceUuids)) e.sequenceUuids = 'Select at least one system'
            break
        case 'kempli':
            if (isBlank(value.kempliValue)) e.kempliValue = 'kempliValue is required'
            else if (!['double', 'off'].includes(value.kempliValue as any)) e.kempliValue = 'Invalid value'
            break
        case 'suppress':
            break
    }
    // Shared condition fields.
    if (value.conditions?.some((c) => c === 'pass' || c === 'nthpass') && isBlank(value.passes))
        e.passes = 'Select at least one value'
    if (value.conditions?.includes('iteration') && isBlank(value.iterations)) e.iterations = 'Select at least one value'
    return e
}

export const EXECUTION_TYPES: ExecutionItemType[] = [
    'goto',
    'loop',
    'wait',
    'tempo',
    'dynamics',
    'sequence',
    'suppress',
    'kempli'
]

// True when the item has a type and no field reports an error.
export function isFormValid(value: FormValueType): boolean {
    if (isBlank(value.type)) return false
    return Object.keys(validateItem(value)).length === 0
}

// Empty form used to fill in missing keys before a validity check.
const emptyForm = {
    type: '',
    targetuuid: undefined,
    count: undefined,
    seconds: undefined,
    fromBPM: undefined,
    toBPM: undefined,
    fromDynamics: undefined,
    toDynamics: undefined,
    dynamicsPositions: undefined,
    fromBeat: undefined,
    toBeat: undefined,
    isGradual: undefined,
    sequenceUuids: undefined,
    suppressPositions: undefined,
    suppressBeats: undefined,
    kempliValue: undefined,
    kempliBeats: undefined,
    conditions: undefined,
    passes: undefined,
    iterations: undefined
}

// ---------------------------------------------------------------------------
// Required-field marking
//
// Requirements are conditional, so there is no static "required" flag: a field is required *right
// now* iff blanking it makes `validateItem` report an error for it (an optional field like `fromBPM`
// only errors on a bad value, never when blank). The set is provided through context so each field
// label can render a red asterisk without prop-drilling.
// ---------------------------------------------------------------------------

const EDITABLE_FIELD_NAMES = Object.keys(emptyForm).filter((name) => name !== 'type')

function requiredFieldNames(value: FormValueType): Set<string> {
    const base = { ...emptyForm, ...value }
    const required = new Set<string>()
    for (const name of EDITABLE_FIELD_NAMES) {
        const probe = { ...base, [name]: undefined } as FormValueType
        // Don't add isGradual: this value is set with a toggle which will always yield a value.
        if (name != 'isGradual' && validateItem(probe)[name]) required.add(name)
    }
    return required
}

// Error messages (fieldName → message) for the currently-selected item, surfaced on Confirm /
// list navigation. Provided through context so each Form.Control can pass its own `errorMessage`.
const ErrorsContext = createContext<Record<string, string>>({})

const RequiredFieldsContext = createContext<Set<string>>(new Set())

// A Form.Label that appends a red asterisk when the field is currently required.
function FieldLabel({ name, label, className }: { name: string; label?: string; className?: string }) {
    const required = useContext(RequiredFieldsContext).has(name)
    return (
        <Form.Label className={className}>
            {label}
            {required && <span className="text-red-500"> *</span>}
        </Form.Label>
    )
}

// ---------------------------------------------------------------------------
// Generic field components (reused by the per-type Fields)
// ---------------------------------------------------------------------------

interface FieldsProps {
    formValue: FormValueType
    selectedElement: number | undefined
    sysOptions: InputOption<string>[]
    positionOptions: InputOption<string>[]
    loop: number | undefined
    // Update form fields for custom widgets that aren't rsuite Form.Controls.
    onPatch: (patch: Partial<FormValueType>) => void
}

interface PickerFieldProps {
    label?: string
    name: string
    data: any
    placeholder?: string
    disabled: boolean
    accepter?: any
    countable?: boolean
    cleanable?: boolean
    searchable?: boolean
}
const PickerField = ({
    label,
    name,
    data,
    placeholder,
    disabled,
    accepter,
    countable,
    cleanable,
    searchable
}: PickerFieldProps) => {
    const errorMessage = useContext(ErrorsContext)[name]
    return (
        <Form.Group className="items-start h-8" controlId={name}>
            <FieldLabel name={name} label={label} className="w-40 h-2 pt-[0.5rem]" />
            <Form.Control
                name={name}
                accepter={accepter || InputPicker}
                data={data}
                placeholder={placeholder}
                disabled={disabled}
                block
                cleanable={cleanable ?? false}
                searchable={searchable ?? false}
                countable={countable}
                className="w-60"
                errorMessage={errorMessage}
            />
        </Form.Group>
    )
}

interface InputFieldProps {
    label?: string
    name: string
    placeholder?: string
    disabled: boolean
}
const InputField = ({ label, name, placeholder, disabled }: InputFieldProps) => {
    const errorMessage = useContext(ErrorsContext)[name]
    return (
        <Form.Group className="items-start h-8" controlId={name}>
            <FieldLabel name={name} label={label} className="w-40 h-2 pt-[0.5rem]" />
            <Form.Control
                name={name}
                placeholder={placeholder}
                disabled={disabled}
                className="w-60"
                errorMessage={errorMessage}
            />
        </Form.Group>
    )
}

const ToggleField = ({ label, name, disabled }: { label?: string; name: string; disabled: boolean }) => (
    <Form.Group className="items-start h-8" controlId={name}>
        <FieldLabel name={name} label={label} className="w-40 h-2 pt-[0.5rem]" />
        <Form.Control accepter={Toggle} name={name} disabled={disabled} className="w-60" />
    </Form.Group>
)

interface RangeFieldProps {
    labels: string[]
    names: string[]
    placeholders: string[]
    disabled: boolean
    data?: any
    accepter?: any
    block?: boolean
    cleanable?: boolean
    searchable?: boolean
}
const RangeField = ({
    labels,
    names,
    placeholders,
    disabled,
    data,
    accepter,
    block,
    cleanable,
    searchable
}: RangeFieldProps) => {
    const errors = useContext(ErrorsContext)
    return (
        <Form.Stack layout="inline">
            <Form.Group className="items-start h-8" controlId={names[0]}>
                <FieldLabel name={names[0]} label={labels[0]} className="w-40 h-2 pt-[0.5rem]" />
                <Form.Control
                    name={names[0]}
                    disabled={disabled}
                    className="w-24"
                    placeholder={placeholders[0]}
                    data={data}
                    accepter={accepter}
                    block={block}
                    cleanable={cleanable}
                    searchable={searchable}
                    errorMessage={errors[names[0]]}
                />
            </Form.Group>
            <Form.Group className="items-start h-8" controlId={names[1]}>
                <FieldLabel name={names[1]} label={labels[1]} className="w-5 h-2 pt-[0.5rem]" />
                <Form.Control
                    name={names[1]}
                    disabled={disabled}
                    className="w-24"
                    placeholder={placeholders[1]}
                    data={data}
                    accepter={accepter}
                    block={block}
                    cleanable={cleanable}
                    searchable={searchable}
                    errorMessage={errors[names[1]]}
                />
            </Form.Group>
        </Form.Stack>
    )
}

// A 1..n multi-select used for beat / pass / iteration numbers.
const numberOptions = (max: number) =>
    new Array(max).fill(null).map((_v, idx) => ({ label: `${idx + 1}`, value: idx + 1 }))

// ---------------------------------------------------------------------------
// Descriptor registry
// ---------------------------------------------------------------------------

export interface ItemDescriptor {
    type: ExecutionItemType
    label: string
    hasIterations: boolean
    createDefault: () => ExecutionItemDraft
    toForm: (item: ExecutionItem) => Partial<FormValueType>
    fromForm: (form: FormValueType, base: ExecutionItem, ctx: FromFormContext) => ExecutionItem
    Fields: (props: FieldsProps) => ReactNode
}

const draftBase = (type: ExecutionItemType): ExecutionItemDraft => ({ type, seqId: 0, tooltip: type, tooltipshort: '' })

// Recomputes the iterations field from the condition selection (types that
// support iterations only).
function iterationsFromForm(form: FormValueType): number[] | undefined {
    return form.conditions?.includes('iteration') ? form.iterations || [] : undefined
}

export const executionItemRegistry: Record<ExecutionItemType, ItemDescriptor> = {
    goto: {
        type: 'goto',
        label: 'go to',
        hasIterations: false,
        createDefault: () => ({ ...draftBase('goto'), targetuuid: '', targetname: '' }),
        toForm: (item) => ({ targetuuid: (item as GotoItem).targetuuid || '' }),
        fromForm: (form, base, ctx): GotoItem => ({
            ...(base as GotoItem),
            type: 'goto',
            targetuuid: form.targetuuid || '',
            targetname: form.targetuuid ? ctx.uuidToName[form.targetuuid] : ''
        }),
        Fields: ({ sysOptions, selectedElement }) => (
            <PickerField
                name="targetuuid"
                data={sysOptions}
                placeholder="System to go to"
                disabled={selectedElement == undefined}
            />
        )
    },

    loop: {
        type: 'loop',
        label: 'loop',
        hasIterations: false,
        createDefault: () => ({ ...draftBase('loop'), count: undefined }),
        toForm: (item) => ({ count: (item as LoopItem).count }),
        fromForm: (form, base): LoopItem => ({
            ...(base as LoopItem),
            type: 'loop',
            count: form.count != undefined ? Number(form.count) : (base as LoopItem).count
        }),
        Fields: ({ selectedElement }) => (
            <InputField
                label="Loop count"
                name="count"
                placeholder="Iterations"
                disabled={selectedElement == undefined}
            />
        )
    },

    wait: {
        type: 'wait',
        label: 'wait',
        hasIterations: false,
        createDefault: () => ({ ...draftBase('wait'), seconds: 0 }),
        toForm: (item) => ({ seconds: (item as WaitItem).seconds }),
        fromForm: (form, base): WaitItem => ({
            ...(base as WaitItem),
            type: 'wait',
            seconds: form.seconds != undefined ? Number(form.seconds) : 0
        }),
        Fields: ({ selectedElement }) => (
            <InputField label="Seconds" name="seconds" placeholder="Seconds" disabled={selectedElement == undefined} />
        )
    },

    tempo: {
        type: 'tempo',
        label: 'tempo',
        hasIterations: true,
        createDefault: () => ({ ...draftBase('tempo'), isGradual: false, fromBeat: 1 }),
        toForm: (item) => {
            const t = item as TempoItem
            return {
                fromBPM: t.fromValue,
                toBPM: t.value,
                isGradual: t.isGradual,
                fromBeat: t.fromBeat,
                toBeat: t.toBeat
            }
        },
        fromForm: (form, base): TempoItem => {
            // A cleared BPM field arrives as '' (or null) → treat as undefined, not Number('') === 0.
            // Both values must be ≥ 1 BPM: a 0 BPM makes note durations infinite and freezes playback.
            const toBpm = (v: unknown): number | undefined => {
                if (v === undefined || v === null || v === '') return undefined
                const n = Number(v)
                return Number.isFinite(n) ? Math.max(1, n) : undefined
            }
            return {
                ...(base as TempoItem),
                type: 'tempo',
                isGradual: form.isGradual || false,
                fromBeat: form.fromBeat || 1,
                toBeat: form.toBeat,
                // fromValue only applies to a gradual item; undefined means "start from the current tempo".
                fromValue: form.isGradual ? toBpm(form.fromBPM) : undefined,
                value: toBpm(form.toBPM) ?? 1,
                iterations: iterationsFromForm(form)
            }
        },
        Fields: ({ formValue, selectedElement }) => {
            const disabled = selectedElement == undefined
            return (
                <>
                    <ToggleField label="Gradual" name="isGradual" disabled={disabled} />
                    {!formValue.isGradual ? (
                        <>
                            <InputField label="BPM" name="toBPM" placeholder="BPM value" disabled={disabled} />
                            <InputField
                                label="Starting from beat"
                                name="fromBeat"
                                placeholder="Beat number"
                                disabled={disabled}
                            />
                        </>
                    ) : (
                        <>
                            <RangeField
                                labels={['BPM: from', 'to']}
                                names={['fromBPM', 'toBPM']}
                                placeholders={['Current', '']}
                                disabled={disabled}
                            />
                            <RangeField
                                labels={['From beat', 'to']}
                                names={['fromBeat', 'toBeat']}
                                placeholders={['', '']}
                                disabled={disabled}
                            />
                        </>
                    )}
                </>
            )
        }
    },

    dynamics: {
        type: 'dynamics',
        label: 'dynamics',
        hasIterations: true,
        createDefault: () => ({ ...draftBase('dynamics'), isGradual: false, fromBeat: 1, positions: [] }),
        toForm: (item) => {
            const d = item as DynamicsItem
            return {
                fromDynamics: d.fromDynamics,
                toDynamics: d.dynamics,
                isGradual: d.isGradual,
                fromBeat: d.fromBeat,
                toBeat: d.toBeat,
                dynamicsPositions: d.positions
            }
        },
        fromForm: (form, base): DynamicsItem => {
            const prev = base as DynamicsItem
            const dynamics = (form.toDynamics ?? prev.dynamics) as DynamicsValue
            return {
                ...prev,
                type: 'dynamics',
                isGradual: form.isGradual || false,
                fromBeat: form.fromBeat || 1,
                toBeat: form.toBeat,
                fromDynamics: form.fromDynamics,
                dynamics,
                // `value` / `fromValue` are no longer stored — they are derived at playback from the
                // dynamics strings (executionManager). Clear any legacy numbers carried over from
                // `prev` so they are not re-persisted.
                value: undefined,
                fromValue: undefined,
                positions: form.dynamicsPositions ?? prev.positions ?? [],
                iterations: iterationsFromForm(form)
            }
        },
        Fields: ({ formValue, selectedElement, positionOptions }) => {
            const disabled = selectedElement == undefined
            const dynData = dynamicValues.map((dyn) => ({ label: dyn, value: dyn }))
            return (
                <>
                    <PickerField
                        label="Positions"
                        name="dynamicsPositions"
                        accepter={CheckPicker}
                        data={positionOptions}
                        placeholder="All positions"
                        countable={false}
                        cleanable
                        disabled={disabled}
                    />
                    <ToggleField label="Gradual" name="isGradual" disabled={disabled} />
                    {!formValue.isGradual ? (
                        <>
                            <PickerField
                                label="Dynamics"
                                name="toDynamics"
                                data={dynData}
                                placeholder="Select..."
                                disabled={disabled}
                            />
                            <InputField
                                label="Starting from beat"
                                name="fromBeat"
                                placeholder="Beat number"
                                disabled={disabled}
                            />
                        </>
                    ) : (
                        <>
                            <RangeField
                                labels={['Dynamics: from', 'to']}
                                names={['fromDynamics', 'toDynamics']}
                                placeholders={['Current', '']}
                                data={dynData}
                                accepter={InputPicker}
                                block
                                cleanable
                                searchable={false}
                                disabled={disabled}
                            />
                            <RangeField
                                labels={['From beat', 'to']}
                                names={['fromBeat', 'toBeat']}
                                placeholders={['1', '']}
                                disabled={disabled}
                            />
                        </>
                    )}
                </>
            )
        }
    },

    sequence: {
        type: 'sequence',
        label: 'sequence',
        hasIterations: false,
        createDefault: () => ({ ...draftBase('sequence'), labels: [], uuids: [] }),
        toForm: (item) => ({ sequenceUuids: (item as SequenceItem).uuids }),
        fromForm: (form, base, ctx): SequenceItem => {
            const uuids = form.sequenceUuids || []
            return {
                ...(base as SequenceItem),
                type: 'sequence',
                uuids,
                labels: uuids.map((u) => ctx.uuidToName[u] ?? u)
            }
        },
        Fields: ({ sysOptions, selectedElement, formValue, onPatch }) => (
            <SequenceEditor
                options={sysOptions}
                value={formValue.sequenceUuids || []}
                onChange={(uuids) => onPatch({ sequenceUuids: uuids })}
                disabled={selectedElement == undefined}
            />
        )
    },

    suppress: {
        type: 'suppress',
        label: 'suppress',
        hasIterations: true,
        createDefault: () => ({ ...draftBase('suppress') }),
        toForm: (item) => ({
            suppressPositions: (item as SuppressItem).positions,
            suppressBeats: (item as SuppressItem).beats
        }),
        fromForm: (form, base): SuppressItem => ({
            ...(base as SuppressItem),
            type: 'suppress',
            positions: form.suppressPositions && form.suppressPositions.length > 0 ? form.suppressPositions : undefined,
            beats: form.suppressBeats && form.suppressBeats.length > 0 ? form.suppressBeats : undefined,
            iterations: iterationsFromForm(form)
        }),
        Fields: ({ positionOptions, selectedElement }) => {
            const disabled = selectedElement == undefined
            return (
                <>
                    <PickerField
                        label="Positions"
                        name="suppressPositions"
                        accepter={CheckPicker}
                        data={positionOptions}
                        placeholder="All positions"
                        countable={false}
                        cleanable
                        disabled={disabled}
                    />
                    <PickerField
                        label="On beats"
                        name="suppressBeats"
                        accepter={CheckPicker}
                        data={numberOptions(16)}
                        placeholder="All beats"
                        countable={false}
                        cleanable
                        disabled={disabled}
                    />
                </>
            )
        }
    },

    kempli: {
        type: 'kempli',
        label: 'kempli',
        hasIterations: true,
        createDefault: () => ({ ...draftBase('kempli'), value: 'off' }),
        toForm: (item) => ({ kempliValue: (item as KempliItem).value, kempliBeats: (item as KempliItem).beats }),
        fromForm: (form, base): KempliItem => ({
            ...(base as KempliItem),
            type: 'kempli',
            value: (form.kempliValue ?? (base as KempliItem).value ?? 'off') as KempliValue,
            beats: form.kempliBeats && form.kempliBeats.length > 0 ? form.kempliBeats : undefined,
            iterations: iterationsFromForm(form)
        }),
        Fields: ({ selectedElement }) => {
            const disabled = selectedElement == undefined
            return (
                <>
                    <PickerField
                        label="Kempli"
                        name="kempliValue"
                        data={[
                            { label: 'double', value: 'double' },
                            { label: 'off', value: 'off' }
                        ]}
                        placeholder="Select..."
                        disabled={disabled}
                    />
                    <PickerField
                        label="On beats"
                        name="kempliBeats"
                        accepter={CheckPicker}
                        data={numberOptions(16)}
                        placeholder="All beats"
                        countable={false}
                        cleanable
                        disabled={disabled}
                    />
                </>
            )
        }
    }
}

export const executionTypeOptions: { label: string; value: ExecutionItemType }[] = EXECUTION_TYPES.map((type) => ({
    label: executionItemRegistry[type].label,
    value: type
}))

/** Position options for a system, derived from the staffs it contains. */
export function positionOptionsForSystem(
    staffs: Partial<Record<Position, unknown>>,
    orchestraPosititions: Position[],
    beatPosition: Position
): InputOption<string>[] {
    return orchestraPosititions
        .filter((p) => p in staffs && p !== beatPosition)
        .map((p) => ({ label: positionConfigs[p as Position].name, value: p }))
}

// ---------------------------------------------------------------------------
// Shared condition subform (passes / nth-pass / iterations)
// ---------------------------------------------------------------------------

interface ConditionFormProps extends FieldsProps {
    type: ExecutionItemType
    hasIterations: boolean
}
const ConditionForm = ({ type, hasIterations, formValue, loop, selectedElement }: ConditionFormProps) => {
    const disabled = selectedElement == undefined
    const afterOn = ['goto', 'wait', 'sequence'].includes(type) ? 'after' : 'on'
    const options = [
        { group: 'passes', label: `${afterOn} pass(es) nr ... `, value: 'pass' },
        { group: 'passes', label: `${afterOn} every ...th pass`, value: 'nthpass' }
    ]
    if (hasIterations && loop)
        options.push({ group: 'loop', label: `${afterOn} iteration(s) nr ... `, value: 'iteration' })

    return (
        <>
            <PickerField
                label="Condition"
                name="conditions"
                accepter={CheckPicker}
                data={options}
                placeholder="None"
                countable={false}
                disabled={disabled}
            />
            {formValue?.conditions?.some((value) => ['pass', 'nthpass'].includes(value)) && (
                <PickerField
                    label="Passes"
                    name="passes"
                    accepter={CheckPicker}
                    data={numberOptions(20)}
                    countable={false}
                    disabled={disabled}
                />
            )}
            {formValue?.conditions?.includes('iteration') && (
                <PickerField
                    label="Iterations"
                    name="iterations"
                    accepter={CheckPicker}
                    data={numberOptions(loop || 0)}
                    countable={false}
                    disabled={disabled}
                />
            )}
        </>
    )
}

// ---------------------------------------------------------------------------
// The generic execution-item form
// ---------------------------------------------------------------------------

interface ExecutionItemFormProps extends Omit<FieldsProps, 'onPatch'> {
    type: ExecutionItemType | undefined
    setDirty: Dispatch<boolean>
    setFormValue: Dispatch<FormValueType>
    // Field errors to display (fieldName → message); computed by the parent on Confirm / navigation.
    errors: Record<string, string>
}

export default function ExecutionItemForm({
    type,
    selectedElement,
    formValue,
    sysOptions,
    positionOptions,
    setDirty,
    setFormValue,
    loop,
    errors
}: ExecutionItemFormProps) {
    function setValueChanged(value: Record<string, any>, _event: SyntheticEvent<Element, Event> | undefined) {
        const newValue = value as FormValueType
        setFormValue(newValue)
        if (isFormValid(newValue)) setDirty(true)
    }

    // Lets custom widgets (e.g. the sequence editor) update the form value the
    // same way an rsuite Form.Control change would.
    const onPatch = (patch: Partial<FormValueType>) => setValueChanged({ ...formValue, ...patch }, undefined)

    // Which fields are currently required (given the rest of the form).
    const requiredFields = useMemo(() => requiredFieldNames(formValue), [formValue])

    if (!type) return null
    const descriptor = executionItemRegistry[type]
    const fieldsProps: FieldsProps = { formValue, selectedElement, sysOptions, positionOptions, loop, onPatch }

    return (
        <RequiredFieldsContext.Provider value={requiredFields}>
            <ErrorsContext.Provider value={errors}>
                {/* No `model`: validation is done by the pure `validateItem` (see top of file) and the
                    errors are shown via each Form.Control's own `errorMessage` prop. The rsuite
                    SchemaModel was unusable here (see note above). The Form is kept only for field
                    value binding (name → formValue) and layout. */}
                <Form onChange={setValueChanged} formValue={formValue}>
                    <Form.Stack layout="horizontal">
                        <Form.Group controlId="item-type">
                            <Form.Label className="w-40">Type</Form.Label>
                            <Form.Text className="w-120 font-bold text-base">{descriptor.label}</Form.Text>
                        </Form.Group>
                        {descriptor.Fields(fieldsProps)}
                        <ConditionForm type={type} hasIterations={descriptor.hasIterations} {...fieldsProps} />
                    </Form.Stack>
                </Form>
            </ErrorsContext.Provider>
        </RequiredFieldsContext.Provider>
    )
}
