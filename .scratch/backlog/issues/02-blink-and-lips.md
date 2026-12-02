# Characters blink and move their lips

Type: task
Status: needs-info
Needs: Venice credit (extra frames per Expression)
From: .scratch/stage-pictures/spec.md, Out of Scope ("lip or eye animation")

## The idea

A Character's sprite on the stage blinks now and then, and moves its lips while its line is read aloud, so the stage feels alive.

## Open questions

- Frames drawn per Expression (eyes closed, mouth open), or one pair per Character used over every Expression?
- Lips only while Read aloud plays that Character's line, or while their line is on screen too?

## Triage (2026-12-03)

needs-info: Frames per Expression or one pair per Character, and when the lips move, are the user's call. The free ModelScope route already edits Expressions, so eyes-closed and mouth-open frames may be drawn without Venice credit. That has to be checked on a real sprite before it is promised. Waiting on the user.
