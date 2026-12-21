// The system summary contains the fields and buttons that appear in the header of each collapsible system section.
// This summary contains buttons optionally combined with a text field. The item type determines the button's action
// such as editing a field name (e.g. `label` or `kempli`) setting execution items (dynamics, tempo, sequence, etc.).
// After the action is performed the field will contain the result of the action (e.g. new field value or id/label
// of copied system).
import { useContext, useEffect, useRef, useState, type HTMLAttributes, type MouseEvent } from 'react'
import { AiOutlineNumber } from 'react-icons/ai'
import { FaCheck, FaXmark } from 'react-icons/fa6'
import type { IconType } from 'react-icons/lib'
import { RiPlayListFill } from 'react-icons/ri'
import {
    Col,
    IconButton,
    Input,
    InputGroup,
    InputPicker,
    Tooltip,
    Whisper,
    type ColProps,
    type PickerHandle
} from 'rsuite'
import type { InputOption } from 'rsuite/esm/InputPicker/hooks/useData'
import type { OverlayTriggerHandle } from 'rsuite/esm/internals/Overlay'
import type { AppearanceType } from 'rsuite/esm/internals/types'
import { defaultBeatFrequency, tsBlue } from '../../config/config'
import { useAuth } from '../../context/AuthContext'
import TsKempliNotationIcon from '../../reacticons/TsKempliNotationIcon'
import TsKempliOffIcon from '../../reacticons/TsKempliOffIcon'
import TsKempliOnIcon from '../../reacticons/TsKempliOnIcon'
import TsLabelIcon from '../../reacticons/TsLabelIcon'
import TsRemarkIcon from '../../reacticons/TsRemarkIcon'
import type { Score, System } from '../../typing/score'
import { debug } from '../../utils/debugger'
import { canSeePersonalRemarks, formatRemark, visibleRemarks } from '../../utils/remarks'
import { ExecutionForm } from './ExecutionForm'
import { ExecutionFormContext } from './executionFormContext'
import { RemarksForm } from './RemarksForm'

// Col item formatted to contain summary items
export function SCol({ ...props }: ColProps) {
    return <Col as="div" className="flex bg-gray-100 border-2 border-white divide-solid items-center" {...props} />
}

type ItemName = 'id' | 'label' | 'execution' | 'kempli' | 'remarks'

interface SummaryItemProps extends HTMLAttributes<HTMLDivElement> {
    item: ItemName
    sysData: System
    score?: Score
    labels?: Record<string, System>
    execute?: (fieldname: string, value?: string) => void
    options?: InputOption<string | number>[]
    disabled?: boolean // read-only mode (e.g. the expanded view): no button action, no field editing
}

// This Element displays a single System attribute. The element containing a button and/or a value field.
// Depending on the value of the `action` property, the button's action will optionally collect information
// from the user (e.g. new field value or label name of the system to copy)
// and will then perform the `execute` function.
export function SummaryItem({ item, sysData, score, labels, execute, options, disabled, ...props }: SummaryItemProps) {
    // Specifications of the display mode and functionality of each SummaryItem type.
    // See below for a detailed description of the properties of this interface.
    type ActionType = 'fieldeditor' | 'execute' | 'none'
    type FieldEditorType =
        | 'inputfield'
        | 'stringinputpicker'
        | 'numberinputpicker'
        | 'executionform'
        | 'remarksform'
        | 'none'
    type FieldEditorBehavior = 'always' | 'afterbuttonclick'

    // Current user → whether `personal` remarks are visible/editable here (owner or admin).
    const { user, isAdmin } = useAuth()
    const canSeePersonal = canSeePersonalRemarks(score, user?.email, isAdmin)
    const visRemarks = visibleRemarks(sysData.remarks, canSeePersonal)

    // A summary item consists of a button followed by an optional (editable or fixed) text field.
    interface ItemSpecs {
        icon: IconType // Button icon
        iconcolor?: string
        appearance?: AppearanceType // Button's appearance (default='default')
        action: ActionType // Action on button click
        hasfield?: boolean // Button is followed by a text field
        formtitle?: string // Title to display in editing mode
        fieldeditor?: FieldEditorType // Field editor type
        fieldeditwhen?: FieldEditorBehavior // When should the field be editable?
        fieldval?: string | number
        textcolor?: string // Field's text color
        buttonTooltip?: string
        buttonTooltipPre?: boolean // render the button tooltip with preserved line breaks (multi-line)
        fieldTooltip?: string
    }

    // Specification of the items. Each item corresponds with an attribute of a System object and contains a button and/or a field.
    // icon: button icon.
    // iconcolor: button icon.
    //action: button action. If the action's value is 'execute', the `execute` function is called immediately.
    //        If the action's value is 'none', the item is only used to display a value.
    //        Otherwise the action specifies the type of form that should be used to collect additional information from the user,
    //        after which the 'execute' function is called.
    //hasfield: If true, the item has a field next to the button with information about the System attribute.
    //fieldval: Display value of the field.
    //textcolor: Text color of the field.
    //buttonTooltip: Tooltip text for the button.
    //fieldTooltip: Tooltip text for the field.
    const itemSpecs: Record<ItemName, ItemSpecs> = {
        id: {
            icon: AiOutlineNumber,
            action: 'none',
            hasfield: true,
            fieldeditor: 'none',
            fieldval: sysData.id,
            fieldTooltip: sysData.uuid
        },
        label: {
            icon: TsLabelIcon,
            iconcolor: tsBlue,
            action: 'fieldeditor',
            hasfield: true,
            fieldeditor: 'inputfield',
            fieldeditwhen: 'afterbuttonclick',
            fieldval: sysData.label || '',
            textcolor: 'orange',
            buttonTooltip: 'Add or remove a label to mark a system for copying or for `goto` instructions.'
        },
        execution: {
            icon: RiPlayListFill,
            iconcolor: tsBlue,
            action: 'fieldeditor',
            hasfield: true,
            fieldeditor: 'executionform',
            fieldeditwhen: 'afterbuttonclick',
            formtitle: `system # ${sysData.id}`,
            fieldval: sysData.execution?.map((item) => item.tooltipshort).join(' | ') || '',
            textcolor: 'green',
            buttonTooltip: 'Execution: playing sequence, tempo & dynamics.',
            fieldTooltip: sysData.execution?.map((item) => item.tooltip).join('\n') || ''
        },
        kempli: {
            // Kempli button toggles between three states.
            // The field displays the kempli frequency and is only visible when kempli state is 'on'.
            icon: [TsKempliOnIcon, TsKempliOffIcon, TsKempliNotationIcon][
                ['on', 'off', 'notation'].indexOf(sysData.kempli.state)
            ],
            iconcolor: tsBlue,
            action: 'execute',
            hasfield: sysData.kempli.state == 'on',
            fieldeditor: 'numberinputpicker',
            fieldeditwhen: 'always',
            fieldval: sysData.kempli.frequency || defaultBeatFrequency,
            buttonTooltip: [`Kempli beat every ${sysData.kempli.frequency} notes`, 'Kempli off', 'Kempli in notation'][
                ['on', 'off', 'notation'].indexOf(sysData.kempli.state)
            ]
        },
        remarks: {
            // Button-only: the icon colours in when the system has (visible) remarks, and the button
            // tooltip lists them. Click opens the RemarksForm drawer (execution look-and-feel).
            icon: TsRemarkIcon,
            iconcolor: visRemarks.length > 0 ? tsBlue : '#c0c0c0',
            action: 'fieldeditor',
            hasfield: false,
            fieldeditor: 'remarksform',
            fieldeditwhen: 'afterbuttonclick',
            formtitle: `system # ${sysData.id}`,
            buttonTooltip:
                visRemarks.length > 0
                    ? visRemarks.map((r) => (r.personal ? '🔒 ' : '') + formatRemark(r)).join('\n')
                    : 'Add remarks / annotations to this system.',
            buttonTooltipPre: visRemarks.length > 0
        }
    }
    const [editing, setEditing] = useState<boolean>(itemSpecs[item].fieldeditwhen == 'always' && !disabled)
    const inputRef = useRef<HTMLInputElement & PickerHandle>(null)
    const [warning, setWarning] = useState<string | null>(null)
    const setExecutionFormOpen = useContext(ExecutionFormContext)

    // While the execution form (a non-modal Drawer) is open, tell the EditorWindow
    // so it can make its content inert (no editing) but still scrollable. Only the
    // open instance touches the count; closed instances early-return.
    useEffect(() => {
        if ((item !== 'execution' && item !== 'remarks') || !editing) return
        setExecutionFormOpen(true)
        return () => setExecutionFormOpen(false)
    }, [item, editing, setExecutionFormOpen])

    useEffect(() => {
        // Cancel editing when Esc key is pressed or when user clicks anywhere outside the input field.
        // The input field's onClick handler stops propagation to avoid closing it on mouse click.
        if (editing) {
            function handleEscapeKey(event: KeyboardEvent) {
                if (event.code === 'Escape' && itemSpecs[item].fieldeditwhen != 'always') {
                    debug(`Setting editing to false (1)`)
                    setEditing(false)
                }
            }
            document.addEventListener('keydown', handleEscapeKey)
            return () => {
                // Cleanup functions
                document.removeEventListener('keydown', handleEscapeKey)
            }
        }
    }, [editing])

    // Cancel any editing when the item becomes disabled (e.g. switching to the expanded view).
    // When the item becomes enabled, set editing if the field should always be editable.
    useEffect(() => {
        setEditing(itemSpecs[item].fieldeditwhen == 'always' && !disabled)
    }, [disabled])

    // Action performed on button click.
    function buttonAction(event: any, action: string) {
        if (disabled) return
        if (itemSpecs[item].fieldeditwhen == 'afterbuttonclick') {
            setEditing(true)
            return
        }
        debug(`EXECUTING ${item}`)
        if (action != 'cancel' && validate() && execute) execute(item)
    }

    // Action performed after editing a field.
    function inputFieldAction(event: any, action: string, value: string | undefined) {
        event.target.blur()
        debug(`warning is ${warning}`)
        if (action != 'cancel' && !(warning == null)) return
        const returnValue = value || inputRef.current?.value
        debug(`executing field action ${action} value=${returnValue}`)
        if (itemSpecs[item].fieldeditwhen != 'always') setEditing(false)
        setWarning(null) // Can only reach this point if cancel was selected.
        if (action != 'cancel' && execute) execute(item, returnValue)
    }

    // Called by buttonAction function and by onChange callback of input fields
    function validate(value?: string | undefined): boolean {
        var msg: string | null = null
        switch (item) {
            case 'label': {
                if (labels && value && Object.keys(labels).includes(value)) msg = 'This name is already in use'
                debug(`labels=${JSON.stringify(Object.keys(labels || []))} value=${value}`)
                break
            }
            default:
        }
        debug(`validate is ${msg}`)
        setWarning(msg)
        return msg == null
    }

    // Pressing the Enter key in an input field will end editing and save the content.
    function onEnter(e: any, value?: string) {
        if (e.key === 'Enter') {
            e.target.blur()
            inputFieldAction(e, 'save', value)
        }
    }

    // Buttons that appear inside an input field
    const SaveCancelBtn = ({ action }: { action: 'save' | 'cancel' }) => {
        const Icon: IconType = action == 'save' ? FaCheck : FaXmark
        return (
            <IconButton
                as="span"
                size="xs"
                appearance={action == 'save' ? 'subtle' : 'link'}
                color={action == 'save' ? 'green' : 'red'}
                icon={<Icon />}
                onClick={(e) => inputFieldAction(e, action, inputRef.current?.value)}
            />
        )
    }

    // Input field for values whose action is 'edit'
    const inputField = (
        <InputGroup inside size="xs" {...props}>
            <Input ref={inputRef} defaultValue={itemSpecs[item].fieldval || ''} onKeyUp={onEnter} onChange={validate} />
            <InputGroup.Addon as="span">
                <SaveCancelBtn action="cancel" />
                <SaveCancelBtn action="save" />
            </InputGroup.Addon>
        </InputGroup>
    )

    const inputPicker = (
        <InputPicker
            ref={inputRef}
            data={options || []}
            defaultValue={itemSpecs[item].fieldval}
            onChange={(val, e) => inputFieldAction(e, 'save', val)}
            placeholder={`${itemSpecs[item].formtitle}`}
            width="100%"
            cleanable={false}
            size="xs"
        />
    )

    const executionItemsForm = (
        <ExecutionForm
            systemData={sysData}
            title={`${itemSpecs[item].formtitle}`}
            open={editing}
            sysOptions={(options || []) as InputOption<string>[]}
            setOpen={setEditing}
            onSave={() => execute!('execution')}
        />
    )

    const remarksForm = (
        <RemarksForm
            systemData={sysData}
            title={`${itemSpecs[item].formtitle}`}
            open={editing}
            canSeePersonal={canSeePersonal}
            setOpen={setEditing}
            onSave={() => execute!('remarks')}
        />
    )

    const inputMethod =
        itemSpecs[item].fieldeditor == 'inputfield'
            ? inputField
            : itemSpecs[item].fieldeditor?.includes('inputpicker')
              ? inputPicker
              : itemSpecs[item].fieldeditor == 'executionform'
                ? executionItemsForm
                : itemSpecs[item].fieldeditor == 'remarksform'
                  ? remarksForm
                  : null

    const SummaryIcon = itemSpecs[item].icon
    const summaryIcon = <SummaryIcon size="1.3rem" color={itemSpecs[item].iconcolor} />
    const textWhisperRef = useRef<OverlayTriggerHandle>(null)

    // Show message on warning. Note: currently warning is only set by field validation.
    useEffect(() => {
        if (warning) textWhisperRef.current?.open()
        else textWhisperRef.current?.close()
    }, [warning])

    return (
        <>
            {/* Button or Icon */}
            {itemSpecs[item].action == 'none' ? (
                summaryIcon
            ) : (
                <Whisper
                    placement="autoVerticalStart"
                    delayClose={50}
                    trigger={warning ? 'click' : itemSpecs[item].buttonTooltip ? 'hover' : 'none'}
                    controlId={`control-id-Whisper`}
                    className="mytooltip"
                    speaker={
                        <Tooltip
                            className={itemSpecs[item].buttonTooltipPre ? 'mytooltip whitespace-pre-wrap' : 'mytooltip'}>
                            {warning ? warning : itemSpecs[item].buttonTooltip || ''}
                        </Tooltip>
                    }>
                    <IconButton
                        size="sm"
                        as={'span'}
                        disabled={disabled}
                        icon={summaryIcon}
                        onClick={(event: MouseEvent<HTMLElement>) => {
                            buttonAction(event, itemSpecs[item].action)
                        }}
                        className="shrink-0 basis-[1.5rem] pl-0 pr-1 pt-0 pb-0"
                        appearance={itemSpecs[item].appearance}
                    />
                </Whisper>
            )}
            {/* Button-only drawer editors (e.g. remarks) render here, outside the field slot. */}
            {!itemSpecs[item].hasfield && itemSpecs[item].fieldeditor === 'remarksform' ? remarksForm : null}
            {/* Field or selector next to the button */}
            {itemSpecs[item].hasfield ? (
                <Whisper
                    ref={textWhisperRef}
                    delayClose={50}
                    trigger={itemSpecs[item].fieldTooltip ? 'hover' : 'none'}
                    placement="autoVerticalStart"
                    controlId={`control-id-Whisper`}
                    speaker={
                        // style whitespace:pre enables to use \n for new line
                        <Tooltip className="whitespace-pre">
                            {warning ? warning : itemSpecs[item].fieldTooltip || ''}
                        </Tooltip>
                    }>
                    <span style={{ color: itemSpecs[item].textcolor, width: '100%' }} className="text-sm pl-1">
                        {editing ? inputMethod : null}
                        {editing &&
                        ['inputfield', 'numberinputpicker', 'stringinputpicker'].includes(
                            itemSpecs[item].fieldeditor || 'other'
                        )
                            ? null
                            : `${itemSpecs[item].fieldval || ''}`}
                    </span>
                </Whisper>
            ) : (
                <></>
            )}
        </>
    )
}
