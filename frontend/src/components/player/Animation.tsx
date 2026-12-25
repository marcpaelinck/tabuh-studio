import type { Dispatch, JSX, RefObject } from 'react'
import { Activity, useEffect, useMemo, useRef, useState } from 'react'
import { Grid, HStack, Row, SelectPicker, Slider, Text, Toggle } from 'rsuite'
import 'rsuite/Toggle/styles/index.css'
import { theme } from '../../config/config'
import type { AnimationData, NotationParagraph, SVGInfo } from '../../typing/animation'
import { type Appearance, type ExtendedOption } from '../../typing/interface'
import NotationArea from './NotationArea'
// import 'rsuite/Slider/styles/index.css';
// import 'rsuite/Loader/styles/index.css';
// import 'rsuite/DropDown/styles/index.css';
import type { Position } from '@tabuhstudio/shared'
import { positionConfigs } from '@tabuhstudio/shared/config/position'
import { ReactSVG } from 'react-svg'
import { useUserSelectionStore } from '../../stores/useUserSettingsStore'
import { type XCoordRecord, type YCoordRecord } from '../../typing/animation'
import { debug } from '../../utils/debugger'
import { ResizableSVG } from '../ResizableSVG'

// Returns the SVG filename for the given position if found.
// In case more than one position is given, all positions must use the same SVG file.
// (Animation can currently animate only one instrument at the same time)
function positionToSvg(positions: string[]): string {
    const svgList: string[] = []
    positions.forEach((pos: string) => svgList.push(positionConfigs[pos as Position]?.svg_file))
    const uniqueList: string[] = [...new Set(svgList)]
    return uniqueList.length == 1 ? uniqueList[0] : ''
}

// Returns the content of the data section of the SVG file.
// This section contains the panggul positions for each instrument key.
const retrieve_svg_data = (svgElement: SVGSVGElement | null): SVGInfo => {
    if (!svgElement) return { svg: null, panggul: null, x: null, y: null, animation: null }
    const panggul: SVGUseElement | null = svgElement?.querySelector('#helpinghand')
    const data_x: HTMLDataElement | null = svgElement.querySelector('data.x')
    const data_y: HTMLDataElement | null = svgElement.querySelector('data.y')
    var data_animation: HTMLDataElement | null = svgElement.querySelector('data.animation')
    //@ts-ignore: incorrect error for attributes.value
    const xValues: XCoordRecord = data_x ? JSON.parse(data_x.attributes.value.value) : null
    //@ts-ignore: incorrect error for attributes.value
    const yValues: YCoordRecord = data_y ? JSON.parse(data_y.attributes.value.value) : null
    //@ts-ignore: incorrect error for attributes.value
    const animationValues: AnimationData = data_animation ? JSON.parse(data_animation?.attributes.value.value) : null
    return { svg: svgElement, panggul: panggul, x: xValues, y: yValues ? yValues.y : 0, animation: animationValues }
}

interface AnimationProps {
    notationElement: NotationParagraph[] | null
    appAppearance: Appearance
    setSVGInfo: Dispatch<SVGInfo>
}
export function Animation({ notationElement, appAppearance, setSVGInfo }: AnimationProps): JSX.Element {
    const defaultSvgSize = appAppearance == 'playerOnly' ? 100 : 50 // percent
    // On mobile the animation area is a bounded flex column so the SVG fills the leftover space.
    const mobile = appAppearance == 'playerOnly'
    const [hasPanggul, setHasPanggul] = useState<boolean>(false)
    const svgInfoRef: RefObject<SVGInfo> = useRef<SVGInfo>({
        svg: null,
        panggul: null,
        x: null,
        y: null,
        animation: null
    })

    const [panggulMenuItems, setPanggulMenuItems] = useState<ExtendedOption<Position[]>[]>([])
    const {
        selectedFocusOption,
        selectedPanggulOption,
        setSelectedPanggulOption,
        notationVisible,
        setNotationVisible,
        dimVolume,
        setDimVolume
    } = useUserSelectionStore()

    useEffect(() => debug(`SELECTED PANGGUL: ${JSON.stringify(selectedPanggulOption)}`), [selectedPanggulOption])

    useEffect(() => {
        debug(`new focus: ${JSON.stringify(selectedFocusOption.objValue)}`)
        initializeAnimationOptionsMenu(selectedFocusOption)
    }, [selectedFocusOption, appAppearance])

    // Initialize the selected pangul option. Dependency svgInfoRef.current is necessary
    // because it might not be initialized before selectedPanggulOption gets its initial value.
    useEffect(() => {
        debug(`panggul=${JSON.stringify(selectedPanggulOption)}`)
        if (selectedPanggulOption) setPanggulVisibility(selectedPanggulOption)
    }, [selectedPanggulOption, svgInfoRef.current])

    // Populates the animation selection menu, depending on the number of positions available.
    function initializeAnimationOptionsMenu(selectedFocusOption: ExtendedOption<Position[]>): void {
        const menuItems: ExtendedOption<Position[]>[] = []
        if (selectedFocusOption.objValue.length > 1) {
            selectedFocusOption.objValue.forEach((position) => {
                menuItems.push({
                    label: positionConfigs[position as Position].name,
                    value: position,
                    objValue: [position]
                })
            })
            menuItems.push({
                label: `${selectedFocusOption.objValue.length == 2 ? 'Both' : 'All'} (highlight only)`,
                value: 'Highlight',
                objValue: []
            })
        } else {
            menuItems.push({
                label: 'Panggul + highlight',
                value: 'Panggul',
                objValue: [selectedFocusOption.objValue[0]]
            })
            menuItems.push({ label: 'Highlight', value: 'Highlight', objValue: [] })
        }
        setPanggulMenuItems(menuItems)
        debug(`setting panggul option to ${JSON.stringify(menuItems[0])}`)
        setSelectedPanggulOption(menuItems[0])
    }

    function setSvgStates(svg: SVGSVGElement) {
        if (svg) {
            svgInfoRef.current = retrieve_svg_data(svg)
            setSVGInfo(svgInfoRef.current)
            setHasPanggul(svgInfoRef.current.panggul ? true : false)
        }
    }

    function setPanggulVisibility(selection: ExtendedOption<Position[]> | undefined) {
        if (selection && svgInfoRef.current.svg && hasPanggul) {
            const panggul = svgInfoRef.current.panggul
            if (panggul && selection.objValue.length != 0) {
                if (panggul.classList.contains('invisible')) {
                    panggul.classList.remove('invisible')
                }
            } else if (panggul && !panggul.classList.contains('invisible')) {
                panggul.classList.add('invisible')
            }
        }
    }

    function setNotationVisibility(isVisible: boolean) {
        setNotationVisible(isVisible)
    }

    const svgImage = useMemo(() => {
        return (
            <>
                <Activity mode={appAppearance == 'full' ? 'visible' : 'hidden'}>
                    <ResizableSVG
                        src={positionToSvg(selectedFocusOption?.objValue)}
                        defaultSize={defaultSvgSize}
                        afterInjection={setSvgStates}
                    />
                </Activity>
                <Activity mode={appAppearance == 'playerOnly' ? 'visible' : 'hidden'}>
                    <ReactSVG
                        src={positionToSvg(selectedFocusOption?.objValue)}
                        className="h-full w-full [&_div]:h-full [&_div]:w-full"
                        beforeInjection={(svg) => {
                            // The parent row is a bounded flex area (flex-1 min-h-0), so the
                            // browser computes the leftover height for us. Fill that box and keep
                            // the aspect ratio (contained + centred) → the image is exactly as
                            // large as the remaining space allows, and can never push the player
                            // controls off-screen. No magic height constant needed.
                            svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
                            svg.removeAttribute('width')
                            svg.removeAttribute('height')
                            svg.style.display = 'block'
                            svg.style.width = '100%'
                            svg.style.height = '100%'
                        }}
                        afterInjection={setSvgStates}
                    />
                </Activity>
            </>
        )
    }, [selectedFocusOption, selectedPanggulOption])

    return selectedFocusOption.objValue.length > 0 ? (
        <div
            className={`m-0 md:m-6 w-full md:w-95/100 ${mobile ? 'flex flex-col flex-1 min-h-0' : ''}`}
            id="animationgrid">
            <Grid
                fluid
                id="Animation"
                color="black"
                style={{ marginInline: 'revert' }}
                className={`min-w-0 ${mobile ? 'flex flex-col flex-1 min-h-0' : ''}`}>
                <Row id="animation-toggles-row" gutter={10} className="p-1 min-w-0">
                    <HStack wrap className="w-full" justifyContent="center">
                        <span data-tour="notation-toggle">
                            <Toggle
                                id="notation toggle"
                                label="notation"
                                labelPlacement="start"
                                disabled={notationElement == null}
                                color={theme.animation}
                                checked={notationVisible}
                                onChange={(checked) => setNotationVisibility(checked)}></Toggle>
                        </span>
                        {
                            // The panggul checkbox is only visible if the embedded SVG code has a panggul element
                            <span data-tour="panggul-selector">
                                <SelectPicker
                                    id="panggul selector"
                                    searchable={false}
                                    cleanable={false}
                                    label="animation:"
                                    data={panggulMenuItems}
                                    value={selectedPanggulOption.value}
                                    onSelect={(value, item) => {
                                        setSelectedPanggulOption(item as ExtendedOption<Position[]>)
                                    }}
                                    // Next lines only needed if cleanable==true
                                    // onChange={(value, e) => {
                                    //     if (value === null) setSelectedPanggulOption(null)
                                    // }}
                                />
                            </span>
                        }
                        {/* Background (dimmed-instrument) volume. Only shown here, where the whole
                            controls block renders only when a focus is selected — so it is implicitly
                            unavailable when focus is off. */}
                        <span data-tour="background-volume" className="flex items-center gap-2 pl-2">
                            <Text className="text-(--rs-text-secondary) whitespace-nowrap">background volume:</Text>
                            <div style={{ width: 120 }}>
                                <Slider min={0} max={100} step={5} value={dimVolume} onChange={setDimVolume} />
                            </div>
                        </span>
                    </HStack>
                </Row>
                <Row id="notation-area-row" className="p-2 min-w-0">
                    <NotationArea notation={notationElement} visible={notationVisible} />
                </Row>
                <Row id="svg-embed-row" className={`pt-2 pl-4 pr-4 ${mobile ? 'flex-1 min-h-0' : ''}`}>
                    {svgImage}
                </Row>
            </Grid>
        </div>
    ) : (
        <div />
    )
}
