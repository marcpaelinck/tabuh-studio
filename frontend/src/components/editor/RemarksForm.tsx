/**
 * RemarksForm — the per-system remarks editor, modelled on ExecutionForm (a non-modal Drawer).
 *
 * A list of remarks on the left + a detail panel for the selected one. Each remark has a body,
 * an optional single label (timestamp / part), a `personal` flag and an `includeInPdf` flag.
 *
 * `personal` remarks are an owner/admin-only, FRONT-END declutter feature (see utils/remarks.ts):
 * a user without that right never sees them here, and — importantly — those hidden remarks are
 * merged back in on save so editing by a non-owner never drops them.
 */
import MinusIcon from '@rsuite/icons/Minus'
import PlusIcon from '@rsuite/icons/Plus'
import { useEffect, useState, type Dispatch, type ReactNode } from 'react'
import { Button, Divider, Drawer, IconButton, Input, List, Radio, RadioGroup, Toggle } from 'rsuite'
import { v4 as uuidv4 } from 'uuid'
import type { Remark, RemarkLabel, System } from '../../typing/score'
import { formatRemark, isValidTimestamp, REMARK_LABELS, visibleRemarks, WARNING_PERSONAL } from '../../utils/remarks'

interface RemarksFormProps {
    systemData: System
    title: string
    open: boolean
    /** Whether the current user may see/edit `personal` remarks (owner or admin). */
    canSeePersonal: boolean
    setOpen: Dispatch<boolean>
    onSave: () => void
}

export function RemarksForm({ systemData, title, open, canSeePersonal, setOpen, onSave }: RemarksFormProps) {
    // The personal remarks hidden from this user — preserved verbatim and merged back on save.
    const hidden = canSeePersonal ? [] : (systemData.remarks ?? []).filter((r) => r.personal)
    const [items, setItems] = useState<Remark[]>(visibleRemarks(systemData.remarks, canSeePersonal))
    const [selected, setSelected] = useState<number | undefined>(undefined)

    // Reset the working copy whenever the drawer (re)opens. If the system has no (visible) remarks
    // yet, start with a fresh empty one already selected — it is discarded on Cancel, and on Confirm
    // while still empty (handleSave drops empty-text remarks), just like any newly added remark.
    useEffect(() => {
        if (!open) return
        const visible = visibleRemarks(systemData.remarks, canSeePersonal)
        if (visible.length === 0) {
            setItems([{ id: uuidv4(), text: '' } as Remark])
            setSelected(0)
        } else {
            setItems(visible)
            setSelected(0)
        }
    }, [open])

    const patch = (idx: number, partial: Partial<Remark>) =>
        setItems((list) => list.map((r, i) => (i === idx ? { ...r, ...partial } : r)))

    const handleAdd = () => {
        const next = [...items, { id: uuidv4(), text: '' } as Remark]
        setItems(next)
        setSelected(next.length - 1)
    }

    const handleDelete = () => {
        if (selected == undefined) return
        setItems((list) => list.filter((_, i) => i !== selected))
        setSelected(undefined)
    }

    // A timestamp remark must hold a valid h:mm:ss (empty is allowed while still being filled in).
    const invalidTimestamp = (r: Remark) => r.label === 'timestamp' && !isValidTimestamp(r.text)
    const blocked = items.some(invalidTimestamp)

    const handleSave = () => {
        if (blocked) return
        // Drop remarks with no body, then merge the hidden personal remarks back in.
        const cleaned = items.filter((r) => r.text.trim() !== '')
        const merged = [...hidden, ...cleaned]
        systemData.remarks = merged.length > 0 ? merged : undefined
        onSave()
        setOpen(false)
    }

    const current = selected != undefined ? items[selected] : undefined

    return (
        <Drawerish open={open} setOpen={setOpen} title={title} onConfirm={handleSave} confirmDisabled={blocked}>
            <div>Remarks</div>
            <List bordered divider={false} autoScroll className="border-black w-full h-40">
                {items.map((r, idx) => (
                    <List.Item
                        key={r.id}
                        className={
                            'h-9 pt-0 pb-0 items-center flex ' + (idx === selected ? 'font-bold bg-amber-100' : '')
                        }>
                        <div className="flex items-center gap-1 w-full" onClick={() => setSelected(idx)}>
                            {r.personal && <span title="personal">🔒</span>}
                            <span className={invalidTimestamp(r) ? 'text-red-600' : ''}>
                                {cutoff(formatRemark(r) || '(empty)', 42)}
                            </span>
                        </div>
                    </List.Item>
                ))}
            </List>
            <IconButton onClick={handleAdd} icon={<PlusIcon />} />
            <IconButton onClick={handleDelete} icon={<MinusIcon />} disabled={selected == undefined} />

            <Divider color="#000" size="xs" spacing="lg" />

            {current && selected != undefined && (
                <div className="flex flex-col gap-3">
                    <div>
                        <div className="text-xs mb-1">Type</div>
                        <RadioGroup
                            inline
                            value={current.label ?? ''}
                            onChange={(v) => patch(selected, { label: (v || undefined) as RemarkLabel | undefined })}>
                            <Radio value="">general</Radio>
                            {REMARK_LABELS.map((l) => (
                                <Radio key={l.value} value={l.value}>
                                    {l.label}
                                </Radio>
                            ))}
                        </RadioGroup>
                    </div>

                    <div>
                        <div className="text-xs mb-1">{current.label === 'timestamp' ? 'Time (h:mm:ss)' : 'Text'}</div>
                        {current.label === 'timestamp' ? (
                            <>
                                <Input
                                    value={current.text}
                                    placeholder="h:mm:ss"
                                    onChange={(v) => patch(selected, { text: v })}
                                />
                                {invalidTimestamp(current) && (
                                    <div className="text-xs text-red-600 mt-1">
                                        Use the format h:mm:ss (e.g. 1:02:03).
                                    </div>
                                )}
                            </>
                        ) : (
                            <Input
                                as="textarea"
                                rows={3}
                                value={current.text}
                                onChange={(v) => patch(selected, { text: v })}
                            />
                        )}
                    </div>

                    {canSeePersonal && (
                        <div>
                            <div className="flex items-center gap-2">
                                <Toggle
                                    checked={!!current.personal}
                                    // Turning a remark personal switches off "include in PDF" (personal
                                    // notes are not meant for the printed score; the user can re-enable it).
                                    onChange={(v) =>
                                        patch(
                                            selected,
                                            v ? { personal: true, includeInPdf: false } : { personal: false }
                                        )
                                    }
                                />
                                <span className="text-xs">Personal (only you and admins see this)</span>
                            </div>
                            {current.personal && <div className="text-xs text-amber-700 mt-1">{WARNING_PERSONAL}</div>}
                        </div>
                    )}

                    <div>
                        <div className="flex items-center gap-2">
                            <Toggle
                                checked={!!current.includeInPdf}
                                onChange={(v) =>
                                    patch(
                                        selected,
                                        v
                                            ? {
                                                  includeInPdf: true,
                                                  pdfPlacement: current.pdfPlacement ?? 'below',
                                                  pdfOrder: current.pdfOrder ?? 'last'
                                              }
                                            : { includeInPdf: false }
                                    )
                                }
                            />
                            <span className="text-xs">Include in PDF export</span>
                        </div>
                        {current.includeInPdf && (
                            <div className="flex flex-col gap-2 mt-2 pl-1">
                                <div className="flex items-center gap-2">
                                    <span className="text-xs w-12">Placing</span>
                                    <RadioGroup
                                        inline
                                        value={current.pdfPlacement ?? 'above'}
                                        onChange={(v) => patch(selected, { pdfPlacement: v as 'above' | 'below' })}>
                                        <Radio value="above">above</Radio>
                                        <Radio value="below">below</Radio>
                                    </RadioGroup>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs w-12">Order</span>
                                    <RadioGroup
                                        inline
                                        value={current.pdfOrder ?? 'first'}
                                        onChange={(v) => patch(selected, { pdfOrder: v as 'first' | 'last' })}>
                                        <Radio value="first">first</Radio>
                                        <Radio value="last">last</Radio>
                                    </RadioGroup>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </Drawerish>
    )
}

function cutoff(value: string, maxLength: number) {
    return value.length <= maxLength ? value : value.slice(0, maxLength) + '...'
}

// Thin Drawer wrapper matching the ExecutionForm look-and-feel (non-modal, Cancel / Confirm).
function Drawerish({
    open,
    setOpen,
    title,
    onConfirm,
    confirmDisabled,
    children
}: {
    open: boolean
    setOpen: Dispatch<boolean>
    title: string
    onConfirm: () => void
    confirmDisabled?: boolean
    children: ReactNode
}) {
    return (
        <Drawer open={open} backdrop={false} enforceFocus={false} onClose={() => setOpen(false)}>
            <Drawer.Header>
                <Drawer.Title>{title}</Drawer.Title>
                <Drawer.Actions>
                    <Button onClick={() => setOpen(false)}>Cancel</Button>
                    <Button onClick={onConfirm} appearance="primary" disabled={confirmDisabled}>
                        Confirm
                    </Button>
                </Drawer.Actions>
            </Drawer.Header>
            <Drawer.Body>{children}</Drawer.Body>
        </Drawer>
    )
}
