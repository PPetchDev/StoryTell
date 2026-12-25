# 02 The thread: live picture and novel text (web)

Status: Hana PASS, Nao PASS (2026-12-25), build 8; waits for the owner's word to go live

The brief `2026-12-24-chat-thread-novel-brief.md`, steps 1 and 2. Built on b8df936; the copy to check is `C:\Users\titiw\OpenBot\Shared\thread-build-2026-12-24\` (files.txt, hashes.txt). Its step 3 is in the composer's brief (03).

Known from the build: `contrast-check.mjs dark --fail` exits 1 for a reason older than this: the script's `--backdrop-dim` (0.94) is not the one in `globals.css` (0.82). With the true value two colours on a Backdrop fall short in the dark theme: the accent 3.05 and the pink name 4.48.

**2026-12-24, first QA round (Hana): FAIL, 2 points.**
- At 1280 the page moved while a reply came in (72 px sideways, 54 px up and down; b8df936: 72 and 104). Airi: `lg:w-full` in `SCREEN` and room kept for the scrollbar on both sides; 0.00 px measured.
- `e2e/reference-image.spec.ts` still looked for the round Portrait beside the line. Rin: it now looks for the same picture in the banner, once and shown.
- The copy to check, thread and composer together: `C:\Users\titiw\OpenBot\Shared\chat-build-2026-12-24\` (54 files, 1 deleted).

Not a reason to wait, to look at on a real phone: scrolling Chat 9 (204 Messages, 390 px, CPU 4 times slower) has 4 to 5 frames over 50 ms, the slowest 83 (before: none, 50), and the pictures of the whole Chat are 34 MB, loaded only as they come near. If it is felt, the first thing to try is a smaller picture than 1280 px for the banner.
