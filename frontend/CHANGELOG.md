# Tabuh Studio frontend

## Instructions

- `Added` for new features.
- `Changed` for changes in existing functionality.
- `Deprecated` for soon-to-be removed features.
- `Removed` for now removed features.
- `Fixed` for any bug fixes.
- `Security`

## 1.0.0 2026-07-27

Initial release

## 1.0.1 2026-06-28

- `Changed` Redesigned mobile version

## 1.0.2 2026-07-07

- `Added` Compact editor
- `Added` Using Zustand package for user settings

## 1.0.3 2026-07-07

- `Added` Beatslices now stored in score object
- `Fixed` Gridlines of compact editor not displayed initially

## 1.1.0 2026-07-12

- `Added` Adding and removing staffs and positions per staff in editor.
- `Added` Expanded view appears below the staff being edited.
- `Changed` Editor (compact) and Viewer (expanded) are now different views.
- `Changed` Unified the way expanded and compact views are being generated.
- `Added` Possibility to add multiple orchestras.
- `Added` Baleganjur instrument set added.
- `Added` Keyboard definitions (default, LARAS).
- `Added` First (crude) version of keyboard editor.

## 1.1.1 2026-07-20

- `Fixed` Animation: keys are black on iPhones (Webkit/Safari).
- `Changed` Improved version of keyboard editor.

## 1.1.2 2026-07-22

- `Changed` Editor: moved system new-copy-delete functions to hamburger menu.
- `Added` Editor: 'move system' option.
- `Changed` Different playback intro/outro times for Player and Editor views.

## 1.1.2a 2026-07-23

- `Changed` Editor: unified the format of the 'position label' menu and the system's hamburger menu.

## 1.1.3 2026-07-27

- `Fixed` Typing 'y' in the editor crashed the app.
- `Fixed` Editor gridlines not displayed when initially switching to editor mode.
- `Changed` Editor: system 'Copy ...' menu now defaults to current system.
- `Changed` App now spans the entire browser window on large screens.
- `Changed` System's 'Copy from...' menu now enables to copy execution items and selectively copy staff notation.
- `Added` Select-copy-paste functionality per staff with limited clipboard functionality.
- `Added` Staff 'Copy from' menu option.
- `Changed` Improved error handling of execution items form.

## 1.1.4 2026-07-28

- `Fixed` Shift-Arrow no longer move cursor past staff boundaries.
- `Added` Ctrl-Arrow and Ctrl-Shift-Arrow moves cursor to next/previous beat (or group of 4 notes).
- `Changed` Refactored (standardized) assignment of Zustand store states.
- `Fixed` Tempo is now correct when user fast forwards/backwards playback with the progress slider.
- `Fixed` Tremolo playback is now correct.
- `Changed` Decreased acceleration rate of accelerationg tremolo to make it sound more 'natural'.

## 1.1.4h 2026-07-28

- `Fixed` Error: Cannot update a component while rendering a different component

## 1.1.5 2026-07-29

- `Added` export to MIDI.
- `Added` export to PDF.

## 1.1.6 2026-07-30

- `Changed` Cleaned up config
- `Removed` Editor: removed parts indicator.
- `Changed` Parts attribute no longer read (from imported files) or used.
- `Added` MIDI tempo map (in MIDI file) and program assignment table (separate PDF).

## 1.1.7 2026-07-30

- `Changed` MIDI generator: set notemap according to test user settings in Ableton

## 1.1.8 2026-08-01

- `Changed` New mobile layout: the menu now resides a the bottom to emulate modern mobile apps.

## 1.1.9 2026-08-01

- `Changed` Improved PDF export (relative tempo, more compact), added suppress item.

## 1.1.10 2026-08-04

- `Added` Account creator and profile editor.
- `Added` Account manager (admin only).
- `Added` Login token with validity.

## 1.1.11 2026-08-06

- `Changed` Moved playback functions to Zustand store.
- `Added` Persist/recover score functionality (using Zustand and browser's indexed DB).

## 1.1.12 2026-08-12

- `Added` Persist/recover user settings focus, speed, panggul, cursor style, main/editor view, mobile tab, and keyboard
  selection.

## 1.1.13 2026-08-21

- `Added` Tooltips where missing.
- `Added` 'Guided tour' for first-time users
- `Added` 'Guided tour' for Player
- `Added` 'Guided tour' for Editor (basics)

## 1.1.14 2026-11-15

- `Fixed` Player progress bar not advancing
- `Fixed` Player progress bar tooltip too narrow
- `Fixed` Illegal character 'b' for balegangjur reyong position
- `Added` Gong kebyar trompong samples

## 1.1.15 2026-11-18

- `Fixed` Keyboard definition does not take instrument into account
- `Changed` Order of orchestra in score selector - gong kebyar is now selected by default

## 1.1.16 2026-11-19

- `Fixed` Reyong animation only shows position 1
- `Fixed` Casting assigns wrong octtave to reyong2 DUNG

## 1.1.17 2026-11-21

- `Added` 'Note2' modifier for trompong - plays two notes an octave apart.

## 1.1.18 2026-11-28

- `Added` Possibility to octavate a selected range of notes.
- `Changed` Changed the colors of kempli lines in PDF export to match editors (compact/expanded)
- `Fixed` New system label not immediately available in execution directives such as 'goto'.
- `Fixed` Editor: when kempli is off, kempli lines are now gray instead of colored.
- `Fixed` Corrected incorrect spacing of 'illegal' note symbol (question mark inside diamond shape).
- `Fixed` Fixed FE compiler warnings (unused variables, unrecognized CSS pweude-element, large chunks)

## 1.1.19 2026-12-06

- `Added` Automatic octave assignment based on surrounding notes.
- `Changed` PDF export now opens in new tab in browser.
- `Fixed` Fixed incorrect norot sangsih kotekan pattern.

## 1.1.20 2026-12-10

- `Changed` Owner name and email address are now displayed with score details.
- `Changed` Admin role can now update any score.
- `Fixed` Edit screen no longer blanks when saving a score to the database.

## 1.1.21 2026-12-10

- `Changed` Score details only show email address if user is logged in as editor or admin

## 1.1.22 2026-12-13

- `Fixed` Grace note octave is now set correctly

## 1.1.23 2026-12-21

- `Changed` Minor tweaking of playback volume settings

## 1.1.24 2026-12-21

- `Added` Remarks can now be added to each system.

## 1.1.25 2026-12-25

- `Added` Slider to enhance the beat volume.
- `Added` Slider to modify the volume of dimmed instruments when focus is selected.
- `Changed` User can now specify the position of system remarks in the PDF export.
- `Changed` Focus now uses gain components for instrument volumes instead of velocity.
- `Fixed` Execution item form: fixed incorrect field validation warnings.
