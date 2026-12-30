# Where to jump from one song to the next: what was tested

30 December 2026. Three ideas were tested against real songs whose bars and
sections had been marked by people. The aim was no false positives: when the app
says a spot is good, it should be, and otherwise it should say that it isn't sure.

| Idea | Verdict |
|---|---|
| 1. Find where each bar starts | **Kept.** Wrong at about 2 in 100 of its sure picks, down from 40. It declines about 4 in 10 |
| 2. Jump where a phrase starts | **Kept as a preference, not a promise.** Counting from the start of the song failed and isn't used |
| 3. Check that the two spots are alike | **Dropped.** It can't tell a good jump from a bad one |

None of this is foolproof, and **nobody has listened to the result yet.**

## The songs

- **[Harmonix Set](https://github.com/urinieto/harmonixset)**: 912 songs, mostly
  pop, hip-hop, dance and R&B, with every beat, bar and section marked. The audio isn't public, so the tests use its pictures of the sound (mel-spectrograms).
- **HJDB**: 119 of its 235 jungle, hardcore and drum and bass tracks, from the
  [Beat This! collection](https://zenodo.org/records/13922116). Only bars are marked.
- **No Bollywood.** No marked set was found. Use the bar check below.

563 Harmonix songs were used for building. The other 349 were set aside before
any result was seen, and used once, at the end. Two teams' marks for the same songs
disagreed about bars in 1 to 2 songs in 100, so error rates much below that can't be measured.

## 1. Bar starts

A pick counts as wrong if it is more than 0.07 seconds from a marked bar start.

| 349 songs set aside | Before, when sure of the beat | Now, when sure |
|---|---|---|
| Leaving the first song | 120 of 296 wrong (41%) | 5 of 203 wrong (2.5%) |
| Starting the second | 114 of 296 wrong (39%) | 3 of 209 wrong (1.4%) |
| Not sure | 53 of 349 songs | 146 (leaving) and 140 (starting) of 349 |

By style, sure picks that were wrong: dance 0 of 80, pop 1 of 195, hip-hop 4 of 83,
R&B 1 of 12 (too few to say much). For drum and bass, sure bar starts were wrong 0.5 to 2% of the time
(about 70% before), with an answer for 67 to 70 of 119 tracks. Those pictures had to be converted
from another format, so take that as a rough figure.

Three things went wrong before: the speed was read as double (15% of songs), the beat was
half a beat off, and "bar 1" was simply the first beat. The new finder compares all
of these at once. Most of its remaining mistakes came from songs whose count changes
partway, so each spot is also checked against the 8 bars before and after it.

## 2. Phrase starts

Even with every bar known exactly, **counting in fours from the first bar missed the real
phrase line about 4 times in 10**, and counting in eights was worse. Intros, lead-ins
and odd-length sections shift the count. Only 35% of songs keep one count of four throughout.

The app now listens for the music changing instead. With bars known, 7.5% of those picks were not a
multiple of 4 bars from the start of a section. In the final test it was
5 of 108 when leaving and 13 of 129 when starting. Being stricter didn't get it much
below 5%. So a phrase only decides between spots where a bar surely starts.

## 3. Are the two spots alike?

Good jumps between songs were spoiled on purpose, and compared by volume, drums and tone.
"Alike" means as close as the closest quarter of good jumps.

| Jump | Called alike | Called a clash |
|---|---|---|
| Good | 25% | 10% |
| Half a beat off | 11% | 13% |
| One beat off | 19% | 11% |
| Two beats off | 22% | 10% |
| One or two bars off | 25 to 26% | 9 to 10% |

It would approve most bad jumps as readily as good ones. Using it only to reject doesn't help
either, because it rejects both about equally. **Not tested:** chords as such, which these pictures are too coarse
to show, and whether "clashing" pairs sound worse. Only listening can tell.

## What the app does now

1. It leaves and starts at a sure bar where a new phrase seems to begin.
2. Failing that, at a sure bar.
3. Failing that, where it did before. It then says **Not sure that a bar starts here** and makes
   the Smooth blend half as long. If the speeds don't match either, it uses Echo out.

## Still to do

- **Listen.** Run `npm run dev`, open `/bar-check.html` and choose 5 to 10 songs, Bollywood
  above all. It plays each with beeps on the bars, once as found and once wrong on purpose.
- Songs not in 4/4 mostly get "not sure": 19 of the 22 in the Harmonix Set had no answer, and the
  other 3 had no wrong ones. Some of the 22 were among the songs used for building.
- The weights in `src/analysis/weights.json` were learned from pictures that the Harmonix Set offers
  for research purposes. Check that this suits the project before publishing them.

To repeat the tests, see [`tools/jump-points`](../tools/jump-points/README.md).
