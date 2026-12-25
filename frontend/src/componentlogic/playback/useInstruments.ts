import type { Position } from '@tabuhstudio/shared'
import { positionConfigs, positionGroups } from '@tabuhstudio/shared/config/position'
import { useCallback, useEffect, useMemo } from 'react'
import * as Tone from 'tone'
import {
    AVERAGE_ATTACK_DELAY,
    baseNoteSubdivision,
    dimLevelToDb,
    focusGainDb,
    kempliLevelToDb,
    NOTES,
    playerOutroTime,
    SOUNDS_FOLDER
} from '../../config/config'
import { useScoreStore } from '../../stores/useScoreStore'
import { useUserSelectionStore } from '../../stores/useUserSettingsStore'
import type { SamplerFunctionParameters } from '../../typing/playback'
import { millis2BaseNoteEquiv } from '../../utils/timeunits'

export type InstrumentSampler = {
    play: (time: number, params: SamplerFunctionParameters) => void
    mute: (time: number) => void
}

export type InstrumentSamplers = Record<Position, InstrumentSampler>

// const pitchShift: Tone.PitchShift = new Tone.PitchShift({
//     pitch: 5.0, // 1 unit equals 100 cents
//     windowSize: 0.07,
//     delayTime: 0,
//     feedback: 0
// })

// @ts-expect-error lowpassFilter disabled due to distortion
const lowpassFilter = new Tone.Filter({
    frequency: 5000, // Cutoff frequency in Hz
    type: 'lowpass', // Filter type
    rolloff: -48 // Steepness (-12, -24, or -48 dB/octave)
})

// @ts-expect-error lowpassFilter disabled due to distortion
function lowpassFrequency(velocity: number): number {
    const minFreq = 100
    const maxFreq = 10000
    return minFreq + (maxFreq - minFreq) * velocity
}

const createSampler = ({
    volumeNode,
    isMelodic,
    samples,
    volume
}: {
    volumeNode: Tone.Volume
    isMelodic: boolean
    samples: { [key: string]: string }
    volume: Tone.Unit.Decibels
}) => {
    // Every position routes through its OWN Tone.Volume node, used for focus dim/boost (and, on the
    // beat position, the kempli volume). See the focus effect in useInstruments.
    const components: Tone.ToneAudioNode[] = [volumeNode]
    // Applying lowPass filter makes the output sound distorted. Currently not used.
    // if (isMelodic) components.push(lowpassFilter)
    return new Tone.Sampler({ urls: samples, baseUrl: SOUNDS_FOLDER, volume }).chain(
        ...components,
        Tone.getDestination()
    )
}

const createSamplers = (): { samplers: Record<string, Tone.Sampler>; volumes: Record<string, Tone.Volume> } => {
    Tone.getDestination().volume.value = 8
    const samplers: Record<string, Tone.Sampler> = {}
    const volumes: Record<string, Tone.Volume> = {}
    for (const [position, config] of Object.entries(positionConfigs)) {
        const volumeNode = new Tone.Volume(0)
        volumes[position] = volumeNode
        samplers[position] = createSampler({
            volumeNode,
            isMelodic: positionGroups.MELODIC.positions.includes(position as Position),
            samples: lookup[position].idx2sample,
            volume: config.volume
        })
    }
    return { samplers, volumes }
}

export function soundFile(note: string, fileTemplate: string): string {
    return fileTemplate.replace('{note}', note)
}

const lookup = Object.fromEntries(
    Object.entries(positionConfigs).map(([position, config]) => {
        const noteList = [...new Set(Object.values(config.symbolToNoteNames).flat())]
        const indexToSample = Object.fromEntries(
            noteList.map((note, index) => [
                NOTES[index],
                soundFile(note, positionConfigs[position as Position].sampletemplate)
            ])
        )
        const noteToIndex = Object.fromEntries(noteList.map((notestr, index) => [notestr, NOTES[index]]))
        const symbolToIndices = Object.fromEntries(
            Object.entries(config.symbolToNoteNames).map(([symbol, notes]) => [
                symbol,
                notes.map((repr) => noteToIndex[repr])
            ])
        )
        return [position, { idx2sample: indexToSample, symbol2idxs: symbolToIndices }]
    })
)

// The MIDI export derives its own pitch mapping (per instrument) in the pure `pitchMap`
// module; the sampler keeps its per-position `lookup` above.

const createInstrument = (
    position: Position,
    samplers: Record<Position, Tone.Sampler | null>,
    outroTime: number
): InstrumentSampler => {
    const sampler: Tone.Sampler | null = samplers[position]

    return {
        // Focus dim/boost is now applied continuously via the per-position Tone.Volume node (see
        // useInstruments), so the note velocity carries only the musical dynamics.
        play: (time: number, params: SamplerFunctionParameters) => {
            const indices = lookup[position].symbol2idxs[params.note.canonicalSymbol]
            if (indices && samplers[position]) {
                var duration: Tone.Unit.TimeObject = params.duration
                // Extend the last note to allow the sound to attenuate
                //TODO Do not extend the last note when looping from the last note.
                if (params.isLast) {
                    //@ts-ignore
                    duration[baseNoteSubdivision] += millis2BaseNoteEquiv(outroTime, params.bpm)
                }
                try {
                    sampler?.triggerAttackRelease(indices, duration, time, params.velocity)
                } catch {
                    console.error(`ERROR: could not play sound ${params.position} ${JSON.stringify(params)} `)
                }
            }
        },
        mute: (time: number) => sampler?.releaseAll(time)
    }
}

export const useInstruments = (outroTime: number = playerOutroTime) => {
    // See https://github.com/Tonejs/Tone.js/wiki/Using-Tone.js-with-React-React-Typescript-or-Vue`
    // const samplers: Record<string, Tone.Sampler | null> = Object.fromEntries(
    //     Object.keys(positionConfigs).map((position) => [position, null])
    // )

    const beatPosition = useScoreStore((s) => s.beatPosition)
    const { samplers, volumes } = useMemo(() => createSamplers(), [])

    const { selectedFocusOption, selectedPanggulOption, kempliVolume, dimVolume } = useUserSelectionStore()

    // Apply the per-position focus gain (dim / boost / unchanged) live, plus the kempli volume on the
    // beat position's node. A Tone.Volume `volume` is an AudioParam, so `rampTo` takes effect
    // immediately and continuously (including notes already sounding) without rebuilding any sampler;
    // the short ramp avoids a zipper click on a focus change mid-sustain.
    useEffect(() => {
        const focus = selectedFocusOption.objValue
        const panggul = selectedPanggulOption.objValue
        const dimDb = dimLevelToDb(dimVolume)
        for (const position of Object.keys(volumes)) {
            const pos = position as Position
            let db = focusGainDb(pos, focus, panggul, dimDb)
            if (pos === beatPosition) db += kempliLevelToDb(kempliVolume)
            volumes[position].volume.rampTo(db, 0.02)
        }
    }, [selectedFocusOption, selectedPanggulOption, kempliVolume, dimVolume, beatPosition, volumes])

    const instrumentSamplers: InstrumentSamplers = useMemo(() => {
        return Object.fromEntries(
            Object.keys(positionConfigs).map((position) => [
                position as Position,
                createInstrument(position as Position, samplers, outroTime)
            ])
        ) as Record<Position, InstrumentSampler>
    }, [])

    // Adds a small random deviation to the note attack time for a more realistic execution
    const random_attack_deviation = (time: number) =>
        time + (-1 + 2 * Math.random()) * Tone.Time(AVERAGE_ATTACK_DELAY).valueOf()

    const playInstrument = useCallback((time: number, params: SamplerFunctionParameters) => {
        // debug(
        //     `playing ${params.position} ${params.note.toString()} ${time} ${params.duration['16n']} ${params.velocity} ${time}`
        // )
        if (params.note.isMutingSilence) instrumentSamplers[params.position].mute(time)
        else {
            instrumentSamplers[params.position].play(random_attack_deviation(time), params)
        }
    }, [])

    const muteAll = useCallback(
        (time: number) =>
            Object.keys(instrumentSamplers).forEach((position) => instrumentSamplers[position as Position].mute(time)),
        [instrumentSamplers]
    )

    return { playInstrument, muteAll }
}
