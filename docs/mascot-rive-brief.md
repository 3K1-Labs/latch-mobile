# Mascot animation brief (Rive)

The app plays the Latch mascot from one Rive file. Each screen tells the mascot
what mood it is in, and the file animates between moods. This page is the
contract between that file and the code in `src/components/mascot/Mascot.tsx`:
if a name below changes, the code must change with it.

## Deliver

- One file: `mascot.riv`, exported for the **runtime** (not the editor `.rev`).
- Put it at `src/assets/mascot/mascot.riv`. In `Mascot.tsx`, set `MASCOT_RIV`
  to `require('@/src/assets/mascot/mascot.riv')`.
- Export from a paid Rive plan (Cadet or higher). Files exported on the free
  plan carry a Rive watermark, which can't ship in the app.
- Keep it small: aim for under 150 KB.

## Source

A first version is built in code with the Rive CLI: `rive/mascot/scene.rml`
(artwork imported from `rive/source/mascot-rig.svg`, which splits the mascot
into body, legs, arms, eyes, mouth and bubble with pivots at the joints).
`rive rive/mascot` opens a live preview; `rive rive/mascot --publish` writes
`rive/mascot/build/mascot.riv` once signed in with `rive login`. A designer
can take it further in the Rive Editor with `--rev`.

## Names the code relies on

| Thing | Name |
| --- | --- |
| Artboard | `Mascot` |
| State machine | `Mascot` |
| View model | `Mascot` |
| View model property | `mood`: an **enum** with the values below |

`mood` values, exactly: `idle`, `working`, `success`, `error`.

The code sets `mood`; the state machine reads it. Every mood can follow every
other mood, so add a short blend (about 150–250 ms) between any two.

## Artboard

- Square, 400 × 400. The app shows it at 120–200 pt and fits it with "contain".
- Transparent background. Keep the soft ground shadow inside the artboard.
- Leave about 10% padding so jumps and arms don't clip.

## Character

Start from the existing mascot in Figma (the yellow drop with the "GO" eyes,
thumbs up). Rig it with bones so arms and legs bend at the joints rather than
stretch. Colours: body `#FFC508`/`#FFC62F`/`#F8D437`, limbs `#131313`, mouth
`#EE3D3D`, ground shadow `#F1F1F1`.

## Moods

**idle** (loops): calm and friendly. A slow breathe (body rises and falls a
little), a blink every 3–5 seconds at uneven intervals, an occasional small
look around. For empty states and rest screens.

**working** (loops): shown while the app waits on something, such as setting
up an account. Feet stay planted; only the knees bend, so the body bobs up and
down on its legs in a quick, rhythmic bounce, like the viral Dragon Ball dance
loop. Arms swing loosely with the bounce. About 0.4 s per bounce. It should
read as "busy and happy", never anxious.

**success** (plays once, then holds): a small hop with a thumbs up and the green
check bubble popping in by the head (the bubble is in the current
`mascot-success.svg`). Then it settles into a gentle version of idle.

**error** (plays once, then holds): a worried look, a small shrug or a
scratch of the head. Sympathetic, not alarmed: the copy beside it says nothing
was lost. Holds a soft, slightly sad idle.

## Motion and accessibility

- When the phone's Reduce Motion is on, the app pauses the file. Make the
  first frame of each mood a good still pose.
- Nothing should flash or strobe.
- The mascot is decoration; it's hidden from screen readers, so it must never
  be the only place information appears.

## Until the file exists

`Mascot.tsx` falls back to today's artwork: the code-driven knee bounce for
`working`, and the still success and error illustrations for the rest. If the
Rive file fails to load, the same fallback shows, so a bad file can't break a
screen.
