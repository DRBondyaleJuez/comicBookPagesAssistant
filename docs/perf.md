# Performance

How the app behaves with a very large comic, measured with a generated project: 300 pages in 10 chapters and 2,000 images of 1600 × 1200 px, about 2.4 MB of project data plus the image files.

Run it yourself. It takes about a minute, most of it spent drawing the images:

```
npm run perf
```

`PERF_QUICK=1` uses 40 pages and 200 images. Adding `?perf` to the app's address shows frame times and cache sizes while you work.

## Results

Measured on 12 December 2026 with the development build in Edge on Windows 11 (Intel Core i5-10400F, 16 GB, 60 Hz screen). One 60 Hz frame is 16.7 ms.

| What                                               | Time                                     |
| -------------------------------------------------- | ---------------------------------------- |
| Open the project, until the page is drawn          | 0.6 s                                    |
| Switch to another page, until its images are drawn | 0.1 s                                    |
| Drag a divider: drawing, 95th percentile           | 0.5 ms (frame interval 18 ms)            |
| Pan: drawing, 95th percentile                      | 0.4 ms (frame interval 18 ms)            |
| List the comics on the home screen                 | 0.5 ms                                   |
| Read the project from storage                      | 61 ms                                    |
| Write a recovery copy                              | 34 ms                                    |
| Full autosave                                      | 86 ms                                    |
| Memory for decoded images after 30 pages           | 117 MB (244 images; the limit is 384 MB) |

## What was slow, and what changed

**Recovery copies while a slider moves.** Every change writes the project to a crash-recovery slot. The browser copies the whole document while the page waits, about 30 ms at this size, and the copies queued up behind each other. Now one copy is written at a time, always of the latest state, and then rests nine times as long as it took (one second at most), so copies use no more than a tenth of the time. With one change per frame for three seconds:

|                      | Before   | After  |
| -------------------- | -------- | ------ |
| Copies written       | 63       | 7      |
| Time the page waited | 1,663 ms | 189 ms |

After a crash, up to about a third of a second of changes can be missing from the recovery copy of a comic this big; small comics are copied practically at once.

**Full saves read the recovery copy back.** Each autosave loaded that whole copy only to compare its date. An index on the date answers the same question, which took a save from 62 ms to 44 ms (median of five, measured with small images, which makes the storage quieter than in the table above).

**Stored images were never deleted.** Deleting a comic left its image files in the browser for good, so storage only ever grew. The home screen now deletes files that no comic, saved version, unsaved copy or template uses, when no comic is open in any tab. Files added in the last hour are left alone.

## Why drawing stays fast

- The canvas draws only the current page, and images are decoded at the size the screen needs.
- Decoded images are kept in a cache with a memory limit. Page thumbnails are drawn only near the visible part of the list, in idle time.
- Image adjustments, PDF, ZIP and image import run in workers.

## Limits

- Opening, reading and saving grow with the size of the project data, not with the size of the images.
- The time to write a copy is spent on the main thread, because the browser copies the document there. A comic several times this size would show a short pause at each save.

## Layout fuzzing

`tests/unit/core/layout/fuzz.test.ts` makes 10,000 random edits (about six in ten drag nodes; the rest drag dividers, cut, draw, detach, delete and merge) and checks after each that every face is sound and the faces cover the page exactly. An edit either works or is refused with a reason and changes nothing. To run longer, or repeat a failure:

```
FUZZ_STEPS=100000 FUZZ_SEED=any-text npx vitest run tests/unit/core/layout/fuzz.test.ts
```

It found one bug, now fixed: deleting a corner could leave dividers that rest on each other in a loop, which ended in an internal error instead of a message.
