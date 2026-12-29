# Sound test results

This is the record of the first test: can the app blend one song into another so
that it sounds good? **So far only the computer has measured it. Nobody has
listened yet.**

Two words used below:

- **BPM** (beats per minute) is a song's speed.
- **The blend** is the stretch where both songs play together. Afterwards the
  second song slowly returns to its natural speed.

## Measured on the development PC, 29 December 2026

The songs were Nadia and Jiya Lage Na (Hellkitty Jungle Edit).

### Speed of each song

| Song | Speed found | How sure the app is (0 to 1) |
|---|---|---|
| Nadia | 84.92 BPM | 0.88 |
| Jiya Lage Na | 170.02 BPM | 0.80 |

One speed is very nearly double the other, which counts as a match. So the
second song only has to change speed by 0.1%.

### Playing the blend

- Both directions worked: Nadia into Jiya Lage Na, and the reverse.
- Getting the second song ready took 1.2 to 1.6 seconds.
- Each direction started blending, with 0 interruptions over about 14 seconds of
  playback. The sound was muted.
- None of the correction buttons were used.

### Do the drum hits line up?

A separate measurement looked at the drum hits during the blend.

- With the second song starting at bar 17 or bar 33, the two songs' hits line up
  best within 5 thousandths of a second of each other.
- An almost equally good match exists half a beat away. **Only listening can
  confirm that the beat is right.**
- With the second song starting at bar 1, there was no clear answer, because the
  intros have few clear drum hits.

### Tests with generated sounds

These use made-up clicks instead of real songs. The limit is 20 thousandths of a
second.

- After a change of speed, beats were at most 3.8 thousandths of a second from
  where they should be.
- During the blend, the two sets of beats were at most 2.8 thousandths of a
  second apart.

### Not done yet

- Anyone listening.
- A pair of songs whose speeds differ by 4 to 6%. The two songs above barely
  need any change, so they say little about sound quality after a speed change.
- Trying it on the friend's Mac.
- The 30-minute run.

## Listening test on the PC (to fill in)

Try the two songs above, and also a pair whose speeds differ by 4 to 6%.

| Question | Songs above | Pair 4 to 6% apart |
|---|---|---|
| Computer model | | |
| Songs and bars used (first song leaves at, second starts at) | | |
| Do the beats sound together? | | |
| Can you notice the return to natural speed? | | |
| How is the sound quality? | | |
| How long did getting ready take? | | |

## Test on the friend's Mac (to fill in)

The songs are not part of the app, so they need to be on the Mac. Open the app
in Chrome, choose the songs, listen to one blend, then press **Repeat for 30
minutes**.

| Question | Answer |
|---|---|
| Computer model | |
| Songs and bars used (first song leaves at, second starts at) | |
| Do the beats sound together? | |
| Can you notice the return to natural speed? | |
| How is the sound quality? | |
| How long did getting ready take? | |
| Interruptions after 30 minutes | |
| Any dropouts you could hear? | |

## Decision

Go on to the next stage (scanning songs) only if all three are true:

1. There were no audible dropouts in 30 minutes.
2. The tests that hold beats within 20 thousandths of a second pass.
3. You are happy with the return to natural speed.

Otherwise, write down here what failed, and rethink the design before building
more.

**Decision:**
